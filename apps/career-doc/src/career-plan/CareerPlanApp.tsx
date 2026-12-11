import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  Filter,
  GitBranch,
  Hand,
  Layers,
  Link2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Printer,
  Route,
  SlidersHorizontal,
  Unlock,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TargetSettingsPayload } from '../interview/types';
import { runCareerPlanAction } from './actionRunner';
import { InspectorPanel } from './components/InspectorPanel';
import { ProgressionMatrixCanvas } from './components/ProgressionMatrixCanvas';
import { SecondaryViews } from './components/SecondaryViews';
import {
  isMatrixTab,
  MATRIX_H,
  MATRIX_W,
  PATH_FILTERS,
  ROUTE_COLORS,
  rowY,
  TAB_NAMES,
} from './constants';
import {
  buildCareerPlanExportJson,
  buildCareerPlanExportMarkdown,
  createNote,
  createRoute,
  exportRoutesMarkdown,
  getActiveRoute,
  getRouteStats,
  loadCareerPlanState,
  loadJobRouteMap,
  nodeById,
  parseMdSections,
  printProgressionMatrix,
  readCareerPlanContext,
  safeColor,
  saveCareerPlanState,
  saveJobRouteMap,
  syncPlanTaskToWorkspace,
  syncRouteNotesForRoute,
  toggleJobRouteAssignment,
  triggerTextDownload,
  uid,
  validateAndNormalizeImport,
} from './storage';
import type {
  CareerEngineCareerPlanBridge,
  CareerPlanActionId,
  CareerPlanContextData,
  CareerPlanDraftEntry,
  CareerPlanExportSnapshot,
  CareerPlanState,
  CareerPlanTab,
  CareerRoute,
  CompletionFilter,
  FinanceRecord,
  IncomingJobRoutePayload,
  JobRouteMap,
  LinkType,
  MatrixTool,
  NodeKind,
  PlanNode,
  RouteInspectTarget,
  RouteLayers,
  RouteMode,
  RouteNote,
  RouteScope,
  SharedJobOption,
} from './types';

export interface CareerPlanControllerApi {
  notifyTargetSettings: (payload: TargetSettingsPayload) => void;
  runAction: (actionId: CareerPlanActionId) => void;
  getExportSnapshot: (mode: 'employer-safe' | 'internal-backup') => CareerPlanExportSnapshot;
  openRoute: (routeId?: string, tab?: CareerPlanTab) => void;
  assignJob: (payload: IncomingJobRoutePayload) => void;
  refreshExternalContext: () => void;
  setActiveVisible: (visible: boolean) => void;
}

interface CareerPlanAppProps {
  bridgeRef: React.MutableRefObject<CareerEngineCareerPlanBridge>;
  controllerRef: React.MutableRefObject<CareerPlanControllerApi | null>;
}

const tbBtn =
  'inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#20242a] hover:bg-[#292f37] border border-[#2f3641] rounded-[3px] text-[#d5dce6] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40';
const tbBtnActive =
  'inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#162b23] border border-[#10b981] rounded-[3px] text-[#ecfdf5] whitespace-nowrap shrink-0 cursor-pointer';

export const CareerPlanApp: React.FC<CareerPlanAppProps> = ({ bridgeRef, controllerRef }) => {
  const [state, setState] = useState<CareerPlanState>(() => loadCareerPlanState());
  const [jobMap, setJobMap] = useState<JobRouteMap>(() => loadJobRouteMap());
  const [context, setContext] = useState<CareerPlanContextData>(() =>
    readCareerPlanContext(bridgeRef.current, loadJobRouteMap())
  );

  const [scale, setScale] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [tool, setTool] = useState<MatrixTool>('select');
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [routeInspect, setRouteInspect] = useState<RouteInspectTarget | null>(null);
  const [routeMode, setRouteMode] = useState<RouteMode>('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [hint, setHint] = useState('Select a block, route, or planning note to inspect.');
  const [saveLabel, setSaveLabel] = useState('Saved locally');
  const [focusMode, setFocusMode] = useState(false);
  const priorOuterPanelsRef = useRef<{ left: boolean; right: boolean } | null>(null);

  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [selectedMdIndex, setSelectedMdIndex] = useState<number | null>(null);
  const [scrollToNoteY, setScrollToNoteY] = useState<{ y: number; seq: number } | null>(null);

  const [pendingImport, setPendingImport] = useState<{
    filename: string;
    state: CareerPlanState;
  } | null>(null);
  const [draft, setDraft] = useState<CareerPlanDraftEntry | null>(null);
  const [busyAction, setBusyAction] = useState<CareerPlanActionId | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(
    null
  );

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const jobMapRef = useRef(jobMap);
  jobMapRef.current = jobMap;
  const contextRef = useRef(context);
  contextRef.current = context;

  const showToast = useCallback(
    (kind: 'success' | 'info' | 'error', text: string) => {
      setToast({ kind, text });
      bridgeRef.current.notifyToast(kind, text);
    },
    [bridgeRef]
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Persist workspace state + publish compact active phase summary for Main UI Overview
  useEffect(() => {
    const res = saveCareerPlanState(state, jobMap, bridgeRef.current);
    setSaveLabel(res.ok ? 'Saved locally' : 'Storage unavailable — export JSON');
  }, [state, jobMap, bridgeRef]);

  const refreshContext = useCallback(() => {
    const latestMap = loadJobRouteMap();
    setJobMap(latestMap);
    setContext(readCareerPlanContext(bridgeRef.current, latestMap));
  }, [bridgeRef]);

  // Listen for live updates from Interview Workspace, Profile, Skills, or cross-tab edits
  useEffect(() => {
    const onExternal = () => {
      setContext(readCareerPlanContext(bridgeRef.current, jobMapRef.current));
    };
    const onJobRoutesEvent = () => {
      const latest = loadJobRouteMap();
      setJobMap(latest);
      setContext(readCareerPlanContext(bridgeRef.current, latest));
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'career_engine_career_plan_job_routes_v1') {
        onJobRoutesEvent();
      } else if (
        ev.key === 'career_engine_canonical_profile_v1' ||
        ev.key === 'career_launch_system_db_v2' ||
        ev.key === 'career_engine_interview_sessions_v1' ||
        ev.key === 'career_engine_interview_analytics_v1' ||
        ev.key === 'xelime-career-workspace-v2' ||
        ev.key === 'career_engine_standalone_store_v1'
      ) {
        onExternal();
      }
    };
    window.addEventListener('ce:interview-analytics-updated', onExternal);
    window.addEventListener('ce:profile-synced', onExternal);
    window.addEventListener('ce:career-plan-job-routes-updated', onJobRoutesEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('ce:interview-analytics-updated', onExternal);
      window.removeEventListener('ce:profile-synced', onExternal);
      window.removeEventListener('ce:career-plan-job-routes-updated', onJobRoutesEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [bridgeRef]);

  // Close popovers on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFiltersOpen(false);
        setLayersOpen(false);
        setAddModalOpen(false);
        setRouteMode('');
        setLinkFrom(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateStateSynced = useCallback((updater: (prev: CareerPlanState) => CareerPlanState) => {
    setState((prev) => {
      const next = updater(prev);
      return {
        ...next,
        routes: next.routes.map((r) => syncRouteNotesForRoute(next.nodes, r)),
      };
    });
  }, []);

  const setTab = useCallback((nextTab: CareerPlanTab) => {
    setRouteInspect(null);
    setRouteMode('');
    setTool('select');
    setLinkFrom(null);
    setFiltersOpen(false);
    setLayersOpen(false);
    setState((prev) => ({
      ...prev,
      tab: nextTab,
      ...(nextTab === 'Canvas editor' ? { locked: false } : {}),
    }));
    if (nextTab === 'Canvas editor') {
      setHint('Canvas unlocked — drag blocks to arrange, or switch to Connect to link them.');
    }
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      if (!prev) {
        priorOuterPanelsRef.current = bridgeRef.current.getOuterPanelsCollapsed();
        bridgeRef.current.setOuterPanelsCollapsed({ left: true, right: true });
        return true;
      }
      const restore = priorOuterPanelsRef.current || { left: false, right: false };
      bridgeRef.current.setOuterPanelsCollapsed(restore);
      priorOuterPanelsRef.current = null;
      return false;
    });
  }, [bridgeRef]);

  const handleSelectNode = useCallback((nodeId: string) => {
    setRouteInspect(null);
    setState((prev) => ({ ...prev, selected: nodeId, inspector: true }));
  }, []);

  const handleUpdateNode = useCallback((nodeId: string, patch: Partial<PlanNode>) => {
    setState((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    }));
  }, []);

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      updateStateSynced((prev) => {
        const nodes = prev.nodes.filter((n) => n.id !== nodeId);
        const edges = prev.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
        const routes = prev.routes.map((r) => ({
          ...r,
          waypoints: r.waypoints.filter((w) => w !== nodeId),
          notes: r.notes.map((n) => ({ ...n, links: n.links.filter((l) => l.to !== nodeId) })),
        }));
        return {
          ...prev,
          nodes,
          edges,
          routes,
          selected: prev.selected === nodeId ? nodes[0]?.id || null : prev.selected,
        };
      });
      setHint('Block deleted.');
    },
    [updateStateSynced]
  );

  const handleMoveNode = useCallback((nodeId: string, x: number, y: number) => {
    setState((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
    }));
  }, []);

  const handleLinkNode = useCallback((nodeId: string) => {
    setLinkFrom((prev) => {
      if (!prev) {
        setHint('Select the destination block to create a custom link.');
        return nodeId;
      }
      if (prev !== nodeId) {
        setState((st) => {
          if (st.edges.some((e) => e.from === prev && e.to === nodeId)) return st;
          return { ...st, edges: [...st.edges, { from: prev, to: nodeId, custom: true }] };
        });
        setHint('Connection added (or already exists). Select another source block.');
      } else {
        setHint('Connection cancelled.');
      }
      return null;
    });
  }, []);

  const handleRemoveEdge = useCallback((from: string, to: string) => {
    setState((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => !(e.from === from && e.to === to)),
    }));
  }, []);

  const handleAddNode = useCallback(
    (payload: { type: NodeKind; level: number; title: string; sub: string }) => {
      const id = `n${Date.now()}`;
      setState((prev) => {
        const existing = prev.nodes.filter(
          (n) => n.level === payload.level && n.type === payload.type
        ).length;
        const baseX = payload.type === 'position' ? 80 : payload.type === 'assessment' ? 346 : 696;
        const w = payload.type === 'position' ? 235 : payload.type === 'assessment' ? 88 : 176;
        const h = payload.type === 'position' ? 40 : payload.type === 'assessment' ? 36 : 44;
        const node: PlanNode = {
          id,
          type: payload.type,
          level: payload.level,
          title: payload.title,
          sub: payload.sub,
          status: 'planned',
          track: 'All',
          x: Math.min(MATRIX_W - w - 4, baseX + existing * 12),
          y: Math.min(MATRIX_H - h - 38, rowY(payload.level) + 6 + existing * 9),
          w,
          h,
          notes: '',
          evidence: '',
          duration: '',
          tasks: [],
          evidenceLinks: [],
        };
        return {
          ...prev,
          nodes: [...prev.nodes, node],
          locked: false,
          selected: id,
          inspector: true,
        };
      });
      setRouteInspect(null);
      setAddModalOpen(false);
      setHint('Block added and layout unlocked. Drag to position or use Connect to link.');
    },
    []
  );

  // Route & Note helpers
  const handleSelectRoute = useCallback((routeId: string, noteId: string | null) => {
    updateStateSynced((prev) => ({
      ...prev,
      activeRoute: routeId,
      inspector: true,
      routes: prev.routes.map((r) => (r.id === routeId ? { ...r, visible: true } : r)),
    }));
    setRouteInspect({ route: routeId, note: noteId });
    setRouteMode('');
  }, [updateStateSynced]);

  const handleCreateRoute = useCallback(() => {
    const prevLen = stateRef.current.routes.length;
    const nextRoute = createRoute(
      `Route ${String(prevLen + 1).padStart(2, '0')}`,
      ROUTE_COLORS[prevLen % ROUTE_COLORS.length],
      [],
      ''
    );
    setState((prev) => ({
      ...prev,
      routes: [...prev.routes, nextRoute],
      activeRoute: nextRoute.id,
      compareIds: [...prev.compareIds, nextRoute.id],
      inspector: true,
      tab: 'Route planner',
    }));
    setRouteInspect({ route: nextRoute.id, note: null });
    setRouteMode('');
    setHint('New route created. Click Waypoints to sequence stages on the matrix.');
  }, []);

  const handleUpdateRoute = useCallback(
    (routeId: string, patch: Partial<CareerRoute>) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => (r.id === routeId ? { ...r, ...patch } : r)),
      }));
    },
    [updateStateSynced]
  );

  const handleDuplicateRoute = useCallback((routeId: string) => {
    const source = stateRef.current.routes.find((r) => r.id === routeId);
    if (!source) return;
    const copy: CareerRoute = {
      ...JSON.parse(JSON.stringify(source)),
      id: uid(),
      name: `${source.name} · Alternative`,
      locked: false,
      visible: true,
    };
    copy.notes = copy.notes.map((n) => ({ ...n, id: uid(), y: n.y + 35 }));
    setState((prev) => ({
      ...prev,
      routes: [...prev.routes, copy],
      activeRoute: copy.id,
      compareIds: [...prev.compareIds, copy.id],
      inspector: true,
    }));
    setRouteInspect({ route: copy.id, note: null });
    showToast('info', `Branched “${copy.name}”.`);
  }, [showToast]);

  const handleDeleteRoute = useCallback((routeId: string) => {
    setState((prev) => {
      const routes = prev.routes.filter((r) => r.id !== routeId);
      const nextActive = prev.activeRoute === routeId ? routes[0]?.id || null : prev.activeRoute;
      return {
        ...prev,
        routes,
        activeRoute: nextActive,
        compareIds: prev.compareIds.filter((id) => id !== routeId),
      };
    });
    setRouteInspect(null);
    setRouteMode('');
    setHint('Route deleted. Base matrix blocks were not modified.');
  }, []);

  const handleAddNote = useCallback(
    (routeId: string) => {
      const target = stateRef.current.routes.find((r) => r.id === routeId);
      if (!target || target.locked) return;
      const maxY = Math.max(
        78,
        ...stateRef.current.routes
          .filter((r) => r.visible)
          .flatMap((r) => r.notes.map((n) => n.y + (n.collapsed ? 34 : n.h) + 12))
      );
      const created = createNote('New planning note', '', maxY, []);
      updateStateSynced((prev) => ({
        ...prev,
        activeRoute: routeId,
        inspector: true,
        notesGutterCollapsed: false,
        routeLayers: { ...prev.routeLayers, notes: true },
        routes: prev.routes.map((r) =>
          r.id === routeId ? { ...r, visible: true, notes: [...r.notes, created] } : r
        ),
      }));
      setRouteInspect({ route: routeId, note: created.id });
      setScrollToNoteY((prev) => ({ y: maxY, seq: (prev?.seq || 0) + 1 }));
    },
    [updateStateSynced]
  );

  const handleUpdateNote = useCallback(
    (routeId: string, noteId: string, patch: Partial<RouteNote>) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === routeId
            ? { ...r, notes: r.notes.map((n) => (n.id === noteId ? { ...n, ...patch } : n)) }
            : r
        ),
      }));
    },
    [updateStateSynced]
  );

  const handleDeleteNote = useCallback(
    (routeId: string, noteId: string) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === routeId ? { ...r, notes: r.notes.filter((n) => n.id !== noteId) } : r
        ),
      }));
      setRouteInspect({ route: routeId, note: null });
    },
    [updateStateSynced]
  );

  const handleAddWaypoint = useCallback(
    (routeId: string, nodeId: string) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => {
          if (r.id !== routeId || r.locked || r.waypoints.includes(nodeId)) return r;
          return { ...r, visible: true, waypoints: [...r.waypoints, nodeId] };
        }),
      }));
    },
    [updateStateSynced]
  );

  const handleMoveWaypoint = useCallback(
    (routeId: string, index: number, delta: -1 | 1) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => {
          if (r.id !== routeId || r.locked) return r;
          const nextIdx = index + delta;
          if (nextIdx < 0 || nextIdx >= r.waypoints.length) return r;
          const copy = [...r.waypoints];
          [copy[index], copy[nextIdx]] = [copy[nextIdx], copy[index]];
          return { ...r, waypoints: copy };
        }),
      }));
    },
    [updateStateSynced]
  );

  const handleRemoveWaypoint = useCallback(
    (routeId: string, index: number) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === routeId && !r.locked
            ? { ...r, waypoints: r.waypoints.filter((_, i) => i !== index) }
            : r
        ),
      }));
    },
    [updateStateSynced]
  );

  const handleAddNoteLink = useCallback(
    (routeId: string, noteId: string, nodeId: string) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => {
          if (r.id !== routeId || r.locked) return r;
          return {
            ...r,
            visible: true,
            notes: r.notes.map((n) => {
              if (n.id !== noteId || n.links.some((l) => l.to === nodeId)) return n;
              return { ...n, links: [...n.links, { to: nodeId, type: 'Reference' }] };
            }),
          };
        }),
      }));
    },
    [updateStateSynced]
  );

  const handleUpdateNoteLinkType = useCallback(
    (routeId: string, noteId: string, index: number, type: LinkType) => {
      setState((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === routeId && !r.locked
            ? {
                ...r,
                notes: r.notes.map((n) =>
                  n.id === noteId
                    ? { ...n, links: n.links.map((l, i) => (i === index ? { ...l, type } : l)) }
                    : n
                ),
              }
            : r
        ),
      }));
    },
    []
  );

  const handleRemoveNoteLink = useCallback(
    (routeId: string, noteId: string, index: number) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => {
          if (r.id !== routeId || r.locked) return r;
          return {
            ...r,
            notes: r.notes.map((n) => {
              if (n.id !== noteId) return n;
              const removingAuto = Boolean(n.links[index]?.auto);
              const nextLinks = n.links
                .filter((_, i) => i !== index)
                .map((l) => (removingAuto ? { ...l, auto: false } : l));
              return { ...n, autoLink: removingAuto ? false : n.autoLink, links: nextLinks };
            }),
          };
        }),
      }));
    },
    [updateStateSynced]
  );

  const handleToggleNoteAutoLink = useCallback(
    (routeId: string, noteId: string, enabled: boolean) => {
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === routeId && !r.locked
            ? {
                ...r,
                notes: r.notes.map((n) =>
                  n.id === noteId
                    ? {
                        ...n,
                        autoLink: enabled,
                        links: enabled ? n.links : n.links.map((l) => ({ ...l, auto: false })),
                      }
                    : n
                ),
              }
            : r
        ),
      }));
    },
    [updateStateSynced]
  );

  const handleToggleRouteMode = useCallback((mode: Exclude<RouteMode, ''>) => {
    setState((prev) => (prev.tab === 'Route planner' ? prev : { ...prev, tab: 'Route planner' }));
    setTool('select');
    setLinkFrom(null);
    setRouteMode((prev) => {
      const next = prev === mode ? '' : mode;
      setHint(
        next === 'waypoint'
          ? 'Click matrix blocks in travel order (first = start, last = destination). Press Waypoints again to finish.'
          : next === 'note'
          ? 'Click any matrix block to attach the selected note. Press Link note again to finish.'
          : 'Route picking finished.'
      );
      return next;
    });
  }, []);

  const handleRoutePickNode = useCallback(
    (nodeId: string) => {
      const active = getActiveRoute(stateRef.current);
      if (!active || active.locked) return;
      if (routeMode === 'waypoint') {
        if (active.waypoints.includes(nodeId)) {
          setHint('Block is already a waypoint on this route. Reorder it in the inspector.');
          return;
        }
        handleAddWaypoint(active.id, nodeId);
        setHint('Waypoint added. Click another block or press Waypoints to finish.');
      } else if (routeMode === 'note' && routeInspect?.note) {
        const targetNote = active.notes.find((n) => n.id === routeInspect.note);
        if (!targetNote) return;
        if (targetNote.links.some((l) => l.to === nodeId)) {
          setHint('Note is already linked to that block.');
          return;
        }
        handleAddNoteLink(active.id, targetNote.id, nodeId);
        setHint('Note linked. Click another block or press Link note to finish.');
      }
    },
    [routeMode, routeInspect, handleAddWaypoint, handleAddNoteLink]
  );

  const handleSyncTask = useCallback(
    (taskId: string, text: string, contextLabel: string, done: boolean, onMarked: () => void) => {
      const ok = syncPlanTaskToWorkspace(bridgeRef.current, taskId, text, contextLabel, done);
      if (ok) {
        onMarked();
        showToast('success', 'Task synced to Career Engine workspace.');
      } else {
        showToast('error', 'Unable to sync task to workspace storage.');
      }
    },
    [bridgeRef, showToast]
  );

  const handleAssignJob = useCallback(
    (job: SharedJobOption, routeId: string, assigned: boolean) => {
      setJobMap((prev) => {
        const next = toggleJobRouteAssignment(prev, job, routeId, assigned);
        saveJobRouteMap(next);
        return next;
      });
      const rt = stateRef.current.routes.find((r) => r.id === routeId);
      showToast(
        'info',
        assigned
          ? `Assigned ${job.position} to ${rt?.name || 'route'}.`
          : `Removed ${job.position} from ${rt?.name || 'route'}.`
      );
    },
    [showToast]
  );

  const handleAddGapToRouteNote = useCallback(
    (gapText: string) => {
      const active = getActiveRoute(stateRef.current);
      if (!active || active.locked) return;
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => {
          if (r.id !== active.id) return r;
          const existing = r.notes.find((n) => n.type === 'Qualifications' || n.type === 'Checklist');
          if (existing) {
            if (existing.tasks.some((t) => t.text === gapText)) return r;
            return {
              ...r,
              notes: r.notes.map((n) =>
                n.id === existing.id
                  ? { ...n, tasks: [...n.tasks, { text: gapText, done: false }] }
                  : n
              ),
            };
          }
          const created = createNote(
            'Interview & qualification gaps',
            'Action items pulled from Interview Workspace session findings.',
            Math.max(84, ...r.notes.map((n) => n.y + n.h + 14)),
            [],
            [gapText],
            'Qualifications'
          );
          return { ...r, notes: [...r.notes, created] };
        }),
      }));
      showToast('success', 'Added interview signal to route note checklist.');
    },
    [updateStateSynced, showToast]
  );

  const handleOpenKnowledgeForSource = useCallback((source: string) => {
    const firstNum = source.match(/\d+/)?.[0]?.replace(/^0+/, '') || '';
    const sections = parseMdSections(stateRef.current.md);
    const matched = firstNum
      ? sections.find((s) => s.title.replace(/^0+/, '').startsWith(firstNum))
      : undefined;
    setKnowledgeQuery(matched ? '' : firstNum);
    setSelectedMdIndex(matched ? matched.index : null);
    setState((prev) => ({ ...prev, tab: 'Knowledge' }));
  }, []);

  const handleUpdateFinance = useCallback((field: keyof FinanceRecord, value: number | null) => {
    setState((prev) => {
      const active = prev.routeScope === 'active' ? getActiveRoute(prev) : undefined;
      if (!active) {
        return { ...prev, finance: { ...prev.finance, [field]: value } };
      }
      const baseFin: FinanceRecord = active.finance || {
        savings: null,
        living: null,
        operating: null,
        revenue: null,
      };
      return {
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === active.id ? { ...r, finance: { ...baseFin, [field]: value } } : r
        ),
      };
    });
  }, []);

  const handleInspectorResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const grip = e.currentTarget;
    const startX = e.clientX;
    const startWidth = state.width;
    grip.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(248, Math.min(Math.round(window.innerWidth * 0.45), startWidth + startX - ev.clientX));
      setState((prev) => ({ ...prev, width: next }));
    };
    const onEnd = () => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onEnd);
      grip.removeEventListener('pointercancel', onEnd);
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onEnd);
    grip.addEventListener('pointercancel', onEnd);
  };

  // All 15 Contextual Action Desk Handlers
  const runAction = useCallback(
    async (actionId: CareerPlanActionId) => {
      const cur = stateRef.current;
      const curJobs = jobMapRef.current;

      if (actionId === 'create-route') {
        handleCreateRoute();
        return;
      }
      if (actionId === 'save-plan') {
        const res = saveCareerPlanState(cur, curJobs, bridgeRef.current);
        setSaveLabel(res.ok ? 'Saved locally' : 'Storage unavailable — export JSON');
        showToast(res.ok ? 'success' : 'error', res.ok ? 'Career plan saved locally.' : 'Could not save to local storage.');
        return;
      }
      if (actionId === 'export-markdown') {
        triggerTextDownload('Career_Routes.md', exportRoutesMarkdown(cur), 'text/markdown');
        showToast('success', 'Exported Career_Routes.md.');
        return;
      }
      if (actionId === 'export-json') {
        triggerTextDownload(
          'Career_Progression_Plan.json',
          buildCareerPlanExportJson(cur, curJobs, 'internal-backup'),
          'application/json'
        );
        showToast('success', 'Exported Career_Progression_Plan.json.');
        return;
      }
      if (actionId === 'print-matrix') {
        printProgressionMatrix(cur);
        return;
      }

      setBusyAction(actionId);
      try {
        const freshCtx = readCareerPlanContext(bridgeRef.current, curJobs);
        setContext(freshCtx);
        const entry = await runCareerPlanAction(actionId, cur, freshCtx, curJobs);
        setDraft(entry);
        if (entry.targetTab) {
          setState((prev) => ({ ...prev, tab: entry.targetTab || prev.tab }));
        }
      } catch {
        showToast('error', 'Unable to run Career Plan action.');
      } finally {
        setBusyAction(null);
      }
    },
    [bridgeRef, handleCreateRoute, showToast]
  );

  const handleApplyDraft = useCallback(() => {
    if (!draft) return;
    const active = getActiveRoute(stateRef.current);
    if (draft.applyTasks && draft.applyTasks.length > 0) {
      let count = 0;
      draft.applyTasks.forEach((text, idx) => {
        const ok = syncPlanTaskToWorkspace(
          bridgeRef.current,
          `${draft.id}-${idx}`,
          text,
          active?.name || 'Career Plan',
          false
        );
        if (ok) count++;
      });
      showToast('success', `Synced ${count} milestone task${count === 1 ? '' : 's'} to workspace.`);
      setDraft(null);
      return;
    }
    if (draft.applyNote && active && !active.locked) {
      const y = Math.max(84, ...active.notes.map((n) => n.y + (n.collapsed ? 34 : n.h) + 14));
      const created = createNote(
        draft.applyNote.title,
        draft.markdown,
        y,
        [],
        draft.applyNote.tasks || [],
        draft.applyNote.type
      );
      updateStateSynced((prev) => ({
        ...prev,
        routes: prev.routes.map((r) =>
          r.id === active.id ? { ...r, notes: [...r.notes, created] } : r
        ),
      }));
      setRouteInspect({ route: active.id, note: created.id });
      setState((prev) => ({ ...prev, inspector: true }));
      showToast('success', `Saved note “${created.title}” to ${active.name}.`);
      setDraft(null);
    }
  }, [draft, bridgeRef, showToast, updateStateSynced]);

  // Register imperative bridge controller for outer Career Engine shell
  useEffect(() => {
    controllerRef.current = {
      notifyTargetSettings: () => {
        setContext(readCareerPlanContext(bridgeRef.current, jobMapRef.current));
      },
      runAction: (actionId) => {
        void runAction(actionId);
      },
      getExportSnapshot: (mode): CareerPlanExportSnapshot => {
        const cur = stateRef.current;
        const curJobs = jobMapRef.current;
        const active = getActiveRoute(cur);
        const currentPos = cur.nodes.find((n) => n.type === 'position' && n.status === 'current');
        return {
          title: active ? `Career Plan — ${active.name}` : 'Career Plan',
          markdown: buildCareerPlanExportMarkdown(cur, curJobs, mode),
          json: buildCareerPlanExportJson(cur, curJobs, mode),
          activeRoute: active?.name || '',
          currentStage: currentPos?.title || '',
          employerSafe: mode !== 'internal-backup',
        };
      },
      openRoute: (routeId, tab) => {
        setState((prev) => ({
          ...prev,
          ...(routeId && prev.routes.some((r) => r.id === routeId)
            ? { activeRoute: routeId, routeScope: 'active' }
            : {}),
          ...(tab && TAB_NAMES.includes(tab) ? { tab } : {}),
        }));
      },
      assignJob: (payload) => {
        const routes = stateRef.current.routes;
        const targetRouteId =
          payload.routeId && routes.some((r) => r.id === payload.routeId)
            ? payload.routeId
            : typeof payload.seedIndex === 'number' && routes[payload.seedIndex]
            ? routes[payload.seedIndex].id
            : stateRef.current.activeRoute || routes[0]?.id;
        if (!targetRouteId) return;
        const rt = routes.find((r) => r.id === targetRouteId);
        let nextAssigned = true;
        setJobMap((prev) => {
          const next = toggleJobRouteAssignment(
            prev,
            payload,
            targetRouteId,
            payload.openAfterAssign ? true : undefined
          );
          nextAssigned = Object.values(next).some(
            (item) =>
              (payload.id ? item.jobId === payload.id : item.company === payload.company && item.position === payload.position) &&
              item.routeIds.includes(targetRouteId)
          );
          saveJobRouteMap(next);
          return next;
        });
        showToast(
          'success',
          nextAssigned
            ? `Assigned ${payload.position} to ${rt?.name || 'route'}.`
            : `Removed ${payload.position} from ${rt?.name || 'route'}.`
        );
        window.setTimeout(refreshContext, 0);
        if (payload.openAfterAssign) {
          setState((prev) => ({
            ...prev,
            activeRoute: targetRouteId,
            routeScope: 'active',
            tab: 'Route overview',
          }));
        }
      },
      refreshExternalContext: refreshContext,
      setActiveVisible: (visible) => {
        if (visible) {
          refreshContext();
        } else if (priorOuterPanelsRef.current) {
          // Restore outer rails cleanly whenever leaving Career Plan from Focus mode
          bridgeRef.current.setOuterPanelsCollapsed(priorOuterPanelsRef.current);
          priorOuterPanelsRef.current = null;
          setFocusMode(false);
        }
      },
    };
  }, [bridgeRef, controllerRef, refreshContext, runAction]);

  const activeRoute = useMemo(() => getActiveRoute(state), [state]);
  const activeStats = useMemo(() => getRouteStats(state, activeRoute), [state, activeRoute]);
  const currentPosition = useMemo(
    () => state.nodes.find((n) => n.type === 'position' && n.status === 'current'),
    [state.nodes]
  );
  const positionCount = useMemo(
    () => state.nodes.filter((n) => n.type === 'position').length,
    [state.nodes]
  );
  const milestoneSummary = useMemo(() => {
    const tasks = state.nodes.filter((n) => n.type === 'position').flatMap((n) => n.tasks);
    return { done: tasks.filter((t) => t.done).length, total: tasks.length };
  }, [state.nodes]);

  const onMatrix = isMatrixTab(state.tab);
  const isRoutePlanner = state.tab === 'Route planner';

  return (
    <div className="cp-root flex flex-col w-full h-full min-h-0 overflow-hidden bg-[#141619] text-[#eceff4]">
      {/* Compact Workspace Sub-Header (No duplicate Career Engine global bar) */}
      <header className="flex items-center justify-between gap-3 px-3.5 h-10 shrink-0 bg-[#181b20] border-b border-[#282e37]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="cp-display text-[12px] font-bold tracking-[0.07em] uppercase text-[#eceff4] whitespace-nowrap">
            Career progression
          </span>
          <span className="text-[#3b424f]">|</span>
          <span className="text-[11.5px] text-[#34d399] truncate">
            {currentPosition ? `Current focus · ${currentPosition.title}` : 'No current stage set'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleFocusMode}
            title={focusMode ? 'Restore Target Settings & Action Desk' : 'Expand canvas by hiding outer panels'}
            className={focusMode ? tbBtnActive : tbBtn}
          >
            {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            Focus
          </button>
          <button
            type="button"
            onClick={() => setState((prev) => ({ ...prev, inspector: !prev.inspector }))}
            className={state.inspector ? tbBtnActive : tbBtn}
          >
            {state.inspector ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            Details
          </button>
        </div>
      </header>

      {/* Global Active Route Context Bar */}
      <div className="flex items-center gap-2 px-3.5 py-1.5 shrink-0 bg-[#15181d] border-b border-[#262b34] overflow-x-auto cp-no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="w-2.5 h-2.5 rounded-[2px] shrink-0"
            style={{ backgroundColor: safeColor(activeRoute?.color) }}
          />
          <label className="cp-mono text-[10px] uppercase tracking-[0.06em] text-[#848e9d] whitespace-nowrap">
            Route
          </label>
          <select
            aria-label="Active career route"
            value={state.activeRoute || ''}
            onChange={(e) => {
              const nextId = e.target.value || null;
              setRouteInspect(null);
              setRouteMode('');
              setState((prev) => ({
                ...prev,
                activeRoute: nextId,
                routeScope: prev.routeScope === 'all' ? 'active' : prev.routeScope,
                routes: prev.routes.map((r) => (r.id === nextId ? { ...r, visible: true } : r)),
              }));
            }}
            className="px-2 py-1 text-[11.5px] bg-[#20242a] border border-[#303642] rounded-[3px] text-[#eceff4] max-w-[220px]"
          >
            <option value="">No route</option>
            {state.routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <select
          aria-label="Route data scope"
          value={state.routeScope}
          onChange={(e) =>
            setState((prev) => ({ ...prev, routeScope: e.target.value as RouteScope }))
          }
          className="px-2 py-1 text-[11.5px] bg-[#20242a] border border-[#303642] rounded-[3px] text-[#d5dce6] shrink-0"
        >
          <option value="active">Active route</option>
          <option value="all">All data</option>
          <option value="compare">Compare routes</option>
        </select>

        <button
          type="button"
          onClick={() => setTab('Route overview')}
          className={state.tab === 'Route overview' ? tbBtnActive : tbBtn}
        >
          <Route className="w-3 h-3" />
          Overview
        </button>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setFiltersOpen((v) => !v);
              setLayersOpen(false);
            }}
            className={filtersOpen ? tbBtnActive : tbBtn}
          >
            <Filter className="w-3 h-3" />
            Route filters
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>

        {isRoutePlanner && (
          <button
            type="button"
            onClick={() =>
              setState((prev) => ({ ...prev, notesGutterCollapsed: !prev.notesGutterCollapsed }))
            }
            className={tbBtn}
            title="Toggle connected planning notes gutter"
          >
            {state.notesGutterCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
            Notes gutter
          </button>
        )}

        <span className="flex-1" />

        <span className="cp-mono text-[11px] text-[#9aa4b2] whitespace-nowrap shrink-0">
          {activeRoute
            ? `${activeStats.stages} stages · ${activeStats.done}/${activeStats.total} criteria · ${
                activeStats.total ? `${activeStats.pct}%` : 'Not measured'
              }`
            : 'Create a route to get started'}
        </span>
      </div>

      {/* Filters Popover (rendered outside overflow-x-auto strip so it never clips) */}
      {filtersOpen && (
        <div className="relative z-40">
          <div className="absolute left-3.5 top-1 w-64 bg-[#1d2128] border border-[#363e4b] rounded-[4px] p-3 space-y-2.5 text-[11.5px]">
            <div className="flex items-center justify-between border-b border-[#2a303a] pb-1.5">
              <span className="cp-mono text-[10px] uppercase tracking-[0.06em] text-[#9aa4b2]">
                Route filters
              </span>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="text-[#848e9d] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-[#d5dce6]">
              <input
                type="checkbox"
                checked={state.routeFilters.dim}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    routeFilters: { ...prev.routeFilters, dim: e.target.checked },
                  }))
                }
                className="accent-[#10b981]"
              />
              Dim unrelated matrix blocks
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#d5dce6]">
              <input
                type="checkbox"
                checked={state.routeFilters.dependencies}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    routeFilters: { ...prev.routeFilters, dependencies: e.target.checked },
                  }))
                }
                className="accent-[#10b981]"
              />
              Highlight dependencies
            </label>
            <label className="block space-y-1 text-[#a6afbc]">
              <span className="text-[10.5px]">Completion</span>
              <select
                value={state.routeFilters.completion}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    routeFilters: {
                      ...prev.routeFilters,
                      completion: e.target.value as CompletionFilter,
                    },
                  }))
                }
                className="w-full px-2 py-1 text-[11.5px] bg-[#242932] border border-[#333a47] rounded-[3px] text-[#eceff4]"
              >
                <option value="all">All</option>
                <option value="done">Completed</option>
                <option value="pending">Outstanding</option>
              </select>
            </label>
            <div className="pt-2 border-t border-[#2a303a] space-y-1.5">
              <div className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#848e9d]">
                Compare selection
              </div>
              {state.routes.map((r) => (
                <label key={r.id} className="flex items-center gap-2 cursor-pointer text-[#d5dce6]">
                  <input
                    type="checkbox"
                    checked={state.compareIds.includes(r.id)}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        compareIds: e.target.checked
                          ? Array.from(new Set([...prev.compareIds, r.id]))
                          : prev.compareIds.filter((id) => id !== r.id),
                      }))
                    }
                    className="accent-[#10b981]"
                  />
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: safeColor(r.color) }}
                  />
                  <span className="truncate">{r.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 13 Single-Line Internal Navigation Tabs */}
      <nav
        aria-label="Career Plan sections"
        className="flex items-center gap-0.5 px-2.5 shrink-0 bg-[#181b20] border-b border-[#282e37] overflow-x-auto cp-no-scrollbar"
      >
        {TAB_NAMES.map((tab) => {
          const active = state.tab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setTab(tab)}
              className={`px-2.5 py-2 text-[11.5px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#10b981] text-[#eceff4] font-medium'
                  : 'border-transparent text-[#8f99a8] hover:text-[#dce2eb]'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </nav>

      {/* Matrix Contextual Toolbar */}
      {onMatrix && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 shrink-0 bg-[#16191e] border-b border-[#262b34] overflow-x-auto cp-no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setRouteMode('');
              setLinkFrom(null);
              setTool('select');
              setHint(
                state.locked
                  ? 'Select a block to inspect its requirements.'
                  : 'Drag blocks to reposition them on the matrix.'
              );
            }}
            className={tool === 'select' && !routeMode ? tbBtnActive : tbBtn}
          >
            <MousePointer2 className="w-3 h-3" />
            Select
          </button>
          <button
            type="button"
            onClick={() => {
              setRouteMode('');
              setLinkFrom(null);
              setTool('pan');
              setHint('Drag empty canvas space to pan.');
            }}
            className={tool === 'pan' ? tbBtnActive : tbBtn}
          >
            <Hand className="w-3 h-3" />
            Pan
          </button>
          <button
            type="button"
            onClick={() => {
              setRouteMode('');
              setLinkFrom(null);
              setTool('connect');
              setHint('Select a source block, then select a destination block.');
            }}
            className={tool === 'connect' ? tbBtnActive : tbBtn}
          >
            <Link2 className="w-3 h-3" />
            Connect
          </button>
          <button
            type="button"
            onClick={() => {
              setState((prev) => ({ ...prev, locked: !prev.locked }));
              setTool('select');
              setRouteMode('');
            }}
            className={!state.locked ? tbBtnActive : tbBtn}
          >
            {state.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            {state.locked ? 'Locked' : 'Unlocked'}
          </button>

          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#2563eb] hover:bg-[#1d4ed8] rounded-[3px] text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Add block
          </button>

          <select
            aria-label="Filter by career path"
            value={state.filter}
            onChange={(e) =>
              setState((prev) => ({
                ...prev,
                filter: e.target.value as CareerPlanState['filter'],
              }))
            }
            className="px-2 py-1 text-[11px] bg-[#20242a] border border-[#2f3641] rounded-[3px] text-[#d5dce6] shrink-0"
          >
            {PATH_FILTERS.map((pf) => (
              <option key={pf} value={pf}>
                {pf}
              </option>
            ))}
          </select>

          <span className="h-4 w-px bg-[#2b3038] mx-0.5 shrink-0" />

          <button
            type="button"
            title="Zoom out"
            onClick={() => {
              setFitMode(false);
              setScale((s) => Math.max(0.28, Math.round((s - 0.1) * 100) / 100));
            }}
            className={tbBtn}
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <span className="cp-mono text-[10.5px] text-[#9aa4b2] w-10 text-center shrink-0">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            title="Zoom in"
            onClick={() => {
              setFitMode(false);
              setScale((s) => Math.min(2.4, Math.round((s + 0.1) * 100) / 100));
            }}
            className={tbBtn}
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setFitMode(true)}
            className={fitMode ? tbBtnActive : tbBtn}
          >
            Fit
          </button>

          <span className="flex-1" />

          <button
            type="button"
            onClick={() => void runAction('export-json')}
            className={tbBtn}
          >
            <Download className="w-3 h-3" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className={tbBtn}
          >
            <Upload className="w-3 h-3" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={() => printProgressionMatrix(state)}
            className={tbBtn}
          >
            <Printer className="w-3 h-3" />
            Print / PDF
          </button>
        </div>
      )}

      {/* Hidden JSON Backup Input */}
      <input
        ref={importFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const parsed = JSON.parse(await file.text()) as unknown;
            const res = validateAndNormalizeImport(parsed, 'Route overview');
            if (!res.ok) {
              showToast('error', `Invalid backup file: ${res.error}`);
              return;
            }
            setPendingImport({ filename: file.name, state: res.state });
          } catch {
            showToast('error', 'Unable to read JSON file. Please verify the syntax.');
          }
        }}
      />

      {/* Route Planner Ribbon */}
      {isRoutePlanner && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 shrink-0 bg-[#14171c] border-b border-[#262b34] overflow-x-auto cp-no-scrollbar">
          <button type="button" onClick={handleCreateRoute} className={tbBtn}>
            <Plus className="w-3 h-3" />
            Route
          </button>
          <button
            type="button"
            disabled={!activeRoute || activeRoute.locked}
            onClick={() => activeRoute && handleAddNote(activeRoute.id)}
            className={tbBtn}
          >
            <Plus className="w-3 h-3" />
            Note
          </button>
          <button
            type="button"
            disabled={!activeRoute}
            onClick={() => activeRoute && handleSelectRoute(activeRoute.id, null)}
            className={tbBtn}
          >
            <SlidersHorizontal className="w-3 h-3" />
            Route details
          </button>
          <button
            type="button"
            disabled={!activeRoute || activeRoute.locked}
            onClick={() => handleToggleRouteMode('waypoint')}
            className={routeMode === 'waypoint' ? tbBtnActive : tbBtn}
          >
            <GitBranch className="w-3 h-3" />
            Waypoints
          </button>
          <button
            type="button"
            disabled={!routeInspect?.note || !activeRoute || activeRoute.locked}
            onClick={() => handleToggleRouteMode('note')}
            className={routeMode === 'note' ? tbBtnActive : tbBtn}
          >
            <Link2 className="w-3 h-3" />
            Link note
          </button>
          <button
            type="button"
            onClick={() => {
              setLayersOpen((v) => !v);
              setFiltersOpen(false);
            }}
            className={layersOpen ? tbBtnActive : tbBtn}
          >
            <Layers className="w-3 h-3" />
            Layers
            <ChevronDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setTab('Route comparison')}
            className={tbBtn}
          >
            <Columns2 className="w-3 h-3" />
            Compare
          </button>
          <button
            type="button"
            onClick={() => void runAction('export-markdown')}
            className={tbBtn}
          >
            <Download className="w-3 h-3" />
            Export routes MD
          </button>
        </div>
      )}

      {/* Route Layers Popover */}
      {isRoutePlanner && layersOpen && (
        <div className="relative z-40">
          <div className="absolute left-3 top-1 w-64 bg-[#1d2128] border border-[#363e4b] rounded-[4px] p-3 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between border-b border-[#2a303a] pb-1.5">
              <span className="cp-mono text-[10px] uppercase tracking-[0.06em] text-[#9aa4b2]">
                Diagram layers
              </span>
              <button
                type="button"
                onClick={() => setLayersOpen(false)}
                className="text-[#848e9d] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              [
                ['base', 'Original connections'],
                ['paths', 'Route lines'],
                ['notes', 'Planning note panels'],
                ['links', 'Note connections'],
              ] as Array<[keyof RouteLayers, string]>
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer text-[#d5dce6]">
                <input
                  type="checkbox"
                  checked={state.routeLayers[key]}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      routeLayers: { ...prev.routeLayers, [key]: e.target.checked },
                    }))
                  }
                  className="accent-[#10b981]"
                />
                {label}
              </label>
            ))}
            <div className="pt-2 border-t border-[#2a303a] space-y-1.5">
              <div className="cp-mono text-[9.5px] uppercase tracking-[0.06em] text-[#848e9d]">
                Route overlays
              </div>
              {state.routes.map((r) => (
                <label key={r.id} className="flex items-center gap-2 cursor-pointer text-[#d5dce6]">
                  <input
                    type="checkbox"
                    checked={r.visible}
                    onChange={(e) => handleUpdateRoute(r.id, { visible: e.target.checked })}
                    className="accent-[#10b981]"
                  />
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: safeColor(r.color) }}
                  />
                  <span className="truncate">{r.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Action Desk Busy / Draft Review Banner */}
      {busyAction && (
        <div className="px-4 py-2 shrink-0 bg-[#18212d] border-b border-[#2c3f59] text-[11.5px] text-[#cbd5e1]">
          Running Career Plan analysis ({busyAction})…
        </div>
      )}
      {draft && !busyAction && (
        <section className="px-4 py-2.5 shrink-0 bg-[#171d24] border-b border-[#2f3b49] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <strong className="cp-display text-[12.5px] text-[#eceff4]">{draft.title}</strong>
                <span className="cp-mono text-[9.5px] uppercase text-[#34d399]">
                  {draft.providerLabel}
                </span>
              </div>
              <p className="text-[11px] text-[#96a0ae]">{draft.summary}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {((draft.applyTasks && draft.applyTasks.length > 0) ||
                (draft.applyNote && activeRoute && !activeRoute.locked)) && (
                <button
                  type="button"
                  onClick={handleApplyDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#10b981] hover:bg-[#059669] rounded-[3px] text-[#0b1411] cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  {draft.applyTasks ? 'Sync tasks' : 'Save as note'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(draft.markdown);
                  showToast('success', 'Draft copied to clipboard.');
                }}
                className={tbBtn}
              >
                <Copy className="w-3 h-3" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => bridgeRef.current.sendToAiChat(draft.title, draft.markdown)}
                className={tbBtn}
              >
                <MessageSquare className="w-3 h-3" />
                AI Chat
              </button>
              <button
                type="button"
                onClick={() => setDraft(null)}
                aria-label="Dismiss draft"
                className={tbBtn}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed text-[#d3dae4] bg-[#13171c] border border-[#272e38] rounded-[3px] p-2.5 max-h-44 overflow-y-auto">
            {draft.markdown}
          </pre>
        </section>
      )}

      {/* Main Center Stage + Collapsible Resizable Contextual Inspector */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden relative">
        {onMatrix ? (
          <ProgressionMatrixCanvas
            state={state}
            scale={scale}
            fitMode={fitMode}
            tool={tool}
            linkFrom={linkFrom}
            routeMode={routeMode}
            routeInspect={routeInspect}
            isRoutePlanner={isRoutePlanner}
            addModalOpen={addModalOpen}
            scrollToNoteY={scrollToNoteY}
            onScaleComputed={setScale}
            onSelectNode={handleSelectNode}
            onLinkNode={handleLinkNode}
            onRoutePickNode={handleRoutePickNode}
            onMoveNode={handleMoveNode}
            onSelectRouteNote={(rid, nid) => handleSelectRoute(rid, nid)}
            onToggleNoteCollapse={(rid, nid) => {
              const r = state.routes.find((x) => x.id === rid);
              const n = r?.notes.find((x) => x.id === nid);
              if (n) handleUpdateNote(rid, nid, { collapsed: !n.collapsed });
            }}
            onToggleNoteTask={(rid, nid, tIdx, done) => {
              const r = state.routes.find((x) => x.id === rid);
              const n = r?.notes.find((x) => x.id === nid);
              if (!n) return;
              handleUpdateNote(rid, nid, {
                tasks: n.tasks.map((t, i) => (i === tIdx ? { ...t, done } : t)),
              });
            }}
            onStartLinkFromNote={(rid, nid) => {
              handleSelectRoute(rid, nid);
              handleToggleRouteMode('note');
            }}
            onMoveOrResizeNote={handleUpdateNote}
            onCloseAddModal={() => setAddModalOpen(false)}
            onAddNode={handleAddNode}
          />
        ) : (
          <SecondaryViews
            state={state}
            context={context}
            jobMap={jobMap}
            knowledgeQuery={knowledgeQuery}
            selectedMdIndex={selectedMdIndex}
            onKnowledgeQueryChange={setKnowledgeQuery}
            onSelectMdIndex={setSelectedMdIndex}
            onImportMarkdown={(content) => {
              setState((prev) => ({ ...prev, md: content }));
              setSelectedMdIndex(null);
              showToast('success', 'Updated knowledge base Markdown.');
            }}
            onExportMarkdown={() =>
              triggerTextDownload('2026 Job Problem.md', state.md, 'text/markdown')
            }
            onSetTab={setTab}
            onSelectNode={handleSelectNode}
            onToggleNodeTask={(nodeId, taskIdx, done) => {
              const target = nodeById(state.nodes, nodeId);
              if (!target) return;
              handleUpdateNode(nodeId, {
                tasks: target.tasks.map((t, i) => (i === taskIdx ? { ...t, done } : t)),
              });
            }}
            onSyncTask={handleSyncTask}
            onOpenRouteInPlanner={(rid) => {
              setTab('Route planner');
              handleSelectRoute(rid, null);
            }}
            onInspectRouteNote={(rid, nid) => handleSelectRoute(rid, nid)}
            onAddNoteToRoute={handleAddNote}
            onUpdateNote={handleUpdateNote}
            onUpdateComparison={(rid, field, value) => {
              setState((prev) => ({
                ...prev,
                routes: prev.routes.map((r) =>
                  r.id === rid && !r.locked
                    ? { ...r, comparison: { ...r.comparison, [field]: value } }
                    : r
                ),
              }));
            }}
            onUpdateFinance={handleUpdateFinance}
            onAssignJobToRoute={handleAssignJob}
            onAddGapToRouteNote={handleAddGapToRouteNote}
            onOpenShellTab={(tabId) => bridgeRef.current.openTab(tabId)}
            onOpenInterviewForJob={(job) => {
              if (bridgeRef.current.openInterviewForJob) {
                bridgeRef.current.openInterviewForJob(job);
              } else {
                window.dispatchEvent(
                  new CustomEvent('ce:open-interview-workspace', { detail: job })
                );
              }
            }}
          />
        )}

        {state.inspector && (
          <InspectorPanel
            state={state}
            routeInspect={routeInspect}
            routeMode={routeMode}
            evidenceOptions={context.evidenceOptions}
            width={state.width}
            onClose={() => setState((prev) => ({ ...prev, inspector: false }))}
            onResizeStart={handleInspectorResizeStart}
            onUpdateNode={handleUpdateNode}
            onDeleteNode={handleDeleteNode}
            onSelectNode={handleSelectNode}
            onRemoveEdge={handleRemoveEdge}
            onOpenKnowledgeForSource={handleOpenKnowledgeForSource}
            onSyncTask={handleSyncTask}
            onSelectRoute={handleSelectRoute}
            onUpdateRoute={handleUpdateRoute}
            onDeleteRoute={handleDeleteRoute}
            onDuplicateRoute={handleDuplicateRoute}
            onAddNote={handleAddNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            onAddWaypoint={handleAddWaypoint}
            onMoveWaypoint={handleMoveWaypoint}
            onRemoveWaypoint={handleRemoveWaypoint}
            onAddNoteLink={handleAddNoteLink}
            onUpdateNoteLinkType={handleUpdateNoteLinkType}
            onRemoveNoteLink={handleRemoveNoteLink}
            onToggleNoteAutoLink={handleToggleNoteAutoLink}
            onToggleRouteMode={handleToggleRouteMode}
          />
        )}

        {/* Inline JSON Import Confirmation Modal */}
        {pendingImport && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => setPendingImport(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#1b1e23] border border-[#363e4b] rounded-[4px] p-4 space-y-3"
            >
              <h3 className="cp-display text-[14px] font-semibold text-[#eceff4]">
                Import career plan backup?
              </h3>
              <p className="text-[12px] text-[#a6afbc] leading-relaxed">
                Replace your local Career Plan with <strong className="text-[#eceff4]">{pendingImport.filename}</strong>?
                Validated{' '}
                <span className="cp-mono text-[#34d399]">
                  {pendingImport.state.nodes.length} blocks · {pendingImport.state.edges.length}{' '}
                  links · {pendingImport.state.routes.length} routes
                </span>
                . Other Career Engine workspaces will not be modified.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2a303a]">
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  className={tbBtn}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setState(pendingImport.state);
                    setRouteInspect(null);
                    setRouteMode('');
                    setPendingImport(null);
                    setFitMode(true);
                    showToast('success', 'Imported career plan backup.');
                  }}
                  className="px-3 py-1.5 text-[11.5px] font-medium bg-[#2563eb] hover:bg-[#1d4ed8] rounded-[3px] text-white cursor-pointer"
                >
                  Replace local plan
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Transient Toast */}
        {toast && (
          <div
            role="status"
            className={`absolute bottom-3 left-3.5 z-50 px-3 py-1.5 rounded-[3px] border text-[11.5px] ${
              toast.kind === 'error'
                ? 'bg-[#2f1b1e] border-[#8c3d44] text-rose-100'
                : toast.kind === 'success'
                ? 'bg-[#162922] border-[#2c6650] text-[#dcfce7]'
                : 'bg-[#1e242d] border-[#384354] text-[#e2e8f0]'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* Compact Status Bar */}
      <footer className="flex items-center justify-between gap-3 px-3.5 h-7 shrink-0 bg-[#15181c] border-t border-[#262b34] text-[10.5px] text-[#848e9d]">
        <span className="truncate">{hint}</span>
        <div className="flex items-center gap-3 cp-mono shrink-0">
          <span>
            {positionCount} positions · {milestoneSummary.done}/{milestoneSummary.total} milestones
          </span>
          <span className="text-[#34d399]">{saveLabel}</span>
        </div>
      </footer>
    </div>
  );
};
