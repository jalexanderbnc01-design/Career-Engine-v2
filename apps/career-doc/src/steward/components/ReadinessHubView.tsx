import React, { useEffect, useState } from 'react';
import { Briefcase, FileCheck2, UserCheck } from 'lucide-react';
import type {
  ApplicationPrepPackage,
  CanonicalIdentityPatch,
  CoreSnapshot,
  CoverLetterRevision,
  CoverLetterStatus,
  CoverLetterTone,
  EvidenceSourceKind,
  EvidenceTargetKind,
  FieldSelectionMap,
  JobSearchPreferences,
  ParsedJobImportRow,
  RecordEntityType,
  ResumeVersionContent,
  ResumeVersionRecord,
  ResumeVersionStatus,
  StewardViewId,
} from '../../core/types';
import { ApplicationPrepStudioView } from './ApplicationPrepStudioView';
import { IdentityChallengeView } from './IdentityChallengeView';
import { JobsCommandCenterView } from './JobsCommandCenterView';

type ReadinessSubTab = 'identity' | 'jobs' | 'prep';

function decodeSubTabFromItemId(itemId?: string): ReadinessSubTab | null {
  if (!itemId) return null;
  if (
    itemId.startsWith('rver:') ||
    itemId.startsWith('evl:') ||
    itemId.startsWith('tab:identity')
  ) {
    return 'identity';
  }
  if (
    itemId.startsWith('job:') ||
    itemId.startsWith('followup:') ||
    itemId.startsWith('tab:jobs')
  ) {
    return 'jobs';
  }
  if (
    itemId.startsWith('pkg:') ||
    itemId.startsWith('clet:') ||
    itemId.startsWith('tab:prep')
  ) {
    return 'prep';
  }
  return null;
}

export interface ReadinessHubViewProps {
  snapshot: CoreSnapshot;
  focusedItemId?: string;
  onQueueSyncProposal: (
    target: 'legacy-mirror' | 'compiled-profile',
    selections?: FieldSelectionMap
  ) => void;
  onQueueConsolidateJobs: () => void;
  onGeneratePackage: (
    opportunityId: string,
    resumeId?: string,
    userNotes?: string
  ) => Promise<ApplicationPrepPackage | null>;
  onQueueSavePackage: (pkg: ApplicationPrepPackage) => void;
  onQueueUpdateIdentity: (patch: CanonicalIdentityPatch) => void;
  onQueueSaveResumeVersion: (input: {
    label: string;
    sourceResumeId: string;
    sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
    targetRole: string;
    targetOpportunityId?: string;
    parentVersionId?: string;
    notes?: string;
    content: ResumeVersionContent;
    alsoCreateCareerDocDraft?: boolean;
  }) => void;
  onQueueUpdateVersionStatus: (versionId: string, status: ResumeVersionStatus) => void;
  onQueueSaveEvidenceLink: (input: {
    fromKind: EvidenceSourceKind;
    fromId: string;
    fromLabel: string;
    toKind: EvidenceTargetKind;
    toId: string;
    toLabel: string;
    toRef: string;
    note?: string;
  }) => void;
  onQueueRemoveEvidenceLink: (linkId: string) => void;
  onQueueImportJobs: (rows: ParsedJobImportRow[]) => void;
  onQueueEnrichOpportunity: (input: {
    opportunityId: string;
    title: string;
    company: string;
    location?: string;
    url?: string;
    description: string;
  }) => void;
  onQueueAssignRoute: (input: {
    jobId: string;
    title: string;
    company: string;
    routeId: string;
    routeName: string;
    source?: string;
  }) => void;
  onQueueSavePrefs: (prefs: JobSearchPreferences) => void;
  onQueueSaveCoverLetter: (input: {
    id?: string;
    title: string;
    company: string;
    roleTitle: string;
    opportunityId?: string;
    applicationId?: string;
    status?: CoverLetterStatus;
    revision: Omit<CoverLetterRevision, 'revision' | 'createdAt'>;
  }) => void;
  onDraftTailoredSummary: (
    opportunityId: string,
    selectedBulletIds: readonly string[],
    selectedSkills: readonly string[]
  ) => Promise<{
    headline: string;
    summary: string;
    source: 'configured-ai' | 'local-deterministic';
    providerLabel: string;
  } | null>;
  onDraftCoverLetterRevision: (
    opportunityId: string,
    selectedBulletIds: readonly string[],
    tone: CoverLetterTone,
    userNotes?: string
  ) => Promise<Omit<CoverLetterRevision, 'revision' | 'createdAt'> | null>;
  onQueueRecordLink: (input: {
    fromType: RecordEntityType;
    fromId: string;
    fromLabel: string;
    toType: RecordEntityType;
    toId: string;
    toLabel: string;
    relation?: string;
  }) => void;
  onQueueRemoveRecordLink: (linkId: string) => void;
  onNavigateView: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onFlash?: (kind: 'info' | 'success' | 'error', text: string) => void;
}

export const ReadinessHubView: React.FC<ReadinessHubViewProps> = ({
  snapshot,
  focusedItemId,
  onQueueSyncProposal,
  onQueueConsolidateJobs,
  onGeneratePackage,
  onQueueSavePackage,
  onQueueUpdateIdentity,
  onQueueSaveResumeVersion,
  onQueueUpdateVersionStatus,
  onQueueSaveEvidenceLink,
  onQueueRemoveEvidenceLink,
  onQueueImportJobs,
  onQueueEnrichOpportunity,
  onQueueAssignRoute,
  onQueueSavePrefs,
  onQueueSaveCoverLetter,
  onDraftTailoredSummary,
  onDraftCoverLetterRevision,
  onQueueRecordLink,
  onQueueRemoveRecordLink,
  onNavigateView,
  onNavigateTab,
  onFlash,
}) => {
  const [subTab, setSubTab] = useState<ReadinessSubTab>(
    () => decodeSubTabFromItemId(focusedItemId) || 'identity'
  );
  const [handoffPrepOppId, setHandoffPrepOppId] = useState<string | undefined>(undefined);
  const [handoffQualityOppId, setHandoffQualityOppId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const decoded = decodeSubTabFromItemId(focusedItemId);
    if (decoded) {
      setSubTab(decoded);
    }
  }, [focusedItemId]);

  const tabs: Array<{
    id: ReadinessSubTab;
    label: string;
    meta: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'identity',
      label: 'Identity (#42)',
      meta: `${snapshot.resumeVersions.length} ver · ${snapshot.evidenceLinks.length} links`,
      icon: UserCheck,
    },
    {
      id: 'jobs',
      label: 'Jobs (#26)',
      meta: `${snapshot.jobReport?.totalUniqueOpportunities ?? 0} roles · ${snapshot.counts.followUpsDue} due`,
      icon: Briefcase,
    },
    {
      id: 'prep',
      label: 'Application Prep (#04)',
      meta: `${snapshot.savedPackages.length} pkg · ${snapshot.coverLetters.length} letters`,
      icon: FileCheck2,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="ds-display text-[16px] font-semibold text-[#ECEFF4]">
            Readiness Hub
          </h2>
          <p className="text-[12px] text-[#7C8696]">
            Native career workflows for professional identity (#42), job search command center (#26), and manual-only application preparation (#04).
          </p>
        </div>
      </div>

      {/* Primary 3-tab flat segmented bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#2B3038] bg-[#171A1F] divide-y sm:divide-y-0 sm:divide-x divide-[#2B3038]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-[#22262C] text-[#ECEFF4]'
                  : 'text-[#A6AFBC] hover:bg-[#1C2026] hover:text-[#ECEFF4]'
              }`}
            >
              <span className="inline-flex items-center gap-2 text-[12.5px] font-medium whitespace-nowrap">
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#60A5FA]' : 'text-[#7C8696]'}`} />
                {tab.label}
              </span>
              <span className="ds-mono tabular-nums text-[11px] text-[#7C8696] whitespace-nowrap">
                {tab.meta}
              </span>
            </button>
          );
        })}
      </div>

      {subTab === 'identity' && (
        <IdentityChallengeView
          snapshot={snapshot}
          focusedItemId={focusedItemId}
          initialQualityOppId={handoffQualityOppId}
          onQueueSyncProposal={onQueueSyncProposal}
          onQueueUpdateIdentity={onQueueUpdateIdentity}
          onQueueSaveResumeVersion={onQueueSaveResumeVersion}
          onQueueUpdateVersionStatus={onQueueUpdateVersionStatus}
          onQueueSaveEvidenceLink={onQueueSaveEvidenceLink}
          onQueueRemoveEvidenceLink={onQueueRemoveEvidenceLink}
          onNavigateTab={onNavigateTab}
          onFlash={onFlash}
        />
      )}

      {subTab === 'jobs' && (
        <JobsCommandCenterView
          snapshot={snapshot}
          focusedItemId={focusedItemId}
          onQueueImportJobs={onQueueImportJobs}
          onQueueConsolidateJobs={onQueueConsolidateJobs}
          onQueueEnrichOpportunity={onQueueEnrichOpportunity}
          onQueueAssignRoute={onQueueAssignRoute}
          onQueueSavePrefs={onQueueSavePrefs}
          onQueueRecordLink={onQueueRecordLink}
          onQueueRemoveRecordLink={onQueueRemoveRecordLink}
          onOpenPrepForOpportunity={(oppId) => {
            setHandoffPrepOppId(oppId);
            setSubTab('prep');
          }}
          onOpenQualityForOpportunity={(oppId) => {
            setHandoffQualityOppId(oppId);
            setSubTab('identity');
          }}
          onNavigateView={onNavigateView}
          onNavigateTab={onNavigateTab}
          onFlash={onFlash}
        />
      )}

      {subTab === 'prep' && (
        <ApplicationPrepStudioView
          snapshot={snapshot}
          initialOpportunityId={handoffPrepOppId}
          focusedItemId={focusedItemId}
          onGeneratePackage={onGeneratePackage}
          onQueueSavePackage={onQueueSavePackage}
          onQueueSaveResumeVersion={onQueueSaveResumeVersion}
          onQueueSaveCoverLetter={onQueueSaveCoverLetter}
          onDraftTailoredSummary={onDraftTailoredSummary}
          onDraftCoverLetterRevision={onDraftCoverLetterRevision}
          onQueueRecordLink={onQueueRecordLink}
          onQueueRemoveRecordLink={onQueueRemoveRecordLink}
          onNavigateView={onNavigateView}
          onNavigateTab={onNavigateTab}
          onFlash={onFlash}
        />
      )}
    </div>
  );
};
