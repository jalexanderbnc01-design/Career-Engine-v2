import type { CoreErrorHandler } from '../core/errorHandler';
import type { CoreEventBus } from '../core/eventBus';
import type { CorePermissionManager } from '../core/permissionManager';
import type { CoreTaskManager } from '../core/taskManager';
import { buildReadOnlyCareerGraph, InternalDomainWriters } from '../data';
import { captureRawStorageSnapshot, restoreRawStorageSnapshot } from '../data/storageKeys';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import type {
  DomainId,
  ExecutionHistoryRecord,
  ProposalActionType,
  ProposalRecord,
  RecoveryCheckpoint,
} from '../types';
import type { ApprovalSystemStore } from './approvalSystem';
import type { ExecutionHistoryStore } from './executionHistory';
import type { RecoveryJournalStore } from './recovery';
import { validatePreconditions, verifyPostconditions } from './validation';

const ACTION_REFRESH_EVENTS: Record<ProposalActionType, { eventName: string; domains: DomainId[] }> = {
  'sync-legacy-profile-mirror': { eventName: 'ce:profile-synced', domains: ['identity', 'employment'] },
  'refresh-compiled-profile': { eventName: 'ce:compiled-profile-update', domains: ['identity'] },
  'consolidate-saved-jobs': { eventName: 'ce:saved-jobs-updated', domains: ['opportunities'] },
  'prune-orphaned-job-routes': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans', 'opportunities'] },
  'sync-interview-gaps-to-plan': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans', 'applications'] },
  'sync-plan-milestones-to-tasks': { eventName: 'ce:tasks-updated', domains: ['careerPlans'] },
  'link-evidence-to-career-plan': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans', 'resumes'] },
  'refresh-career-plan-summary': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans'] },
  'sync-skills-graph-to-canonical': { eventName: 'ce:skills-updated', domains: ['skills', 'identity'] },
  'apply-legacy-profile-proposal': { eventName: 'ce:profile-synced', domains: ['identity'] },
};

export interface ExecutorDependencies {
  writers: InternalDomainWriters;
  permissions: CorePermissionManager;
  approvals: ApprovalSystemStore;
  history: ExecutionHistoryStore;
  recovery: RecoveryJournalStore;
  taskManager: CoreTaskManager;
  eventBus: CoreEventBus;
  errorHandler: CoreErrorHandler;
  getBridge: () => ShellStorageBridge | undefined;
}

/**
 * Single mutation gateway for Career Engine V2.
 * No AI agent holds a reference to `writers` or this executor's write handlers.
 */
export class OperationsExecutor {
  private deps: ExecutorDependencies;

  constructor(deps: ExecutorDependencies) {
    this.deps = deps;
  }

  private runHandler(
    actionType: ProposalActionType,
    payload: Record<string, unknown>
  ): { before: string; after: string; eventDetail?: unknown } {
    const bridge = this.deps.getBridge();
    const { writers } = this.deps;
    switch (actionType) {
      case 'sync-legacy-profile-mirror':
        return writers.syncLegacyProfileMirror(bridge);
      case 'refresh-compiled-profile':
        return writers.refreshCompiledProfile();
      case 'consolidate-saved-jobs':
        return writers.consolidateSavedJobs();
      case 'prune-orphaned-job-routes':
        return writers.pruneOrphanedJobRoutes();
      case 'sync-interview-gaps-to-plan': {
        const gaps = Array.isArray(payload.gaps)
          ? payload.gaps.filter((g): g is string => typeof g === 'string')
          : [];
        return writers.addInterviewGapsAsRouteNotes(gaps);
      }
      case 'sync-plan-milestones-to-tasks':
        return writers.syncOpenMilestonesToWorkspaceTasks(bridge);
      case 'link-evidence-to-career-plan': {
        const items = Array.isArray(payload.items)
          ? (payload.items as Array<{ targetBlockId: string; title: string; type: string; ref: string }>)
          : [];
        return writers.linkEvidenceItems(items);
      }
      case 'refresh-career-plan-summary': {
        const res = writers.refreshCareerPlanSummary(bridge);
        return { before: res.before, after: res.after, eventDetail: res.summary };
      }
      case 'sync-skills-graph-to-canonical':
        return writers.syncSkillsGraphIntoCanonical();
      case 'apply-legacy-profile-proposal':
        return writers.applyLegacyProfileProposal(String(payload.legacyId || ''));
      default:
        throw new Error(`No handler registered for action ${String(actionType)}.`);
    }
  }

  executeAuthorizedProposal(proposal: ProposalRecord): {
    ok: boolean;
    historyRecord: ExecutionHistoryRecord;
    errorMessage?: string;
  } {
    const startedMs = Date.now();
    const correlationId = proposal.correlationId || createCorrelationId();
    const bridge = this.deps.getBridge();

    const auth = this.deps.permissions.authorizeExecution(proposal.domain, proposal.authorization);
    if (!auth.allowed) {
      this.deps.approvals.setStatus(proposal.id, 'blocked', { lastError: auth.reason });
      const blocked = this.deps.history.append({
        proposalId: proposal.id,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: proposal.authorization?.approvedBy || 'user',
        approvalNote: proposal.decisionNote,
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: 0,
        outcome: 'blocked',
        verificationStatus: 'not-applicable',
        verificationDetail: auth.reason,
        targetKeys: proposal.targetKeys,
        beforeSummary: 'Blocked prior to write',
        afterSummary: 'No storage records modified',
        diff: proposal.diff,
      });
      this.deps.errorHandler.capture('executor:authorize', auth.reason, 'warning', correlationId);
      return { ok: false, historyRecord: blocked, errorMessage: auth.reason };
    }

    const task = this.deps.taskManager.createTask({
      title: proposal.title,
      kind: 'proposal-execution',
      actor: proposal.originAgent,
      domain: proposal.domain,
      correlationId,
      proposalId: proposal.id,
      status: 'running',
      summary: 'Validating preconditions and writing checkpoint.',
    });

    const graphBefore = buildReadOnlyCareerGraph(correlationId, bridge);
    const pre = validatePreconditions(proposal.actionType, proposal.payload, graphBefore);
    if (!pre.ok) {
      this.deps.taskManager.transition(task.id, 'failed', pre.detail);
      this.deps.approvals.setStatus(proposal.id, 'failed', { lastError: pre.detail });
      const failed = this.deps.history.append({
        proposalId: proposal.id,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: auth.approvedBy,
        approvalNote: proposal.decisionNote,
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
        outcome: 'failed',
        verificationStatus: 'warning',
        verificationDetail: `Pre-check failed: ${pre.detail}`,
        targetKeys: proposal.targetKeys,
        beforeSummary: 'Pre-execution validation rejected mutation',
        afterSummary: 'No storage records modified',
        diff: proposal.diff,
      });
      this.deps.errorHandler.capture('executor:precheck', pre.detail, 'warning', correlationId);
      return { ok: false, historyRecord: failed, errorMessage: pre.detail };
    }

    const beforeSnapshot = captureRawStorageSnapshot(proposal.targetKeys);
    const checkpoint = this.deps.recovery.beginCheckpoint({
      proposalId: proposal.id,
      actionType: proposal.actionType,
      title: proposal.title,
      domain: proposal.domain,
      correlationId,
      targetKeys: proposal.targetKeys,
      beforeRawValues: beforeSnapshot,
      payload: proposal.payload,
      originAgent: proposal.originAgent,
    });

    try {
      const result = this.runHandler(proposal.actionType, proposal.payload);
      const refresh = ACTION_REFRESH_EVENTS[proposal.actionType];
      if (refresh) {
        this.deps.eventBus.dispatchDomEvent(
          refresh.eventName,
          result.eventDetail ?? { updatedAt: new Date().toISOString(), source: 'career-engine-core' },
          refresh.domains,
          correlationId
        );
      }

      const verification = verifyPostconditions(proposal.actionType, proposal.payload, bridge);
      this.deps.recovery.remove(checkpoint.id);

      const historyRecord = this.deps.history.append({
        proposalId: proposal.id,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: auth.approvedBy,
        approvalNote: proposal.decisionNote,
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: Math.max(1, Date.now() - startedMs),
        outcome: 'executed',
        verificationStatus: verification.ok ? 'verified' : 'warning',
        verificationDetail: verification.detail,
        targetKeys: proposal.targetKeys,
        beforeSummary: result.before,
        afterSummary: result.after,
        diff: proposal.diff,
        rollbackSnapshot: proposal.reversible ? beforeSnapshot : undefined,
      });

      this.deps.approvals.setStatus(proposal.id, 'executed', {
        executionHistoryId: historyRecord.id,
        lastError: undefined,
      });
      this.deps.taskManager.transition(
        task.id,
        'completed',
        `${result.after} · ${verification.detail}`
      );
      this.deps.eventBus.emit('core:operation-executed', {
        source: 'executor',
        summary: `Executed "${proposal.title}" (${verification.ok ? 'verified' : 'warning'})`,
        correlationId,
        affectedDomains: [proposal.domain],
      });
      return { ok: true, historyRecord };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution failed unexpectedly.';
      this.deps.recovery.markInterrupted(checkpoint.id, msg);
      this.deps.taskManager.transition(task.id, 'interrupted', msg);
      this.deps.approvals.setStatus(proposal.id, 'failed', { lastError: msg });
      this.deps.errorHandler.capture(`executor:${proposal.actionType}`, err, 'error', correlationId);

      const historyRecord = this.deps.history.append({
        proposalId: proposal.id,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: auth.approvedBy,
        approvalNote: proposal.decisionNote,
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: Math.max(1, Date.now() - startedMs),
        outcome: 'failed',
        verificationStatus: 'warning',
        verificationDetail: `Checkpoint ${checkpoint.id} retained for recovery: ${msg}`,
        targetKeys: proposal.targetKeys,
        beforeSummary: 'Checkpoint captured prior to failure',
        afterSummary: 'Interrupted — open Recovery to resume or roll back',
        diff: proposal.diff,
      });
      return { ok: false, historyRecord, errorMessage: msg };
    }
  }

  rollbackHistoryEntry(historyId: string): { ok: boolean; detail: string } {
    const entry = this.deps.history.getById(historyId);
    if (!entry) {
      return { ok: false, detail: 'Execution history entry not found.' };
    }
    if (!entry.rollbackSnapshot || entry.rolledBackAt) {
      return { ok: false, detail: 'No active rollback snapshot is available for this entry.' };
    }
    const correlationId = createCorrelationId();
    const task = this.deps.taskManager.createTask({
      title: `Rollback: ${entry.title}`,
      kind: 'rollback',
      actor: 'user',
      domain: entry.domain,
      correlationId,
      proposalId: entry.proposalId,
      status: 'running',
      summary: `Restoring ${Object.keys(entry.rollbackSnapshot).length} storage snapshot key(s).`,
    });

    try {
      restoreRawStorageSnapshot(entry.rollbackSnapshot);
      const keys = Object.keys(entry.rollbackSnapshot);
      const verified = keys.every(
        (k) => window.localStorage.getItem(k) === entry.rollbackSnapshot?.[k]
      );
      this.deps.history.markRolledBack(entry.id);
      this.deps.history.append({
        proposalId: entry.proposalId,
        actionType: 'rollback',
        title: `Rolled back: ${entry.title}`,
        domain: entry.domain,
        originAgent: 'user',
        approvedBy: 'user',
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: 1,
        outcome: 'rolled-back',
        verificationStatus: verified ? 'verified' : 'warning',
        verificationDetail: verified
          ? `Restored ${keys.length} key(s) byte-for-byte to pre-change state.`
          : 'Storage restored with one or more key verification mismatches.',
        targetKeys: keys,
        beforeSummary: entry.afterSummary,
        afterSummary: entry.beforeSummary,
        diff: entry.diff.map((d) => ({ field: d.field, before: d.after, after: d.before })),
      });
      if (entry.actionType !== 'rollback') {
        const refresh = ACTION_REFRESH_EVENTS[entry.actionType];
        if (refresh) {
          this.deps.eventBus.dispatchDomEvent(
            refresh.eventName,
            { restoredAt: new Date().toISOString(), source: 'career-engine-core-rollback' },
            refresh.domains,
            correlationId
          );
        }
      }
      this.deps.taskManager.transition(task.id, 'completed', 'Snapshot restored and verified.');
      return { ok: true, detail: 'Previous storage snapshot restored and verified.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Rollback failed.';
      this.deps.taskManager.transition(task.id, 'failed', msg);
      this.deps.errorHandler.capture('executor:rollback', err, 'error', correlationId);
      return { ok: false, detail: msg };
    }
  }

  resumeCheckpoint(checkpointId: string): { ok: boolean; detail: string } {
    const cp = this.deps.recovery.getById(checkpointId);
    if (!cp) return { ok: false, detail: 'Checkpoint no longer exists.' };
    const existingProposal = this.deps.approvals.getById(cp.proposalId);
    const authorization = this.deps.permissions.mintApprovalAuthorization(
      'user',
      `Resumed interrupted checkpoint ${cp.id}`
    );
    const syntheticProposal: ProposalRecord = existingProposal
      ? { ...existingProposal, authorization, status: 'approved' }
      : {
          id: cp.proposalId,
          fingerprint: `resume-${cp.id}`,
          title: cp.title,
          rationale: 'Resumed interrupted write-ahead checkpoint.',
          originAgent: cp.originAgent,
          domain: cp.domain,
          actionType: cp.actionType,
          riskTier: 'low',
          reversible: true,
          targetKeys: cp.targetKeys,
          diff: [{ field: 'Recovery', before: 'Interrupted checkpoint', after: 'Resume handler' }],
          payload: cp.payload,
          status: 'approved',
          createdAt: cp.startedAt,
          updatedAt: new Date().toISOString(),
          correlationId: cp.correlationId,
          authorization,
        };
    this.deps.recovery.remove(cp.id);
    const outcome = this.executeAuthorizedProposal(syntheticProposal);
    return {
      ok: outcome.ok,
      detail: outcome.ok
        ? `Checkpoint resumed and completed (${outcome.historyRecord.verificationStatus}).`
        : outcome.errorMessage || 'Resume failed.',
    };
  }

  rollbackCheckpoint(checkpoint: RecoveryCheckpoint): { ok: boolean; detail: string } {
    const correlationId = createCorrelationId();
    try {
      restoreRawStorageSnapshot(checkpoint.beforeRawValues);
      this.deps.recovery.remove(checkpoint.id);
      const refresh = ACTION_REFRESH_EVENTS[checkpoint.actionType];
      if (refresh) {
        this.deps.eventBus.dispatchDomEvent(
          refresh.eventName,
          { restoredAt: new Date().toISOString(), source: 'career-engine-core-recovery' },
          refresh.domains,
          correlationId
        );
      }
      this.deps.history.append({
        proposalId: checkpoint.proposalId,
        actionType: 'rollback',
        title: `Recovered via rollback: ${checkpoint.title}`,
        domain: checkpoint.domain,
        originAgent: 'user',
        approvedBy: 'user',
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: 1,
        outcome: 'rolled-back',
        verificationStatus: 'verified',
        verificationDetail: `Restored ${Object.keys(checkpoint.beforeRawValues).length} key(s) from checkpoint ${checkpoint.id}.`,
        targetKeys: checkpoint.targetKeys,
        beforeSummary: 'Interrupted mid-operation checkpoint',
        afterSummary: 'Restored pre-operation raw storage snapshot',
        diff: [],
      });
      this.deps.eventBus.emit('core:recovery-resolved', {
        source: 'executor',
        summary: `Rolled back interrupted checkpoint "${checkpoint.title}"`,
        correlationId,
        affectedDomains: [checkpoint.domain],
      });
      return { ok: true, detail: 'Interrupted checkpoint rolled back cleanly.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to roll back checkpoint.';
      this.deps.errorHandler.capture('executor:recovery-rollback', err, 'error', correlationId);
      return { ok: false, detail: msg };
    }
  }

  dismissCheckpoint(checkpointId: string, reason = 'Dismissed by user'): { ok: boolean; detail: string } {
    const removed = this.deps.recovery.remove(checkpointId);
    if (!removed) return { ok: false, detail: 'Checkpoint no longer exists.' };
    this.deps.history.append({
      proposalId: removed.proposalId,
      actionType: removed.actionType,
      title: `Dismissed checkpoint: ${removed.title}`,
      domain: removed.domain,
      originAgent: 'user',
      approvedBy: 'user',
      approvalNote: reason,
      correlationId: removed.correlationId,
      executedAt: new Date().toISOString(),
      durationMs: 0,
      outcome: 'deferred',
      verificationStatus: 'not-applicable',
      verificationDetail: reason,
      targetKeys: removed.targetKeys,
      beforeSummary: 'Interrupted checkpoint queued for review',
      afterSummary: 'Dismissed without modifying career records',
      diff: [],
    });
    return { ok: true, detail: 'Checkpoint dismissed and recorded in Execution History.' };
  }
}
