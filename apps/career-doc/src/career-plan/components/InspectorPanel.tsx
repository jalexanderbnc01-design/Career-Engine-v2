import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  ExternalLink,
  FolderKanban,
  Lock,
  Plus,
  Send,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  LINK_TYPES,
  NOTE_TYPES,
  ROUTE_COLORS,
  ROUTE_PRIORITY_OPTIONS,
  ROUTE_STATUS_OPTIONS,
  STATUS_LABELS,
  STATUS_OPTIONS,
  TRACK_OPTIONS,
} from '../constants';
import { getRouteStats, gradeCode, nodeById, routeNodeLabel, safeColor, safeHttpUrl } from '../storage';
import type {
  CareerPlanState,
  CareerRoute,
  CareerTrack,
  EvidenceLink,
  LinkType,
  NodeStatus,
  NoteType,
  PlanNode,
  ProfileEvidenceOption,
  RouteInspectTarget,
  RouteMode,
  RouteNote,
} from '../types';

interface InspectorPanelProps {
  state: CareerPlanState;
  routeInspect: RouteInspectTarget | null;
  routeMode: RouteMode;
  evidenceOptions: ProfileEvidenceOption[];
  width: number;
  onClose: () => void;
  onResizeStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  // Block actions
  onUpdateNode: (nodeId: string, patch: Partial<PlanNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onRemoveEdge: (from: string, to: string) => void;
  onOpenKnowledgeForSource: (source: string) => void;
  onSyncTask: (taskId: string, text: string, contextLabel: string, done: boolean, onMarked: () => void) => void;
  // Route / note actions
  onSelectRoute: (routeId: string, noteId: string | null) => void;
  onUpdateRoute: (routeId: string, patch: Partial<CareerRoute>) => void;
  onDeleteRoute: (routeId: string) => void;
  onDuplicateRoute: (routeId: string) => void;
  onAddNote: (routeId: string) => void;
  onUpdateNote: (routeId: string, noteId: string, patch: Partial<RouteNote>) => void;
  onDeleteNote: (routeId: string, noteId: string) => void;
  onAddWaypoint: (routeId: string, nodeId: string) => void;
  onMoveWaypoint: (routeId: string, index: number, delta: -1 | 1) => void;
  onRemoveWaypoint: (routeId: string, index: number) => void;
  onAddNoteLink: (routeId: string, noteId: string, nodeId: string) => void;
  onUpdateNoteLinkType: (routeId: string, noteId: string, index: number, type: LinkType) => void;
  onRemoveNoteLink: (routeId: string, noteId: string, index: number) => void;
  onToggleNoteAutoLink: (routeId: string, noteId: string, enabled: boolean) => void;
  onToggleRouteMode: (mode: Exclude<RouteMode, ''>) => void;
}

const inputCls =
  'w-full px-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#303642] rounded-[3px] text-[#eceff4] placeholder-[#6d7787] focus:outline-none focus:border-[#3b82f6] disabled:opacity-50';
const labelCls = 'block text-[10.5px] font-medium text-[#9aa4b2] mt-2.5 mb-1';
const btnCls =
  'inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] bg-[#22262c] hover:bg-[#2a3038] border border-[#303642] rounded-[3px] text-[#d5dce6] whitespace-nowrap disabled:opacity-40 cursor-pointer';

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  state,
  routeInspect,
  routeMode,
  evidenceOptions,
  width,
  onClose,
  onResizeStart,
  onUpdateNode,
  onDeleteNode,
  onSelectNode,
  onRemoveEdge,
  onOpenKnowledgeForSource,
  onSyncTask,
  onSelectRoute,
  onUpdateRoute,
  onDeleteRoute,
  onDuplicateRoute,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onAddWaypoint,
  onMoveWaypoint,
  onRemoveWaypoint,
  onAddNoteLink,
  onUpdateNoteLinkType,
  onRemoveNoteLink,
  onToggleNoteAutoLink,
  onToggleRouteMode,
}) => {
  const [newTaskText, setNewTaskText] = useState('');
  const [newNoteTaskText, setNewNoteTaskText] = useState('');
  const [pickerBlockId, setPickerBlockId] = useState(state.nodes[0]?.id || 'p3');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [evidencePickerOpen, setEvidencePickerOpen] = useState(false);
  const [evidenceFilter, setEvidenceFilter] = useState<'all' | 'profile' | 'resume' | 'portfolio'>('all');

  const inspectedRoute = routeInspect
    ? state.routes.find((r) => r.id === routeInspect.route)
    : undefined;
  const inspectedNote =
    inspectedRoute && routeInspect?.note
      ? inspectedRoute.notes.find((n) => n.id === routeInspect.note)
      : undefined;
  const inspectedNode = !inspectedRoute ? nodeById(state.nodes, state.selected) : undefined;

  useEffect(() => {
    setConfirmDelete(false);
    setNewTaskText('');
    setNewNoteTaskText('');
    setEvidencePickerOpen(false);
  }, [state.selected, routeInspect?.route, routeInspect?.note]);

  const headerLabel = inspectedNote
    ? 'Planning note inspector'
    : inspectedRoute
    ? 'Route inspector'
    : 'Block inspector';

  const renderBlockInspector = (node: PlanNode) => {
    const done = node.tasks.filter((t) => t.done).length;
    const total = node.tasks.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const linkedEdges = state.edges.filter((e) => e.from === node.id || e.to === node.id);
    const attachedEvidence = node.evidenceLinks || [];
    const filteredEvOptions = evidenceOptions.filter(
      (opt) => evidenceFilter === 'all' || opt.kind === evidenceFilter
    );

    const toggleEvidence = (opt: ProfileEvidenceOption) => {
      const exists = attachedEvidence.some(
        (ev) => ev.kind === opt.kind && ev.sourceId === opt.sourceId
      );
      const next: EvidenceLink[] = exists
        ? attachedEvidence.filter((ev) => !(ev.kind === opt.kind && ev.sourceId === opt.sourceId))
        : [
            ...attachedEvidence,
            {
              id: opt.id,
              kind: opt.kind,
              sourceId: opt.sourceId,
              label: opt.label,
              detail: opt.detail,
              url: opt.url,
            },
          ];
      onUpdateNode(node.id, { evidenceLinks: next });
    };

    const addTask = () => {
      const clean = newTaskText.trim();
      if (!clean) return;
      onUpdateNode(node.id, { tasks: [...node.tasks, { text: clean, done: false }] });
      setNewTaskText('');
    };

    return (
      <div className="space-y-1">
        <div className="cp-mono text-[10px] uppercase tracking-[0.08em] text-[#848e9d]">
          {gradeCode(node.level)} · {node.type}
        </div>
        <h2 className="cp-display text-[15px] font-semibold text-[#eceff4] leading-snug">
          {node.title}
        </h2>

        <label className={labelCls}>Title</label>
        <input
          type="text"
          value={node.title}
          onChange={(e) => onUpdateNode(node.id, { title: e.target.value })}
          className={inputCls}
        />

        <label className={labelCls}>Subtitle / description</label>
        <input
          type="text"
          value={node.sub}
          onChange={(e) => onUpdateNode(node.id, { sub: e.target.value })}
          className={inputCls}
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls}>Status</label>
            <select
              value={node.status}
              onChange={(e) => onUpdateNode(node.id, { status: e.target.value as NodeStatus })}
              className={inputCls}
            >
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Career path</label>
            <select
              value={node.track}
              onChange={(e) => onUpdateNode(node.id, { track: e.target.value as CareerTrack })}
              className={inputCls}
            >
              {TRACK_OPTIONS.map((tr) => (
                <option key={tr} value={tr}>
                  {tr}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className={labelCls}>Estimated duration / timeframe</label>
        <input
          type="text"
          value={node.duration}
          placeholder="e.g. 4–8 weeks or Q2 2026"
          onChange={(e) => onUpdateNode(node.id, { duration: e.target.value })}
          className={inputCls}
        />

        {/* Advancement Criteria */}
        <div className="pt-3 mt-3 border-t border-[#282e37]">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#e2e7ef]">Advancement criteria</span>
            <span className="cp-mono text-[#9aa4b2]">
              {done}/{total} ({pct}%)
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#252a33] rounded-[2px] overflow-hidden mt-1.5 mb-2.5">
            <div className="h-full bg-[#10b981]" style={{ width: `${pct}%` }} />
          </div>
          <div className="space-y-1.5">
            {node.tasks.map((task, idx) => (
              <div
                key={`${node.id}-task-${idx}`}
                className="flex items-start gap-1.5 text-[11.5px] bg-[#1f2329] border border-[#2a303a] rounded-[3px] px-2 py-1.5"
              >
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    const next = node.tasks.map((t, i) => (i === idx ? { ...t, done: checked } : t));
                    onUpdateNode(node.id, { tasks: next });
                  }}
                  className="mt-0.5 accent-[#10b981] shrink-0"
                />
                <span className={`flex-1 leading-snug ${task.done ? 'line-through text-[#7c8696]' : 'text-[#dce2eb]'}`}>
                  {task.text}
                </span>
                <button
                  type="button"
                  title={task.syncedId ? 'Update synced task in Workspace' : 'Sync criterion to Workspace Tasks'}
                  onClick={() => {
                    const syncId = task.syncedId || `node-${node.id}-${idx}`;
                    onSyncTask(syncId, task.text, `${gradeCode(node.level)} · ${node.title}`, task.done, () => {
                      if (!task.syncedId) {
                        const next = node.tasks.map((t, i) => (i === idx ? { ...t, syncedId: syncId } : t));
                        onUpdateNode(node.id, { tasks: next });
                      }
                    });
                  }}
                  className={`p-0.5 shrink-0 cursor-pointer ${
                    task.syncedId ? 'text-[#34d399]' : 'text-[#848e9d] hover:text-[#eceff4]'
                  }`}
                >
                  {task.syncedId ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  title="Remove criterion"
                  onClick={() =>
                    onUpdateNode(node.id, { tasks: node.tasks.filter((_, i) => i !== idx) })
                  }
                  className="p-0.5 text-[#7c8696] hover:text-rose-300 shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <input
              type="text"
              value={newTaskText}
              placeholder="Add advancement criterion"
              onChange={(e) => setNewTaskText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTask();
                }
              }}
              className={inputCls}
            />
            <button type="button" onClick={addTask} className={btnCls} aria-label="Add criterion">
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Linked Career Engine Evidence (Profile / Resume / Portfolio) */}
        <div className="pt-3 mt-3 border-t border-[#282e37]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#e2e7ef]">
              Evidence &amp; deliverables
            </span>
            <button
              type="button"
              onClick={() => setEvidencePickerOpen((v) => !v)}
              className={btnCls}
            >
              <FolderKanban className="w-3 h-3" />
              {evidencePickerOpen ? 'Hide picker' : `Link record (${evidenceOptions.length})`}
            </button>
          </div>

          {attachedEvidence.length > 0 && (
            <div className="space-y-1 mt-2">
              {attachedEvidence.map((ev) => {
                const url = safeHttpUrl(ev.url);
                return (
                  <div
                    key={`${ev.kind}-${ev.sourceId}`}
                    className="flex items-start justify-between gap-1.5 px-2 py-1.5 bg-[#18211f] border border-[#2a453b] rounded-[3px] text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="cp-mono text-[9px] uppercase text-[#34d399]">{ev.kind}</div>
                      <div className="text-[#e6edf5] truncate font-medium">{ev.label}</div>
                      {ev.detail && <div className="text-[10px] text-[#95a3b3] truncate">{ev.detail}</div>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-0.5 text-[#9aa4b2] hover:text-[#eceff4]"
                          title="Open link"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateNode(node.id, {
                            evidenceLinks: attachedEvidence.filter(
                              (x) => !(x.kind === ev.kind && x.sourceId === ev.sourceId)
                            ),
                          })
                        }
                        className="p-0.5 text-[#8a94a3] hover:text-rose-300 cursor-pointer"
                        title="Detach evidence"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {evidencePickerOpen && (
            <div className="mt-2 p-2 bg-[#16191e] border border-[#2d3440] rounded-[3px] space-y-2">
              <div className="flex items-center gap-1 text-[10px]">
                {(['all', 'profile', 'resume', 'portfolio'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setEvidenceFilter(kind)}
                    className={`px-1.5 py-0.5 rounded-[2px] capitalize cursor-pointer ${
                      evidenceFilter === kind
                        ? 'bg-[#2563eb] text-white'
                        : 'bg-[#22262c] text-[#9aa4b2] hover:text-[#eceff4]'
                    }`}
                  >
                    {kind}
                  </button>
                ))}
              </div>
              {filteredEvOptions.length === 0 ? (
                <p className="text-[10.5px] text-[#7c8696] leading-snug">
                  No saved records found for this category yet. Populate Profile, Career Doc, or Main UI Portfolio to attach live evidence here.
                </p>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {filteredEvOptions.map((opt) => {
                    const attached = attachedEvidence.some(
                      (ev) => ev.kind === opt.kind && ev.sourceId === opt.sourceId
                    );
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleEvidence(opt)}
                        className={`w-full text-left px-2 py-1 rounded-[2px] border text-[10.5px] cursor-pointer ${
                          attached
                            ? 'bg-[#172822] border-[#10b981] text-[#ecfdf5]'
                            : 'bg-[#1f2329] border-[#2c323d] text-[#d3dae4] hover:border-[#495365]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-medium">{opt.label}</span>
                          <span className="cp-mono text-[8.5px] uppercase text-[#8c96a6] shrink-0">
                            {attached ? 'Linked' : opt.kind}
                          </span>
                        </div>
                        <div className="text-[9.5px] text-[#838d9c] truncate">{opt.detail}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <label className={labelCls}>Evidence summary notes</label>
          <textarea
            rows={2}
            value={node.evidence}
            placeholder="Record permitted work samples, deliverables, or file references"
            onChange={(e) => onUpdateNode(node.id, { evidence: e.target.value })}
            className={inputCls}
          />
        </div>

        {/* Private Notes */}
        <div className="pt-2">
          <div className="flex items-center justify-between mt-2 mb-1">
            <label className="text-[10.5px] font-medium text-[#9aa4b2]">Planning notes</label>
            <span className="cp-mono text-[9px] text-[#7c8696]">Private · excluded from exports</span>
          </div>
          <textarea
            rows={3}
            value={node.notes}
            placeholder="Assumptions, reminders, or reflections"
            onChange={(e) => onUpdateNode(node.id, { notes: e.target.value })}
            className={inputCls}
          />
        </div>

        {/* Knowledge Base Reference */}
        {node.source && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => onOpenKnowledgeForSource(node.source || '')}
              className={`${btnCls} w-full justify-between`}
            >
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#34d399]" />
                Knowledge guide · Section {node.source}
              </span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Connected Matrix Edges */}
        <div className="pt-3 mt-3 border-t border-[#282e37]">
          <div className="text-[11px] font-semibold text-[#e2e7ef] mb-1.5">
            Connected blocks ({linkedEdges.length})
          </div>
          {linkedEdges.length === 0 ? (
            <p className="text-[11px] text-[#7c8696]">No edges connected yet.</p>
          ) : (
            <div className="space-y-1">
              {linkedEdges.map((edge, idx) => {
                const outgoing = edge.from === node.id;
                const otherId = outgoing ? edge.to : edge.from;
                const other = nodeById(state.nodes, otherId);
                if (!other) return null;
                return (
                  <div
                    key={`${edge.from}-${edge.to}-${idx}`}
                    className="flex items-center justify-between gap-1 px-2 py-1 bg-[#1f2329] border border-[#2a303a] rounded-[3px] text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(other.id)}
                      className="flex-1 text-left truncate text-[#d4dce6] hover:text-white cursor-pointer"
                    >
                      <span className="cp-mono text-[#7f8a9a] mr-1">{outgoing ? '→' : '←'}</span>
                      {gradeCode(other.level)} · {other.title}
                    </button>
                    <button
                      type="button"
                      title="Remove connection"
                      onClick={() => onRemoveEdge(edge.from, edge.to)}
                      className="p-0.5 text-[#7c8696] hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Inline Two-Step Delete */}
        <div className="pt-3 mt-3 border-t border-[#282e37]">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] bg-[#2a1b1d] hover:bg-[#382124] border border-[#6a3339] rounded-[3px] text-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete block
            </button>
          ) : (
            <div className="p-2 bg-[#2a1b1d] border border-[#7c3940] rounded-[3px] space-y-2">
              <p className="text-[11px] text-rose-100">
                Remove “{node.title}” and its matrix edges?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDeleteNode(node.id)}
                  className="px-2.5 py-1 text-[11px] font-medium bg-rose-700 hover:bg-rose-600 rounded-[3px] text-white cursor-pointer"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={btnCls}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderRouteOrNoteInspector = (route: CareerRoute, note?: RouteNote) => {
    const stats = getRouteStats(state, route);
    const locked = route.locked;
    const col = safeColor(route.color);

    const addNoteTask = () => {
      if (!note) return;
      const clean = newNoteTaskText.trim();
      if (!clean) return;
      onUpdateNote(route.id, note.id, { tasks: [...note.tasks, { text: clean, done: false }] });
      setNewNoteTaskText('');
    };

    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 cp-mono text-[10px] uppercase tracking-[0.06em] text-[#848e9d]">
          <span className="inline-block w-2 h-2 rounded-[2px]" style={{ backgroundColor: col }} />
          <span className="truncate">{route.name}</span>
        </div>
        <h2 className="cp-display text-[15px] font-semibold text-[#eceff4] leading-snug">
          {note ? note.title : route.name}
        </h2>

        <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
          {note && (
            <button type="button" onClick={() => onSelectRoute(route.id, null)} className={btnCls}>
              Route details
            </button>
          )}
          <button
            type="button"
            onClick={() => onUpdateRoute(route.id, { locked: !route.locked })}
            className={btnCls}
          >
            {locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            {locked ? 'Unlock' : 'Lock route'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateRoute(route.id, { visible: !route.visible })}
            className={btnCls}
          >
            {route.visible ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {route.visible ? 'Hide layer' : 'Show layer'}
          </button>
        </div>

        {/* Route progress bar */}
        <div className="pt-2.5 mt-2.5 border-t border-[#282e37]">
          <div className="flex items-center justify-between text-[11px]">
            <span className="cp-mono font-medium text-[#dce2eb]">
              {stats.done}/{stats.total} criteria · {stats.stages} stages
            </span>
            <span className="cp-mono text-[#34d399]">{stats.pct}%</span>
          </div>
          <div className="w-full h-1.5 bg-[#252a33] rounded-[2px] overflow-hidden mt-1.5">
            <div className="h-full" style={{ width: `${stats.pct}%`, backgroundColor: col }} />
          </div>
          <p className="text-[10.5px] text-[#8d98a8] mt-1.5 leading-snug">
            Next: {stats.next}
          </p>
        </div>

        {note ? (
          <>
            <label className={labelCls}>Note title</label>
            <input
              type="text"
              disabled={locked}
              value={note.title}
              onChange={(e) => onUpdateNote(route.id, note.id, { title: e.target.value })}
              className={inputCls}
            />

            <label className={labelCls}>Note type</label>
            <select
              disabled={locked}
              value={note.type}
              onChange={(e) => onUpdateNote(route.id, note.id, { type: e.target.value as NoteType })}
              className={inputCls}
            >
              {NOTE_TYPES.map((nt) => (
                <option key={nt} value={nt}>
                  {nt}
                </option>
              ))}
            </select>

            <label className={labelCls}>Planning notes</label>
            <textarea
              rows={4}
              disabled={locked}
              value={note.body}
              onChange={(e) => onUpdateNote(route.id, note.id, { body: e.target.value })}
              className={inputCls}
            />
          </>
        ) : (
          <>
            <label className={labelCls}>Route name</label>
            <input
              type="text"
              disabled={locked}
              value={route.name}
              onChange={(e) => onUpdateRoute(route.id, { name: e.target.value })}
              className={inputCls}
            />

            <label className={labelCls}>Objective</label>
            <textarea
              rows={2}
              disabled={locked}
              value={route.objective}
              onChange={(e) => onUpdateRoute(route.id, { objective: e.target.value })}
              className={inputCls}
            />

            <label className={labelCls}>Route color</label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {ROUTE_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  disabled={locked}
                  onClick={() => onUpdateRoute(route.id, { color: swatch })}
                  aria-label={`Set color ${swatch}`}
                  className={`w-5 h-5 rounded-[2px] border cursor-pointer disabled:opacity-40 ${
                    col.toLowerCase() === swatch.toLowerCase()
                      ? 'border-white scale-105'
                      : 'border-[#2f3642]'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
              <input
                type="color"
                disabled={locked}
                value={col}
                onChange={(e) => onUpdateRoute(route.id, { color: safeColor(e.target.value) })}
                className="w-7 h-6 bg-[#22262c] border border-[#303642] rounded-[2px] cursor-pointer disabled:opacity-40"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Status</label>
                <select
                  disabled={locked}
                  value={route.status}
                  onChange={(e) =>
                    onUpdateRoute(route.id, { status: e.target.value as CareerRoute['status'] })
                  }
                  className={inputCls}
                >
                  {ROUTE_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Priority</label>
                <select
                  disabled={locked}
                  value={route.priority}
                  onChange={(e) =>
                    onUpdateRoute(route.id, { priority: e.target.value as CareerRoute['priority'] })
                  }
                  className={inputCls}
                >
                  {ROUTE_PRIORITY_OPTIONS.map((pr) => (
                    <option key={pr} value={pr}>
                      {pr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className={labelCls}>Estimated timeline</label>
            <input
              type="text"
              disabled={locked}
              value={route.duration}
              placeholder="e.g. 6–12 months"
              onChange={(e) => onUpdateRoute(route.id, { duration: e.target.value })}
              className={inputCls}
            />

            <label className={labelCls}>Risks / blockers</label>
            <textarea
              rows={2}
              disabled={locked}
              value={route.risks}
              placeholder="Private — stripped from employer-safe export"
              onChange={(e) => onUpdateRoute(route.id, { risks: e.target.value })}
              className={inputCls}
            />

            <label className={labelCls}>Documents / financial requirements</label>
            <textarea
              rows={2}
              disabled={locked}
              value={route.documents}
              onChange={(e) => onUpdateRoute(route.id, { documents: e.target.value })}
              className={inputCls}
            />
          </>
        )}

        {/* Ordered Waypoints or Note Connected Blocks */}
        <div className="pt-3 mt-3 border-t border-[#282e37] space-y-2">
          <div className="text-[11px] font-semibold text-[#e2e7ef]">
            {note ? 'Connected blocks' : 'Ordered waypoints'}
          </div>
          {note && (
            <label className="flex items-center gap-2 text-[11px] text-[#c7d0dc] cursor-pointer">
              <input
                type="checkbox"
                disabled={locked}
                checked={note.autoLink !== false}
                onChange={(e) => onToggleNoteAutoLink(route.id, note.id, e.target.checked)}
                className="accent-[#10b981]"
              />
              Auto-link to route waypoints
            </label>
          )}
          <p className="text-[10px] text-[#838d9c]">
            {note
              ? 'Attach to positions, assessments, or development blocks.'
              : 'First block = start; last block = destination.'}
          </p>

          <div className="space-y-1.5">
            {note ? (
              note.links.length === 0 ? (
                <p className="text-[11px] text-[#7c8696]">No blocks connected.</p>
              ) : (
                note.links.map((link, idx) => (
                  <div
                    key={`${note.id}-lk-${link.to}-${idx}`}
                    className="p-1.5 bg-[#1f2329] border border-[#2a303a] rounded-[3px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate text-[#dce2eb]">
                        {idx + 1}. {routeNodeLabel(state.nodes, link.to)}
                        {link.auto ? <span className="cp-mono text-[9px] text-[#7c8696]"> · auto</span> : null}
                      </span>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => onRemoveNoteLink(route.id, note.id, idx)}
                        className="p-0.5 text-[#7c8696] hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                        aria-label="Remove link"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    <select
                      disabled={locked}
                      value={link.type}
                      onChange={(e) =>
                        onUpdateNoteLinkType(route.id, note.id, idx, e.target.value as LinkType)
                      }
                      className="w-full px-2 py-1 text-[10.5px] bg-[#252a32] border border-[#323945] rounded-[2px] text-[#d6dde8]"
                    >
                      {LINK_TYPES.map((lt) => (
                        <option key={lt} value={lt}>
                          {lt}
                        </option>
                      ))}
                    </select>
                  </div>
                ))
              )
            ) : route.waypoints.length === 0 ? (
              <p className="text-[11px] text-[#7c8696]">No waypoints linked yet.</p>
            ) : (
              route.waypoints.map((wpId, idx) => (
                <div
                  key={`${route.id}-wp-${wpId}`}
                  className="flex items-center gap-1 px-2 py-1 bg-[#1f2329] border border-[#2a303a] rounded-[3px] text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNode(wpId)}
                    className="flex-1 text-left truncate text-[#dce2eb] hover:text-white cursor-pointer"
                  >
                    <span className="cp-mono text-[#7c8696] mr-1">{idx + 1}.</span>
                    {routeNodeLabel(state.nodes, wpId)}
                  </button>
                  <button
                    type="button"
                    disabled={locked || idx === 0}
                    onClick={() => onMoveWaypoint(route.id, idx, -1)}
                    aria-label="Move up"
                    className="p-0.5 text-[#9aa4b2] hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={locked || idx === route.waypoints.length - 1}
                    onClick={() => onMoveWaypoint(route.id, idx, 1)}
                    aria-label="Move down"
                    className="p-0.5 text-[#9aa4b2] hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onRemoveWaypoint(route.id, idx)}
                    aria-label="Remove waypoint"
                    className="p-0.5 text-[#7c8696] hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-1.5 pt-1">
            <select
              disabled={locked}
              value={pickerBlockId}
              onChange={(e) => setPickerBlockId(e.target.value)}
              aria-label="Choose block"
              className={inputCls}
            >
              {state.nodes.map((b) => (
                <option key={b.id} value={b.id}>
                  {routeNodeLabel(state.nodes, b.id)}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={locked}
                onClick={() =>
                  note
                    ? onAddNoteLink(route.id, note.id, pickerBlockId)
                    : onAddWaypoint(route.id, pickerBlockId)
                }
                className={btnCls}
              >
                <Plus className="w-3 h-3" />
                Add
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => onToggleRouteMode(note ? 'note' : 'waypoint')}
                className={`${btnCls} ${
                  (note && routeMode === 'note') || (!note && routeMode === 'waypoint')
                    ? '!bg-[#173026] !border-[#10b981] !text-[#ecfdf5]'
                    : ''
                }`}
              >
                <Crosshair className="w-3 h-3" />
                Pick on matrix
              </button>
            </div>
          </div>
        </div>

        {note ? (
          <div className="pt-3 mt-3 border-t border-[#282e37] space-y-2">
            <div className="text-[11px] font-semibold text-[#e2e7ef]">Note checklist</div>
            <div className="space-y-1.5">
              {note.tasks.map((task, idx) => (
                <div
                  key={`${note.id}-nt-${idx}`}
                  className="flex items-start gap-1.5 text-[11.5px] bg-[#1f2329] border border-[#2a303a] rounded-[3px] px-2 py-1.5"
                >
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={task.done}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      const next = note.tasks.map((t, i) => (i === idx ? { ...t, done: checked } : t));
                      onUpdateNote(route.id, note.id, { tasks: next });
                    }}
                    className="mt-0.5 accent-[#10b981]"
                  />
                  <span className={`flex-1 leading-snug ${task.done ? 'line-through text-[#7c8696]' : 'text-[#dce2eb]'}`}>
                    {task.text}
                  </span>
                  <button
                    type="button"
                    title={task.syncedId ? 'Update synced task' : 'Sync to Workspace Tasks'}
                    onClick={() => {
                      const syncId = task.syncedId || `note-${note.id}-${idx}`;
                      onSyncTask(syncId, task.text, `${route.name} · ${note.title}`, task.done, () => {
                        if (!task.syncedId) {
                          const next = note.tasks.map((t, i) => (i === idx ? { ...t, syncedId: syncId } : t));
                          onUpdateNote(route.id, note.id, { tasks: next });
                        }
                      });
                    }}
                    className={`p-0.5 cursor-pointer ${
                      task.syncedId ? 'text-[#34d399]' : 'text-[#848e9d] hover:text-white'
                    }`}
                  >
                    {task.syncedId ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      onUpdateNote(route.id, note.id, {
                        tasks: note.tasks.filter((_, i) => i !== idx),
                      })
                    }
                    className="p-0.5 text-[#7c8696] hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                disabled={locked}
                value={newNoteTaskText}
                placeholder="New action item"
                onChange={(e) => setNewNoteTaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addNoteTask();
                  }
                }}
                className={inputCls}
              />
              <button type="button" disabled={locked} onClick={addNoteTask} className={btnCls}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className={labelCls}>Note position / height</label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={locked}
                onClick={() => onUpdateNote(route.id, note.id, { y: Math.max(38, note.y - 30) })}
                className={btnCls}
              >
                ↑ Move
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => onUpdateNote(route.id, note.id, { y: note.y + 30 })}
                className={btnCls}
              >
                ↓ Move
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => onUpdateNote(route.id, note.id, { h: Math.min(460, note.h + 30) })}
                className={btnCls}
              >
                + Height
              </button>
              <button
                type="button"
                disabled={locked}
                onClick={() => onUpdateNote(route.id, note.id, { h: Math.max(100, note.h - 30) })}
                className={btnCls}
              >
                − Height
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-3 mt-3 border-t border-[#282e37] space-y-2">
            <div className="text-[11px] font-semibold text-[#e2e7ef]">
              Connected notes ({route.notes.length})
            </div>
            <div className="space-y-1">
              {route.notes.map((nt) => (
                <div
                  key={nt.id}
                  className="flex items-center justify-between gap-1 px-2 py-1 bg-[#1f2329] border border-[#2a303a] rounded-[3px] text-[11px]"
                >
                  <span className="truncate text-[#dce2eb]">{nt.title}</span>
                  <button
                    type="button"
                    onClick={() => onSelectRoute(route.id, nt.id)}
                    className="inline-flex items-center gap-0.5 text-[10.5px] text-[#9aa4b2] hover:text-white shrink-0 cursor-pointer"
                  >
                    Edit <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={locked}
                onClick={() => onAddNote(route.id)}
                className={btnCls}
              >
                <Plus className="w-3 h-3" />
                Note
              </button>
              <button
                type="button"
                onClick={() => onDuplicateRoute(route.id)}
                className={btnCls}
              >
                <Copy className="w-3 h-3" />
                Duplicate / branch
              </button>
            </div>
          </div>
        )}

        {/* Inline Two-Step Delete */}
        <div className="pt-3 mt-3 border-t border-[#282e37]">
          {!confirmDelete ? (
            <button
              type="button"
              disabled={locked}
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] bg-[#2a1b1d] hover:bg-[#382124] border border-[#6a3339] rounded-[3px] text-rose-200 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete {note ? 'note' : 'route'}
            </button>
          ) : (
            <div className="p-2 bg-[#2a1b1d] border border-[#7c3940] rounded-[3px] space-y-2">
              <p className="text-[11px] text-rose-100">
                Delete this {note ? 'note' : 'route'}? Base matrix blocks remain intact.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    note ? onDeleteNote(route.id, note.id) : onDeleteRoute(route.id)
                  }
                  className="px-2.5 py-1 text-[11px] font-medium bg-rose-700 hover:bg-rose-600 rounded-[3px] text-white cursor-pointer"
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={btnCls}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      className="relative flex flex-col shrink-0 bg-[#181b20] border-l border-[#2b3038] min-h-0"
      style={{ width: `${width}px` }}
    >
      {/* Left resize grip */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize inspector"
        onPointerDown={onResizeStart}
        className="absolute -left-1 top-0 bottom-0 w-2 cursor-col-resize hover:bg-[#3b82f6]/30 z-20"
      />
      <div className="flex items-center justify-between px-3 h-9 shrink-0 border-b border-[#282e37] bg-[#1b1e23]">
        <span className="cp-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9aa4b2]">
          {headerLabel}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="p-1 text-[#8c96a6] hover:text-[#eceff4] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3">
        {inspectedRoute
          ? renderRouteOrNoteInspector(inspectedRoute, inspectedNote)
          : inspectedNode
          ? renderBlockInspector(inspectedNode)
          : (
            <p className="text-[12px] text-[#838d9c]">
              Select any block, route, or planning note to inspect and edit its details.
            </p>
          )}
      </div>
    </aside>
  );
};
