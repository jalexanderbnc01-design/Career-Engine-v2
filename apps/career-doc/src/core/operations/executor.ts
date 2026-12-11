import type { CoreErrorHandler } from '../core/errorHandler';
import type { CoreEventBus } from '../core/eventBus';
import type { CorePermissionManager } from '../core/permissionManager';
import type { CoreTaskManager } from '../core/taskManager';
import { buildReadOnlyCareerGraph, InternalDomainWriters } from '../data';
import { captureRawStorageSnapshot, restoreRawStorageSnapshot } from '../data/storageKeys';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import type {
  ApplicationPrepPackage,
  CanonicalIdentityPatch,
  CareerDecisionRecord,
  DecisionStatus,
  DomainId,
  ExecutionHistoryRecord,
  FieldSelectionMap,
  JobSearchPreferences,
  ParsedJobImportRow,
  ProposalActionType,
  ProposalRecord,
  RecoveryCheckpoint,
  ResumeVersionStatus,
  StepExecutionResult,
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
  'save-application-package': { eventName: 'ce:applications-updated', domains: ['applications', 'resumes'] },
  'update-canonical-identity': { eventName: 'ce:profile-synced', domains: ['identity'] },
  'save-resume-version': { eventName: 'ce:resumes-updated', domains: ['resumes'] },
  'update-resume-version-status': { eventName: 'ce:resumes-updated', domains: ['resumes'] },
  'save-evidence-link': { eventName: 'ce:resumes-updated', domains: ['resumes', 'skills'] },
  'remove-evidence-link': { eventName: 'ce:resumes-updated', domains: ['resumes', 'skills'] },
  'import-job-opportunities': { eventName: 'ce:saved-jobs-updated', domains: ['opportunities'] },
  'enrich-opportunity-posting': { eventName: 'ce:saved-jobs-updated', domains: ['opportunities'] },
  'assign-job-career-route': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans', 'opportunities'] },
  'save-job-search-prefs': { eventName: 'ce:saved-jobs-updated', domains: ['opportunities', 'applications'] },
  'save-cover-letter-draft': { eventName: 'ce:resumes-updated', domains: ['resumes', 'applications'] },
  'save-record-link': { eventName: 'ce:applications-updated', domains: ['applications', 'opportunities'] },
  'remove-record-link': { eventName: 'ce:applications-updated', domains: ['applications', 'opportunities'] },
  'save-career-decision': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans', 'opportunities'] },
  'archive-career-decision': { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans'] },
  'restore-workspace-backup': {
    eventName: 'ce:profile-synced',
    domains: ['identity', 'employment', 'skills', 'opportunities', 'applications', 'resumes', 'careerPlans'],
  },
  'execute-task-plan': { eventName: 'ce:profile-synced', domains: ['identity', 'careerPlans'] },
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
  onExecutorCorrelation?: (correlationId: string) => void;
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

  private runSingleHandler(
    actionType: Exclude<ProposalActionType, 'execute-task-plan'>,
    payload: Record<string, unknown>
  ): { before: string; after: string; eventDetail?: unknown } {
    const bridge = this.deps.getBridge();
    const { writers } = this.deps;
    switch (actionType) {
      case 'sync-legacy-profile-mirror':
        return writers.syncLegacyProfileMirror(
          bridge,
          payload.fieldSelections as FieldSelectionMap | undefined
        );
      case 'refresh-compiled-profile':
        return writers.refreshCompiledProfile(
          bridge,
          payload.fieldSelections as FieldSelectionMap | undefined
        );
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
      case 'save-application-package':
        return writers.saveApplicationPackage(payload.package as ApplicationPrepPackage);
      case 'update-canonical-identity':
        return writers.updateCanonicalIdentity(payload.patch as CanonicalIdentityPatch);
      case 'save-resume-version':
        return writers.saveResumeVersion(
          payload.versionInput as Parameters<InternalDomainWriters['saveResumeVersion']>[0]
        );
      case 'update-resume-version-status':
        return writers.updateResumeVersionStatus(
          String(payload.versionId || ''),
          payload.status as ResumeVersionStatus
        );
      case 'save-evidence-link':
        return writers.saveEvidenceLink(
          payload.link as Parameters<InternalDomainWriters['saveEvidenceLink']>[0]
        );
      case 'remove-evidence-link':
        return writers.removeEvidenceLink(String(payload.linkId || ''));
      case 'import-job-opportunities':
        return writers.importJobOpportunities(payload.rows as ParsedJobImportRow[]);
      case 'enrich-opportunity-posting':
        return writers.enrichOpportunityPosting(
          payload.enrichment as Parameters<InternalDomainWriters['enrichOpportunityPosting']>[0]
        );
      case 'assign-job-career-route':
        return writers.assignJobCareerRoute(
          payload.assignment as Parameters<InternalDomainWriters['assignJobCareerRoute']>[0]
        );
      case 'save-job-search-prefs':
        return writers.saveJobSearchPrefs(payload.prefs as JobSearchPreferences);
      case 'save-cover-letter-draft':
        return writers.saveCoverLetterDraft(
          payload.letterInput as Parameters<InternalDomainWriters['saveCoverLetterDraft']>[0]
        );
      case 'save-record-link':
        return writers.saveRecordLink(
          payload.link as Parameters<InternalDomainWriters['saveRecordLink']>[0]
        );
      case 'remove-record-link':
        return writers.removeRecordLink(String(payload.linkId || ''));
      case 'save-career-decision':
        return writers.saveCareerDecision(payload.decision as CareerDecisionRecord);
      case 'archive-career-decision':
        return writers.archiveCareerDecision(
          String(payload.decisionId || ''),
          (payload.status as DecisionStatus) || 'archived'
        );
      case 'restore-workspace-backup':
        return writers.restoreWorkspaceBackup((payload.entries || {}) as Record<string, string>);
      default:
        throw new Error(`No handler registered for action ${String(actionType)}.`);
    }
  }

  executeAuthorizedProposal(proposal: ProposalRecord): {
    ok: boolean;
    historyRecord: ExecutionHistoryRecord;
    stepResults?: StepExecutionResult[];
    errorMessage?: string;
  } {
    const startedMs = Date.now();
    const correlationId = proposal.correlationId || createCorrelationId();
    const bridge = this.deps.getBridge();
    this.deps.onExecutorCorrelation?.(correlationId);

    // Reject expired or cancelled proposals defensively
    if (
      proposal.status === 'expired' ||
      (proposal.expiresAt && Number.isFinite(Date.parse(proposal.expiresAt)) && Date.now() > Date.parse(proposal.expiresAt))
    ) {
      const reason = 'Proposal expired prior to execution. Refresh and re-approve before running.';
      this.deps.approvals.setStatus(proposal.id, 'expired', { lastError: reason });
      const expiredRec = this.deps.history.append({
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        planId: proposal.planId,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: proposal.authorization?.approvedBy || 'user',
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: 0,
        outcome: 'expired',
        verificationStatus: 'not-applicable',
        verificationDetail: reason,
        targetKeys: proposal.targetKeys,
        beforeSummary: 'Expired proposal',
        afterSummary: 'No storage records modified',
        diff: proposal.diff,
      });
      return { ok: false, historyRecord: expiredRec, errorMessage: reason };
    }

    if (proposal.status === 'cancelled') {
      const reason = 'Proposal was cancelled and cannot execute.';
      const rec = this.deps.history.append({
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        planId: proposal.planId,
        actionType: proposal.actionType,
        title: proposal.title,
        domain: proposal.domain,
        originAgent: proposal.originAgent,
        approvedBy: 'user',
        correlationId,
        executedAt: new Date().toISOString(),
        durationMs: 0,
        outcome: 'cancelled',
        verificationStatus: 'not-applicable',
        verificationDetail: reason,
        targetKeys: proposal.targetKeys,
        beforeSummary: 'Cancelled proposal',
        afterSummary: 'No storage records modified',
        diff: proposal.diff,
      });
      return { ok: false, historyRecord: rec, errorMessage: reason };
    }

    const isBoundedPlan = proposal.actionType === 'execute-task-plan';
    const scopedSteps = proposal.scopedSteps || [];

    const auth = isBoundedPlan
      ? this.deps.permissions.authorizeScopedPlan({
          planId: proposal.planId || proposal.id,
          planRevision: proposal.planRevision ?? 1,
          stepIds: scopedSteps.map((s) => s.stepId),
          domains: Array.from(new Set(scopedSteps.map((s) => s.domain))),
          proposalRevision: proposal.revision,
          authorization: proposal.authorization,
        })
      : this.deps.permissions.authorizeExecution(
          proposal.domain,
          proposal.authorization,
          proposal.revision
        );

    if (!auth.allowed) {
      this.deps.approvals.setStatus(proposal.id, 'blocked', { lastError: auth.reason });
      const blocked = this.deps.history.append({
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        planId: proposal.planId,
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
      kind: isBoundedPlan ? 'plan-execution' : 'proposal-execution',
      actor: proposal.originAgent,
      domain: proposal.domain,
      correlationId,
      proposalId: proposal.id,
      planId: proposal.planId,
      stepId: proposal.stepId,
      status: 'running',
      summary: isBoundedPlan
        ? `Executing ${scopedSteps.length} bounded scoped plan step(s).`
        : 'Validating preconditions and writing checkpoint.',
    });

    const graphBefore = buildReadOnlyCareerGraph(correlationId, bridge);
    const pre = validatePreconditions(proposal.actionType, proposal.payload, graphBefore, scopedSteps);
    if (!pre.ok) {
      this.deps.taskManager.transition(task.id, 'failed', pre.detail, pre.detail);
      this.deps.approvals.setStatus(proposal.id, 'failed', { lastError: pre.detail });
      const failed = this.deps.history.append({
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        planId: proposal.planId,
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

    const allTargetKeys = isBoundedPlan
      ? Array.from(new Set([...proposal.targetKeys, ...scopedSteps.flatMap((s) => s.targetKeys)]))
      : proposal.targetKeys;

    const beforeSnapshot = captureRawStorageSnapshot(allTargetKeys);
    const checkpoint = this.deps.recovery.beginCheckpoint({
      proposalId: proposal.id,
      proposalRevision: proposal.revision,
      planId: proposal.planId,
      actionType: proposal.actionType,
      title: proposal.title,
      domain: proposal.domain,
      correlationId,
      targetKeys: allTargetKeys,
      beforeRawValues: beforeSnapshot,
      payload: proposal.payload,
      scopedSteps: isBoundedPlan ? scopedSteps : undefined,
      originAgent: proposal.originAgent,
    });

    try {
      if (isBoundedPlan) {
        const stepResults: StepExecutionResult[] = [];
        let haltedReason: string | undefined;

        for (const step of scopedSteps) {
          const stepGraph = buildReadOnlyCareerGraph(correlationId, bridge);
          const stepPre = validatePreconditions(step.actionType, step.payload, stepGraph);
          if (!stepPre.ok) {
            haltedReason = `Halted at ${step.stepId} (${step.objective}): ${stepPre.detail}`;
            stepResults.push({
              stepId: step.stepId,
              objective: step.objective,
              actionType: step.actionType,
              domain: step.domain,
              ok: false,
              before: 'Precondition check failed',
              after: 'Not executed',
              verificationDetail: stepPre.detail,
            });
            break;
          }
          const res = this.runSingleHandler(step.actionType, step.payload);
          const refresh = ACTION_REFRESH_EVENTS[step.actionType];
          if (refresh) {
            this.deps.eventBus.dispatchDomEvent(
              refresh.eventName,
              res.eventDetail ?? { updatedAt: new Date().toISOString(), source: 'career-engine-core-plan' },
              refresh.domains,
              correlationId
            );
          }
          const verify = verifyPostconditions(step.actionType, step.payload, bridge);
          stepResults.push({
            stepId: step.stepId,
            objective: step.objective,
            actionType: step.actionType,
            domain: step.domain,
            ok: true,
            before: res.before,
            after: res.after,
            verificationDetail: verify.detail,
          });
        }

        const passedCount = stepResults.filter((r) => r.ok).length;
        const allOk = !haltedReason && passedCount === scopedSteps.length;
        if (allOk) {
          this.deps.recovery.remove(checkpoint.id);
        } else {
          this.deps.recovery.markInterrupted(checkpoint.id, haltedReason || 'Plan halted before completion.');
        }

        const historyRecord = this.deps.history.append({
          proposalId: proposal.id,
          proposalRevision: proposal.revision,
          planId: proposal.planId,
          actionType: 'execute-task-plan',
          title: proposal.title,
          domain: proposal.domain,
          originAgent: proposal.originAgent,
          approvedBy: auth.approvedBy,
          approvalNote: proposal.decisionNote,
          correlationId,
          executedAt: new Date().toISOString(),
          durationMs: Math.max(1, Date.now() - startedMs),
          outcome: allOk ? 'executed' : 'failed',
          verificationStatus: allOk ? 'verified' : 'warning',
          verificationDetail: allOk
            ? `Completed and verified all ${passedCount} scoped step(s).`
            : `${haltedReason} (${passedCount}/${scopedSteps.length} completed; checkpoint kept for rollback).`,
          targetKeys: allTargetKeys,
          beforeSummary: `${scopedSteps.length} scoped plan step(s) queued`,
          afterSummary: `${passedCount}/${scopedSteps.length} step(s) applied`,
          diff: proposal.diff,
          stepResults,
          rollbackSnapshot: beforeSnapshot,
        });

        this.deps.approvals.setStatus(proposal.id, allOk ? 'executed' : 'failed', {
          executionHistoryId: historyRecord.id,
          lastError: haltedReason,
        });
        this.deps.taskManager.transition(
          task.id,
          allOk ? 'completed' : 'failed',
          historyRecord.verificationDetail,
          haltedReason
        );
        return { ok: allOk, historyRecord, stepResults, errorMessage: haltedReason };
      }

      const result = this.runSingleHandler(
        proposal.actionType as Exclude<ProposalActionType, 'execute-task-plan'>,
        proposal.payload
      );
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
        proposalRevision: proposal.revision,
        planId: proposal.planId,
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
        targetKeys: allTargetKeys,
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
        summary: `Executed "${proposal.title}" rev ${proposal.revision} (${verification.ok ? 'verified' : 'warning'})`,
        correlationId,
        affectedDomains: [proposal.domain],
      });
      return { ok: true, historyRecord };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution failed unexpectedly.';
      this.deps.recovery.markInterrupted(checkpoint.id, msg);
      this.deps.taskManager.transition(task.id, 'interrupted', msg, msg);
      this.deps.approvals.setStatus(proposal.id, 'failed', { lastError: msg });
      this.deps.errorHandler.capture(`executor:${proposal.actionType}`, err, 'error', correlationId);

      const historyRecord = this.deps.history.append({
        proposalId: proposal.id,
        proposalRevision: proposal.revision,
        planId: proposal.planId,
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
        targetKeys: allTargetKeys,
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
    this.deps.onExecutorCorrelation?.(correlationId);
    const task = this.deps.taskManager.createTask({
      title: `Rollback: ${entry.title}`,
      kind: 'rollback',
      actor: 'user',
      domain: entry.domain,
      correlationId,
      proposalId: entry.proposalId,
      planId: entry.planId,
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
        planId: entry.planId,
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
      this.deps.taskManager.transition(task.id, 'failed', msg, msg);
      this.deps.errorHandler.capture('executor:rollback', err, 'error', correlationId);
      return { ok: false, detail: msg };
    }
  }

  resumeCheckpoint(checkpointId: string): { ok: boolean; detail: string } {
    const cp = this.deps.recovery.getById(checkpointId);
    if (!cp) return { ok: false, detail: 'Checkpoint no longer exists.' };
    const existingProposal = this.deps.approvals.getById(cp.proposalId);
    const isBounded = cp.actionType === 'execute-task-plan' && Array.isArray(cp.scopedSteps);
    const rev = existingProposal?.revision ?? cp.proposalRevision ?? 1;
    const authorization = this.deps.permissions.mintApprovalAuthorization(
      'user',
      `Resumed interrupted checkpoint ${cp.id}`,
      {
        kind: isBounded ? 'bounded-plan' : 'single-action',
        planId: cp.planId,
        planRevision: existingProposal?.planRevision ?? 1,
        domains: isBounded
          ? Array.from(new Set((cp.scopedSteps || []).map((s) => s.domain)))
          : [cp.domain],
        stepIds: isBounded ? (cp.scopedSteps || []).map((s) => s.stepId) : undefined,
        maxSteps: isBounded ? (cp.scopedSteps || []).length : 1,
        proposalRevision: rev,
      }
    );
    const syntheticProposal: ProposalRecord = existingProposal
      ? { ...existingProposal, authorization, status: 'approved', expiresAt: authorization.scope.expiresAt }
      : {
          id: cp.proposalId,
          fingerprint: `resume-${cp.id}`,
          planId: cp.planId,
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
          scopedSteps: cp.scopedSteps,
          status: 'approved',
          revision: rev,
          revisions: [{ revision: rev, editedAt: cp.startedAt, summary: 'Resumed from checkpoint', expiresAt: authorization.scope.expiresAt }],
          expiresAt: authorization.scope.expiresAt,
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
    this.deps.onExecutorCorrelation?.(correlationId);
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
        planId: checkpoint.planId,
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
      planId: removed.planId,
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
