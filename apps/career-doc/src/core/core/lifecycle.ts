import {
  attachFindingCountsToInventory,
  buildReadOnlyCareerGraph,
  internalDomainWriters,
  phase3Readers,
  phase4CacheWriters,
  phase4Readers,
  readSavedApplicationPackages,
} from '../data';
import {
  executeCoordinatedAgentPlan,
  getAgentDescriptor,
  runReadOnlyAgentReview,
} from '../intelligence/agents';
import {
  buildSaveApplicationPackageProposal,
  generateApplicationPrepPackage,
} from '../intelligence/applicationPrep';
import { computeCareerAnalytics } from '../intelligence/careerAnalytics';
import {
  buildCanonicalSyncProposalDraft,
  buildProposalDraftFromFinding,
  createInitialStages,
  investigateCareerGraph,
  updateStageList,
} from '../intelligence/dataSteward';
import {
  buildArchiveDecisionProposal,
  buildSaveDecisionProposal,
} from '../intelligence/decisionIntelligence';
import { analyzeProfessionalIdentity } from '../intelligence/identityIntelligence';
import {
  buildRemoveEvidenceLinkProposal,
  buildSaveEvidenceLinkProposal,
  buildSaveResumeVersionProposal,
  buildUpdateCanonicalIdentityProposal,
  buildUpdateResumeVersionStatusProposal,
} from '../intelligence/identityVersioning';
import {
  buildAssignCareerRouteProposal,
  buildEnrichOpportunityProposal,
  buildImportJobsProposal,
  buildSaveJobPrefsProposal,
} from '../intelligence/jobCommandCenter';
import { analyzeJobOpportunities } from '../intelligence/jobIntelligence';
import {
  computeProactiveRecommendations,
  generateCareerBriefing,
  getIsoWeekKey,
  getLocalDayKey,
  type ProactiveAssistantInput,
} from '../intelligence/proactiveAssistant';
import {
  buildRemoveRecordLinkProposal,
  buildSaveRecordLinkProposal,
} from '../intelligence/recordGraph';
import {
  buildSaveCoverLetterProposal,
  buildSelectableCanonicalBullets,
  generateStructuredCoverLetterRevision,
  generateTailoredSummaryDraft,
} from '../intelligence/tailoringAndLetters';
import {
  buildScopedProposalDraftFromPlan,
  buildStepProposalDraft,
  buildTaskPlanFromAllFindings,
  buildTaskPlanFromCoordination,
  buildTaskPlanFromFinding,
} from '../intelligence/taskPlanner';
import { ApprovalSystemStore } from '../operations/approvalSystem';
import {
  buildRestoreBackupProposal,
  buildRuntimeDiagnosticsReport,
  validateWorkspaceBackupJson,
} from '../operations/diagnostics';
import { ExecutionHistoryStore } from '../operations/executionHistory';
import { OperationsExecutor } from '../operations/executor';
import { FindingLifecycleStore } from '../operations/findingLifecycle';
import { IntelligenceInboxStore } from '../operations/inboxStore';
import { RecoveryJournalStore } from '../operations/recovery';
import { TaskPlansStore } from '../operations/taskPlans';
import { TaskQueueStore } from '../operations/taskQueue';
import {
  getAiDiagnosticsStats,
  getConfiguredAiStatus,
  probeConfiguredAiConnection,
  resetAiSessionUsage,
  setAiBudgetConfig,
} from '../shared/aiCompletion';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import { SlateAdapterRegistry, type AnySlateAdapter } from '../slate/slateAdapters';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AgentId,
  type AgentReviewRecord,
  type AiDiagnosticsStats,
  type AiUsageBudgetConfig,
  type ApplicationPrepPackage,
  type ApprovalScope,
  type BackupValidationPreview,
  type CanonicalIdentityPatch,
  type CareerBriefingRecord,
  type CareerDecisionRecord,
  type CoordinationRunRecord,
  type CoordinationTemplateId,
  type CoreSnapshot,
  type CoverLetterRevision,
  type CoverLetterStatus,
  type CoverLetterTone,
  type DecisionStatus,
  type DomainId,
  type EvidenceSourceKind,
  type EvidenceTargetKind,
  type FieldSelectionMap,
  type Finding,
  type FindingLifecycleStatus,
  type JobIntelligenceReport,
  type JobSearchPreferences,
  type ParsedJobImportRow,
  type PermissionMode,
  type PermissionScope,
  type ProactiveRecommendation,
  type ProposalDraft,
  type ProposalRecord,
  type ReadOnlyCareerGraph,
  type RecordEntityType,
  type ResumeVersionContent,
  type ResumeVersionRecord,
  type ResumeVersionStatus,
  type RuntimeDiagnosticsReport,
  type SlateOperatingMode,
  type StewardStageRecord,
  type TaskPlanRecord,
  type WorkspaceBackupEnvelope,
} from '../types';
import { createDefaultWorkspaceAdapters } from '../workspaces/registry';
import { CoreErrorHandler } from './errorHandler';
import { CoreEventBus } from './eventBus';
import { CoreEventScheduler } from './eventScheduler';
import { CorePermissionManager } from './permissionManager';
import { CoreServiceRegistry } from './serviceRegistry';
import { CoreStateManager } from './stateManager';
import { CoreTaskManager } from './taskManager';

const RUNTIME_VERSION = '2.3.0';

export class CareerEngineCoreRuntime {
  readonly eventBus: CoreEventBus;
  readonly eventScheduler: CoreEventScheduler;
  readonly errorHandler: CoreErrorHandler;
  readonly permissions: CorePermissionManager;
  readonly serviceRegistry: CoreServiceRegistry;
  readonly taskQueue: TaskQueueStore;
  readonly taskManager: CoreTaskManager;
  readonly approvals: ApprovalSystemStore;
  readonly history: ExecutionHistoryStore;
  readonly recovery: RecoveryJournalStore;
  readonly findingLifecycle: FindingLifecycleStore;
  readonly taskPlans: TaskPlansStore;
  readonly inbox: IntelligenceInboxStore;
  private readonly executor: OperationsExecutor;
  readonly stateManager: CoreStateManager;

  readonly slateRegistry: SlateAdapterRegistry;

  private bridge?: ShellStorageBridge;
  private busUnsubscribe?: () => void;
  private visibilityTeardown: (() => void) | null = null;
  private expirySweepTimer: ReturnType<typeof setInterval> | null = null;
  private activeCoordControllers = new Map<string, AbortController>();
  private lastInspectionDurationMs: number | null = null;
  private syncingSlices = false;

  constructor() {
    this.eventBus = new CoreEventBus();
    this.errorHandler = new CoreErrorHandler(this.eventBus);
    this.permissions = new CorePermissionManager(this.eventBus);
    this.serviceRegistry = new CoreServiceRegistry();
    this.taskQueue = new TaskQueueStore();
    this.taskManager = new CoreTaskManager(this.taskQueue, this.eventBus);
    this.approvals = new ApprovalSystemStore();
    this.history = new ExecutionHistoryStore();
    this.recovery = new RecoveryJournalStore();
    this.findingLifecycle = new FindingLifecycleStore();
    this.taskPlans = new TaskPlansStore();
    this.inbox = new IntelligenceInboxStore();

    this.eventScheduler = new CoreEventScheduler({
      debounceMs: 450,
      dedupeWindowMs: 800,
      cooldownMs: 900,
      onQueued: (trigger, dirtyDomains) => {
        this.syncStoreSlices({
          lifecycleStatus: 'observing',
          lastObservedTrigger: trigger,
          lastDirtyDomains: dirtyDomains,
          stages: updateStageList(this.stateManager.getState().stages, {
            observe: {
              status: 'active',
              detail: `${trigger} (${dirtyDomains.join(', ')})`,
            },
          }),
        });
      },
      onTrigger: (trigger, dirtyDomains) => {
        this.runInspection(trigger, dirtyDomains);
      },
    });

    this.executor = new OperationsExecutor({
      writers: internalDomainWriters,
      permissions: this.permissions,
      approvals: this.approvals,
      history: this.history,
      recovery: this.recovery,
      taskManager: this.taskManager,
      eventBus: this.eventBus,
      errorHandler: this.errorHandler,
      getBridge: () => this.bridge,
      onExecutorCorrelation: (cid) => this.eventScheduler.markExecutorCorrelation(cid),
    });

    this.slateRegistry = new SlateAdapterRegistry();
    this.registerCoreServices();

    const savedPackages = readSavedApplicationPackages();
    const resumeVersions = phase3Readers.resumeVersions();
    const evidenceLinks = phase3Readers.evidenceLinks();
    const coverLetters = phase3Readers.coverLetters();
    const jobSearchPrefs = phase3Readers.jobSearchPrefs();
    const recordLinks = phase3Readers.recordLinks();
    const interviewSessions = phase3Readers.interviewSessions();
    const careerRoutes = phase3Readers.careerRoutes();
    const decisions = phase4Readers.decisions();
    const coordinationRuns = phase4Readers.coordinationTraces();
    const dailyBriefing = phase4Readers.briefingForKey('daily', getLocalDayKey());
    const weeklyBriefing = phase4Readers.briefingForKey('weekly', getIsoWeekKey());
    const activeFindings = this.findingLifecycle.listActive();
    const initial: CoreSnapshot = {
      booted: false,
      bootedAt: null,
      lifecycleStatus: 'idle',
      activeNotice: null,
      lastInspectionAt: null,
      lastObservedTrigger: null,
      lastDirtyDomains: [],
      schedulerStats: this.eventScheduler.getStats(),
      aiStatus: getConfiguredAiStatus(),
      aiDiagnostics: getAiDiagnosticsStats(),
      stages: createInitialStages(),
      graph: null,
      findings: activeFindings,
      allTrackedFindings: this.findingLifecycle.listAll(),
      taskPlans: this.taskPlans.list(),
      proposals: this.approvals.list(),
      inbox: this.inbox.list(),
      tasks: this.taskManager.list(),
      history: this.history.list(),
      checkpoints: this.recovery.list(),
      permissions: this.permissions.getMatrix(),
      services: this.serviceRegistry.list(),
      workspaces: createDefaultWorkspaceAdapters(),
      events: this.eventBus.getRecentEvents(),
      errors: this.errorHandler.list(),
      agentReviews: [],
      coordinationRuns,
      activeCoordinationId: null,
      identityReport: null,
      jobReport: null,
      savedPackages,
      resumeVersions,
      evidenceLinks,
      coverLetters,
      jobSearchPrefs,
      recordLinks,
      interviewSessions,
      careerRoutes,
      careerAnalytics: null,
      proactiveRecommendations: [],
      dailyBriefing: dailyBriefing ?? null,
      weeklyBriefing: weeklyBriefing ?? null,
      decisions,
      diagnostics: null,
      slateRegistry: this.slateRegistry.getSnapshot(),
      counts: this.computeCounts(null, activeFindings, savedPackages, {
        resumeVersions: resumeVersions.length,
        evidenceLinks: evidenceLinks.length,
        coverLetters: coverLetters.length,
        recordLinks: recordLinks.length,
        jobReport: null,
        proactiveRecommendations: 0,
        savedDecisions: decisions.length,
      }),
    };
    this.stateManager = new CoreStateManager(initial);

    const syncStores = () => this.syncStoreSlices();
    this.errorHandler.setChangeListener(syncStores);
    this.permissions.setChangeListener(syncStores);
    this.taskQueue.setChangeListener(syncStores);
    this.approvals.setChangeListener(syncStores);
    this.history.setChangeListener(syncStores);
    this.recovery.setChangeListener(syncStores);
    this.findingLifecycle.setChangeListener(syncStores);
    this.taskPlans.setChangeListener(syncStores);
    this.inbox.setChangeListener(syncStores);
  }

  private registerCoreServices(): void {
    const items: Array<
      [string, 'core' | 'data' | 'intelligence' | 'operations' | 'workspaces', string, string, unknown]
    > = [
      ['core.lifecycle', 'core', 'Application Lifecycle', 'Boot sequence, DOM/storage listeners, recovery check, tab-lifetime expiry sweep', this],
      ['core.state', 'core', 'State Manager', 'Centralized snapshot store + Action Desk event dispatch', this.stateManager],
      ['core.eventBus', 'core', 'Event Bus', 'Typed pub/sub + 15 legacy ce:* DOM bridges with correlation IDs', this.eventBus],
      ['core.eventScheduler', 'core', 'Event Scheduler', 'Authorized filter, 800ms dedupe, 450ms debounce, 900ms loop-suppression cooldown', this.eventScheduler],
      ['core.serviceRegistry', 'core', 'Service Registry', 'Runtime catalog of registered V2 modules', this.serviceRegistry],
      ['core.taskManager', 'core', 'Task Manager', 'Lifecycle tracker with retries (max 3) and cancellation', this.taskManager],
      ['core.permissions', 'core', 'Permission Manager', 'Per-domain matrix + scoped single-action and bounded-plan approval tokens', this.permissions],
      ['core.errorHandler', 'core', 'Error Handler', 'Listener-isolated exception capture + persistent journal', this.errorHandler],
      ['data.repositories', 'data', 'Domain Repositories (7)', 'Non-destructive wrappers + field-level canonical diff comparison + manual-only packages store', 'internal-scoped'],
      ['intelligence.steward', 'intelligence', 'Data Steward & 4 Agents', 'Read-only 10-stage orchestrator with validated structured agent responses', 'propose-only'],
      ['intelligence.taskPlanner', 'intelligence', 'AI Task Planner', 'Bounded multi-step DAG plans (max 6 steps) with step-by-step and scoped drafts', 'propose-only'],
      ['intelligence.identity', 'intelligence', 'Identity Intelligence (#42)', 'Read-only chronology, version diffs, evidence links, resume quality & interactive profile', 'propose-only'],
      ['intelligence.jobs', 'intelligence', 'Job Command Center (#26)', 'Read-only import parsing, deduplication, weighted compatibility & follow-up cadence', 'propose-only'],
      ['intelligence.applicationPrep', 'intelligence', 'Application Prep (#04)', 'Grounded verbatim bullet tailoring, cover letter revisions & manual-only packages', 'propose-only'],
      ['intelligence.recordGraph', 'intelligence', 'Cross-Workspace Record Graph', '8-node typed progression lineage linking jobs, docs, interviews & Career Plan routes', 'propose-only'],
      ['intelligence.careerAnalytics', 'intelligence', 'Career Intelligence Analytics', '8 record-backed transparent metric areas with literal numerator/denominator & insufficient-data guards', 'propose-only'],
      ['intelligence.proactiveAssistant', 'intelligence', 'Proactive Career Assistant', '9-trigger recommendation engine + stamped daily and weekly career briefings', 'propose-only'],
      ['intelligence.decisionIntelligence', 'intelligence', 'Decision Intelligence Engine', '6-category weighted partial-coverage comparison matrix with Unknown handling & exports', 'propose-only'],
      ['operations.findingLifecycle', 'operations', 'Finding Lifecycle Store', 'Persistent finding states, evidence, links & resolution history (max 150)', this.findingLifecycle],
      ['operations.taskPlans', 'operations', 'Task Plans Store', 'Persistent bounded multi-step plan repository (max 60)', this.taskPlans],
      ['operations.inbox', 'operations', 'Intelligence Inbox Store', 'Persistent deduplicated real-event inbox (max 200)', this.inbox],
      ['operations.taskQueue', 'operations', 'Task Queue', 'Bounded persistent foreground task ledger with retry caps (max 100)', this.taskQueue],
      ['operations.approvals', 'operations', 'Approval System', 'Revisions, 7-day default expiry, cancellation & scoped plan queue (max 120)', this.approvals],
      ['operations.history', 'operations', 'Execution History', 'Persistent audit trail, per-step results & reversible snapshots (max 150)', this.history],
      ['operations.validation', 'operations', 'Validation', 'Pre-execution DAG/immutability/precondition & post-write verification (27 actions)', 'active'],
      ['operations.diagnostics', 'operations', 'Runtime Diagnostics & Backup', 'Storage quota, consistency checks, telemetry audit, checksummed export & backup validation', 'read-only'],
      ['operations.recovery', 'operations', 'Recovery Journal', 'Write-ahead multi-key checkpoint scan, resume & rollback store', this.recovery],
      ['operations.executor', 'operations', 'Operations Executor', 'Sole authorized write handler gateway', 'restricted'],
      ['core.slateRegistry', 'core', 'Slate Adapter Registry', 'Optional 9-service Slate integration contracts (standalone default; single-authority guard)', this.slateRegistry],
      ['workspaces.registry', 'workspaces', 'Workspace Registry', 'Descriptors for 5 primary workspaces, Data Steward & legacy HTML tools', 'active'],
    ];
    for (const [id, layer, name, notes, instance] of items) {
      this.serviceRegistry.register({ id, layer, name, version: RUNTIME_VERSION, status: 'active', notes }, instance);
    }
  }

  setBridge(bridge?: ShellStorageBridge): void {
    this.bridge = bridge;
  }

  getSnapshot(): CoreSnapshot {
    return this.stateManager.getState();
  }

  subscribe(listener: (snapshot: CoreSnapshot) => void): () => void {
    return this.stateManager.subscribe(listener);
  }

  private computeCounts(
    graph: ReadOnlyCareerGraph | null,
    activeFindings: Finding[],
    savedPackages: ApplicationPrepPackage[],
    p3?: {
      resumeVersions: number;
      evidenceLinks: number;
      coverLetters: number;
      recordLinks: number;
      jobReport: JobIntelligenceReport | null;
      proactiveRecommendations?: number;
      savedDecisions?: number;
    }
  ): CoreSnapshot['counts'] {
    const trackedRecords = graph
      ? graph.inventory.reduce((sum, row) => sum + row.recordCount, 0)
      : 0;
    const statusIntel = p3?.jobReport?.statusIntelligence;
    return {
      pendingApprovals: this.approvals.pendingCount(),
      expiredApprovals: this.approvals.expiredCount(),
      interruptedCheckpoints: this.recovery.interruptedCount(),
      openFindings: activeFindings.length,
      highSeverityFindings: activeFindings.filter((f) => f.severity === 'high').length,
      activePlans: this.taskPlans.activeCount(),
      unreadInbox: this.inbox.unreadCount(),
      trackedRecords,
      completedExecutions: this.history.completedCount(),
      savedPackages: savedPackages.length,
      resumeVersions: p3?.resumeVersions ?? 0,
      evidenceLinks: p3?.evidenceLinks ?? 0,
      coverLetters: p3?.coverLetters ?? 0,
      followUpsDue: statusIntel ? statusIntel.overdueCount + statusIntel.dueSoonCount : 0,
      recordLinks: p3?.recordLinks ?? 0,
      proactiveRecommendations: p3?.proactiveRecommendations ?? 0,
      savedDecisions: p3?.savedDecisions ?? 0,
    };
  }

  private buildDiagnostics(graph: Readonly<ReadOnlyCareerGraph> | null): RuntimeDiagnosticsReport {
    const stateMetrics = this.stateManager.getMetrics();
    return buildRuntimeDiagnosticsReport({
      runtimeVersion: RUNTIME_VERSION,
      graph,
      eventBus: this.eventBus.getDiagnostics(),
      scheduler: this.eventScheduler.getStats(),
      tasks: this.taskManager.list(),
      proposals: this.approvals.list(),
      history: this.history.list(),
      checkpoints: this.recovery.list(),
      errors: this.errorHandler.list(),
      lastInspectionDurationMs: this.lastInspectionDurationMs,
      stateNotificationCount: stateMetrics.notificationCount,
      lastStateNotificationAt: stateMetrics.lastNotifiedAt,
      activeSubscriberCount: stateMetrics.activeSubscriberCount,
    });
  }

  private syncStoreSlices(extra?: Partial<CoreSnapshot>): void {
    if (this.syncingSlices && !extra) return;
    this.syncingSlices = true;
    try {
      this.stateManager.setState((prev) => {
        const nextFindings = extra?.findings ?? this.findingLifecycle.listActive();
        const nextAllFindings = extra?.allTrackedFindings ?? this.findingLifecycle.listAll();
        const nextGraph = extra?.graph !== undefined ? extra.graph : prev.graph;
        const nextPackages = extra?.savedPackages ?? prev.savedPackages;
        const nextResumeVersions = extra?.resumeVersions ?? prev.resumeVersions;
        const nextEvidenceLinks = extra?.evidenceLinks ?? prev.evidenceLinks;
        const nextCoverLetters = extra?.coverLetters ?? prev.coverLetters;
        const nextJobPrefs = extra?.jobSearchPrefs ?? prev.jobSearchPrefs;
        const nextRecordLinks = extra?.recordLinks ?? prev.recordLinks;
        const nextInterviews = extra?.interviewSessions ?? prev.interviewSessions;
        const nextRoutes = extra?.careerRoutes ?? prev.careerRoutes;
        const nextJobReport = extra?.jobReport !== undefined ? extra.jobReport : prev.jobReport;
        const nextDecisions = extra?.decisions ?? prev.decisions;
        const nextProactive = extra?.proactiveRecommendations ?? prev.proactiveRecommendations;
        return {
          ...prev,
          ...extra,
          schedulerStats: this.eventScheduler.getStats(),
          aiStatus: getConfiguredAiStatus(),
          aiDiagnostics: getAiDiagnosticsStats(),
          slateRegistry: this.slateRegistry.getSnapshot(),
          findings: nextFindings,
          allTrackedFindings: nextAllFindings,
          taskPlans: this.taskPlans.list(),
          proposals: this.approvals.list(),
          inbox: this.inbox.list(),
          tasks: this.taskManager.list(),
          history: this.history.list(),
          checkpoints: this.recovery.list(),
          permissions: this.permissions.getMatrix(),
          services: this.serviceRegistry.list(),
          events: this.eventBus.getRecentEvents(),
          errors: this.errorHandler.list(),
          savedPackages: nextPackages,
          resumeVersions: nextResumeVersions,
          evidenceLinks: nextEvidenceLinks,
          coverLetters: nextCoverLetters,
          jobSearchPrefs: nextJobPrefs,
          recordLinks: nextRecordLinks,
          interviewSessions: nextInterviews,
          careerRoutes: nextRoutes,
          decisions: nextDecisions,
          proactiveRecommendations: nextProactive,
          counts: this.computeCounts(nextGraph, nextFindings, nextPackages, {
            resumeVersions: nextResumeVersions.length,
            evidenceLinks: nextEvidenceLinks.length,
            coverLetters: nextCoverLetters.length,
            recordLinks: nextRecordLinks.length,
            jobReport: nextJobReport,
            proactiveRecommendations: nextProactive.length,
            savedDecisions: nextDecisions.length,
          }),
        };
      });
    } finally {
      this.syncingSlices = false;
    }
  }

  boot(bridge?: ShellStorageBridge): CoreSnapshot {
    if (bridge) this.bridge = bridge;
    if (this.stateManager.getState().booted) {
      return this.stateManager.getState();
    }

    const correlationId = createCorrelationId();
    this.eventBus.attachBrowserBridges();
    const interrupted = this.recovery.scanAndMarkInterrupted();

    for (const cp of interrupted) {
      this.inbox.push({
        dedupeKey: `interrupted-cp:${cp.id}`,
        kind: 'warning',
        severity: 'high',
        title: `Interrupted operation requires recovery: ${cp.title}`,
        detail: `Write-ahead checkpoint ${cp.id} was left open before reload. Resume, roll back, or dismiss in Operations.`,
        domain: cp.domain,
        correlationId,
        sourceEvent: 'core:booted',
        target: { label: 'Open recovery', stewardView: 'operations', itemId: cp.id },
      });
    }

    this.sweepExpiredProposals(true);

    const stages = updateStageList(this.stateManager.getState().stages, {
      recover:
        interrupted.length > 0
          ? {
              status: 'attention',
              detail: `${interrupted.length} interrupted checkpoint(s) found on startup`,
            }
          : {
              status: 'done',
              detail: 'Startup check clear — no unfinished writes',
            },
    });

    this.eventBus.emit('core:booted', {
      source: 'core',
      summary:
        interrupted.length > 0
          ? `Career Engine Core V${RUNTIME_VERSION} booted (${interrupted.length} interrupted checkpoint detected)`
          : `Career Engine Core V${RUNTIME_VERSION} booted cleanly`,
      correlationId,
    });

    this.busUnsubscribe = this.eventBus.on('*', (ev) => {
      if (ev.source === 'dom-bridge' || ev.source === 'storage' || ev.source === 'executor') {
        this.eventScheduler.ingest(ev);
      } else {
        this.syncStoreSlices();
      }
    });

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const handleVisibility = () => {
        this.eventScheduler.setHidden(Boolean(document.hidden));
        this.syncStoreSlices();
      };
      this.eventScheduler.setHidden(Boolean(document.hidden));
      document.addEventListener('visibilitychange', handleVisibility);
      this.visibilityTeardown = () => document.removeEventListener('visibilitychange', handleVisibility);
    }

    if (typeof window !== 'undefined' && typeof setInterval === 'function') {
      this.expirySweepTimer = setInterval(() => {
        this.sweepExpiredProposals();
      }, 60_000);
      (this.expirySweepTimer as unknown as { unref?: () => void }).unref?.();
    }

    this.syncStoreSlices({
      booted: true,
      bootedAt: new Date().toISOString(),
      lifecycleStatus: 'ready',
      stages,
    });

    const snap = this.runInspection('Startup observation');
    this.ensureCurrentBriefings('on-open', false);
    return this.stateManager.getState() || snap;
  }

  shutdown(): void {
    this.eventScheduler.cancelPending();
    for (const controller of this.activeCoordControllers.values()) {
      controller.abort();
    }
    this.activeCoordControllers.clear();
    if (this.visibilityTeardown) {
      this.visibilityTeardown();
      this.visibilityTeardown = null;
    }
    if (this.expirySweepTimer !== null) {
      clearInterval(this.expirySweepTimer);
      this.expirySweepTimer = null;
    }
    this.busUnsubscribe?.();
    this.busUnsubscribe = undefined;
    this.eventBus.detachBrowserBridges();
    this.syncStoreSlices({ booted: false, lifecycleStatus: 'idle', activeCoordinationId: null });
  }

  sweepExpiredProposals(silent = false): ProposalRecord[] {
    const expired = this.approvals.expireOverdue();
    if (expired.length === 0) return [];
    const now = new Date().toISOString();
    for (const prop of expired) {
      this.history.append({
        proposalId: prop.id,
        proposalRevision: prop.revision,
        planId: prop.planId,
        actionType: prop.actionType,
        title: prop.title,
        domain: prop.domain,
        originAgent: prop.originAgent,
        approvedBy: 'user',
        correlationId: prop.correlationId,
        executedAt: now,
        durationMs: 0,
        outcome: 'expired',
        verificationStatus: 'not-applicable',
        verificationDetail: 'Expired automatically after passing its validity window without approval.',
        targetKeys: prop.targetKeys,
        beforeSummary: `Pending rev ${prop.revision}`,
        afterSummary: 'Expired — refresh and reopen to review again',
        diff: prop.diff,
      });
      this.inbox.push({
        dedupeKey: `proposal-expired:${prop.id}:r${prop.revision}`,
        kind: 'warning',
        severity: 'info',
        title: `Approval expired: ${prop.title}`,
        detail: 'Validity window elapsed without execution. No records were modified; refresh and reopen if still needed.',
        domain: prop.domain,
        correlationId: prop.correlationId,
        sourceEvent: 'core:proposal-expired',
        target: { label: 'Review expired', stewardView: 'approvals', itemId: prop.id },
      });
    }
    if (!silent) {
      this.syncStoreSlices();
    }
    return expired;
  }

  /**
   * Executes stages 1–3 (Observe -> Understand -> Investigate) strictly read-only,
   * reconciles persistent finding lifecycles, recomputes Identity (#42) and Job (#26)
   * intelligence reports, and emits real Inbox events for state transitions.
   */
  runInspection(trigger = 'Manual inspection', dirtyDomains?: DomainId[]): CoreSnapshot {
    const inspectStartedMs = Date.now();
    const correlationId = createCorrelationId();
    const scopedDomains = dirtyDomains && dirtyDomains.length > 0 ? Array.from(new Set(dirtyDomains)) : [];
    const task = this.taskManager.createTask({
      title: 'Data Steward inspection',
      kind: 'inspection',
      actor: 'data-steward',
      dirtyDomains: scopedDomains.length ? scopedDomains : undefined,
      correlationId,
      status: 'running',
      summary: scopedDomains.length ? `${trigger} [${scopedDomains.join(', ')}]` : trigger,
    });

    this.eventScheduler.setInspectionActive(true);
    try {
      this.sweepExpiredProposals(true);

      const rawGraph = buildReadOnlyCareerGraph(correlationId, this.bridge);
      const savedPackages = readSavedApplicationPackages();
      const resumeVersions = phase3Readers.resumeVersions();
      const evidenceLinks = phase3Readers.evidenceLinks();
      const coverLetters = phase3Readers.coverLetters();
      const jobSearchPrefs = phase3Readers.jobSearchPrefs();
      const recordLinks = phase3Readers.recordLinks();
      const interviewSessions = phase3Readers.interviewSessions();
      const careerRoutes = phase3Readers.careerRoutes();
      const identityReport = analyzeProfessionalIdentity(rawGraph, {
        evidenceLinks,
        snapshotCount: resumeVersions.length,
      });
      const jobReport = analyzeJobOpportunities(rawGraph, savedPackages, jobSearchPrefs, careerRoutes);
      const liveDetections = investigateCareerGraph(rawGraph, {
        identityReport,
        jobReport,
        savedPackages,
        resumeVersionsCount: resumeVersions.length,
      });
      const reconciled = this.findingLifecycle.reconcile(liveDetections, trigger);
      const activeFindings = reconciled.activeFindings;

      const hydratedGraph: ReadOnlyCareerGraph = {
        ...rawGraph,
        inventory: attachFindingCountsToInventory(rawGraph, activeFindings),
      };

      // Emit real Inbox notices for newly opened, reopened, and auto-resolved findings
      for (const f of reconciled.newlyOpened) {
        this.inbox.push({
          dedupeKey: `finding-open:${f.fingerprint}`,
          kind: f.severity === 'high' ? 'warning' : 'discovery',
          severity: f.severity,
          title: f.title,
          detail: f.summary,
          domain: f.domain,
          correlationId,
          sourceEvent: 'core:inspection-completed',
          target: { label: 'Inspect finding', stewardView: 'findings', itemId: f.id },
        });
      }
      for (const f of reconciled.reopened) {
        this.inbox.push({
          dedupeKey: `finding-reopen:${f.fingerprint}:${f.lastSeenAt.slice(0, 16)}`,
          kind: 'warning',
          severity: f.severity,
          title: `Finding reopened: ${f.title}`,
          detail: `Condition reappeared during ${trigger}.`,
          domain: f.domain,
          correlationId,
          sourceEvent: 'core:inspection-completed',
          target: { label: 'Inspect finding', stewardView: 'findings', itemId: f.id },
        });
      }
      for (const f of reconciled.autoResolved) {
        this.inbox.push({
          dedupeKey: `finding-resolved:${f.fingerprint}:${f.lastSeenAt.slice(0, 16)}`,
          kind: 'completed',
          severity: 'info',
          title: `Resolved: ${f.title}`,
          detail: `No longer present during ${trigger}.`,
          domain: f.domain,
          correlationId,
          sourceEvent: 'core:inspection-completed',
          target: { label: 'View history', stewardView: 'findings', itemId: f.id },
        });
      }

      // Bridge pending legacy profile proposals & high-severity safety repairs into Approvals (never auto-written)
      let newlyQueued = 0;
      for (const f of activeFindings) {
        const shouldAutoQueueProposal =
          f.suggestedActionType === 'apply-legacy-profile-proposal' || f.severity === 'high';
        if (!shouldAutoQueueProposal) continue;
        if (this.permissions.evaluate(f.domain, 'propose') === 'deny') continue;
        const draft = buildProposalDraftFromFinding(f, hydratedGraph);
        if (!draft) continue;
        const res = this.approvals.enqueueProposal(draft, correlationId, 'pending');
        this.findingLifecycle.linkProposal(f.fingerprint, res.record.id);
        if (res.created) {
          newlyQueued += 1;
          this.inbox.push({
            dedupeKey: `approval-queued:${res.record.id}`,
            kind: 'approval',
            severity: f.severity,
            title: `Approval needed: ${res.record.title}`,
            detail: 'Automatically queued from high-priority safety check or legacy profile proposal. Explicit review required before writing.',
            domain: res.record.domain,
            correlationId,
            sourceEvent: 'core:proposal-queued',
            target: { label: 'Review approval', stewardView: 'approvals', itemId: res.record.id },
          });
        }
      }

      const overdueCount = jobReport.statusIntelligence?.overdueCount ?? 0;
      if (overdueCount > 0) {
        this.inbox.push({
          dedupeKey: `phase3-overdue-followups:${overdueCount}:${new Date().toISOString().slice(0, 10)}`,
          kind: 'recommendation',
          severity: 'medium',
          title: `${overdueCount} application follow-up(s) past ${jobSearchPrefs.thresholds.overdueFollowUpDays}-day threshold`,
          detail: 'Review timelines and copy a manual check-in template inside Readiness Hub -> Jobs (#26) -> Follow-Ups.',
          domain: 'applications',
          correlationId,
          sourceEvent: 'core:inspection-completed',
          target: { label: 'Open Follow-Ups', stewardView: 'readiness', itemId: 'followup:list' },
        });
      }
      const refreshedActive = this.findingLifecycle.listActive();

      const pendingCount = this.approvals.pendingCount();
      const interruptedCount = this.recovery.interruptedCount();
      const totalRecords = hydratedGraph.inventory.reduce((s, r) => s + r.recordCount, 0);

      let stages: StewardStageRecord[] = updateStageList(this.stateManager.getState().stages, {
        observe: {
          status: 'done',
          detail: scopedDomains.length ? `${trigger} (${scopedDomains.join(', ')})` : trigger,
        },
        understand: {
          status: 'done',
          detail: `${totalRecords} record(s) mapped across 7 domains`,
        },
        investigate: {
          status: refreshedActive.length > 0 ? 'waiting' : 'done',
          detail:
            refreshedActive.length > 0
              ? `${refreshedActive.length} active item(s) tracked`
              : 'All observed domains aligned',
        },
        'request-approval':
          pendingCount > 0
            ? { status: 'waiting', detail: `${pendingCount} proposal(s) awaiting review` }
            : { status: 'done', detail: 'No writes pending approval' },
        recover:
          interruptedCount > 0
            ? { status: 'attention', detail: `${interruptedCount} interrupted checkpoint(s)` }
            : { status: 'done', detail: 'No interrupted checkpoints' },
      });

      if (newlyQueued > 0) {
        stages = updateStageList(stages, {
          propose: {
            status: 'done',
            detail: `Queued ${newlyQueued} proposal(s) for approval`,
          },
        });
      }

      this.taskManager.transition(
        task.id,
        'completed',
        `${refreshedActive.length} active finding(s) across ${totalRecords} record(s)`
      );
      this.eventBus.emit('core:inspection-completed', {
        source: 'steward',
        summary: `Inspection finished (${trigger}): ${refreshedActive.length} active finding(s), ${pendingCount} pending approval(s)`,
        correlationId,
        affectedDomains: refreshedActive.map((f) => f.domain),
      });

      const allTrackedFindings = this.findingLifecycle.listAll();
      const decisions = phase4Readers.decisions();
      const careerAnalytics = computeCareerAnalytics({
        graph: hydratedGraph,
        identityReport,
        jobReport,
        findings: refreshedActive,
        allTrackedFindings,
        savedPackages,
        resumeVersions,
        coverLetters,
        careerRoutes,
        interviewSessions,
        pendingApprovalsCount: pendingCount,
      });
      const dismissedToday = phase4Readers.dismissedRecsForDay(getLocalDayKey());
      const proactiveRecommendations = computeProactiveRecommendations({
        graph: hydratedGraph,
        analytics: careerAnalytics,
        jobReport,
        findings: refreshedActive,
        proposals: this.approvals.list(),
        history: this.history.list(),
        resumeVersions,
        savedPackages,
        decisions,
        dismissedFingerprints: dismissedToday,
        lastObservedTrigger: trigger,
      });

      this.lastInspectionDurationMs = Math.max(0, Date.now() - inspectStartedMs);
      const diagnostics = this.buildDiagnostics(hydratedGraph);

      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        lastInspectionAt: hydratedGraph.capturedAt,
        lastObservedTrigger: trigger,
        lastDirtyDomains: scopedDomains,
        activeNotice: null,
        graph: hydratedGraph,
        findings: refreshedActive,
        allTrackedFindings,
        identityReport,
        jobReport,
        savedPackages,
        resumeVersions,
        evidenceLinks,
        coverLetters,
        jobSearchPrefs,
        recordLinks,
        interviewSessions,
        careerRoutes,
        careerAnalytics,
        proactiveRecommendations,
        decisions,
        diagnostics,
        stages,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Inspection failed.';
      this.taskManager.transition(task.id, 'failed', msg, msg);
      this.errorHandler.capture('steward:inspect', err, 'error', correlationId);
      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        activeNotice: msg,
      });
    } finally {
      this.eventScheduler.setInspectionActive(false);
    }

    return this.stateManager.getState();
  }

  // --- P2-01 Direct Canonical Sync Proposal Creation ---

  createCanonicalSyncProposal(
    target: 'legacy-mirror' | 'compiled-profile',
    fieldSelections?: FieldSelectionMap
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const graph =
      this.stateManager.getState().graph ||
      buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const matchingFinding = this.findingLifecycle
      .listActive()
      .find((f) =>
        target === 'legacy-mirror'
          ? f.suggestedActionType === 'sync-legacy-profile-mirror'
          : f.suggestedActionType === 'refresh-compiled-profile'
      );
    const draft = buildCanonicalSyncProposalDraft(
      target,
      graph,
      fieldSelections,
      matchingFinding ? { id: matchingFinding.id, fingerprint: matchingFinding.fingerprint } : undefined
    );
    return this.submitProposalDraft(draft);
  }

  // --- P2-05 Finding Lifecycle Transitions ---

  setFindingStatus(
    findingId: string,
    status: FindingLifecycleStatus,
    note = ''
  ): { ok: boolean; message: string } {
    const updated = this.findingLifecycle.transitionStatus(findingId, status, 'user', note);
    if (!updated) return { ok: false, message: 'Finding not found.' };
    this.syncStoreSlices();
    return { ok: true, message: `Finding marked ${status}.` };
  }

  // --- P2-03 Multi-Step AI Task Plans ---

  createTaskPlanFromFinding(findingId: string): {
    ok: boolean;
    message: string;
    plan?: TaskPlanRecord;
  } {
    const finding = this.findingLifecycle.getById(findingId);
    if (!finding) return { ok: false, message: 'Finding not found.' };
    const correlationId = createCorrelationId();
    const graph =
      this.stateManager.getState().graph || buildReadOnlyCareerGraph(correlationId, this.bridge);
    const draftPlan = buildTaskPlanFromFinding(finding, graph, correlationId);
    const saved = this.taskPlans.saveNew(draftPlan);
    this.findingLifecycle.linkPlan(finding.fingerprint, saved.id);
    this.inbox.push({
      dedupeKey: `plan-created:${saved.id}`,
      kind: 'recommendation',
      severity: 'info',
      title: `Task plan drafted: ${saved.title}`,
      detail: `${saved.steps.length} step(s) prepared. Choose step-by-step or single scoped plan approval inside Task Plans.`,
      domain: finding.domain,
      correlationId,
      sourceEvent: 'core:plan-created',
      target: { label: 'Open task plan', stewardView: 'plans', itemId: saved.id },
    });
    this.eventBus.emit('core:plan-created', {
      source: 'steward',
      summary: `Drafted ${saved.steps.length}-step task plan "${saved.title}"`,
      correlationId,
      affectedDomains: saved.requiredDomains,
    });
    this.syncStoreSlices();
    return { ok: true, message: `Drafted ${saved.steps.length}-step task plan.`, plan: saved };
  }

  createRemediationTaskPlan(): { ok: boolean; message: string; plan?: TaskPlanRecord } {
    const correlationId = createCorrelationId();
    const state = this.stateManager.getState();
    const graph = state.graph || buildReadOnlyCareerGraph(correlationId, this.bridge);
    const draftPlan = buildTaskPlanFromAllFindings(state.findings, graph, correlationId);
    if (!draftPlan) {
      return {
        ok: false,
        message: 'No actionable open findings are available to synthesize into a remediation plan.',
      };
    }
    const saved = this.taskPlans.saveNew(draftPlan);
    for (const step of saved.steps) {
      if (step.originFindingFingerprint) {
        this.findingLifecycle.linkPlan(step.originFindingFingerprint, saved.id);
      }
    }
    this.inbox.push({
      dedupeKey: `plan-created:${saved.id}`,
      kind: 'recommendation',
      severity: 'info',
      title: `Remediation plan drafted (${saved.steps.length} steps)`,
      detail: saved.objective,
      domain: saved.requiredDomains[0],
      correlationId,
      sourceEvent: 'core:plan-created',
      target: { label: 'Open task plan', stewardView: 'plans', itemId: saved.id },
    });
    this.syncStoreSlices();
    return { ok: true, message: `Created ${saved.steps.length}-step remediation plan.`, plan: saved };
  }

  createTaskPlanFromCoordination(coordinationId: string): {
    ok: boolean;
    message: string;
    plan?: TaskPlanRecord;
  } {
    const state = this.stateManager.getState();
    const run = state.coordinationRuns.find((r) => r.id === coordinationId);
    if (!run) return { ok: false, message: 'Coordination run not found in current session.' };
    const reviews = state.agentReviews.filter((r) => run.reviewIds.includes(r.id));
    const draftPlan = buildTaskPlanFromCoordination(run, reviews, run.correlationId);
    if (!draftPlan) {
      return { ok: false, message: 'No concrete actions were emitted in that coordination run.' };
    }
    const saved = this.taskPlans.saveNew(draftPlan);
    for (const step of saved.steps) {
      if (step.originFindingFingerprint) {
        this.findingLifecycle.linkPlan(step.originFindingFingerprint, saved.id);
      }
    }
    const updatedRuns = state.coordinationRuns.map((r) =>
      r.id === coordinationId ? { ...r, linkedPlanId: saved.id } : r
    );
    this.syncStoreSlices({ coordinationRuns: updatedRuns });
    return { ok: true, message: `Built ${saved.steps.length}-step task plan from coordinated reviews.`, plan: saved };
  }

  queueTaskPlanStepByStep(planId: string): { ok: boolean; message: string; queuedCount: number } {
    const plan = this.taskPlans.getById(planId);
    if (!plan) return { ok: false, message: 'Task plan not found.', queuedCount: 0 };
    if (plan.status === 'cancelled' || plan.status === 'completed') {
      return { ok: false, message: `Task plan is already ${plan.status}.`, queuedCount: 0 };
    }
    let queuedCount = 0;
    for (const step of plan.steps) {
      if (
        step.permissionRequirement !== 'write-requires-approval' ||
        step.status === 'completed' ||
        step.status === 'cancelled' ||
        step.status === 'skipped'
      ) {
        continue;
      }
      const draft = buildStepProposalDraft(plan, step, DEFAULT_PROPOSAL_TTL_MS);
      if (!draft) continue;
      const res = this.submitProposalDraft(draft);
      if (res.proposal) {
        queuedCount += 1;
        this.taskPlans.updateStep(plan.id, step.id, {
          status: res.proposal.status === 'executed' ? 'completed' : 'waiting-approval',
          linkedProposalId: res.proposal.id,
          lastResult: `Queued individual proposal ${res.proposal.id}`,
        });
      }
    }
    if (queuedCount === 0) {
      return {
        ok: false,
        message: 'This plan has no pending write steps requiring approval.',
        queuedCount: 0,
      };
    }
    this.taskPlans.setApprovalMode(plan.id, 'step-by-step');
    this.syncStoreSlices();
    return {
      ok: true,
      message: `Queued ${queuedCount} step proposal(s) for individual review in Approvals.`,
      queuedCount,
    };
  }

  queueTaskPlanScoped(
    planId: string,
    ttlMs: number | null = DEFAULT_PROPOSAL_TTL_MS
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const plan = this.taskPlans.getById(planId);
    if (!plan) return { ok: false, message: 'Task plan not found.' };
    if (plan.status === 'cancelled' || plan.status === 'completed') {
      return { ok: false, message: `Task plan is already ${plan.status}.` };
    }
    const draft = buildScopedProposalDraftFromPlan(plan, ttlMs);
    if (!draft) {
      return {
        ok: false,
        message: 'No unfinished write steps are available for scoped plan approval.',
      };
    }
    const res = this.submitProposalDraft(draft);
    if (res.proposal) {
      this.taskPlans.setApprovalMode(plan.id, 'scoped-plan', res.proposal.id);
      for (const step of draft.scopedSteps || []) {
        this.taskPlans.updateStep(plan.id, step.stepId, {
          status: res.proposal.status === 'executed' ? 'completed' : 'waiting-approval',
          linkedProposalId: res.proposal.id,
          lastResult: `Bound to scoped proposal ${res.proposal.id}`,
        });
      }
    }
    this.syncStoreSlices();
    return res;
  }

  cancelTaskPlan(planId: string, reason = 'Cancelled by user'): { ok: boolean; message: string } {
    const plan = this.taskPlans.getById(planId);
    if (!plan) return { ok: false, message: 'Task plan not found.' };
    this.taskPlans.cancelPlan(planId, reason);
    for (const p of this.approvals.list()) {
      if (p.planId === planId && (p.status === 'pending' || p.status === 'deferred' || p.status === 'approved')) {
        this.cancelProposal(p.id, `Linked plan ${planId} cancelled: ${reason}`);
      }
    }
    this.syncStoreSlices();
    return { ok: true, message: 'Task plan cancelled along with any pending linked proposals.' };
  }

  // --- P2-04 Specialist Agent Delegation & Coordination ---

  async delegateToAgent(
    agentId: AgentId,
    focusPrompt?: string,
    coordinationId?: string
  ): Promise<AgentReviewRecord> {
    const correlationId = createCorrelationId();
    const graph = buildReadOnlyCareerGraph(correlationId, this.bridge);
    const task = this.taskManager.createTask({
      title: `Delegate review to ${agentId}`,
      kind: 'delegation',
      actor: agentId,
      correlationId,
      status: 'running',
      summary: focusPrompt?.trim() || 'Targeted read-only specialist review',
    });

    this.syncStoreSlices({
      lifecycleStatus: 'delegating',
      stages: updateStageList(this.stateManager.getState().stages, {
        delegate: { status: 'active', detail: `Reviewing via ${getAgentDescriptor(agentId).name}...` },
      }),
    });

    try {
      const review = await runReadOnlyAgentReview(agentId, graph, correlationId, focusPrompt, {
        taskId: task.id,
        coordinationId,
      });
      this.taskManager.transition(
        task.id,
        'completed',
        `${review.providerLabel} · ${review.validationStatus} · ${review.draftProposals.length} draft(s)`
      );
      this.eventBus.emit('core:agent-delegated', {
        source: 'steward',
        summary: `${review.agentName} returned ${review.draftProposals.length} draft(s) (${review.validationStatus})`,
        correlationId,
      });
      if (review.questions.length > 0) {
        this.inbox.push({
          dedupeKey: `agent-question:${review.agentId}:${review.questions[0].slice(0, 64)}`,
          kind: 'question',
          severity: 'info',
          title: `${review.agentName} question`,
          detail: review.questions[0],
          domain: getAgentDescriptor(agentId).readDomains[0],
          correlationId,
          sourceEvent: 'core:agent-delegated',
          target: { label: 'View agent review', stewardView: 'agents', itemId: review.id },
        });
      }
      const prevReviews = this.stateManager.getState().agentReviews;
      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        agentReviews: [review, ...prevReviews].slice(0, 24),
        stages: updateStageList(this.stateManager.getState().stages, {
          delegate: {
            status: 'done',
            detail: `${review.agentName} (${review.validationStatus})`,
          },
          ...(review.draftProposals.length > 0
            ? {
                propose: {
                  status: 'waiting',
                  detail: `${review.draftProposals.length} review draft(s) ready to queue`,
                },
              }
            : {}),
        }),
      });
      return review;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Agent delegation failed.';
      this.taskManager.transition(task.id, 'failed', msg, msg);
      this.errorHandler.capture(`delegate:${agentId}`, err, 'error', correlationId);
      this.syncStoreSlices({ lifecycleStatus: 'ready', activeNotice: msg });
      throw err;
    }
  }

  async coordinateAgents(
    agentIds: AgentId[],
    brief: string,
    templateId: CoordinationTemplateId = 'readiness-chain'
  ): Promise<CoordinationRunRecord> {
    const selected: AgentId[] =
      agentIds.length > 0
        ? Array.from(new Set(agentIds))
        : ['employment-agent', 'document-agent', 'opportunity-agent', 'career-strategist'];
    const correlationId = createCorrelationId();
    const cleanBrief = brief.trim() || 'Cross-domain readiness and consistency coordination brief';
    const task = this.taskManager.createTask({
      title: `Coordinated review (${selected.length} agents · ${templateId})`,
      kind: 'coordination',
      actor: 'data-steward',
      correlationId,
      status: 'running',
      summary: `${selected.join(', ')}: ${cleanBrief}`,
    });

    const graph = buildReadOnlyCareerGraph(correlationId, this.bridge);
    const controller = new AbortController();
    let trackedRunId: string | null = null;

    this.syncStoreSlices({
      lifecycleStatus: 'delegating',
      stages: updateStageList(this.stateManager.getState().stages, {
        delegate: {
          status: 'active',
          detail: `Coordinating ${selected.length} read-only agent(s) (${templateId})...`,
        },
      }),
    });

    try {
      const { run, reviews } = await executeCoordinatedAgentPlan({
        graph,
        brief: cleanBrief,
        templateId,
        selectedAgents: selected,
        correlationId,
        taskId: task.id,
        signal: controller.signal,
        onProgress: (liveRun) => {
          if (!trackedRunId) {
            trackedRunId = liveRun.id;
            this.activeCoordControllers.set(liveRun.id, controller);
          }
          const prev = this.stateManager.getState();
          const withoutCurrent = prev.coordinationRuns.filter((r) => r.id !== liveRun.id);
          this.syncStoreSlices({
            activeCoordinationId: liveRun.status === 'running' ? liveRun.id : null,
            coordinationRuns: [liveRun, ...withoutCurrent].slice(0, 20),
          });
        },
      });

      if (trackedRunId) this.activeCoordControllers.delete(trackedRunId);

      for (const rev of reviews) {
        if (rev.questions.length > 0) {
          this.inbox.push({
            dedupeKey: `agent-question:${rev.agentId}:${rev.questions[0].slice(0, 64)}`,
            kind: 'question',
            severity: 'info',
            title: `${rev.agentName} clarification needed`,
            detail: rev.questions[0],
            domain: getAgentDescriptor(rev.agentId).readDomains[0],
            correlationId,
            sourceEvent: 'core:agent-coordinated',
            target: { label: 'Open Agents', stewardView: 'agents', itemId: rev.id },
          });
        }
      }

      if (run.status === 'cancelled') {
        this.taskManager.transition(task.id, 'cancelled', run.summary);
      } else if (run.status === 'failed') {
        this.taskManager.transition(task.id, 'failed', run.summary, run.summary);
      } else {
        this.taskManager.transition(task.id, 'completed', run.summary);
      }

      if (run.totalDrafts > 0) {
        this.inbox.push({
          dedupeKey: `coord-rec:${run.id}`,
          kind: 'recommendation',
          severity: 'info',
          title: `Coordinated review produced ${run.totalDrafts} draft proposal(s)`,
          detail: run.summary,
          correlationId,
          sourceEvent: 'core:agent-coordinated',
          target: { label: 'Build plan in Agents', stewardView: 'agents', itemId: run.id },
        });
      }

      const prev = this.stateManager.getState();
      const nextRuns = [run, ...prev.coordinationRuns.filter((r) => r.id !== run.id)].slice(0, 20);
      phase4CacheWriters.saveCoordinationTraces(nextRuns);

      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        activeCoordinationId: null,
        agentReviews: [...reviews, ...prev.agentReviews].slice(0, 24),
        coordinationRuns: nextRuns,
        diagnostics: this.buildDiagnostics(prev.graph),
        stages: updateStageList(prev.stages, {
          delegate: {
            status: run.status === 'cancelled' || run.status === 'failed' ? 'waiting' : 'done',
            detail: `Coordinated ${reviews.length}/${run.agents.length} agents (${run.status})`,
          },
        }),
      });
      return run;
    } catch (err) {
      if (trackedRunId) this.activeCoordControllers.delete(trackedRunId);
      const msg = err instanceof Error ? err.message : 'Agent coordination failed.';
      this.taskManager.transition(task.id, 'failed', msg, msg);
      this.errorHandler.capture('steward:coordinate', err, 'error', correlationId);
      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        activeCoordinationId: null,
        activeNotice: msg,
      });
      throw err;
    }
  }

  cancelCoordinationRun(runId?: string): { ok: boolean; message: string } {
    const targetId = runId || this.stateManager.getState().activeCoordinationId;
    if (!targetId) {
      return { ok: false, message: 'No active coordination run is currently executing.' };
    }
    const controller = this.activeCoordControllers.get(targetId);
    if (!controller) {
      return { ok: false, message: 'Coordination run has already completed.' };
    }
    controller.abort();
    return { ok: true, message: 'Cancellation signal sent to remaining specialist waves.' };
  }

  // --- Phase 4: Proactive Briefings, AI Budget, Decisions, Diagnostics & Slate Readiness ---

  private buildProactiveInput(s: CoreSnapshot): ProactiveAssistantInput | null {
    if (!s.graph || !s.careerAnalytics) return null;
    return {
      graph: s.graph,
      analytics: s.careerAnalytics,
      jobReport: s.jobReport,
      findings: s.findings,
      proposals: s.proposals,
      history: s.history,
      resumeVersions: s.resumeVersions,
      savedPackages: s.savedPackages,
      decisions: s.decisions,
      dismissedFingerprints: phase4Readers.dismissedRecsForDay(getLocalDayKey()),
      lastObservedTrigger: s.lastObservedTrigger,
    };
  }

  ensureCurrentBriefings(
    triggerMode: 'on-open' | 'manual' = 'on-open',
    force = false
  ): { daily: CareerBriefingRecord | null; weekly: CareerBriefingRecord | null } {
    const now = new Date();
    const dayKey = getLocalDayKey(now);
    const weekKey = getIsoWeekKey(now);
    const s = this.stateManager.getState();
    const input = this.buildProactiveInput(s);
    if (!input) {
      return { daily: s.dailyBriefing, weekly: s.weeklyBriefing };
    }

    const cachedDaily = force ? null : phase4Readers.briefingForKey('daily', dayKey);
    const cachedWeekly = force ? null : phase4Readers.briefingForKey('weekly', weekKey);
    const recs = computeProactiveRecommendations(input);

    const daily =
      cachedDaily || generateCareerBriefing('daily', triggerMode, input, recs, now);
    const weekly =
      cachedWeekly || generateCareerBriefing('weekly', triggerMode, input, recs, now);

    if (!cachedDaily) phase4CacheWriters.saveBriefing(daily);
    if (!cachedWeekly) phase4CacheWriters.saveBriefing(weekly);

    if (!cachedDaily || !cachedWeekly || s.dailyBriefing?.id !== daily.id || s.weeklyBriefing?.id !== weekly.id || force) {
      this.syncStoreSlices({
        dailyBriefing: daily,
        weeklyBriefing: weekly,
        proactiveRecommendations: recs,
      });
    }
    return { daily, weekly };
  }

  refreshBriefings(): { daily: CareerBriefingRecord | null; weekly: CareerBriefingRecord | null } {
    if (!this.stateManager.getState().graph) {
      this.runInspection('Manual briefing refresh');
    }
    return this.ensureCurrentBriefings('manual', true);
  }

  dismissRecommendation(fingerprint: string): void {
    phase4CacheWriters.dismissRecommendationForDay(getLocalDayKey(), fingerprint);
    const s = this.stateManager.getState();
    const input = this.buildProactiveInput(s);
    const nextRecs = input ? computeProactiveRecommendations(input) : [];
    this.syncStoreSlices({ proactiveRecommendations: nextRecs });
  }

  queueProactiveRecommendation(rec: ProactiveRecommendation): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    if (!rec.proposalDraft) {
      return {
        ok: false,
        message: 'This recommendation is informational or requires manual editing inside the linked view.',
      };
    }
    return this.submitProposalDraft(rec.proposalDraft);
  }

  updateAiBudget(next: Partial<AiUsageBudgetConfig>): AiDiagnosticsStats {
    setAiBudgetConfig(next);
    const stats = getAiDiagnosticsStats();
    this.syncStoreSlices({
      diagnostics: this.buildDiagnostics(this.stateManager.getState().graph),
    });
    return stats;
  }

  resetAiUsage(): AiDiagnosticsStats {
    resetAiSessionUsage();
    const stats = getAiDiagnosticsStats();
    this.syncStoreSlices({
      diagnostics: this.buildDiagnostics(this.stateManager.getState().graph),
    });
    return stats;
  }

  async testAiConnection(timeoutMs?: number): Promise<NonNullable<AiDiagnosticsStats['lastProbe']>> {
    const probe = await probeConfiguredAiConnection(timeoutMs);
    this.syncStoreSlices({
      diagnostics: this.buildDiagnostics(this.stateManager.getState().graph),
    });
    return probe;
  }

  queueSaveDecision(record: CareerDecisionRecord): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    if (!record.title.trim()) {
      return { ok: false, message: 'Enter a decision title before queueing a save proposal.' };
    }
    const existing = phase4Readers.decisions().find((d) => d.id === record.id);
    const draft = buildSaveDecisionProposal(record, existing);
    return this.submitProposalDraft(draft);
  }

  queueArchiveDecision(
    decisionId: string,
    nextStatus: DecisionStatus = 'archived'
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const existing = phase4Readers.decisions().find((d) => d.id === decisionId);
    if (!existing) return { ok: false, message: 'Career decision record not found.' };
    return this.submitProposalDraft(buildArchiveDecisionProposal(existing, nextStatus));
  }

  refreshDiagnostics(): RuntimeDiagnosticsReport {
    const report = this.buildDiagnostics(this.stateManager.getState().graph);
    this.syncStoreSlices({ diagnostics: report });
    return report;
  }

  exportWorkspaceBackup(): WorkspaceBackupEnvelope {
    return phase4Readers.exportBackup(RUNTIME_VERSION);
  }

  validateWorkspaceBackup(rawJson: string): BackupValidationPreview {
    return validateWorkspaceBackupJson(rawJson);
  }

  queueRestoreWorkspaceBackup(preview: BackupValidationPreview): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const draft = buildRestoreBackupProposal(preview);
    if (!draft) {
      return {
        ok: false,
        message: 'Backup validation did not pass; fix reported errors before queueing a restore proposal.',
      };
    }
    return this.submitProposalDraft(draft);
  }

  getSlateRegistry(): SlateAdapterRegistry {
    return this.slateRegistry;
  }

  registerSlateAdapter(adapter: AnySlateAdapter): { ok: boolean; reason: string } {
    const res = this.slateRegistry.register(adapter);
    this.syncStoreSlices();
    return res;
  }

  setSlateOperatingMode(
    mode: SlateOperatingMode,
    options?: { localApprovalActive?: boolean; localExecutionActive?: boolean }
  ): { ok: boolean; mode: SlateOperatingMode; reason: string } {
    const res = this.slateRegistry.setOperatingMode(mode, options);
    this.syncStoreSlices();
    return res;
  }

  // --- P2-10 Application Preparation (Manual-Only Drafts) ---

  async generateApplicationPackage(
    opportunityId: string,
    resumeId?: string,
    userNotes?: string
  ): Promise<ApplicationPrepPackage | null> {
    const state = this.stateManager.getState();
    const graph = state.graph || buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const jobReport =
      state.jobReport ||
      analyzeJobOpportunities(graph, state.savedPackages, state.jobSearchPrefs, state.careerRoutes);
    const opportunity = jobReport.rankedOpportunities.find((o) => o.id === opportunityId);
    if (!opportunity) return null;
    return generateApplicationPrepPackage({ opportunity, graph, resumeId, userNotes });
  }

  queueSaveApplicationPackage(pkg: ApplicationPrepPackage): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const draft = buildSaveApplicationPackageProposal({ ...pkg, submissionMode: 'manual-only' });
    return this.submitProposalDraft(draft);
  }

  // --- Phase 3: Approval-Gated Identity (#42), Jobs (#26), Prep (#04) & Record Graph Helpers ---

  queueUpdateCanonicalIdentity(patch: CanonicalIdentityPatch): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const graph =
      this.stateManager.getState().graph || buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const draft = buildUpdateCanonicalIdentityProposal(graph, patch);
    if (!draft) {
      return { ok: false, message: 'No field differences detected compared to the canonical profile.' };
    }
    return this.submitProposalDraft(draft);
  }

  queueSaveResumeVersion(input: {
    label: string;
    sourceResumeId: string;
    sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
    targetRole: string;
    targetOpportunityId?: string;
    parentVersionId?: string;
    notes?: string;
    content: ResumeVersionContent;
    alsoCreateCareerDocDraft?: boolean;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const draft = buildSaveResumeVersionProposal(input);
    return this.submitProposalDraft(draft);
  }

  queueUpdateResumeVersionStatus(
    versionId: string,
    status: ResumeVersionStatus
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const version = phase3Readers.resumeVersions().find((v) => v.id === versionId);
    if (!version) return { ok: false, message: 'Resume version snapshot not found.' };
    if (version.status === 'approved' && status === 'draft') {
      return {
        ok: false,
        message: 'Approved snapshots are immutable and cannot revert to draft. Restore as Draft instead.',
      };
    }
    const draft = buildUpdateResumeVersionStatusProposal(version, status);
    return this.submitProposalDraft(draft);
  }

  queueSaveEvidenceLink(input: {
    fromKind: EvidenceSourceKind;
    fromId: string;
    fromLabel: string;
    toKind: EvidenceTargetKind;
    toId: string;
    toLabel: string;
    toRef: string;
    note?: string;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const draft = buildSaveEvidenceLinkProposal(input);
    return this.submitProposalDraft(draft);
  }

  queueRemoveEvidenceLink(linkId: string): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const link = phase3Readers.evidenceLinks().find((l) => l.id === linkId);
    if (!link) return { ok: false, message: 'Evidence link not found.' };
    return this.submitProposalDraft(buildRemoveEvidenceLinkProposal(link));
  }

  queueImportJobs(rows: ParsedJobImportRow[]): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const draft = buildImportJobsProposal(rows);
    if (!draft) return { ok: false, message: 'No valid job posting rows supplied for import.' };
    return this.submitProposalDraft(draft);
  }

  queueEnrichOpportunity(input: {
    opportunityId: string;
    title: string;
    company: string;
    location?: string;
    url?: string;
    description: string;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const draft = buildEnrichOpportunityProposal(input);
    if (!draft) {
      return { ok: false, message: 'Paste at least 20 characters of real job posting text before queueing.' };
    }
    return this.submitProposalDraft(draft);
  }

  queueAssignCareerRoute(input: {
    jobId: string;
    title: string;
    company: string;
    routeId: string;
    routeName: string;
    source?: string;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    return this.submitProposalDraft(buildAssignCareerRouteProposal(input));
  }

  queueSaveJobSearchPrefs(next: JobSearchPreferences): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const current = phase3Readers.jobSearchPrefs();
    return this.submitProposalDraft(buildSaveJobPrefsProposal(current, next));
  }

  queueSaveCoverLetter(input: {
    id?: string;
    title: string;
    company: string;
    roleTitle: string;
    opportunityId?: string;
    applicationId?: string;
    sourceCoverLetterId?: string;
    status?: CoverLetterStatus;
    revision: Omit<CoverLetterRevision, 'revision' | 'createdAt'>;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const existing = input.id
      ? phase3Readers.coverLetters().find((c) => c.id === input.id)
      : undefined;
    const draft = buildSaveCoverLetterProposal({
      ...input,
      existingRevisionCount: existing?.revisions.length ?? 0,
    });
    return this.submitProposalDraft(draft);
  }

  queueSaveRecordLink(input: {
    fromType: RecordEntityType;
    fromId: string;
    fromLabel: string;
    toType: RecordEntityType;
    toId: string;
    toLabel: string;
    relation?: string;
  }): { ok: boolean; message: string; proposal?: ProposalRecord } {
    return this.submitProposalDraft(buildSaveRecordLinkProposal(input));
  }

  queueRemoveRecordLink(linkId: string): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const link = phase3Readers.recordLinks().find((l) => l.id === linkId);
    if (!link) return { ok: false, message: 'Cross-workspace link not found.' };
    return this.submitProposalDraft(buildRemoveRecordLinkProposal(link));
  }

  async draftTailoredSummary(
    opportunityId: string,
    selectedBulletIds: readonly string[],
    selectedSkills: readonly string[]
  ): Promise<{ headline: string; summary: string; source: 'configured-ai' | 'local-deterministic'; providerLabel: string } | null> {
    const state = this.stateManager.getState();
    const graph = state.graph || buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const jobReport =
      state.jobReport ||
      analyzeJobOpportunities(graph, state.savedPackages, state.jobSearchPrefs, state.careerRoutes);
    const opportunity = jobReport.rankedOpportunities.find((o) => o.id === opportunityId);
    if (!opportunity) return null;
    const allBullets = buildSelectableCanonicalBullets(graph, opportunity);
    const picked = allBullets.filter((b) => selectedBulletIds.includes(b.bulletId));
    return generateTailoredSummaryDraft({
      graph,
      opportunity,
      selectedBullets: picked,
      selectedSkills,
    });
  }

  async draftCoverLetterRevision(
    opportunityId: string,
    selectedBulletIds: readonly string[],
    tone: CoverLetterTone,
    userNotes?: string
  ): Promise<Omit<CoverLetterRevision, 'revision' | 'createdAt'> | null> {
    const state = this.stateManager.getState();
    const graph = state.graph || buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const jobReport =
      state.jobReport ||
      analyzeJobOpportunities(graph, state.savedPackages, state.jobSearchPrefs, state.careerRoutes);
    const opportunity = jobReport.rankedOpportunities.find((o) => o.id === opportunityId);
    if (!opportunity) return null;
    const allBullets = buildSelectableCanonicalBullets(graph, opportunity);
    const picked = allBullets.filter((b) => selectedBulletIds.includes(b.bulletId));
    return generateStructuredCoverLetterRevision({
      graph,
      opportunity,
      selectedBullets: picked,
      tone,
      userNotes,
    });
  }

  // --- Proposal Submission, Revision, Expiry & Approval Execution (P2-06) ---

  queueProposalFromFinding(findingId: string): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const state = this.stateManager.getState();
    const finding =
      state.findings.find((f) => f.id === findingId) || this.findingLifecycle.getById(findingId);
    if (!finding) return { ok: false, message: 'Finding is no longer tracked.' };
    const graph = state.graph || buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const draft = buildProposalDraftFromFinding(finding, graph);
    if (!draft) {
      return {
        ok: false,
        message: 'This finding requires manual editing and has no automated write action.',
      };
    }
    return this.submitProposalDraft(draft);
  }

  queueDraftFromAgentReview(
    reviewId: string,
    fingerprint: string
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const reviews = this.stateManager.getState().agentReviews;
    const review = reviews.find((r) => r.id === reviewId);
    const draft = review?.draftProposals.find((d) => d.fingerprint === fingerprint);
    if (!review || !draft) {
      return { ok: false, message: 'Draft proposal is no longer available.' };
    }
    const result = this.submitProposalDraft(draft);
    if (result.ok) {
      const updated = reviews.map((r) =>
        r.id === reviewId && !r.queuedFingerprints.includes(fingerprint)
          ? { ...r, queuedFingerprints: [...r.queuedFingerprints, fingerprint] }
          : r
      );
      this.syncStoreSlices({ agentReviews: updated });
    }
    return result;
  }

  private buildScopeForProposal(proposal: ProposalRecord): ApprovalScope {
    if (proposal.actionType === 'execute-task-plan' && proposal.scopedSteps?.length) {
      const domains = Array.from(new Set(proposal.scopedSteps.map((s) => s.domain)));
      return {
        kind: 'bounded-plan',
        planId: proposal.planId || proposal.id,
        planRevision: proposal.planRevision ?? 1,
        domains,
        stepIds: proposal.scopedSteps.map((s) => s.stepId),
        maxSteps: proposal.scopedSteps.length,
        proposalRevision: proposal.revision,
        expiresAt: proposal.expiresAt,
      };
    }
    return {
      kind: 'single-action',
      planId: proposal.planId,
      planRevision: proposal.planRevision,
      domains: [proposal.domain],
      maxSteps: 1,
      proposalRevision: proposal.revision,
      expiresAt: proposal.expiresAt,
    };
  }

  submitProposalDraft(draft: ProposalDraft): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const correlationId = createCorrelationId();
    const targetDomains =
      draft.actionType === 'execute-task-plan' && draft.scopedSteps?.length
        ? Array.from(new Set(draft.scopedSteps.map((s) => s.domain)))
        : [draft.domain];

    for (const d of targetDomains) {
      if (this.permissions.evaluate(d, 'propose') === 'deny') {
        const blocked = this.approvals.enqueueProposal(
          draft,
          correlationId,
          'blocked',
          `Proposal creation denied for ${d}.`
        );
        this.syncStoreSlices();
        return {
          ok: false,
          message: `Proposals are currently denied for ${d} in Permission Manager.`,
          proposal: blocked.record,
        };
      }
      if (this.permissions.evaluate(d, 'write') === 'deny') {
        const blocked = this.approvals.enqueueProposal(
          draft,
          correlationId,
          'blocked',
          `Write scope is set to deny for ${d}.`
        );
        this.syncStoreSlices();
        return {
          ok: false,
          message: `Write access to ${d} is denied by policy — proposal recorded as blocked.`,
          proposal: blocked.record,
        };
      }
    }

    const { record, created } = this.approvals.enqueueProposal(draft, correlationId, 'pending');
    if (draft.findingFingerprint || draft.fingerprint) {
      this.findingLifecycle.linkProposal(draft.findingFingerprint || draft.fingerprint, record.id);
    }

    if (created) {
      this.taskManager.createTask({
        title: `Awaiting approval: ${draft.title}`,
        kind: draft.actionType === 'execute-task-plan' ? 'plan-execution' : 'proposal-execution',
        actor: draft.originAgent,
        domain: draft.domain,
        correlationId,
        proposalId: record.id,
        planId: draft.planId,
        stepId: draft.stepId,
        status: 'waiting-approval',
        summary: `Expires ${record.expiresAt ? record.expiresAt.slice(0, 10) : 'never'} · rev ${record.revision}`,
      });
      this.inbox.push({
        dedupeKey: `approval-queued:${record.id}`,
        kind: 'approval',
        severity: draft.riskTier === 'medium' ? 'medium' : 'info',
        title: `Queued for approval: ${record.title}`,
        detail: record.rationale,
        domain: record.domain,
        correlationId,
        sourceEvent: 'core:proposal-queued',
        target: { label: 'Review proposal', stewardView: 'approvals', itemId: record.id },
      });
    }

    this.syncStoreSlices({
      stages: updateStageList(this.stateManager.getState().stages, {
        propose: { status: 'done', detail: draft.title },
        'request-approval': {
          status: 'waiting',
          detail: `${this.approvals.pendingCount()} proposal(s) awaiting decision`,
        },
      }),
    });

    const allAuto = targetDomains.every((d) => this.permissions.evaluate(d, 'write') === 'auto');
    if (allAuto) {
      const auth = this.permissions.mintApprovalAuthorization(
        'policy-auto',
        'Auto-approved by user policy',
        this.buildScopeForProposal(record)
      );
      const authorized = this.approvals.attachAuthorization(record.id, auth);
      if (authorized) {
        return this.runAuthorized(authorized);
      }
    }

    return {
      ok: true,
      message: created
        ? 'Proposal queued in Approvals for explicit review.'
        : 'Matching proposal is already open in Approvals (diff refreshed).',
      proposal: record,
    };
  }

  reviseProposal(
    proposalId: string,
    patch: {
      summary?: string;
      rationale?: string;
      decisionNote?: string;
      fieldSelections?: FieldSelectionMap;
      ttlMs?: number | null;
    }
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const updated = this.approvals.reviseProposal(proposalId, patch);
    if (!updated) {
      return { ok: false, message: 'Proposal not found or already executed.' };
    }
    this.eventBus.emit('core:proposal-revised', {
      source: 'core',
      summary: `Revised "${updated.title}" to rev ${updated.revision} (prior authorization cleared).`,
      correlationId: updated.correlationId,
      affectedDomains: [updated.domain],
    });
    this.syncStoreSlices();
    return {
      ok: true,
      message: `Saved revision ${updated.revision}. Explicit approval is required before execution.`,
      proposal: updated,
    };
  }

  cancelProposal(proposalId: string, reason = ''): { ok: boolean; message: string } {
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    if (existing.status === 'executed') {
      return { ok: false, message: 'Executed proposals cannot be cancelled (use Rollback in Operations).' };
    }
    const cleanReason = reason.trim() || 'Cancelled by user prior to execution.';
    this.approvals.setStatus(proposalId, 'cancelled', { decisionNote: cleanReason });
    if (existing.planId && existing.stepId) {
      this.taskPlans.updateStep(existing.planId, existing.stepId, {
        status: 'cancelled',
        lastResult: cleanReason,
      });
    }
    this.history.append({
      proposalId: existing.id,
      proposalRevision: existing.revision,
      planId: existing.planId,
      actionType: existing.actionType,
      title: existing.title,
      domain: existing.domain,
      originAgent: existing.originAgent,
      approvedBy: 'user',
      approvalNote: cleanReason,
      correlationId: existing.correlationId,
      executedAt: new Date().toISOString(),
      durationMs: 0,
      outcome: 'cancelled',
      verificationStatus: 'not-applicable',
      verificationDetail: 'No storage records modified.',
      targetKeys: existing.targetKeys,
      beforeSummary: `${existing.status} rev ${existing.revision}`,
      afterSummary: 'Cancelled by user',
      diff: existing.diff,
    });
    this.syncStoreSlices();
    return { ok: true, message: 'Proposal cancelled and recorded in Execution History.' };
  }

  refreshAndReopenProposal(
    proposalId: string,
    ttlMs: number | null = DEFAULT_PROPOSAL_TTL_MS
  ): { ok: boolean; message: string; proposal?: ProposalRecord } {
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    if (existing.status === 'executed') {
      return { ok: false, message: 'Executed proposals cannot be reopened.' };
    }
    const graph = buildReadOnlyCareerGraph(createCorrelationId(), this.bridge);
    const freshComparisons =
      existing.actionType === 'sync-legacy-profile-mirror'
        ? graph.syncComparison.legacyFields.map((c) => ({ ...c }))
        : existing.actionType === 'refresh-compiled-profile'
        ? graph.syncComparison.compiledFields.map((c) => ({ ...c }))
        : existing.fieldComparisons;

    const updated = this.approvals.reviseProposal(proposalId, {
      summary: 'Refreshed comparison snapshot and reopened for approval',
      fieldComparisons: freshComparisons,
      ttlMs,
      reopenAsPending: true,
    });
    if (!updated) return { ok: false, message: 'Unable to refresh proposal.' };
    this.syncStoreSlices();
    return {
      ok: true,
      message: `Proposal refreshed as rev ${updated.revision} and moved to Pending.`,
      proposal: updated,
    };
  }

  approveAndExecuteProposal(proposalId: string, note = ''): { ok: boolean; message: string } {
    this.sweepExpiredProposals(true);
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    if (existing.status === 'executed') {
      return { ok: false, message: 'Proposal has already been executed.' };
    }
    if (existing.status === 'expired') {
      this.syncStoreSlices();
      return {
        ok: false,
        message: 'Proposal has expired. Refresh and reopen it to create a new revision before approving.',
      };
    }
    if (existing.status === 'cancelled') {
      return { ok: false, message: 'Cancelled proposals cannot be executed. Refresh and reopen first.' };
    }
    const scope = this.buildScopeForProposal(existing);
    const auth = this.permissions.mintApprovalAuthorization('user', note, scope);
    const authorized = this.approvals.attachAuthorization(proposalId, auth);
    if (!authorized) return { ok: false, message: 'Unable to authorize proposal.' };
    return this.runAuthorized(authorized);
  }

  private runAuthorized(
    authorized: ProposalRecord
  ): { ok: boolean; message: string; proposal: ProposalRecord } {
    this.eventScheduler.markExecutorCorrelation(authorized.correlationId);
    this.syncStoreSlices({
      lifecycleStatus: 'executing',
      stages: updateStageList(this.stateManager.getState().stages, {
        execute: { status: 'active', detail: authorized.title },
      }),
    });

    const outcome = this.executor.executeAuthorizedProposal(authorized);
    const latest = this.approvals.getById(authorized.id) || authorized;

    // Reflect execution outcomes back onto Task Plans store
    if (authorized.planId) {
      const plan = this.taskPlans.getById(authorized.planId);
      if (plan) {
        if (outcome.stepResults) {
          const resultMap = new Map(outcome.stepResults.map((r) => [r.stepId, r]));
          for (const step of plan.steps) {
            const sr = resultMap.get(step.id);
            if (sr) {
              this.taskPlans.updateStep(plan.id, step.id, {
                status: sr.ok ? 'completed' : 'failed',
                lastResult: sr.ok ? sr.after : sr.verificationDetail,
              });
            } else if (
              !outcome.ok &&
              step.permissionRequirement === 'write-requires-approval' &&
              step.status === 'waiting-approval'
            ) {
              this.taskPlans.updateStep(plan.id, step.id, {
                status: 'blocked',
                lastResult: 'Halted after an earlier step failed.',
              });
            }
          }
        } else if (authorized.stepId) {
          this.taskPlans.updateStep(plan.id, authorized.stepId, {
            status: outcome.ok ? 'completed' : 'failed',
            lastResult: outcome.ok
              ? outcome.historyRecord.afterSummary
              : outcome.errorMessage || 'Step execution failed',
          });
        }
        const updatedPlan = this.taskPlans.getById(plan.id);
        if (updatedPlan) {
          const allWritesDone = updatedPlan.steps
            .filter((s) => s.permissionRequirement === 'write-requires-approval')
            .every((s) => s.status === 'completed' || s.status === 'skipped');
          if (allWritesDone) {
            for (const s of updatedPlan.steps) {
              if (s.permissionRequirement === 'read-only' && s.status !== 'completed') {
                this.taskPlans.updateStep(plan.id, s.id, {
                  status: 'completed',
                  lastResult: 'Verified during post-execution inspection.',
                });
              }
            }
          }
        }
      }
    }

    this.inbox.push({
      dedupeKey: `exec-outcome:${outcome.historyRecord.id}`,
      kind: outcome.ok ? 'completed' : 'warning',
      severity: outcome.ok ? 'info' : 'medium',
      title: outcome.ok ? `Completed: ${authorized.title}` : `Execution stopped: ${authorized.title}`,
      detail: outcome.ok
        ? outcome.historyRecord.verificationDetail
        : outcome.errorMessage || outcome.historyRecord.verificationDetail,
      domain: authorized.domain,
      correlationId: authorized.correlationId,
      sourceEvent: 'core:operation-executed',
      target: { label: 'View history', stewardView: 'operations', itemId: outcome.historyRecord.id },
    });

    const stages = updateStageList(this.stateManager.getState().stages, {
      execute: outcome.ok
        ? { status: 'done', detail: authorized.title }
        : { status: 'attention', detail: outcome.errorMessage || 'Execution failed' },
      verify:
        outcome.historyRecord.verificationStatus === 'verified'
          ? { status: 'done', detail: outcome.historyRecord.verificationDetail }
          : { status: 'attention', detail: outcome.historyRecord.verificationDetail },
      remember: {
        status: 'done',
        detail: `Logged ${outcome.historyRecord.id} (${this.history.list().length} total)`,
      },
    });
    this.syncStoreSlices({ lifecycleStatus: 'ready', stages });

    this.runInspection(`Post-execution verify: ${authorized.actionType}`, [authorized.domain]);

    return {
      ok: outcome.ok,
      message: outcome.ok
        ? `Executed and verified: ${outcome.historyRecord.afterSummary}`
        : outcome.errorMessage || 'Operation could not complete.',
      proposal: latest,
    };
  }

  rejectProposal(proposalId: string, note = ''): { ok: boolean; message: string } {
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    const cleanNote = note.trim() || 'Rejected during manual approval review.';
    this.approvals.setStatus(proposalId, 'rejected', { decisionNote: cleanNote });
    this.history.append({
      proposalId: existing.id,
      proposalRevision: existing.revision,
      planId: existing.planId,
      actionType: existing.actionType,
      title: existing.title,
      domain: existing.domain,
      originAgent: existing.originAgent,
      approvedBy: 'user',
      approvalNote: cleanNote,
      correlationId: existing.correlationId,
      executedAt: new Date().toISOString(),
      durationMs: 0,
      outcome: 'rejected',
      verificationStatus: 'not-applicable',
      verificationDetail: 'No storage records modified.',
      targetKeys: existing.targetKeys,
      beforeSummary: 'Pending approval',
      afterSummary: 'Rejected by user',
      diff: existing.diff,
    });
    this.syncStoreSlices({
      stages: updateStageList(this.stateManager.getState().stages, {
        'request-approval':
          this.approvals.pendingCount() > 0
            ? { status: 'waiting', detail: `${this.approvals.pendingCount()} pending` }
            : { status: 'done', detail: 'Queue cleared' },
        remember: { status: 'done', detail: `Recorded rejection for ${existing.id}` },
      }),
    });
    return { ok: true, message: 'Proposal rejected and logged.' };
  }

  deferProposal(proposalId: string, note = ''): { ok: boolean; message: string } {
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    const cleanNote = note.trim() || 'Deferred for later review.';
    this.approvals.setStatus(proposalId, 'deferred', { decisionNote: cleanNote });
    this.syncStoreSlices();
    return { ok: true, message: 'Proposal moved to Deferred.' };
  }

  reopenProposal(proposalId: string): { ok: boolean; message: string } {
    return this.refreshAndReopenProposal(proposalId, DEFAULT_PROPOSAL_TTL_MS);
  }

  // --- P2-11 Foreground Task Queue Retry & Cancel ---

  retryTask(taskId: string): { ok: boolean; message: string } {
    const prep = this.taskManager.prepareRetry(taskId);
    if (!prep.ok) return { ok: false, message: prep.reason };
    const task = prep.task;

    if (task.kind === 'inspection') {
      this.runInspection(`Retry (${task.attemptCount}/${task.maxRetries})`, task.dirtyDomains);
      this.taskManager.transition(
        task.id,
        'completed',
        `Retry attempt ${task.attemptCount}/${task.maxRetries} succeeded.`
      );
      this.syncStoreSlices();
      return { ok: true, message: `Inspection retried (attempt ${task.attemptCount}/${task.maxRetries}).` };
    }

    if ((task.kind === 'proposal-execution' || task.kind === 'plan-execution') && task.proposalId) {
      const reopened = this.refreshAndReopenProposal(task.proposalId, DEFAULT_PROPOSAL_TTL_MS);
      if (reopened.ok) {
        this.taskManager.transition(
          task.id,
          'waiting-approval',
          `Attempt ${task.attemptCount}/${task.maxRetries}: proposal refreshed in Approvals for explicit re-approval.`
        );
        this.syncStoreSlices();
        return {
          ok: true,
          message: `Proposal refreshed as rev ${reopened.proposal?.revision} in Approvals for safe re-approval (writes never bypass permission gates).`,
        };
      }
      this.taskManager.transition(task.id, 'failed', reopened.message, reopened.message);
      this.syncStoreSlices();
      return { ok: false, message: reopened.message };
    }

    this.taskManager.transition(
      task.id,
      'failed',
      'Re-run specialist reviews manually from the Agents section.',
      'Interactive delegation requires direct rerun.'
    );
    this.syncStoreSlices();
    return { ok: false, message: 'Re-run delegation tasks directly from the Agents panel.' };
  }

  cancelTask(taskId: string, reason = 'Cancelled by user'): { ok: boolean; message: string } {
    const res = this.taskManager.cancel(taskId, reason);
    if (!res.ok) return { ok: false, message: res.reason };
    if (res.task.proposalId) {
      const prop = this.approvals.getById(res.task.proposalId);
      if (prop && prop.status === 'pending') {
        this.cancelProposal(prop.id, reason);
      }
    }
    this.syncStoreSlices();
    return { ok: true, message: 'Task cancelled.' };
  }

  // --- P2-07 Intelligence Inbox Controls ---

  markInboxRead(id: string, read: boolean): void {
    this.inbox.setRead(id, read);
    this.syncStoreSlices();
  }

  markAllInboxRead(): void {
    this.inbox.markAllRead();
    this.syncStoreSlices();
  }

  clearReadInbox(): void {
    this.inbox.clearRead();
    this.syncStoreSlices();
  }

  // --- Recovery & Governance ---

  rollbackExecution(historyId: string): { ok: boolean; message: string } {
    const res = this.executor.rollbackHistoryEntry(historyId);
    this.runInspection('Post-rollback verification');
    return { ok: res.ok, message: res.detail };
  }

  resumeCheckpoint(checkpointId: string): { ok: boolean; message: string } {
    const res = this.executor.resumeCheckpoint(checkpointId);
    this.runInspection('Post-recovery resume');
    return { ok: res.ok, message: res.detail };
  }

  rollbackCheckpoint(checkpointId: string): { ok: boolean; message: string } {
    const cp = this.recovery.getById(checkpointId);
    if (!cp) return { ok: false, message: 'Checkpoint not found.' };
    const res = this.executor.rollbackCheckpoint(cp);
    this.runInspection('Post-recovery rollback');
    return { ok: res.ok, message: res.detail };
  }

  dismissCheckpoint(checkpointId: string): { ok: boolean; message: string } {
    const res = this.executor.dismissCheckpoint(checkpointId);
    this.runInspection('Recovery checkpoint dismissed');
    return { ok: res.ok, message: res.detail };
  }

  setPermissionRule(domain: DomainId, scope: PermissionScope, mode: PermissionMode): void {
    this.permissions.setRule(domain, scope, mode);
    this.syncStoreSlices();
  }

  resetPermissionDefaults(): void {
    this.permissions.resetDefaults();
    this.syncStoreSlices();
  }

  clearFinishedTasks(): void {
    this.taskManager.clearFinished();
    this.syncStoreSlices();
  }

  clearErrors(): void {
    this.errorHandler.clear();
    this.syncStoreSlices({
      diagnostics: this.buildDiagnostics(this.stateManager.getState().graph),
    });
  }

  buildOperationsMarkdownReport(): string {
    const s = this.stateManager.getState();
    const lines: string[] = [
      '# Career Engine V2.3 — Data Steward Operations Summary',
      '',
      `- **Generated**: ${new Date().toISOString()}`,
      `- **Runtime Version**: ${RUNTIME_VERSION} (${s.slateRegistry.operatingMode})`,
      `- **Last Inspection**: ${s.lastInspectionAt || 'Not run yet'}`,
      `- **Pending Approvals**: ${s.counts.pendingApprovals} (${s.counts.expiredApprovals} expired)`,
      `- **Active Task Plans**: ${s.counts.activePlans}`,
      `- **Unread Inbox Items**: ${s.counts.unreadInbox}`,
      `- **Proactive Recommendations**: ${s.counts.proactiveRecommendations}`,
      `- **Saved Career Decisions**: ${s.counts.savedDecisions}`,
      `- **Interrupted Checkpoints**: ${s.counts.interruptedCheckpoints}`,
      `- **Active Findings**: ${s.counts.openFindings} (${s.counts.highSeverityFindings} high severity)`,
      `- **Tracked Records**: ${s.counts.trackedRecords} across 7 canonical domains`,
      `- **Completed Operations**: ${s.counts.completedExecutions}`,
      `- **Saved Manual-Only App Packages**: ${s.counts.savedPackages}`,
      `- **Resume Version Snapshots**: ${s.counts.resumeVersions} (${s.counts.evidenceLinks} evidence links)`,
      `- **Versioned Cover Letters**: ${s.counts.coverLetters}`,
      `- **Follow-Ups Due / Overdue**: ${s.counts.followUpsDue}`,
      `- **Cross-Workspace Record Links**: ${s.counts.recordLinks}`,
      `- **Event Scheduler**: accepted ${s.schedulerStats.acceptedCount}, deduped ${s.schedulerStats.deduplicatedCount}, suppressed loops ${s.schedulerStats.suppressedLoopCount}, scheduled runs ${s.schedulerStats.scheduledRunsCount}`,
      '',
      '## Domain Inventory',
      '',
      '| Domain | Records | Backing Keys Present | Status | Findings |',
      '| --- | ---: | ---: | --- | ---: |',
    ];
    for (const row of s.graph?.inventory || []) {
      lines.push(
        `| ${row.label} | ${row.recordCount} | ${row.presentKeyCount}/${row.totalKeyCount} | ${row.syncStatus} | ${row.findingCount} |`
      );
    }
    lines.push('', '## Active Findings', '');
    if (s.findings.length === 0) {
      lines.push('No inconsistencies detected in the latest read-only inspection.');
    } else {
      for (const f of s.findings) {
        lines.push(
          `- **[${f.severity.toUpperCase()} · ${f.lifecycleStatus}] ${f.title}** (${f.domain}) — ${f.summary}`
        );
      }
    }
    lines.push('', '## Recent Execution History', '');
    if (s.history.length === 0) {
      lines.push('No approved actions have been executed yet.');
    } else {
      for (const h of s.history.slice(0, 20)) {
        lines.push(
          `- \`${h.executedAt}\` · **${h.title}** (rev ${h.proposalRevision ?? 1}) · outcome: ${h.outcome} · verify: ${h.verificationStatus} · ${h.afterSummary}`
        );
      }
    }
    return lines.join('\n');
  }
}
