import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { deepFreeze, estimateLocalStorageUsage } from '../shared/safeJson';
import {
  ALL_DOMAIN_IDS,
  DOMAIN_META,
  DomainInventoryRow,
  Finding,
  ReadOnlyCareerGraph,
  RelationshipEdge,
} from '../types';
import {
  applicationsRepository,
  careerPlansRepository,
  resumesRepository,
} from './applicationsResumesPlans';
import {
  employmentRepository,
  identityRepository,
  legacyProposalsRepository,
} from './identityAndEmployment';
import { opportunitiesRepository, skillsRepository } from './skillsAndOpportunities';
import { hasStorageKey } from './storageKeys';

/**
 * Produces a deep-frozen read-only graph spanning all 7 canonical DATA domains.
 * Intelligence agents ONLY ever receive this frozen snapshot and have zero
 * import or runtime reference to repository write handles.
 */
export function buildReadOnlyCareerGraph(
  correlationId: string,
  bridge?: ShellStorageBridge
): Readonly<ReadOnlyCareerGraph> {
  const capturedAt = new Date().toISOString();
  const identity = identityRepository.read(bridge);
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
    const count = findings.filter((f) => f.domain === row.domain).length;
    return {
      ...row,
      findingCount: count,
      syncStatus: count > 0 ? 'drift' : row.recordCount === 0 && row.presentKeyCount === 0 ? 'empty' : 'aligned',
    };
  });
}

/**
 * Internal write gateway supplied exclusively to the Operations Executor.
 * Never pass this object to Data Steward agents or UI components.
 */
export const internalDomainWriters = {
  syncLegacyProfileMirror: (bridge?: ShellStorageBridge) =>
    identityRepository.syncLegacyMirror(bridge),
  refreshCompiledProfile: () => identityRepository.refreshCompiledProfile(),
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
};

export type InternalDomainWriters = typeof internalDomainWriters;
