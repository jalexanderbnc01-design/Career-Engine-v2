import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Shield,
  Trash2,
  Upload,
  Wifi,
} from 'lucide-react';
import type {
  AiDiagnosticsStats,
  BackupValidationPreview,
  RuntimeDiagnosticsReport,
  SlateRegistrySnapshot,
  StewardViewId,
  WorkspaceBackupEnvelope,
} from '../../core/types';

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface DiagnosticsSubViewProps {
  diagnostics: RuntimeDiagnosticsReport | null;
  onRefreshDiagnostics: () => void;
  onTestAiConnection: () => Promise<NonNullable<AiDiagnosticsStats['lastProbe']>>;
  onResetAiUsage: () => void;
  onExportBackup: () => WorkspaceBackupEnvelope;
  onValidateBackup: (rawJson: string) => BackupValidationPreview;
  onQueueRestoreBackup: (preview: BackupValidationPreview) => { ok: boolean; message: string };
  onClearErrors: () => void;
  onNavigateSteward: (view: StewardViewId) => void;
}

export const DiagnosticsSubView: React.FC<DiagnosticsSubViewProps> = ({
  diagnostics,
  onRefreshDiagnostics,
  onTestAiConnection,
  onResetAiUsage,
  onExportBackup,
  onValidateBackup,
  onQueueRestoreBackup,
  onClearErrors,
  onNavigateSteward,
}) => {
  const [probing, setProbing] = useState(false);
  const [errorFilter, setErrorFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [confirmClearErrors, setConfirmClearErrors] = useState(false);
  const [backupInput, setBackupInput] = useState('');
  const [preview, setPreview] = useState<BackupValidationPreview | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredErrors = useMemo(() => {
    const list = diagnostics?.recentErrors || [];
    if (errorFilter === 'all') return list;
    return list.filter((e) => e.severity === errorFilter);
  }, [diagnostics, errorFilter]);

  if (!diagnostics) {
    return (
      <div className="border border-[#2B3038] bg-[#171A1F] p-5 text-[12px] text-[#A6AFBC] flex items-center justify-between">
        <span>Diagnostics snapshot has not been collected yet.</span>
        <button
          type="button"
          onClick={onRefreshDiagnostics}
          className="bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
        >
          Run diagnostics
        </button>
      </div>
    );
  }

  const quotaColor =
    diagnostics.storage.status === 'critical'
      ? 'bg-[#EF4444]'
      : diagnostics.storage.status === 'warning'
        ? 'bg-[#D97706]'
        : 'bg-[#10B981]';

  const handleProbe = async () => {
    setProbing(true);
    try {
      await onTestAiConnection();
    } finally {
      setProbing(false);
    }
  };

  const handleDownloadBackup = () => {
    const envelope = onExportBackup();
    const stamp = envelope.exportedAt.slice(0, 10);
    downloadJsonFile(`career-engine-v${envelope.appVersion}-backup-${stamp}.json`, envelope);
    setBackupNotice({
      ok: true,
      text: `Exported ${envelope.keyCount} recognized storage key(s) (${formatKb(envelope.totalBytes)}, checksum ${envelope.checksum}).`,
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setBackupInput(text);
      setPreview(onValidateBackup(text));
      setBackupNotice(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleValidate = () => {
    setPreview(onValidateBackup(backupInput));
    setBackupNotice(null);
  };

  const handleQueueRestore = () => {
    if (!preview || !preview.valid) return;
    const res = onQueueRestoreBackup(preview);
    setBackupNotice({ ok: res.ok, text: res.message });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#2B3038] bg-[#191C21] px-4 py-2.5">
        <div className="text-[11px] text-[#A6AFBC] max-w-3xl">
          <span className="text-[#ECEFF4] font-medium mr-1.5">Browser-lifecycle truth:</span>
          {diagnostics.lifecycleDisclosure}
        </div>
        <button
          type="button"
          onClick={onRefreshDiagnostics}
          className="inline-flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Re-run checks
        </button>
      </div>

      {/* Top audit hairline strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border border-[#2B3038] bg-[#171A1F]">
        <div className="p-3.5">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Storage Used</div>
          <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4] mt-1">
            {diagnostics.storage.ratioPct}%
          </div>
          <div className="text-[10.5px] text-[#7C8696] ds-mono">
            {formatKb(diagnostics.storage.totalBytes)} / {formatKb(diagnostics.storage.estimatedQuotaBytes)}
          </div>
          <div className="mt-2 h-[3px] w-full bg-[#242931]">
            <div
              className={`h-full ${quotaColor}`}
              style={{ width: `${Math.min(100, diagnostics.storage.ratioPct)}%` }}
            />
          </div>
        </div>
        <div className="p-3.5 border-l border-[#2B3038]">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Last Inspection</div>
          <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4] mt-1">
            {diagnostics.performance.lastInspectionDurationMs !== null
              ? `${diagnostics.performance.lastInspectionDurationMs} ms`
              : '—'}
          </div>
          <div className="text-[10.5px] text-[#7C8696] ds-mono">
            v{diagnostics.runtimeVersion} · {diagnostics.performance.activeSubscriberCount} listener(s)
          </div>
        </div>
        <div className="p-3.5 border-t lg:border-t-0 lg:border-l border-[#2B3038]">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">State Updates</div>
          <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4] mt-1">
            {diagnostics.performance.stateNotificationCount}
          </div>
          <div className="text-[10.5px] text-[#7C8696] ds-mono">
            {diagnostics.performance.lastStateNotificationAt
              ? diagnostics.performance.lastStateNotificationAt.slice(11, 19) + 'Z'
              : 'none'}
          </div>
        </div>
        <div className="p-3.5 border-t lg:border-t-0 border-l border-[#2B3038]">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Approvals & Scope</div>
          <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4] mt-1">
            {diagnostics.approvalsAudit.pending} pending
          </div>
          <div className="text-[10.5px] text-[#7C8696] ds-mono">
            {diagnostics.approvalsAudit.expired} exp · {diagnostics.approvalsAudit.invalidScopeCount} scope err
          </div>
        </div>
        <div className="p-3.5 border-t lg:border-t-0 lg:border-l border-[#2B3038]">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Recovery Safety</div>
          <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4] mt-1">
            {diagnostics.recoveryAudit.rollbackReadyHistoryCount} rollback-ready
          </div>
          <div className="text-[10.5px] text-[#7C8696] ds-mono">
            {diagnostics.recoveryAudit.interruptedCheckpoints} interrupted cp
          </div>
        </div>
      </div>

      {/* Consistency checks */}
      <section className="border border-[#2B3038] bg-[#171A1F]">
        <div className="px-4 py-2.5 border-b border-[#2B3038] bg-[#191C21] flex items-center justify-between">
          <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">Data Consistency & Integrity Checks</h3>
          <span className="ds-mono tabular-nums text-[10.5px] text-[#7C8696]">
            {diagnostics.consistencyChecks.filter((c) => c.status === 'pass').length}/
            {diagnostics.consistencyChecks.length} pass
          </span>
        </div>
        <div className="divide-y divide-[#2B3038]">
          {diagnostics.consistencyChecks.map((check) => (
            <div key={check.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {check.status === 'pass' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      check.status === 'fail' ? 'text-[#EF4444]' : 'text-[#D97706]'
                    }`}
                  />
                )}
                <div>
                  <div className="font-medium text-[#ECEFF4]">{check.label}</div>
                  <div className="text-[11px] text-[#A6AFBC]">{check.detail}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    check.status === 'pass'
                      ? 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10'
                      : check.status === 'fail'
                        ? 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10'
                        : 'text-[#D97706] border-[#D97706]/40 bg-[#D97706]/10'
                  }`}
                >
                  {check.status}
                </span>
                {check.stewardView && check.status !== 'pass' ? (
                  <button
                    type="button"
                    onClick={() => onNavigateSteward(check.stewardView!)}
                    className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2 py-0.5 text-[11px] text-[#ECEFF4] cursor-pointer"
                  >
                    Open
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* AI Provider Diagnostics + Event Bus / Scheduler / Task Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">AI Provider Diagnostics</h3>
              <p className="text-[11px] text-[#7C8696]">
                Reuses Career Engine&apos;s single configured provider. Probes run only when clicked.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleProbe}
                disabled={probing}
                className="inline-flex items-center gap-1 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
              >
                <Wifi className="w-3 h-3" />
                {probing ? 'Testing...' : 'Test connection'}
              </button>
              <button
                type="button"
                onClick={onResetAiUsage}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2 py-1 text-[11px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          <dl className="divide-y divide-[#2B3038] text-[11.5px]">
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Configured provider</dt>
              <dd className="text-[#ECEFF4] ds-mono">{diagnostics.ai.label}</dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Status / Timeout</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.ai.configured ? 'Configured' : 'Local fallback only'} · {diagnostics.ai.timeoutMs} ms
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Session call budget</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.ai.callsAttempted} / {diagnostics.ai.maxCallsPerSession} used ({diagnostics.ai.remainingCalls} left)
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Outcomes</dt>
              <dd className="ds-mono tabular-nums text-[#A6AFBC]">
                {diagnostics.ai.callsSucceeded} ok · {diagnostics.ai.callsFallback} fallback · {diagnostics.ai.callsTimedOut} timeout · {diagnostics.ai.callsCancelled} cancel · {diagnostics.ai.callsBudgetBlocked} cap-blocked
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Last latency</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.ai.lastLatencyMs !== null ? `${diagnostics.ai.lastLatencyMs} ms` : 'No calls recorded'}
              </dd>
            </div>
            {diagnostics.ai.lastError ? (
              <div className="py-2 text-[#D97706] text-[11px] ds-mono">
                Last error: {diagnostics.ai.lastError}
              </div>
            ) : null}
          </dl>

          {diagnostics.ai.lastProbe ? (
            <div className="mt-2.5 border border-[#2B3038] bg-[#111215] px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between">
                <span className={diagnostics.ai.lastProbe.ok ? 'text-[#10B981] font-medium' : 'text-[#D97706] font-medium'}>
                  Manual probe: {diagnostics.ai.lastProbe.ok ? 'Reachable' : 'Unavailable'}
                </span>
                <span className="ds-mono tabular-nums text-[10px] text-[#7C8696]">
                  {diagnostics.ai.lastProbe.latencyMs} ms · {diagnostics.ai.lastProbe.checkedAt.slice(11, 19)}Z
                </span>
              </div>
              <div className="text-[#A6AFBC] mt-0.5">{diagnostics.ai.lastProbe.detail}</div>
            </div>
          ) : null}
        </section>

        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">Event Bus, Scheduler & Task Queue</h3>
              <p className="text-[11px] text-[#7C8696]">Real session counters and listener isolation health</p>
            </div>
            <Activity className="w-4 h-4 text-[#7C8696]" />
          </div>
          <dl className="divide-y divide-[#2B3038] text-[11.5px]">
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Event Bus bridges</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.eventBus.bridged ? 'Attached' : 'Detached'} ({diagnostics.eventBus.bridgedChannelCount} channels)
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Emitted / Listener errors</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.eventBus.totalEmitted} emitted ·{' '}
                <span className={diagnostics.eventBus.listenerErrorCount > 0 ? 'text-[#EF4444]' : 'text-[#10B981]'}>
                  {diagnostics.eventBus.listenerErrorCount} isolated err
                </span>
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Scheduler visibility state</dt>
              <dd className="ds-mono text-[#ECEFF4]">
                {diagnostics.scheduler.pausedHidden
                  ? `Paused (tab hidden${diagnostics.scheduler.pausedFlushPending ? ', flush pending' : ''})`
                  : 'Active (tab visible)'}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Scheduler filtering</dt>
              <dd className="ds-mono tabular-nums text-[#A6AFBC]">
                {diagnostics.scheduler.acceptedCount} accepted · {diagnostics.scheduler.deduplicatedCount} deduped · {diagnostics.scheduler.suppressedLoopCount} loop-suppressed · {diagnostics.scheduler.scheduledRunsCount} runs
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Task Queue totals ({diagnostics.taskQueue.total})</dt>
              <dd className="ds-mono tabular-nums text-[#A6AFBC]">
                {diagnostics.taskQueue.byStatus.completed} ok · {diagnostics.taskQueue.byStatus['waiting-approval']} wait · {diagnostics.taskQueue.byStatus.running} run · {diagnostics.taskQueue.byStatus.failed} fail · {diagnostics.taskQueue.byStatus.cancelled} cancel
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-2">
              <dt className="text-[#7C8696]">Task retries</dt>
              <dd className="ds-mono tabular-nums text-[#ECEFF4]">
                {diagnostics.taskQueue.retriedCount} retried · {diagnostics.taskQueue.exhaustedRetryCount} exhausted
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Top localStorage keys */}
      <section className="border border-[#2B3038] bg-[#171A1F]">
        <div className="px-4 py-2.5 border-b border-[#2B3038] bg-[#191C21] flex items-center justify-between">
          <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">Top Storage Keys</h3>
          <span className="ds-mono tabular-nums text-[10.5px] text-[#7C8696]">
            {diagnostics.storage.recognizedKeyCount} recognized / {diagnostics.storage.keyCount} total keys
          </span>
        </div>
        {diagnostics.storage.topKeys.length === 0 ? (
          <div className="px-4 py-3 text-[12px] text-[#7C8696]">localStorage is currently empty.</div>
        ) : (
          <div className="divide-y divide-[#2B3038]">
            {diagnostics.storage.topKeys.map((entry) => (
              <div key={entry.key} className="px-4 py-2 grid grid-cols-12 items-center gap-2 text-[11.5px]">
                <span className="col-span-6 ds-mono text-[#ECEFF4] truncate" title={entry.key}>
                  {entry.key}
                </span>
                <div className="col-span-3 h-[3px] bg-[#242931]">
                  <div
                    className="h-full bg-[#2563EB]"
                    style={{ width: `${Math.max(2, Math.min(100, entry.sharePct))}%` }}
                  />
                </div>
                <span className="col-span-3 text-right ds-mono tabular-nums text-[#A6AFBC]">
                  {formatKb(entry.bytes)} ({entry.sharePct}%)
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Checksummed Backup Export & Approval-Gated Restore Preparation */}
      <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
          <div>
            <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">Backup &amp; Recovery Preparation</h3>
            <p className="text-[11px] text-[#7C8696]">
              Export recognized Career Engine keys with an FNV-1a checksum. Validating a JSON backup is read-only; restoring queues an approval-gated proposal with rollback snapshot.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-3 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#7C8696]" />
              Load file
            </button>
          </div>
        </div>

        <textarea
          value={backupInput}
          onChange={(e) => setBackupInput(e.target.value)}
          rows={4}
          placeholder="Paste a Career Engine V2 JSON backup envelope here to preview added/updated/rejected keys and verify its checksum..."
          className="w-full border border-[#2B3038] bg-[#111215] px-3 py-2 text-[11.5px] ds-mono text-[#ECEFF4] placeholder:text-[#7C8696] focus:outline-none focus:border-[#2563EB]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-3 py-1.5 text-[11.5px] font-medium text-[#ECEFF4] cursor-pointer"
          >
            Validate backup (read-only)
          </button>
          {preview?.valid ? (
            <button
              type="button"
              onClick={handleQueueRestore}
              className="bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
            >
              Queue restore proposal
            </button>
          ) : null}
          {backupNotice ? (
            <span className={`text-[11.5px] ${backupNotice.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
              {backupNotice.text}
            </span>
          ) : null}
        </div>

        {preview ? (
          <div className="border border-[#2B3038] bg-[#111215] p-3 space-y-2 text-[11.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={preview.valid ? 'text-[#10B981] font-semibold' : 'text-[#EF4444] font-semibold'}>
                {preview.valid ? 'Validation passed' : 'Validation blocked'} · Checksum:{' '}
                {preview.checksumMatch ? 'verified' : 'mismatch'}
              </span>
              <span className="ds-mono text-[10.5px] text-[#7C8696]">
                v{preview.appVersion} · exported {preview.exportedAt}
              </span>
            </div>
            {preview.errors.map((err, i) => (
              <div key={i} className="text-[#EF4444]">{err}</div>
            ))}
            {preview.warnings.map((w, i) => (
              <div key={i} className="text-[#D97706]">{w}</div>
            ))}
            {preview.recognizedKeys.length > 0 ? (
              <div className="max-h-40 overflow-y-auto divide-y divide-[#2B3038] border border-[#2B3038]">
                {preview.recognizedKeys.map((row) => (
                  <div key={row.key} className="px-2.5 py-1 flex items-center justify-between text-[11px] ds-mono">
                    <span className="text-[#ECEFF4] truncate">{row.key}</span>
                    <span
                      className={
                        row.change === 'add'
                          ? 'text-[#10B981]'
                          : row.change === 'update'
                            ? 'text-[#D97706]'
                            : 'text-[#7C8696]'
                      }
                    >
                      {row.change} ({formatKb(row.currentBytes)} -&gt; {formatKb(row.backupBytes)})
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Persisted Errors Ring Buffer */}
      <section className="border border-[#2B3038] bg-[#171A1F]">
        <div className="px-4 py-2.5 border-b border-[#2B3038] bg-[#191C21] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h3 className="text-[12.5px] font-semibold text-[#ECEFF4]">
              Persisted Errors ({diagnostics.errorsCount})
            </h3>
            <div className="flex items-center gap-1">
              {(['all', 'error', 'warning'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setErrorFilter(lvl)}
                  className={`border px-2 py-0.5 text-[10.5px] uppercase cursor-pointer ${
                    errorFilter === lvl
                      ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#ECEFF4]'
                      : 'border-[#2B3038] bg-[#111215] text-[#7C8696]'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
          {diagnostics.errorsCount > 0 ? (
            confirmClearErrors ? (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-[#D97706]">Clear stored error log?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearErrors();
                    setConfirmClearErrors(false);
                  }}
                  className="bg-[#EF4444] px-2 py-0.5 text-white font-medium cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearErrors(false)}
                  className="border border-[#2B3038] px-2 py-0.5 text-[#A6AFBC] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearErrors(true)}
                className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Clear errors
              </button>
            )
          ) : null}
        </div>
        {filteredErrors.length === 0 ? (
          <div className="px-4 py-3 text-[12px] text-[#7C8696]">No recorded runtime errors for this filter.</div>
        ) : (
          <div className="divide-y divide-[#2B3038] max-h-56 overflow-y-auto">
            {filteredErrors.map((err) => (
              <div key={err.id} className="px-4 py-2 text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="ds-mono font-medium text-[#ECEFF4]">
                    <span className={err.severity === 'error' ? 'text-[#EF4444] mr-1.5' : 'text-[#D97706] mr-1.5'}>
                      [{err.severity.toUpperCase()}]
                    </span>
                    {err.source}
                  </span>
                  <span className="ds-mono text-[10px] text-[#7C8696]">{err.timestamp.slice(0, 19).replace('T', ' ')}Z</span>
                </div>
                <div className="text-[#A6AFBC] mt-0.5">{err.message}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export interface SlateIntegrationSubViewProps {
  slateRegistry: SlateRegistrySnapshot;
}

export const SlateIntegrationSubView: React.FC<SlateIntegrationSubViewProps> = ({
  slateRegistry,
}) => {
  return (
    <div className="space-y-4">
      <div className="border border-[#2B3038] bg-[#191C21] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Shield className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
          <div>
            <div className="text-[12.5px] font-semibold text-[#ECEFF4]">
              Read-Only Slate Integration Readiness (Contract v{slateRegistry.supportedContractMajor}.x)
            </div>
            <p className="text-[11.5px] text-[#A6AFBC] mt-0.5">
              Career Engine V2 operates standalone by default with all 9 optional Slate adapters disabled. Adapters can only activate when an external Slate host explicitly registers and enables a compatible v{slateRegistry.supportedContractMajor}.x contract.
            </p>
          </div>
        </div>
        <span className="border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1 text-[11px] font-semibold text-[#10B981] shrink-0">
          {slateRegistry.operatingMode === 'standalone'
            ? 'Standalone — Career Engine authoritative'
            : `Slate-integrated (${slateRegistry.enabledAdapterCount} active)`}
        </span>
      </div>

      {/* Single-Authority Ownership Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 border border-[#2B3038] bg-[#171A1F] divide-y md:divide-y-0 md:divide-x divide-[#2B3038]">
        <div className="p-3.5">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Approval Authority</div>
          <div className="ds-mono text-[13px] font-semibold text-[#ECEFF4] mt-1">
            {slateRegistry.approvalAuthority}
          </div>
          <div className="text-[11px] text-[#7C8696] mt-0.5">Single-authority rule enforced</div>
        </div>
        <div className="p-3.5">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Execution Authority</div>
          <div className="ds-mono text-[13px] font-semibold text-[#ECEFF4] mt-1">
            {slateRegistry.executionAuthority}
          </div>
          <div className="text-[11px] text-[#7C8696] mt-0.5">Concurrent dual executors blocked</div>
        </div>
        <div className="p-3.5">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">Authority Guard Invariant</div>
          <div
            className={`text-[13px] font-semibold mt-1 ${
              slateRegistry.singleAuthorityValid ? 'text-[#10B981]' : 'text-[#EF4444]'
            }`}
          >
            {slateRegistry.singleAuthorityValid ? 'Verified' : 'Violation'}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5">{slateRegistry.singleAuthorityDetail}</div>
        </div>
      </div>

      {/* 9-Adapter Read-Only Table */}
      <section className="border border-[#2B3038] bg-[#171A1F] overflow-x-auto">
        <table className="w-full text-left border-collapse text-[11.5px]">
          <thead>
            <tr className="bg-[#191C21] border-b border-[#2B3038] text-[10px] uppercase tracking-[0.06em] text-[#7C8696]">
              <th className="px-3.5 py-2.5 font-semibold">Adapter</th>
              <th className="px-3 py-2.5 font-semibold">Contract</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold">Host Hook</th>
              <th className="px-3 py-2.5 font-semibold">Ownership</th>
              <th className="px-3 py-2.5 font-semibold">Permissions</th>
              <th className="px-3.5 py-2.5 font-semibold">Standalone Fallback</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2B3038]">
            {slateRegistry.adapters.map((row) => (
              <tr key={row.id} className="hover:bg-[#1B1E23]">
                <td className="px-3.5 py-2.5 align-top">
                  <div className="font-medium text-[#ECEFF4]">{row.name}</div>
                  <div className="ds-mono text-[10px] text-[#7C8696]">{row.id}</div>
                  <div className="text-[10.5px] text-[#A6AFBC] mt-0.5">{row.purpose}</div>
                </td>
                <td className="px-3 py-2.5 align-top ds-mono text-[#A6AFBC] whitespace-nowrap">
                  v{row.contractVersion}
                  {row.registeredVersion ? (
                    <div className="text-[10px] text-[#60A5FA]">reg v{row.registeredVersion}</div>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 align-top whitespace-nowrap">
                  <span
                    className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      row.status === 'active-slate'
                        ? 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10'
                        : row.status === 'incompatible-fallback' || row.status === 'blocked-dual-authority'
                          ? 'text-[#D97706] border-[#D97706]/40 bg-[#D97706]/10'
                          : 'text-[#A6AFBC] border-[#2B3038] bg-[#111215]'
                    }`}
                  >
                    {row.status}
                  </span>
                </td>
                <td className="px-3 py-2.5 align-top ds-mono text-[11px] text-[#7C8696] whitespace-nowrap">
                  {row.hostHookDetected ? 'Detected' : 'None'}
                </td>
                <td className="px-3 py-2.5 align-top ds-mono text-[11px] text-[#ECEFF4] whitespace-nowrap">
                  {row.ownership}
                </td>
                <td className="px-3 py-2.5 align-top text-[10.5px] text-[#A6AFBC]">
                  {row.requiredPermissions.join(', ')}
                </td>
                <td className="px-3.5 py-2.5 align-top text-[11px] text-[#A6AFBC]">
                  {row.standaloneFallback}
                  <div className="text-[10px] text-[#7C8696] mt-0.5">{row.note}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};
