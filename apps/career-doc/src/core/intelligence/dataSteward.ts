import { KEYS } from '../data/storageKeys';
import { makeCoreId } from '../shared/safeJson';
import type {
  Finding,
  ProposalDraft,
  ReadOnlyCareerGraph,
  StewardStageId,
  StewardStageRecord,
  StewardStageStatus,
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
 * Pure read-only investigation over real persisted records.
 * Emits zero fabricated findings or placeholder health alerts.
 */
export function investigateCareerGraph(graph: Readonly<ReadOnlyCareerGraph>): Finding[] {
  const now = graph.capturedAt;
  const findings: Finding[] = [];

  const { identity, employment, skills, opportunities, applications, careerPlans, legacyProfileProposals, storageUsage } =
    graph;

  // 1. Legacy profile mirror missing bullets[] or drifted identity fields
  if (employment.legacyMissingBulletsCount > 0 || identity.legacyMirroredFieldsDrifted.length > 0) {
    const hasMissingBullets = employment.legacyMissingBulletsCount > 0;
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: `sync-legacy-mirror:${employment.legacyMissingBulletsCount}:${identity.legacyMirroredFieldsDrifted.join(',')}`,
      domain: hasMissingBullets ? 'employment' : 'identity',
      relatedDomains: ['identity', 'employment', 'skills'],
      relationshipChain: 'Canonical Profile -> Legacy Shell Mirror -> XELIME System',
      severity: hasMissingBullets ? 'high' : 'medium',
      title: hasMissingBullets
        ? `${employment.legacyMissingBulletsCount} mirrored role(s) missing bullets array`
        : 'Legacy shell profile mirror differs from canonical profile',
      summary: hasMissingBullets
        ? 'One or more employment entries in the legacy workspace mirror lack a required bullets array, which risks display crashes in legacy modules.'
        : `Mirrored fields out of sync with canonical profile: ${identity.legacyMirroredFieldsDrifted.join(', ')}.`,
      evidence: `Canonical roles: ${employment.canonicalRoles.length} · Legacy roles: ${employment.legacyRoles.length} · Missing bullets[]: ${employment.legacyMissingBulletsCount}`,
      recommendedAgent: 'employment-agent',
      suggestedActionType: 'sync-legacy-profile-mirror',
      suggestedActionLabel: 'Propose mirror sync',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.canonicalProfile, KEYS.mainUiWorkspace],
    });
  }

  // 2. Compiled profile missing or stale
  if (identity.hasCanonical && identity.compiledStale) {
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: 'refresh-compiled-profile',
      domain: 'identity',
      relatedDomains: ['skills', 'resumes'],
      relationshipChain: 'Canonical Profile -> Compiled Profile Snapshot -> Cross-Tab AI Context',
      severity: 'medium',
      title: identity.hasCompiled
        ? 'Compiled profile context is older than canonical profile'
        : 'Compiled profile context snapshot is missing',
      summary:
        'Workspaces requesting the compiled profile snapshot receive an outdated or empty summary until it is regenerated from the canonical master profile.',
      evidence: `Canonical updatedAt: ${identity.updatedAt || 'present'} · Compiled present: ${identity.hasCompiled ? 'yes' : 'no'}`,
      recommendedAgent: 'document-agent',
      suggestedActionType: 'refresh-compiled-profile',
      suggestedActionLabel: 'Propose recompile',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.canonicalProfile, KEYS.compiledProfile],
    });
  }

  // 3. Skills Graph items absent from canonical profile
  if (identity.hasCanonical && skills.missingFromCanonical.length > 0) {
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: `sync-skills-graph:${skills.missingFromCanonical.length}`,
      domain: 'skills',
      relatedDomains: ['identity', 'resumes'],
      relationshipChain: 'Skills Graph -> Canonical Profile -> Interview Skill Match',
      severity: 'medium',
      title: `${skills.missingFromCanonical.length} Skills Graph item(s) missing from Profile`,
      summary:
        'Skills tracked in the Skills Graph are not mirrored inside your canonical profile, which can cause understatement in resume context and interview match checks.',
      evidence: `Examples: ${skills.missingFromCanonical.slice(0, 6).join(', ')}${skills.missingFromCanonical.length > 6 ? ` (+${skills.missingFromCanonical.length - 6} more)` : ''}`,
      recommendedAgent: 'document-agent',
      suggestedActionType: 'sync-skills-graph-to-canonical',
      suggestedActionLabel: 'Propose skills import',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.skillsDb, KEYS.canonicalProfile],
    });
  }

  // 4. Split or duplicated saved-job storage keys
  if (opportunities.duplicateEntryCount > 0 || opportunities.fragmentedKeyCount > 1) {
    const breakdown = Object.entries(opportunities.byKeyCounts)
      .filter(([, count]) => count > 0)
      .map(([k, count]) => `${k}: ${count}`)
      .join(' · ');
    findings.push({
      id: makeCoreId('fnd'),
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
        'Job bookmarks reside in multiple overlapping browser keys accumulated across feed updates. Consolidating creates one deduplicated list inside the primary saved-jobs key.',
      evidence: `Unique roles: ${opportunities.unique.length} · ${breakdown}`,
      recommendedAgent: 'opportunity-agent',
      suggestedActionType: 'consolidate-saved-jobs',
      suggestedActionLabel: 'Propose consolidation',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [...KEYS.savedJobsAll],
    });
  }

  // 5. Orphaned Career Plan job-route links
  if (careerPlans.exists && careerPlans.orphanedJobRouteIds.length > 0) {
    findings.push({
      id: makeCoreId('fnd'),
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
      recommendedAgent: 'opportunity-agent',
      suggestedActionType: 'prune-orphaned-job-routes',
      suggestedActionLabel: 'Propose link cleanup',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.careerPlanJobRoutes],
    });
  }

  // 6. Interview Workspace skill gaps untracked in Career Plan
  const untrackedGaps = applications.interviewGaps.filter((g) => !g.trackedInCareerPlan);
  if (careerPlans.exists && untrackedGaps.length > 0) {
    const gapNames = untrackedGaps.slice(0, 8).map((g) => g.gap);
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: `sync-interview-gaps:${gapNames.map((g) => g.toLowerCase()).sort().join('|')}`,
      domain: 'applications',
      relatedDomains: ['skills', 'careerPlans'],
      relationshipChain: 'Interview Workspace Gaps -> Career Plan Route Notes -> Task Tracker',
      severity: 'info',
      title: `${untrackedGaps.length} interview skill gap(s) not tracked in Career Plan`,
      summary:
        'Skill gaps logged during interview preparation do not yet appear as follow-up tasks on your active progression route.',
      evidence: gapNames.join(', '),
      recommendedAgent: 'career-strategist',
      suggestedActionType: 'sync-interview-gaps-to-plan',
      suggestedActionLabel: 'Propose gap tasks',
      suggestedPayload: { gaps: gapNames },
      detectedAt: now,
      affectedKeys: [KEYS.interviewSessions, KEYS.careerPlanState],
    });
  }

  // 7. Open Career Plan milestone criteria missing from workspace task tracker
  const unsyncedMilestones = careerPlans.openMilestoneTasks.filter((t) => !t.alreadySynced);
  if (careerPlans.exists && unsyncedMilestones.length > 0) {
    findings.push({
      id: makeCoreId('fnd'),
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
      recommendedAgent: 'career-strategist',
      suggestedActionType: 'sync-plan-milestones-to-tasks',
      suggestedActionLabel: 'Propose task sync',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.careerPlanState, KEYS.mainUiWorkspace, KEYS.careerPlanTasks],
    });
  }

  // 8. Linkable canonical Portfolio / Resume evidence missing from Career Plan
  if (careerPlans.exists && careerPlans.linkableCanonicalEvidence.length > 0) {
    const items = careerPlans.linkableCanonicalEvidence;
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: `link-evidence:${items.map((i) => i.ref).sort().join('|')}`,
      domain: 'resumes',
      relatedDomains: ['identity', 'careerPlans'],
      relationshipChain: 'Profile / Career Doc Artifacts -> Career Plan Stage Evidence',
      severity: 'info',
      title: `${items.length} unlinked Resume or Portfolio item(s) available as evidence`,
      summary: `Existing stored artifacts are not yet attached to active stage "${items[0].targetBlockTitle}" inside Career Plan.`,
      evidence: items.map((i) => `${i.title} (${i.type})`).join(', '),
      recommendedAgent: 'document-agent',
      suggestedActionType: 'link-evidence-to-career-plan',
      suggestedActionLabel: 'Propose evidence links',
      suggestedPayload: { items },
      detectedAt: now,
      affectedKeys: [KEYS.canonicalProfile, KEYS.careerDocWorkspace, KEYS.careerPlanState],
    });
  }

  // 9. Career Plan Main UI overview summary missing or stale
  if (careerPlans.exists && careerPlans.summaryStale) {
    findings.push({
      id: makeCoreId('fnd'),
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
      recommendedAgent: 'career-strategist',
      suggestedActionType: 'refresh-career-plan-summary',
      suggestedActionLabel: 'Propose summary refresh',
      suggestedPayload: {},
      detectedAt: now,
      affectedKeys: [KEYS.careerPlanState, KEYS.careerPlanSummary],
    });
  }

  // 10. Employment records missing start dates or bullets (advisory — no fabricated writes)
  if (employment.rolesMissingDates.length > 0 || employment.rolesMissingBullets.length > 0) {
    findings.push({
      id: makeCoreId('fnd'),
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
      recommendedAgent: 'employment-agent',
      detectedAt: now,
      affectedKeys: [KEYS.canonicalProfile],
    });
  }

  // 11. Pending legacy AI profile proposals bridged from profileStore.ts
  for (const legacy of legacyProfileProposals) {
    findings.push({
      id: makeCoreId('fnd'),
      fingerprint: `legacy-profile-proposal:${legacy.id}`,
      domain: 'identity',
      relatedDomains: ['employment', 'skills'],
      relationshipChain: 'Legacy Profile Proposal Queue -> V2 Approval System -> Canonical Profile',
      severity: 'medium',
      title: `Legacy profile proposal: ${legacy.headline}`,
      summary: legacy.body || 'Pending profile-update proposal emitted by profileStore.ts awaiting approval.',
      evidence: `ID: ${legacy.id} · Tags: ${legacy.tags.join(', ') || 'none'}`,
      recommendedAgent: 'document-agent',
      suggestedActionType: 'apply-legacy-profile-proposal',
      suggestedActionLabel: 'Queue in Approvals',
      suggestedPayload: { legacyId: legacy.id },
      detectedAt: legacy.createdAt || now,
      affectedKeys: [KEYS.legacyAiProposals, KEYS.canonicalProfile],
    });
  }

  // 12. Real measured localStorage usage pressure
  if (storageUsage.ratioPct >= 65) {
    const mb = (storageUsage.totalBytes / (1024 * 1024)).toFixed(2);
    findings.push({
      id: makeCoreId('fnd'),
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
      recommendedAgent: 'data-steward',
      detectedAt: now,
      affectedKeys: storageUsage.topKeys.slice(0, 3).map((k) => k.key),
    });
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
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        title: 'Synchronize legacy shell profile mirror',
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: finding.domain,
        actionType: 'sync-legacy-profile-mirror',
        riskTier: 'medium',
        reversible: true,
        targetKeys: [KEYS.mainUiWorkspace],
        diff: [
          {
            field: 'Legacy identity fields',
            before: graph.identity.legacyMirroredFieldsDrifted.join(', ') || 'Matched',
            after: 'Mirrored from canonical profile',
          },
          {
            field: 'Mirrored role bullets[] arrays',
            before: `${graph.employment.legacyMissingBulletsCount} role(s) missing bullets[]`,
            after: '0 missing bullets[] arrays',
          },
        ],
        payload,
      };
    case 'refresh-compiled-profile':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
        title: 'Refresh compiled AI profile snapshot',
        rationale: finding.summary,
        originAgent: finding.recommendedAgent,
        domain: 'identity',
        actionType: 'refresh-compiled-profile',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.compiledProfile],
        diff: [
          {
            field: KEYS.compiledProfile,
            before: graph.identity.hasCompiled ? 'Older than canonical record' : 'Missing',
            after: `Rebuilt for ${graph.identity.fullName || 'canonical profile'} (${graph.skills.canonicalCount} skills)`,
          },
        ],
        payload,
      };
    case 'sync-skills-graph-to-canonical':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    case 'consolidate-saved-jobs':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    case 'prune-orphaned-job-routes':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    case 'sync-interview-gaps-to-plan': {
      const gaps = Array.isArray(payload.gaps)
        ? payload.gaps.filter((g): g is string => typeof g === 'string')
        : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    }
    case 'link-evidence-to-career-plan': {
      const items = Array.isArray(payload.items)
        ? (payload.items as Array<{ targetBlockId: string; targetBlockTitle?: string; title: string; type: string; ref: string }>)
        : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    }
    case 'refresh-career-plan-summary':
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    case 'apply-legacy-profile-proposal': {
      const legacyId = String(payload.legacyId || '');
      const legacy = graph.legacyProfileProposals.find((l) => l.id === legacyId);
      const patchKeys = legacy?.proposedPatch ? Object.keys(legacy.proposedPatch) : [];
      return {
        fingerprint: finding.fingerprint,
        findingId: finding.id,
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
      };
    }
    default:
      return null;
  }
}
