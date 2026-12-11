import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Check,
  Download,
  ExternalLink,
  FolderCheck,
  Plus,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { CAREER_PATH_BRANCHES, COMPARE_FIELDS, STATUS_LABELS } from '../constants';
import {
  formatMoney,
  getActiveRoute,
  getComparisonRoutes,
  getFilteredNodes,
  getFinancialRecord,
  getRouteNotesForTab,
  getRouteStats,
  getScopeRoutes,
  gradeCode,
  isKnowledgeRelevant,
  nodeById,
  parseMdSections,
  resolveRoute,
  routeNodeLabel,
  safeColor,
} from '../storage';
import type {
  CareerPlanContextData,
  CareerPlanState,
  CareerPlanTab,
  CareerRoute,
  FinanceRecord,
  JobRouteMap,
  PlanNode,
  RouteNote,
  SharedJobOption,
} from '../types';

interface SecondaryViewsProps {
  state: CareerPlanState;
  context: CareerPlanContextData;
  jobMap: JobRouteMap;
  knowledgeQuery: string;
  selectedMdIndex: number | null;
  onKnowledgeQueryChange: (q: string) => void;
  onSelectMdIndex: (idx: number | null) => void;
  onImportMarkdown: (content: string) => void;
  onExportMarkdown: () => void;
  onSetTab: (tab: CareerPlanTab) => void;
  onSelectNode: (nodeId: string) => void;
  onToggleNodeTask: (nodeId: string, taskIdx: number, done: boolean) => void;
  onSyncTask: (
    taskId: string,
    text: string,
    contextLabel: string,
    done: boolean,
    onMarked: () => void
  ) => void;
  onOpenRouteInPlanner: (routeId: string) => void;
  onInspectRouteNote: (routeId: string, noteId: string) => void;
  onAddNoteToRoute: (routeId: string) => void;
  onUpdateNote: (routeId: string, noteId: string, patch: Partial<RouteNote>) => void;
  onUpdateComparison: (routeId: string, field: string, value: string) => void;
  onUpdateFinance: (field: keyof FinanceRecord, value: number | null) => void;
  onAssignJobToRoute: (job: SharedJobOption, routeId: string, assigned: boolean) => void;
  onAddGapToRouteNote: (gapText: string) => void;
  onOpenShellTab: (tabId: string) => void;
  onOpenInterviewForJob: (job: {
    id: string;
    company: string;
    position: string;
    location: string;
    description: string;
    source: string;
  }) => void;
}

const cardCls = 'bg-[#1b1e23] border border-[#2b3038] rounded-[4px] p-4';
const btnCls =
  'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] bg-[#22262c] hover:bg-[#2a3038] border border-[#323844] rounded-[3px] text-[#dce2eb] whitespace-nowrap cursor-pointer disabled:opacity-40';

const statusTone: Record<PlanNode['status'], string> = {
  done: 'text-[#34d399]',
  current: 'text-[#10b981] font-semibold',
  foundation: 'text-[#60a5fa]',
  planned: 'text-[#8e98a7]',
  blocked: 'text-rose-300',
};

export const SecondaryViews: React.FC<SecondaryViewsProps> = ({
  state,
  context,
  jobMap,
  knowledgeQuery,
  selectedMdIndex,
  onKnowledgeQueryChange,
  onSelectMdIndex,
  onImportMarkdown,
  onExportMarkdown,
  onSetTab,
  onSelectNode,
  onToggleNodeTask,
  onSyncTask,
  onOpenRouteInPlanner,
  onInspectRouteNote,
  onAddNoteToRoute,
  onUpdateNote,
  onUpdateComparison,
  onUpdateFinance,
  onAssignJobToRoute,
  onAddGapToRouteNote,
  onOpenShellTab,
  onOpenInterviewForJob,
}) => {
  const mdFileRef = useRef<HTMLInputElement | null>(null);
  const [selectedJobToAssign, setSelectedJobToAssign] = useState('');
  const [skillFilter, setSkillFilter] = useState<'all' | 'verified'>('all');

  const activeRoute = useMemo(() => getActiveRoute(state), [state]);
  const scopedRoutes = useMemo(() => getScopeRoutes(state), [state]);
  const compRoutes = useMemo(() => getComparisonRoutes(state), [state]);
  const filteredNodes = useMemo(() => getFilteredNodes(state), [state]);
  const connectedNotes = useMemo(() => getRouteNotesForTab(state, state.tab), [state]);
  const mdSections = useMemo(() => parseMdSections(state.md), [state.md]);

  const renderHeading = (title: string, subtitle: string, rightSlot?: React.ReactNode) => (
    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#272c35]">
      <div>
        <h1 className="cp-display text-[19px] font-semibold text-[#eceff4] tracking-[-0.01em]">
          {title}
        </h1>
        <p className="text-[12.5px] text-[#96a0ae] mt-0.5">{subtitle}</p>
      </div>
      {rightSlot}
    </div>
  );

  const renderNodeCard = (node: PlanNode) => {
    const done = node.tasks.filter((t) => t.done).length;
    const total = node.tasks.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const evCount = (node.evidenceLinks?.length || 0) + (node.evidence.trim() ? 1 : 0);
    return (
      <article
        key={node.id}
        className={`${cardCls} flex flex-col justify-between gap-2.5 hover:border-[#404958] transition-colors`}
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 cp-mono text-[10px]">
            <span className="text-[#848e9d]">
              {gradeCode(node.level)} · {node.type.toUpperCase()}
            </span>
            <span className={statusTone[node.status]}>{STATUS_LABELS[node.status]}</span>
          </div>
          <h3 className="cp-display text-[14px] font-semibold text-[#eceff4] leading-snug">
            {node.title}
          </h3>
          {node.sub && <p className="text-[11.5px] text-[#96a0ae]">{node.sub}</p>}
          {node.duration && (
            <p className="cp-mono text-[10px] text-[#7f8a9a]">Timeline: {node.duration}</p>
          )}
        </div>

        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between text-[10.5px] cp-mono text-[#9aa4b2] mb-1">
              <span>
                {done}/{total} criteria
              </span>
              <span>{evCount > 0 ? `${evCount} evidence` : 'No evidence'}</span>
            </div>
            <div className="h-1 bg-[#252a33] rounded-[2px] overflow-hidden">
              <div className="h-full bg-[#10b981]" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => onSelectNode(node.id)} className={btnCls}>
              Inspect block <ArrowUpRight className="w-3 h-3" />
            </button>
            {node.tasks.some((t) => !t.done) && (
              <button
                type="button"
                onClick={() => {
                  const idx = node.tasks.findIndex((t) => !t.done);
                  if (idx < 0) return;
                  const t = node.tasks[idx];
                  onSyncTask(
                    t.syncedId || `node-${node.id}-${idx}`,
                    t.text,
                    `${gradeCode(node.level)} · ${node.title}`,
                    t.done,
                    () => undefined
                  );
                }}
                className="text-[10.5px] text-[#8f99a8] hover:text-[#34d399] inline-flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3 h-3" />
                Sync next
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  const renderOverview = () => {
    const scopeIds = new Set(scopedRoutes.map((r) => r.id));
    const assignedJobs = Object.values(jobMap).filter((j) =>
      j.routeIds.some((rid) => scopeIds.has(rid))
    );
    const verifiedCount = context.snapshot.skills.filter((s) => s.verified).length;
    const shownSkills =
      skillFilter === 'verified'
        ? context.snapshot.skills.filter((s) => s.verified)
        : context.snapshot.skills;

    return (
      <div className="space-y-5">
        {renderHeading(
          'Route execution overview',
          'Requirements derive live from connected progression blocks, shared planning note checklists, and Career Engine records.',
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSetTab('Progression matrix')}
              className={btnCls}
            >
              Open matrix <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSetTab('Route planner')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-medium bg-[#2563eb] hover:bg-[#1d4ed8] rounded-[3px] text-white whitespace-nowrap cursor-pointer"
            >
              Route planner <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Scoped Route Cards */}
        {scopedRoutes.length === 0 ? (
          <div className={cardCls}>
            <p className="text-[12.5px] text-[#96a0ae]">
              No routes in the current scope. Choose a route in the Active Route bar or switch to Compare / All data.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {scopedRoutes.map((route) => {
              const stats = getRouteStats(state, route);
              const blocks = resolveRoute(state, route);
              const positions = route.waypoints
                .map((id) => nodeById(state.nodes, id))
                .filter((n): n is PlanNode => Boolean(n && n.type === 'position'));
              const col = safeColor(route.color);
              const evCount = blocks.reduce(
                (sum, b) => sum + (b.evidenceLinks?.length || 0) + (b.evidence.trim() ? 1 : 0),
                0
              );

              return (
                <article
                  key={route.id}
                  className="bg-[#1b1e23] border border-[#2b3038] rounded-[4px] p-4 space-y-3.5"
                  style={{ borderTopWidth: '3px', borderTopColor: col }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h2 className="cp-display text-[16px] font-semibold text-[#eceff4]">
                          {route.name}
                        </h2>
                        <span className="cp-mono text-[10px] uppercase tracking-[0.06em] text-[#9aa4b2]">
                          {route.status} · {route.priority}
                          {route.duration ? ` · ${route.duration}` : ''}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[#a6afbc] mt-1">
                        {route.objective || 'No route objective recorded yet.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={route.locked}
                        onClick={() => onAddNoteToRoute(route.id)}
                        className={btnCls}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Note
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenRouteInPlanner(route.id)}
                        className={btnCls}
                      >
                        Edit route <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Key Flat Metric Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {[
                      { label: 'Stages', val: String(stats.stages) },
                      { label: 'Assessments', val: String(stats.assessments) },
                      { label: 'Development', val: String(stats.development) },
                      { label: 'Criteria', val: `${stats.done}/${stats.total}` },
                      { label: 'Evidence refs', val: String(evCount) },
                    ].map((m) => (
                      <div
                        key={m.label}
                        className="bg-[#16191e] border border-[#272c35] rounded-[3px] px-3 py-2"
                      >
                        <div className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#7f8a9a]">
                          {m.label}
                        </div>
                        <div className="cp-mono text-[17px] font-semibold text-[#eceff4] mt-0.5">
                          {m.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Progress Track */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-[#96a0ae]">Overall milestone completion</span>
                      <span className="cp-mono text-[#eceff4] font-medium">{stats.pct}%</span>
                    </div>
                    <div className="h-1.5 bg-[#252a33] rounded-[2px] overflow-hidden">
                      <div
                        className="h-full transition-all"
                        style={{ width: `${stats.pct}%`, backgroundColor: col }}
                      />
                    </div>
                  </div>

                  {/* Clickable Waypoint Sequence */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    {positions.length === 0 ? (
                      <span className="text-[#7c8696]">No position stages linked yet.</span>
                    ) : (
                      positions.map((pos, idx) => (
                        <React.Fragment key={pos.id}>
                          <button
                            type="button"
                            onClick={() => onSelectNode(pos.id)}
                            className={`px-2 py-0.5 rounded-[2px] border text-left cursor-pointer ${
                              pos.status === 'current'
                                ? 'bg-[#152b24] border-[#10b981] text-[#ecfdf5]'
                                : pos.status === 'done'
                                ? 'bg-[#182521] border-[#2c5b4a] text-[#d1fae5]'
                                : 'bg-[#20242b] border-[#313844] text-[#d5dce6] hover:border-[#535e70]'
                            }`}
                          >
                            <span className="cp-mono text-[10px] mr-1 opacity-75">
                              {gradeCode(pos.level)}
                            </span>
                            {pos.title}
                          </button>
                          {idx < positions.length - 1 && (
                            <span className="text-[#697485]" aria-hidden="true">
                              →
                            </span>
                          )}
                        </React.Fragment>
                      ))
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#272c35] text-[12px]">
                    <div>
                      <span className="text-[#7f8a9a] font-medium">Next recorded criterion: </span>
                      <span className="text-[#e2e7ef]">{stats.next}</span>
                    </div>
                    <div>
                      <span className="text-[#7f8a9a] font-medium">Recorded risks: </span>
                      <span className="text-[#b6bfcc]">{route.risks || 'Not recorded'}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Two-Column Live Career Engine Connections */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Skills Graph + Interview Workspace Gap Signals */}
          <section className={`${cardCls} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="cp-display text-[14px] font-semibold text-[#eceff4]">
                  Skills &amp; Interview readiness feed
                </h2>
                <p className="text-[11px] text-[#8d98a8]">
                  Live read from Skills Graph ({context.snapshot.skills.length} tracked, {verifiedCount}{' '}
                  verified) and Interview Workspace ({context.interviewSessionCount} session
                  {context.interviewSessionCount === 1 ? '' : 's'}
                  {context.interviewAvgPrepPct !== null ? ` · ${context.interviewAvgPrepPct}% avg prep` : ''}).
                </p>
              </div>
              <div className="flex items-center gap-1 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setSkillFilter('all')}
                  className={`px-2 py-0.5 rounded-[2px] cursor-pointer ${
                    skillFilter === 'all' ? 'bg-[#2a313c] text-white' : 'text-[#848e9d] hover:text-white'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSkillFilter('verified')}
                  className={`px-2 py-0.5 rounded-[2px] cursor-pointer ${
                    skillFilter === 'verified' ? 'bg-[#173026] text-[#34d399]' : 'text-[#848e9d] hover:text-white'
                  }`}
                >
                  Verified
                </button>
              </div>
            </div>

            <div>
              <div className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#7f8a9a] mb-1.5">
                Tracked skills
              </div>
              {shownSkills.length === 0 ? (
                <p className="text-[11.5px] text-[#7c8696]">
                  No skills recorded in this filter yet. Add verified competencies in Skills or Profile.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {shownSkills.slice(0, 18).map((sk) => (
                    <span
                      key={sk.name}
                      className={`px-2 py-0.5 text-[11px] rounded-[2px] border ${
                        sk.verified
                          ? 'bg-[#162721] border-[#2b5848] text-[#d1fae5]'
                          : 'bg-[#20242b] border-[#2f3641] text-[#c5cedb]'
                      }`}
                    >
                      {sk.name}
                    </span>
                  ))}
                  {shownSkills.length > 18 && (
                    <span className="cp-mono text-[10.5px] text-[#7f8a9a] self-center">
                      +{shownSkills.length - 18} more
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2.5 border-t border-[#272c35]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#7f8a9a] inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-400" />
                  Open Interview Workspace gaps &amp; signals ({context.interviewGaps.length})
                </span>
                <button
                  type="button"
                  onClick={() => onOpenShellTab('interview')}
                  className="text-[10.5px] text-[#8f99a8] hover:text-white inline-flex items-center gap-0.5 cursor-pointer"
                >
                  Interview <ExternalLink className="w-2.5 h-2.5" />
                </button>
              </div>
              {context.interviewGaps.length === 0 ? (
                <p className="text-[11.5px] text-[#7c8696]">
                  No gaps or concerns flagged in Interview Workspace sessions yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {context.interviewGaps.slice(0, 8).map((gap) => (
                    <div
                      key={gap.id}
                      className="flex items-start justify-between gap-2 px-2.5 py-1.5 bg-[#16191e] border border-[#272c35] rounded-[3px] text-[11.5px]"
                    >
                      <div className="min-w-0">
                        <div className="text-[#dce2eb] leading-snug">{gap.text}</div>
                        <div className="cp-mono text-[9.5px] text-[#7c8696] uppercase mt-0.5">
                          {gap.kind} · {gap.position} — {gap.company}
                        </div>
                      </div>
                      {activeRoute && !activeRoute.locked && (
                        <button
                          type="button"
                          onClick={() => onAddGapToRouteNote(`${gap.text} (${gap.company})`)}
                          className="text-[10px] px-1.5 py-0.5 bg-[#22262c] hover:bg-[#2b313a] border border-[#323844] rounded-[2px] text-[#cfd6e0] shrink-0 cursor-pointer"
                        >
                          + Task
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => onOpenShellTab('skills')} className={btnCls}>
                Open Skills Graph <ArrowUpRight className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => onOpenShellTab('profile')} className={btnCls}>
                <FolderCheck className="w-3 h-3 text-[#34d399]" />
                Evidence pool: {context.evidenceOptions.length} records
              </button>
            </div>
          </section>

          {/* Assigned Columbus Jobs, Opportunities & Applications */}
          <section className={`${cardCls} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="cp-display text-[14px] font-semibold text-[#eceff4]">
                  Assigned jobs &amp; applications
                </h2>
                <p className="text-[11px] text-[#8d98a8]">
                  Link Columbus Jobs, Main UI Opportunities, or Applications directly to routes without duplicating records.
                </p>
              </div>
              <Briefcase className="w-4 h-4 text-[#7f8a9a] shrink-0" />
            </div>

            {activeRoute && (
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedJobToAssign}
                  onChange={(e) => setSelectedJobToAssign(e.target.value)}
                  aria-label="Choose opportunity or application"
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-[11.5px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4]"
                >
                  <option value="">
                    {context.jobs.length
                      ? `Assign a saved job or application to ${activeRoute.name}…`
                      : 'No saved opportunities or applications yet'}
                  </option>
                  {context.jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.position} — {job.company} ({job.source})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedJobToAssign}
                  onClick={() => {
                    const found = context.jobs.find((j) => j.id === selectedJobToAssign);
                    if (!found) return;
                    onAssignJobToRoute(found, activeRoute.id, true);
                    setSelectedJobToAssign('');
                  }}
                  className={btnCls}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Assign
                </button>
              </div>
            )}

            {assignedJobs.length === 0 ? (
              <div className="p-3 bg-[#16191e] border border-[#272c35] rounded-[3px] text-[11.5px] text-[#848e9d]">
                No jobs or applications are tagged to the selected route scope yet. Assign one above or use the <strong className="text-[#cfd6e0]">Assign to route</strong> selector inside Columbus Jobs, Opportunities, or Applications.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {assignedJobs.map((job) => (
                  <div
                    key={job.jobId}
                    className="flex items-start justify-between gap-2 px-2.5 py-2 bg-[#16191e] border border-[#272c35] rounded-[3px]"
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-[#eceff4] truncate">
                        {job.position} — {job.company}
                      </div>
                      <div className="cp-mono text-[9.5px] text-[#838d9c] mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span className="uppercase">{job.source}</span>
                        <span>· {job.status}</span>
                        {job.location ? <span>· {job.location}</span> : null}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {job.routeIds.map((rid) => {
                          const rt = state.routes.find((r) => r.id === rid);
                          if (!rt) return null;
                          return (
                            <span
                              key={rid}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] bg-[#20242b] border border-[#313844] rounded-[2px] text-[#cfd6e0]"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-[1px]"
                                style={{ backgroundColor: safeColor(rt.color) }}
                              />
                              {rt.name}
                              <button
                                type="button"
                                title="Unassign from route"
                                onClick={() =>
                                  onAssignJobToRoute(
                                    {
                                      id: job.jobId,
                                      company: job.company,
                                      position: job.position,
                                      location: job.location,
                                      status: job.status,
                                      description: job.description || '',
                                      source: job.source,
                                    },
                                    rid,
                                    false
                                  )
                                }
                                className="text-[#7c8696] hover:text-rose-300 cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInterviewForJob({
                          id: job.jobId,
                          company: job.company,
                          position: job.position,
                          location: job.location,
                          description: job.description || '',
                          source: job.source,
                        })
                      }
                      className="px-2 py-1 text-[10.5px] bg-[#182521] hover:bg-[#1e312b] border border-[#2c5b4a] rounded-[2px] text-[#d1fae5] shrink-0 cursor-pointer"
                    >
                      Prep
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => onOpenShellTab('jobs')} className={btnCls}>
                Columbus Jobs <ArrowUpRight className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => onOpenShellTab('mainUi')} className={btnCls}>
                Main UI Workspace <ArrowUpRight className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => onOpenShellTab('careerDoc')} className={btnCls}>
                Career Doc <ArrowUpRight className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => onOpenShellTab('tasks')} className={btnCls}>
                Tasks <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  };

  const renderComparison = () => (
    <div className="space-y-4">
      {renderHeading(
        'Compare career routes',
        'Compare your own assumptions and recorded completion side by side. No fabricated scores or automatic rankings.',
        <button type="button" onClick={() => onSetTab('Route planner')} className={btnCls}>
          <ArrowLeft className="w-3.5 h-3.5" />
          Route planner
        </button>
      )}
      {compRoutes.length === 0 ? (
        <div className={cardCls}>
          <p className="text-[12.5px] text-[#96a0ae]">
            Select at least one route under Route filters → Compare selection.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-[#2b3038] rounded-[4px] bg-[#1b1e23]">
          <table className="w-full border-collapse text-left text-[12px] min-w-[680px]">
            <thead>
              <tr className="bg-[#16191e] border-b border-[#2b3038]">
                <th className="p-3 w-48 cp-mono text-[10px] uppercase tracking-[0.07em] text-[#9aa4b2] border-r border-[#272c35]">
                  Criteria
                </th>
                {compRoutes.map((r) => (
                  <th
                    key={r.id}
                    className="p-3 min-w-[210px] font-semibold text-[#eceff4] border-r last:border-r-0 border-[#272c35]"
                    style={{ borderTop: `3px solid ${safeColor(r.color)}` }}
                  >
                    <div>{r.name}</div>
                    <div className="cp-mono text-[10px] font-normal text-[#848e9d] mt-0.5">
                      {r.status} · {r.priority}
                      {r.locked ? ' · locked' : ''}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-[#272c35]">
                <th className="p-3 text-[11.5px] font-medium text-[#b5becb] bg-[#171a1f] border-r border-[#272c35]">
                  Route sequence
                </th>
                {compRoutes.map((r) => (
                  <td
                    key={r.id}
                    className="p-3 text-[11.5px] text-[#cfd6e0] border-r last:border-r-0 border-[#272c35]"
                  >
                    {r.waypoints.length
                      ? r.waypoints.map((id) => routeNodeLabel(state.nodes, id)).join(' → ')
                      : 'No stages linked'}
                  </td>
                ))}
              </tr>
              <tr className="border-b border-[#272c35]">
                <th className="p-3 text-[11.5px] font-medium text-[#b5becb] bg-[#171a1f] border-r border-[#272c35]">
                  Recorded progress
                </th>
                {compRoutes.map((r) => {
                  const st = getRouteStats(state, r);
                  return (
                    <td
                      key={r.id}
                      className="p-3 cp-mono text-[11.5px] text-[#34d399] border-r last:border-r-0 border-[#272c35]"
                    >
                      {st.done}/{st.total} criteria{st.total ? ` · ${st.pct}%` : ''}
                    </td>
                  );
                })}
              </tr>
              {COMPARE_FIELDS.map((field) => (
                <tr key={field} className="border-b last:border-b-0 border-[#272c35]">
                  <th className="p-3 align-top text-[11.5px] font-medium text-[#b5becb] bg-[#171a1f] border-r border-[#272c35]">
                    {field}
                  </th>
                  {compRoutes.map((r) => (
                    <td
                      key={r.id}
                      className="p-2 align-top border-r last:border-r-0 border-[#272c35]"
                    >
                      <textarea
                        rows={2}
                        disabled={r.locked}
                        aria-label={`${field} — ${r.name}`}
                        value={r.comparison[field] || ''}
                        placeholder="Not evaluated"
                        onChange={(e) => onUpdateComparison(r.id, field, e.target.value)}
                        className="w-full px-2 py-1.5 text-[11.5px] bg-[#22262c] border border-[#2f3642] rounded-[3px] text-[#e6ebf2] placeholder-[#646e7d] focus:outline-none focus:border-[#3b82f6] disabled:opacity-50"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderCareerPaths = () => {
    if (state.routeScope !== 'all') {
      return (
        <div className="space-y-4">
          {renderHeading(
            'Selected career paths',
            'Ordered waypoints in the active or compared routes. Switch scope to All data to view converging discipline tracks.'
          )}
          <div className="space-y-3">
            {scopedRoutes.map((r) => (
              <article
                key={r.id}
                className={cardCls}
                style={{ borderLeft: `3px solid ${safeColor(r.color)}` }}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="cp-display text-[15px] font-semibold text-[#eceff4]">{r.name}</h3>
                  <button
                    type="button"
                    onClick={() => onOpenRouteInPlanner(r.id)}
                    className={btnCls}
                  >
                    Open in planner <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-[12px] text-[#9aa4b2] mb-3">{r.objective}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {r.waypoints.map((id, idx) => {
                    const node = nodeById(state.nodes, id);
                    if (!node) return null;
                    return (
                      <React.Fragment key={id}>
                        <button
                          type="button"
                          onClick={() => onSelectNode(node.id)}
                          className={btnCls}
                        >
                          <span className="cp-mono text-[10px] text-[#848e9d]">
                            {gradeCode(node.level)}
                          </span>
                          {node.title}
                        </button>
                        {idx < r.waypoints.length - 1 && (
                          <span className="text-[#6c7685]">→</span>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {renderHeading(
          'Converging career paths',
          'Parallel discipline tracks from foundation through specialized practice, converging into independent work and business ownership (L08–L12).'
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          {CAREER_PATH_BRANCHES.map((branch) => (
            <article key={branch.track} className={`${cardCls} flex flex-col gap-3`}>
              <div>
                <div className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#34d399]">
                  {branch.track} track
                </div>
                <h3 className="cp-display text-[15px] font-semibold text-[#eceff4] mt-0.5">
                  {branch.title}
                </h3>
                <p className="text-[12px] text-[#9aa4b2] mt-1 leading-relaxed">{branch.summary}</p>
              </div>
              <ul className="space-y-1 text-[11.5px] text-[#c8d0dc] border-y border-[#272c35] py-2.5">
                {branch.focusAreas.map((area) => (
                  <li key={area} className="flex items-center gap-2">
                    <span className="w-1 h-1 bg-[#10b981] shrink-0" />
                    {area}
                  </li>
                ))}
              </ul>
              <div className="space-y-1">
                {branch.stages.map((id) => {
                  const node = nodeById(state.nodes, id);
                  if (!node) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectNode(node.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11.5px] bg-[#16191e] hover:bg-[#22262c] border border-[#272c35] rounded-[3px] text-[#dce2eb] cursor-pointer"
                    >
                      <span className="truncate">
                        <span className="cp-mono text-[10px] text-[#848e9d] mr-1.5">
                          {gradeCode(node.level)}
                        </span>
                        {node.title}
                      </span>
                      <ArrowUpRight className="w-3 h-3 text-[#7c8696] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
        <div className="bg-[#16191e] border border-[#2b3038] rounded-[4px] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#848e9d]">
              Convergence horizon
            </div>
            <div className="cp-display text-[14px] font-semibold text-[#eceff4] mt-0.5">
              L08 Independent design professional → L09 Business founder → L10–L12 Sustainable ownership
            </div>
          </div>
          <button type="button" onClick={() => onSetTab('Business')} className={btnCls}>
            Review business stages <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const renderMilestones = () => {
    const positions = filteredNodes
      .filter((n) => n.type === 'position')
      .sort((a, b) => a.level - b.level);
    return (
      <div className="space-y-4">
        {renderHeading(
          'Milestones & advancement criteria',
          'Check off verified requirements or sync individual items straight into Career Engine workspace Tasks.'
        )}
        {positions.length === 0 ? (
          <div className={cardCls}>
            <p className="text-[12px] text-[#96a0ae]">
              No position stages match the current route scope and completion filter.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {positions.map((pos) => {
              const done = pos.tasks.filter((t) => t.done).length;
              return (
                <article key={pos.id} className={`${cardCls} space-y-2.5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="cp-mono text-[10.5px] text-[#34d399] mr-2">
                        {gradeCode(pos.level)}
                      </span>
                      <strong className="cp-display text-[14px] text-[#eceff4]">{pos.title}</strong>
                      <span className="text-[11.5px] text-[#8d98a8] ml-2">
                        ({done}/{pos.tasks.length})
                      </span>
                    </div>
                    <button type="button" onClick={() => onSelectNode(pos.id)} className={btnCls}>
                      Inspect <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {pos.tasks.map((task, idx) => (
                      <div
                        key={`${pos.id}-m-${idx}`}
                        className="flex items-center gap-2 px-2.5 py-1.5 bg-[#16191e] border border-[#272c35] rounded-[3px] text-[12px]"
                      >
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={(e) => onToggleNodeTask(pos.id, idx, e.target.checked)}
                          className="accent-[#10b981]"
                        />
                        <span
                          className={`flex-1 ${
                            task.done ? 'line-through text-[#7c8696]' : 'text-[#dce2eb]'
                          }`}
                        >
                          {task.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const syncId = task.syncedId || `node-${pos.id}-${idx}`;
                            onSyncTask(
                              syncId,
                              task.text,
                              `${gradeCode(pos.level)} · ${pos.title}`,
                              task.done,
                              () => undefined
                            );
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] rounded-[2px] border cursor-pointer ${
                            task.syncedId
                              ? 'bg-[#162721] border-[#2c5b4a] text-[#34d399]'
                              : 'bg-[#22262c] border-[#323844] text-[#a6afbc] hover:text-white'
                          }`}
                        >
                          {task.syncedId ? (
                            <>
                              <Check className="w-3 h-3" /> Synced
                            </>
                          ) : (
                            <>
                              <Send className="w-3 h-3" /> Sync task
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderNodeGridView = (
    title: string,
    subtitle: string,
    nodes: PlanNode[],
    emptyText: string
  ) => (
    <div className="space-y-4">
      {renderHeading(title, subtitle)}
      {nodes.length === 0 ? (
        <div className={cardCls}>
          <p className="text-[12.5px] text-[#96a0ae]">{emptyText}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {nodes.map(renderNodeCard)}
        </div>
      )}
    </div>
  );

  const renderFinancial = () => {
    const { record, routeScoped } = getFinancialRecord(state);
    const spend = Number(record.living || 0) + Number(record.operating || 0);
    const net = Number(record.revenue || 0) - Number(record.operating || 0);
    const runway = spend > 0 && record.savings !== null ? record.savings / spend : null;

    const fields: Array<{ key: keyof FinanceRecord; label: string }> = [
      { key: 'savings', label: 'Available savings ($)' },
      { key: 'living', label: 'Monthly living expenses ($)' },
      { key: 'operating', label: 'Monthly business operating expenses ($)' },
      { key: 'revenue', label: 'Monthly business revenue ($)' },
    ];

    return (
      <div className="space-y-4">
        {renderHeading(
          'Financial readiness',
          'Enter your own figures. This is a transparent planning calculator — not a forecast or financial recommendation.'
        )}
        <div className="px-3 py-2 bg-[#16191e] border border-[#2b3038] rounded-[3px] text-[11.5px] text-[#9aa4b2]">
          {routeScoped
            ? `Editing route-specific figures for ${routeScoped.name}. Blank means not entered; calculations treat missing expenses or revenue as zero. Excluded from employer-safe exports.`
            : 'Editing shared financial baseline (All data / Compare scope). Switch scope to Active route to store per-route inputs.'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {fields.map(({ key, label }) => (
            <div key={key} className={cardCls}>
              <label className="block text-[11px] font-medium text-[#9aa4b2] mb-2">{label}</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={record[key] ?? ''}
                placeholder="Not entered"
                onChange={(e) => {
                  const raw = e.target.value;
                  onUpdateFinance(key, raw === '' ? null : Math.max(0, Number(raw) || 0));
                }}
                className="w-full px-2.5 py-2 cp-mono text-[13px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4] placeholder-[#667080] focus:outline-none focus:border-[#3b82f6]"
              />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className={cardCls}>
            <div className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#848e9d]">
              Cash runway (no income)
            </div>
            <div className="cp-mono text-[24px] font-semibold text-[#eceff4] mt-2">
              {runway === null ? 'Enter expenses' : `${runway.toFixed(1)} months`}
            </div>
          </div>
          <div className={cardCls}>
            <div className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#848e9d]">
              Business income after operating costs
            </div>
            <div
              className={`cp-mono text-[24px] font-semibold mt-2 ${
                net > 0 ? 'text-[#34d399]' : net < 0 ? 'text-rose-300' : 'text-[#eceff4]'
              }`}
            >
              {formatMoney(net)}
            </div>
          </div>
          <div className={cardCls}>
            <div className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#848e9d]">
              Monthly combined spending
            </div>
            <div className="cp-mono text-[24px] font-semibold text-[#eceff4] mt-2">
              {formatMoney(spend)}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderKnowledge = () => {
    const q = knowledgeQuery.trim().toLowerCase();
    const matches = mdSections
      .filter((sec) => !q || sec.text.toLowerCase().includes(q) || sec.title.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(isKnowledgeRelevant(state, b.title)) - Number(isKnowledgeRelevant(state, a.title))
      );
    const activeSection =
      selectedMdIndex !== null ? mdSections.find((s) => s.index === selectedMdIndex) : undefined;

    return (
      <div className="space-y-4">
        {renderHeading(
          'Career knowledge base',
          'Shared private strategy guide (2026 Job Problem). Sections cited by the active route sort to the top automatically.',
          <span className="cp-mono text-[10px] uppercase tracking-[0.07em] text-[#8d98a8] border border-[#2f3641] px-2 py-1 rounded-[2px]">
            Private strategy document
          </span>
        )}
        <div className={`${cardCls} flex flex-wrap items-center gap-2`}>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#7c8696] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={knowledgeQuery}
              onChange={(e) => onKnowledgeQueryChange(e.target.value)}
              placeholder="Search sections or keywords…"
              className="w-full pl-8 pr-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4] placeholder-[#6c7685]"
            />
          </div>
          <input
            ref={mdFileRef}
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                const text = await file.text();
                onImportMarkdown(text);
              }
              e.target.value = '';
            }}
          />
          <button type="button" onClick={() => mdFileRef.current?.click()} className={btnCls}>
            <Upload className="w-3.5 h-3.5" />
            Import Markdown
          </button>
          <button type="button" onClick={onExportMarkdown} className={btnCls}>
            <Download className="w-3.5 h-3.5" />
            Export Markdown
          </button>
        </div>

        {activeSection && (
          <section className="bg-[#16191e] border border-[#323a46] rounded-[4px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#272c35]">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-[#34d399] shrink-0" />
                <h2 className="cp-display text-[14.5px] font-semibold text-[#eceff4] truncate">
                  {activeSection.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onSelectMdIndex(null)}
                className={btnCls}
              >
                <X className="w-3 h-3" />
                Close reader
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-[#d3dae4] max-h-[420px] overflow-y-auto">
              {activeSection.text}
            </pre>
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {matches.map((sec) => {
            const relevant = isKnowledgeRelevant(state, sec.title);
            const selected = selectedMdIndex === sec.index;
            return (
              <article
                key={sec.index}
                className={`${cardCls} flex flex-col justify-between gap-2.5 ${
                  selected ? 'border-[#10b981]' : ''
                }`}
              >
                <div>
                  <div
                    className={`cp-mono text-[9.5px] uppercase tracking-[0.07em] ${
                      relevant ? 'text-[#34d399]' : 'text-[#7f8a9a]'
                    }`}
                  >
                    {relevant ? 'Route reference' : 'Guide section'}
                  </div>
                  <h3 className="cp-display text-[13.5px] font-semibold text-[#eceff4] mt-1 leading-snug">
                    {sec.title}
                  </h3>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectMdIndex(sec.index)}
                    className={btnCls}
                  >
                    Read section <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              </article>
            );
          })}
          {matches.length === 0 && (
            <p className="text-[12.5px] text-[#96a0ae]">No matching Markdown sections found.</p>
          )}
        </div>
      </div>
    );
  };

  let content: React.ReactNode = null;
  switch (state.tab) {
    case 'Route overview':
      content = renderOverview();
      break;
    case 'Route comparison':
      content = renderComparison();
      break;
    case 'Career paths':
      content = renderCareerPaths();
      break;
    case 'Assessments':
      content = renderNodeGridView(
        'Assessments',
        'Verification gates across scoped progression levels. Attach Profile, Resume, or Portfolio evidence inside the inspector.',
        filteredNodes.filter((n) => n.type === 'assessment').sort((a, b) => a.level - b.level),
        'No assessments match the active route scope and completion filter.'
      );
      break;
    case 'Development':
      content = renderNodeGridView(
        'Training & development',
        'Structured capability-building programs linked to scoped career grades.',
        filteredNodes.filter((n) => n.type === 'development').sort((a, b) => a.level - b.level),
        'No development programs match the active route scope and completion filter.'
      );
      break;
    case 'Milestones':
      content = renderMilestones();
      break;
    case 'History':
      content = renderNodeGridView(
        'History & educational foundation',
        'Previous roles and educational foundation (L00–L02). Completing a role does not imply all permitted evidence has been gathered.',
        filteredNodes
          .filter((n) => n.type === 'position' && (n.status === 'done' || n.status === 'foundation' || n.level <= 2))
          .sort((a, b) => b.level - a.level),
        'No historical or foundation stages in the active scope. Switch scope to All data to view L00–L02.'
      );
      break;
    case 'Business':
      content = renderNodeGridView(
        'Independent work & business ownership',
        'Validate paying demand, operating readiness, and financial runway before transitioning (L07–L12).',
        filteredNodes
          .filter((n) => n.type === 'position' && n.level >= 7)
          .sort((a, b) => a.level - b.level),
        'No independent or business stages (L07–L12) in the active scope. Switch to R03 · Business ownership or All data.'
      );
      break;
    case 'Financial':
      content = renderFinancial();
      break;
    case 'Knowledge':
      content = renderKnowledge();
      break;
    default:
      content = renderOverview();
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-y-auto px-5 py-5 bg-[#141619]">
      <div className="max-w-6xl mx-auto space-y-6">
        {content}

        {/* Shared Cross-Tab Connected Planning Notes */}
        {connectedNotes.length > 0 && (
          <section className="pt-5 border-t border-[#272c35] space-y-3">
            <div>
              <h2 className="cp-display text-[15px] font-semibold text-[#eceff4]">
                Connected planning notes
              </h2>
              <p className="text-[11.5px] text-[#8d98a8]">
                Shared records — edits sync immediately to the Route planner canvas and matching tabs.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {connectedNotes.map(({ route, note }: { route: CareerRoute; note: RouteNote }) => (
                <article
                  key={note.id}
                  className="bg-[#1b1e23] border border-[#2b3038] rounded-[4px] p-3.5 space-y-2.5"
                  style={{ borderLeftWidth: '3px', borderLeftColor: safeColor(route.color) }}
                >
                  <div>
                    <div className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#848e9d]">
                      {route.name} / {note.type}
                    </div>
                    <h3 className="cp-display text-[13.5px] font-semibold text-[#eceff4] mt-0.5">
                      {note.title}
                    </h3>
                  </div>
                  <textarea
                    rows={3}
                    disabled={route.locked}
                    aria-label={`Planning note — ${note.title}`}
                    value={note.body}
                    onChange={(e) => onUpdateNote(route.id, note.id, { body: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-[11.5px] bg-[#22262c] border border-[#303642] rounded-[3px] text-[#dce2eb] focus:outline-none focus:border-[#3b82f6] disabled:opacity-50"
                  />
                  {note.tasks.length > 0 && (
                    <div className="space-y-1">
                      {note.tasks.map((task, idx) => (
                        <label
                          key={`${note.id}-shared-t-${idx}`}
                          className="flex items-start gap-2 text-[11.5px] text-[#cfd6e0] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={route.locked}
                            checked={task.done}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              const next = note.tasks.map((t, i) =>
                                i === idx ? { ...t, done: checked } : t
                              );
                              onUpdateNote(route.id, note.id, { tasks: next });
                            }}
                            className="mt-0.5 accent-[#10b981]"
                          />
                          <span className={task.done ? 'line-through text-[#7c8696]' : ''}>
                            {task.text}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onInspectRouteNote(route.id, note.id)}
                    className={btnCls}
                  >
                    Inspect note <ArrowUpRight className="w-3 h-3" />
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
