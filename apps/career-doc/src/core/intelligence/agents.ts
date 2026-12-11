/**
 * Career Engine V2 Intelligence Agents.
 *
 * STRICT CAPABILITY BOUNDARY:
 * This module imports NO repository writers, NO localStorage mutators, and NO
 * OperationsExecutor methods. Every agent receives strictly a deep-frozen
 * `Readonly<ReadOnlyCareerGraph>` snapshot and returns plain observations plus
 * typed `ProposalDraft` objects awaiting approval.
 */
import { KEYS } from '../data/storageKeys';
import { getConfiguredAiStatus, tryConfiguredAiCompletion } from '../shared/aiCompletion';
import { makeCoreId } from '../shared/safeJson';
import type {
  AgentDescriptor,
  AgentId,
  AgentReviewRecord,
  ProposalDraft,
  ReadOnlyCareerGraph,
} from '../types';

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

function buildDeterministicSpecialistOutput(
  agentId: AgentId,
  graph: Readonly<ReadOnlyCareerGraph>
): { summary: string; observations: string[]; drafts: ProposalDraft[]; groundingFacts: string } {
  const observations: string[] = [];
  const drafts: ProposalDraft[] = [];

  if (agentId === 'career-strategist' || agentId === 'data-steward') {
    const cp = graph.careerPlans;
    const untrackedGaps = graph.applications.interviewGaps.filter((g) => !g.trackedInCareerPlan);
    const unsyncedTasks = cp.openMilestoneTasks.filter((t) => !t.alreadySynced);

    if (!cp.exists) {
      observations.push('Career Plan has not been saved in this browser yet. Open the Career Plan tab once to seed routes and enable progression checks.');
    } else {
      observations.push(
        `Active route "${cp.activeRouteName}" is at ${cp.currentGrade} (${cp.currentStageTitle}) with ${cp.doneBlocks} of ${cp.totalBlocks} blocks marked complete (${cp.progressPct}%).`
      );
      if (cp.summaryStale) {
        observations.push(
          `Main UI overview cache differs from the active route (${cp.summaryDiffFields.join(', ')}).`
        );
        drafts.push({
          fingerprint: 'refresh-career-plan-summary',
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
        });
      }
      if (untrackedGaps.length > 0) {
        const list = untrackedGaps.slice(0, 8).map((g) => g.gap);
        observations.push(
          `${untrackedGaps.length} skill gap(s) surfaced in Interview Workspace are not tracked inside Career Plan route notes: ${list.join(', ')}.`
        );
        drafts.push({
          fingerprint: `sync-interview-gaps:${list.map((x) => x.toLowerCase()).sort().join('|')}`,
          title: `Add ${list.length} interview gap(s) to Career Plan route notes`,
          rationale: 'Converts verified gaps found in Interview Workspace into actionable route note tasks without overwriting existing notes.',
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
        });
      } else {
        observations.push('No untracked Interview Workspace skill gaps are waiting for route assignment.');
      }
      if (unsyncedTasks.length > 0) {
        observations.push(
          `${unsyncedTasks.length} open milestone criteria across upcoming blocks have not been pushed into the shared workspace task tracker.`
        );
        drafts.push({
          fingerprint: `sync-plan-milestones:${unsyncedTasks.length}`,
          title: `Sync ${Math.min(12, unsyncedTasks.length)} open milestone criteria to Tasks`,
          rationale: 'Mirrors pending Career Plan milestone requirements into the main workspace task list so daily execution matches the active route.',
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
        });
      }
    }
  }

  if (agentId === 'opportunity-agent' || agentId === 'data-steward') {
    const opp = graph.opportunities;
    const apps = graph.applications;
    observations.push(
      `Observed ${opp.unique.length} unique saved role(s) across ${opp.fragmentedKeyCount} active storage key(s), ${apps.items.length} tracked application(s), and ${apps.interviewSessionCount} interview session(s).`
    );
    if (opp.duplicateEntryCount > 0 || opp.fragmentedKeyCount > 1) {
      drafts.push({
        fingerprint: `consolidate-saved-jobs:${opp.unique.length}:${opp.duplicateEntryCount}`,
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
      });
    }
    if (graph.careerPlans.orphanedJobRouteIds.length > 0) {
      const orphans = graph.careerPlans.orphanedJobRouteIds;
      observations.push(
        `${orphans.length} Career Plan job-route link(s) point to missing routes or removed saved jobs.`
      );
      drafts.push({
        fingerprint: `prune-orphaned-routes:${orphans.map((o) => o.jobId).sort().join('|')}`,
        title: `Remove ${orphans.length} orphaned Career Plan job-route link(s)`,
        rationale: 'Keeps route opportunity assignments accurate by pruning broken IDs while keeping valid linked roles unchanged.',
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
    }
  }

  if (agentId === 'document-agent' || agentId === 'data-steward') {
    const id = graph.identity;
    const sk = graph.skills;
    const ev = graph.careerPlans.linkableCanonicalEvidence;
    observations.push(
      `Found ${graph.resumes.items.length} resume record(s), ${graph.resumes.canonicalPortfolioCount} canonical portfolio item(s), and ${sk.items.length} normalized skill(s) across all stores.`
    );
    if (id.compiledStale && id.hasCanonical) {
      observations.push('Compiled profile context snapshot is missing or older than the canonical profile.');
      drafts.push({
        fingerprint: 'refresh-compiled-profile',
        title: 'Refresh compiled AI profile context snapshot',
        rationale: 'Rebuilds career_engine_compiled_profile_v1 directly from the canonical master profile so downstream tabs read current positioning.',
        originAgent: 'document-agent',
        domain: 'identity',
        actionType: 'refresh-compiled-profile',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.compiledProfile],
        diff: [
          {
            field: 'Compiled snapshot',
            before: id.hasCompiled ? 'Outdated relative to canonical profile' : 'Missing',
            after: `Fresh snapshot for ${id.fullName || 'canonical profile'} (${sk.canonicalCount} skills)`,
          },
        ],
        payload: {},
      });
    }
    if (sk.missingFromCanonical.length > 0 && id.hasCanonical) {
      const sample = sk.missingFromCanonical.slice(0, 6);
      observations.push(
        `${sk.missingFromCanonical.length} skill(s) recorded in Skills Graph are absent from the canonical profile: ${sample.join(', ')}.`
      );
      drafts.push({
        fingerprint: `sync-skills-graph:${sk.missingFromCanonical.length}`,
        title: `Import ${sk.missingFromCanonical.length} skill(s) from Skills Graph to Profile`,
        rationale: 'Appends missing verified Skills Graph items into the canonical profile without deleting or downgrading existing profile skills.',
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
      });
    }
    if (ev.length > 0 && graph.careerPlans.exists) {
      observations.push(
        `${ev.length} existing Resume/Portfolio artifact(s) can be linked as evidence on active stage "${ev[0].targetBlockTitle}".`
      );
      drafts.push({
        fingerprint: `link-evidence:${ev.map((e) => e.ref).sort().join('|')}`,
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
      });
    }
  }

  if (agentId === 'employment-agent' || agentId === 'data-steward') {
    const emp = graph.employment;
    const id = graph.identity;
    observations.push(
      `Indexed ${emp.canonicalRoles.length} canonical employment role(s) and ${emp.legacyRoles.length} legacy mirror entry/entries.`
    );
    if (emp.legacyMissingBulletsCount > 0 || id.legacyMirroredFieldsDrifted.length > 0) {
      observations.push(
        `Legacy mirror divergence detected (${emp.legacyMissingBulletsCount} role(s) missing bullets[]; drifted fields: ${id.legacyMirroredFieldsDrifted.join(', ') || 'none'}).`
      );
      drafts.push({
        fingerprint: `sync-legacy-mirror:${emp.legacyMissingBulletsCount}:${id.legacyMirroredFieldsDrifted.join(',')}`,
        title: 'Synchronize legacy shell profile mirror from canonical record',
        rationale: 'Repairs missing bullets[] arrays (preventing XELIME System render errors) and aligns legacy name, headline, location, skills, and role history.',
        originAgent: 'employment-agent',
        domain: 'employment',
        actionType: 'sync-legacy-profile-mirror',
        riskTier: 'medium',
        reversible: true,
        targetKeys: [KEYS.mainUiWorkspace],
        diff: [
          {
            field: 'Legacy mirror profile',
            before: `${emp.legacyRoles.length} roles · ${emp.legacyMissingBulletsCount} missing bullets[] · drift: ${id.legacyMirroredFieldsDrifted.join(', ') || 'none'}`,
            after: `${emp.canonicalRoles.length || emp.legacyRoles.length} roles · 0 missing bullets[] · aligned with canonical`,
          },
        ],
        payload: {},
      });
    }
    if (emp.rolesMissingDates.length > 0) {
      observations.push(
        `Manual check advised — ${emp.rolesMissingDates.length} role(s) are missing a start date: ${emp.rolesMissingDates.slice(0, 4).join(', ')}. (Not auto-filled to avoid fabricating chronology.)`
      );
    }
    if (emp.rolesMissingBullets.length > 0) {
      observations.push(
        `Manual check advised — ${emp.rolesMissingBullets.length} role(s) have zero documented responsibility bullets: ${emp.rolesMissingBullets.slice(0, 4).join(', ')}.`
      );
    }
  }

  const dedupedDrafts = Array.from(new Map(drafts.map((d) => [d.fingerprint, d])).values());
  const desc = getAgentDescriptor(agentId);
  const summary =
    dedupedDrafts.length > 0
      ? `${desc.name} reviewed observed records and prepared ${dedupedDrafts.length} grounded proposal draft(s). No storage records were modified.`
      : `${desc.name} completed a read-only check across authorized domains with no automated mutations required.`;

  const groundingFacts = [
    `Agent: ${desc.name} (${desc.role})`,
    `Read domains: ${desc.readDomains.join(', ')}`,
    `Observed facts:`,
    ...observations.map((o) => `- ${o}`),
    `Draft proposal count: ${dedupedDrafts.length}`,
  ].join('\n');

  return { summary, observations, drafts: dedupedDrafts, groundingFacts };
}

export async function runReadOnlyAgentReview(
  agentId: AgentId,
  graph: Readonly<ReadOnlyCareerGraph>,
  correlationId: string,
  focusPrompt?: string
): Promise<AgentReviewRecord> {
  const desc = getAgentDescriptor(agentId);
  const local = buildDeterministicSpecialistOutput(agentId, graph);
  const aiStatus = getConfiguredAiStatus();
  const promptFocus = focusPrompt?.trim() || 'Routine read-only consistency and readiness review';

  let finalSummary = local.summary;
  let source: AgentReviewRecord['source'] = 'local-deterministic';
  let providerLabel = 'Deterministic local analysis';

  if (aiStatus.configured) {
    const systemPrompt = [
      `You are ${desc.name}, a read-only specialist advisor inside Career Engine V2.`,
      'STRICT RULES: Never claim you edited files or storage. Never invent employers, dates, salaries, metrics, or arbitrary scores.',
      'Summarize the highest-priority next step in 2 concise plain-English sentences strictly grounded in the provided observed facts.',
    ].join(' ');
    const userPrompt = `User focus: ${promptFocus}\n\n${local.groundingFacts}`;
    const aiResult = await tryConfiguredAiCompletion(systemPrompt, userPrompt, 7000);
    if (aiResult && aiResult.text.length >= 20) {
      finalSummary = aiResult.text.replace(/\s+/g, ' ').slice(0, 650);
      source = 'configured-ai';
      providerLabel = aiResult.providerLabel;
    }
  }

  return {
    id: makeCoreId('rev'),
    agentId,
    agentName: desc.name,
    promptFocus,
    source,
    providerLabel,
    createdAt: new Date().toISOString(),
    correlationId,
    summary: finalSummary,
    observations: local.observations,
    draftProposals: local.drafts,
    queuedFingerprints: [],
  };
}
