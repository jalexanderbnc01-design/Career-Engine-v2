/**
 * Career Engine V2 Intelligence Agents.
 *
 * STRICT CAPABILITY BOUNDARY:
 * This module imports NO repository writers, NO storage mutators, and NO
 * execution-layer write methods. Every agent receives strictly a deep-frozen
 * `Readonly<ReadOnlyCareerGraph>` snapshot and returns validated structured
 * observations, recommendations, questions, and typed `ProposalDraft` objects
 * awaiting approval.
 */
import { KEYS } from '../data/storageKeys';
import {
  getAiBudgetConfig,
  getAiDiagnosticsStats,
  getConfiguredAiStatus,
  tryConfiguredAiCompletion,
} from '../shared/aiCompletion';
import { createCorrelationId, makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AgentConflictRecord,
  type AgentDescriptor,
  type AgentId,
  type AgentReviewRecord,
  type CoordinationRunRecord,
  type CoordinationTaskNode,
  type CoordinationTemplateId,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
  type StructuredAgentPayload,
} from '../types';
import { buildCanonicalSyncProposalDraft } from './dataSteward';

export const AGENT_DESCRIPTORS: AgentDescriptor[] = [
  {
    id: 'data-steward',
    name: 'Data Steward',
    role: 'Cross-workspace orchestration & integrity governance',
    description:
      'Observes storage and custom event changes, resolves domain links, diagnoses cross-workspace drift, delegates targeted analysis, and routes every write into Approvals.',
    readDomains: [
      'identity',
      'employment',
      'skills',
      'opportunities',
      'applications',
      'resumes',
      'careerPlans',
    ],
    executionAuthority: 'propose-only',
  },
  {
    id: 'career-strategist',
    name: 'Career Strategist',
    role: 'Progression routes, milestone sequencing & gap closure',
    description:
      'Reviews active Career Plan blocks, tracks un-synced milestone tasks, maps Interview Workspace gaps onto route notes, and flags stale Main UI overview summaries.',
    readDomains: ['careerPlans', 'skills', 'applications'],
    executionAuthority: 'propose-only',
  },
  {
    id: 'opportunity-agent',
    name: 'Opportunity Agent',
    role: 'Saved jobs hygiene, targeting & application links',
    description:
      'Audits overlapping saved-job storage keys, counts duplicates, inspects orphaned Career Plan job-route links, and tracks application-to-interview linkage.',
    readDomains: ['opportunities', 'applications', 'careerPlans'],
    executionAuthority: 'propose-only',
  },
  {
    id: 'document-agent',
    name: 'Document Agent',
    role: 'Resumes, evidence coverage & compiled context alignment',
    description:
      'Checks compiled profile freshness, verifies Skills Graph coverage inside the canonical profile, and recommends linking existing Resume and Portfolio items to Career Plan stages.',
    readDomains: ['resumes', 'identity', 'skills', 'careerPlans'],
    executionAuthority: 'propose-only',
  },
  {
    id: 'employment-agent',
    name: 'Employment Agent',
    role: 'Role timelines, accomplishment bullets & legacy mirror safety',
    description:
      'Audits employer records for missing start dates or empty bullet arrays and ensures the legacy shell mirror matches canonical Identity and Employment schemas safely.',
    readDomains: ['employment', 'identity'],
    executionAuthority: 'propose-only',
  },
];

export function getAgentDescriptor(id: AgentId): AgentDescriptor {
  return AGENT_DESCRIPTORS.find((a) => a.id === id) || AGENT_DESCRIPTORS[0];
}

const FORBIDDEN_WRITE_CLAIM_PATTERNS = [
  /\bi\s+(have\s+)?(updated|modified|saved|deleted|removed|overwrote|submitted|sent|applied|emailed)\s+(your|the)\b/i,
  /\bsuccessfully\s+(wrote|modified|submitted\s+your\s+application|applied\s+on\s+your\s+behalf)\b/i,
];

function containsForbiddenWriteClaim(text: string): boolean {
  return FORBIDDEN_WRITE_CLAIM_PATTERNS.some((pattern) => pattern.test(text));
}

function sanitizeStringList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const cleaned: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const normalized = item.replace(/\s+/g, ' ').trim().slice(0, maxLen);
    if (normalized.length < 4) continue;
    if (containsForbiddenWriteClaim(normalized)) continue;
    cleaned.push(normalized);
    if (cleaned.length >= maxItems) break;
  }
  return cleaned;
}

export interface AgentValidationResult {
  payload: StructuredAgentPayload;
  status: 'validated-ai' | 'fallback-normalized';
  note: string;
}

/**
 * Validates and sanitizes raw model text against the strict Phase 2 agent
 * output contract. Rejects malformed JSON or prohibited write-execution claims
 * by falling back cleanly to the grounded deterministic structure.
 */
export function validateStructuredAgentResponse(
  rawText: string,
  fallback: StructuredAgentPayload
): AgentValidationResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      payload: fallback,
      status: 'fallback-normalized',
      note: 'Model returned an empty response; deterministic grounded output preserved.',
    };
  }

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    const startIdx = unfenced.indexOf('{');
    const endIdx = unfenced.lastIndexOf('}');
    if (startIdx >= 0 && endIdx > startIdx) {
      try {
        parsed = JSON.parse(unfenced.slice(startIdx, endIdx + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const plain = trimmed.replace(/\s+/g, ' ').slice(0, 500);
    if (plain.length >= 20 && !containsForbiddenWriteClaim(plain)) {
      return {
        payload: { ...fallback, summary: plain },
        status: 'fallback-normalized',
        note: 'Model returned prose instead of strict JSON; summary sanitized while structured arrays stayed deterministic.',
      };
    }
    return {
      payload: fallback,
      status: 'fallback-normalized',
      note: 'Model output failed JSON validation or asserted direct writes; deterministic output used.',
    };
  }

  const rec = parsed as Record<string, unknown>;
  const rawSummary = typeof rec.summary === 'string' ? rec.summary.replace(/\s+/g, ' ').trim() : '';
  if (!rawSummary || rawSummary.length < 15) {
    return {
      payload: fallback,
      status: 'fallback-normalized',
      note: 'Model JSON omitted a valid summary; deterministic output used.',
    };
  }
  if (containsForbiddenWriteClaim(rawSummary)) {
    return {
      payload: fallback,
      status: 'fallback-normalized',
      note: 'Model response asserted a direct write or submission claim forbidden for read-only agents; deterministic output used.',
    };
  }

  const observations = sanitizeStringList(rec.observations, 8, 320);
  const recommendedActions = sanitizeStringList(rec.recommendedActions, 6, 260);
  const questions = sanitizeStringList(rec.questions, 4, 240);
  const rawBasis =
    typeof rec.evidenceBasis === 'string' ? rec.evidenceBasis.replace(/\s+/g, ' ').trim().slice(0, 320) : '';

  const usedDefaults = observations.length === 0 || recommendedActions.length === 0;
  return {
    payload: {
      summary: rawSummary.slice(0, 620),
      observations: observations.length > 0 ? observations : fallback.observations,
      recommendedActions:
        recommendedActions.length > 0 ? recommendedActions : fallback.recommendedActions,
      questions: questions.length > 0 ? questions : fallback.questions,
      evidenceBasis:
        rawBasis && !containsForbiddenWriteClaim(rawBasis) ? rawBasis : fallback.evidenceBasis,
    },
    status: usedDefaults ? 'fallback-normalized' : 'validated-ai',
    note: usedDefaults
      ? 'Validated model JSON summary and filled empty structured fields from deterministic graph facts.'
      : 'Passed strict JSON schema and read-only claim validation.',
  };
}

function buildDeterministicSpecialistOutput(
  agentId: AgentId,
  graph: Readonly<ReadOnlyCareerGraph>
): { structured: StructuredAgentPayload; drafts: ProposalDraft[]; groundingFacts: string } {
  const observations: string[] = [];
  const recommendedActions: string[] = [];
  const questions: string[] = [];
  const drafts: ProposalDraft[] = [];

  if (agentId === 'career-strategist' || agentId === 'data-steward') {
    const cp = graph.careerPlans;
    const untrackedGaps = graph.applications.interviewGaps.filter((g) => !g.trackedInCareerPlan);
    const unsyncedTasks = cp.openMilestoneTasks.filter((t) => !t.alreadySynced);

    if (!cp.exists) {
      observations.push(
        'Career Plan has not been saved in this browser yet. Open the Career Plan tab once to seed routes and enable progression checks.'
      );
      recommendedActions.push('Open the Career Plan workspace to pick an active progression route.');
    } else {
      observations.push(
        `Active route "${cp.activeRouteName}" is at ${cp.currentGrade} (${cp.currentStageTitle}) with ${cp.doneBlocks} of ${cp.totalBlocks} blocks marked complete (${cp.progressPct}%).`
      );
      if (cp.summaryStale) {
        observations.push(
          `Main UI overview cache differs from the active route (${cp.summaryDiffFields.join(', ')}).`
        );
        recommendedActions.push('Approve refreshing the Main UI Career Plan overview summary.');
        drafts.push({
          fingerprint: 'refresh-career-plan-summary',
          findingFingerprint: 'refresh-career-plan-summary',
          title: 'Refresh Main UI Career Plan summary snapshot',
          rationale: `Keeps the Main UI overview aligned with ${cp.activeRouteName} (${cp.currentGrade} · ${cp.progressPct}%).`,
          originAgent: 'career-strategist',
          domain: 'careerPlans',
          actionType: 'refresh-career-plan-summary',
          riskTier: 'low',
          reversible: true,
          targetKeys: [KEYS.careerPlanSummary],
          diff: [
            {
              field: 'Summary cache',
              before: cp.summaryExists ? `Drifted fields: ${cp.summaryDiffFields.join(', ')}` : 'Not created',
              after: `${cp.activeRouteName} · ${cp.currentStageTitle} (${cp.progressPct}%)`,
            },
          ],
          payload: {},
          ttlMs: DEFAULT_PROPOSAL_TTL_MS,
        });
      }
      if (untrackedGaps.length > 0) {
        const list = untrackedGaps.slice(0, 8).map((g) => g.gap);
        const fp = `sync-interview-gaps:${list.map((x) => x.toLowerCase()).sort().join('|')}`;
        observations.push(
          `${untrackedGaps.length} skill gap(s) surfaced in Interview Workspace are not tracked inside Career Plan route notes: ${list.join(', ')}.`
        );
        recommendedActions.push(
          `Track ${list.length} interview gap(s) inside "${cp.activeRouteName}" route notes.`
        );
        questions.push(
          `Should "${list[0]}" be prioritized in the current stage (${cp.currentStageTitle}) or deferred to a later block?`
        );
        drafts.push({
          fingerprint: fp,
          findingFingerprint: fp,
          title: `Add ${list.length} interview gap(s) to Career Plan route notes`,
          rationale:
            'Converts verified gaps found in Interview Workspace into actionable route note tasks without overwriting existing notes.',
          originAgent: 'career-strategist',
          domain: 'careerPlans',
          actionType: 'sync-interview-gaps-to-plan',
          riskTier: 'low',
          reversible: true,
          targetKeys: [KEYS.careerPlanState],
          diff: [
            {
              field: `${cp.activeRouteName} notes`,
              before: `${list.length} gap(s) untracked`,
              after: `Append tasks: ${list.slice(0, 4).join(', ')}${list.length > 4 ? ` (+${list.length - 4} more)` : ''}`,
            },
          ],
          payload: { gaps: list },
          ttlMs: DEFAULT_PROPOSAL_TTL_MS,
        });
      } else {
        observations.push('No untracked Interview Workspace skill gaps are waiting for route assignment.');
      }
      if (unsyncedTasks.length > 0) {
        const fp = `sync-plan-milestones:${unsyncedTasks.length}`;
        observations.push(
          `${unsyncedTasks.length} open milestone criteria across upcoming blocks have not been pushed into the shared workspace task tracker.`
        );
        recommendedActions.push(
          `Sync ${Math.min(12, unsyncedTasks.length)} open milestone item(s) into the main workspace task list.`
        );
        drafts.push({
          fingerprint: fp,
          findingFingerprint: fp,
          title: `Sync ${Math.min(12, unsyncedTasks.length)} open milestone criteria to Tasks`,
          rationale:
            'Mirrors pending Career Plan milestone requirements into the main workspace task list so daily execution matches the active route.',
          originAgent: 'career-strategist',
          domain: 'careerPlans',
          actionType: 'sync-plan-milestones-to-tasks',
          riskTier: 'low',
          reversible: true,
          targetKeys: [KEYS.mainUiWorkspace, KEYS.careerPlanTasks],
          diff: [
            {
              field: 'Workspace learning tasks',
              before: `${unsyncedTasks.length} open criteria un-synced`,
              after: `Append ${Math.min(12, unsyncedTasks.length)} milestone task item(s)`,
            },
          ],
          payload: {},
          ttlMs: DEFAULT_PROPOSAL_TTL_MS,
        });
      }
    }
  }

  if (agentId === 'opportunity-agent' || agentId === 'data-steward') {
    const opp = graph.opportunities;
    const apps = graph.applications;
    const withoutDescription = opp.unique.filter((u) => !u.description.trim()).length;
    observations.push(
      `Observed ${opp.unique.length} unique saved role(s) across ${opp.fragmentedKeyCount} active storage key(s), ${apps.items.length} tracked application(s), and ${apps.interviewSessionCount} interview session(s).`
    );
    if (withoutDescription > 0) {
      observations.push(
        `${withoutDescription} saved role(s) do not contain saved posting description text, so skill-overlap analysis marks them as missing posting text.`
      );
      recommendedActions.push(
        'Save full job description text on priority roles in Columbus Jobs or Applications for exact requirement extraction.'
      );
    }
    if (opp.duplicateEntryCount > 0 || opp.fragmentedKeyCount > 1) {
      const fp = `consolidate-saved-jobs:${opp.unique.length}:${opp.duplicateEntryCount}`;
      recommendedActions.push(
        `Consolidate ${opp.unique.length} unique saved role(s) into ${KEYS.primarySavedJobs}.`
      );
      drafts.push({
        fingerprint: fp,
        findingFingerprint: fp,
        title: `Consolidate ${opp.unique.length} unique saved role(s) into primary key`,
        rationale: `Detected ${opp.duplicateEntryCount} duplicate entry/entries spanning ${opp.fragmentedKeyCount} legacy saved-job keys. Writes the merged unique list into ${KEYS.primarySavedJobs} without wiping source keys.`,
        originAgent: 'opportunity-agent',
        domain: 'opportunities',
        actionType: 'consolidate-saved-jobs',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.primarySavedJobs],
        diff: [
          {
            field: KEYS.primarySavedJobs,
            before: `${opp.byKeyCounts[KEYS.primarySavedJobs] || 0} entries in primary (${opp.fragmentedKeyCount} active keys)`,
            after: `${opp.unique.length} deduplicated unique saved role(s)`,
          },
        ],
        payload: {},
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      });
    }
    if (graph.careerPlans.orphanedJobRouteIds.length > 0) {
      const orphans = graph.careerPlans.orphanedJobRouteIds;
      const fp = `prune-orphaned-routes:${orphans.map((o) => o.jobId).sort().join('|')}`;
      observations.push(
        `${orphans.length} Career Plan job-route link(s) point to missing routes or removed saved jobs.`
      );
      recommendedActions.push(`Prune ${orphans.length} broken job-route reference(s).`);
      drafts.push({
        fingerprint: fp,
        findingFingerprint: fp,
        title: `Remove ${orphans.length} orphaned Career Plan job-route link(s)`,
        rationale:
          'Keeps route opportunity assignments accurate by pruning broken IDs while keeping valid linked roles unchanged.',
        originAgent: 'opportunity-agent',
        domain: 'careerPlans',
        actionType: 'prune-orphaned-job-routes',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanJobRoutes],
        diff: [
          {
            field: 'Job-route map',
            before: `${opp.jobRouteLinkCount} total (${orphans.length} orphaned)`,
            after: `${Math.max(0, opp.jobRouteLinkCount - orphans.length)} valid assignments`,
          },
        ],
        payload: {},
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      });
    }
    const appsWithoutPrep = apps.items.filter((a) => !a.hasInterviewSession);
    if (appsWithoutPrep.length > 0) {
      observations.push(
        `${appsWithoutPrep.length} tracked application(s) do not yet have a dedicated Interview Workspace session (${appsWithoutPrep
          .slice(0, 3)
          .map((a) => `${a.role} @ ${a.company}`)
          .join(', ')}).`
      );
      recommendedActions.push(
        `Prepare grounded materials or open Interview Workspace for ${appsWithoutPrep[0].role} @ ${appsWithoutPrep[0].company}.`
      );
    }
  }

  if (agentId === 'document-agent' || agentId === 'data-steward') {
    const id = graph.identity;
    const sk = graph.skills;
    const ev = graph.careerPlans.linkableCanonicalEvidence;
    observations.push(
      `Found ${graph.resumes.items.length} resume record(s), ${graph.resumes.canonicalPortfolioCount} canonical portfolio item(s), and ${sk.items.length} normalized skill(s) across all stores.`
    );
    if ((id.compiledStale || graph.syncComparison.compiledDriftCount > 0) && id.hasCanonical) {
      observations.push('Compiled profile context snapshot is missing or older than the canonical profile.');
      recommendedActions.push(
        'Review field selections and approve refreshing career_engine_compiled_profile_v1.'
      );
      drafts.push(buildCanonicalSyncProposalDraft('compiled-profile', graph));
    }
    if (sk.missingFromCanonical.length > 0 && id.hasCanonical) {
      const sample = sk.missingFromCanonical.slice(0, 6);
      const fp = `sync-skills-graph:${sk.missingFromCanonical.length}`;
      observations.push(
        `${sk.missingFromCanonical.length} skill(s) recorded in Skills Graph are absent from the canonical profile: ${sample.join(', ')}.`
      );
      recommendedActions.push(
        `Import ${sk.missingFromCanonical.length} verified Skills Graph entry/entries into the canonical profile.`
      );
      drafts.push({
        fingerprint: fp,
        findingFingerprint: fp,
        title: `Import ${sk.missingFromCanonical.length} skill(s) from Skills Graph to Profile`,
        rationale:
          'Appends missing verified Skills Graph items into the canonical profile without deleting or downgrading existing profile skills.',
        originAgent: 'document-agent',
        domain: 'skills',
        actionType: 'sync-skills-graph-to-canonical',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.canonicalProfile],
        diff: [
          {
            field: 'canonical.skills',
            before: `${sk.canonicalCount} skill(s)`,
            after: `${sk.canonicalCount + sk.missingFromCanonical.length} skill(s) (+${sample.join(', ')})`,
          },
        ],
        payload: {},
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      });
    }
    if (ev.length > 0 && graph.careerPlans.exists) {
      const fp = `link-evidence:${ev.map((e) => e.ref).sort().join('|')}`;
      observations.push(
        `${ev.length} existing Resume/Portfolio artifact(s) can be linked as evidence on active stage "${ev[0].targetBlockTitle}".`
      );
      recommendedActions.push(
        `Attach ${ev.length} existing artifact link(s) to stage "${ev[0].targetBlockTitle}".`
      );
      drafts.push({
        fingerprint: fp,
        findingFingerprint: fp,
        title: `Link ${ev.length} Profile/Resume artifact(s) to Career Plan`,
        rationale: `Connects existing records directly to "${ev[0].targetBlockTitle}" so stage readiness cites real stored work.`,
        originAgent: 'document-agent',
        domain: 'careerPlans',
        actionType: 'link-evidence-to-career-plan',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanState],
        diff: [
          {
            field: `${ev[0].targetBlockTitle} links`,
            before: `${graph.careerPlans.existingEvidenceLinkCount} total linked artifacts`,
            after: `Add: ${ev.map((e) => e.title).join(', ')}`,
          },
        ],
        payload: { items: ev },
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      });
    }
  }

  if (agentId === 'employment-agent' || agentId === 'data-steward') {
    const emp = graph.employment;
    const id = graph.identity;
    observations.push(
      `Indexed ${emp.canonicalRoles.length} canonical employment role(s) and ${emp.legacyRoles.length} legacy mirror entry/entries.`
    );
    if (
      emp.legacyMissingBulletsCount > 0 ||
      id.legacyMirroredFieldsDrifted.length > 0 ||
      graph.syncComparison.legacyDriftCount > 0
    ) {
      observations.push(
        `Legacy mirror divergence detected (${emp.legacyMissingBulletsCount} role(s) missing bullets[]; ${graph.syncComparison.legacyDriftCount} field(s) out of sync).`
      );
      recommendedActions.push(
        'Inspect per-field canonical vs. legacy overrides and approve the legacy shell mirror synchronization proposal.'
      );
      drafts.push(buildCanonicalSyncProposalDraft('legacy-mirror', graph));
    }
    if (emp.rolesMissingDates.length > 0) {
      observations.push(
        `Manual check advised — ${emp.rolesMissingDates.length} role(s) are missing a start date: ${emp.rolesMissingDates.slice(0, 4).join(', ')}. (Not auto-filled to avoid fabricating chronology.)`
      );
      questions.push(
        `What exact start date should be saved manually in Profile for ${emp.rolesMissingDates[0]}?`
      );
    }
    if (emp.rolesMissingBullets.length > 0) {
      observations.push(
        `Manual check advised — ${emp.rolesMissingBullets.length} role(s) have zero documented responsibility bullets: ${emp.rolesMissingBullets.slice(0, 4).join(', ')}.`
      );
      questions.push(
        `Which verified responsibilities or measurable outcomes can be added to ${emp.rolesMissingBullets[0]} in Profile?`
      );
    }
  }

  const dedupedDrafts = Array.from(new Map(drafts.map((d) => [d.fingerprint, d])).values());
  const desc = getAgentDescriptor(agentId);
  const summary =
    dedupedDrafts.length > 0
      ? `${desc.name} reviewed observed records and prepared ${dedupedDrafts.length} grounded proposal draft(s). No storage records were modified.`
      : `${desc.name} completed a read-only check across authorized domains with no automated mutations required.`;

  if (recommendedActions.length === 0) {
    recommendedActions.push('No immediate remediation writes are required across reviewed domains.');
  }

  const evidenceBasis = `Read-only snapshot captured ${graph.capturedAt.slice(0, 19).replace('T', ' ')}Z across domains: ${desc.readDomains.join(', ')}.`;

  const structured: StructuredAgentPayload = {
    summary,
    observations,
    recommendedActions: Array.from(new Set(recommendedActions)).slice(0, 6),
    questions: Array.from(new Set(questions)).slice(0, 4),
    evidenceBasis,
  };

  const groundingFacts = [
    `Agent: ${desc.name} (${desc.role})`,
    `Read domains: ${desc.readDomains.join(', ')}`,
    'Observed facts:',
    ...observations.map((o) => `- ${o}`),
    'Deterministic candidate actions:',
    ...structured.recommendedActions.map((a) => `- ${a}`),
    'Open clarification questions:',
    ...(structured.questions.length ? structured.questions.map((q) => `- ${q}`) : ['- None']),
    `Draft proposal count: ${dedupedDrafts.length}`,
  ].join('\n');

  return { structured, drafts: dedupedDrafts, groundingFacts };
}

export async function runReadOnlyAgentReview(
  agentId: AgentId,
  graph: Readonly<ReadOnlyCareerGraph>,
  correlationId: string,
  focusPrompt?: string,
  meta?: {
    taskId?: string;
    coordinationId?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    sharedContextSummary?: string;
  }
): Promise<AgentReviewRecord> {
  const desc = getAgentDescriptor(agentId);
  const local = buildDeterministicSpecialistOutput(agentId, graph);
  const aiStatus = getConfiguredAiStatus();
  const budget = getAiBudgetConfig();
  const promptFocus = focusPrompt?.trim() || 'Routine read-only consistency and readiness review';

  let payload: StructuredAgentPayload = local.structured;
  let source: AgentReviewRecord['source'] = 'local-deterministic';
  let providerLabel = 'Deterministic local analysis';
  let validationStatus: AgentReviewRecord['validationStatus'] = 'deterministic-structured';
  let validationNote = 'Generated directly from verified snapshot rules (no external model called).';

  if (meta?.signal?.aborted) {
    validationNote = 'Run aborted before model call; deterministic structured fallback not persisted as AI.';
  } else if (aiStatus.configured) {
    const beforeStats = getAiDiagnosticsStats();
    const systemPrompt = [
      `You are ${desc.name}, a strictly READ-ONLY specialist advisor inside Career Engine V2.`,
      'NEVER claim you edited storage, modified files, updated profiles, emailed employers, or submitted applications.',
      'NEVER invent employers, dates, salaries, credentials, or arbitrary metrics.',
      'Respond with RAW JSON ONLY matching this exact schema:',
      '{"summary":"2 concise grounded sentences","observations":["fact 1"],"recommendedActions":["action 1"],"questions":["optional clarifying question"],"evidenceBasis":"brief source summary"}',
    ].join(' ');
    const sharedBlock = meta?.sharedContextSummary?.trim()
      ? `\n\nValidated prior-wave specialist context (read-only):\n${meta.sharedContextSummary.trim()}`
      : '';
    const userPrompt = `User focus: ${promptFocus}${sharedBlock}\n\n${local.groundingFacts}`;
    const effectiveTimeout =
      typeof meta?.timeoutMs === 'number' && Number.isFinite(meta.timeoutMs)
        ? meta.timeoutMs
        : budget.timeoutMs;
    const aiResult = await tryConfiguredAiCompletion(systemPrompt, userPrompt, effectiveTimeout, {
      signal: meta?.signal,
      roleLabel: agentId,
    });
    if (aiResult && aiResult.text.length >= 10) {
      const validated = validateStructuredAgentResponse(aiResult.text, local.structured);
      payload = validated.payload;
      source = 'configured-ai';
      providerLabel = aiResult.providerLabel;
      validationStatus = validated.status;
      validationNote = validated.note;
    } else {
      const afterStats = getAiDiagnosticsStats();
      if (meta?.signal?.aborted || afterStats.callsCancelled > beforeStats.callsCancelled) {
        validationNote = 'AI request was cancelled by user; fell back to deterministic structured summary.';
      } else if (afterStats.callsBudgetBlocked > beforeStats.callsBudgetBlocked) {
        validationNote = `Session AI budget limit reached (${afterStats.callsAttempted}/${afterStats.maxCallsPerSession}); fell back to deterministic structured output.`;
      } else if (afterStats.callsTimedOut > beforeStats.callsTimedOut) {
        validationNote = `Configured AI request timed out after ${effectiveTimeout} ms; fell back to deterministic structured output.`;
      } else {
        validationNote =
          'Configured AI provider did not return a timely response; fell back to deterministic structured output.';
      }
    }
  }

  return {
    id: makeCoreId('rev'),
    agentId,
    agentName: desc.name,
    promptFocus,
    source,
    providerLabel,
    validationStatus,
    validationNote,
    taskId: meta?.taskId,
    coordinationId: meta?.coordinationId,
    createdAt: new Date().toISOString(),
    correlationId,
    summary: payload.summary,
    observations: payload.observations,
    recommendedActions: payload.recommendedActions,
    questions: payload.questions,
    evidenceBasis: payload.evidenceBasis,
    draftProposals: local.drafts,
    queuedFingerprints: [],
  };
}

// --- P4-03 Multi-Agent Dependency Waves, Conflict Detection & Trace Execution ---

export interface CoordinationTemplateSpec {
  id: CoordinationTemplateId;
  label: string;
  description: string;
  defaultAgents: AgentId[];
  waves: AgentId[][];
}

export const COORDINATION_TEMPLATES: CoordinationTemplateSpec[] = [
  {
    id: 'readiness-chain',
    label: 'Readiness Chain (2 waves)',
    description:
      'Wave 1 verifies employment/identity and resume/package artifacts; Wave 2 consumes those summaries for opportunity and strategy guidance.',
    defaultAgents: ['employment-agent', 'document-agent', 'opportunity-agent', 'career-strategist'],
    waves: [
      ['employment-agent', 'document-agent'],
      ['opportunity-agent', 'career-strategist'],
    ],
  },
  {
    id: 'application-sprint',
    label: 'Application Sprint (2 waves)',
    description:
      'Wave 1 reviews documents and target opportunities; Wave 2 sequences prioritized actions via Career Strategist.',
    defaultAgents: ['document-agent', 'opportunity-agent', 'career-strategist'],
    waves: [
      ['document-agent', 'opportunity-agent'],
      ['career-strategist'],
    ],
  },
  {
    id: 'parallel-audit',
    label: 'Parallel Audit (1 wave)',
    description: 'Runs all selected read-only specialists concurrently in a single independent wave.',
    defaultAgents: ['career-strategist', 'opportunity-agent', 'document-agent', 'employment-agent'],
    waves: [['career-strategist', 'opportunity-agent', 'document-agent', 'employment-agent']],
  },
  {
    id: 'custom',
    label: 'Custom selection (1 wave)',
    description: 'Runs only the checked read-only specialist agents without inter-wave chaining.',
    defaultAgents: ['employment-agent', 'document-agent'],
    waves: [],
  },
];

const SPECIALIST_IDS: AgentId[] = [
  'career-strategist',
  'opportunity-agent',
  'document-agent',
  'employment-agent',
];

export function buildCoordinationTaskGraph(
  templateId: CoordinationTemplateId,
  selectedAgents: readonly AgentId[]
): CoordinationTaskNode[] {
  const uniqueSelected = Array.from(
    new Set(selectedAgents.filter((id) => SPECIALIST_IDS.includes(id)))
  );
  const template =
    COORDINATION_TEMPLATES.find((t) => t.id === templateId) || COORDINATION_TEMPLATES[0];
  const agentsToUse = uniqueSelected.length > 0 ? uniqueSelected : template.defaultAgents;

  const waveBuckets: AgentId[][] = [];
  if (template.id === 'custom' || template.waves.length === 0) {
    waveBuckets.push(agentsToUse);
  } else {
    const assigned = new Set<AgentId>();
    for (const wave of template.waves) {
      const present = wave.filter((id) => agentsToUse.includes(id));
      if (present.length > 0) {
        waveBuckets.push(present);
        present.forEach((id) => assigned.add(id));
      }
    }
    const remainder = agentsToUse.filter((id) => !assigned.has(id));
    if (remainder.length > 0) {
      waveBuckets.push(remainder);
    }
  }

  const nodes: CoordinationTaskNode[] = [];
  let prevWaveTaskIds: string[] = [];

  waveBuckets.forEach((bucket, idx) => {
    const waveNum = idx + 1;
    const currentWaveIds: string[] = [];
    for (const agentId of bucket) {
      const taskId = `ctask-w${waveNum}-${agentId}`;
      const desc = getAgentDescriptor(agentId);
      currentWaveIds.push(taskId);
      nodes.push({
        taskId,
        agentId,
        agentName: desc.name,
        wave: waveNum,
        dependsOn: [...prevWaveTaskIds],
        sharedContextRefs: [],
        status: 'pending',
        startedAt: null,
        completedAt: null,
        durationMs: null,
        providerSource: 'none',
        providerLabel: 'Pending',
        validationStatus: 'not-run',
        draftCount: 0,
        note:
          prevWaveTaskIds.length > 0
            ? `Waiting on Wave ${waveNum - 1} validated summaries (${prevWaveTaskIds.length}).`
            : 'Queued for immediate Wave 1 read-only execution.',
      });
    }
    prevWaveTaskIds = currentWaveIds;
  });

  return nodes;
}

function stableDraftSignature(draft: ProposalDraft): string {
  const diffSig = (draft.diff || [])
    .map((d) => `${d.field}:${d.before}=>${d.after}`)
    .sort()
    .join('|');
  const keysSig = [...(draft.targetKeys || [])].sort().join(',');
  return `${draft.actionType}::${keysSig}::${diffSig}::${draft.title.trim().toLowerCase()}`;
}

export function detectAgentConflicts(
  reviews: readonly AgentReviewRecord[]
): AgentConflictRecord[] {
  const conflicts: AgentConflictRecord[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (conflict: Omit<AgentConflictRecord, 'id'> & { dedupe: string }) => {
    if (seenIds.has(conflict.dedupe)) return;
    seenIds.add(conflict.dedupe);
    conflicts.push({
      id: makeCoreId('conf'),
      severity: conflict.severity,
      kind: conflict.kind,
      agents: conflict.agents,
      summary: conflict.summary,
      detail: conflict.detail,
      targetRef: conflict.targetRef,
    });
  };

  // 1. Overlapping target storage keys proposed by distinct agents
  const byTargetKey = new Map<string, Array<{ agentId: AgentId; draft: ProposalDraft }>>();
  // 2. Same actionType proposed by distinct agents
  const byActionType = new Map<string, Array<{ agentId: AgentId; draft: ProposalDraft }>>();

  for (const rev of reviews) {
    for (const draft of rev.draftProposals || []) {
      for (const key of draft.targetKeys || []) {
        const list = byTargetKey.get(key) || [];
        list.push({ agentId: rev.agentId, draft });
        byTargetKey.set(key, list);
      }
      const actList = byActionType.get(draft.actionType) || [];
      actList.push({ agentId: rev.agentId, draft });
      byActionType.set(draft.actionType, actList);
    }
  }

  for (const [key, entries] of byTargetKey.entries()) {
    const distinctAgents = Array.from(new Set(entries.map((e) => e.agentId)));
    if (distinctAgents.length < 2) continue;
    const distinctActions = Array.from(new Set(entries.map((e) => e.draft.actionType)));
    const signatures = new Set(entries.map((e) => stableDraftSignature(e.draft)));
    if (distinctActions.length > 1 || signatures.size > 1) {
      pushUnique({
        dedupe: `key::${key}::${distinctAgents.sort().join(',')}`,
        severity: 'medium',
        kind: 'overlapping-target-key',
        agents: distinctAgents,
        summary: `Multiple agents proposed differing edits to "${key}"`,
        detail: `${distinctAgents.join(', ')} emitted competing drafts targeting ${key} (${distinctActions.join(', ')}). Review diffs side-by-side in Approvals before authorizing.`,
        targetRef: key,
      });
    }
  }

  for (const [actionType, entries] of byActionType.entries()) {
    const distinctAgents = Array.from(new Set(entries.map((e) => e.agentId)));
    if (distinctAgents.length < 2) continue;
    const signatures = new Set(entries.map((e) => stableDraftSignature(e.draft)));
    pushUnique({
      dedupe: `action::${actionType}::${distinctAgents.sort().join(',')}`,
      severity: signatures.size > 1 ? 'medium' : 'info',
      kind: 'duplicate-action-type',
      agents: distinctAgents,
      summary:
        signatures.size > 1
          ? `Divergent "${actionType}" proposals from ${distinctAgents.length} agents`
          : `Convergent "${actionType}" proposal surfaced by ${distinctAgents.length} agents`,
      detail:
        signatures.size > 1
          ? `${distinctAgents.join(', ')} both proposed ${actionType} with different payload details or titles. Queue only the desired revision.`
          : `${distinctAgents.join(', ')} independently recommended ${actionType}; Approval Center fingerprint deduplication prevents duplicate pending rows.`,
      targetRef: actionType,
    });
  }

  // 3. Opposing domain-priority stances (e.g., ready to apply vs. pause/fix profile first)
  const readinessRe = /\b(tailor|apply|submit|pursue|prioritize opportunit|advance application)\b/i;
  const cautionRe = /\b(fix|repair|missing|incomplete|sync legacy|drift|stale|resolve gap|pause|before tailoring)\b/i;
  const pushForward = reviews.filter(
    (r) =>
      readinessRe.test(r.summary) ||
      r.recommendedActions.some((a) => readinessRe.test(a))
  );
  const fixFirst = reviews.filter(
    (r) =>
      cautionRe.test(r.summary) &&
      r.draftProposals.some(
        (d) =>
          d.actionType === 'sync-legacy-profile-mirror' ||
          d.actionType === 'refresh-compiled-profile'
      )
  );
  if (pushForward.length > 0 && fixFirst.length > 0) {
    const agents = Array.from(
      new Set([...fixFirst.map((r) => r.agentId), ...pushForward.map((r) => r.agentId)])
    );
    if (agents.length >= 2) {
      pushUnique({
        dedupe: `stance::${agents.sort().join(',')}`,
        severity: 'info',
        kind: 'opposing-domain-priority',
        agents,
        summary: 'Sequencing tension between profile remediation and opportunity pursuit',
        detail: `${fixFirst.map((r) => r.agentName).join(', ')} flagged canonical profile sync drift while ${pushForward.map((r) => r.agentName).join(', ')} highlighted active opportunity actions. Approve profile alignment first so tailored outputs reflect verified data.`,
        targetRef: 'identity-vs-opportunities',
      });
    }
  }

  return conflicts;
}

export interface ExecuteCoordinatedPlanInput {
  graph: Readonly<ReadOnlyCareerGraph>;
  brief: string;
  templateId?: CoordinationTemplateId;
  selectedAgents: readonly AgentId[];
  correlationId?: string;
  taskId?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (runSnapshot: CoordinationRunRecord) => void;
}

function buildSharedContextSummary(
  upstreamTaskIds: readonly string[],
  completedReviewsByTask: Map<string, AgentReviewRecord>
): { refs: string[]; summary: string } {
  const refs: string[] = [];
  const lines: string[] = [];
  for (const depId of upstreamTaskIds) {
    const rev = completedReviewsByTask.get(depId);
    if (!rev) continue;
    refs.push(rev.id);
    const actionsPreview = rev.recommendedActions.slice(0, 2).join('; ');
    lines.push(
      `- ${rev.agentName} [${rev.id}]: ${rev.summary}${actionsPreview ? ` Top actions: ${actionsPreview}` : ''}`
    );
  }
  return { refs, summary: lines.join('\n') };
}

export async function executeCoordinatedAgentPlan(
  input: ExecuteCoordinatedPlanInput
): Promise<{ run: CoordinationRunRecord; reviews: AgentReviewRecord[] }> {
  const startedMs = Date.now();
  const createdAt = new Date(startedMs).toISOString();
  const coordinationId = makeCoreId('coord');
  const traceId = makeCoreId('trace');
  const correlationId = input.correlationId || createCorrelationId();
  const templateId: CoordinationTemplateId = input.templateId || 'readiness-chain';
  const brief = input.brief.trim() || 'Cross-domain specialist coordination check';
  const tasks = buildCoordinationTaskGraph(templateId, input.selectedAgents);
  const agents = tasks.map((t) => t.agentId);
  const beforeAiStats = getAiDiagnosticsStats();
  const reviews: AgentReviewRecord[] = [];
  const reviewsByTask = new Map<string, AgentReviewRecord>();

  const snapshotRun = (status: CoordinationRunRecord['status'], completedAt: string | null): CoordinationRunRecord => {
    const nowStats = getAiDiagnosticsStats();
    const conflicts = detectAgentConflicts(reviews);
    const completedCount = tasks.filter((t) => t.status === 'completed').length;
    const cancelledCount = tasks.filter((t) => t.status === 'cancelled').length;
    const blockedCount = tasks.filter((t) => t.status === 'blocked').length;
    const failedCount = tasks.filter((t) => t.status === 'failed').length;
    const totalDrafts = reviews.reduce((sum, r) => sum + r.draftProposals.length, 0);
    const summary =
      status === 'running'
        ? `Running ${templateId} coordination (${completedCount}/${tasks.length} specialists complete)...`
        : status === 'cancelled'
          ? `Coordination cancelled after ${completedCount}/${tasks.length} specialist(s) completed (${cancelledCount} cancelled). ${totalDrafts} proposal draft(s) captured.`
          : `${completedCount}/${tasks.length} specialist(s) completed across ${Math.max(1, ...tasks.map((t) => t.wave))} wave(s) — ${totalDrafts} proposal draft(s), ${conflicts.length} conflict note(s)${blockedCount ? `, ${blockedCount} blocked` : ''}${failedCount ? `, ${failedCount} failed` : ''}. No writes were executed.`;
    return {
      id: coordinationId,
      traceId,
      correlationId,
      brief,
      templateId,
      status,
      agents,
      createdAt,
      completedAt,
      durationMs: Math.max(0, Date.now() - startedMs),
      reviewIds: reviews.map((r) => r.id),
      totalDrafts,
      summary,
      tasks: tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn], sharedContextRefs: [...t.sharedContextRefs] })),
      conflicts,
      aiCallsConsumed: Math.max(0, nowStats.callsAttempted - beforeAiStats.callsAttempted),
      budgetSnapshot: {
        used: nowStats.callsAttempted,
        limit: nowStats.maxCallsPerSession,
        timeoutMs: input.timeoutMs ?? nowStats.timeoutMs,
      },
    };
  };

  input.onProgress?.(snapshotRun('running', null));

  const waveNumbers = Array.from(new Set(tasks.map((t) => t.wave))).sort((a, b) => a - b);

  for (const waveNum of waveNumbers) {
    const waveNodes = tasks.filter((t) => t.wave === waveNum);

    if (input.signal?.aborted) {
      for (const node of waveNodes) {
        node.status = 'cancelled';
        node.providerLabel = 'Cancelled';
        node.note = 'Skipped because coordination run was cancelled before this wave started.';
      }
      input.onProgress?.(snapshotRun('running', null));
      continue;
    }

    const runnable: CoordinationTaskNode[] = [];
    for (const node of waveNodes) {
      const failedDep = node.dependsOn.find((depId) => {
        const dep = tasks.find((t) => t.taskId === depId);
        return dep && dep.status !== 'completed';
      });
      if (failedDep) {
        const depNode = tasks.find((t) => t.taskId === failedDep);
        node.status = depNode?.status === 'cancelled' ? 'cancelled' : 'blocked';
        node.providerLabel = node.status === 'cancelled' ? 'Cancelled' : 'Blocked';
        node.note = `Skipped because upstream task "${failedDep}" ended as ${depNode?.status || 'incomplete'}.`;
      } else {
        const ctx = buildSharedContextSummary(node.dependsOn, reviewsByTask);
        node.sharedContextRefs = ctx.refs;
        node.status = 'running';
        node.startedAt = new Date().toISOString();
        node.providerLabel = 'Running...';
        node.note =
          ctx.refs.length > 0
            ? `Running with ${ctx.refs.length} validated upstream review summary ref(s).`
            : 'Running read-only specialist inspection.';
        runnable.push(node);
      }
    }

    input.onProgress?.(snapshotRun('running', null));

    await Promise.all(
      runnable.map(async (node) => {
        const nodeStart = Date.now();
        const ctx = buildSharedContextSummary(node.dependsOn, reviewsByTask);
        try {
          const rev = await runReadOnlyAgentReview(node.agentId, input.graph, correlationId, brief, {
            taskId: input.taskId || node.taskId,
            coordinationId,
            signal: input.signal,
            timeoutMs: input.timeoutMs,
            sharedContextSummary: ctx.summary,
          });
          const endIso = new Date().toISOString();
          node.completedAt = endIso;
          node.durationMs = Math.max(0, Date.now() - nodeStart);
          if (input.signal?.aborted) {
            node.status = 'cancelled';
            node.providerSource = 'none';
            node.providerLabel = 'Cancelled';
            node.validationStatus = 'not-run';
            node.note = 'Run cancelled while awaiting specialist response.';
            return;
          }
          node.status = 'completed';
          node.providerSource = rev.source;
          node.providerLabel = rev.providerLabel;
          node.validationStatus = rev.validationStatus;
          node.reviewId = rev.id;
          node.draftCount = rev.draftProposals.length;
          node.note = rev.validationNote;
          reviews.push(rev);
          reviewsByTask.set(node.taskId, rev);
        } catch (err) {
          node.completedAt = new Date().toISOString();
          node.durationMs = Math.max(0, Date.now() - nodeStart);
          if (input.signal?.aborted) {
            node.status = 'cancelled';
            node.providerLabel = 'Cancelled';
            node.note = 'Aborted while executing specialist task.';
          } else {
            node.status = 'failed';
            node.providerLabel = 'Failed';
            node.note = err instanceof Error ? err.message : 'Unexpected specialist execution error.';
          }
        }
      })
    );

    input.onProgress?.(snapshotRun('running', null));
  }

  const completedAt = new Date().toISOString();
  const hasCancelled = Boolean(input.signal?.aborted) || tasks.some((t) => t.status === 'cancelled');
  const hasFailed = tasks.some((t) => t.status === 'failed' || t.status === 'blocked');
  const anyCompleted = tasks.some((t) => t.status === 'completed');

  const finalStatus: CoordinationRunRecord['status'] = hasCancelled
    ? 'cancelled'
    : hasFailed
      ? anyCompleted
        ? 'partial'
        : 'failed'
      : 'completed';

  const finalRun = snapshotRun(finalStatus, completedAt);
  input.onProgress?.(finalRun);
  return { run: finalRun, reviews };
}
