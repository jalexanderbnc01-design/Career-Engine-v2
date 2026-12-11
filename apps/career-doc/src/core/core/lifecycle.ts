import { attachFindingCountsToInventory, buildReadOnlyCareerGraph, internalDomainWriters } from '../data';
import { runReadOnlyAgentReview } from '../intelligence/agents';
import {
  buildProposalDraftFromFinding,
  createInitialStages,
  investigateCareerGraph,
  updateStageList,
} from '../intelligence/dataSteward';
import { ApprovalSystemStore } from '../operations/approvalSystem';
import { ExecutionHistoryStore } from '../operations/executionHistory';
import { OperationsExecutor } from '../operations/executor';
import { RecoveryJournalStore } from '../operations/recovery';
import { TaskQueueStore } from '../operations/taskQueue';
import { getConfiguredAiStatus } from '../shared/aiCompletion';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import type {
  AgentId,
  AgentReviewRecord,
  CoreSnapshot,
  DomainId,
  Finding,
  PermissionMode,
  PermissionScope,
  ProposalDraft,
  ProposalRecord,
  ReadOnlyCareerGraph,
  StewardStageRecord,
} from '../types';
import { createDefaultWorkspaceAdapters } from '../workspaces/registry';
import { CoreErrorHandler } from './errorHandler';
import { CoreEventBus } from './eventBus';
import { CorePermissionManager } from './permissionManager';
import { CoreServiceRegistry } from './serviceRegistry';
import { CoreStateManager } from './stateManager';
import { CoreTaskManager } from './taskManager';

export class CareerEngineCoreRuntime {
  readonly eventBus: CoreEventBus;
  readonly errorHandler: CoreErrorHandler;
  readonly permissions: CorePermissionManager;
  readonly serviceRegistry: CoreServiceRegistry;
  readonly taskQueue: TaskQueueStore;
  readonly taskManager: CoreTaskManager;
  readonly approvals: ApprovalSystemStore;
  readonly history: ExecutionHistoryStore;
  readonly recovery: RecoveryJournalStore;
  private readonly executor: OperationsExecutor;
  readonly stateManager: CoreStateManager;

  private bridge?: ShellStorageBridge;
  private busUnsubscribe?: () => void;
  private debounceTimer: number | null = null;
  private lastSelfEventAt = 0;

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
    });

    this.registerCoreServices();

    const initial: CoreSnapshot = {
      booted: false,
      bootedAt: null,
      lifecycleStatus: 'idle',
      activeNotice: null,
      lastInspectionAt: null,
      lastObservedTrigger: null,
      aiStatus: getConfiguredAiStatus(),
      stages: createInitialStages(),
      graph: null,
      findings: [],
      proposals: this.approvals.list(),
      tasks: this.taskManager.list(),
      history: this.history.list(),
      checkpoints: this.recovery.list(),
      permissions: this.permissions.getMatrix(),
      services: this.serviceRegistry.list(),
      workspaces: createDefaultWorkspaceAdapters(),
      events: this.eventBus.getRecentEvents(),
      errors: this.errorHandler.list(),
      agentReviews: [],
      counts: {
        pendingApprovals: this.approvals.pendingCount(),
        interruptedCheckpoints: this.recovery.interruptedCount(),
        openFindings: 0,
        highSeverityFindings: 0,
        trackedRecords: 0,
        completedExecutions: this.history.completedCount(),
      },
    };
    this.stateManager = new CoreStateManager(initial);

    const syncStores = () => this.syncStoreSlices();
    this.errorHandler.setChangeListener(syncStores);
    this.permissions.setChangeListener(syncStores);
    this.taskQueue.setChangeListener(syncStores);
    this.approvals.setChangeListener(syncStores);
    this.history.setChangeListener(syncStores);
    this.recovery.setChangeListener(syncStores);
  }

  private registerCoreServices(): void {
    const items: Array<[string, 'core' | 'data' | 'intelligence' | 'operations' | 'workspaces', string, string, unknown]> = [
      ['core.lifecycle', 'core', 'Application Lifecycle', 'Boot sequence, DOM/storage listeners, recovery check', this],
      ['core.state', 'core', 'State Manager', 'Centralized snapshot store + Action Desk event dispatch', this.stateManager],
      ['core.eventBus', 'core', 'Event Bus', 'Typed pub/sub + 15 legacy ce:* DOM bridges with correlation IDs', this.eventBus],
      ['core.serviceRegistry', 'core', 'Service Registry', 'Runtime catalog of registered V2 modules', this.serviceRegistry],
      ['core.taskManager', 'core', 'Task Manager', 'Lifecycle tracker linked to Operations Task Queue', this.taskManager],
      ['core.permissions', 'core', 'Permission Manager', 'Per-domain read/propose/write authorization matrix', this.permissions],
      ['core.errorHandler', 'core', 'Error Handler', 'Listener-isolated exception capture + persistent journal', this.errorHandler],
      ['data.repositories', 'data', 'Domain Repositories (7)', 'Non-destructive wrappers for Identity, Employment, Skills, Opportunities, Applications, Resumes, Career Plans', 'internal-scoped'],
      ['intelligence.steward', 'intelligence', 'Data Steward & 4 Agents', 'Read-only 10-stage orchestrator (propose-only authority)', 'propose-only'],
      ['operations.taskQueue', 'operations', 'Task Queue', 'Bounded persistent task ledger (max 100)', this.taskQueue],
      ['operations.approvals', 'operations', 'Approval System', 'Deduplicated pending proposal & approval-token queue (max 120)', this.approvals],
      ['operations.history', 'operations', 'Execution History', 'Persistent audit trail + reversible snapshots (max 150)', this.history],
      ['operations.validation', 'operations', 'Validation', 'Pre-execution precondition & post-write storage verification', 'active'],
      ['operations.recovery', 'operations', 'Recovery Journal', 'Write-ahead checkpoint scan, resume, and rollback store', this.recovery],
      ['operations.executor', 'operations', 'Operations Executor', 'Sole authorized write handler gateway', 'restricted'],
      ['workspaces.registry', 'workspaces', 'Workspace Registry', 'Descriptors for 5 primary workspaces, Data Steward, and legacy HTML tools', 'active'],
    ];
    for (const [id, layer, name, notes, instance] of items) {
      this.serviceRegistry.register({ id, layer, name, version: '2.0.0', status: 'active', notes }, instance);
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

  private computeCounts(graph: ReadOnlyCareerGraph | null, findings: Finding[]): CoreSnapshot['counts'] {
    const trackedRecords = graph
      ? graph.inventory.reduce((sum, row) => sum + row.recordCount, 0)
      : 0;
    return {
      pendingApprovals: this.approvals.pendingCount(),
      interruptedCheckpoints: this.recovery.interruptedCount(),
      openFindings: findings.length,
      highSeverityFindings: findings.filter((f) => f.severity === 'high').length,
      trackedRecords,
      completedExecutions: this.history.completedCount(),
    };
  }

  private syncStoreSlices(extra?: Partial<CoreSnapshot>): void {
    this.stateManager.setState((prev) => {
      const nextFindings = extra?.findings ?? prev.findings;
      const nextGraph = extra?.graph !== undefined ? extra.graph : prev.graph;
      return {
        ...prev,
        ...extra,
        aiStatus: getConfiguredAiStatus(),
        proposals: this.approvals.list(),
        tasks: this.taskManager.list(),
        history: this.history.list(),
        checkpoints: this.recovery.list(),
        permissions: this.permissions.getMatrix(),
        services: this.serviceRegistry.list(),
        events: this.eventBus.getRecentEvents(),
        errors: this.errorHandler.list(),
        counts: this.computeCounts(nextGraph, nextFindings),
      };
    });
  }

  boot(bridge?: ShellStorageBridge): CoreSnapshot {
    if (bridge) this.bridge = bridge;
    if (this.stateManager.getState().booted) {
      return this.stateManager.getState();
    }

    const correlationId = createCorrelationId();
    this.eventBus.attachBrowserBridges();
    const interrupted = this.recovery.scanAndMarkInterrupted();

    let stages = updateStageList(this.stateManager.getState().stages, {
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
          ? `Career Engine Core V2 booted (${interrupted.length} interrupted checkpoint detected)`
          : 'Career Engine Core V2 booted cleanly',
      correlationId,
    });

    this.busUnsubscribe = this.eventBus.on('*', (ev) => {
      if (ev.source === 'dom-bridge' || ev.source === 'storage') {
        if (Date.now() - this.lastSelfEventAt < 600) return;
        this.scheduleObservation(`Event: ${ev.channel}`);
      } else {
        this.syncStoreSlices();
      }
    });

    this.syncStoreSlices({
      booted: true,
      bootedAt: new Date().toISOString(),
      lifecycleStatus: 'ready',
      stages,
    });

    // Run passive read-only inspection on startup (never mutates user data)
    return this.runInspection('Startup observation');
  }

  private scheduleObservation(trigger: string): void {
    if (typeof window === 'undefined') return;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    this.syncStoreSlices({
      lifecycleStatus: 'observing',
      lastObservedTrigger: trigger,
      stages: updateStageList(this.stateManager.getState().stages, {
        observe: { status: 'active', detail: trigger },
      }),
    });
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      this.runInspection(trigger);
    }, 450);
  }

  shutdown(): void {
    if (this.debounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.busUnsubscribe?.();
    this.busUnsubscribe = undefined;
    this.eventBus.detachBrowserBridges();
    this.syncStoreSlices({ booted: false, lifecycleStatus: 'idle' });
  }

  /**
   * Executes stages 1–3 (Observe -> Understand -> Investigate) strictly read-only,
   * and automatically bridges any high-severity safety issues or pending legacy
   * profile proposals into the Approvals queue (still paused for user approval).
   */
  runInspection(trigger = 'Manual inspection'): CoreSnapshot {
    const correlationId = createCorrelationId();
    const task = this.taskManager.createTask({
      title: `Data Steward inspection`,
      kind: 'inspection',
      actor: 'data-steward',
      correlationId,
      status: 'running',
      summary: trigger,
    });

    try {
      const rawGraph = buildReadOnlyCareerGraph(correlationId, this.bridge);
      const findings = investigateCareerGraph(rawGraph);
      const hydratedGraph: ReadOnlyCareerGraph = {
        ...rawGraph,
        inventory: attachFindingCountsToInventory(rawGraph, findings),
      };

      // Bridge pending legacy profile proposals and high-severity safety repairs as pending proposals (never auto-written)
      let newlyQueued = 0;
      for (const f of findings) {
        const shouldAutoQueueProposal =
          f.suggestedActionType === 'apply-legacy-profile-proposal' ||
          f.severity === 'high';
        if (!shouldAutoQueueProposal) continue;
        if (this.permissions.evaluate(f.domain, 'propose') === 'deny') continue;
        const draft = buildProposalDraftFromFinding(f, hydratedGraph);
        if (!draft) continue;
        const res = this.approvals.enqueueProposal(draft, correlationId, 'pending');
        if (res.created) newlyQueued += 1;
      }

      const pendingCount = this.approvals.pendingCount();
      const interruptedCount = this.recovery.interruptedCount();
      const totalRecords = hydratedGraph.inventory.reduce((s, r) => s + r.recordCount, 0);

      let stages: StewardStageRecord[] = updateStageList(this.stateManager.getState().stages, {
        observe: { status: 'done', detail: trigger },
        understand: {
          status: 'done',
          detail: `${totalRecords} record(s) mapped across 7 domains`,
        },
        investigate: {
          status: findings.length > 0 ? 'waiting' : 'done',
          detail:
            findings.length > 0
              ? `${findings.length} real item(s) identified`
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
        `${findings.length} finding(s) across ${totalRecords} record(s)`
      );
      this.eventBus.emit('core:inspection-completed', {
        source: 'steward',
        summary: `Inspection finished (${trigger}): ${findings.length} finding(s), ${pendingCount} pending approval(s)`,
        correlationId,
        affectedDomains: findings.map((f) => f.domain),
      });

      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        lastInspectionAt: hydratedGraph.capturedAt,
        lastObservedTrigger: trigger,
        activeNotice: null,
        graph: hydratedGraph,
        findings,
        stages,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Inspection failed.';
      this.taskManager.transition(task.id, 'failed', msg);
      this.errorHandler.capture('steward:inspect', err, 'error', correlationId);
      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        activeNotice: msg,
      });
    }

    return this.stateManager.getState();
  }

  async delegateToAgent(agentId: AgentId, focusPrompt?: string): Promise<AgentReviewRecord> {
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
        delegate: { status: 'active', detail: `Reviewing via ${agentId}...` },
      }),
    });

    try {
      const review = await runReadOnlyAgentReview(agentId, graph, correlationId, focusPrompt);
      this.taskManager.transition(
        task.id,
        'completed',
        `${review.providerLabel} · ${review.draftProposals.length} draft(s)`
      );
      this.eventBus.emit('core:agent-delegated', {
        source: 'steward',
        summary: `${review.agentName} returned ${review.draftProposals.length} draft(s) via ${review.source}`,
        correlationId,
      });
      const prevReviews = this.stateManager.getState().agentReviews;
      this.syncStoreSlices({
        lifecycleStatus: 'ready',
        agentReviews: [review, ...prevReviews].slice(0, 20),
        stages: updateStageList(this.stateManager.getState().stages, {
          delegate: {
            status: 'done',
            detail: `${review.agentName} (${review.source === 'configured-ai' ? 'AI' : 'local'})`,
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
      this.taskManager.transition(task.id, 'failed', msg);
      this.errorHandler.capture(`delegate:${agentId}`, err, 'error', correlationId);
      this.syncStoreSlices({ lifecycleStatus: 'ready', activeNotice: msg });
      throw err;
    }
  }

  queueProposalFromFinding(findingId: string): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const state = this.stateManager.getState();
    const finding = state.findings.find((f) => f.id === findingId);
    if (!finding) return { ok: false, message: 'Finding is no longer active.' };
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

  queueDraftFromAgentReview(reviewId: string, fingerprint: string): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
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

  submitProposalDraft(draft: ProposalDraft): {
    ok: boolean;
    message: string;
    proposal?: ProposalRecord;
  } {
    const correlationId = createCorrelationId();
    const proposePolicy = this.permissions.evaluate(draft.domain, 'propose');
    if (proposePolicy === 'deny') {
      const blocked = this.approvals.enqueueProposal(
        draft,
        correlationId,
        'blocked',
        `Proposal creation denied for ${draft.domain}.`
      );
      this.syncStoreSlices();
      return {
        ok: false,
        message: `Proposals are currently denied for ${draft.domain} in Permission Manager.`,
        proposal: blocked.record,
      };
    }

    const writePolicy = this.permissions.evaluate(draft.domain, 'write');
    if (writePolicy === 'deny') {
      const blocked = this.approvals.enqueueProposal(
        draft,
        correlationId,
        'blocked',
        `Write scope is set to deny for ${draft.domain}.`
      );
      this.syncStoreSlices();
      return {
        ok: false,
        message: `Write access to ${draft.domain} is denied by policy — proposal recorded as blocked.`,
        proposal: blocked.record,
      };
    }

    const { record, created } = this.approvals.enqueueProposal(draft, correlationId, 'pending');
    if (created) {
      this.taskManager.createTask({
        title: `Awaiting approval: ${draft.title}`,
        kind: 'proposal-execution',
        actor: draft.originAgent,
        domain: draft.domain,
        correlationId,
        proposalId: record.id,
        status: 'waiting-approval',
        summary: `Write policy for ${draft.domain}: ${writePolicy}`,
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

    if (writePolicy === 'auto') {
      const auth = this.permissions.mintApprovalAuthorization('policy-auto', 'Auto-approved by user policy');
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

  approveAndExecuteProposal(proposalId: string, note = ''): { ok: boolean; message: string } {
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    if (existing.status === 'executed') {
      return { ok: false, message: 'Proposal has already been executed.' };
    }
    const auth = this.permissions.mintApprovalAuthorization('user', note);
    const authorized = this.approvals.attachAuthorization(proposalId, auth);
    if (!authorized) return { ok: false, message: 'Unable to authorize proposal.' };
    return this.runAuthorized(authorized);
  }

  private runAuthorized(authorized: ProposalRecord): { ok: boolean; message: string; proposal: ProposalRecord } {
    this.lastSelfEventAt = Date.now();
    this.syncStoreSlices({
      lifecycleStatus: 'executing',
      stages: updateStageList(this.stateManager.getState().stages, {
        execute: { status: 'active', detail: authorized.title },
      }),
    });

    const outcome = this.executor.executeAuthorizedProposal(authorized);
    const latest = this.approvals.getById(authorized.id) || authorized;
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

    // Re-inspect read-only graph immediately so resolved findings drop off naturally
    this.runInspection(`Post-execution verify: ${authorized.actionType}`);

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
    const existing = this.approvals.getById(proposalId);
    if (!existing) return { ok: false, message: 'Proposal not found.' };
    this.approvals.setStatus(proposalId, 'pending', { lastError: undefined });
    this.syncStoreSlices();
    return { ok: true, message: 'Proposal returned to Pending approvals.' };
  }

  rollbackExecution(historyId: string): { ok: boolean; message: string } {
    this.lastSelfEventAt = Date.now();
    const res = this.executor.rollbackHistoryEntry(historyId);
    this.runInspection('Post-rollback verification');
    return { ok: res.ok, message: res.detail };
  }

  resumeCheckpoint(checkpointId: string): { ok: boolean; message: string } {
    this.lastSelfEventAt = Date.now();
    const res = this.executor.resumeCheckpoint(checkpointId);
    this.runInspection('Post-recovery resume');
    return { ok: res.ok, message: res.detail };
  }

  rollbackCheckpoint(checkpointId: string): { ok: boolean; message: string } {
    const cp = this.recovery.getById(checkpointId);
    if (!cp) return { ok: false, message: 'Checkpoint not found.' };
    this.lastSelfEventAt = Date.now();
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
    this.syncStoreSlices();
  }

  buildOperationsMarkdownReport(): string {
    const s = this.stateManager.getState();
    const lines: string[] = [
      '# Career Engine V2 — Data Steward Operations Summary',
      '',
      `- **Generated**: ${new Date().toISOString()}`,
      `- **Last Inspection**: ${s.lastInspectionAt || 'Not run yet'}`,
      `- **Pending Approvals**: ${s.counts.pendingApprovals}`,
      `- **Interrupted Checkpoints**: ${s.counts.interruptedCheckpoints}`,
      `- **Open Findings**: ${s.counts.openFindings} (${s.counts.highSeverityFindings} high severity)`,
      `- **Tracked Records**: ${s.counts.trackedRecords} across 7 canonical domains`,
      `- **Completed Operations**: ${s.counts.completedExecutions}`,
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
    lines.push('', '## Open Findings', '');
    if (s.findings.length === 0) {
      lines.push('No inconsistencies detected in the latest read-only inspection.');
    } else {
      for (const f of s.findings) {
        lines.push(`- **[${f.severity.toUpperCase()}] ${f.title}** (${f.domain}) — ${f.summary}`);
      }
    }
    lines.push('', '## Recent Execution History', '');
    if (s.history.length === 0) {
      lines.push('No approved actions have been executed yet.');
    } else {
      for (const h of s.history.slice(0, 20)) {
        lines.push(
          `- \`${h.executedAt}\` · **${h.title}** · outcome: ${h.outcome} · verify: ${h.verificationStatus} · ${h.afterSummary}`
        );
      }
    }
    return lines.join('\n');
  }
}
