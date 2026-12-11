import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { deepFreeze, estimateLocalStorageUsage } from '../shared/safeJson';
import {
  ALL_DOMAIN_IDS,
  ApplicationPrepPackage,
  DOMAIN_META,
  DomainInventoryRow,
  FieldSelectionMap,
  Finding,
  ReadOnlyCareerGraph,
  RelationshipEdge,
} from '../types';
import { applicationPackagesRepository } from './applicationPackages';
import {
  applicationsRepository,
  careerPlansRepository,
  resumesRepository,
} from './applicationsResumesPlans';
import {
  applySelectiveCompiledProfileRefresh,
  applySelectiveLegacyMirrorSync,
  buildCanonicalSyncComparison,
} from './canonicalSync';
import {
  employmentRepository,
  identityRepository,
  legacyProposalsRepository,
} from './identityAndEmployment';
import {
  assignOpportunityToCareerRoute,
  coverLettersRepository,
  enrichOpportunityDescription,
  evidenceLinksRepository,
  importOpportunitiesIntoPrimary,
  jobSearchPrefsRepository,
  patchCanonicalIdentityFields,
  readCareerRouteSummaries,
  readInterviewSessionSummaries,
  recordLinksRepository,
  resumeVersionsRepository,
} from './phase3Stores';
import {
  briefingsCacheRepository,
  careerDecisionsRepository,
  coordinationTracesRepository,
  dismissedRecommendationsRepository,
  exportWorkspaceBackupEnvelope,
  restoreWorkspaceBackupEntries,
} from './phase4Stores';
import { opportunitiesRepository, skillsRepository } from './skillsAndOpportunities';
import { hasStorageKey } from './storageKeys';

/**
 * Produces a deep-frozen read-only graph spanning all 7 canonical DATA domains
 * plus the P2-01 field-level canonical synchronization comparison.
 * Intelligence agents ONLY ever receive this frozen snapshot.
 */
export function buildReadOnlyCareerGraph(
  correlationId: string,
  bridge?: ShellStorageBridge
): Readonly<ReadOnlyCareerGraph> {
  const capturedAt = new Date().toISOString();
  const identity = identityRepository.read(bridge);
  const syncComparison = buildCanonicalSyncComparison(bridge);
  const employment = employmentRepository.read(bridge);
  const skills = skillsRepository.read(bridge);
  const opportunities = opportunitiesRepository.read();
  const applications = applicationsRepository.read(bridge);
  const resumes = resumesRepository.read();
  const careerPlans = careerPlansRepository.read(bridge);
  const legacyProfileProposals = legacyProposalsRepository.readPending();
  const rawUsage = estimateLocalStorageUsage();
  const ratioPct =
    rawUsage.estimatedQuotaBytes > 0
      ? Math.round((rawUsage.totalBytes / rawUsage.estimatedQuotaBytes) * 1000) / 10
      : 0;

  const recordCounts = {
    identity: identity.hasCanonical || identity.legacyExists ? 1 : 0,
    employment: employment.canonicalRoles.length || employment.legacyRoles.length,
    skills: skills.items.length,
    opportunities: opportunities.unique.length,
    applications: applications.items.length + applications.interviewSessionCount,
    resumes: resumes.items.length,
    careerPlans: careerPlans.exists ? careerPlans.totalBlocks : 0,
  };

  const inventory: DomainInventoryRow[] = ALL_DOMAIN_IDS.map((domain) => {
    const meta = DOMAIN_META[domain];
    const presentKeyCount = meta.backingKeys.filter((k) => hasStorageKey(k)).length;
    const count = recordCounts[domain];
    return {
      domain,
      label: meta.label,
      authorityKey: meta.authorityKey,
      presentKeyCount,
      totalKeyCount: meta.backingKeys.length,
      recordCount: count,
      syncStatus: count === 0 && presentKeyCount === 0 ? 'empty' : 'aligned',
      findingCount: 0,
      lastObservedAt: capturedAt,
    };
  });

  const relationships: RelationshipEdge[] = [
    {
      from: 'identity',
      to: 'employment',
      relation: 'authoritative role history',
      count: employment.canonicalRoles.length,
    },
    {
      from: 'skills',
      to: 'identity',
      relation: 'synced profile competencies',
      count: skills.items.filter(
        (s) => s.sources.includes('skills-graph') && s.sources.includes('canonical-profile')
      ).length,
    },
    {
      from: 'opportunities',
      to: 'careerPlans',
      relation: 'route-assigned roles',
      count: opportunities.jobRouteLinkCount,
    },
    {
      from: 'applications',
      to: 'careerPlans',
      relation: 'tracked interview gaps',
      count: applications.interviewGaps.filter((g) => g.trackedInCareerPlan).length,
    },
    {
      from: 'resumes',
      to: 'careerPlans',
      relation: 'linked evidence artifacts',
      count: careerPlans.existingEvidenceLinkCount,
    },
  ];

  return deepFreeze({
    capturedAt,
    correlationId,
    identity,
    syncComparison,
    employment,
    skills,
    opportunities,
    applications,
    resumes,
    careerPlans,
    legacyProfileProposals,
    storageUsage: {
      totalBytes: rawUsage.totalBytes,
      keyCount: rawUsage.keyCount,
      estimatedQuotaBytes: rawUsage.estimatedQuotaBytes,
      ratioPct,
      topKeys: rawUsage.topKeys,
    },
    inventory,
    relationships,
  });
}

export function attachFindingCountsToInventory(
  graph: Readonly<ReadOnlyCareerGraph>,
  findings: Finding[]
): DomainInventoryRow[] {
  return graph.inventory.map((row) => {
    const count = findings.filter(
      (f) => f.domain === row.domain && f.lifecycleStatus !== 'resolved' && f.lifecycleStatus !== 'dismissed'
    ).length;
    return {
      ...row,
      findingCount: count,
      syncStatus: count > 0 ? 'drift' : row.recordCount === 0 && row.presentKeyCount === 0 ? 'empty' : 'aligned',
    };
  });
}

export function readSavedApplicationPackages(): ApplicationPrepPackage[] {
  return applicationPackagesRepository.list();
}

export const phase3Readers = {
  resumeVersions: () => resumeVersionsRepository.list(),
  evidenceLinks: () => evidenceLinksRepository.list(),
  coverLetters: () => coverLettersRepository.list(),
  jobSearchPrefs: () => jobSearchPrefsRepository.read(),
  recordLinks: () => recordLinksRepository.list(),
  interviewSessions: () => readInterviewSessionSummaries(),
  careerRoutes: () => readCareerRouteSummaries(),
};

export const phase4Readers = {
  decisions: () => careerDecisionsRepository.list(),
  briefings: () => briefingsCacheRepository.list(),
  briefingForKey: (period: 'daily' | 'weekly', periodKey: string) =>
    briefingsCacheRepository.getByPeriodKey(period, periodKey),
  coordinationTraces: () => coordinationTracesRepository.list(),
  dismissedRecsForDay: (dayKey: string) => dismissedRecommendationsRepository.listForDay(dayKey),
  exportBackup: (appVersion = '2.3.0') => exportWorkspaceBackupEnvelope(appVersion),
};

export const phase4CacheWriters = {
  saveBriefing: (record: Parameters<typeof briefingsCacheRepository.save>[0]) =>
    briefingsCacheRepository.save(record),
  saveCoordinationTraces: (runs: Parameters<typeof coordinationTracesRepository.saveAll>[0]) =>
    coordinationTracesRepository.saveAll(runs),
  dismissRecommendationForDay: (dayKey: string, fingerprint: string) =>
    dismissedRecommendationsRepository.dismiss(dayKey, fingerprint),
  clearDismissedRecommendations: () => dismissedRecommendationsRepository.clear(),
};

/**
 * Internal write gateway supplied exclusively to the Operations Executor.
 * Never pass this object to Data Steward agents or UI components.
 */
export const internalDomainWriters = {
  syncLegacyProfileMirror: (bridge?: ShellStorageBridge, fieldSelections?: FieldSelectionMap) =>
    fieldSelections
      ? applySelectiveLegacyMirrorSync(fieldSelections, bridge)
      : identityRepository.syncLegacyMirror(bridge),
  refreshCompiledProfile: (bridge?: ShellStorageBridge, fieldSelections?: FieldSelectionMap) =>
    fieldSelections
      ? applySelectiveCompiledProfileRefresh(fieldSelections, bridge)
      : identityRepository.refreshCompiledProfile(),
  consolidateSavedJobs: () => opportunitiesRepository.consolidateIntoPrimary(),
  pruneOrphanedJobRoutes: () => careerPlansRepository.pruneOrphanedJobRoutes(),
  addInterviewGapsAsRouteNotes: (gaps: string[]) =>
    careerPlansRepository.addInterviewGapsAsRouteNotes(gaps),
  syncOpenMilestonesToWorkspaceTasks: (bridge?: ShellStorageBridge) =>
    careerPlansRepository.syncOpenMilestonesToWorkspaceTasks(bridge),
  linkEvidenceItems: (
    items: Array<{ targetBlockId: string; title: string; type: string; ref: string }>
  ) => careerPlansRepository.linkEvidenceItems(items),
  refreshCareerPlanSummary: (bridge?: ShellStorageBridge) =>
    careerPlansRepository.refreshSummary(bridge),
  syncSkillsGraphIntoCanonical: () => skillsRepository.syncGraphIntoCanonical(),
  applyLegacyProfileProposal: (legacyId: string) =>
    legacyProposalsRepository.markAppliedAndPatchCanonical(legacyId),
  saveApplicationPackage: (pkg: ApplicationPrepPackage) =>
    applicationPackagesRepository.upsert(pkg),
  // Phase 3 approval-gated mutation handlers
  updateCanonicalIdentity: patchCanonicalIdentityFields,
  saveResumeVersion: (input: Parameters<typeof resumeVersionsRepository.save>[0]) =>
    resumeVersionsRepository.save(input),
  updateResumeVersionStatus: (
    id: string,
    status: Parameters<typeof resumeVersionsRepository.updateStatus>[1]
  ) => resumeVersionsRepository.updateStatus(id, status),
  saveEvidenceLink: (input: Parameters<typeof evidenceLinksRepository.upsert>[0]) =>
    evidenceLinksRepository.upsert(input),
  removeEvidenceLink: (id: string) => evidenceLinksRepository.remove(id),
  importJobOpportunities: importOpportunitiesIntoPrimary,
  enrichOpportunityPosting: enrichOpportunityDescription,
  assignJobCareerRoute: assignOpportunityToCareerRoute,
  saveJobSearchPrefs: (prefs: Parameters<typeof jobSearchPrefsRepository.save>[0]) =>
    jobSearchPrefsRepository.save(prefs),
  saveCoverLetterDraft: (input: Parameters<typeof coverLettersRepository.saveRevision>[0]) =>
    coverLettersRepository.saveRevision(input),
  saveRecordLink: (input: Parameters<typeof recordLinksRepository.upsert>[0]) =>
    recordLinksRepository.upsert(input),
  removeRecordLink: (id: string) => recordLinksRepository.remove(id),
  // Phase 4 approval-gated mutation handlers
  saveCareerDecision: (record: Parameters<typeof careerDecisionsRepository.upsert>[0]) =>
    careerDecisionsRepository.upsert(record),
  archiveCareerDecision: (id: string, status: Parameters<typeof careerDecisionsRepository.setStatus>[1] = 'archived') =>
    careerDecisionsRepository.setStatus(id, status),
  restoreWorkspaceBackup: (entries: Record<string, string>) =>
    restoreWorkspaceBackupEntries(entries),
};

export type InternalDomainWriters = typeof internalDomainWriters;
