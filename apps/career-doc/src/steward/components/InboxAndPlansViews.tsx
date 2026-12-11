import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCheck,
  Inbox,
  Layers,
  ListChecks,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CoreSnapshot,
  DOMAIN_META,
  InboxItemKind,
  StewardViewId,
  TaskPlanRecord,
  TaskPlanStatus,
  TaskPlanStepStatus,
} from '../../core/types';
import { formatShortDateTime, formatTimestamp } from '../format';

const INBOX_KINDS: Array<{ id: InboxItemKind | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'approval', label: 'Approval' },
  { id: 'warning', label: 'Warning' },
  { id: 'discovery', label: 'Discovery' },
  { id: 'recommendation', label: 'Recommendation' },
  { id: 'question', label: 'Question' },
  { id: 'completed', label: 'Completed' },
];

function inboxKindTone(kind: InboxItemKind): string {
  switch (kind) {
    case 'approval':
      return 'text-[#D97706]';
    case 'warning':
      return 'text-[#EF4444]';
    case 'completed':
      return 'text-[#10B981]';
    case 'recommendation':
    case 'question':
      return 'text-[#60A5FA]';
    default:
      return 'text-[#A6AFBC]';
  }
}

export const InboxView: React.FC<{
  snapshot: CoreSnapshot;
  onMarkRead: (id: string, read: boolean) => void;
  onMarkAllRead: () => void;
  onClearRead: () => void;
  onNavigateTarget: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
}> = ({
  snapshot,
  onMarkRead,
  onMarkAllRead,
  onClearRead,
  onNavigateTarget,
  onNavigateTab,
}) => {
  const [kindFilter, setKindFilter] = useState<InboxItemKind | 'all'>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: snapshot.inbox.length };
    for (const item of snapshot.inbox) {
      map[item.kind] = (map[item.kind] || 0) + 1;
    }
    return map;
  }, [snapshot.inbox]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.inbox.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (unreadOnly && item.read) return false;
      if (q && !`${item.title} ${item.detail} ${item.sourceEvent}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [snapshot.inbox, kindFilter, unreadOnly, query]);

  const readCount = snapshot.inbox.length - snapshot.counts.unreadInbox;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B3038]">
        <div className="flex items-center gap-4 overflow-x-auto">
          {INBOX_KINDS.map((tab) => {
            const active = kindFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`pb-2.5 text-[12.5px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                    : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
                }`}
              >
                {tab.label}
                <span className="ds-mono text-[11px] ml-1.5 text-[#7C8696]">
                  {counts[tab.id] || 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 pb-2 shrink-0">
          {snapshot.counts.unreadInbox > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 text-[11.5px] text-[#A6AFBC] hover:text-[#ECEFF4] whitespace-nowrap cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
          {readCount > 0 && (
            <button
              type="button"
              onClick={onClearRead}
              className="inline-flex items-center gap-1 text-[11.5px] text-[#7C8696] hover:text-[#ECEFF4] whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear read
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[#7C8696] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search real inbox discoveries, approvals, warnings, or agent questions..."
            className="w-full pl-8 pr-3 py-1.5 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-[12px] text-[#A6AFBC] select-none cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="accent-[#2563EB]"
          />
          Unread only ({snapshot.counts.unreadInbox})
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
          <Inbox className="w-5 h-5 text-[#7C8696] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#ECEFF4]">
            {snapshot.inbox.length === 0
              ? 'Intelligence Inbox is clear'
              : 'No inbox items match the active filters'}
          </div>
          <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
            {snapshot.inbox.length === 0
              ? 'Only real system events appear here: newly opened or resolved findings, queued or expired approvals, interrupted checkpoints, and specialist agent questions.'
              : 'Clear your keyword search or switch category tabs to view earlier items.'}
          </p>
        </div>
      ) : (
        <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`px-4 py-3 flex flex-wrap items-start justify-between gap-3 transition-colors ${
                item.read ? 'bg-[#171A1F] opacity-80' : 'bg-[#1B1E23] hover:bg-[#1F2329]'
              }`}
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="text-[11px] text-[#7C8696]">
                  <span className={`uppercase font-semibold tracking-[0.04em] ${inboxKindTone(item.kind)}`}>
                    {item.kind}
                  </span>
                  {item.domain && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span>{DOMAIN_META[item.domain].shortLabel}</span>
                    </>
                  )}
                  <span className="mx-1.5">·</span>
                  <span className="ds-mono">{formatTimestamp(item.createdAt)}</span>
                  {!item.read && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span className="text-[#ECEFF4] font-medium">Unread</span>
                    </>
                  )}
                </div>
                <div className="text-[13px] font-medium text-[#ECEFF4]">{item.title}</div>
                <p className="text-[12px] text-[#A6AFBC] leading-relaxed">{item.detail}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-center">
                {item.target && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!item.read) onMarkRead(item.id, true);
                      if (item.target?.stewardView) {
                        onNavigateTarget(item.target.stewardView, item.target.itemId);
                      } else if (item.target?.workspaceTabId) {
                        onNavigateTab?.(item.target.workspaceTabId);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11.5px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                  >
                    {item.target.label}
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onMarkRead(item.id, !item.read)}
                  className="px-2 py-1.5 text-[11.5px] text-[#7C8696] hover:text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                >
                  {item.read ? 'Unread' : 'Mark read'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

function planStatusTone(status: TaskPlanStatus): string {
  switch (status) {
    case 'completed':
      return 'text-[#10B981]';
    case 'awaiting-approval':
      return 'text-[#D97706]';
    case 'in-progress':
      return 'text-[#60A5FA]';
    case 'partial-failed':
      return 'text-[#EF4444]';
    default:
      return 'text-[#A6AFBC]';
  }
}

function stepStatusTone(status: TaskPlanStepStatus): string {
  switch (status) {
    case 'completed':
      return 'text-[#10B981]';
    case 'waiting-approval':
      return 'text-[#D97706]';
    case 'running':
    case 'ready':
      return 'text-[#60A5FA]';
    case 'failed':
    case 'blocked':
      return 'text-[#EF4444]';
    default:
      return 'text-[#7C8696]';
  }
}

export const TaskPlansView: React.FC<{
  snapshot: CoreSnapshot;
  focusedPlanId?: string;
  onGenerateRemediationPlan: () => void;
  onQueueStepByStep: (planId: string) => void;
  onQueueScopedPlan: (planId: string) => void;
  onCancelPlan: (planId: string) => void;
  onOpenProposal: (proposalId: string) => void;
}> = ({
  snapshot,
  focusedPlanId,
  onGenerateRemediationPlan,
  onQueueStepByStep,
  onQueueScopedPlan,
  onCancelPlan,
  onOpenProposal,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(focusedPlanId || null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const selected: TaskPlanRecord | null =
    snapshot.taskPlans.find((p) => p.id === (selectedId || focusedPlanId)) ||
    snapshot.taskPlans[0] ||
    null;

  const hasPendingWriteSteps = selected
    ? selected.steps.some(
        (s) =>
          s.permissionRequirement === 'write-requires-approval' &&
          s.status !== 'completed' &&
          s.status !== 'cancelled' &&
          s.status !== 'skipped'
      )
    : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
            Bounded AI task plans (max 6 steps)
          </h2>
          <p className="text-[12px] text-[#7C8696]">
            Plans map dependencies and permissions up front. Choose step-by-step approval or a single scoped plan approval before any write executes.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerateRemediationPlan}
          disabled={snapshot.findings.every((f) => !f.suggestedActionType)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-[12px] font-medium whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Generate plan from findings
        </button>
      </div>

      {snapshot.taskPlans.length === 0 ? (
        <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
          <ListChecks className="w-5 h-5 text-[#7C8696] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#ECEFF4]">No task plans drafted yet</div>
          <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
            Draft a plan from all active findings above, from an individual finding card, or from a coordinated specialist review in Agents.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 border border-[#2B3038] bg-[#1B1E23] min-h-[420px]">
          <div className="xl:col-span-4 border-b xl:border-b-0 xl:border-r border-[#2B3038] divide-y divide-[#2B3038] max-h-[600px] overflow-y-auto ds-scroll">
            {snapshot.taskPlans.map((plan) => {
              const active = selected?.id === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(plan.id);
                    setConfirmCancelId(null);
                  }}
                  className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                    active ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[#ECEFF4] leading-snug">
                      {plan.title}
                    </span>
                    <span className={`text-[11px] font-medium whitespace-nowrap ${planStatusTone(plan.status)}`}>
                      {plan.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#7C8696] mt-1 ds-mono">
                    {plan.steps.length}/{plan.maxSteps} steps · rev {plan.revision} · {plan.approvalMode}
                  </div>
                  <div className="text-[11px] text-[#7C8696] mt-0.5">
                    {formatTimestamp(plan.updatedAt)}
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="xl:col-span-8 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2B3038] pb-3.5">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="ds-mono text-[11px] text-[#7C8696]">
                    {selected.id} · rev {selected.revision} · mode: {selected.approvalMode} · created{' '}
                    {formatShortDateTime(selected.createdAt)}
                  </div>
                  <h3 className="ds-display text-[15.5px] font-semibold text-[#ECEFF4]">
                    {selected.title}
                  </h3>
                  <p className="text-[12.5px] text-[#A6AFBC]">{selected.objective}</p>
                  {selected.originFindingFingerprint && (
                    <div className="text-[11px] text-[#7C8696] ds-mono">
                      Origin finding: {selected.originFindingTitle || selected.originFindingFingerprint}
                    </div>
                  )}
                </div>

                <span className={`text-[11.5px] font-semibold uppercase tracking-[0.04em] whitespace-nowrap ${planStatusTone(selected.status)}`}>
                  {selected.status}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selected.status !== 'cancelled' && selected.status !== 'completed' && hasPendingWriteSteps && (
                  <>
                    <button
                      type="button"
                      onClick={() => onQueueStepByStep(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                    >
                      <ListChecks className="w-3.5 h-3.5" />
                      Queue step-by-step
                    </button>
                    <button
                      type="button"
                      onClick={() => onQueueScopedPlan(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Queue scoped plan approval
                    </button>
                  </>
                )}

                {selected.scopedProposalId && (
                  <button
                    type="button"
                    onClick={() => onOpenProposal(selected.scopedProposalId!)}
                    className="inline-flex items-center gap-1 text-[12px] text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Open scoped proposal ({selected.scopedProposalId})
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}

                {selected.status !== 'cancelled' && selected.status !== 'completed' && (
                  confirmCancelId === selected.id ? (
                    <span className="inline-flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => {
                          onCancelPlan(selected.id);
                          setConfirmCancelId(null);
                        }}
                        className="px-2.5 py-1.5 bg-[#DC2626] text-white text-[11.5px] font-medium whitespace-nowrap cursor-pointer"
                      >
                        Confirm cancel plan
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="px-2 py-1 text-[11.5px] text-[#A6AFBC] cursor-pointer"
                      >
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelId(selected.id)}
                      className="px-2.5 py-1.5 border border-[#2B3038] hover:border-[#DC2626] text-[11.5px] text-[#A6AFBC] hover:text-[#FCA5A5] whitespace-nowrap ml-auto cursor-pointer"
                    >
                      Cancel plan
                    </button>
                  )
                )}
              </div>

              {/* Structured step table displaying all 10 P2-03 required attributes */}
              <div className="border border-[#2B3038] bg-[#141619] divide-y divide-[#2B3038]">
                {selected.steps.map((step) => (
                  <div key={step.id} className="p-3 space-y-1.5 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-medium text-[#ECEFF4]">
                        <span className="ds-mono text-[11px] text-[#7C8696] mr-2">{step.id}</span>
                        {step.objective}
                      </div>
                      <span className={`text-[11px] font-medium whitespace-nowrap ${stepStatusTone(step.status)}`}>
                        {step.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-[11px] text-[#7C8696]">
                      <div>
                        Agent: <span className="text-[#A6AFBC]">{step.assignedAgent}</span>
                      </div>
                      <div>
                        Domains:{' '}
                        <span className="text-[#A6AFBC]">
                          {step.requiredDomains.map((d) => DOMAIN_META[d].shortLabel).join(', ')}
                        </span>
                      </div>
                      <div>
                        Depends on:{' '}
                        <span className="ds-mono text-[#A6AFBC]">
                          {step.dependencies.length ? step.dependencies.join(', ') : 'none'}
                        </span>
                      </div>
                      <div>
                        Risk: <span className="text-[#A6AFBC]">{step.riskTier}</span>
                      </div>
                      <div>
                        Permission:{' '}
                        <span
                          className={
                            step.permissionRequirement === 'write-requires-approval'
                              ? 'text-[#D97706]'
                              : 'text-[#10B981]'
                          }
                        >
                          {step.permissionRequirement}
                        </span>
                      </div>
                      <div>
                        Finding:{' '}
                        <span className="ds-mono text-[#A6AFBC] truncate inline-block max-w-[160px] align-bottom">
                          {step.originFindingFingerprint || 'plan-level'}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11.5px] text-[#A6AFBC]">
                      <span className="text-[#7C8696]">Expected result:</span> {step.expectedResult}
                    </div>

                    {(step.linkedProposalId || step.lastResult) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#7C8696]">
                        <span>{step.lastResult}</span>
                        {step.linkedProposalId && (
                          <button
                            type="button"
                            onClick={() => onOpenProposal(step.linkedProposalId!)}
                            className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline ds-mono cursor-pointer"
                          >
                            {step.linkedProposalId}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11.5px] text-[#7C8696]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                <span>
                  Assigned specialist agents are propose-only. Scoped plan approval executes write steps sequentially under one multi-key checkpoint and stops on the first failure.
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
