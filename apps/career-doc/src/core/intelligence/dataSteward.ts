/**
 * Data Steward — Pure Read-Only Investigation & Proposal Drafting Engine.
 *
 * STRICT CAPABILITY BOUNDARY:
 * Zero repository writers, zero browser storage mutations, and zero executor
 * references are imported here. All outputs are plain diagnostic objects or
 * approval-gated `ProposalDraft` records derived strictly from the frozen graph.
 */
import { KEYS } from '../data/storageKeys';
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type ApplicationPrepPackage,
  type DiffLine,
  type FieldSelectionMap,
  type Finding,
  type FindingEvidenceEntry,
  type IdentityIntelligenceReport,
  type JobIntelligenceReport,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
  type StewardStageId,
  type StewardStageRecord,
  type StewardStageStatus,
  type SyncFieldChoice,
  type SyncFieldComparison,
} from '../types';

export function createInitialStages(): StewardStageRecord[] {
  const defs: Array<[StewardStageId, string]> = [
    ['observe', 'Observe'],
    ['understand', 'Understand'],
    ['investigate', 'Investigate'],
    ['delegate', 'Delegate'],
    ['propose', 'Propose'],
    ['request-approval', 'Request approval'],
    ['execute', 'Execute'],
    ['verify', 'Verify'],
    ['remember', 'Remember'],
    ['recover', 'Recover'],
  ];
  return defs.map(([id, label]) => ({
    id,
    label,
    status: 'idle' as StewardStageStatus,
    detail: 'Waiting for first run',
    updatedAt: null,
  }));
}

export function updateStageList(
  stages: StewardStageRecord[],
  updates: Partial<Record<StewardStageId, { status: StewardStageStatus; detail: string }>>
): StewardStageRecord[] {
  const now = new Date().toISOString();
  return stages.map((stage) => {
    const patch = updates[stage.id];
    if (!patch) return stage;
    return {
      ...stage,
      status: patch.status,
      detail: patch.detail,
      updatedAt: now,
    };
  });
}

/**
 * Pure field-selection helper mirroring canonical-wins default policy without
 * importing any module that exposes storage writers.
 */
export function deriveDefaultSyncSelections(
  comparisons: readonly SyncFieldComparison[],
  overrides?: FieldSelectionMap
): FieldSelectionMap {
  const selections: FieldSelectionMap = {};
  for (const row of comparisons) {
    const requested = overrides?.[row.fieldKey];
    if (requested === 'canonical' || requested === 'keep-legacy' || requested === 'skip') {
      selections[row.fieldKey] = row.requiredForSafety ? 'canonical' : requested;
    } else if (row.status === 'aligned') {
      selections[row.fieldKey] = 'skip';
    } else {
      selections[row.fieldKey] = row.requiredForSafety ? 'canonical' : row.recommendedChoice;
    }
  }
  return selections;
}

export function formatSyncDiffLines(
  comparisons: readonly SyncFieldComparison[],
  selections: FieldSelectionMap
): DiffLine[] {
  const lines: DiffLine[] = [];
  for (const row of comparisons) {
    const choice: SyncFieldChoice = selections[row.fieldKey] || row.recommendedChoice;
    if (row.status === 'aligned' && choice === 'skip') continue;
    if (choice === 'canonical') {
      lines.push({
        field: row.label,
        before: row.targetPreview,
        after: row.canonicalPreview,
      });
    } else if (choice === 'keep-legacy') {
      lines.push({
        field: `${row.label} (override: keep target)`,
        before: row.targetPreview,
        after: `${row.targetPreview} [unchanged]`,
      });
    } else {
      lines.push({
        field: `${row.label} (skipped)`,
        before: row.targetPreview,
        after: 'Skipped in this proposal',
      });
    }
  }
  if (lines.length === 0) {
    lines.push({
      field: 'Selected fields',
      before: 'No mutable field overrides selected',
      after: 'Select at least one canonical field to update',
    });
  }
  return lines;
}

export function buildCanonicalSyncProposalDraft(
  target: 'legacy-mirror' | 'compiled-profile',
  graph: Readonly<ReadOnlyCareerGraph>,
  overrides?: FieldSelectionMap,
  findingRef?: { id?: string; fingerprint?: string }
): ProposalDraft {
  const isLegacy = target === 'legacy-mirror';
  const comparisons = (
    isLegacy ? graph.syncComparison.legacyFields : graph.syncComparison.compiledFields
  ).map((c) => ({ ...c }));
  const fieldSelections = deriveDefaultSyncSelections(comparisons, overrides);
  const diff = formatSyncDiffLines(comparisons, fieldSelections);

  const activeCanonicalFields = comparisons.filter((c) => fieldSelections[c.fieldKey] === 'canonical');
  const keepLegacyCount = comparisons.filter((c) => fieldSelections[c.fieldKey] === 'keep-legacy').length;
  const skipCount = comparisons.filter(
    (c) => c.status !== 'aligned' && fieldSelections[c.fieldKey] === 'skip'
  ).length;

  const summaryBits = [
    `${activeCanonicalFields.length} field(s) synced from canonical`,
    keepLegacyCount > 0 ? `${keepLegacyCount} target override(s) retained` : '',
    skipCount > 0 ? `${skipCount} drifted field(s) skipped` : '',
  ].filter(Boolean);

  if (isLegacy) {
    const fingerprint =
      findingRef?.fingerprint ||
      `sync-legacy-mirror:${graph.employment.legacyMissingBulletsCount}:${graph.identity.legacyMirroredFieldsDrifted.join(',')}`;
    return {
      fingerprint,
      findingId: findingRef?.id,
      findingFingerprint: fingerprint,
      title: 'Synchronize legacy shell profile mirror',
      rationale: `Applies approved canonical-wins field synchronization to ${KEYS.mainUiWorkspace}.profile (${summaryBits.join('; ')}). Safety schema checks enforce required bullets[] arrays.`,
      originAgent: 'employment-agent',
      domain: graph.employment.legacyMissingBulletsCount > 0 ? 'employment' : 'identity',
      actionType: 'sync-legacy-profile-mirror',
      riskTier: 'medium',
      reversible: true,
      targetKeys: [KEYS.mainUiWorkspace],
      diff,
      payload: { fieldSelections },
      fieldComparisons: comparisons,
      fieldSelections,
      ttlMs: DEFAULT_PROPOSAL_TTL_MS,
    };
  }

  const fingerprint = findingRef?.fingerprint || 'refresh-compiled-profile';
  return {
    fingerprint,
    findingId: findingRef?.id,
    findingFingerprint: fingerprint,
    title: 'Refresh compiled AI profile snapshot',
    rationale: `Rebuilds ${KEYS.compiledProfile} from the canonical master profile (${summaryBits.join('; ')}).`,
    originAgent: 'document-agent',
    domain: 'identity',
    actionType: 'refresh-compiled-profile',
    riskTier: 'low',
    reversible: true,
    targetKeys: [KEYS.compiledProfile],
    diff,
    payload: { fieldSelections },
    fieldComparisons: comparisons,
    fieldSelections,
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

function makeBaseFinding(
  now: string,
  input: Omit<
    Finding,
    | 'id'
    | 'detectedAt'
    | 'firstDetectedAt'
    | 'lastSeenAt'
    | 'lifecycleStatus'
    | 'linkedPlanIds'
    | 'linkedProposalIds'
    | 'resolutionHistory'
  > & { detectedAt?: string }
): Finding {
  const ts = input.detectedAt || now;
  return {
    ...input,
    id: makeCoreId('fnd'),
    detectedAt: ts,
    firstDetectedAt: ts,
    lastSeenAt: now,
    lifecycleStatus: 'open',
    linkedPlanIds: [],
    linkedProposalIds: [],
    resolutionHistory: [],
  };
}

/**
 * Pure read-only investigation over real persisted records.
 * Emits zero fabricated findings or placeholder health alerts.
 */
export interface Phase3InvestigationContext {
  identityReport?: IdentityIntelligenceReport | null;
  jobReport?: JobIntelligenceReport | null;
  savedPackages?: readonly ApplicationPrepPackage[];
  resumeVersionsCount?: number;
}

export function investigateCareerGraph(
  graph: Readonly<ReadOnlyCareerGraph>,
  phase3?: Phase3InvestigationContext
): Finding[] {
  const now = graph.capturedAt;
  const findings: Finding[] = [];

  const {
    identity,
    syncComparison,
    employment,
    skills,
    opportunities,
    applications,
    careerPlans,
    legacyProfileProposals,
    storageUsage,
  } = graph;

  // 1. P2-01 priority: Legacy profile mirror missing bullets[] or drifted canonical fields
  const driftedLegacyRows = syncComparison.legacyFields.filter((f) => f.status !== 'aligned');
  if (
    employment.legacyMissingBulletsCount > 0 ||
    identity.legacyMirroredFieldsDrifted.length > 0 ||
    driftedLegacyRows.length > 0
  ) {
    const hasMissingBullets = employment.legacyMissingBulletsCount > 0 || syncComparison.hasSchemaRisk;
    const driftedLabels = driftedLegacyRows.map((f) => f.label);
    const sourceEvidence: FindingEvidenceEntry[] = driftedLegacyRows.slice(0, 6).map((f) => ({
      sourceKey: KEYS.mainUiWorkspace,
      label: `${f.label} (${f.status})`,
      detail: `Canonical: ${f.canonicalPreview} | Legacy: ${f.targetPreview}`,
    }));
    if (sourceEvidence.length === 0) {
      sourceEvidence.push({
        sourceKey: KEYS.mainUiWorkspace,
        label: 'Legacy mirror comparison',
        detail: `Canonical roles: ${employment.canonicalRoles.length}, Legacy roles: ${employment.legacyRoles.length}`,
      });
    }
    const driftedKeyToken =
      identity.legacyMirroredFieldsDrifted.length > 0
        ? identity.legacyMirroredFieldsDrifted.join(',')
        : driftedLegacyRows.map((f) => f.fieldKey).join(',');

    findings.push(
      makeBaseFinding(now, {
        fingerprint: `sync-legacy-mirror:${employment.legacyMissingBulletsCount}:${driftedKeyToken}`,
        domain: hasMissingBullets ? 'employment' : 'identity',
        relatedDomains: ['identity', 'employment', 'skills'],
        relationshipChain: 'Canonical Profile -> Legacy Shell Mirror -> XELIME System',
        severity: hasMissingBullets ? 'high' : 'medium',
        title: hasMissingBullets
          ? `${employment.legacyMissingBulletsCount} mirrored role(s) missing bullets array`
          : `Legacy shell profile mirror differs on ${driftedLabels.length || identity.legacyMirroredFieldsDrifted.length} field(s)`,
        summary: hasMissingBullets
          ? 'One or more employment entries in the legacy workspace mirror lack a required bullets array, which risks display crashes in legacy modules. Review field-level overrides before executing sync.'
          : `Mirrored fields out of sync with canonical profile: ${(driftedLabels.length ? driftedLabels : identity.legacyMirroredFieldsDrifted).join(', ')}. Canonical values win by default with per-field override choices in Approvals.`,
        evidence: `Canonical roles: ${employment.canonicalRoles.length} · Legacy roles: ${employment.legacyRoles.length} · Drifted fields: ${driftedLegacyRows.length} · Missing bullets[]: ${employment.legacyMissingBulletsCount}`,
        sourceEvidence,
        affectedRecords: [
          `${KEYS.canonicalProfile} (authoritative source)`,
          `${KEYS.mainUiWorkspace}.profile (legacy mirror)`,
          ...driftedLabels.map((l) => `Field: ${l}`),
        ],
        recommendedNextActions: [
          'Inspect field-level canonical vs. legacy diff in Readiness Hub (Identity) or Approvals.',
          'Adjust per-field overrides (Sync canonical / Keep legacy / Skip) where needed; required bullets[] safety arrays stay enforced.',
          'Approve the selective mirror sync proposal; a write-ahead snapshot enables one-click rollback.',
        ],
        recommendedAgent: 'employment-agent',
        suggestedActionType: 'sync-legacy-profile-mirror',
        suggestedActionLabel: 'Propose field-level sync',
        suggestedPayload: {
          fieldSelections: deriveDefaultSyncSelections(syncComparison.legacyFields),
        },
        affectedKeys: [KEYS.canonicalProfile, KEYS.mainUiWorkspace],
      })
    );
  }

  // 2. P2-01 priority: Compiled profile missing or stale
  const driftedCompiledRows = syncComparison.compiledFields.filter((f) => f.status !== 'aligned');
  if (identity.hasCanonical && (identity.compiledStale || driftedCompiledRows.length > 0)) {
    const sourceEvidence: FindingEvidenceEntry[] = driftedCompiledRows.slice(0, 6).map((f) => ({
      sourceKey: KEYS.compiledProfile,
      label: `${f.label} (${f.status})`,
      detail: `Canonical: ${f.canonicalPreview} | Compiled: ${f.targetPreview}`,
    }));
    if (sourceEvidence.length === 0) {
      sourceEvidence.push({
        sourceKey: KEYS.compiledProfile,
        label: 'Compiled profile timestamp',
        detail: `Canonical updatedAt: ${syncComparison.canonicalUpdatedAt || 'present'} | Compiled at: ${syncComparison.compiledAt || 'missing'}`,
      });
    }
    findings.push(
      makeBaseFinding(now, {
        fingerprint: 'refresh-compiled-profile',
        domain: 'identity',
        relatedDomains: ['skills', 'resumes'],
        relationshipChain: 'Canonical Profile -> Compiled Profile Snapshot -> Cross-Tab AI Context',
        severity: 'medium',
        title: identity.hasCompiled
          ? 'Compiled profile context is older than canonical profile'
          : 'Compiled profile context snapshot is missing',
        summary:
          'Workspaces reading the compiled profile snapshot receive an outdated or empty context summary until regenerated from the canonical master profile.',
        evidence: `Canonical updatedAt: ${identity.updatedAt || 'present'} · Compiled present: ${identity.hasCompiled ? 'yes' : 'no'} · Drifted sections: ${driftedCompiledRows.length}`,
        sourceEvidence,
        affectedRecords: [
          `${KEYS.canonicalProfile} (authoritative source)`,
          `${KEYS.compiledProfile} (derived context snapshot)`,
          ...driftedCompiledRows.map((r) => `Section: ${r.label}`),
        ],
        recommendedNextActions: [
          'Verify canonical headline, skills, and summary fields are current.',
          'Review selective field choices in the compiled refresh proposal and approve execution.',
        ],
        recommendedAgent: 'document-agent',
        suggestedActionType: 'refresh-compiled-profile',
        suggestedActionLabel: 'Propose recompile',
        suggestedPayload: {
          fieldSelections: deriveDefaultSyncSelections(syncComparison.compiledFields),
        },
        affectedKeys: [KEYS.canonicalProfile, KEYS.compiledProfile],
      })
    );
  }

  // 3. Skills Graph items absent from canonical profile
  if (identity.hasCanonical && skills.missingFromCanonical.length > 0) {
    const sample = skills.missingFromCanonical.slice(0, 8);
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `sync-skills-graph:${skills.missingFromCanonical.length}`,
        domain: 'skills',
        relatedDomains: ['identity', 'resumes'],
        relationshipChain: 'Skills Graph -> Canonical Profile -> Interview Skill Match',
        severity: 'medium',
        title: `${skills.missingFromCanonical.length} Skills Graph item(s) missing from Profile`,
        summary:
          'Skills tracked in the Skills Graph are not mirrored inside your canonical profile, which can understate verified skills in resume context, job overlap scoring, and interview prep.',
        evidence: `Examples: ${skills.missingFromCanonical.slice(0, 6).join(', ')}${skills.missingFromCanonical.length > 6 ? ` (+${skills.missingFromCanonical.length - 6} more)` : ''}`,
        sourceEvidence: [
          {
            sourceKey: KEYS.skillsDb,
            label: 'Skills Graph records',
            detail: `${skills.graphCount} skill(s) stored in Skills Graph`,
          },
          {
            sourceKey: KEYS.canonicalProfile,
            label: 'Canonical profile skills',
            detail: `${skills.canonicalCount} skill(s); missing: ${sample.join(', ')}`,
          },
        ],
        affectedRecords: sample.map((s) => `Skill: ${s}`),
        recommendedNextActions: [
          'Queue the Skills Graph import proposal to append missing skills without deleting existing entries.',
          'Refresh the compiled profile snapshot after import so downstream workspaces see updated skills.',
        ],
        recommendedAgent: 'document-agent',
        suggestedActionType: 'sync-skills-graph-to-canonical',
        suggestedActionLabel: 'Propose skills import',
        suggestedPayload: {},
        affectedKeys: [KEYS.skillsDb, KEYS.canonicalProfile],
      })
    );
  }

  // 4. Split or duplicated saved-job storage keys
  if (opportunities.duplicateEntryCount > 0 || opportunities.fragmentedKeyCount > 1) {
    const activeEntries = Object.entries(opportunities.byKeyCounts).filter(([, count]) => count > 0);
    const breakdown = activeEntries.map(([k, count]) => `${k}: ${count}`).join(' · ');
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `consolidate-saved-jobs:${opportunities.unique.length}:${opportunities.duplicateEntryCount}`,
        domain: 'opportunities',
        relatedDomains: ['applications', 'careerPlans'],
        relationshipChain: 'Saved Job Feed Keys -> Primary Saved List -> Career Plan Routes',
        severity: opportunities.duplicateEntryCount > 2 ? 'medium' : 'info',
        title:
          opportunities.duplicateEntryCount > 0
            ? `${opportunities.duplicateEntryCount} duplicate saved job(s) across ${opportunities.fragmentedKeyCount} keys`
            : `Saved jobs split across ${opportunities.fragmentedKeyCount} storage keys`,
        summary:
          'Job bookmarks reside in multiple overlapping browser keys accumulated across feed updates. Consolidating writes one deduplicated list into the primary saved-jobs key without deleting legacy source keys.',
        evidence: `Unique roles: ${opportunities.unique.length} · ${breakdown}`,
        sourceEvidence: activeEntries.map(([k, count]) => ({
          sourceKey: k,
          label: `${count} saved job entry/entries`,
          detail: `Contributes to ${opportunities.unique.length} unique deduplicated opportunities`,
        })),
        affectedRecords: opportunities.duplicateClusters
          .slice(0, 6)
          .map((c) => `${c.title} @ ${c.company} (${c.occurrences}x)`),
        recommendedNextActions: [
          'Review duplicate clusters in Readiness Hub (Jobs tab).',
          'Approve consolidation to write a clean deduplicated primary list.',
        ],
        recommendedAgent: 'opportunity-agent',
        suggestedActionType: 'consolidate-saved-jobs',
        suggestedActionLabel: 'Propose consolidation',
        suggestedPayload: {},
        affectedKeys: [...KEYS.savedJobsAll],
      })
    );
  }

  // 5. Orphaned Career Plan job-route links
  if (careerPlans.exists && careerPlans.orphanedJobRouteIds.length > 0) {
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `prune-orphaned-routes:${careerPlans.orphanedJobRouteIds.map((o) => o.jobId).sort().join('|')}`,
        domain: 'careerPlans',
        relatedDomains: ['opportunities'],
        relationshipChain: 'Saved Jobs -> Career Plan Job-Route Map -> Route Overview',
        severity: 'medium',
        title: `${careerPlans.orphanedJobRouteIds.length} orphaned job-route assignment(s)`,
        summary:
          'One or more Career Plan job assignments reference a removed route or deleted saved opportunity.',
        evidence: careerPlans.orphanedJobRouteIds
          .slice(0, 4)
          .map((o) => `${o.title} @ ${o.company}`)
          .join(', '),
        sourceEvidence: [
          {
            sourceKey: KEYS.careerPlanJobRoutes,
            label: 'Orphaned route assignments',
            detail: `${careerPlans.orphanedJobRouteIds.length} of ${opportunities.jobRouteLinkCount} link(s) point to missing records`,
          },
        ],
        affectedRecords: careerPlans.orphanedJobRouteIds
          .slice(0, 8)
          .map((o) => `${o.title} @ ${o.company} (${o.jobId})`),
        recommendedNextActions: [
          'Approve job-route link cleanup to drop broken references while preserving valid assignments.',
        ],
        recommendedAgent: 'opportunity-agent',
        suggestedActionType: 'prune-orphaned-job-routes',
        suggestedActionLabel: 'Propose link cleanup',
        suggestedPayload: {},
        affectedKeys: [KEYS.careerPlanJobRoutes],
      })
    );
  }

  // 6. Interview Workspace skill gaps untracked in Career Plan
  const untrackedGaps = applications.interviewGaps.filter((g) => !g.trackedInCareerPlan);
  if (careerPlans.exists && untrackedGaps.length > 0) {
    const gapNames = untrackedGaps.slice(0, 8).map((g) => g.gap);
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `sync-interview-gaps:${gapNames.map((g) => g.toLowerCase()).sort().join('|')}`,
        domain: 'applications',
        relatedDomains: ['skills', 'careerPlans'],
        relationshipChain: 'Interview Workspace Gaps -> Career Plan Route Notes -> Task Tracker',
        severity: 'info',
        title: `${untrackedGaps.length} interview skill gap(s) not tracked in Career Plan`,
        summary:
          'Skill gaps logged during interview preparation do not yet appear as follow-up tasks on your active progression route.',
        evidence: gapNames.join(', '),
        sourceEvidence: untrackedGaps.slice(0, 5).map((g) => ({
          sourceKey: KEYS.interviewSessions,
          label: `${g.position} @ ${g.company}`,
          detail: `Untracked gap: ${g.gap}`,
        })),
        affectedRecords: gapNames.map((g) => `Gap: ${g}`),
        recommendedNextActions: [
          `Queue proposal to append ${gapNames.length} gap follow-up item(s) to route "${careerPlans.activeRouteName}".`,
        ],
        recommendedAgent: 'career-strategist',
        suggestedActionType: 'sync-interview-gaps-to-plan',
        suggestedActionLabel: 'Propose gap tasks',
        suggestedPayload: { gaps: gapNames },
        affectedKeys: [KEYS.interviewSessions, KEYS.careerPlanState],
      })
    );
  }

  // 7. Open Career Plan milestone criteria missing from workspace task tracker
  const unsyncedMilestones = careerPlans.openMilestoneTasks.filter((t) => !t.alreadySynced);
  if (careerPlans.exists && unsyncedMilestones.length > 0) {
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `sync-plan-milestones:${unsyncedMilestones.length}`,
        domain: 'careerPlans',
        relatedDomains: ['applications'],
        relationshipChain: 'Career Plan Active Route -> Block Criteria -> Workspace Task List',
        severity: 'info',
        title: `${unsyncedMilestones.length} open Career Plan milestone item(s) not in Tasks`,
        summary:
          'Pending criteria from upcoming stages in your active Career Plan have not been mirrored to the main workspace task tracker.',
        evidence: unsyncedMilestones
          .slice(0, 3)
          .map((m) => `${m.blockTitle}: ${m.text}`)
          .join(' · '),
        sourceEvidence: [
          {
            sourceKey: KEYS.careerPlanState,
            label: `Active route: ${careerPlans.activeRouteName}`,
            detail: `${unsyncedMilestones.length} unchecked criterion item(s) absent from shared tasks`,
          },
        ],
        affectedRecords: unsyncedMilestones.slice(0, 6).map((m) => `${m.blockTitle}: ${m.text}`),
        recommendedNextActions: [
          'Propose task sync to append up to 12 open milestone criteria into the main workspace task list.',
        ],
        recommendedAgent: 'career-strategist',
        suggestedActionType: 'sync-plan-milestones-to-tasks',
        suggestedActionLabel: 'Propose task sync',
        suggestedPayload: {},
        affectedKeys: [KEYS.careerPlanState, KEYS.mainUiWorkspace, KEYS.careerPlanTasks],
      })
    );
  }

  // 8. Linkable canonical Portfolio / Resume evidence missing from Career Plan
  if (careerPlans.exists && careerPlans.linkableCanonicalEvidence.length > 0) {
    const items = careerPlans.linkableCanonicalEvidence;
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `link-evidence:${items.map((i) => i.ref).sort().join('|')}`,
        domain: 'resumes',
        relatedDomains: ['identity', 'careerPlans'],
        relationshipChain: 'Profile / Career Doc Artifacts -> Career Plan Stage Evidence',
        severity: 'info',
        title: `${items.length} unlinked Resume or Portfolio item(s) available as evidence`,
        summary: `Existing stored artifacts are not yet attached to active stage "${items[0].targetBlockTitle}" inside Career Plan.`,
        evidence: items.map((i) => `${i.title} (${i.type})`).join(', '),
        sourceEvidence: items.slice(0, 5).map((i) => ({
          sourceKey: i.type === 'resume' ? KEYS.careerDocWorkspace : KEYS.canonicalProfile,
          label: `${i.title} (${i.type})`,
          detail: `Target stage: ${i.targetBlockTitle}`,
        })),
        affectedRecords: items.map((i) => `${i.title} (${i.type})`),
        recommendedNextActions: [
          `Queue proposal to attach existing artifact links to stage "${items[0].targetBlockTitle}".`,
        ],
        recommendedAgent: 'document-agent',
        suggestedActionType: 'link-evidence-to-career-plan',
        suggestedActionLabel: 'Propose evidence links',
        suggestedPayload: { items },
        affectedKeys: [KEYS.canonicalProfile, KEYS.careerDocWorkspace, KEYS.careerPlanState],
      })
    );
  }

  // 9. Career Plan Main UI overview summary missing or stale
  if (careerPlans.exists && careerPlans.summaryStale) {
    findings.push(
      makeBaseFinding(now, {
        fingerprint: 'refresh-career-plan-summary',
        domain: 'careerPlans',
        relatedDomains: ['identity'],
        relationshipChain: 'Career Plan State -> Summary Cache -> Main UI Overview Card',
        severity: 'medium',
        title: careerPlans.summaryExists
          ? 'Main UI Career Plan summary snapshot is stale'
          : 'Main UI Career Plan summary snapshot has not been written',
        summary: `The cached summary card shown on Main UI differs from the live plan (${careerPlans.summaryDiffFields.join(', ')}).`,
        evidence: `Live active route: ${careerPlans.activeRouteName} · ${careerPlans.currentGrade} ${careerPlans.currentStageTitle} (${careerPlans.progressPct}%)`,
        sourceEvidence: [
          {
            sourceKey: KEYS.careerPlanSummary,
            label: careerPlans.summaryExists ? 'Stale summary fields' : 'Missing summary key',
            detail: careerPlans.summaryDiffFields.join(', ') || 'Not generated yet',
          },
        ],
        affectedRecords: [
          `Route: ${careerPlans.activeRouteName}`,
          ...careerPlans.summaryDiffFields.map((f) => `Field: ${f}`),
        ],
        recommendedNextActions: [
          'Approve summary cache refresh so Main UI displays your live stage and progress.',
        ],
        recommendedAgent: 'career-strategist',
        suggestedActionType: 'refresh-career-plan-summary',
        suggestedActionLabel: 'Propose summary refresh',
        suggestedPayload: {},
        affectedKeys: [KEYS.careerPlanState, KEYS.careerPlanSummary],
      })
    );
  }

  // 10. Employment records missing start dates or bullets (advisory — no fabricated writes)
  if (employment.rolesMissingDates.length > 0 || employment.rolesMissingBullets.length > 0) {
    const sourceEvidence: FindingEvidenceEntry[] = [];
    if (employment.rolesMissingDates.length > 0) {
      sourceEvidence.push({
        sourceKey: KEYS.canonicalProfile,
        label: 'Missing start dates',
        detail: employment.rolesMissingDates.join(', '),
      });
    }
    if (employment.rolesMissingBullets.length > 0) {
      sourceEvidence.push({
        sourceKey: KEYS.canonicalProfile,
        label: 'Missing responsibility bullets',
        detail: employment.rolesMissingBullets.join(', '),
      });
    }
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `employment-incomplete:${employment.rolesMissingDates.length}:${employment.rolesMissingBullets.length}`,
        domain: 'employment',
        relatedDomains: ['resumes', 'applications'],
        relationshipChain: 'Employment Records -> Resume Export & Interview Prep',
        severity: 'info',
        title: 'Incomplete employment chronology or responsibility bullets',
        summary:
          'Some saved role entries omit start dates or bullet statements. Update these manually in Profile so Career Engine never invents dates or metrics.',
        evidence: [
          employment.rolesMissingDates.length
            ? `Missing start date: ${employment.rolesMissingDates.slice(0, 3).join(', ')}`
            : '',
          employment.rolesMissingBullets.length
            ? `Missing bullets: ${employment.rolesMissingBullets.slice(0, 3).join(', ')}`
            : '',
        ]
          .filter(Boolean)
          .join(' · '),
        sourceEvidence,
        affectedRecords: Array.from(
          new Set([...employment.rolesMissingDates, ...employment.rolesMissingBullets])
        ).slice(0, 8),
        recommendedNextActions: [
          'Open the Profile tab to add exact employment start dates and verified accomplishment bullets.',
          'Review the full chronology table inside Readiness Hub -> Identity (#42).',
        ],
        recommendedAgent: 'employment-agent',
        affectedKeys: [KEYS.canonicalProfile],
      })
    );
  }

  // 11. Pending legacy AI profile proposals bridged from profileStore.ts
  for (const legacy of legacyProfileProposals) {
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `legacy-profile-proposal:${legacy.id}`,
        domain: 'identity',
        relatedDomains: ['employment', 'skills'],
        relationshipChain: 'Legacy Profile Proposal Queue -> V2 Approval System -> Canonical Profile',
        severity: 'medium',
        title: `Legacy profile proposal: ${legacy.headline}`,
        summary: legacy.body || 'Pending profile-update proposal emitted by profileStore.ts awaiting approval.',
        evidence: `ID: ${legacy.id} · Tags: ${legacy.tags.join(', ') || 'none'}`,
        sourceEvidence: [
          {
            sourceKey: KEYS.legacyAiProposals,
            label: `Legacy proposal ${legacy.id}`,
            detail: legacy.proposedPatch
              ? `Fields: ${Object.keys(legacy.proposedPatch).join(', ')}`
              : 'Review-only proposal record',
          },
        ],
        affectedRecords: [`Proposal: ${legacy.id}`],
        recommendedNextActions: [
          'Review patched fields in Approvals before approving or rejecting the legacy profile update.',
        ],
        recommendedAgent: 'document-agent',
        suggestedActionType: 'apply-legacy-profile-proposal',
        suggestedActionLabel: 'Queue in Approvals',
        suggestedPayload: { legacyId: legacy.id },
        detectedAt: legacy.createdAt || now,
        affectedKeys: [KEYS.legacyAiProposals, KEYS.canonicalProfile],
      })
    );
  }

  // 12. Real measured localStorage usage pressure
  if (storageUsage.ratioPct >= 65) {
    const mb = (storageUsage.totalBytes / (1024 * 1024)).toFixed(2);
    findings.push(
      makeBaseFinding(now, {
        fingerprint: `storage-pressure:${Math.floor(storageUsage.ratioPct / 5)}`,
        domain: 'resumes',
        relatedDomains: ['applications', 'careerPlans'],
        relationshipChain: 'Browser localStorage Keys -> Cross-Workspace Persistence Quota',
        severity: storageUsage.ratioPct >= 85 ? 'high' : 'medium',
        title: `Browser storage at ${storageUsage.ratioPct}% of estimated 5 MB limit`,
        summary: `Measured storage usage is ${mb} MB across ${storageUsage.keyCount} keys. Export backups and prune old interview session versions if saves fail.`,
        evidence: storageUsage.topKeys
          .slice(0, 3)
          .map((k) => `${k.key} (${Math.round(k.bytes / 1024)} KB)`)
          .join(' · '),
        sourceEvidence: storageUsage.topKeys.slice(0, 4).map((k) => ({
          sourceKey: k.key,
          label: `${Math.round(k.bytes / 1024)} KB`,
          detail: 'Measured UTF-16 byte footprint in localStorage',
        })),
        affectedRecords: storageUsage.topKeys.slice(0, 4).map((k) => k.key),
        recommendedNextActions: [
          'Export a workspace backup snapshot before pruning large historical items.',
          'Review oversized session archives to preserve headroom for write-ahead checkpoints.',
        ],
        recommendedAgent: 'data-steward',
        affectedKeys: storageUsage.topKeys.slice(0, 3).map((k) => k.key),
      })
    );
  }

  // 13. Phase 3 cross-workspace intelligence signals (strictly read-only, grounded in real records)
  if (phase3) {
    const statusIntel = phase3.jobReport?.statusIntelligence;
    if (statusIntel && (statusIntel.overdueCount > 0 || statusIntel.dueSoonCount > 0)) {
      const overdueItems = statusIntel.items.filter((i) => i.bucket === 'overdue');
      const dueItems = statusIntel.items.filter((i) => i.bucket === 'due-soon');
      const combined = [...overdueItems, ...dueItems];
      findings.push(
        makeBaseFinding(now, {
          fingerprint: `phase3-followups:${overdueItems.length}:${dueItems.length}`,
          domain: 'applications',
          relatedDomains: ['opportunities', 'careerPlans'],
          relationshipChain: 'Applications Rail -> Follow-Up Cadence -> Manual Outreach',
          severity: overdueItems.length > 0 ? 'medium' : 'info',
          title:
            overdueItems.length > 0
              ? `${overdueItems.length} overdue and ${dueItems.length} due-soon application follow-up(s)`
              : `${dueItems.length} application follow-up(s) due soon`,
          summary:
            'Based on recorded application activity dates and your configured follow-up thresholds, these applications warrant a manual check-in. Career Engine never sends emails automatically.',
          evidence: combined
            .slice(0, 4)
            .map((i) => `${i.role} @ ${i.company} (${i.daysSinceActivity ?? '?'}d · ${i.bucket})`)
            .join(' · '),
          sourceEvidence: combined.slice(0, 6).map((i) => ({
            sourceKey: i.source || KEYS.mainUiWorkspace,
            label: `${i.role} @ ${i.company}`,
            detail: `${i.status} · ${i.referenceDateLabel}: ${i.referenceDate || 'Unknown'} (${i.daysSinceActivity ?? '?'}d vs ${i.thresholdDays}d threshold)`,
          })),
          affectedRecords: combined.slice(0, 8).map((i) => `${i.role} @ ${i.company}`),
          recommendedNextActions: [
            'Open Readiness Hub -> Jobs (#26) -> Follow-Ups to inspect each timeline and copy a manual follow-up template.',
            'Update application status or notes inside Applications Rail after sending any manual message.',
          ],
          recommendedAgent: 'opportunity-agent',
          affectedKeys: [KEYS.mainUiWorkspace],
        })
      );
    }

    if (statusIntel && statusIntel.dateUnknownCount > 0) {
      const unknownItems = statusIntel.items.filter((i) => i.bucket === 'date-unknown');
      findings.push(
        makeBaseFinding(now, {
          fingerprint: `phase3-followup-dates-unknown:${unknownItems.length}`,
          domain: 'applications',
          relatedDomains: ['opportunities'],
          relationshipChain: 'Applications Rail -> Status Intelligence',
          severity: 'info',
          title: `${unknownItems.length} active application(s) have no recorded activity date`,
          summary:
            'Follow-up urgency is marked Date Unknown for applications without an applied, updated, interview, or follow-up date. Dates are never estimated.',
          evidence: unknownItems
            .slice(0, 4)
            .map((i) => `${i.role} @ ${i.company}`)
            .join(' · '),
          sourceEvidence: unknownItems.slice(0, 5).map((i) => ({
            sourceKey: i.source || KEYS.mainUiWorkspace,
            label: `${i.role} @ ${i.company}`,
            detail: `Status: ${i.status} · Activity date unavailable`,
          })),
          affectedRecords: unknownItems.slice(0, 8).map((i) => `${i.role} @ ${i.company}`),
          recommendedNextActions: [
            'Record an applied or follow-up date on these tracked applications to activate follow-up cadence monitoring.',
          ],
          recommendedAgent: 'opportunity-agent',
          affectedKeys: [KEYS.mainUiWorkspace],
        })
      );
    }

    const missingTextOpps = (phase3.jobReport?.rankedOpportunities || []).filter(
      (o) => !o.hasPostingText
    );
    if (missingTextOpps.length > 0) {
      findings.push(
        makeBaseFinding(now, {
          fingerprint: `phase3-missing-posting-text:${missingTextOpps.length}`,
          domain: 'opportunities',
          relatedDomains: ['skills', 'applications'],
          relationshipChain: 'Saved Opportunities -> Requirement Extraction -> Compatibility Breakdown',
          severity: 'info',
          title: `${missingTextOpps.length} saved opportunity posting(s) lack description text`,
          summary:
            'Skill overlap compatibility cannot be calculated without saved posting text. Paste real job posting text inside Readiness Hub -> Jobs (#26) to inspect requirement alignment.',
          evidence: missingTextOpps
            .slice(0, 4)
            .map((o) => `${o.title} @ ${o.company}`)
            .join(' · '),
          sourceEvidence: missingTextOpps.slice(0, 6).map((o) => ({
            sourceKey: o.sourceKeys[0] || KEYS.primarySavedJobs,
            label: `${o.title} @ ${o.company}`,
            detail: 'Posting text unavailable — skill overlap not scored',
          })),
          affectedRecords: missingTextOpps.slice(0, 8).map((o) => `${o.title} @ ${o.company}`),
          recommendedNextActions: [
            'Select the opportunity in Jobs (#26) and queue an approval-gated posting text attachment.',
          ],
          recommendedAgent: 'opportunity-agent',
          affectedKeys: [KEYS.primarySavedJobs],
        })
      );
    }

    const savedPackages = phase3.savedPackages || [];
    const activeWithoutPkg = (statusIntel?.items || []).filter(
      (i) => i.bucket !== 'closed' && !i.hasSavedPackage
    );
    if (activeWithoutPkg.length > 0) {
      findings.push(
        makeBaseFinding(now, {
          fingerprint: `phase3-active-no-package:${activeWithoutPkg.length}`,
          domain: 'applications',
          relatedDomains: ['resumes', 'opportunities'],
          relationshipChain: 'Applications Rail -> Application Prep Studio (#04)',
          severity: 'info',
          title: `${activeWithoutPkg.length} active application(s) have no saved prep package`,
          summary:
            'Create grounded, manual-only resume tailoring notes, cover letter drafts, and submission checklists inside Readiness Hub -> Application Prep (#04).',
          evidence: activeWithoutPkg
            .slice(0, 4)
            .map((i) => `${i.role} @ ${i.company}`)
            .join(' · '),
          sourceEvidence: activeWithoutPkg.slice(0, 5).map((i) => ({
            sourceKey: i.source || KEYS.mainUiWorkspace,
            label: `${i.role} @ ${i.company}`,
            detail: `Status: ${i.status} · No saved package linked`,
          })),
          affectedRecords: activeWithoutPkg.slice(0, 8).map((i) => `${i.role} @ ${i.company}`),
          recommendedNextActions: [
            'Open Readiness Hub -> Application Prep (#04) to tailor verified bullets and assemble a manual-only package.',
          ],
          recommendedAgent: 'document-agent',
          affectedKeys: [KEYS.mainUiWorkspace],
        })
      );
    }

    const readyToSubmit = savedPackages.filter((p) => p.status === 'ready-to-submit');
    if (readyToSubmit.length > 0) {
      findings.push(
        makeBaseFinding(now, {
          fingerprint: `phase3-ready-manual-submit:${readyToSubmit.length}`,
          domain: 'applications',
          relatedDomains: ['resumes'],
          relationshipChain: 'Application Prep Package -> Manual User Submission',
          severity: 'info',
          title: `${readyToSubmit.length} application package(s) ready for manual submission`,
          summary:
            'Packages marked ready-to-submit must be exported and submitted manually on the employer portal. Automated submission is disabled.',
          evidence: readyToSubmit
            .slice(0, 4)
            .map((p) => `${p.roleTitle} @ ${p.company}`)
            .join(' · '),
          sourceEvidence: readyToSubmit.slice(0, 5).map((p) => ({
            sourceKey: 'career_engine_core_app_packages_v1',
            label: `${p.roleTitle} @ ${p.company}`,
            detail: `Status: ready-to-submit · submissionMode: ${p.submissionMode}`,
          })),
          affectedRecords: readyToSubmit.slice(0, 8).map((p) => `${p.roleTitle} @ ${p.company}`),
          recommendedNextActions: [
            'Export DOCX/PDF/Markdown artifacts in Application Prep (#04), apply externally, then mark status submitted-manually.',
          ],
          recommendedAgent: 'document-agent',
          affectedKeys: ['career_engine_core_app_packages_v1'],
        })
      );
    }

    if (identity.hasCanonical && (phase3.resumeVersionsCount ?? 0) === 0) {
      findings.push(
        makeBaseFinding(now, {
          fingerprint: 'phase3-no-resume-version-snapshot',
          domain: 'resumes',
          relatedDomains: ['identity', 'employment'],
          relationshipChain: 'Canonical Identity -> Immutable Resume Version History (#42)',
          severity: 'info',
          title: 'No baseline resume version snapshot saved yet',
          summary:
            'Capture an initial checksummed snapshot in Readiness Hub -> Identity (#42) -> Resume Versions so future edits and job-tailored drafts can be compared and restored non-destructively.',
          evidence: `Canonical profile active with ${employment.canonicalRoles.length} role(s) and ${skills.canonicalCount} skill(s)`,
          sourceEvidence: [
            {
              sourceKey: KEYS.canonicalProfile,
              label: identity.fullName || 'Canonical profile',
              detail: `${employment.canonicalRoles.length} role(s) available for initial baseline snapshot`,
            },
          ],
          affectedRecords: [identity.fullName || 'Canonical profile'],
          recommendedNextActions: [
            'Open Readiness Hub -> Identity (#42) -> Resume Versions and capture a baseline snapshot.',
          ],
          recommendedAgent: 'document-agent',
          affectedKeys: ['career_engine_core_resume_versions_v1'],
        })
      );
    }
  }

  const order = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return findings;
}

export function buildProposalDraftFromFinding(
  finding: Finding,
  graph: Readonly<ReadOnlyCareerGraph>
): ProposalDraft | null {
  if (!finding.suggestedActionType) return null;
  const payload = finding.suggestedPayload || {};
  switch (finding.suggestedActionType) {
    case 'sync-legacy-profile-mirror':
      return buildCanonicalSyncProposalDraft(
        'legacy-mirror',
        graph,
        payload.fieldSelections as FieldSelectionMap | undefined,
        { id: finding.id, fingerprint: finding.fingerprint }
      );
    case 'refresh-compiled-profile':
      return buildCanonicalSyncProposalDraft(
        'compiled-profile',
        graph,
        payload.fieldSelections as FieldSelectionMap | undefined,
        { id: finding.id, fingerprint: finding.fingerprint }
      );
    case 'sync-skills-graph-to-canonical':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Import ${graph.skills.missingFromCanonical.length} Skills Graph item(s) to Profile`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'skills',
        actionType: 'sync-skills-graph-to-canonical',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.canonicalProfile],
        diff: [
          {
            field: 'canonical.skills',
            before: `${graph.skills.canonicalCount} skill(s)`,
            after: `${graph.skills.canonicalCount + graph.skills.missingFromCanonical.length} skill(s)`,
          },
          {
            field: 'Added preview',
            before: 'Absent from canonical profile',
            after: graph.skills.missingFromCanonical.slice(0, 8).join(', '),
          },
        ],
        payload,
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    case 'consolidate-saved-jobs':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Consolidate ${graph.opportunities.unique.length} unique saved role(s)`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'opportunities',
        actionType: 'consolidate-saved-jobs',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.primarySavedJobs],
        diff: [
          {
            field: KEYS.primarySavedJobs,
            before: `${graph.opportunities.byKeyCounts[KEYS.primarySavedJobs] || 0} entries in primary list`,
            after: `${graph.opportunities.unique.length} deduplicated unique roles`,
          },
        ],
        payload,
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    case 'prune-orphaned-job-routes':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Prune ${graph.careerPlans.orphanedJobRouteIds.length} orphaned job-route link(s)`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'careerPlans',
        actionType: 'prune-orphaned-job-routes',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanJobRoutes],
        diff: [
          {
            field: KEYS.careerPlanJobRoutes,
            before: `${graph.opportunities.jobRouteLinkCount} link(s) (${graph.careerPlans.orphanedJobRouteIds.length} broken)`,
            after: `${Math.max(0, graph.opportunities.jobRouteLinkCount - graph.careerPlans.orphanedJobRouteIds.length)} valid link(s)`,
          },
        ],
        payload,
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    case 'sync-interview-gaps-to-plan': {
      const gaps = Array.isArray(payload.gaps)
        ? payload.gaps.filter((g): g is string => typeof g === 'string')
        : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Track ${gaps.length} interview skill gap(s) in Career Plan`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'careerPlans',
        actionType: 'sync-interview-gaps-to-plan',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanState],
        diff: [
          {
            field: `${graph.careerPlans.activeRouteName || 'Active route'} notes`,
            before: `${gaps.length} gap(s) missing from notes`,
            after: gaps.join(', '),
          },
        ],
        payload: { gaps },
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    }
    case 'sync-plan-milestones-to-tasks': {
      const count = Math.min(
        12,
        graph.careerPlans.openMilestoneTasks.filter((t) => !t.alreadySynced).length
      );
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Sync ${count} open Career Plan milestone item(s) to Tasks`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'careerPlans',
        actionType: 'sync-plan-milestones-to-tasks',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.mainUiWorkspace, KEYS.careerPlanTasks],
        diff: [
          {
            field: 'Workspace task list',
            before: `${count} milestone item(s) un-synced`,
            after: `Append ${count} task item(s) linked to ${graph.careerPlans.activeRouteName}`,
          },
        ],
        payload,
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    }
    case 'link-evidence-to-career-plan': {
      const items = Array.isArray(payload.items)
        ? (payload.items as Array<{
            targetBlockId: string;
            targetBlockTitle?: string;
            title: string;
            type: string;
            ref: string;
          }>)
        : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: `Link ${items.length} Resume/Portfolio artifact(s) to Career Plan`,
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'careerPlans',
        actionType: 'link-evidence-to-career-plan',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanState],
        diff: [
          {
            field: items[0]?.targetBlockTitle || 'Active stage evidence',
            before: `${graph.careerPlans.existingEvidenceLinkCount} existing link(s)`,
            after: `Attach: ${items.map((i) => i.title).join(', ')}`,
          },
        ],
        payload: { items },
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    }
    case 'refresh-career-plan-summary':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: 'Refresh Main UI Career Plan summary snapshot',
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'careerPlans',
        actionType: 'refresh-career-plan-summary',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.careerPlanSummary],
        diff: [
          {
            field: 'Summary snapshot',
            before: graph.careerPlans.summaryDiffFields.join(', '),
            after: `${graph.careerPlans.activeRouteName} · ${graph.careerPlans.currentStageTitle} (${graph.careerPlans.progressPct}%)`,
          },
        ],
        payload,
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    case 'apply-legacy-profile-proposal': {
      const legacyId = String(payload.legacyId || '');
      const legacy = graph.legacyProfileProposals.find((l) => l.id === legacyId);
      const patchKeys = legacy?.proposedPatch ? Object.keys(legacy.proposedPatch) : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        findingFingerprint: finding.fingerprint,
        title: legacy ? `Apply profile proposal: ${legacy.headline}` : finding.title,
        rationale: legacy?.body || finding.summary,
        originAgent: 'document-agent',
        domain: 'identity',
        actionType: 'apply-legacy-profile-proposal',
        riskTier: 'medium',
        reversible: true,
        targetKeys: [KEYS.legacyAiProposals, KEYS.canonicalProfile],
        diff: [
          {
            field: 'Legacy proposal status',
            before: 'pending',
            after: 'approved',
          },
          {
            field: 'Patched canonical fields',
            before: 'Current canonical values',
            after: patchKeys.length ? patchKeys.join(', ') : 'Mark reviewed without field overwrite',
          },
        ],
        payload: { legacyId },
        ttlMs: DEFAULT_PROPOSAL_TTL_MS,
      };
    }
    default:
      return null;
  }
}
