import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Layers,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CoreSnapshot,
  DEFAULT_PROPOSAL_TTL_MS,
  DOMAIN_META,
  FieldSelectionMap,
  ProactiveRecommendation,
  ProposalRecord,
  ProposalStatus,
  StewardStageStatus,
  StewardViewId,
  SyncFieldChoice,
} from '../../core/types';
import { formatBytes, formatShortDateTime, formatTimestamp } from '../format';
import {
  BriefingsAndAssistantSection,
  CareerAnalyticsSection,
} from './AnalyticsAndBriefingsViews';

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

function formatExpiryCountdown(expiresAt: string | null): { label: string; expired: boolean } {
  if (!expiresAt) return { label: 'No expiration', expired: false };
  const target = Date.parse(expiresAt);
  if (!Number.isFinite(target)) return { label: 'No expiration', expired: false };
  const diffMs = target - Date.now();
  if (diffMs <= 0) return { label: 'Expired', expired: true };
  const totalHours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return { label: `Expires in ${days}d ${hours}h`, expired: false };
  const mins = Math.max(1, Math.floor((diffMs % 3_600_000) / 60_000));
  return {
    label: hours > 0 ? `Expires in ${hours}h ${mins}m` : `Expires in ${mins}m`,
    expired: false,
  };
}

export const OverviewView: React.FC<{
  snapshot: CoreSnapshot;
  onNavigate: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onRunInspection: () => void;
  onRefreshBriefings: () => void;
  onQueueRecommendation: (rec: ProactiveRecommendation) => void;
  onDismissRecommendation: (fingerprint: string) => void;
}> = ({
  snapshot,
  onNavigate,
  onNavigateTab,
  onRunInspection,
  onRefreshBriefings,
  onQueueRecommendation,
  onDismissRecommendation,
}) => {
  const [subTab, setSubTab] = useState<'status' | 'analytics' | 'briefings'>('status');
  const { counts, stages, graph, schedulerStats } = snapshot;
  const topPriorities = snapshot.careerAnalytics?.recommendedPriorities.slice(0, 3) || [];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-5 border-b border-[#2B3038] overflow-x-auto">
        {[
          { id: 'status' as const, label: 'Status & Priorities', count: null },
          { id: 'analytics' as const, label: 'Career Analytics', count: 8 },
          {
            id: 'briefings' as const,
            label: 'Briefings & Assistant',
            count: counts.proactiveRecommendations,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
              subTab === tab.id
                ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
            }`}
          >
            {tab.label}
            {tab.count !== null ? (
              <span className="ds-mono text-[11px] text-[#7C8696] ml-1.5">{tab.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {subTab === 'analytics' && (
        <CareerAnalyticsSection
          analytics={snapshot.careerAnalytics}
          onNavigateSteward={onNavigate}
          onNavigateWorkspace={(tabId) => onNavigateTab?.(tabId)}
        />
      )}

      {subTab === 'briefings' && (
        <BriefingsAndAssistantSection
          dailyBriefing={snapshot.dailyBriefing}
          weeklyBriefing={snapshot.weeklyBriefing}
          recommendations={snapshot.proactiveRecommendations}
          onRefreshBriefings={onRefreshBriefings}
          onQueueRecommendation={onQueueRecommendation}
          onDismissRecommendation={onDismissRecommendation}
          onNavigateSteward={onNavigate}
          onNavigateWorkspace={(tabId) => onNavigateTab?.(tabId)}
        />
      )}

      {subTab === 'status' && (
      <div className="space-y-6">
      {/* Flat KPI strip separated by vertical hairlines */}
      <div className="grid grid-cols-2 lg:grid-cols-6 border border-[#2B3038] bg-[#1B1E23]">
        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="text-left px-3.5 py-3 border-b lg:border-b-0 border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Pending approvals
          </div>
          <div
            className={`ds-mono text-[22px] font-semibold mt-1 ${
              counts.pendingApprovals > 0 ? 'text-[#D97706]' : 'text-[#ECEFF4]'
            }`}
          >
            {counts.pendingApprovals}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {counts.expiredApprovals > 0
              ? `${counts.expiredApprovals} expired`
              : counts.pendingApprovals > 0
              ? 'Review queued writes'
              : 'All writes cleared'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inbox')}
          className="text-left px-3.5 py-3 border-b lg:border-b-0 border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Unread inbox
          </div>
          <div
            className={`ds-mono text-[22px] font-semibold mt-1 ${
              counts.unreadInbox > 0 ? 'text-[#60A5FA]' : 'text-[#ECEFF4]'
            }`}
          >
            {counts.unreadInbox}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {snapshot.inbox.length} total real event(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('findings')}
          className="text-left px-3.5 py-3 border-b lg:border-b-0 border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Active findings
          </div>
          <div
            className={`ds-mono text-[22px] font-semibold mt-1 ${
              counts.highSeverityFindings > 0 ? 'text-[#EF4444]' : 'text-[#ECEFF4]'
            }`}
          >
            {counts.openFindings}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {counts.highSeverityFindings > 0
              ? `${counts.highSeverityFindings} high severity`
              : 'Across 7 domains'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('plans')}
          className="text-left px-3.5 py-3 border-b lg:border-b-0 border-r border-[#2B3038] hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Active plans
          </div>
          <div className="ds-mono text-[22px] font-semibold text-[#ECEFF4] mt-1">
            {counts.activePlans}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {snapshot.taskPlans.length} total drafted
          </div>
        </button>

        <div className="px-3.5 py-3 border-r border-[#2B3038]">
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Records tracked
          </div>
          <div className="ds-mono text-[22px] font-semibold text-[#ECEFF4] mt-1">
            {counts.trackedRecords}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {graph
              ? `${formatBytes(graph.storageUsage.totalBytes)} · ${graph.storageUsage.ratioPct}%`
              : 'Waiting for snapshot'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('operations')}
          className="text-left px-3.5 py-3 hover:bg-[#22262C] transition-colors cursor-pointer"
        >
          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#7C8696]">
            Completed runs
          </div>
          <div className="ds-mono text-[22px] font-semibold text-[#ECEFF4] mt-1">
            {counts.completedExecutions}
          </div>
          <div className="text-[11px] text-[#A6AFBC] mt-0.5 truncate">
            {counts.interruptedCheckpoints > 0
              ? `${counts.interruptedCheckpoints} awaiting recovery`
              : `${snapshot.history.length} ledger entries`}
          </div>
        </button>
      </div>

      {/* Quiet event scheduler real-counter summary line */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border border-[#2B3038] bg-[#171A1F] text-[11.5px] text-[#7C8696]">
        <span>
          Event scheduler: <span className="ds-mono text-[#ECEFF4]">{schedulerStats.acceptedCount}</span>{' '}
          accepted · <span className="ds-mono text-[#ECEFF4]">{schedulerStats.deduplicatedCount}</span>{' '}
          deduplicated · <span className="ds-mono text-[#ECEFF4]">{schedulerStats.suppressedLoopCount}</span>{' '}
          loops suppressed · <span className="ds-mono text-[#ECEFF4]">{schedulerStats.scheduledRunsCount}</span>{' '}
          scheduled run(s)
        </span>
        <button
          type="button"
          onClick={() => onNavigate('readiness')}
          className="text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
        >
          Open Readiness Hub
        </button>
      </div>

      {/* Compact daily briefing & top 3 recommended priorities strip (P4-01 / P4-02) */}
      {(snapshot.dailyBriefing || topPriorities.length > 0) && (
        <section className="border border-[#2B3038] bg-[#171A1F] divide-y divide-[#2B3038]">
          {snapshot.dailyBriefing && (
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#191C21]">
              <div className="min-w-0 flex-1">
                <span className="text-[10.5px] uppercase tracking-[0.06em] font-semibold text-[#60A5FA] mr-2">
                  Daily briefing · {snapshot.dailyBriefing.periodKey}
                </span>
                <span className="text-[12px] text-[#ECEFF4]">{snapshot.dailyBriefing.headline}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setSubTab('analytics')}
                  className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                >
                  Open analytics
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('briefings')}
                  className="text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Full briefing
                </button>
              </div>
            </div>
          )}
          {topPriorities.length > 0 && (
            <div className="divide-y divide-[#2B3038]">
              {topPriorities.map((p) => (
                <div key={p.id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`ds-mono text-[10px] uppercase font-semibold ${
                        p.severity === 'high'
                          ? 'text-[#EF4444]'
                          : p.severity === 'medium'
                            ? 'text-[#D97706]'
                            : 'text-[#60A5FA]'
                      }`}
                    >
                      [{p.severity}]
                    </span>
                    <span className="text-[#ECEFF4] truncate">{p.title}</span>
                    <span className="hidden lg:inline text-[11px] text-[#7C8696] truncate">
                      — {p.evidence}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (p.stewardView) onNavigate(p.stewardView, p.stewardItemId);
                      else if (p.workspaceTabId) onNavigateTab?.(p.workspaceTabId);
                    }}
                    className="text-[11px] text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {p.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 10-stage Data Steward lifecycle grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
              Stewardship lifecycle
            </h2>
            <p className="text-[12px] text-[#7C8696]">
              Read-only observation responds to debounced workspace events; mutations pause at Request approval.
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
      )}
    </div>
  );
};

const PROPOSAL_FILTERS: Array<{ id: ProposalStatus | 'all'; label: string }> = [
  { id: 'pending', label: 'Pending' },
  { id: 'deferred', label: 'Deferred' },
  { id: 'executed', label: 'Executed' },
  { id: 'expired', label: 'Expired' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'failed', label: 'Failed' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'all', label: 'All' },
];

const TTL_OPTIONS: Array<{ value: string; label: string; ms: number | null }> = [
  { value: '24h', label: '24 hours', ms: 24 * 60 * 60 * 1000 },
  { value: '3d', label: '3 days', ms: 3 * 24 * 60 * 60 * 1000 },
  { value: '7d', label: '7 days (default)', ms: DEFAULT_PROPOSAL_TTL_MS },
  { value: '14d', label: '14 days', ms: 14 * 24 * 60 * 60 * 1000 },
  { value: 'none', label: 'No expiration', ms: null },
];

function proposalStatusTone(status: ProposalStatus): string {
  switch (status) {
    case 'pending':
      return 'text-[#D97706]';
    case 'executed':
      return 'text-[#10B981]';
    case 'expired':
    case 'cancelled':
      return 'text-[#7C8696]';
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
  focusedProposalId?: string;
  onApprove: (proposalId: string, note: string) => void;
  onReject: (proposalId: string, note: string) => void;
  onCancel: (proposalId: string, reason: string) => void;
  onDefer: (proposalId: string, note: string) => void;
  onReopen: (proposalId: string) => void;
  onRevise: (
    proposalId: string,
    patch: {
      rationale?: string;
      decisionNote?: string;
      fieldSelections?: FieldSelectionMap;
      ttlMs?: number | null;
    }
  ) => void;
  onNavigate: (view: StewardViewId, itemId?: string) => void;
}> = ({
  snapshot,
  focusedProposalId,
  onApprove,
  onReject,
  onCancel,
  onDefer,
  onReopen,
  onRevise,
  onNavigate,
}) => {
  const [filter, setFilter] = useState<ProposalStatus | 'all'>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(focusedProposalId || null);
  const [note, setNote] = useState('');
  const [confirmMode, setConfirmMode] = useState<'reject' | 'cancel' | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftRationale, setDraftRationale] = useState('');
  const [draftSelections, setDraftSelections] = useState<FieldSelectionMap>({});
  const [draftTtlKey, setDraftTtlKey] = useState<string>('7d');
  const [showRevisions, setShowRevisions] = useState(false);

  useEffect(() => {
    if (!focusedProposalId) return;
    const match = snapshot.proposals.find((p) => p.id === focusedProposalId);
    if (match) {
      setFilter(match.status);
      setSelectedId(match.id);
      setEditing(false);
      setConfirmMode(null);
    }
  }, [focusedProposalId, snapshot.proposals]);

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

  const openReviseEditor = (prop: ProposalRecord) => {
    setDraftRationale(prop.rationale);
    setDraftSelections(prop.fieldSelections ? { ...prop.fieldSelections } : {});
    setDraftTtlKey(prop.expiresAt === null ? 'none' : '7d');
    setEditing(true);
    setConfirmMode(null);
  };

  const expiryInfo = selected ? formatExpiryCountdown(selected.expiresAt) : null;
  const isActionablePending = selected?.status === 'pending' && !expiryInfo?.expired;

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
                setConfirmMode(null);
                setEditing(false);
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
              ? 'All restricted write actions are currently settled. Open Findings, Task Plans, or Readiness Hub to queue new updates.'
              : 'Switch filters above to inspect other decision states.'}
          </p>
          {filter === 'pending' && snapshot.findings.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('findings')}
              className="mt-2 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
            >
              Inspect {snapshot.findings.length} active finding(s)
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 border border-[#2B3038] bg-[#1B1E23] min-h-[440px]">
          <div className="xl:col-span-5 border-b xl:border-b-0 xl:border-r border-[#2B3038] divide-y divide-[#2B3038] max-h-[620px] overflow-y-auto ds-scroll">
            {filtered.map((item) => {
              const isSelected = selected?.id === item.id;
              const exp = formatExpiryCountdown(item.expiresAt);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setNote(item.decisionNote || '');
                    setConfirmMode(null);
                    setEditing(false);
                    setShowRevisions(false);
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
                    {DOMAIN_META[item.domain].shortLabel} ·{' '}
                    <span className="ds-mono">rev {item.revision}</span>
                    {item.actionType === 'execute-task-plan' && item.scopedSteps && (
                      <>
                        {' '}
                        · <span className="text-[#60A5FA]">{item.scopedSteps.length}-step scope</span>
                      </>
                    )}
                    {' '}· <span className="ds-mono">{formatTimestamp(item.updatedAt)}</span>
                  </div>
                  {item.status === 'pending' && (
                    <div className={`text-[10.5px] ds-mono mt-0.5 ${exp.expired ? 'text-[#EF4444]' : 'text-[#7C8696]'}`}>
                      {exp.label}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="xl:col-span-7 p-4 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-[#7C8696] ds-mono">
                      {selected.id} · rev {selected.revision} · {DOMAIN_META[selected.domain].label} · risk:{' '}
                      {selected.riskTier} · {selected.reversible ? 'reversible' : 'non-reversible'}
                    </div>
                    <h3 className="ds-display text-[16px] font-semibold text-[#ECEFF4] mt-1">
                      {selected.title}
                    </h3>
                    <p className="text-[12.5px] text-[#A6AFBC] mt-1.5">{selected.rationale}</p>
                  </div>

                  {selected.status === 'pending' && !editing && (
                    <button
                      type="button"
                      onClick={() => openReviseEditor(selected)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11.5px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Revise
                    </button>
                  )}
                </div>

                {selected.lastError && (
                  <div className="border border-[#5B262B] bg-[#241618] px-3 py-2 text-[12px] text-[#FCA5A5] flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                    <span>{selected.lastError}</span>
                  </div>
                )}

                {/* Scoped multi-step authorization details when executing a bounded task plan */}
                {selected.actionType === 'execute-task-plan' && selected.scopedSteps && (
                  <div className="border border-[#2B3038] bg-[#141619] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.05em] text-[#60A5FA] font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5" />
                        Bounded scoped plan authorization ({selected.scopedSteps.length} step(s))
                      </span>
                      {selected.planId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('plans', selected.planId)}
                          className="ds-mono normal-case text-[#60A5FA] hover:underline cursor-pointer"
                        >
                          {selected.planId} (plan rev {selected.planRevision ?? 1})
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-[#7C8696] ds-mono">
                      Authorized domains:{' '}
                      {Array.from(new Set(selected.scopedSteps.map((s) => s.domain))).join(', ')} · Steps:{' '}
                      {selected.scopedSteps.map((s) => s.stepId).join(', ')} · Halts on first failure
                    </div>
                    <div className="divide-y divide-[#2B3038] border-t border-[#2B3038]">
                      {selected.scopedSteps.map((s) => (
                        <div key={s.stepId} className="py-1.5 text-[11.5px] flex items-center justify-between gap-3">
                          <span className="text-[#ECEFF4]">
                            <span className="ds-mono text-[#7C8696] mr-1.5">{s.stepId}</span>
                            {s.objective}
                          </span>
                          <span className="ds-mono text-[10.5px] text-[#A6AFBC] whitespace-nowrap">
                            {s.domain}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline P2-06 Revision & P2-01 Field Override Editor */}
                {editing && (
                  <div className="border border-[#2563EB] bg-[#141619] p-3.5 space-y-3">
                    <div className="text-[11.5px] font-medium text-[#ECEFF4]">
                      Create revision {selected.revision + 1} (clears any stale authorization)
                    </div>

                    {selected.fieldComparisons && selected.fieldComparisons.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                          Field-level sync overrides (canonical wins by default)
                        </div>
                        <div className="border border-[#2B3038] divide-y divide-[#2B3038]">
                          {selected.fieldComparisons.map((row) => {
                            const val = draftSelections[row.fieldKey] || row.recommendedChoice;
                            return (
                              <div
                                key={row.fieldKey}
                                className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[#ECEFF4] font-medium">
                                    {row.label}{' '}
                                    <span className="text-[10.5px] font-normal text-[#7C8696]">
                                      ({row.status})
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-[#7C8696] truncate">
                                    {row.targetPreview} → {row.canonicalPreview}
                                  </div>
                                </div>
                                {row.requiredForSafety ? (
                                  <span className="text-[10.5px] text-[#FCA5A5] whitespace-nowrap">
                                    Required for safety
                                  </span>
                                ) : (
                                  <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                    <input
                                      type="checkbox"
                                      checked={val === 'canonical'}
                                      onChange={(e) =>
                                        setDraftSelections((prev) => ({
                                          ...prev,
                                          [row.fieldKey]: e.target.checked ? 'canonical' : 'keep-legacy',
                                        }))
                                      }
                                      className="accent-[#2563EB]"
                                    />
                                    <select
                                      value={val}
                                      onChange={(e) =>
                                        setDraftSelections((prev) => ({
                                          ...prev,
                                          [row.fieldKey]: e.target.value as SyncFieldChoice,
                                        }))
                                      }
                                      className="px-1.5 py-0.5 bg-[#1B1E23] border border-[#2B3038] text-[11px] text-[#ECEFF4]"
                                    >
                                      <option value="canonical">Canonical</option>
                                      <option value="keep-legacy">Keep legacy</option>
                                      <option value="skip">Skip</option>
                                    </select>
                                  </label>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                        Rationale
                      </label>
                      <textarea
                        rows={2}
                        value={draftRationale}
                        onChange={(e) => setDraftRationale(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-[11.5px] text-[#A6AFBC]">
                        Validity window
                        <select
                          value={draftTtlKey}
                          onChange={(e) => setDraftTtlKey(e.target.value)}
                          className="px-2 py-1 bg-[#1B1E23] border border-[#2B3038] text-[11.5px] text-[#ECEFF4]"
                        >
                          {TTL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditing(false)}
                          className="px-2.5 py-1 text-[11.5px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                        >
                          Discard
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const ttlOpt = TTL_OPTIONS.find((o) => o.value === draftTtlKey);
                            onRevise(selected.id, {
                              rationale: draftRationale,
                              fieldSelections: selected.fieldComparisons?.length
                                ? draftSelections
                                : undefined,
                              ttlMs: ttlOpt ? ttlOpt.ms : DEFAULT_PROPOSAL_TTL_MS,
                            });
                            setEditing(false);
                          }}
                          className="px-3 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11.5px] font-medium cursor-pointer"
                        >
                          Save rev {selected.revision + 1}
                        </button>
                      </div>
                    </div>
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
                    <div className="text-[#7C8696]">Validity window</div>
                    <div className={`ds-mono mt-0.5 ${expiryInfo?.expired ? 'text-[#EF4444]' : 'text-[#ECEFF4]'}`}>
                      {expiryInfo?.label}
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

                {/* Revision history disclosure */}
                <div className="border-t border-[#2B3038] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setShowRevisions((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11.5px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                  >
                    {showRevisions ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    Revision history ({selected.revisions.length})
                  </button>
                  {showRevisions && (
                    <div className="mt-2 border border-[#2B3038] bg-[#141619] divide-y divide-[#2B3038] text-[11px]">
                      {selected.revisions.map((rev) => (
                        <div key={rev.revision} className="px-3 py-1.5 flex items-start justify-between gap-3">
                          <span className="text-[#A6AFBC]">
                            <span className="ds-mono text-[#ECEFF4] mr-1.5">rev {rev.revision}</span>
                            {rev.summary}
                          </span>
                          <span className="ds-mono text-[#7C8696] whitespace-nowrap">
                            {formatShortDateTime(rev.editedAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {isActionablePending ? (
                <div className="border-t border-[#2B3038] pt-3.5 space-y-2.5">
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional approval, cancellation, or rejection rationale..."
                    className="w-full px-3 py-2 bg-[#141619] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onApprove(selected.id, note);
                        setNote('');
                        setConfirmMode(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {selected.actionType === 'execute-task-plan'
                        ? `Approve & run ${selected.scopedSteps?.length || 0} step(s)`
                        : 'Approve & run'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onDefer(selected.id, note);
                        setNote('');
                        setConfirmMode(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[#ECEFF4] text-[12px] whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Defer
                    </button>

                    <div className="inline-flex items-center gap-2 ml-auto">
                      {confirmMode === 'cancel' ? (
                        <>
                          <span className="text-[11.5px] text-[#A6AFBC]">Cancel proposal?</span>
                          <button
                            type="button"
                            onClick={() => {
                              onCancel(selected.id, note);
                              setNote('');
                              setConfirmMode(null);
                            }}
                            className="px-2.5 py-1.5 bg-[#2A2F37] border border-[#5A6577] text-white text-[11.5px] whitespace-nowrap cursor-pointer"
                          >
                            Confirm cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmMode(null)}
                            className="px-1.5 py-1 text-[11.5px] text-[#7C8696] cursor-pointer"
                          >
                            Back
                          </button>
                        </>
                      ) : confirmMode === 'reject' ? (
                        <>
                          <span className="text-[11.5px] text-[#FCA5A5]">Confirm reject?</span>
                          <button
                            type="button"
                            onClick={() => {
                              onReject(selected.id, note);
                              setNote('');
                              setConfirmMode(null);
                            }}
                            className="px-2.5 py-1.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmMode(null)}
                            className="px-1.5 py-1 text-[11.5px] text-[#7C8696] cursor-pointer"
                          >
                            Back
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmMode('cancel')}
                            className="px-2.5 py-1.5 border border-[#2B3038] text-[#A6AFBC] hover:text-[#ECEFF4] text-[12px] whitespace-nowrap cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmMode('reject')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#2B3038] hover:border-[#DC2626] text-[#A6AFBC] hover:text-[#FCA5A5] text-[12px] whitespace-nowrap cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : selected.status !== 'executed' ? (
                <div className="border-t border-[#2B3038] pt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] text-[#7C8696]">
                    {selected.status === 'expired' || expiryInfo?.expired
                      ? 'Expired proposals cannot execute directly. Refresh comparison diff and reopen as a new revision.'
                      : 'Refresh snapshot diff and reopen as Pending to re-evaluate.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onReopen(selected.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Refresh &amp; reopen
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
