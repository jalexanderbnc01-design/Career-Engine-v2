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

export const DEFAULT_PROPOSAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_TASK_PLAN_STEPS = 6;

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

export interface EventSchedulerStats {
  debounceMs: number;
  dedupeWindowMs: number;
  cooldownMs: number;
  acceptedCount: number;
  deduplicatedCount: number;
  suppressedLoopCount: number;
  scheduledRunsCount: number;
  pendingDirtyDomains: DomainId[];
  lastScheduledReason: string | null;
  lastScheduledAt: string | null;
  pausedHidden?: boolean;
  pausedFlushPending?: boolean;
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

// --- P2-01 Canonical Field-Level Synchronization ---

export type SyncFieldChoice = 'canonical' | 'keep-legacy' | 'skip';

export interface SyncFieldComparison {
  fieldKey: string;
  label: string;
  target: 'legacy-mirror' | 'compiled-profile';
  authority: 'canonical' | 'derived-schema';
  status: 'aligned' | 'drifted' | 'missing-in-target' | 'missing-in-canonical' | 'schema-risk';
  canonicalPreview: string;
  targetPreview: string;
  recommendedChoice: SyncFieldChoice;
  requiredForSafety?: boolean;
  note: string;
}

export interface CanonicalSyncComparison {
  capturedAt: string;
  canonicalPresent: boolean;
  legacyPresent: boolean;
  compiledPresent: boolean;
  canonicalUpdatedAt: string | null;
  compiledAt: string | null;
  legacyFields: SyncFieldComparison[];
  compiledFields: SyncFieldComparison[];
  legacyDriftCount: number;
  compiledDriftCount: number;
  hasSchemaRisk: boolean;
}

export type FieldSelectionMap = Record<string, SyncFieldChoice>;

// --- Domain Snapshots (Phase 1 preserved + enriched) ---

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
  description: string;
  sourceKeys: string[];
  raw: Record<string, unknown>;
}

export interface NormalizedApplicationRecord {
  id: string;
  company: string;
  role: string;
  status: string;
  source: string;
  description?: string;
  url?: string;
  location?: string;
  stageGroup?: string;
  notes?: string;
  appliedAt?: string | null;
  updatedAt?: string | null;
  followUpAt?: string | null;
  interviewAt?: string | null;
  interviewSessionId?: string;
  careerRouteId?: string;
  careerRouteName?: string;
  hasInterviewSession: boolean;
  hasCareerPlanRoute: boolean;
}

export interface NormalizedResumeRecord {
  id: string;
  title: string;
  updatedAt: string | null;
  source: string;
  versionLabel?: string;
  targetRole?: string;
}

export interface NormalizedPortfolioItem {
  id: string;
  title: string;
  url: string;
  summary: string;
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
  syncComparison: CanonicalSyncComparison;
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
    duplicateClusters: Array<{
      dedupeKey: string;
      title: string;
      company: string;
      occurrences: number;
      sourceKeys: string[];
    }>;
  };
  applications: {
    items: NormalizedApplicationRecord[];
    interviewSessionCount: number;
    interviewGaps: InterviewGapSummary[];
  };
  resumes: {
    items: NormalizedResumeRecord[];
    canonicalPortfolioCount: number;
    portfolioItems: NormalizedPortfolioItem[];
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

// --- Proposal & Action Types (Phase 1 + Phase 2 extensions) ---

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
  | 'apply-legacy-profile-proposal'
  | 'execute-task-plan'
  | 'save-application-package'
  | 'update-canonical-identity'
  | 'save-resume-version'
  | 'update-resume-version-status'
  | 'save-evidence-link'
  | 'remove-evidence-link'
  | 'import-job-opportunities'
  | 'enrich-opportunity-posting'
  | 'assign-job-career-route'
  | 'save-job-search-prefs'
  | 'save-cover-letter-draft'
  | 'save-record-link'
  | 'remove-record-link'
  | 'save-career-decision'
  | 'archive-career-decision'
  | 'restore-workspace-backup';

export interface DiffLine {
  field: string;
  before: string;
  after: string;
}

// --- P2-05 Intelligent Findings with Lifecycle ---

export type FindingLifecycleStatus =
  | 'open'
  | 'acknowledged'
  | 'planned'
  | 'in-approval'
  | 'resolved'
  | 'dismissed';

export interface FindingEvidenceEntry {
  sourceKey: string;
  label: string;
  detail: string;
}

export interface FindingResolutionEntry {
  timestamp: string;
  from: FindingLifecycleStatus | 'new';
  to: FindingLifecycleStatus;
  actor: 'data-steward' | 'user' | 'executor';
  note: string;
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
  sourceEvidence: FindingEvidenceEntry[];
  affectedRecords: string[];
  recommendedNextActions: string[];
  recommendedAgent: AgentId;
  suggestedActionType?: ProposalActionType;
  suggestedActionLabel?: string;
  suggestedPayload?: Record<string, unknown>;
  detectedAt: string;
  firstDetectedAt: string;
  lastSeenAt: string;
  affectedKeys: string[];
  lifecycleStatus: FindingLifecycleStatus;
  linkedPlanIds: string[];
  linkedProposalIds: string[];
  resolutionHistory: FindingResolutionEntry[];
  userNote?: string;
}

// --- P2-03 Structured Multi-Step AI Task Plans ---

export type TaskPlanStepStatus =
  | 'draft'
  | 'waiting-approval'
  | 'ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'blocked'
  | 'cancelled'
  | 'skipped';

export interface TaskPlanStep {
  id: string;
  objective: string;
  originFindingFingerprint?: string;
  assignedAgent: AgentId;
  requiredDomains: DomainId[];
  dependencies: string[];
  expectedResult: string;
  riskTier: 'low' | 'medium';
  permissionRequirement: 'read-only' | 'write-requires-approval';
  status: TaskPlanStepStatus;
  actionType?: Exclude<ProposalActionType, 'execute-task-plan'>;
  targetDomain?: DomainId;
  targetKeys?: string[];
  payload?: Record<string, unknown>;
  diff?: DiffLine[];
  linkedProposalId?: string;
  lastResult?: string;
}

export type TaskPlanStatus =
  | 'draft'
  | 'awaiting-approval'
  | 'in-progress'
  | 'completed'
  | 'partial-failed'
  | 'cancelled';

export interface TaskPlanRecord {
  id: string;
  title: string;
  objective: string;
  originFindingFingerprint?: string;
  originFindingTitle?: string;
  createdBy: AgentId | 'user';
  approvalMode: 'unassigned' | 'step-by-step' | 'scoped-plan';
  revision: number;
  status: TaskPlanStatus;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
  requiredDomains: DomainId[];
  maxSteps: number;
  steps: TaskPlanStep[];
  scopedProposalId?: string;
}

// --- P2-06 Enhanced Approvals ---

export interface ScopedPlanStepSnapshot {
  stepId: string;
  objective: string;
  actionType: Exclude<ProposalActionType, 'execute-task-plan'>;
  domain: DomainId;
  targetKeys: string[];
  payload: Record<string, unknown>;
  diff: DiffLine[];
  dependencies: string[];
}

export interface ApprovalScope {
  kind: 'single-action' | 'bounded-plan';
  planId?: string;
  planRevision?: number;
  domains: DomainId[];
  stepIds?: string[];
  maxSteps: number;
  proposalRevision: number;
  expiresAt: string | null;
}

export interface ProposalRevisionEntry {
  revision: number;
  editedAt: string;
  summary: string;
  note?: string;
  expiresAt: string | null;
  fieldSelections?: FieldSelectionMap;
}

export interface ProposalDraft {
  fingerprint: string;
  findingId?: string;
  findingFingerprint?: string;
  planId?: string;
  stepId?: string;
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
  fieldComparisons?: SyncFieldComparison[];
  fieldSelections?: FieldSelectionMap;
  ttlMs?: number | null;
  scopedSteps?: ScopedPlanStepSnapshot[];
  planRevision?: number;
}

export type ProposalStatus =
  | 'pending'
  | 'approved'
  | 'deferred'
  | 'rejected'
  | 'executed'
  | 'failed'
  | 'blocked'
  | 'expired'
  | 'cancelled';

export interface ApprovalAuthorization {
  token: string;
  approvedBy: 'user' | 'policy-auto';
  approvedAt: string;
  note: string;
  scope: ApprovalScope;
}

export interface ProposalRecord extends ProposalDraft {
  id: string;
  status: ProposalStatus;
  revision: number;
  revisions: ProposalRevisionEntry[];
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  correlationId: string;
  decisionNote?: string;
  authorization?: ApprovalAuthorization;
  executionHistoryId?: string;
  lastError?: string;
}

// --- P2-11 Resilient Foreground Operations ---

export type CoreTaskStatus =
  | 'queued'
  | 'running'
  | 'waiting-approval'
  | 'completed'
  | 'failed'
  | 'interrupted'
  | 'cancelled';

export interface TaskRecord {
  id: string;
  title: string;
  kind: 'inspection' | 'delegation' | 'coordination' | 'proposal-execution' | 'plan-execution' | 'rollback' | 'recovery';
  status: CoreTaskStatus;
  actor: AgentId | 'user' | 'core-lifecycle';
  domain?: DomainId;
  dirtyDomains?: DomainId[];
  correlationId: string;
  proposalId?: string;
  planId?: string;
  stepId?: string;
  attemptCount: number;
  maxRetries: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  summary: string;
  lastError?: string;
}

export interface StepExecutionResult {
  stepId: string;
  objective: string;
  actionType: ProposalActionType;
  domain: DomainId;
  ok: boolean;
  before: string;
  after: string;
  verificationDetail: string;
}

export interface ExecutionHistoryRecord {
  id: string;
  proposalId?: string;
  proposalRevision?: number;
  planId?: string;
  actionType: ProposalActionType | 'rollback';
  title: string;
  domain: DomainId;
  originAgent: AgentId | 'user';
  approvedBy: 'user' | 'policy-auto';
  approvalNote?: string;
  correlationId: string;
  executedAt: string;
  durationMs: number;
  outcome:
    | 'executed'
    | 'failed'
    | 'rolled-back'
    | 'rejected'
    | 'deferred'
    | 'blocked'
    | 'cancelled'
    | 'expired';
  verificationStatus: 'verified' | 'warning' | 'not-applicable';
  verificationDetail: string;
  targetKeys: string[];
  beforeSummary: string;
  afterSummary: string;
  diff: DiffLine[];
  stepResults?: StepExecutionResult[];
  rollbackSnapshot?: Record<string, string | null>;
  rolledBackAt?: string;
}

export interface RecoveryCheckpoint {
  id: string;
  proposalId: string;
  proposalRevision?: number;
  planId?: string;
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
  scopedSteps?: ScopedPlanStepSnapshot[];
  originAgent: AgentId;
  note?: string;
}

// --- P2-04 Structured Validated Agent Coordination ---

export interface StructuredAgentPayload {
  summary: string;
  observations: string[];
  recommendedActions: string[];
  questions: string[];
  evidenceBasis: string;
}

export interface AgentReviewRecord {
  id: string;
  agentId: AgentId;
  agentName: string;
  promptFocus: string;
  source: 'configured-ai' | 'local-deterministic';
  providerLabel: string;
  validationStatus: 'validated-ai' | 'fallback-normalized' | 'deterministic-structured';
  validationNote: string;
  taskId?: string;
  coordinationId?: string;
  createdAt: string;
  correlationId: string;
  summary: string;
  observations: string[];
  recommendedActions: string[];
  questions: string[];
  evidenceBasis: string;
  draftProposals: ProposalDraft[];
  queuedFingerprints: string[];
}

export interface CoordinationRunRecord {
  id: string;
  traceId?: string;
  correlationId: string;
  brief: string;
  templateId?: CoordinationTemplateId;
  status?: 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';
  agents: AgentId[];
  createdAt: string;
  completedAt?: string | null;
  durationMs?: number;
  reviewIds: string[];
  totalDrafts: number;
  linkedPlanId?: string;
  summary: string;
  tasks?: CoordinationTaskNode[];
  conflicts?: AgentConflictRecord[];
  aiCallsConsumed?: number;
  budgetSnapshot?: { used: number; limit: number; timeoutMs: number };
}

// --- P2-07 Native Intelligence Inbox ---

export type InboxItemKind =
  | 'discovery'
  | 'recommendation'
  | 'question'
  | 'warning'
  | 'approval'
  | 'completed';

export interface InboxTargetLink {
  label: string;
  stewardView?: StewardViewId;
  itemId?: string;
  workspaceTabId?: string;
}

export interface InboxItem {
  id: string;
  dedupeKey: string;
  kind: InboxItemKind;
  severity: CoreSeverity;
  title: string;
  detail: string;
  domain?: DomainId;
  correlationId: string;
  sourceEvent: string;
  createdAt: string;
  read: boolean;
  target?: InboxTargetLink;
}

// --- P2-08 Professional Identity Intelligence (Challenge #42) ---

export interface TimelineIssue {
  id: string;
  kind: 'missing-start-date' | 'reversed-range' | 'overlap' | 'gap';
  severity: CoreSeverity;
  roleLabel: string;
  detail: string;
}

export interface QualificationEvidenceRow {
  skillName: string;
  category: string;
  level: string;
  sources: string[];
  evidencedInResumeOrPortfolio: boolean;
  evidenceMatches: string[];
}

export interface IdentityIntelligenceReport {
  generatedAt: string;
  hasCanonicalProfile: boolean;
  identityCompleteness: {
    filled: number;
    total: number;
    missingFields: string[];
  };
  roleCount: number;
  rolesWithBullets: number;
  timelineIssues: TimelineIssue[];
  qualificationMapping: QualificationEvidenceRow[];
  resumeVersions: NormalizedResumeRecord[];
  portfolioCount: number;
  linkedPlanEvidenceCount: number;
  missingInformation: Array<{ label: string; severity: CoreSeverity; remediation: 'manual' | 'proposal'; detail: string }>;
  syncSummary: {
    legacyDriftCount: number;
    compiledDriftCount: number;
    hasSchemaRisk: boolean;
  };
  readinessStatus: 'needs-setup' | 'needs-attention' | 'ready-for-tailoring';
  readinessSummary: string;
  qualityReport?: ResumeQualityReport;
  snapshotCount?: number;
  evidenceLinkCount?: number;
}

// --- P2-09 Job Intelligence (Challenge #26) ---

export interface AnalyzedOpportunity {
  id: string;
  dedupeKey: string;
  title: string;
  company: string;
  location: string;
  status: string;
  url: string;
  sourceKeys: string[];
  hasPostingText: boolean;
  extractedRequirements: string[];
  matchedSkills: string[];
  missingRequirements: string[];
  locationAligned: boolean | null;
  hasInterviewSession: boolean;
  hasCareerPlanRoute: boolean;
  hasSavedPackage: boolean;
  rankIndex: number;
  rankRationale: string;
  rankScore: number;
  readinessState: 'ready-to-prepare' | 'needs-gap-review' | 'missing-posting-text' | 'package-drafted';
  description?: string;
  workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
  salaryText?: string | null;
  requiredSignals?: string[];
  preferredSignals?: string[];
  compatibilityStatus?: 'scored' | 'unavailable-no-posting-text' | 'text-without-keywords';
  compatibilityBreakdown?: CompatibilityFactor[];
  linkedApplicationId?: string;
  interviewSessionId?: string;
  careerRouteId?: string;
  careerRouteName?: string;
  followUpBucket?: FollowUpBucket;
  daysSinceActivity?: number | null;
}

export interface JobIntelligenceReport {
  generatedAt: string;
  totalUniqueOpportunities: number;
  duplicateEntryCount: number;
  fragmentedKeyCount: number;
  duplicateClusters: ReadOnlyCareerGraph['opportunities']['duplicateClusters'];
  withPostingTextCount: number;
  rankedOpportunities: AnalyzedOpportunity[];
  statusIntelligence?: ApplicationStatusIntelligence;
  activePrefs?: JobSearchPreferences;
  availableRoutes?: Array<{ id: string; name: string }>;
}

// --- P2-10 Application Preparation Intelligence (Challenge #04) ---

export interface ApplicationPackageChecklistItem {
  id: string;
  label: string;
  done: boolean;
  required: boolean;
}

export interface ApplicationPrepPackage {
  id: string;
  opportunityId: string;
  company: string;
  roleTitle: string;
  location: string;
  opportunityUrl: string;
  resumeId: string;
  resumeTitle: string;
  verifiedIdentitySummary: string;
  verifiedExperienceBullets: Array<{ roleLabel: string; bullet: string }>;
  verifiedRequirements: string[];
  unverifiedRequirements: string[];
  tailoringNotes: string[];
  coverLetterDraft: string;
  checklist: ApplicationPackageChecklistItem[];
  source: 'configured-ai' | 'local-deterministic';
  providerLabel: string;
  groundingNotice: string;
  submissionMode: 'manual-only';
  createdAt: string;
  updatedAt: string;
  savedInStore: boolean;
  schemaVersion?: number;
  status?: ApplicationPackageStatus;
  tailoredResumeVersionId?: string;
  tailoredHeadline?: string;
  tailoredSummary?: string;
  selectedBulletIds?: string[];
  tailoredSkills?: string[];
  coverLetterId?: string;
  linkedApplicationId?: string;
  linkedInterviewId?: string;
  linkedRouteId?: string;
  exportHistory?: ApplicationExportRecord[];
  manualSubmittedAt?: string | null;
}

// --- Phase 3: Native Career Functions (#42, #26, #04 & Record Graph) ---

export type ResumeVersionStatus = 'draft' | 'approved' | 'archived';

export interface ResumeVersionRole {
  id: string;
  company: string;
  title: string;
  location: string;
  startDate: string;
  endDate: string;
  bullets: string[];
}

export interface ResumeVersionContent {
  fullName: string;
  headline: string;
  location: string;
  email: string;
  phone: string;
  summary: string;
  skills: string[];
  roles: ResumeVersionRole[];
  education: Array<{ institution: string; degree: string; fieldOfStudy: string; dates: string }>;
  certifications: Array<{ name: string; issuer: string; date: string }>;
  projects: Array<{ name: string; url: string; summary: string }>;
}

export interface ResumeVersionRecord {
  schemaVersion: 1;
  id: string;
  label: string;
  versionNumber: number;
  sourceResumeId: string;
  sourceWorkspace: 'readiness-hub' | 'career-doc' | 'tailoring';
  targetRole: string;
  targetOpportunityId?: string;
  status: ResumeVersionStatus;
  parentVersionId?: string;
  notes: string;
  checksum: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  content: ResumeVersionContent;
}

export interface ResumeVersionDiffEntry {
  section: 'identity' | 'summary' | 'skills' | 'experience' | 'education' | 'certifications' | 'projects';
  field: string;
  change: 'added' | 'removed' | 'changed';
  before: string;
  after: string;
}

export interface ResumeVersionDiff {
  baseId: string;
  baseLabel: string;
  targetId: string;
  targetLabel: string;
  addedCount: number;
  removedCount: number;
  changedCount: number;
  entries: ResumeVersionDiffEntry[];
}

export type EvidenceSourceKind = 'skill' | 'experience-bullet' | 'resume-version';
export type EvidenceTargetKind = 'portfolio' | 'project' | 'certification' | 'resume-doc' | 'career-plan-node';

export interface EvidenceLinkRecord {
  schemaVersion: 1;
  id: string;
  fromKind: EvidenceSourceKind;
  fromId: string;
  fromLabel: string;
  toKind: EvidenceTargetKind;
  toId: string;
  toLabel: string;
  toRef: string;
  note: string;
  verified: boolean;
  createdAt: string;
}

export interface ResumeQualityIssue {
  id: string;
  category: 'completeness' | 'chronology' | 'action-verbs' | 'quantification' | 'evidence' | 'keywords';
  severity: CoreSeverity;
  title: string;
  detail: string;
  suggestion: string;
}

export interface ResumeQualityReport {
  checkedAt: string;
  targetOpportunityLabel?: string;
  totalBullets: number;
  actionVerbBullets: number;
  quantifiedBullets: number;
  evidencedSkills: number;
  totalSkills: number;
  passedChecks: number;
  totalChecks: number;
  issues: ResumeQualityIssue[];
}

export interface CanonicalIdentityPatch {
  fullName?: string;
  headline?: string;
  location?: string;
  email?: string;
  phone?: string;
  bio?: string;
}

export interface JobRankingWeights {
  skillOverlap: number;
  evidenceDepth: number;
  locationMatch: number;
  careerRoute: number;
  interviewActivity: number;
  packageProgress: number;
}

export const DEFAULT_JOB_RANKING_WEIGHTS: JobRankingWeights = {
  skillOverlap: 45,
  evidenceDepth: 15,
  locationMatch: 15,
  careerRoute: 10,
  interviewActivity: 10,
  packageProgress: 5,
};

export interface FollowUpThresholds {
  initialFollowUpDays: number;
  overdueFollowUpDays: number;
  postInterviewDays: number;
}

export const DEFAULT_FOLLOW_UP_THRESHOLDS: FollowUpThresholds = {
  initialFollowUpDays: 7,
  overdueFollowUpDays: 14,
  postInterviewDays: 3,
};

export interface JobSearchPreferences {
  schemaVersion: 1;
  weights: JobRankingWeights;
  thresholds: FollowUpThresholds;
  updatedAt: string;
}

export interface CompatibilityFactor {
  key: keyof JobRankingWeights;
  label: string;
  weight: number;
  earned: number;
  available: boolean;
  detail: string;
}

export interface ParsedJobImportRow {
  title: string;
  company: string;
  location: string;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'unknown';
  salaryText: string | null;
  url: string;
  status: string;
  description: string;
  sourceMode: 'manual' | 'paste' | 'json';
  unknownFields: string[];
  duplicateWarning?: string;
}

export interface JobImportValidationResult {
  validRows: ParsedJobImportRow[];
  errors: string[];
}

export type FollowUpBucket = 'overdue' | 'due-soon' | 'active' | 'date-unknown' | 'closed';

export interface ApplicationFollowUpItem {
  applicationId: string;
  company: string;
  role: string;
  status: string;
  stageGroup: string;
  source: string;
  referenceDate: string | null;
  referenceDateLabel: string;
  daysSinceActivity: number | null;
  thresholdDays: number;
  bucket: FollowUpBucket;
  recommendation: string;
  manualDraftTemplate: string;
  hasSavedPackage: boolean;
  hasInterviewSession: boolean;
}

export interface ApplicationStatusIntelligence {
  evaluatedAt: string;
  totalTracked: number;
  byStatusCounts: Record<string, number>;
  overdueCount: number;
  dueSoonCount: number;
  activeCount: number;
  dateUnknownCount: number;
  closedCount: number;
  items: ApplicationFollowUpItem[];
}

export type CoverLetterTone = 'direct' | 'analytical' | 'collaborative';
export type CoverLetterStatus = 'draft' | 'approved' | 'archived';

export interface CoverLetterRevision {
  revision: number;
  tone: CoverLetterTone;
  greeting: string;
  opening: string;
  bodyParagraphs: string[];
  closing: string;
  signOff: string;
  signatureName: string;
  rationale: string;
  citedBulletIds: string[];
  source: 'configured-ai' | 'local-deterministic' | 'user-edited';
  providerLabel: string;
  createdAt: string;
}

export interface CoverLetterDraftRecord {
  schemaVersion: 1;
  id: string;
  title: string;
  company: string;
  roleTitle: string;
  opportunityId?: string;
  applicationId?: string;
  sourceCoverLetterId?: string;
  status: CoverLetterStatus;
  activeRevision: number;
  revisions: CoverLetterRevision[];
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
}

export interface CoverLetterRevisionDiff {
  baseRevision: number;
  targetRevision: number;
  entries: Array<{ section: string; change: 'added' | 'removed' | 'changed'; before: string; after: string }>;
}

export type ApplicationPackageStatus =
  | 'draft'
  | 'in-review'
  | 'ready-to-submit'
  | 'submitted-manually'
  | 'archived';

export interface ApplicationExportRecord {
  format: 'resume-docx' | 'resume-pdf' | 'cover-letter-docx' | 'cover-letter-pdf' | 'package-markdown' | 'package-json' | 'profile-html';
  exportedAt: string;
  label: string;
}

export interface SelectableCanonicalBullet {
  bulletId: string;
  roleId: string;
  roleLabel: string;
  company: string;
  title: string;
  dates: string;
  bullet: string;
  matchedRequirements: string[];
  relevanceScore: number;
}

export type RecordEntityType =
  | 'opportunity'
  | 'analysis'
  | 'application'
  | 'resume-version'
  | 'cover-letter'
  | 'package'
  | 'interview'
  | 'career-route';

export interface RecordLinkRecord {
  schemaVersion: 1;
  id: string;
  fromType: RecordEntityType;
  fromId: string;
  fromLabel: string;
  toType: RecordEntityType;
  toId: string;
  toLabel: string;
  relation: string;
  origin: 'user-approved' | 'detected-match';
  createdAt: string;
}

export interface LineageNodeSlot {
  entityType: RecordEntityType;
  label: string;
  linked: boolean;
  recordId?: string;
  recordTitle?: string;
  detail?: string;
  origin?: 'user-approved' | 'detected-match';
  stewardView?: StewardViewId;
  stewardItemId?: string;
  workspaceTabId?: string;
  linkId?: string;
}

export interface WorkspaceLineageChain {
  anchorType: RecordEntityType;
  anchorId: string;
  anchorTitle: string;
  connectedCount: number;
  totalSlots: number;
  slots: LineageNodeSlot[];
}

export interface InterviewSessionSummary {
  id: string;
  company: string;
  position: string;
  updatedAt: string | null;
}

export interface CareerRouteSummary {
  id: string;
  name: string;
  isActive: boolean;
}

// --- Phase 4: Advanced Intelligence, Optimization & Slate Readiness (V2.3.0) ---

export interface AnalyticsRatioMetric {
  id: string;
  label: string;
  numerator: number;
  denominator: number;
  pct: number | null;
  displayValue: string;
  formula: string;
  sufficientData: boolean;
  insufficientReason?: string;
  detail: string;
}

export interface AnalyticsDistributionItem {
  label: string;
  count: number;
  sharePct: number | null;
  tone?: 'neutral' | 'emerald' | 'amber' | 'red' | 'sky';
}

export interface CareerPriorityItem {
  id: string;
  severity: CoreSeverity;
  category: ProactiveTriggerCategory;
  title: string;
  rationale: string;
  evidence: string;
  actionLabel: string;
  stewardView?: StewardViewId;
  stewardItemId?: string;
  workspaceTabId?: string;
}

export interface CareerAnalyticsReport {
  generatedAt: string;
  applicationPerformance: {
    totalTracked: number;
    activeCount: number;
    closedCount: number;
    overdueCount: number;
    dueSoonCount: number;
    dateUnknownCount: number;
    staleRatio: AnalyticsRatioMetric;
    dateCoverageRatio: AnalyticsRatioMetric;
    packageCoverageRatio: AnalyticsRatioMetric;
    byStatus: AnalyticsDistributionItem[];
  };
  opportunityAnalysis: {
    totalUnique: number;
    withPostingText: number;
    missingPostingText: number;
    scoredCount: number;
    duplicateEntries: number;
    postingCoverageRatio: AnalyticsRatioMetric;
    averageMatchPct: number | null;
    averageMatchNote: string;
    byWorkMode: AnalyticsDistributionItem[];
    byReadiness: AnalyticsDistributionItem[];
  };
  interviewConversion: {
    totalApplications: number;
    interviewStageApps: number;
    interviewSessionsRecorded: number;
    offerStageApps: number;
    applicationToInterviewRatio: AnalyticsRatioMetric;
    interviewToOfferRatio: AnalyticsRatioMetric;
  };
  professionalReadiness: {
    hasCanonicalProfile: boolean;
    profileCompletenessRatio: AnalyticsRatioMetric;
    roleBulletCoverageRatio: AnalyticsRatioMetric;
    skillEvidenceRatio: AnalyticsRatioMetric;
    actionVerbRatio: AnalyticsRatioMetric;
    quantifiedBulletRatio: AnalyticsRatioMetric;
    resumeSnapshotCount: number;
    approvedSnapshotCount: number;
    coverLetterCount: number;
    readinessLabel: string;
  };
  careerPlanProgression: {
    hasCareerPlan: boolean;
    activeRouteName: string | null;
    totalRoutes: number;
    totalBlocks: number;
    completedBlocks: number;
    blockCompletionRatio: AnalyticsRatioMetric;
    routeAssignedJobs: number;
    trackedInterviewGaps: number;
    untrackedInterviewGaps: number;
  };
  qualificationGaps: {
    analyzedPostingsCount: number;
    topMissingJobSkills: Array<{ skill: string; count: number }>;
    untrackedInterviewGaps: string[];
    sufficientData: boolean;
    insufficientReason?: string;
  };
  stewardFindings: {
    openCount: number;
    highCount: number;
    mediumCount: number;
    infoCount: number;
    resolvedCount: number;
    byDomain: AnalyticsDistributionItem[];
  };
  recommendedPriorities: CareerPriorityItem[];
}

export type ProactiveTriggerCategory =
  | 'jobs'
  | 'applications'
  | 'interviews'
  | 'resumes'
  | 'identity'
  | 'skills'
  | 'careerPlans'
  | 'approvals'
  | 'findings';

export interface ProactiveRecommendation {
  id: string;
  fingerprint: string;
  category: ProactiveTriggerCategory;
  severity: CoreSeverity;
  title: string;
  rationale: string;
  triggerEvidence: string;
  createdAt: string;
  findingId?: string;
  proposalDraft?: ProposalDraft;
  actionLabel: string;
  stewardView?: StewardViewId;
  stewardItemId?: string;
  workspaceTabId?: string;
}

export interface CareerBriefingSection {
  heading: string;
  items: string[];
  emptyNote: string;
}

export interface CareerBriefingRecord {
  schemaVersion: 1;
  id: string;
  period: 'daily' | 'weekly';
  periodKey: string;
  title: string;
  generatedAt: string;
  triggerMode: 'on-open' | 'manual';
  headline: string;
  metricsSummary: Array<{ label: string; value: string }>;
  sections: CareerBriefingSection[];
  topRecommendationIds: string[];
  lifecycleNote: string;
}

export type CoordinationTemplateId =
  | 'readiness-chain'
  | 'application-sprint'
  | 'parallel-audit'
  | 'custom';

export interface CoordinationTaskNode {
  taskId: string;
  agentId: AgentId;
  agentName: string;
  wave: number;
  dependsOn: string[];
  sharedContextRefs: string[];
  status: 'pending' | 'running' | 'completed' | 'blocked' | 'cancelled' | 'failed';
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  providerSource: 'configured-ai' | 'local-deterministic' | 'none';
  providerLabel: string;
  validationStatus: 'validated-ai' | 'fallback-normalized' | 'deterministic-structured' | 'not-run';
  reviewId?: string;
  draftCount: number;
  note: string;
}

export interface AgentConflictRecord {
  id: string;
  severity: 'medium' | 'info';
  kind: 'overlapping-target-key' | 'duplicate-action-type' | 'opposing-domain-priority';
  agents: AgentId[];
  summary: string;
  detail: string;
  targetRef: string;
}

export interface AiUsageBudgetConfig {
  maxCallsPerSession: number;
  timeoutMs: number;
}

export const DEFAULT_AI_BUDGET_CONFIG: AiUsageBudgetConfig = {
  maxCallsPerSession: 12,
  timeoutMs: 8000,
};

export interface AiDiagnosticsStats {
  provider: string;
  model: string;
  label: string;
  configured: boolean;
  maxCallsPerSession: number;
  timeoutMs: number;
  callsAttempted: number;
  callsSucceeded: number;
  callsFallback: number;
  callsTimedOut: number;
  callsCancelled: number;
  callsBudgetBlocked: number;
  remainingCalls: number;
  lastCallAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastProbe: {
    checkedAt: string;
    ok: boolean;
    latencyMs: number;
    detail: string;
  } | null;
}

export type DecisionCategory =
  | 'job-opportunities'
  | 'career-routes'
  | 'qualifications'
  | 'education-pathways'
  | 'professional-development'
  | 'resume-positioning';

export type DecisionStatus = 'draft' | 'decided' | 'revisiting' | 'archived';

export interface DecisionOption {
  id: string;
  label: string;
  summary: string;
  sourceKind: 'manual' | 'opportunity' | 'career-route' | 'skill' | 'resume-version';
  sourceId?: string;
  knownFacts: string[];
  unknownFacts: string[];
}

export interface DecisionCriterion {
  id: string;
  label: string;
  weight: number;
  description: string;
}

export interface DecisionScoreEntry {
  optionId: string;
  criterionId: string;
  score: number | null;
  note: string;
}

export interface DecisionEvidenceItem {
  id: string;
  optionId?: string;
  label: string;
  kind: 'job-posting' | 'career-route' | 'role-bullet' | 'portfolio' | 'resume-version' | 'interview' | 'note';
  ref: string;
}

export interface DecisionRiskItem {
  id: string;
  optionId?: string;
  description: string;
  severity: CoreSeverity;
  mitigation: string;
}

export interface DecisionFollowUpItem {
  id: string;
  label: string;
  done: boolean;
  stewardView?: StewardViewId;
  stewardItemId?: string;
}

export interface DecisionOptionRanking {
  optionId: string;
  optionLabel: string;
  weightedScorePct: number | null;
  scoredCriteriaCount: number;
  totalCriteriaCount: number;
  scoredWeightPct: number;
  rank: number | null;
  caution?: string;
}

export interface DecisionRecommendationSummary {
  computedAt: string;
  rankings: DecisionOptionRanking[];
  leadingOptionIds: string[];
  isTie: boolean;
  summaryText: string;
  coverageWarning: string | null;
}

export interface CareerDecisionRecord {
  schemaVersion: 1;
  id: string;
  category: DecisionCategory;
  title: string;
  objective: string;
  status: DecisionStatus;
  options: DecisionOption[];
  criteria: DecisionCriterion[];
  scores: DecisionScoreEntry[];
  evidence: DecisionEvidenceItem[];
  assumptions: string[];
  unknowns: string[];
  risks: DecisionRiskItem[];
  recommendation: DecisionRecommendationSummary;
  userDecision: {
    selectedOptionId: string | null;
    selectedOptionLabel: string | null;
    rationale: string;
    decidedAt: string | null;
  };
  followUpActions: DecisionFollowUpItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ConsistencyCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warning' | 'fail';
  detail: string;
  stewardView?: StewardViewId;
}

export interface EventBusDiagnostics {
  bridged: boolean;
  bridgedChannelCount: number;
  activeChannelCount: number;
  totalListeners: number;
  totalEmitted: number;
  listenerErrorCount: number;
  bufferedEvents: number;
  topChannels: Array<{ channel: string; listeners: number }>;
}

export interface RuntimeDiagnosticsReport {
  generatedAt: string;
  runtimeVersion: string;
  storage: {
    totalBytes: number;
    estimatedQuotaBytes: number;
    ratioPct: number;
    status: 'healthy' | 'warning' | 'critical';
    keyCount: number;
    recognizedKeyCount: number;
    topKeys: Array<{ key: string; bytes: number; sharePct: number }>;
  };
  consistencyChecks: ConsistencyCheckItem[];
  eventBus: EventBusDiagnostics;
  scheduler: EventSchedulerStats;
  taskQueue: {
    total: number;
    byStatus: Record<CoreTaskStatus, number>;
    retriedCount: number;
    exhaustedRetryCount: number;
  };
  approvalsAudit: {
    total: number;
    pending: number;
    expired: number;
    blocked: number;
    invalidScopeCount: number;
  };
  recoveryAudit: {
    activeCheckpoints: number;
    interruptedCheckpoints: number;
    rollbackReadyHistoryCount: number;
  };
  ai: AiDiagnosticsStats;
  performance: {
    lastInspectionDurationMs: number | null;
    stateNotificationCount: number;
    lastStateNotificationAt: string | null;
    activeSubscriberCount: number;
  };
  errorsCount: number;
  recentErrors: CoreErrorRecord[];
  lifecycleDisclosure: string;
}

export interface WorkspaceBackupEnvelope {
  schemaVersion: 1;
  appName: 'Career Engine V2';
  appVersion: string;
  exportedAt: string;
  keyCount: number;
  totalBytes: number;
  checksum: string;
  entries: Record<string, string>;
}

export interface BackupValidationPreview {
  valid: boolean;
  checksumMatch: boolean;
  appVersion: string;
  exportedAt: string;
  errors: string[];
  warnings: string[];
  recognizedKeys: Array<{
    key: string;
    change: 'add' | 'update' | 'unchanged';
    currentBytes: number;
    backupBytes: number;
  }>;
  rejectedKeys: string[];
  envelope?: WorkspaceBackupEnvelope;
}

export type SlateOperatingMode = 'standalone' | 'slate-integrated';

export type SlateAdapterId =
  | 'slate-ai'
  | 'slate-approval-manager'
  | 'slate-automation-manager'
  | 'slate-calendar'
  | 'slate-notes'
  | 'slate-workspace'
  | 'slate-data-manager'
  | 'slate-regimen'
  | 'slate-host';

export interface SlateAdapterContract {
  id: SlateAdapterId;
  contractVersion: string;
  displayName?: string;
  capabilities: string[];
  enabled: boolean;
  probe?: () => { ok: boolean; detail: string };
}

export interface SlateAdapterStatusRow {
  id: SlateAdapterId;
  name: string;
  purpose: string;
  contractVersion: string;
  registeredVersion: string | null;
  status: 'disabled-standalone' | 'active-slate' | 'incompatible-fallback' | 'blocked-dual-authority';
  hostHookDetected: boolean;
  enabled: boolean;
  ownership: 'career-engine-standalone' | 'slate-delegated';
  requiredPermissions: string[];
  declaredCapabilities: string[];
  standaloneFallback: string;
  note: string;
}

export interface SlateRegistrySnapshot {
  operatingMode: SlateOperatingMode;
  supportedContractMajor: number;
  enabledAdapterCount: number;
  approvalAuthority: 'career-engine' | 'slate-approval-manager';
  executionAuthority: 'career-engine' | 'slate-automation-manager';
  singleAuthorityValid: boolean;
  singleAuthorityDetail: string;
  adapters: SlateAdapterStatusRow[];
}

export type StewardViewId =
  | 'overview'
  | 'inbox'
  | 'approvals'
  | 'findings'
  | 'plans'
  | 'readiness'
  | 'decisions'
  | 'agents'
  | 'operations'
  | 'governance'
  | 'audit';

export interface CoreSnapshot {
  booted: boolean;
  bootedAt: string | null;
  lifecycleStatus: 'idle' | 'observing' | 'inspecting' | 'delegating' | 'executing' | 'ready';
  activeNotice: string | null;
  lastInspectionAt: string | null;
  lastObservedTrigger: string | null;
  lastDirtyDomains: DomainId[];
  schedulerStats: EventSchedulerStats;
  aiStatus: {
    provider: string;
    model: string;
    label: string;
    configured: boolean;
  };
  aiDiagnostics: AiDiagnosticsStats;
  stages: StewardStageRecord[];
  graph: ReadOnlyCareerGraph | null;
  findings: Finding[];
  allTrackedFindings: Finding[];
  taskPlans: TaskPlanRecord[];
  proposals: ProposalRecord[];
  inbox: InboxItem[];
  tasks: TaskRecord[];
  history: ExecutionHistoryRecord[];
  checkpoints: RecoveryCheckpoint[];
  permissions: PermissionMatrix;
  services: ServiceDescriptor[];
  workspaces: WorkspaceAdapterDescriptor[];
  events: CoreEventRecord[];
  errors: CoreErrorRecord[];
  agentReviews: AgentReviewRecord[];
  coordinationRuns: CoordinationRunRecord[];
  activeCoordinationId: string | null;
  identityReport: IdentityIntelligenceReport | null;
  jobReport: JobIntelligenceReport | null;
  savedPackages: ApplicationPrepPackage[];
  resumeVersions: ResumeVersionRecord[];
  evidenceLinks: EvidenceLinkRecord[];
  coverLetters: CoverLetterDraftRecord[];
  jobSearchPrefs: JobSearchPreferences;
  recordLinks: RecordLinkRecord[];
  interviewSessions: InterviewSessionSummary[];
  careerRoutes: CareerRouteSummary[];
  careerAnalytics: CareerAnalyticsReport | null;
  proactiveRecommendations: ProactiveRecommendation[];
  dailyBriefing: CareerBriefingRecord | null;
  weeklyBriefing: CareerBriefingRecord | null;
  decisions: CareerDecisionRecord[];
  diagnostics: RuntimeDiagnosticsReport | null;
  slateRegistry: SlateRegistrySnapshot;
  counts: {
    pendingApprovals: number;
    expiredApprovals: number;
    interruptedCheckpoints: number;
    openFindings: number;
    highSeverityFindings: number;
    activePlans: number;
    unreadInbox: number;
    trackedRecords: number;
    completedExecutions: number;
    savedPackages: number;
    resumeVersions: number;
    evidenceLinks: number;
    coverLetters: number;
    followUpsDue: number;
    recordLinks: number;
    proactiveRecommendations: number;
    savedDecisions: number;
  };
}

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
  openView: (view: StewardViewId, itemId?: string) => void;
  runInspection: (trigger?: string) => void;
  getExportSnapshot: (kind?: 'audit' | 'operations') => StewardExportSnapshot;
  setActiveVisible: (visible: boolean) => void;
  unmount: () => void;
}
