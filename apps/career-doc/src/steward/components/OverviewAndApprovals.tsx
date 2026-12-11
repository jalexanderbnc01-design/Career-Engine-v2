import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CoreSnapshot,
  DOMAIN_META,
  ProposalRecord,
  ProposalStatus,
  StewardStageStatus,
  StewardViewId,
} from '../../core/types';
import { formatBytes, formatShortDateTime, formatTimestamp } from '../format';

function stageTone(status: StewardStageStatus): string {
  switch (status) {
    case 'done':
      return 'text-[#10B981]';
    case 'active':
      return 'text-[#60A5FA]';
    case 'waiting':
      return 'text-[#D97706]';
    case 'attention':
      return 'text-[#EF4444]';
    default:
      return 'text-[#7C8696]';
  }
}

function stageLabel(status: StewardStageStatus): string {
  switch (status) {
    case 'done':
      return 'Done';
    case 'active':
      return 'Running';
    case 'waiting':
      return 'Waiting';
    case 'attention':
      return 'Attention';
    default:
      return 'Idle';
  }
}

export const OverviewView: React.FC<{
  snapshot: CoreSnapshot;
  onNavigate: (view: StewardViewId) => void;
  onRunInspection: () => void;
}> = ({ snapshot, onNavigate, onRunInspection }) => {
  const { counts, stages, graph } = snapshot;

  return (
    <div className="space-y-6">
      {/* Flat KPI strip separated by vertical hairlines */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#2B3038] bg-[#1B1E23]">
        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="text-left px-4 py-3.5 border-b lg:border-b-0 border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[11px] uppercase tracking-[0.06em] text-[#7C8696]">
            Pending approvals
          </div>
          <div
            className={`ds-mono text-[24px] font-semibold mt-1 ${
              counts.pendingApprovals > 0 ? 'text-[#D97706]' : 'text-[#ECEFF4]'
            }`}
          >
            {counts.pendingApprovals}
          </div>
          <div className="text-[11.5px] text-[#A6AFBC] mt-0.5">
            {counts.pendingApprovals > 0 ? 'Review queued writes' : 'All writes cleared'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('findings')}
          className="text-left px-4 py-3.5 border-b lg:border-b-0 lg:border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[11px] uppercase tracking-[0.06em] text-[#7C8696]">
            Open findings
          </div>
          <div
            className={`ds-mono text-[24px] font-semibold mt-1 ${
              counts.highSeverityFindings > 0 ? 'text-[#EF4444]' : 'text-[#ECEFF4]'
            }`}
          >
            {counts.openFindings}
          </div>
          <div className="text-[11.5px] text-[#A6AFBC] mt-0.5">
            {counts.highSeverityFindings > 0
              ? `${counts.highSeverityFindings} high severity`
              : 'Across 7 tracked domains'}
          </div>
        </button>

        <div className="px-4 py-3.5 border-r border-[#2B3038]">
          <div className="text-[11px] uppercase tracking-[0.06em] text-[#7C8696]">
            Records tracked
          </div>
          <div className="ds-mono text-[24px] font-semibold text-[#ECEFF4] mt-1">
            {counts.trackedRecords}
          </div>
          <div className="text-[11.5px] text-[#A6AFBC] mt-0.5">
            {graph
              ? `${formatBytes(graph.storageUsage.totalBytes)} · ${graph.storageUsage.ratioPct}% est. quota`
              : 'Waiting for snapshot'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('operations')}
          className="text-left px-4 py-3.5 hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[11px] uppercase tracking-[0.06em] text-[#7C8696]">
            Completed runs
          </div>
          <div className="ds-mono text-[24px] font-semibold text-[#ECEFF4] mt-1">
            {counts.completedExecutions}
          </div>
          <div className="text-[11.5px] text-[#A6AFBC] mt-0.5">
            {counts.interruptedCheckpoints > 0
              ? `${counts.interruptedCheckpoints} awaiting recovery`
              : `${snapshot.history.length} total ledger entries`}
          </div>
        </button>
      </div>

      {/* 10-stage Data Steward lifecycle grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
              Stewardship lifecycle
            </h2>
            <p className="text-[12px] text-[#7C8696]">
              Read-only observation runs automatically; mutations pause at Request approval.
            </p>
          </div>
          <span className="ds-mono text-[11px] text-[#7C8696] whitespace-nowrap">
            Trigger: {snapshot.lastObservedTrigger || 'Not run'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 border-t border-l border-[#2B3038] bg-[#1B1E23]">
          {stages.map((stage, index) => (
            <div
              key={stage.id}
              className="px-3 py-2.5 border-r border-b border-[#2B3038] min-h-[78px] flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#ECEFF4] truncate">
                  <span className="ds-mono text-[10.5px] text-[#7C8696] mr-1.5">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  {stage.label}
                </span>
                <span className={`text-[10.5px] font-medium whitespace-nowrap ${stageTone(stage.status)}`}>
                  {stageLabel(stage.status)}
                </span>
              </div>
              <div className="text-[11px] text-[#A6AFBC] line-clamp-2 mt-1" title={stage.detail}>
                {stage.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Canonical Domain Inventory table */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Canonical domain inventory
          </h2>
          <span className="ds-mono text-[11px] text-[#7C8696]">
            {graph ? `Captured ${formatTimestamp(graph.capturedAt)}` : 'No capture yet'}
          </span>
        </div>

        <div className="border border-[#2B3038] bg-[#1B1E23] overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#2B3038] text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                <th className="py-2.5 px-3.5 font-medium">Domain</th>
                <th className="py-2.5 px-3.5 font-medium">Authority store</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Records</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Keys active</th>
                <th className="py-2.5 px-3.5 font-medium">Write policy</th>
                <th className="py-2.5 px-3.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3038] text-[12.5px]">
              {(graph?.inventory || []).map((row) => {
                const writeMode = snapshot.permissions[row.domain].write;
                const statusColor =
                  row.syncStatus === 'drift'
                    ? 'text-[#D97706]'
                    : row.syncStatus === 'aligned'
                    ? 'text-[#10B981]'
                    : 'text-[#7C8696]';
                const statusText =
                  row.syncStatus === 'drift'
                    ? `${row.findingCount} finding${row.findingCount === 1 ? '' : 's'}`
                    : row.syncStatus === 'aligned'
                    ? 'Aligned'
                    : 'Empty';
                return (
                  <tr key={row.domain} className="hover:bg-[#22262C] transition-colors">
                    <td className="py-2.5 px-3.5 font-medium text-[#ECEFF4] whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-[11.5px] text-[#7C8696] truncate max-w-[260px]">
                      {row.authorityKey}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-right text-[#ECEFF4]">
                      {row.recordCount}
                    </td>
                    <td className="py-2.5 px-3.5 ds-mono text-right text-[#A6AFBC]">
                      {row.presentKeyCount}/{row.totalKeyCount}
                    </td>
                    <td className="py-2.5 px-3.5 text-[12px] text-[#A6AFBC] whitespace-nowrap">
                      {writeMode === 'require-approval'
                        ? 'Approve writes'
                        : writeMode === 'auto'
                        ? 'Auto'
                        : 'Denied'}
                    </td>
                    <td className={`py-2.5 px-3.5 text-[12px] font-medium whitespace-nowrap ${statusColor}`}>
                      {statusText}
                    </td>
                  </tr>
                );
              })}
              {!graph && (
                <tr>
                  <td colSpan={6} className="py-6 px-3.5 text-center text-[#7C8696]">
                    Run an inspection to inventory local Career Engine domains.
                    <button
                      type="button"
                      onClick={onRunInspection}
                      className="ml-3 text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Run now
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cross-domain relationship summary */}
      {graph && (
        <section className="space-y-2.5">
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Mapped cross-domain links
          </h2>
          <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
            {graph.relationships.map((edge) => (
              <div
                key={`${edge.from}-${edge.to}-${edge.relation}`}
                className="flex items-center justify-between gap-4 px-3.5 py-2 text-[12px]"
              >
                <div className="text-[#A6AFBC]">
                  <span className="text-[#ECEFF4] font-medium">
                    {DOMAIN_META[edge.from].shortLabel}
                  </span>
                  <span className="mx-2 text-[#7C8696]">→</span>
                  <span className="text-[#ECEFF4] font-medium">
                    {DOMAIN_META[edge.to].shortLabel}
                  </span>
                  <span className="mx-2 text-[#7C8696]">·</span>
                  <span>{edge.relation}</span>
                </div>
                <span className="ds-mono text-[#ECEFF4] whitespace-nowrap">{edge.count}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

const PROPOSAL_FILTERS: Array<{ id: ProposalStatus | 'all'; label: string }> = [
  { id: 'pending', label: 'Pending' },
  { id: 'deferred', label: 'Deferred' },
  { id: 'executed', label: 'Executed' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'failed', label: 'Failed' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'all', label: 'All' },
];

function proposalStatusTone(status: ProposalStatus): string {
  switch (status) {
    case 'pending':
      return 'text-[#D97706]';
    case 'executed':
      return 'text-[#10B981]';
    case 'failed':
    case 'blocked':
    case 'rejected':
      return 'text-[#EF4444]';
    default:
      return 'text-[#A6AFBC]';
  }
}

export const ApprovalsView: React.FC<{
  snapshot: CoreSnapshot;
  onApprove: (proposalId: string, note: string) => void;
  onReject: (proposalId: string, note: string) => void;
  onDefer: (proposalId: string, note: string) => void;
  onReopen: (proposalId: string) => void;
  onNavigate: (view: StewardViewId) => void;
}> = ({ snapshot, onApprove, onReject, onDefer, onReopen, onNavigate }) => {
  const [filter, setFilter] = useState<ProposalStatus | 'all'>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === 'all') return snapshot.proposals;
    return snapshot.proposals.filter((p) => p.status === filter);
  }, [snapshot.proposals, filter]);

  const selected: ProposalRecord | null =
    filtered.find((p) => p.id === selectedId) || filtered[0] || null;

  const countByStatus = useMemo(() => {
    const map: Record<string, number> = { all: snapshot.proposals.length };
    for (const p of snapshot.proposals) {
      map[p.status] = (map[p.status] || 0) + 1;
    }
    return map;
  }, [snapshot.proposals]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 border-b border-[#2B3038] overflow-x-auto">
        {PROPOSAL_FILTERS.map((tab) => {
          const active = filter === tab.id;
          const cnt = countByStatus[tab.id] || 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setConfirmRejectId(null);
              }}
              className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                  : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
              }`}
            >
              {tab.label}
              <span className="ds-mono text-[11px] ml-1.5 text-[#7C8696]">{cnt}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
          <ShieldCheck className="w-5 h-5 text-[#10B981] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#ECEFF4]">
            No {filter === 'all' ? '' : `${filter} `}proposals in queue
          </div>
          <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
            {filter === 'pending'
              ? 'All restricted write actions are currently settled. Open Findings or delegate a review to an agent to propose new updates.'
              : 'Switch filters above to inspect other decision states.'}
          </p>
          {filter === 'pending' && snapshot.findings.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('findings')}
              className="mt-2 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
            >
              Inspect {snapshot.findings.length} open finding(s)
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 border border-[#2B3038] bg-[#1B1E23] min-h-[420px]">
          <div className="xl:col-span-5 border-b xl:border-b-0 xl:border-r border-[#2B3038] divide-y divide-[#2B3038] max-h-[540px] overflow-y-auto ds-scroll">
            {filtered.map((item) => {
              const isSelected = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setNote(item.decisionNote || '');
                    setConfirmRejectId(null);
                  }}
                  className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[#ECEFF4] leading-snug">
                      {item.title}
                    </span>
                    <span
                      className={`text-[11px] font-medium capitalize whitespace-nowrap ${proposalStatusTone(
                        item.status
                      )}`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#7C8696] mt-1">
                    {DOMAIN_META[item.domain].shortLabel} · {item.originAgent} ·{' '}
                    <span className="ds-mono">{formatTimestamp(item.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="xl:col-span-7 p-4 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] text-[#7C8696] ds-mono">
                    {selected.id} · {DOMAIN_META[selected.domain].label} · risk: {selected.riskTier} ·{' '}
                    {selected.reversible ? 'reversible snapshot' : 'non-reversible'}
                  </div>
                  <h3 className="ds-display text-[16px] font-semibold text-[#ECEFF4] mt-1">
                    {selected.title}
                  </h3>
                  <p className="text-[12.5px] text-[#A6AFBC] mt-1.5">{selected.rationale}</p>
                </div>

                {selected.lastError && (
                  <div className="border border-[#5B262B] bg-[#241618] px-3 py-2 text-[12px] text-[#FCA5A5] flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                    <span>{selected.lastError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                    Proposed diff preview
                  </div>
                  <div className="border border-[#2B3038] bg-[#141619] overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[#2B3038] text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                          <th className="py-2 px-3 font-medium">Field</th>
                          <th className="py-2 px-3 font-medium">Before</th>
                          <th className="py-2 px-3 font-medium">After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B3038]">
                        {selected.diff.map((line, i) => (
                          <tr key={`${line.field}-${i}`}>
                            <td className="py-2 px-3 ds-mono text-[11px] text-[#ECEFF4] whitespace-nowrap">
                              {line.field}
                            </td>
                            <td className="py-2 px-3 text-[#A6AFBC]">{line.before}</td>
                            <td className="py-2 px-3 text-[#10B981]">{line.after}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px] border-t border-[#2B3038] pt-3">
                  <div>
                    <div className="text-[#7C8696]">Proposed by</div>
                    <div className="text-[#ECEFF4] mt-0.5">{selected.originAgent} (propose-only)</div>
                  </div>
                  <div>
                    <div className="text-[#7C8696]">Write permission rule</div>
                    <div className="text-[#ECEFF4] mt-0.5">
                      {snapshot.permissions[selected.domain].write === 'require-approval'
                        ? 'Explicit approval required'
                        : snapshot.permissions[selected.domain].write === 'auto'
                        ? 'Auto-approved'
                        : 'Denied'}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-[#7C8696]">Target storage key(s)</div>
                    <div className="ds-mono text-[11px] text-[#A6AFBC] mt-0.5 break-all">
                      {selected.targetKeys.join(', ')}
                    </div>
                  </div>
                  {selected.decisionNote && selected.status !== 'pending' && (
                    <div className="sm:col-span-2">
                      <div className="text-[#7C8696]">Decision note</div>
                      <div className="text-[#ECEFF4] mt-0.5">{selected.decisionNote}</div>
                    </div>
                  )}
                  <div>
                    <div className="text-[#7C8696]">Created</div>
                    <div className="ds-mono text-[#A6AFBC] mt-0.5">
                      {formatShortDateTime(selected.createdAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#7C8696]">Correlation ID</div>
                    <div className="ds-mono text-[#A6AFBC] mt-0.5">{selected.correlationId}</div>
                  </div>
                </div>
              </div>

              {selected.status === 'pending' ? (
                <div className="border-t border-[#2B3038] pt-3.5 space-y-2.5">
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional approval or rejection rationale..."
                    className="w-full px-3 py-2 bg-[#141619] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onApprove(selected.id, note);
                        setNote('');
                        setConfirmRejectId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve &amp; run
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onDefer(selected.id, note);
                        setNote('');
                        setConfirmRejectId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[#ECEFF4] text-[12px] whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Defer
                    </button>

                    {confirmRejectId === selected.id ? (
                      <div className="inline-flex items-center gap-1.5 ml-auto">
                        <span className="text-[11.5px] text-[#FCA5A5]">Confirm reject?</span>
                        <button
                          type="button"
                          onClick={() => {
                            onReject(selected.id, note);
                            setNote('');
                            setConfirmRejectId(null);
                          }}
                          className="px-2.5 py-1.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRejectId(null)}
                          className="px-2 py-1.5 text-[11.5px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRejectId(selected.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#2B3038] hover:border-[#DC2626] text-[#A6AFBC] hover:text-[#FCA5A5] text-[12px] whitespace-nowrap transition-colors ml-auto cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ) : selected.status === 'deferred' || selected.status === 'failed' || selected.status === 'blocked' ? (
                <div className="border-t border-[#2B3038] pt-3 flex items-center justify-between">
                  <span className="text-[12px] text-[#7C8696]">
                    Move back to Pending to re-evaluate and run.
                  </span>
                  <button
                    type="button"
                    onClick={() => onReopen(selected.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
