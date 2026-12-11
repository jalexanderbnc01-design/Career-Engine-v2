import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Link2, Minus, Plus, X } from 'lucide-react';
import {
  GRADE_SEED,
  LINK_STYLE_META,
  MATRIX_COLUMNS,
  MATRIX_H,
  MATRIX_W,
  ROUTE_GUTTER,
  rowY,
} from '../constants';
import {
  getActiveRoute,
  getContextIds,
  getRouteCanvasHeight,
  getScopeRoutes,
  gradeCode,
  nodeById,
  resolveRoute,
  safeColor,
} from '../storage';
import type {
  CareerPlanState,
  CareerRoute,
  MatrixTool,
  NodeKind,
  PlanNode,
  RouteInspectTarget,
  RouteMode,
  RouteNote,
} from '../types';

interface ProgressionMatrixCanvasProps {
  state: CareerPlanState;
  scale: number;
  fitMode: boolean;
  tool: MatrixTool;
  linkFrom: string | null;
  routeMode: RouteMode;
  routeInspect: RouteInspectTarget | null;
  isRoutePlanner: boolean;
  addModalOpen: boolean;
  scrollToNoteY: { y: number; seq: number } | null;
  onScaleComputed: (nextScale: number) => void;
  onSelectNode: (id: string) => void;
  onLinkNode: (id: string) => void;
  onRoutePickNode: (id: string) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onSelectRouteNote: (routeId: string, noteId: string) => void;
  onToggleNoteCollapse: (routeId: string, noteId: string) => void;
  onToggleNoteTask: (routeId: string, noteId: string, taskIdx: number, done: boolean) => void;
  onStartLinkFromNote: (routeId: string, noteId: string) => void;
  onMoveOrResizeNote: (
    routeId: string,
    noteId: string,
    patch: { x?: number; y?: number; w?: number; h?: number }
  ) => void;
  onCloseAddModal: () => void;
  onAddNode: (payload: { type: NodeKind; level: number; title: string; sub: string }) => void;
}

export const ProgressionMatrixCanvas: React.FC<ProgressionMatrixCanvasProps> = ({
  state,
  scale,
  fitMode,
  tool,
  linkFrom,
  routeMode,
  routeInspect,
  isRoutePlanner,
  addModalOpen,
  scrollToNoteY,
  onScaleComputed,
  onSelectNode,
  onLinkNode,
  onRoutePickNode,
  onMoveNode,
  onSelectRouteNote,
  onToggleNoteCollapse,
  onToggleNoteTask,
  onStartLinkFromNote,
  onMoveOrResizeNote,
  onCloseAddModal,
  onAddNode,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Live ephemeral drag overrides so pointer drags stay silky 60fps without thrashing storage
  const [dragNode, setDragNode] = useState<{ id: string; x: number; y: number } | null>(null);
  const [dragNote, setDragNote] = useState<{
    routeId: string;
    noteId: string;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const draggedNodeIdRef = useRef<string | null>(null);

  // Add block modal form state
  const [newType, setNewType] = useState<NodeKind>('assessment');
  const [newLevel, setNewLevel] = useState<number>(3);
  const [newTitle, setNewTitle] = useState('');
  const [newCode, setNewCode] = useState('');

  useEffect(() => {
    if (addModalOpen) {
      const sel = nodeById(state.nodes, state.selected);
      setNewLevel(sel ? sel.level : 3);
      setNewTitle('');
      setNewCode('');
    }
  }, [addModalOpen, state.nodes, state.selected]);

  const showGutter = isRoutePlanner && !state.notesGutterCollapsed;
  const gutter = showGutter ? ROUTE_GUTTER : 0;
  const boardHeight = isRoutePlanner ? getRouteCanvasHeight(state) : MATRIX_H;
  const totalWidth = MATRIX_W + gutter;

  // Compute responsive Fit scale cleanly inside available container bounds
  useEffect(() => {
    if (!fitMode) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const recompute = () => {
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      if (vw < 40 || vh < 40) return;
      const next = Math.max(0.28, Math.min(1.35, (vw - 32) / totalWidth, (vh - 32) / boardHeight));
      onScaleComputed(next);
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [fitMode, totalWidth, boardHeight, onScaleComputed]);

  useEffect(() => {
    if (!scrollToNoteY || !viewportRef.current) return;
    const vp = viewportRef.current;
    vp.scrollTop = Math.max(0, scrollToNoteY.y * scale - vp.clientHeight / 3);
  }, [scrollToNoteY, scale]);

  const scopedRoutes = useMemo(() => getScopeRoutes(state), [state]);
  const visibleRoutes = useMemo(() => scopedRoutes.filter((r) => r.visible), [scopedRoutes]);
  const activeRoute = useMemo(() => getActiveRoute(state), [state]);
  const contextIdSet = useMemo(() => getContextIds(state), [state]);
  const waypointSet = useMemo(
    () => new Set(scopedRoutes.flatMap((r) => r.waypoints)),
    [scopedRoutes]
  );

  const nodeHighlightColorMap = useMemo(() => {
    const map = new Map<string, string>();
    if (state.routeScope === 'all') return map;
    for (const r of scopedRoutes) {
      const col = safeColor(r.color);
      for (const n of resolveRoute(state, r)) {
        if (!map.has(n.id)) map.set(n.id, col);
      }
    }
    return map;
  }, [state, scopedRoutes]);

  const effectiveNode = (n: PlanNode): PlanNode =>
    dragNode && dragNode.id === n.id ? { ...n, x: dragNode.x, y: dragNode.y } : n;

  const effectiveNote = (routeId: string, note: RouteNote): RouteNote =>
    dragNote && dragNote.routeId === routeId && dragNote.noteId === note.id
      ? { ...note, x: dragNote.x, y: dragNote.y, w: dragNote.w, h: dragNote.h }
      : note;

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pan') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, [data-note-card="true"]')) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = vp.scrollLeft;
    const startTop = vp.scrollTop;
    vp.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      vp.scrollLeft = startLeft - (ev.clientX - startX);
      vp.scrollTop = startTop - (ev.clientY - startY);
    };
    const onEnd = () => {
      vp.removeEventListener('pointermove', onMove);
      vp.removeEventListener('pointerup', onEnd);
      vp.removeEventListener('pointercancel', onEnd);
    };
    vp.addEventListener('pointermove', onMove);
    vp.addEventListener('pointerup', onEnd);
    vp.addEventListener('pointercancel', onEnd);
  };

  const handleNodePointerDown = (e: React.PointerEvent<HTMLButtonElement>, node: PlanNode) => {
    if (isRoutePlanner && routeMode) return;
    if (state.locked || tool !== 'select' || e.button !== 0) return;
    const el = e.currentTarget;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = node.x;
    const origY = node.y;
    let moved = false;
    let latestX = origX;
    let latestY = origY;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      if (!moved) return;
      latestX = Math.max(65, Math.min(MATRIX_W - node.w - 3, Math.round(origX + (ev.clientX - startX) / scale)));
      latestY = Math.max(73, Math.min(MATRIX_H - node.h - 38, Math.round(origY + (ev.clientY - startY) / scale)));
      setDragNode({ id: node.id, x: latestX, y: latestY });
    };
    const onEnd = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
      if (moved) {
        draggedNodeIdRef.current = node.id;
        setDragNode(null);
        onMoveNode(node.id, latestX, latestY);
        window.setTimeout(() => {
          if (draggedNodeIdRef.current === node.id) draggedNodeIdRef.current = null;
        }, 40);
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
  };

  const handleNotePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    route: CareerRoute,
    note: RouteNote,
    resize: boolean
  ) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!resize && target?.closest('button, input')) return;
    if (route.locked) {
      if (!resize) onSelectRouteNote(route.id, note.id);
      return;
    }
    e.stopPropagation();
    const handleEl = e.currentTarget;
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: note.x, y: note.y, w: note.w, h: note.h };
    let moved = false;
    let latest = { ...orig };
    handleEl.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (Math.hypot(dx, dy) > 3) moved = true;
      if (!moved) return;
      if (resize) {
        latest = {
          ...orig,
          w: Math.max(150, Math.min(ROUTE_GUTTER - orig.x - 34, Math.round(orig.w + dx))),
          h: Math.max(100, Math.min(460, Math.round(orig.h + dy))),
        };
      } else {
        latest = {
          ...orig,
          x: Math.max(5, Math.min(ROUTE_GUTTER - orig.w - 34, Math.round(orig.x + dx))),
          y: Math.max(38, Math.min(boardHeight + 250, Math.round(orig.y + dy))),
        };
      }
      setDragNote({ routeId: route.id, noteId: note.id, ...latest });
    };
    const onEnd = () => {
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onEnd);
      handleEl.removeEventListener('pointercancel', onEnd);
      setDragNote(null);
      if (moved) {
        onMoveOrResizeNote(
          route.id,
          note.id,
          resize ? { w: latest.w, h: latest.h } : { x: latest.x, y: latest.y }
        );
      } else if (!resize) {
        onSelectRouteNote(route.id, note.id);
      }
    };
    handleEl.addEventListener('pointermove', onMove);
    handleEl.addEventListener('pointerup', onEnd);
    handleEl.addEventListener('pointercancel', onEnd);
  };

  const handleNodeClick = (node: PlanNode) => {
    if (draggedNodeIdRef.current === node.id) {
      draggedNodeIdRef.current = null;
      return;
    }
    if (isRoutePlanner && routeMode) {
      onRoutePickNode(node.id);
      return;
    }
    if (tool === 'connect') {
      onLinkNode(node.id);
      return;
    }
    onSelectNode(node.id);
  };

  const showBaseEdges = !(isRoutePlanner && state.routeLayers.base === false);
  const compactLanePad = isRoutePlanner && !showGutter ? 0 : gutter;

  return (
    <div
      ref={viewportRef}
      onPointerDown={handleViewportPointerDown}
      className={`relative flex-1 min-w-0 min-h-0 overflow-auto cp-board-dots p-4 ${
        tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      <div
        className="relative mx-auto"
        style={{
          width: `${totalWidth * scale}px`,
          height: `${boardHeight * scale}px`,
        }}
      >
        {/* Route gutter background column when Route planner gutter is open */}
        {showGutter && (
          <div
            className="absolute top-0 left-0 origin-top-left border border-r-0 border-[#282d36] bg-[#16191e]/95 pointer-events-none"
            style={{
              width: `${ROUTE_GUTTER}px`,
              height: `${boardHeight}px`,
              transform: `scale(${scale})`,
            }}
          >
            <div className="px-3 pt-3 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#7c8696] cp-mono">
              Connected planning notes
            </div>
          </div>
        )}

        {/* Base Engineering Matrix Sheet */}
        <div
          className="absolute top-0 origin-top-left bg-[#1a1d22] border border-[#2d333d]"
          style={{
            left: `${compactLanePad * scale}px`,
            width: `${MATRIX_W}px`,
            height: `${MATRIX_H}px`,
            transform: `scale(${scale})`,
          }}
        >
          {/* Sheet Header */}
          <div className="absolute left-3.5 top-2.5 right-3.5 flex items-baseline justify-between">
            <div>
              <div className="cp-display text-[13px] font-bold tracking-[0.08em] text-[#eceff4]">
                CAREER DEVELOPMENT MATRIX
              </div>
              <div className="cp-mono text-[9.5px] tracking-[0.06em] text-[#838d9c] mt-0.5">
                PERSONAL GRADES / DEVELOPMENT PATH / 2026 → FUTURE
                {state.filter !== 'All paths' ? ` · FILTER: ${state.filter.toUpperCase()}` : ''}
              </div>
            </div>
            {!state.locked && (
              <span className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#34d399]">
                Layout unlocked — drag blocks to reposition
              </span>
            )}
          </div>

          {/* Column Header Band */}
          <div
            className="absolute left-0 right-0 bg-[#15181c] border-y border-[#2b3038]"
            style={{ top: '48px', height: '26px' }}
          >
            {MATRIX_COLUMNS.map((col) => (
              <div
                key={col.label}
                className="absolute top-0 bottom-0 flex items-center px-2.5 cp-mono text-[9px] font-semibold tracking-[0.08em] text-[#9aa4b2]"
                style={{ left: `${col.x}px`, width: `${col.w}px` }}
              >
                {col.label}
              </div>
            ))}
          </div>

          {/* Column Vertical Dividers */}
          {[64, 324, 674].map((vx) => (
            <div
              key={vx}
              className="absolute bg-[#272c35] pointer-events-none"
              style={{ left: `${vx}px`, top: '48px', bottom: '32px', width: '1px' }}
            />
          ))}

          {/* Grade Rows (L12 top -> L00 bottom) */}
          {GRADE_SEED.map((row) => {
            const top = rowY(row.level);
            const posNode = nodeById(state.nodes, `p${row.level}`);
            const isCurrent = posNode?.status === 'current';
            return (
              <React.Fragment key={row.level}>
                <div
                  className="absolute left-0 right-0 bg-[#252a33] pointer-events-none"
                  style={{ top: `${top}px`, height: '1px' }}
                />
                <div
                  className={`absolute left-1 flex items-center justify-center gap-1 cp-mono text-[10.5px] font-semibold select-none ${
                    isCurrent ? 'text-[#34d399]' : 'text-[#848e9d]'
                  }`}
                  style={{ top: `${top + 7}px`, width: '56px', height: '40px' }}
                >
                  <span>{gradeCode(row.level)}</span>
                  {isCurrent && (
                    <span className="text-[9px]" aria-label="Current stage">
                      ●
                    </span>
                  )}
                </div>
              </React.Fragment>
            );
          })}

          {/* Orthogonal Base & Custom Edges SVG */}
          {showBaseEdges && (
            <svg
              className="absolute inset-0 pointer-events-none"
              width={MATRIX_W}
              height={MATRIX_H}
              viewBox={`0 0 ${MATRIX_W} ${MATRIX_H}`}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="cp-edge-arr"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto"
                >
                  <path d="M0 0L8 4L0 8Z" fill="#637082" />
                </marker>
                <marker
                  id="cp-edge-arr-custom"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto"
                >
                  <path d="M0 0L8 4L0 8Z" fill="#34d399" />
                </marker>
              </defs>
              {state.edges.map((edge, idx) => {
                const rawA = nodeById(state.nodes, edge.from);
                const rawB = nodeById(state.nodes, edge.to);
                if (!rawA || !rawB) return null;
                const a = effectiveNode(rawA);
                const b = effectiveNode(rawB);
                let d: string;
                if (edge.vertical) {
                  const x = a.x + 12;
                  const y = a.y;
                  const ex = b.x + 12;
                  const ey = b.y + b.h;
                  d = `M${x} ${y} V${(y + ey) / 2} H${ex} V${ey + 1}`;
                } else {
                  const x = a.x + a.w;
                  const y = a.y + a.h / 2;
                  const ex = b.x;
                  const ey = b.y + b.h / 2;
                  if (ex >= x + 5) {
                    const mid = (x + ex) / 2;
                    d = `M${x} ${y} H${mid} V${ey} H${ex - 1}`;
                  } else {
                    const mid = Math.max(x, ex) + 10;
                    d = `M${x} ${y} H${mid} V${ey - 10} H${ex - 8} V${ey} H${ex - 1}`;
                  }
                }
                return (
                  <path
                    key={`${edge.from}-${edge.to}-${idx}`}
                    d={d}
                    fill="none"
                    stroke={edge.custom ? '#34d399' : '#4f5a69'}
                    strokeWidth={edge.custom ? 1.25 : 1.05}
                    strokeDasharray={edge.custom ? '4 3' : undefined}
                    markerEnd={edge.custom ? 'url(#cp-edge-arr-custom)' : 'url(#cp-edge-arr)'}
                  />
                );
              })}
            </svg>
          )}

          {/* Matrix Nodes */}
          {state.nodes.map((rawNode) => {
            const node = effectiveNode(rawNode);
            const pathDim =
              state.filter !== 'All paths' && node.track !== 'All' && node.track !== state.filter;
            const inRouteScope = state.routeScope === 'all' || contextIdSet.has(node.id);
            const routeDim = state.routeScope !== 'all' && state.routeFilters.dim && !inRouteScope;
            const isHighlighted =
              state.routeScope !== 'all' &&
              (waypointSet.has(node.id) || (state.routeFilters.dependencies && contextIdSet.has(node.id)));
            const hlColor =
              nodeHighlightColorMap.get(node.id) || (activeRoute ? safeColor(activeRoute.color) : '#10b981');
            const isSelected = !routeInspect && node.id === state.selected;
            const isSource = node.id === linkFrom;
            const doneTasks = node.tasks.filter((t) => t.done).length;
            const totalTasks = node.tasks.length;
            const evCount = node.evidenceLinks?.length || 0;

            return (
              <button
                key={node.id}
                type="button"
                data-node-id={node.id}
                onClick={() => handleNodeClick(rawNode)}
                onPointerDown={(e) => handleNodePointerDown(e, rawNode)}
                title={`${gradeCode(node.level)} · ${node.title}${node.sub ? ` — ${node.sub}` : ''} (${doneTasks}/${totalTasks} criteria)`}
                className={`cp-node cp-kind-${node.type} cp-status-${node.status} ${
                  isSelected ? 'cp-chosen' : ''
                } ${isSource ? 'cp-source' : ''} ${pathDim ? 'cp-dim' : ''} ${
                  routeDim ? 'cp-route-dim' : ''
                } ${isHighlighted ? 'cp-route-highlight' : ''} ${
                  !state.locked && tool === 'select' && !routeMode ? 'cursor-move' : 'cursor-pointer'
                }`}
                style={{
                  left: `${node.x}px`,
                  top: `${node.y}px`,
                  width: `${node.w}px`,
                  height: `${node.h}px`,
                  ...(isHighlighted && !isSelected && !isRoutePlanner
                    ? { boxShadow: `inset 2.5px 0 0 ${hlColor}` }
                    : {}),
                }}
              >
                <div className="flex items-center justify-between gap-1 w-full min-w-0">
                  <span
                    className={`truncate font-semibold leading-tight ${
                      node.type === 'assessment' ? 'cp-mono text-[10.5px]' : 'text-[10.5px]'
                    }`}
                  >
                    {node.title}
                  </span>
                  {node.type !== 'assessment' && totalTasks > 0 && (
                    <span className="cp-mono text-[8.5px] text-[#8d98a8] shrink-0">
                      {doneTasks}/{totalTasks}
                      {evCount > 0 ? ` · ${evCount}e` : ''}
                    </span>
                  )}
                </div>
                {node.sub && (
                  <span className="truncate text-[8.7px] leading-tight text-[#98a3b3] mt-0.5 w-full">
                    {node.sub}
                  </span>
                )}
              </button>
            );
          })}

          {/* Sheet Footer Legend */}
          <div
            className="absolute left-0 right-0 bottom-0 flex items-center gap-4 px-3 bg-[#15181c] border-t border-[#2b3038] text-[9.5px] text-[#8f99a8]"
            style={{ height: '32px' }}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#182521] border border-[#2c5b4a]" />
              Previous experience
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#152b24] border border-[#10b981]" />
              Current focus
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#192231] border border-[#36507a]" />
              Foundation
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#20242b] border border-[#353c47]" />
              Planned
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#2c1a1c] border border-[#8f3c42]" />
              Blocked
            </span>
            <span className="whitespace-nowrap text-[#34d399]">┄ Custom link</span>
            <span className="flex-1" />
            <span className="cp-mono text-[9px] text-[#7c8696] whitespace-nowrap">
              Advance ↑ when requirements are met
            </span>
          </div>
        </div>

        {/* Route Planner SVG Lanes + Bounding Highlights + Draggable Connected Sticky Notes */}
        {isRoutePlanner && (
          <div
            className="absolute top-0 left-0 origin-top-left pointer-events-none z-10"
            style={{
              width: `${totalWidth}px`,
              height: `${boardHeight}px`,
              transform: `scale(${scale})`,
            }}
          >
            <svg
              width={totalWidth}
              height={boardHeight}
              viewBox={`0 0 ${totalWidth} ${boardHeight}`}
              className="absolute inset-0 pointer-events-none"
              aria-hidden="true"
            >
              <defs>
                {visibleRoutes.map((route, rIdx) => {
                  const col = safeColor(route.color);
                  return (
                    <React.Fragment key={route.id}>
                      <marker
                        id={`cp-route-arr-${rIdx}`}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto"
                      >
                        <path d="M0 0L10 5L0 10Z" fill={col} />
                      </marker>
                      <marker
                        id={`cp-route-arr-risk-${rIdx}`}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="5.5"
                        markerHeight="5.5"
                        orient="auto"
                      >
                        <path d="M0 0L10 5L0 10Z" fill="#e06c65" />
                      </marker>
                      <marker
                        id={`cp-route-arr-fin-${rIdx}`}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="5.5"
                        markerHeight="5.5"
                        orient="auto"
                      >
                        <path d="M0 0L10 5L0 10Z" fill="#d4a72c" />
                      </marker>
                    </React.Fragment>
                  );
                })}
              </defs>

              {visibleRoutes.map((route, rIdx) => {
                const col = safeColor(route.color);
                const lane = showGutter ? ROUTE_GUTTER - 12 - (rIdx % 7) * 8 : 66 + (rIdx % 4) * 3;
                const points = route.waypoints
                  .map((id) => nodeById(state.nodes, id))
                  .filter((n): n is PlanNode => Boolean(n))
                  .map(effectiveNode);

                return (
                  <g key={route.id}>
                    {/* Orthogonal waypoint progression trunk */}
                    {state.routeLayers.paths &&
                      points.map((pt, idx) => {
                        if (idx === 0) return null;
                        const prev = points[idx - 1];
                        const ax = compactLanePad + prev.x - 2;
                        const ay = prev.y + prev.h / 2;
                        const bx = compactLanePad + pt.x - 3;
                        const by = pt.y + pt.h / 2;
                        return (
                          <path
                            key={`${route.id}-seg-${idx}`}
                            d={`M${ax} ${ay} H${lane} V${by} H${bx}`}
                            fill="none"
                            stroke={col}
                            strokeWidth={2.6}
                            strokeLinejoin="round"
                            markerEnd={`url(#cp-route-arr-${rIdx})`}
                          />
                        );
                      })}

                    {/* Waypoint bounding frame & order numeral */}
                    {state.routeLayers.paths &&
                      points.map((pt, idx) => (
                        <g key={`${route.id}-box-${pt.id}`}>
                          <rect
                            x={compactLanePad + pt.x - 3}
                            y={pt.y - 3}
                            width={pt.w + 6}
                            height={pt.h + 6}
                            rx={4}
                            fill="none"
                            stroke={col}
                            strokeWidth={1.65}
                          />
                          <rect
                            x={compactLanePad + pt.x - 13}
                            y={pt.y - 4}
                            width={14}
                            height={13}
                            rx={2}
                            fill={col}
                          />
                          <text
                            x={compactLanePad + pt.x - 6}
                            y={pt.y + 5.5}
                            textAnchor="middle"
                            fontSize={8.2}
                            fontWeight={700}
                            fill="#0f1215"
                          >
                            {idx + 1}
                          </text>
                        </g>
                      ))}

                    {/* Connected Note Orthogonal Links */}
                    {showGutter &&
                      state.routeLayers.notes &&
                      state.routeLayers.links &&
                      route.notes.map((rawNote) => {
                        const note = effectiveNote(route.id, rawNote);
                        const ny = note.y + (note.collapsed ? 17 : note.h / 2);
                        const nx = note.x + note.w;
                        const ys = points.map((b) => b.y + b.h / 2);
                        const clampedY = ys.length
                          ? Math.max(Math.min(...ys), Math.min(Math.max(...ys), ny))
                          : ny;
                        const manualLinks = note.links.filter(
                          (l) => note.autoLink === false || !route.waypoints.includes(l.to)
                        );
                        return (
                          <g key={`${route.id}-nlinks-${note.id}`}>
                            {note.autoLink !== false && points.length > 0 && (
                              <>
                                <path
                                  d={`M${nx} ${ny} H${lane} V${clampedY}`}
                                  fill="none"
                                  stroke={col}
                                  strokeWidth={2.5}
                                  strokeLinejoin="round"
                                />
                                {points.length === 1 && (
                                  <path
                                    d={`M${lane} ${clampedY} H${compactLanePad + points[0].x - 3}`}
                                    fill="none"
                                    stroke={col}
                                    strokeWidth={2.5}
                                    strokeLinejoin="round"
                                    markerEnd={`url(#cp-route-arr-${rIdx})`}
                                  />
                                )}
                              </>
                            )}
                            {manualLinks.map((link, lIdx) => {
                              const rawTarget = nodeById(state.nodes, link.to);
                              if (!rawTarget) return null;
                              const target = effectiveNode(rawTarget);
                              const meta = LINK_STYLE_META[link.type] || LINK_STYLE_META.Reference;
                              const stroke = meta.colorOverride || col;
                              const startY =
                                note.y + Math.min(note.collapsed ? 17 : note.h - 10, 26 + lIdx * 12);
                              const bx = compactLanePad + target.x - 3;
                              const by = target.y + target.h / 2;
                              const marker = !meta.arrow
                                ? undefined
                                : link.type === 'Risk'
                                ? `url(#cp-route-arr-risk-${rIdx})`
                                : link.type === 'Financial'
                                ? `url(#cp-route-arr-fin-${rIdx})`
                                : `url(#cp-route-arr-${rIdx})`;
                              return (
                                <path
                                  key={`${note.id}-ml-${link.to}-${lIdx}`}
                                  d={`M${nx} ${startY} H${lane - 10} V${by} H${bx}`}
                                  fill="none"
                                  stroke={stroke}
                                  strokeWidth={meta.width}
                                  strokeDasharray={meta.dash || undefined}
                                  strokeLinejoin="round"
                                  markerEnd={marker}
                                />
                              );
                            })}
                          </g>
                        );
                      })}
                  </g>
                );
              })}
            </svg>

            {/* Draggable / Resizable / Collapsible Connected Planning Note Cards */}
            {showGutter &&
              state.routeLayers.notes &&
              visibleRoutes.map((route) => {
                const col = safeColor(route.color);
                return route.notes.map((rawNote) => {
                  const note = effectiveNote(route.id, rawNote);
                  const isNoteSelected =
                    routeInspect?.route === route.id && routeInspect?.note === note.id;
                  const validLinksCount = note.links.filter((l) => Boolean(nodeById(state.nodes, l.to))).length;
                  const doneCount = note.tasks.filter((t) => t.done).length;
                  return (
                    <article
                      key={note.id}
                      data-note-card="true"
                      className={`absolute flex flex-col pointer-events-auto bg-[#1b1f25] border rounded-[3px] overflow-hidden ${
                        isNoteSelected ? 'border-[#eceff4] z-20' : 'border-[#2f3641] z-10'
                      }`}
                      style={{
                        left: `${note.x}px`,
                        top: `${note.y}px`,
                        width: `${note.w}px`,
                        height: `${note.collapsed ? 34 : note.h}px`,
                        borderLeftWidth: '3px',
                        borderLeftColor: col,
                      }}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        title="Drag note or click to inspect"
                        onPointerDown={(e) => handleNotePointerDown(e, route, rawNote, false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectRouteNote(route.id, note.id);
                          }
                        }}
                        className={`flex items-center gap-1 px-2 h-[33px] shrink-0 bg-[#21262e] border-b border-[#2c323c] select-none ${
                          route.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
                        }`}
                      >
                        <strong className="flex-1 truncate text-[10.5px] font-semibold text-[#eceff4]">
                          {note.title}
                        </strong>
                        <button
                          type="button"
                          title="Inspect note"
                          onClick={() => onSelectRouteNote(route.id, note.id)}
                          className="p-0.5 text-[#9aa4b2] hover:text-[#eceff4]"
                        >
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title={note.collapsed ? 'Expand note' : 'Collapse note'}
                          onClick={() => onToggleNoteCollapse(route.id, note.id)}
                          className="p-0.5 text-[#9aa4b2] hover:text-[#eceff4]"
                        >
                          {note.collapsed ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        </button>
                      </div>

                      {!note.collapsed && (
                        <>
                          <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5 text-[10px]">
                            <div className="cp-mono text-[8.5px] uppercase tracking-[0.06em] text-[#838d9c] truncate">
                              {route.name} / {note.type}
                            </div>
                            <p className="text-[#c8d0dc] leading-snug whitespace-pre-wrap">
                              {note.body || 'Add planning notes in the inspector.'}
                            </p>
                            {note.tasks.length > 0 && (
                              <div className="space-y-1 pt-1 border-t border-[#282e37]">
                                {note.tasks.map((task, tIdx) => (
                                  <label
                                    key={`${note.id}-t-${tIdx}`}
                                    className="flex items-start gap-1.5 text-[9.5px] text-[#cfd6e0] cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={task.done}
                                      disabled={route.locked}
                                      onChange={(e) =>
                                        onToggleNoteTask(route.id, note.id, tIdx, e.target.checked)
                                      }
                                      className="mt-0.5 accent-[#10b981]"
                                    />
                                    <span className={task.done ? 'line-through text-[#7c8696]' : ''}>
                                      {task.text}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between px-2 py-1 border-t border-[#282e37] bg-[#181c21] text-[9px] text-[#8a94a3] shrink-0">
                            <span className="cp-mono">
                              {validLinksCount} links · {doneCount}/{note.tasks.length} tasks
                            </span>
                            <button
                              type="button"
                              disabled={route.locked}
                              onClick={() => onStartLinkFromNote(route.id, note.id)}
                              className="inline-flex items-center gap-0.5 text-[#a6afbc] hover:text-[#eceff4] disabled:opacity-40"
                            >
                              <Link2 className="w-2.5 h-2.5" />
                              Link
                            </button>
                          </div>
                          {!route.locked && (
                            <div
                              title="Drag to resize note"
                              onPointerDown={(e) => handleNotePointerDown(e, route, rawNote, true)}
                              className="absolute right-0 bottom-0 w-3 h-3 cursor-nwse-resize"
                              style={{
                                background:
                                  'linear-gradient(135deg, transparent 50%, #525c6b 50%, #525c6b 100%)',
                              }}
                            />
                          )}
                        </>
                      )}
                    </article>
                  );
                });
              })}
          </div>
        )}
      </div>

      {/* Add Block In-Workspace Modal (zero native dialog/alert) */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={onCloseAddModal}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newTitle.trim();
              if (!clean) return;
              onAddNode({ type: newType, level: newLevel, title: clean, sub: newCode.trim() });
            }}
            className="w-full max-w-sm bg-[#1b1e23] border border-[#323844] rounded-[4px] p-4 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#2a2f38] pb-2">
              <h3 className="cp-display text-[13px] font-semibold text-[#eceff4]">
                Add matrix block
              </h3>
              <button
                type="button"
                onClick={onCloseAddModal}
                aria-label="Close dialog"
                className="text-[#8e98a7] hover:text-[#eceff4]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[#a6afbc]">Block type</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as NodeKind)}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4]"
              >
                <option value="position">Position / career stage</option>
                <option value="assessment">Assessment</option>
                <option value="development">Training &amp; development</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[#a6afbc]">Grade level</label>
              <select
                value={newLevel}
                onChange={(e) => setNewLevel(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4]"
              >
                {GRADE_SEED.map((g) => (
                  <option key={g.level} value={g.level}>
                    {gradeCode(g.level)} — {g.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[#a6afbc]">Title / short code</label>
              <input
                type="text"
                required
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={newType === 'assessment' ? 'e.g. BIM' : 'e.g. Revit certification'}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4] placeholder-[#6c7685]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[#a6afbc]">Subtitle / label code</label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Optional short description"
                className="w-full px-2.5 py-1.5 text-[12px] bg-[#22262c] border border-[#323844] rounded-[3px] text-[#eceff4] placeholder-[#6c7685]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2a2f38]">
              <button
                type="button"
                onClick={onCloseAddModal}
                className="px-3 py-1.5 text-[12px] bg-[#22262c] hover:bg-[#2a2f37] border border-[#323844] rounded-[3px] text-[#cbd3de]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 text-[12px] font-medium bg-[#2563eb] hover:bg-[#1d4ed8] rounded-[3px] text-white"
              >
                Add block
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
