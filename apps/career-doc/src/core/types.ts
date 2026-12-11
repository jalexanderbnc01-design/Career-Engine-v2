export type DomainId =
  | 'identity'
  | 'employment'
  | 'skills'
  | 'opportunities'
  | 'applications'
  | 'resumes'
  | 'careerPlans';

export const DOMAIN_META: Record<
  DomainId,
  { label: string; shortLabel: string; authorityKey: string; backingKeys: string[] }
> = {
  identity: {
    label: 'Professional Identity',
    shortLabel: 'Identity',
    authorityKey: 'career_engine_canonical_profile_v1',
    backingKeys: [
      'career_engine_canonical_profile_v1',
      'career_engine_compiled_profile_v1',
      'career_engine_workspace_v1',
      'xelime-career-workspace-v2',
    ],
  },
  employment: {
    label: 'Employment Records',
    shortLabel: 'Employment',
    authorityKey: 'career_engine_canonical_profile_v1',
    backingKeys: [
      'career_engine_canonical_profile_v1',
      'xelime-career-workspace-v2',
      'career-progression-workspace-v1',
    ],
  },
  skills: {
    label: 'Skills & Qualifications',
    shortLabel: 'Skills',
    authorityKey: 'career_launch_system_db_v2',
    backingKeys: [
      'career_launch_system_db_v2',
      'career_engine_canonical_profile_v1',
      'career_engine_workspace_v1',
      'xelime-career-workspace-v2',
    ],
  },
  opportunities: {
    label: 'Job Opportunities',
    shortLabel: 'Opportunities',
    authorityKey: 'career_engine_saved_jobs_v1',
    backingKeys: [
      'career_engine_saved_jobs_v1',
      'career_engine_columbus_saved_jobs_v1',
      'columbus_jobs_saved_v1',
      'xelime-saved-jobs-v1',
      'career_engine_career_plan_job_routes_v1',
    ],
  },
  applications: {
    label: 'Applications',
    shortLabel: 'Applications',
    authorityKey: 'xelime-career-workspace-v2',
    backingKeys: [
      'xelime-career-workspace-v2',
      'career_engine_workspace_v1',
      'career_engine_interview_sessions_v1',
    ],
  },
  resumes: {
    label: 'Resumes',
    shortLabel: 'Resumes',
    authorityKey: 'career_engine_workspace_v1',
    backingKeys: ['career_engine_workspace_v1', 'career_engine_interview_sessions_v1'],
  },
  careerPlans: {
    label: 'Career Plans',
    shortLabel: 'Career Plans',
    authorityKey: 'career-progression-workspace-v1',
    backingKeys: [
      'career-progression-workspace-v1',
      'career_engine_career_plan_summary_v1',
      'career_engine_career_plan_job_routes_v1',
      'career_engine_career_plan_tasks_v1',
    ],
  },
};

export const ALL_DOMAIN_IDS: DomainId[] = [
  'identity',
  'employment',
  'skills',
  'opportunities',
  'applications',
  'resumes',
  'careerPlans',
];

export type PermissionScope = 'read' | 'propose' | 'write';
export type PermissionMode = 'auto' | 'require-approval' | 'deny';

export type DomainPermissionPolicy = Record<PermissionScope, PermissionMode>;
export type PermissionMatrix = Record<DomainId, DomainPermissionPolicy>;

export type AgentId =
  | 'data-steward'
  | 'career-strategist'
  | 'opportunity-agent'
  | 'document-agent'
  | 'employment-agent';

export interface AgentDescriptor {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  readDomains: DomainId[];
  executionAuthority: 'propose-only';
}

export type StewardStageId =
  | 'observe'
  | 'understand'
  | 'investigate'
  | 'delegate'
  | 'propose'
  | 'request-approval'
  | 'execute'
  | 'verify'
  | 'remember'
  | 'recover';

export type StewardStageStatus = 'idle' | 'active' | 'done' | 'waiting' | 'attention';

export interface StewardStageRecord {
  id: StewardStageId;
  label: string;
  status: StewardStageStatus;
  detail: string;
  updatedAt: string | null;
}

export type CoreSeverity = 'high' | 'medium' | 'info';

export interface CoreEventRecord {
  id: string;
  channel: string;
  source: 'core' | 'dom-bridge' | 'storage' | 'executor' | 'steward';
  correlationId: string;
  summary: string;
  timestamp: string;
  affectedDomains: DomainId[];
}

export interface CoreErrorRecord {
  id: string;
  severity: 'error' | 'warning';
  source: string;
  message: string;
  correlationId?: string;
  timestamp: string;
}

export interface ServiceDescriptor {
  id: string;
  layer: 'core' | 'data' | 'intelligence' | 'operations' | 'workspaces';
  name: string;
  version: string;
  status: 'active' | 'degraded' | 'stopped';
  registeredAt: string;
  notes: string;
}

export interface WorkspaceAdapterDescriptor {
  id: string;
  tabId?: string;
  name: string;
  mountType: 'shell-native' | 'direct-shadow-esm' | 'subapp-iframe' | 'legacy-static-readonly';
  integrationStatus: 'connected' | 'bridged' | 'read-only';
  ownedDomains: DomainId[];
  emittedEvents: string[];
  notes: string;
  canNavigate: boolean;
}

export interface NormalizedIdentity {
  fullName: string;
  headline: string;
  location: string;
  email: string;
  phone: string;
  bio: string;
  updatedAt: string | null;
  hasCanonical: boolean;
  hasCompiled: boolean;
  compiledStale: boolean;
  legacyName: string;
  legacyTitle: string;
  legacyLocation: string;
  legacyExists: boolean;
  legacyMirroredFieldsDrifted: string[];
}

export interface NormalizedEmploymentRecord {
  id: string;
  company: string;
  title: string;
  startDate: string;
  endDate: string;
  bullets: string[];
  source: 'canonical' | 'legacy-mirror' | 'career-plan';
  missingBulletsArrayInLegacy?: boolean;
}

export interface NormalizedSkillRecord {
  name: string;
  normalized: string;
  level: string;
  category: string;
  sources: string[];
}

export interface NormalizedOpportunityRecord {
  id: string;
  dedupeKey: string;
  title: string;
  company: string;
  location: string;
  status: string;
  url: string;
  sourceKeys: string[];
  raw: Record<string, unknown>;
}

export interface NormalizedApplicationRecord {
  id: string;
  company: string;
  role: string;
  status: string;
  source: string;
  hasInterviewSession: boolean;
  hasCareerPlanRoute: boolean;
}

export interface NormalizedResumeRecord {
  id: string;
  title: string;
  updatedAt: string | null;
  source: string;
}

export interface CareerPlanOverviewMetrics {
  exists: boolean;
  activeRouteId: string;
  activeRouteName: string;
  currentStageTitle: string;
  currentGrade: string;
  progressPct: number;
  doneBlocks: number;
  totalBlocks: number;
  openMilestoneTasks: Array<{ id: string; blockTitle: string; text: string; alreadySynced: boolean }>;
  existingEvidenceLinkCount: number;
  linkableCanonicalEvidence: Array<{
    targetBlockId: string;
    targetBlockTitle: string;
    title: string;
    type: string;
    ref: string;
  }>;
  orphanedJobRouteIds: Array<{ jobId: string; title: string; company: string }>;
  summaryExists: boolean;
  summaryStale: boolean;
  summaryDiffFields: string[];
}

export interface InterviewGapSummary {
  sessionId: string;
  company: string;
  position: string;
  gap: string;
  trackedInCareerPlan: boolean;
}

export interface LegacyProfileProposalSummary {
  id: string;
  headline: string;
  body: string;
  tags: string[];
  status: string;
  createdAt: string;
  proposedPatch?: Record<string, unknown>;
}

export interface DomainInventoryRow {
  domain: DomainId;
  label: string;
  authorityKey: string;
  presentKeyCount: number;
  totalKeyCount: number;
  recordCount: number;
  syncStatus: 'aligned' | 'drift' | 'empty';
  findingCount: number;
  lastObservedAt: string;
}

export interface RelationshipEdge {
  from: DomainId;
  to: DomainId;
  relation: string;
  count: number;
}

export interface ReadOnlyCareerGraph {
  capturedAt: string;
  correlationId: string;
  identity: NormalizedIdentity;
  employment: {
    canonicalRoles: NormalizedEmploymentRecord[];
    legacyRoles: NormalizedEmploymentRecord[];
    legacyMissingBulletsCount: number;
    rolesMissingDates: string[];
    rolesMissingBullets: string[];
  };
  skills: {
    items: NormalizedSkillRecord[];
    graphCount: number;
    canonicalCount: number;
    legacyCount: number;
    missingFromCanonical: string[];
  };
  opportunities: {
    unique: NormalizedOpportunityRecord[];
    duplicateEntryCount: number;
    fragmentedKeyCount: number;
    byKeyCounts: Record<string, number>;
    jobRouteLinkCount: number;
  };
  applications: {
    items: NormalizedApplicationRecord[];
    interviewSessionCount: number;
    interviewGaps: InterviewGapSummary[];
  };
  resumes: {
    items: NormalizedResumeRecord[];
    canonicalPortfolioCount: number;
  };
  careerPlans: CareerPlanOverviewMetrics;
  legacyProfileProposals: LegacyProfileProposalSummary[];
  storageUsage: {
    totalBytes: number;
    keyCount: number;
    estimatedQuotaBytes: number;
    ratioPct: number;
    topKeys: Array<{ key: string; bytes: number }>;
  };
  inventory: DomainInventoryRow[];
  relationships: RelationshipEdge[];
}

export type ProposalActionType =
  | 'sync-legacy-profile-mirror'
  | 'refresh-compiled-profile'
  | 'consolidate-saved-jobs'
  | 'prune-orphaned-job-routes'
  | 'sync-interview-gaps-to-plan'
  | 'sync-plan-milestones-to-tasks'
  | 'link-evidence-to-career-plan'
  | 'refresh-career-plan-summary'
  | 'sync-skills-graph-to-canonical'
  | 'apply-legacy-profile-proposal';

export interface DiffLine {
  field: string;
  before: string;
  after: string;
}

export interface Finding {
  id: string;
  fingerprint: string;
  domain: DomainId;
  relatedDomains: DomainId[];
  relationshipChain: string;
  severity: CoreSeverity;
  title: string;
  summary: string;
  evidence: string;
  recommendedAgent: AgentId;
  suggestedActionType?: ProposalActionType;
  suggestedActionLabel?: string;
  suggestedPayload?: Record<string, unknown>;
  detectedAt: string;
  affectedKeys: string[];
}

export interface ProposalDraft {
  fingerprint: string;
  findingId?: string;
  title: string;
  rationale: string;
  originAgent: AgentId;
  domain: DomainId;
  actionType: ProposalActionType;
  riskTier: 'low' | 'medium';
  reversible: boolean;
  targetKeys: string[];
  diff: DiffLine[];
  payload: Record<string, unknown>;
}

export type ProposalStatus =
  | 'pending'
  | 'approved'
  | 'deferred'
  | 'rejected'
  | 'executed'
  | 'failed'
  | 'blocked';

export interface ApprovalAuthorization {
  token: string;
  approvedBy: 'user' | 'policy-auto';
  approvedAt: string;
  note: string;
}

export interface ProposalRecord extends ProposalDraft {
  id: string;
  status: ProposalStatus;
  createdAt: string;
  updatedAt: string;
  correlationId: string;
  decisionNote?: string;
  authorization?: ApprovalAuthorization;
  executionHistoryId?: string;
  lastError?: string;
}

export type CoreTaskStatus =
  | 'queued'
  | 'running'
  | 'waiting-approval'
  | 'completed'
  | 'failed'
  | 'interrupted';

export interface TaskRecord {
  id: string;
  title: string;
  kind: 'inspection' | 'delegation' | 'proposal-execution' | 'rollback' | 'recovery';
  status: CoreTaskStatus;
  actor: AgentId | 'user' | 'core-lifecycle';
  domain?: DomainId;
  correlationId: string;
  proposalId?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  summary: string;
}

export interface ExecutionHistoryRecord {
  id: string;
  proposalId?: string;
  actionType: ProposalActionType | 'rollback';
  title: string;
  domain: DomainId;
  originAgent: AgentId | 'user';
  approvedBy: 'user' | 'policy-auto';
  approvalNote?: string;
  correlationId: string;
  executedAt: string;
  durationMs: number;
  outcome: 'executed' | 'failed' | 'rolled-back' | 'rejected' | 'deferred' | 'blocked';
  verificationStatus: 'verified' | 'warning' | 'not-applicable';
  verificationDetail: string;
  targetKeys: string[];
  beforeSummary: string;
  afterSummary: string;
  diff: DiffLine[];
  rollbackSnapshot?: Record<string, string | null>;
  rolledBackAt?: string;
}

export interface RecoveryCheckpoint {
  id: string;
  proposalId: string;
  actionType: ProposalActionType;
  title: string;
  domain: DomainId;
  correlationId: string;
  status: 'running' | 'interrupted';
  startedAt: string;
  detectedInterruptedAt?: string;
  targetKeys: string[];
  beforeRawValues: Record<string, string | null>;
  payload: Record<string, unknown>;
  originAgent: AgentId;
  note?: string;
}

export interface AgentReviewRecord {
  id: string;
  agentId: AgentId;
  agentName: string;
  promptFocus: string;
  source: 'configured-ai' | 'local-deterministic';
  providerLabel: string;
  createdAt: string;
  correlationId: string;
  summary: string;
  observations: string[];
  draftProposals: ProposalDraft[];
  queuedFingerprints: string[];
}

export interface CoreSnapshot {
  booted: boolean;
  bootedAt: string | null;
  lifecycleStatus: 'idle' | 'observing' | 'inspecting' | 'delegating' | 'executing' | 'ready';
  activeNotice: string | null;
  lastInspectionAt: string | null;
  lastObservedTrigger: string | null;
  aiStatus: {
    provider: string;
    model: string;
    label: string;
    configured: boolean;
  };
  stages: StewardStageRecord[];
  graph: ReadOnlyCareerGraph | null;
  findings: Finding[];
  proposals: ProposalRecord[];
  tasks: TaskRecord[];
  history: ExecutionHistoryRecord[];
  checkpoints: RecoveryCheckpoint[];
  permissions: PermissionMatrix;
  services: ServiceDescriptor[];
  workspaces: WorkspaceAdapterDescriptor[];
  events: CoreEventRecord[];
  errors: CoreErrorRecord[];
  agentReviews: AgentReviewRecord[];
  counts: {
    pendingApprovals: number;
    interruptedCheckpoints: number;
    openFindings: number;
    highSeverityFindings: number;
    trackedRecords: number;
    completedExecutions: number;
  };
}

export type StewardViewId =
  | 'overview'
  | 'approvals'
  | 'findings'
  | 'agents'
  | 'operations'
  | 'governance'
  | 'audit';

export interface CareerEngineStewardBridge {
  navigateTab?: (tabId: string) => void;
  notifyToast?: (kind: 'info' | 'success' | 'error', message: string) => void;
  getShellStorageItem?: (key: string) => string | null;
  setShellStorageItem?: (key: string, value: string) => void;
}

export interface StewardExportSnapshot {
  title: string;
  markdown: string;
  json: string;
  pendingApprovals: number;
  openFindings: number;
}

export interface MountedStewardHandle {
  updateBridge: (nextBridge: CareerEngineStewardBridge) => void;
  openView: (view: StewardViewId) => void;
  runInspection: (trigger?: string) => void;
  getExportSnapshot: (kind?: 'audit' | 'operations') => StewardExportSnapshot;
  setActiveVisible: (visible: boolean) => void;
  unmount: () => void;
}
