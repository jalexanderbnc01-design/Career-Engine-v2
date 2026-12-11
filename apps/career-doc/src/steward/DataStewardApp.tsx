import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckSquare,
  Download,
  FileText,
  LayoutGrid,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { renderArchitectureAuditMarkdown } from '../core/auditReportData';
import { getCareerEngineCore } from '../core/runtime';
import type {
  AgentId,
  CareerEngineStewardBridge,
  CoreSnapshot,
  Finding,
  StewardExportSnapshot,
  StewardViewId,
} from '../core/types';
import { AuditReportView } from './components/AuditReportView';
import { AgentsView, FindingsView } from './components/FindingsAndAgents';
import { GovernanceView, OperationsView } from './components/OperationsAndGovernance';
import { ApprovalsView, OverviewView } from './components/OverviewAndApprovals';
import { downloadTextFile, formatTimestamp } from './format';

export interface StewardControllerApi {
  openView: (view: StewardViewId) => void;
  runInspection: (trigger?: string) => void;
  getExportSnapshot: (kind?: 'audit' | 'operations') => StewardExportSnapshot;
  setActiveVisible: (visible: boolean) => void;
}

const NAV_ITEMS: Array<{
  id: StewardViewId;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'approvals', label: 'Approvals', icon: CheckSquare },
  { id: 'findings', label: 'Findings', icon: Search },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'operations', label: 'Operations', icon: Activity },
  { id: 'governance', label: 'Permissions & Core', icon: SlidersHorizontal },
  { id: 'audit', label: 'Architecture Audit', icon: FileText },
];

export const DataStewardApp: React.FC<{
  bridgeRef: React.MutableRefObject<CareerEngineStewardBridge>;
  controllerRef: React.MutableRefObject<StewardControllerApi | null>;
}> = ({ bridgeRef, controllerRef }) => {
  const core = getCareerEngineCore();
  const [snapshot, setSnapshot] = useState<CoreSnapshot>(() =>
    core.getSnapshot().booted ? core.getSnapshot() : core.boot(bridgeRef.current)
  );
  const [activeView, setActiveView] = useState<StewardViewId>('overview');
  const [opsSubTab, setOpsSubTab] = useState<'recovery' | 'tasks' | 'history' | undefined>(
    undefined
  );
  const [busyAgentId, setBusyAgentId] = useState<AgentId | null>(null);
  const [banner, setBanner] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(
    null
  );

  const flash = (kind: 'info' | 'success' | 'error', text: string) => {
    setBanner({ kind, text });
    bridgeRef.current.notifyToast?.(kind, text);
  };

  useEffect(() => {
    core.setBridge(bridgeRef.current);
    const unsub = core.subscribe((next) => setSnapshot(next));
    if (!core.getSnapshot().booted) {
      core.boot(bridgeRef.current);
    } else {
      setSnapshot(core.getSnapshot());
    }
    return unsub;
  }, [core, bridgeRef]);

  useEffect(() => {
    controllerRef.current = {
      openView: (view) => {
        if (view === 'operations') setOpsSubTab(undefined);
        setActiveView(view);
      },
      runInspection: (trigger) => {
        core.runInspection(trigger || 'Action Desk scan');
        flash('info', 'Read-only inspection complete.');
      },
      getExportSnapshot: (kind = 'operations') => {
        const s = core.getSnapshot();
        const markdown =
          kind === 'audit'
            ? renderArchitectureAuditMarkdown()
            : core.buildOperationsMarkdownReport();
        return {
          title: kind === 'audit' ? 'Career Engine Architecture Audit' : 'Data Steward Operations Summary',
          markdown,
          json: JSON.stringify(
            {
              generatedAt: new Date().toISOString(),
              counts: s.counts,
              findings: s.findings,
              pendingApprovals: s.proposals.filter((p) => p.status === 'pending'),
              recentHistory: s.history.slice(0, 30).map(({ rollbackSnapshot: _snap, ...rest }) => rest),
            },
            null,
            2
          ),
          pendingApprovals: s.counts.pendingApprovals,
          openFindings: s.counts.openFindings,
        };
      },
      setActiveVisible: (visible) => {
        if (visible) {
          core.setBridge(bridgeRef.current);
          core.runInspection('Opened Data Steward');
        }
      },
    };
    return () => {
      controllerRef.current = null;
    };
  }, [core, bridgeRef, controllerRef]);

  const handleRunInspection = () => {
    core.setBridge(bridgeRef.current);
    const next = core.runInspection('Manual inspection');
    flash(
      'info',
      `Inspected 7 domains: ${next.counts.openFindings} finding(s), ${next.counts.pendingApprovals} pending approval(s).`
    );
  };

  const handleQueueProposal = (findingId: string) => {
    const res = core.queueProposalFromFinding(findingId);
    flash(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setActiveView('approvals');
  };

  const handleDelegateFinding = async (finding: Finding) => {
    setBusyAgentId(finding.recommendedAgent);
    setActiveView('agents');
    try {
      const review = await core.delegateToAgent(
        finding.recommendedAgent,
        `Investigate finding: ${finding.title}`
      );
      flash(
        'info',
        `${review.agentName} completed review (${review.source === 'configured-ai' ? review.providerLabel : 'local fallback'}).`
      );
    } catch {
      flash('error', 'Specialist review could not finish.');
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleRunAgent = async (agentId: AgentId, focusPrompt: string) => {
    setBusyAgentId(agentId);
    try {
      const review = await core.delegateToAgent(agentId, focusPrompt);
      flash(
        'info',
        `${review.agentName} returned ${review.draftProposals.length} proposal draft(s).`
      );
    } catch {
      flash('error', 'Specialist review failed.');
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleExport = () => {
    if (activeView === 'audit') {
      downloadTextFile(
        'CAREER_ENGINE_ARCHITECTURE_AUDIT.md',
        renderArchitectureAuditMarkdown(),
        'text/markdown;charset=utf-8'
      );
      flash('success', 'Exported Architecture Audit Markdown.');
      return;
    }
    downloadTextFile(
      'DATA_STEWARD_OPERATIONS_SUMMARY.md',
      core.buildOperationsMarkdownReport(),
      'text/markdown;charset=utf-8'
    );
    flash('success', 'Exported Data Steward Operations Summary.');
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === activeView) || NAV_ITEMS[0];

  const navCount = (id: StewardViewId): { value: number; tone: string } | null => {
    if (id === 'approvals' && snapshot.counts.pendingApprovals > 0) {
      return { value: snapshot.counts.pendingApprovals, tone: 'text-[#D97706]' };
    }
    if (id === 'findings' && snapshot.counts.openFindings > 0) {
      return {
        value: snapshot.counts.openFindings,
        tone: snapshot.counts.highSeverityFindings > 0 ? 'text-[#EF4444]' : 'text-[#A6AFBC]',
      };
    }
    if (id === 'operations' && snapshot.counts.interruptedCheckpoints > 0) {
      return { value: snapshot.counts.interruptedCheckpoints, tone: 'text-[#EF4444]' };
    }
    return null;
  };

  return (
    <div className="ds-root w-full h-full flex flex-col overflow-hidden bg-[#141619] text-[#ECEFF4]">
      {/* Compact flat workspace header */}
      <header className="shrink-0 h-13 px-4 border-b border-[#2B3038] bg-[#171A1F] flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="ds-display text-[15px] font-semibold text-[#ECEFF4] whitespace-nowrap">
            Data Steward
          </h1>
          <span className="hidden md:inline text-[12px] text-[#7C8696] truncate">
            {activeNav.label} · Agents propose, executor runs approved writes
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline ds-mono text-[11px] text-[#7C8696] mr-1 whitespace-nowrap">
            Last scan {formatTimestamp(snapshot.lastInspectionAt)}
          </span>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={handleRunInspection}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Run inspection
          </button>
        </div>
      </header>

      {/* Interrupted checkpoint banner — rendered strictly when real checkpoints exist */}
      {snapshot.counts.interruptedCheckpoints > 0 && (
        <div className="shrink-0 px-4 py-2 bg-[#241618] border-b border-[#5B262B] flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="inline-flex items-center gap-2 text-[#FCA5A5]">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0" />
            <span>
              {snapshot.counts.interruptedCheckpoints} interrupted operation checkpoint(s) detected and paused for recovery.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpsSubTab('recovery');
              setActiveView('operations');
            }}
            className="text-[12px] font-medium text-[#ECEFF4] underline underline-offset-2 whitespace-nowrap cursor-pointer"
          >
            Open recovery
          </button>
        </div>
      )}

      {/* Body shell: fixed narrow sidebar + scrollable content */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <nav
          aria-label="Data Steward sections"
          className="shrink-0 md:w-[220px] border-b md:border-b-0 md:border-r border-[#2B3038] bg-[#171A1F] flex md:flex-col overflow-x-auto md:overflow-y-auto ds-scroll p-2 gap-0.5"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            const badge = navCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setOpsSubTab(undefined);
                  setActiveView(item.id);
                }}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 text-[12.5px] whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#22262C] text-[#ECEFF4] font-medium border border-[#2B3038]'
                    : 'text-[#A6AFBC] hover:text-[#ECEFF4] hover:bg-[#1C2026] border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 shrink-0 text-[#7C8696]" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge && <span className={`ds-mono text-[11px] font-medium ${badge.tone}`}>{badge.value}</span>}
              </button>
            );
          })}

          <div className="hidden md:block mt-auto pt-3 px-2.5 border-t border-[#2B3038] text-[11px] text-[#7C8696] space-y-1">
            <div>Core V2 runtime</div>
            <div className="ds-mono text-[#A6AFBC]">
              {snapshot.services.length} services · 7 domains
            </div>
            <div>Policy: Approve writes</div>
          </div>
        </nav>

        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto ds-scroll p-5">
          <div className="max-w-[1160px] mx-auto space-y-4">
            {banner && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2 border border-[#2B3038] bg-[#1B1E23] text-[12px]">
                <span
                  className={
                    banner.kind === 'error'
                      ? 'text-[#FCA5A5]'
                      : banner.kind === 'success'
                      ? 'text-[#10B981]'
                      : 'text-[#ECEFF4]'
                  }
                >
                  {banner.text}
                </span>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="text-[11px] text-[#7C8696] hover:text-[#ECEFF4] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {activeView === 'overview' && (
              <OverviewView
                snapshot={snapshot}
                onNavigate={setActiveView}
                onRunInspection={handleRunInspection}
              />
            )}

            {activeView === 'approvals' && (
              <ApprovalsView
                snapshot={snapshot}
                onApprove={(id, note) => {
                  const res = core.approveAndExecuteProposal(id, note);
                  flash(res.ok ? 'success' : 'error', res.message);
                }}
                onReject={(id, note) => {
                  const res = core.rejectProposal(id, note);
                  flash('info', res.message);
                }}
                onDefer={(id, note) => {
                  const res = core.deferProposal(id, note);
                  flash('info', res.message);
                }}
                onReopen={(id) => {
                  const res = core.reopenProposal(id);
                  flash('info', res.message);
                }}
                onNavigate={setActiveView}
              />
            )}

            {activeView === 'findings' && (
              <FindingsView
                snapshot={snapshot}
                busyAgentId={busyAgentId}
                onQueueProposal={handleQueueProposal}
                onDelegateFinding={handleDelegateFinding}
              />
            )}

            {activeView === 'agents' && (
              <AgentsView
                snapshot={snapshot}
                busyAgentId={busyAgentId}
                onRunAgent={handleRunAgent}
                onQueueDraft={(reviewId, fp) => {
                  const res = core.queueDraftFromAgentReview(reviewId, fp);
                  flash(res.ok ? 'success' : 'error', res.message);
                }}
              />
            )}

            {activeView === 'operations' && (
              <OperationsView
                key={opsSubTab || 'default'}
                snapshot={snapshot}
                initialSubTab={opsSubTab}
                onResumeCheckpoint={(id) => {
                  const res = core.resumeCheckpoint(id);
                  flash(res.ok ? 'success' : 'error', res.message);
                }}
                onRollbackCheckpoint={(id) => {
                  const res = core.rollbackCheckpoint(id);
                  flash(res.ok ? 'success' : 'error', res.message);
                }}
                onDismissCheckpoint={(id) => {
                  const res = core.dismissCheckpoint(id);
                  flash('info', res.message);
                }}
                onRollbackHistory={(id) => {
                  const res = core.rollbackExecution(id);
                  flash(res.ok ? 'success' : 'error', res.message);
                }}
                onClearFinishedTasks={() => {
                  core.clearFinishedTasks();
                  flash('info', 'Cleared finished tasks from queue.');
                }}
              />
            )}

            {activeView === 'governance' && (
              <GovernanceView
                snapshot={snapshot}
                onSetPermission={(domain, scope, mode) => {
                  core.setPermissionRule(domain, scope, mode);
                  flash('info', `Updated ${domain} ${scope} policy to ${mode}.`);
                }}
                onResetPermissions={() => {
                  core.resetPermissionDefaults();
                  flash('success', 'Permissions reset to safe defaults.');
                }}
                onClearErrors={() => {
                  core.clearErrors();
                  flash('info', 'Error journal cleared.');
                }}
                onNavigateTab={bridgeRef.current.navigateTab}
              />
            )}

            {activeView === 'audit' && <AuditReportView />}
          </div>
        </main>
      </div>
    </div>
  );
};
