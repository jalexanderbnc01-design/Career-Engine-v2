import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListChecks,
  Loader2,
  Play,
  Send,
  Square,
  Users,
} from 'lucide-react';
import { AGENT_DESCRIPTORS, COORDINATION_TEMPLATES } from '../../core/intelligence/agents';
import {
  AgentId,
  AiUsageBudgetConfig,
  ALL_DOMAIN_IDS,
  CoordinationTemplateId,
  CoreSeverity,
  CoreSnapshot,
  DOMAIN_META,
  DomainId,
  Finding,
  FindingLifecycleStatus,
  StewardViewId,
} from '../../core/types';
import { formatShortDateTime, formatTimestamp } from '../format';

function severityTone(severity: CoreSeverity): string {
  if (severity === 'high') return 'text-[#EF4444]';
  if (severity === 'medium') return 'text-[#D97706]';
  return 'text-[#A6AFBC]';
}

function lifecycleTone(status: FindingLifecycleStatus): string {
  switch (status) {
    case 'resolved':
      return 'text-[#10B981]';
    case 'in-approval':
      return 'text-[#D97706]';
    case 'planned':
    case 'acknowledged':
      return 'text-[#60A5FA]';
    case 'dismissed':
      return 'text-[#7C8696]';
    default:
      return 'text-[#ECEFF4]';
  }
}

const LIFECYCLE_FILTERS: Array<{ id: 'active' | FindingLifecycleStatus | 'all'; label: string }> = [
  { id: 'active', label: 'Active' },
  { id: 'open', label: 'Open' },
  { id: 'acknowledged', label: 'Acknowledged' },
  { id: 'planned', label: 'Planned' },
  { id: 'in-approval', label: 'In approval' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'all', label: 'All' },
];

export const FindingsView: React.FC<{
  snapshot: CoreSnapshot;
  focusedFindingId?: string;
  busyAgentId: AgentId | null;
  onQueueProposal: (findingId: string) => void;
  onCreatePlan: (findingId: string) => void;
  onSetStatus: (findingId: string, status: FindingLifecycleStatus, note?: string) => void;
  onDelegateFinding: (finding: Finding) => void;
  onNavigateTarget: (view: StewardViewId, itemId?: string) => void;
}> = ({
  snapshot,
  focusedFindingId,
  busyAgentId,
  onQueueProposal,
  onCreatePlan,
  onSetStatus,
  onDelegateFinding,
  onNavigateTarget,
}) => {
  const [lifecycleFilter, setLifecycleFilter] = useState<'active' | FindingLifecycleStatus | 'all'>('active');
  const [severityFilter, setSeverityFilter] = useState<CoreSeverity | 'all'>('all');
  const [domainFilter, setDomainFilter] = useState<DomainId | 'all'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(focusedFindingId || null);

  const sourceList = snapshot.allTrackedFindings.length
    ? snapshot.allTrackedFindings
    : snapshot.findings;

  const activeFingerprints = useMemo(
    () =>
      new Set(
        snapshot.proposals
          .filter((p) => p.status === 'pending' || p.status === 'approved')
          .map((p) => p.fingerprint)
      ),
    [snapshot.proposals]
  );

  const filtered = useMemo(
    () =>
      sourceList.filter((f) => {
        if (lifecycleFilter === 'active') {
          if (f.lifecycleStatus === 'resolved' || f.lifecycleStatus === 'dismissed') return false;
        } else if (lifecycleFilter !== 'all' && f.lifecycleStatus !== lifecycleFilter) {
          return false;
        }
        if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
        if (domainFilter !== 'all' && f.domain !== domainFilter) return false;
        return true;
      }),
    [sourceList, lifecycleFilter, severityFilter, domainFilter]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B3038]">
        <div className="flex items-center gap-3.5 overflow-x-auto">
          {LIFECYCLE_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLifecycleFilter(tab.id)}
              className={`pb-2.5 text-[12px] whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                lifecycleFilter === tab.id
                  ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                  : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-2">
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as CoreSeverity | 'all')}
            aria-label="Filter findings by severity"
            className="px-2 py-1 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
          >
            <option value="all">All severities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="info">Info</option>
          </select>
          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value as DomainId | 'all')}
            aria-label="Filter findings by domain"
            className="px-2 py-1 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
          >
            <option value="all">All 7 domains</option>
            {ALL_DOMAIN_IDS.map((d) => (
              <option key={d} value={d}>
                {DOMAIN_META[d].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
          <CheckCircle2 className="w-5 h-5 text-[#10B981] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#ECEFF4]">
            {sourceList.length === 0
              ? 'No cross-workspace drift detected'
              : 'No findings match the current filters'}
          </div>
          <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
            {sourceList.length === 0
              ? `Latest inspection checked profile mirroring, compiled context, skills coverage, saved job keys, route links, interview gaps, and storage quota (${formatTimestamp(snapshot.lastInspectionAt)}).`
              : 'Switch lifecycle, severity, or domain filters above to view tracked history.'}
          </p>
        </div>
      ) : (
        <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
          {filtered.map((finding) => {
            const alreadyQueued = activeFingerprints.has(finding.fingerprint);
            const delegating = busyAgentId === finding.recommendedAgent;
            const expanded = expandedId === finding.id;
            const isClosed =
              finding.lifecycleStatus === 'resolved' || finding.lifecycleStatus === 'dismissed';

            return (
              <div key={finding.id} className="p-4 space-y-2.5 hover:bg-[#1E2228] transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="text-[11px] text-[#7C8696]">
                      <span className={`uppercase font-semibold tracking-[0.04em] ${severityTone(finding.severity)}`}>
                        {finding.severity}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span className={`font-medium capitalize ${lifecycleTone(finding.lifecycleStatus)}`}>
                        {finding.lifecycleStatus}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>{DOMAIN_META[finding.domain].label}</span>
                      <span className="mx-1.5">·</span>
                      <span className="ds-mono">seen {formatTimestamp(finding.lastSeenAt)}</span>
                    </div>
                    <h3 className="text-[13.5px] font-medium text-[#ECEFF4]">{finding.title}</h3>
                    <p className="text-[12.5px] text-[#A6AFBC]">{finding.summary}</p>
                  </div>

                  {!isClosed && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onCreatePlan(finding.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                      >
                        <ListChecks className="w-3.5 h-3.5" />
                        Generate plan
                      </button>

                      <button
                        type="button"
                        disabled={delegating}
                        onClick={() => onDelegateFinding(finding)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] disabled:opacity-50 border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                      >
                        {delegating ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5" />
                        )}
                        Delegate
                      </button>

                      {finding.suggestedActionType && (
                        <button
                          type="button"
                          onClick={() => onQueueProposal(finding.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium whitespace-nowrap cursor-pointer ${
                            alreadyQueued
                              ? 'bg-[#141619] border border-[#2B3038] text-[#D97706]'
                              : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5" />
                          {alreadyQueued ? 'In Approvals' : finding.suggestedActionLabel || 'Create proposal'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#7C8696] pt-1.5 border-t border-[#252A32]">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : finding.id)}
                    className="inline-flex items-center gap-1 text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                  >
                    {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    Evidence, links &amp; history ({finding.sourceEvidence.length} evidence ·{' '}
                    {finding.linkedPlanIds.length} plans · {finding.linkedProposalIds.length} proposals)
                  </button>

                  <div className="flex items-center gap-3 text-[11px]">
                    {finding.lifecycleStatus === 'open' && (
                      <button
                        type="button"
                        onClick={() => onSetStatus(finding.id, 'acknowledged', 'Acknowledged in Findings view.')}
                        className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                    {!isClosed ? (
                      <button
                        type="button"
                        onClick={() => onSetStatus(finding.id, 'dismissed', 'Dismissed during review.')}
                        className="text-[#7C8696] hover:text-[#FCA5A5] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSetStatus(finding.id, 'open', 'Reopened manually by user.')}
                        className="text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>

                {expanded && (
                  <div className="bg-[#141619] border border-[#2B3038] p-3 space-y-3 text-[11.5px]">
                    <div>
                      <span className="text-[#7C8696]">Relationship chain:</span>{' '}
                      <span className="text-[#ECEFF4]">{finding.relationshipChain}</span>
                    </div>

                    {finding.sourceEvidence.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                          Source evidence
                        </div>
                        {finding.sourceEvidence.map((ev, i) => (
                          <div key={i} className="text-[#A6AFBC]">
                            <span className="ds-mono text-[10.5px] text-[#7C8696]">[{ev.sourceKey}]</span>{' '}
                            <span className="text-[#ECEFF4]">{ev.label}:</span> {ev.detail}
                          </div>
                        ))}
                      </div>
                    )}

                    {finding.affectedRecords.length > 0 && (
                      <div>
                        <span className="text-[#7C8696]">Affected records:</span>{' '}
                        <span className="ds-mono text-[11px] text-[#A6AFBC]">
                          {finding.affectedRecords.join(' · ')}
                        </span>
                      </div>
                    )}

                    {finding.recommendedNextActions.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                          Recommended next actions
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[#A6AFBC]">
                          {finding.recommendedNextActions.map((act, i) => (
                            <li key={i}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(finding.linkedPlanIds.length > 0 || finding.linkedProposalIds.length > 0) && (
                      <div className="flex flex-wrap items-center gap-3">
                        {finding.linkedPlanIds.map((pid) => (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onNavigateTarget('plans', pid)}
                            className="inline-flex items-center gap-1 ds-mono text-[11px] text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            Plan {pid}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ))}
                        {finding.linkedProposalIds.map((pid) => (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => onNavigateTarget('approvals', pid)}
                            className="inline-flex items-center gap-1 ds-mono text-[11px] text-[#D97706] hover:underline cursor-pointer"
                          >
                            Proposal {pid}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    )}

                    {finding.resolutionHistory.length > 0 && (
                      <div className="space-y-1 border-t border-[#2B3038] pt-2">
                        <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                          Resolution history
                        </div>
                        {finding.resolutionHistory.slice(0, 6).map((h, i) => (
                          <div key={i} className="flex items-start justify-between gap-3 text-[11px] text-[#7C8696]">
                            <span>
                              <span className="ds-mono text-[#ECEFF4]">
                                {h.from} → {h.to}
                              </span>{' '}
                              ({h.actor}) · {h.note}
                            </span>
                            <span className="ds-mono whitespace-nowrap">
                              {formatShortDateTime(h.timestamp)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SPECIALIST_IDS: AgentId[] = [
  'employment-agent',
  'document-agent',
  'opportunity-agent',
  'career-strategist',
];

function validationLabel(status: 'validated-ai' | 'fallback-normalized' | 'deterministic-structured'): {
  text: string;
  tone: string;
} {
  if (status === 'validated-ai') return { text: 'Validated AI', tone: 'text-[#10B981]' };
  if (status === 'fallback-normalized') return { text: 'Fallback normalized', tone: 'text-[#D97706]' };
  return { text: 'Deterministic structured', tone: 'text-[#A6AFBC]' };
}

export const AgentsView: React.FC<{
  snapshot: CoreSnapshot;
  busyAgentId: AgentId | 'coordinating' | null;
  onRunAgent: (agentId: AgentId, focusPrompt: string) => void;
  onCoordinateAgents: (
    agentIds: AgentId[],
    brief: string,
    templateId: CoordinationTemplateId
  ) => void;
  onCancelCoordination: (runId?: string) => void;
  onUpdateAiBudget: (next: Partial<AiUsageBudgetConfig>) => void;
  onResetAiUsage: () => void;
  onBuildPlanFromCoordination: (coordinationId: string) => void;
  onQueueDraft: (reviewId: string, fingerprint: string) => void;
}> = ({
  snapshot,
  busyAgentId,
  onRunAgent,
  onCoordinateAgents,
  onCancelCoordination,
  onUpdateAiBudget,
  onResetAiUsage,
  onBuildPlanFromCoordination,
  onQueueDraft,
}) => {
  const [focusPrompt, setFocusPrompt] = useState('');
  const [templateId, setTemplateId] = useState<CoordinationTemplateId>('readiness-chain');
  const [selectedTeam, setSelectedTeam] = useState<AgentId[]>([...SPECIALIST_IDS]);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const aiDiag = snapshot.aiDiagnostics;
  const budgetPct =
    aiDiag.maxCallsPerSession > 0
      ? Math.min(100, Math.round((aiDiag.callsAttempted / aiDiag.maxCallsPerSession) * 100))
      : 0;
  const activeTemplate =
    COORDINATION_TEMPLATES.find((t) => t.id === templateId) || COORDINATION_TEMPLATES[0];

  const handleSelectTemplate = (nextId: CoordinationTemplateId) => {
    setTemplateId(nextId);
    const tpl = COORDINATION_TEMPLATES.find((t) => t.id === nextId);
    if (tpl && nextId !== 'custom') {
      setSelectedTeam([...tpl.defaultAgents]);
    }
  };

  const toggleAgent = (id: AgentId) => {
    setSelectedTeam((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      {/* P4-03 Multi-Agent Wave Coordination & Session AI Budget panel */}
      <section className="border border-[#2B3038] bg-[#1B1E23] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-semibold ds-display text-[#ECEFF4] inline-flex items-center gap-1.5">
            <Users className="w-4 h-4 text-[#7C8696]" />
            Coordinate read-only specialist brief
          </div>
          <span className="text-[11.5px] text-[#7C8696]">
            Engine: {snapshot.aiStatus.configured ? snapshot.aiStatus.label : 'Local deterministic fallback'}
          </span>
        </div>

        {/* Bounded session AI budget & timeout control bar */}
        <div className="border border-[#2B3038] bg-[#141619] px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="min-w-[180px] flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#A6AFBC]">
                Session AI budget:{' '}
                <span className="ds-mono tabular-nums text-[#ECEFF4]">
                  {aiDiag.callsAttempted} / {aiDiag.maxCallsPerSession}
                </span>{' '}
                calls used
              </span>
              <span className="ds-mono tabular-nums text-[#7C8696]">
                {aiDiag.remainingCalls} left · {aiDiag.callsTimedOut} timeout · {aiDiag.callsCancelled} cancel
              </span>
            </div>
            <div className="mt-1 h-[3px] w-full bg-[#242931]">
              <div
                className={`h-full ${budgetPct >= 90 ? 'bg-[#EF4444]' : budgetPct >= 70 ? 'bg-[#D97706]' : 'bg-[#2563EB]'}`}
                style={{ width: `${budgetPct}%` }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1 text-[#7C8696]">
              Cap
              <input
                type="number"
                min={1}
                max={50}
                value={aiDiag.maxCallsPerSession}
                onChange={(e) =>
                  onUpdateAiBudget({ maxCallsPerSession: Number(e.target.value) || 12 })
                }
                className="w-14 border border-[#2B3038] bg-[#1B1E23] px-1.5 py-0.5 text-[11px] ds-mono tabular-nums text-[#ECEFF4]"
              />
            </label>
            <label className="inline-flex items-center gap-1 text-[#7C8696]">
              Timeout (s)
              <input
                type="number"
                min={2}
                max={30}
                value={Math.round(aiDiag.timeoutMs / 1000)}
                onChange={(e) =>
                  onUpdateAiBudget({ timeoutMs: Math.max(2, Math.min(30, Number(e.target.value) || 8)) * 1000 })
                }
                className="w-14 border border-[#2B3038] bg-[#1B1E23] px-1.5 py-0.5 text-[11px] ds-mono tabular-nums text-[#ECEFF4]"
              />
            </label>
            <button
              type="button"
              onClick={onResetAiUsage}
              className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2 py-0.5 text-[11px] text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
            >
              Reset counter
            </button>
          </div>
        </div>

        {/* Template selector */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
          {COORDINATION_TEMPLATES.map((tpl) => {
            const active = tpl.id === templateId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl.id)}
                className={`text-left border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                  active
                    ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#ECEFF4]'
                    : 'border-[#2B3038] bg-[#141619] text-[#A6AFBC] hover:bg-[#22262C]'
                }`}
              >
                <div className="font-medium truncate">{tpl.label}</div>
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-[#7C8696]">{activeTemplate.description}</div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={focusPrompt}
            onChange={(e) => setFocusPrompt(e.target.value)}
            placeholder="Shared brief for single-agent review or coordinated wave execution..."
            className="flex-1 px-3 py-1.5 bg-[#141619] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="button"
            disabled={busyAgentId !== null || selectedTeam.length === 0}
            onClick={() => onCoordinateAgents(selectedTeam, focusPrompt, templateId)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-[12px] font-medium whitespace-nowrap cursor-pointer"
          >
            {busyAgentId === 'coordinating' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Users className="w-3.5 h-3.5" />
            )}
            Run coordinated review ({selectedTeam.length})
          </button>
          {(busyAgentId === 'coordinating' || snapshot.activeCoordinationId) && (
            <button
              type="button"
              onClick={() => onCancelCoordination(snapshot.activeCoordinationId || undefined)}
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 border border-[#EF4444]/50 bg-[#EF4444]/15 hover:bg-[#EF4444]/25 text-[#FCA5A5] text-[12px] font-medium whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3 h-3" />
              Cancel run
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11.5px] text-[#A6AFBC]">
          {AGENT_DESCRIPTORS.filter((a) => a.id !== 'data-steward').map((agent) => (
            <label key={agent.id} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={selectedTeam.includes(agent.id)}
                onChange={() => toggleAgent(agent.id)}
                className="accent-[#2563EB]"
              />
              {agent.name}
            </label>
          ))}
        </div>

        {snapshot.coordinationRuns.length > 0 && (
          <div className="border-t border-[#2B3038] pt-2.5 space-y-2">
            <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
              Coordination runs &amp; execution traces ({snapshot.coordinationRuns.length})
            </div>
            {snapshot.coordinationRuns.slice(0, 6).map((run, idx) => {
              const isOpen = expandedRunId ? expandedRunId === run.id : idx === 0;
              const statusTone =
                run.status === 'completed'
                  ? 'text-[#10B981]'
                  : run.status === 'cancelled' || run.status === 'partial'
                    ? 'text-[#D97706]'
                    : run.status === 'failed'
                      ? 'text-[#EF4444]'
                      : 'text-[#60A5FA]';
              return (
                <div key={run.id} className="bg-[#141619] border border-[#2B3038] text-[11.5px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setExpandedRunId(isOpen ? '__none__' : run.id)}
                      className="flex items-start gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#7C8696] shrink-0 mt-0.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#7C8696] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[#ECEFF4] truncate">
                          <span className={`ds-mono text-[10px] uppercase font-semibold mr-1.5 ${statusTone}`}>
                            [{run.status || 'completed'}]
                          </span>
                          {run.brief}
                        </div>
                        <div className="ds-mono text-[10.5px] text-[#7C8696] truncate">
                          {run.summary}
                          {run.durationMs !== undefined ? ` · ${run.durationMs} ms` : ''}
                          {run.aiCallsConsumed !== undefined ? ` · ${run.aiCallsConsumed} AI call(s)` : ''}
                          {run.traceId ? ` · ${run.traceId}` : ''} · {run.correlationId}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onBuildPlanFromCoordination(run.id)}
                      className="px-2.5 py-1 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                    >
                      {run.linkedPlanId ? 'Rebuild plan' : 'Build task plan'}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="border-t border-[#2B3038] px-3 py-2.5 space-y-2.5">
                      {run.conflicts && run.conflicts.length > 0 && (
                        <div className="border border-[#D97706]/40 bg-[#D97706]/10 p-2.5 space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 text-[10.5px] uppercase tracking-[0.05em] font-semibold text-[#D97706]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Detected conflicts &amp; overlaps ({run.conflicts.length})
                          </div>
                          {run.conflicts.map((conf) => (
                            <div key={conf.id} className="text-[11px] text-[#ECEFF4]">
                              <span className="font-medium">{conf.summary}</span>{' '}
                              <span className="ds-mono text-[10px] text-[#D97706]">({conf.kind})</span>
                              <div className="text-[#A6AFBC]">{conf.detail}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      {run.tasks && run.tasks.length > 0 ? (
                        <div className="overflow-x-auto border border-[#2B3038]">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="bg-[#171A1F] border-b border-[#2B3038] text-[10px] uppercase tracking-[0.05em] text-[#7C8696]">
                                <th className="px-2.5 py-1.5">Wave</th>
                                <th className="px-2.5 py-1.5">Specialist</th>
                                <th className="px-2.5 py-1.5">Status</th>
                                <th className="px-2.5 py-1.5">Dependencies / Context Refs</th>
                                <th className="px-2.5 py-1.5">Source</th>
                                <th className="px-2.5 py-1.5 text-right">Duration</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#2B3038]">
                              {run.tasks.map((node) => (
                                <tr key={node.taskId}>
                                  <td className="px-2.5 py-1.5 ds-mono tabular-nums text-[#A6AFBC]">W{node.wave}</td>
                                  <td className="px-2.5 py-1.5 text-[#ECEFF4] font-medium">{node.agentName}</td>
                                  <td className="px-2.5 py-1.5 ds-mono text-[#A6AFBC]">{node.status}</td>
                                  <td className="px-2.5 py-1.5 ds-mono text-[10px] text-[#7C8696]">
                                    {node.dependsOn.length > 0
                                      ? `deps: ${node.dependsOn.length} · ctx: ${node.sharedContextRefs.join(', ') || 'none'}`
                                      : 'Root wave'}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-[#A6AFBC]">
                                    {node.providerLabel} ({node.validationStatus})
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right ds-mono tabular-nums text-[#ECEFF4]">
                                    {node.durationMs !== null ? `${node.durationMs} ms` : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
        {AGENT_DESCRIPTORS.map((agent) => {
          const running = busyAgentId === agent.id;
          const lastReview = snapshot.agentReviews.find((r) => r.agentId === agent.id);
          return (
            <div key={agent.id} className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h3 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
                    {agent.name}
                  </h3>
                  <span className="text-[11.5px] text-[#7C8696]">
                    {agent.role} · Propose-only
                  </span>
                </div>
                <p className="text-[12.5px] text-[#A6AFBC]">{agent.description}</p>
                <div className="text-[11px] text-[#7C8696] pt-0.5">
                  Read scope: {agent.readDomains.map((d) => DOMAIN_META[d].shortLabel).join(', ')}
                  {lastReview && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span className="ds-mono">
                        Last run {formatTimestamp(lastReview.createdAt)} ({lastReview.validationStatus})
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={busyAgentId !== null}
                onClick={() => onRunAgent(agent.id, focusPrompt)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] disabled:opacity-50 border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap self-start cursor-pointer"
              >
                {running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {running ? 'Reviewing...' : 'Run review'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Returned validated specialist review log */}
      <section className="space-y-2.5">
        <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
          Session review outputs
        </h2>

        {snapshot.agentReviews.length === 0 ? (
          <div className="border border-[#2B3038] bg-[#1B1E23] px-4 py-7 text-center text-[12.5px] text-[#7C8696]">
            Select <span className="text-[#ECEFF4]">Run review</span> or{' '}
            <span className="text-[#ECEFF4]">Run coordinated review</span> above to delegate a validated read-only inspection.
          </div>
        ) : (
          <div className="space-y-3">
            {snapshot.agentReviews.map((rev) => {
              const badge = validationLabel(rev.validationStatus);
              return (
                <div key={rev.id} className="border border-[#2B3038] bg-[#1B1E23] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[13px] font-medium text-[#ECEFF4]">
                      {rev.agentName}
                      <span className="mx-2 text-[#7C8696] font-normal">·</span>
                      <span className="text-[11.5px] text-[#A6AFBC] font-normal">
                        {rev.providerLabel}
                      </span>
                      <span className="mx-2 text-[#7C8696] font-normal">·</span>
                      <span className={`text-[11px] font-medium ${badge.tone}`}>{badge.text}</span>
                    </div>
                    <span className="ds-mono text-[10.5px] text-[#7C8696]">
                      {formatTimestamp(rev.createdAt)} · {rev.correlationId}
                      {rev.taskId ? ` · ${rev.taskId}` : ''}
                    </span>
                  </div>

                  <p className="text-[12.5px] text-[#ECEFF4]">{rev.summary}</p>
                  <div className="text-[11px] text-[#7C8696]">{rev.evidenceBasis}</div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[12px]">
                    <div className="space-y-1">
                      <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                        Observations
                      </div>
                      <ul className="space-y-1 text-[#A6AFBC] list-disc pl-4">
                        {rev.observations.map((obs, idx) => (
                          <li key={idx}>{obs}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                        Recommended actions
                      </div>
                      <ul className="space-y-1 text-[#A6AFBC] list-disc pl-4">
                        {rev.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {rev.questions.length > 0 && (
                    <div className="border-t border-[#252A32] pt-2 text-[11.5px] text-[#60A5FA] space-y-0.5">
                      <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#7C8696]">
                        Clarifying questions (also routed to Inbox)
                      </div>
                      {rev.questions.map((q, i) => (
                        <div key={i}>• {q}</div>
                      ))}
                    </div>
                  )}

                  {rev.draftProposals.length > 0 && (
                    <div className="border-t border-[#2B3038] pt-3 space-y-2">
                      <div className="text-[11px] uppercase tracking-[0.05em] text-[#7C8696]">
                        Drafted proposals (not applied)
                      </div>
                      {rev.draftProposals.map((draft) => {
                        const queued = rev.queuedFingerprints.includes(draft.fingerprint);
                        return (
                          <div
                            key={draft.fingerprint}
                            className="flex flex-wrap items-center justify-between gap-3 bg-[#141619] border border-[#2B3038] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium text-[#ECEFF4]">
                                {draft.title}
                              </div>
                              <div className="text-[11.5px] text-[#7C8696]">
                                {DOMAIN_META[draft.domain].shortLabel} · {draft.diff[0]?.after || draft.rationale}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={queued}
                              onClick={() => onQueueDraft(rev.id, draft.fingerprint)}
                              className={`px-3 py-1.5 text-[11.5px] font-medium whitespace-nowrap cursor-pointer ${
                                queued
                                  ? 'bg-[#1B1E23] border border-[#2B3038] text-[#10B981] cursor-default'
                                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                              }`}
                            >
                              {queued ? 'Queued in Approvals' : 'Send to Approvals'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
