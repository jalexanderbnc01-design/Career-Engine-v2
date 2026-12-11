import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Info,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  AiDiagnosticsStats,
  ALL_DOMAIN_IDS,
  BackupValidationPreview,
  CoreSnapshot,
  CoreTaskStatus,
  DOMAIN_META,
  DomainId,
  ExecutionHistoryRecord,
  PermissionMode,
  PermissionScope,
  StewardViewId,
  WorkspaceBackupEnvelope,
} from '../../core/types';
import { formatBytes, formatShortDateTime, formatTimestamp } from '../format';
import { DiagnosticsSubView, SlateIntegrationSubView } from './DiagnosticsAndSlateViews';

function taskTone(status: CoreTaskStatus): string {
  switch (status) {
    case 'completed':
      return 'text-[#10B981]';
    case 'running':
      return 'text-[#60A5FA]';
    case 'waiting-approval':
      return 'text-[#D97706]';
    case 'cancelled':
      return 'text-[#7C8696]';
    case 'failed':
    case 'interrupted':
      return 'text-[#EF4444]';
    default:
      return 'text-[#A6AFBC]';
  }
}

function outcomeTone(outcome: ExecutionHistoryRecord['outcome']): string {
  if (outcome === 'executed') return 'text-[#10B981]';
  if (outcome === 'rolled-back') return 'text-[#60A5FA]';
  if (outcome === 'deferred') return 'text-[#D97706]';
  if (outcome === 'cancelled' || outcome === 'expired') return 'text-[#7C8696]';
  return 'text-[#EF4444]';
}

export const OperationsView: React.FC<{
  snapshot: CoreSnapshot;
  initialSubTab?: 'recovery' | 'tasks' | 'history' | 'diagnostics';
  onResumeCheckpoint: (id: string) => void;
  onRollbackCheckpoint: (id: string) => void;
  onDismissCheckpoint: (id: string) => void;
  onRollbackHistory: (id: string) => void;
  onRetryTask: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onClearFinishedTasks: () => void;
  onRefreshDiagnostics: () => void;
  onTestAiConnection: () => Promise<NonNullable<AiDiagnosticsStats['lastProbe']>>;
  onResetAiUsage: () => void;
  onExportBackup: () => WorkspaceBackupEnvelope;
  onValidateBackup: (rawJson: string) => BackupValidationPreview;
  onQueueRestoreBackup: (preview: BackupValidationPreview) => { ok: boolean; message: string };
  onClearErrors: () => void;
  onNavigateSteward: (view: StewardViewId) => void;
}> = ({
  snapshot,
  initialSubTab,
  onResumeCheckpoint,
  onRollbackCheckpoint,
  onDismissCheckpoint,
  onRollbackHistory,
  onRetryTask,
  onCancelTask,
  onClearFinishedTasks,
  onRefreshDiagnostics,
  onTestAiConnection,
  onResetAiUsage,
  onExportBackup,
  onValidateBackup,
  onQueueRestoreBackup,
  onClearErrors,
  onNavigateSteward,
}) => {
  const defaultTab =
    initialSubTab ||
    (snapshot.counts.interruptedCheckpoints > 0 ? 'recovery' : 'history');
  const [subTab, setSubTab] = useState<'recovery' | 'tasks' | 'history' | 'diagnostics'>(defaultTab);
  const [confirmAction, setConfirmAction] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {/* P2-11 truthful foreground tab-lifetime lifecycle disclosure */}
      <div className="border border-[#2B3038] bg-[#171A1F] px-3.5 py-2 flex items-start gap-2 text-[11.5px] text-[#A6AFBC]">
        <Info className="w-3.5 h-3.5 text-[#7C8696] shrink-0 mt-0.5" />
        <span>
          Tasks execute only while this browser tab stays open. Queue entries, retry counters (max 3), and write-ahead checkpoints persist locally for recovery on reload — no external background worker runs after closing the tab.
        </span>
      </div>

      <div className="flex items-center justify-between gap-3 border-b border-[#2B3038] overflow-x-auto">
        <div className="flex items-center gap-4">
          {[
            { id: 'history' as const, label: 'Execution history', count: snapshot.history.length },
            { id: 'tasks' as const, label: 'Task queue', count: snapshot.tasks.length },
            {
              id: 'recovery' as const,
              label: 'Recovery checkpoints',
              count: snapshot.checkpoints.length,
            },
            {
              id: 'diagnostics' as const,
              label: 'Diagnostics & Backup',
              count: snapshot.diagnostics ? snapshot.diagnostics.consistencyChecks.length : 0,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setConfirmAction(null);
              }}
              className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                  : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
              }`}
            >
              {tab.label}
              <span
                className={`ds-mono text-[11px] ml-1.5 ${
                  tab.id === 'recovery' && snapshot.counts.interruptedCheckpoints > 0
                    ? 'text-[#EF4444]'
                    : 'text-[#7C8696]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {subTab === 'tasks' && snapshot.tasks.length > 0 && (
          <button
            type="button"
            onClick={onClearFinishedTasks}
            className="text-[11.5px] text-[#7C8696] hover:text-[#ECEFF4] whitespace-nowrap pb-2 cursor-pointer"
          >
            Clear finished
          </button>
        )}
      </div>

      {subTab === 'recovery' && (
        snapshot.checkpoints.length === 0 ? (
          <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
            <CheckCircle2 className="w-5 h-5 text-[#10B981] mx-auto" />
            <div className="text-[13.5px] font-medium text-[#ECEFF4]">
              No interrupted write-ahead checkpoints
            </div>
            <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
              Every authorized single action or bounded multi-step plan saves a raw storage snapshot before writing and clears it once verification passes.
            </p>
          </div>
        ) : (
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
            {snapshot.checkpoints.map((cp) => (
              <div key={cp.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[11px] text-[#EF4444] uppercase font-semibold tracking-[0.04em] inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {cp.status} · {DOMAIN_META[cp.domain].shortLabel}
                      {cp.proposalRevision ? ` · rev ${cp.proposalRevision}` : ''}
                    </div>
                    <h3 className="text-[13.5px] font-medium text-[#ECEFF4]">{cp.title}</h3>
                    <div className="ds-mono text-[11px] text-[#7C8696]">
                      {cp.id} · started {formatShortDateTime(cp.startedAt)} · keys: {cp.targetKeys.join(', ')}
                    </div>
                    {cp.note && <p className="text-[12px] text-[#A6AFBC]">{cp.note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResumeCheckpoint(cp.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>

                    {confirmAction === `rb-${cp.id}` ? (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onRollbackCheckpoint(cp.id);
                            setConfirmAction(null);
                          }}
                          className="px-2.5 py-1.5 bg-[#DC2626] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
                        >
                          Confirm rollback
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction(null)}
                          className="px-2 py-1 text-[11.5px] text-[#A6AFBC] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction(`rb-${cp.id}`)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[#ECEFF4] text-[12px] whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Rollback
                      </button>
                    )}

                    {confirmAction === `dm-${cp.id}` ? (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDismissCheckpoint(cp.id);
                            setConfirmAction(null);
                          }}
                          className="px-2.5 py-1.5 bg-[#2A2F37] border border-[#5A6577] text-white text-[11.5px] whitespace-nowrap cursor-pointer"
                        >
                          Confirm dismiss
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction(null)}
                          className="px-2 py-1 text-[11.5px] text-[#A6AFBC] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction(`dm-${cp.id}`)}
                        className="px-2.5 py-1.5 border border-[#2B3038] text-[#A6AFBC] hover:text-[#ECEFF4] text-[12px] whitespace-nowrap cursor-pointer"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {subTab === 'tasks' && (
        <div className="border border-[#2B3038] bg-[#1B1E23] overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#2B3038] text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                <th className="py-2.5 px-3.5 font-medium">Task</th>
                <th className="py-2.5 px-3.5 font-medium">Actor</th>
                <th className="py-2.5 px-3.5 font-medium">Status</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Attempts</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Duration</th>
                <th className="py-2.5 px-3.5 font-medium">Updated</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3038]">
              {snapshot.tasks.map((task) => {
                const canRetry =
                  (task.status === 'failed' || task.status === 'interrupted') &&
                  task.attemptCount < task.maxRetries;
                const canCancel =
                  task.status === 'queued' ||
                  task.status === 'waiting-approval' ||
                  task.status === 'interrupted';
                return (
                  <tr key={task.id} className="hover:bg-[#22262C] transition-colors">
                    <td className="py-2.5 px-3.5">
                      <div className="font-medium text-[#ECEFF4]">{task.title}</div>
                      <div className="text-[11px] text-[#7C8696] truncate max-w-[380px]">
                        {task.summary}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 text-[#A6AFBC] whitespace-nowrap">{task.actor}</td>
                    <td className={`py-2.5 px-3.5 font-medium whitespace-nowrap ${taskTone(task.status)}`}>
                      {task.status}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-right text-[#A6AFBC] whitespace-nowrap">
                      {task.attemptCount}/{task.maxRetries}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-right text-[#A6AFBC] whitespace-nowrap">
                      {typeof task.durationMs === 'number' ? `${task.durationMs} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-[#7C8696] whitespace-nowrap">
                      {formatTimestamp(task.finishedAt || task.startedAt || task.createdAt)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canRetry && (
                          <button
                            type="button"
                            onClick={() => onRetryTask(task.id)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11px] text-[#ECEFF4] cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Retry
                          </button>
                        )}
                        {canCancel &&
                          (confirmAction === `ct-${task.id}` ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onCancelTask(task.id);
                                  setConfirmAction(null);
                                }}
                                className="px-2 py-0.5 bg-[#DC2626] text-white text-[11px] cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction(null)}
                                className="text-[11px] text-[#7C8696] cursor-pointer"
                              >
                                Back
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmAction(`ct-${task.id}`)}
                              className="text-[11px] text-[#7C8696] hover:text-[#FCA5A5] cursor-pointer"
                            >
                              Cancel
                            </button>
                          ))}
                        {!canRetry && !canCancel && (
                          <span className="text-[11px] text-[#7C8696]">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {snapshot.tasks.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#7C8696]">
                    Task queue is empty.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'history' && (
        snapshot.history.length === 0 ? (
          <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-1.5">
            <div className="text-[13.5px] font-medium text-[#ECEFF4]">No execution records yet</div>
            <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
              Approved executions, rejections, cancellations, expirations, rollbacks, and post-write verification results are recorded permanently here.
            </p>
          </div>
        ) : (
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
            {snapshot.history.map((entry) => {
              const canRollback =
                entry.outcome === 'executed' && Boolean(entry.rollbackSnapshot) && !entry.rolledBackAt;
              return (
                <div key={entry.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="text-[11px] text-[#7C8696]">
                        <span className={`font-semibold uppercase tracking-[0.04em] ${outcomeTone(entry.outcome)}`}>
                          {entry.outcome}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{DOMAIN_META[entry.domain].shortLabel}</span>
                        {entry.proposalRevision ? (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="ds-mono">rev {entry.proposalRevision}</span>
                          </>
                        ) : null}
                        <span className="mx-1.5">·</span>
                        <span>{entry.originAgent}</span>
                        <span className="mx-1.5">·</span>
                        <span
                          className={
                            entry.verificationStatus === 'verified'
                              ? 'text-[#10B981]'
                              : entry.verificationStatus === 'warning'
                              ? 'text-[#D97706]'
                              : 'text-[#7C8696]'
                          }
                        >
                          {entry.verificationStatus === 'verified'
                            ? 'Verified'
                            : entry.verificationStatus === 'warning'
                            ? 'Verify warning'
                            : 'No write'}
                        </span>
                      </div>
                      <div className="text-[13px] font-medium text-[#ECEFF4]">{entry.title}</div>
                      <div className="text-[12px] text-[#A6AFBC]">
                        {entry.beforeSummary} → <span className="text-[#ECEFF4]">{entry.afterSummary}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="ds-mono text-[11px] text-[#7C8696] whitespace-nowrap">
                        {formatShortDateTime(entry.executedAt)}
                      </span>
                      {canRollback &&
                        (confirmAction === `hist-${entry.id}` ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onRollbackHistory(entry.id);
                                setConfirmAction(null);
                              }}
                              className="px-2.5 py-1 bg-[#DC2626] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
                            >
                              Restore snapshot
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="px-1.5 py-1 text-[11.5px] text-[#A6AFBC] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAction(`hist-${entry.id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11.5px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Rollback
                          </button>
                        ))}
                      {entry.rolledBackAt && (
                        <span className="text-[11px] text-[#7C8696] whitespace-nowrap">Rolled back</span>
                      )}
                    </div>
                  </div>

                  {entry.stepResults && entry.stepResults.length > 0 && (
                    <div className="border border-[#2B3038] bg-[#141619] divide-y divide-[#2B3038] text-[11px]">
                      {entry.stepResults.map((sr) => (
                        <div key={sr.stepId} className="px-3 py-1.5 flex items-start justify-between gap-3">
                          <span className="text-[#A6AFBC]">
                            <span className="ds-mono text-[#ECEFF4] mr-1.5">{sr.stepId}</span>
                            {sr.objective} — {sr.after}
                          </span>
                          <span className={`ds-mono whitespace-nowrap ${sr.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                            {sr.ok ? 'ok' : 'halted'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="ds-mono text-[11px] text-[#7C8696]">
                    {entry.id} · {entry.verificationDetail}
                    {entry.approvalNote ? ` · note: "${entry.approvalNote}"` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
      {subTab === 'diagnostics' && (
        <DiagnosticsSubView
          diagnostics={snapshot.diagnostics}
          onRefreshDiagnostics={onRefreshDiagnostics}
          onTestAiConnection={onTestAiConnection}
          onResetAiUsage={onResetAiUsage}
          onExportBackup={onExportBackup}
          onValidateBackup={onValidateBackup}
          onQueueRestoreBackup={onQueueRestoreBackup}
          onClearErrors={onClearErrors}
          onNavigateSteward={onNavigateSteward}
        />
      )}
    </div>
  );
};

export const GovernanceView: React.FC<{
  snapshot: CoreSnapshot;
  onSetPermission: (domain: DomainId, scope: PermissionScope, mode: PermissionMode) => void;
  onResetPermissions: () => void;
  onClearErrors: () => void;
  onNavigateTab?: (tabId: string) => void;
}> = ({ snapshot, onSetPermission, onResetPermissions, onClearErrors, onNavigateTab }) => {
  const [govTab, setGovTab] = useState<'permissions' | 'slate'>('permissions');
  const [confirmReset, setConfirmReset] = useState(false);
  const { schedulerStats } = snapshot;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-5 border-b border-[#2B3038]">
        <button
          type="button"
          onClick={() => setGovTab('permissions')}
          className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
            govTab === 'permissions'
              ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
              : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
          }`}
        >
          Permissions &amp; Core Services
          <span className="ds-mono text-[11px] text-[#7C8696] ml-1.5">{snapshot.services.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setGovTab('slate')}
          className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
            govTab === 'slate'
              ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
              : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
          }`}
        >
          Slate Integration
          <span className="ds-mono text-[11px] text-[#7C8696] ml-1.5">
            {snapshot.slateRegistry.enabledAdapterCount}/{snapshot.slateRegistry.adapters.length}
          </span>
        </button>
      </div>

      {govTab === 'slate' && <SlateIntegrationSubView slateRegistry={snapshot.slateRegistry} />}

      {govTab === 'permissions' && (
      <div className="space-y-6">
      {/* Permission Matrix */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
              Permission policy matrix
            </h2>
            <p className="text-[12px] text-[#7C8696]">
              Safe default: auto-observe and draft proposals; require explicit approval for every write. Proposals expire after 7 days by default.
            </p>
          </div>
          {confirmReset ? (
            <div className="inline-flex items-center gap-2">
              <span className="text-[11.5px] text-[#A6AFBC]">Restore defaults?</span>
              <button
                type="button"
                onClick={() => {
                  onResetPermissions();
                  setConfirmReset(false);
                }}
                className="px-2.5 py-1 bg-[#2563EB] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-[11.5px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
            >
              Reset safe defaults
            </button>
          )}
        </div>

        <div className="border border-[#2B3038] bg-[#1B1E23] overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#2B3038] text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                <th className="py-2.5 px-3.5 font-medium">Domain</th>
                <th className="py-2.5 px-3.5 font-medium">Observe &amp; read</th>
                <th className="py-2.5 px-3.5 font-medium">Draft proposal</th>
                <th className="py-2.5 px-3.5 font-medium">Write / sync record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3038]">
              {ALL_DOMAIN_IDS.map((domain) => {
                const policy = snapshot.permissions[domain];
                return (
                  <tr key={domain} className="hover:bg-[#22262C] transition-colors">
                    <td className="py-2 px-3.5 font-medium text-[#ECEFF4] whitespace-nowrap">
                      {DOMAIN_META[domain].label}
                    </td>
                    {(['read', 'propose', 'write'] as PermissionScope[]).map((scope) => (
                      <td key={scope} className="py-2 px-3.5">
                        <select
                          aria-label={`${DOMAIN_META[domain].label} ${scope} policy`}
                          value={policy[scope]}
                          onChange={(e) =>
                            onSetPermission(domain, scope, e.target.value as PermissionMode)
                          }
                          className="px-2 py-1 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
                        >
                          <option value="auto">Auto</option>
                          <option value="require-approval">Require approval</option>
                          <option value="deny">Deny</option>
                        </select>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* P2-02 Event Scheduler Counters */}
      <section className="space-y-2.5">
        <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
          Event scheduler &amp; loop guard
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#2B3038] bg-[#1B1E23]">
          <div className="px-3.5 py-2.5 border-b sm:border-b-0 border-r border-[#2B3038]">
            <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">Timings</div>
            <div className="ds-mono text-[12px] text-[#ECEFF4] mt-1">
              {schedulerStats.debounceMs}ms / {schedulerStats.dedupeWindowMs}ms / {schedulerStats.cooldownMs}ms
            </div>
            <div className="text-[10.5px] text-[#7C8696]">debounce · dedupe · cooldown</div>
          </div>
          <div className="px-3.5 py-2.5 border-b sm:border-b-0 sm:border-r border-[#2B3038]">
            <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">Accepted</div>
            <div className="ds-mono text-[18px] font-semibold text-[#ECEFF4] mt-0.5">
              {schedulerStats.acceptedCount}
            </div>
            <div className="text-[10.5px] text-[#7C8696]">
              {schedulerStats.scheduledRunsCount} coalesced run(s)
            </div>
          </div>
          <div className="px-3.5 py-2.5 border-r border-[#2B3038]">
            <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">Deduplicated</div>
            <div className="ds-mono text-[18px] font-semibold text-[#ECEFF4] mt-0.5">
              {schedulerStats.deduplicatedCount}
            </div>
            <div className="text-[10.5px] text-[#7C8696]">duplicate burst events dropped</div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">Loops suppressed</div>
            <div className="ds-mono text-[18px] font-semibold text-[#10B981] mt-0.5">
              {schedulerStats.suppressedLoopCount}
            </div>
            <div className="text-[10.5px] text-[#7C8696]">
              pending domains: {schedulerStats.pendingDirtyDomains.join(', ') || 'none'}
            </div>
          </div>
        </div>
      </section>

      {/* Workspace Adapters */}
      <section className="space-y-2.5">
        <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">Workspace adapters</h2>
        <div className="border border-[#2B3038] bg-[#1B1E23] overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#2B3038] text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                <th className="py-2.5 px-3.5 font-medium">Workspace</th>
                <th className="py-2.5 px-3.5 font-medium">Mount mode</th>
                <th className="py-2.5 px-3.5 font-medium">Domains</th>
                <th className="py-2.5 px-3.5 font-medium">State</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3038]">
              {snapshot.workspaces.map((ws) => (
                <tr key={ws.id} className="hover:bg-[#22262C]">
                  <td className="py-2.5 px-3.5">
                    <div className="font-medium text-[#ECEFF4]">{ws.name}</div>
                    <div className="text-[11px] text-[#7C8696]">{ws.notes}</div>
                  </td>
                  <td className="py-2.5 px-3.5 ds-mono text-[11px] text-[#A6AFBC] whitespace-nowrap">
                    {ws.mountType}
                  </td>
                  <td className="py-2.5 px-3.5 text-[11.5px] text-[#A6AFBC]">
                    {ws.ownedDomains.length
                      ? ws.ownedDomains.map((d) => DOMAIN_META[d].shortLabel).join(', ')
                      : 'None'}
                  </td>
                  <td
                    className={`py-2.5 px-3.5 text-[11.5px] font-medium whitespace-nowrap ${
                      ws.integrationStatus === 'connected'
                        ? 'text-[#10B981]'
                        : ws.integrationStatus === 'bridged'
                        ? 'text-[#60A5FA]'
                        : 'text-[#7C8696]'
                    }`}
                  >
                    {ws.integrationStatus}
                  </td>
                  <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                    {ws.canNavigate && ws.tabId && onNavigateTab && ws.tabId !== 'dataSteward' ? (
                      <button
                        type="button"
                        onClick={() => onNavigateTab(ws.tabId!)}
                        className="inline-flex items-center gap-1 text-[11.5px] text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        Open
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#7C8696]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Services & Storage Footprint */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="space-y-2">
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Service registry ({snapshot.services.length})
          </h2>
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038] max-h-[260px] overflow-y-auto ds-scroll">
            {snapshot.services.map((svc) => (
              <div key={svc.id} className="px-3.5 py-2 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#ECEFF4]">
                    {svc.name}{' '}
                    <span className="text-[11px] font-normal text-[#7C8696]">· {svc.layer}</span>
                  </div>
                  <div className="text-[11px] text-[#7C8696] truncate">{svc.notes}</div>
                </div>
                <span className="ds-mono text-[10.5px] text-[#10B981] whitespace-nowrap">
                  {svc.status}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Browser storage top keys
          </h2>
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038] max-h-[260px] overflow-y-auto ds-scroll">
            {(snapshot.graph?.storageUsage.topKeys || []).map((entry) => (
              <div
                key={entry.key}
                className="px-3.5 py-2 flex items-center justify-between gap-3 text-[11.5px]"
              >
                <span className="ds-mono text-[#A6AFBC] truncate">{entry.key}</span>
                <span className="ds-mono text-[#ECEFF4] whitespace-nowrap">
                  {formatBytes(entry.bytes)}
                </span>
              </div>
            ))}
            {(!snapshot.graph || snapshot.graph.storageUsage.topKeys.length === 0) && (
              <div className="px-3.5 py-6 text-center text-[12px] text-[#7C8696]">
                No localStorage keys measured yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Live Event Bus trace & Error Handler */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="space-y-2">
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Recent event bus activity
          </h2>
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038] max-h-[220px] overflow-y-auto ds-scroll">
            {snapshot.events.slice(0, 25).map((ev) => (
              <div key={ev.id} className="px-3.5 py-2 text-[11.5px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="ds-mono text-[#ECEFF4] truncate">{ev.channel}</span>
                  <span className="ds-mono text-[10.5px] text-[#7C8696] whitespace-nowrap">
                    {formatTimestamp(ev.timestamp)}
                  </span>
                </div>
                <div className="text-[#7C8696] truncate">
                  {ev.source} · {ev.summary}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
              Error journal ({snapshot.errors.length})
            </h2>
            {snapshot.errors.length > 0 && (
              <button
                type="button"
                onClick={onClearErrors}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#7C8696] hover:text-[#ECEFF4] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038] max-h-[220px] overflow-y-auto ds-scroll">
            {snapshot.errors.length === 0 ? (
              <div className="px-3.5 py-8 text-center text-[12px] text-[#7C8696]">
                No Core errors captured.
              </div>
            ) : (
              snapshot.errors.map((err) => (
                <div key={err.id} className="px-3.5 py-2 text-[11.5px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`ds-mono font-medium ${
                        err.severity === 'error' ? 'text-[#EF4444]' : 'text-[#D97706]'
                      }`}
                    >
                      {err.source}
                    </span>
                    <span className="ds-mono text-[10.5px] text-[#7C8696]">
                      {formatTimestamp(err.timestamp)}
                    </span>
                  </div>
                  <div className="text-[#A6AFBC]">{err.message}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      </div>
      )}
    </div>
  );
};
