import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, Play, Send } from 'lucide-react';
import { AGENT_DESCRIPTORS } from '../../core/intelligence/agents';
import {
  AgentId,
  ALL_DOMAIN_IDS,
  CoreSeverity,
  CoreSnapshot,
  DOMAIN_META,
  DomainId,
  Finding,
} from '../../core/types';
import { formatTimestamp } from '../format';

function severityTone(severity: CoreSeverity): string {
  if (severity === 'high') return 'text-[#EF4444]';
  if (severity === 'medium') return 'text-[#D97706]';
  return 'text-[#A6AFBC]';
}

export const FindingsView: React.FC<{
  snapshot: CoreSnapshot;
  busyAgentId: AgentId | null;
  onQueueProposal: (findingId: string) => void;
  onDelegateFinding: (finding: Finding) => void;
}> = ({ snapshot, busyAgentId, onQueueProposal, onDelegateFinding }) => {
  const [severityFilter, setSeverityFilter] = useState<CoreSeverity | 'all'>('all');
  const [domainFilter, setDomainFilter] = useState<DomainId | 'all'>('all');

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
      snapshot.findings.filter((f) => {
        if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
        if (domainFilter !== 'all' && f.domain !== domainFilter) return false;
        return true;
      }),
    [snapshot.findings, severityFilter, domainFilter]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 border-b border-[#2B3038]">
          {(['all', 'high', 'medium', 'info'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`pb-2 text-[12.5px] capitalize whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                severityFilter === sev
                  ? 'border-[#2563EB] text-[#ECEFF4] font-medium'
                  : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value as DomainId | 'all')}
          aria-label="Filter findings by domain"
          className="px-2.5 py-1.5 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
        >
          <option value="all">All 7 domains</option>
          {ALL_DOMAIN_IDS.map((d) => (
            <option key={d} value={d}>
              {DOMAIN_META[d].label}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[#2B3038] bg-[#1B1E23] px-6 py-10 text-center space-y-2">
          <CheckCircle2 className="w-5 h-5 text-[#10B981] mx-auto" />
          <div className="text-[13.5px] font-medium text-[#ECEFF4]">
            {snapshot.findings.length === 0
              ? 'No cross-workspace drift detected'
              : 'No findings match the current filters'}
          </div>
          <p className="text-[12px] text-[#7C8696] max-w-md mx-auto">
            {snapshot.findings.length === 0
              ? `Latest inspection checked profile mirroring, compiled context, skills coverage, saved job keys, route links, interview gaps, and storage quota (${formatTimestamp(snapshot.lastInspectionAt)}).`
              : 'Reset severity or domain filters to see all observed findings.'}
          </p>
        </div>
      ) : (
        <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
          {filtered.map((finding) => {
            const alreadyQueued = activeFingerprints.has(finding.fingerprint);
            const delegating = busyAgentId === finding.recommendedAgent;
            return (
              <div key={finding.id} className="p-4 space-y-2.5 hover:bg-[#1E2228] transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="text-[11px] text-[#7C8696]">
                      <span className={`uppercase font-semibold tracking-[0.04em] ${severityTone(finding.severity)}`}>
                        {finding.severity}
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>{DOMAIN_META[finding.domain].label}</span>
                      <span className="mx-1.5">·</span>
                      <span className="ds-mono">{formatTimestamp(finding.detectedAt)}</span>
                    </div>
                    <h3 className="text-[13.5px] font-medium text-[#ECEFF4]">{finding.title}</h3>
                    <p className="text-[12.5px] text-[#A6AFBC]">{finding.summary}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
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
                      Delegate review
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
                </div>

                <div className="text-[11.5px] text-[#7C8696] space-y-0.5 pt-1 border-t border-[#252A32]">
                  <div>
                    <span className="text-[#A6AFBC]">Impact path:</span> {finding.relationshipChain}
                  </div>
                  <div className="ds-mono text-[11px] break-words">{finding.evidence}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const AgentsView: React.FC<{
  snapshot: CoreSnapshot;
  busyAgentId: AgentId | null;
  onRunAgent: (agentId: AgentId, focusPrompt: string) => void;
  onQueueDraft: (reviewId: string, fingerprint: string) => void;
}> = ({ snapshot, busyAgentId, onRunAgent, onQueueDraft }) => {
  const [focusPrompt, setFocusPrompt] = useState('');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between border border-[#2B3038] bg-[#1B1E23] p-3">
        <input
          type="text"
          value={focusPrompt}
          onChange={(e) => setFocusPrompt(e.target.value)}
          placeholder="Optional focus brief for specialist agent review (e.g., check saved jobs before updating Career Plan)..."
          className="flex-1 px-3 py-1.5 bg-[#141619] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
        />
        <span className="text-[11.5px] text-[#7C8696] whitespace-nowrap px-1">
          Engine: {snapshot.aiStatus.configured ? snapshot.aiStatus.label : 'Local deterministic fallback'}
        </span>
      </div>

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
                        Last run {formatTimestamp(lastReview.createdAt)} ({lastReview.source === 'configured-ai' ? lastReview.providerLabel : 'local'})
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

      {/* Returned specialist review log */}
      <section className="space-y-2.5">
        <h2 className="ds-display text-[14px] font-semibold text-[#ECEFF4]">
          Session review outputs
        </h2>

        {snapshot.agentReviews.length === 0 ? (
          <div className="border border-[#2B3038] bg-[#1B1E23] px-4 py-7 text-center text-[12.5px] text-[#7C8696]">
            Select <span className="text-[#ECEFF4]">Run review</span> on any agent above to delegate a read-only inspection over your current records.
          </div>
        ) : (
          <div className="space-y-3">
            {snapshot.agentReviews.map((rev) => (
              <div key={rev.id} className="border border-[#2B3038] bg-[#1B1E23] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[13px] font-medium text-[#ECEFF4]">
                    {rev.agentName}
                    <span className="mx-2 text-[#7C8696] font-normal">·</span>
                    <span className="text-[11.5px] text-[#A6AFBC] font-normal">
                      {rev.providerLabel}
                    </span>
                  </div>
                  <span className="ds-mono text-[11px] text-[#7C8696]">
                    {formatTimestamp(rev.createdAt)} · {rev.correlationId}
                  </span>
                </div>

                <p className="text-[12.5px] text-[#ECEFF4]">{rev.summary}</p>

                <ul className="space-y-1 text-[12px] text-[#A6AFBC] list-disc pl-4">
                  {rev.observations.map((obs, idx) => (
                    <li key={idx}>{obs}</li>
                  ))}
                </ul>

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
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
