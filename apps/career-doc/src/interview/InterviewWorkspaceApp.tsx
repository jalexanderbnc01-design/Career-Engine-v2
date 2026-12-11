import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { runInterviewAction } from './actionRunner';
import { InterviewCanvas } from './components/InterviewCanvas';
import {
  KnowledgeWindowView,
  NotebookWindowView,
  PortfolioWindowView,
  ResumeWindowView,
} from './components/WindowContentViews';
import { WorkspaceViews } from './components/WorkspaceViews';
import {
  DEFAULT_WINDOW_MANAGER,
  INTERVIEW_MODES,
  MANAGED_WINDOW_IDS,
  MANAGED_WINDOW_LABELS,
  MODE_TARGET_TAB,
  NAV_GROUPS,
  RIGHT_DOCK_BASE_TABS,
  TAB_AWARENESS_HINT,
  TAB_SOURCE_CODE,
  WINDOW_TO_RIGHT_TAB,
  WORKSPACE_PRESETS,
} from './constants';
import {
  extractChecklists,
  extractTemplates,
  findSectionByCode,
  parseMarkdownSections,
} from './knowledgeParser';
import {
  buildExportJson,
  buildExportMarkdown,
  computeSessionMetrics,
  createBlankSession,
  loadInterviewStore,
  loadUiCollapseState,
  loadWindowManagerState,
  makeId,
  readSharedCareerSnapshot,
  saveInterviewStore,
  saveUiCollapseState,
  saveWindowManagerState,
  syncTaskToCareerEngine,
  triggerTextDownload,
} from './storage';
import {
  ActionDraftEntry,
  CanvasConvertTarget,
  CanvasNode,
  CareerEngineInterviewBridge,
  InterviewActionId,
  InterviewMode,
  InterviewNavTab,
  InterviewSession,
  InterviewStoreState,
  KnowledgeTemplate,
  LaunchJobPayload,
  ManagedWindowId,
  ReferenceContact,
  RightDockTab,
  SharedCareerSnapshot,
  StructuredItem,
  TargetSettingsPayload,
  UiCollapseState,
  WindowManagerState,
  WindowPlacement,
  WindowRect,
  WorkspacePresetId,
} from './types';

export interface InterviewControllerApi {
  notifyTargetSettings: (payload: TargetSettingsPayload) => void;
  runAction: (actionId: InterviewActionId) => void;
  getExportSnapshot: (mode?: 'employer-safe' | 'internal-backup') => {
    title: string;
    markdown: string;
    json: string;
    company: string;
    position: string;
    employerSafe: boolean;
  };
  openJobSession: (job: LaunchJobPayload) => void;
  setActiveVisible: (visible: boolean) => void;
}

interface InterviewWorkspaceAppProps {
  bridgeRef: React.MutableRefObject<CareerEngineInterviewBridge>;
  controllerRef: React.MutableRefObject<InterviewControllerApi | null>;
}

const RIGHT_TAB_TO_WINDOW: Partial<Record<RightDockTab, ManagedWindowId>> = {
  Canvas: 'canvas',
  Notebook: 'notebook',
  Knowledge: 'knowledge',
  Resume: 'resume',
  Portfolio: 'portfolio',
};

function clampRect(rect: WindowRect, boundsW: number, boundsH: number): WindowRect {
  const safeW = Math.max(260, Math.min(rect.w, Math.max(260, boundsW - 16)));
  const safeH = Math.max(190, Math.min(rect.h, Math.max(190, boundsH - 16)));
  const maxX = Math.max(8, boundsW - safeW - 8);
  const maxY = Math.max(8, boundsH - safeH - 8);
  return {
    x: Math.max(8, Math.min(rect.x, maxX)),
    y: Math.max(8, Math.min(rect.y, maxY)),
    w: safeW,
    h: safeH,
  };
}

export const InterviewWorkspaceApp: React.FC<InterviewWorkspaceAppProps> = ({
  bridgeRef,
  controllerRef,
}) => {
  const workspaceBodyRef = useRef<HTMLDivElement | null>(null);
  const priorOuterRailsRef = useRef<{ left: boolean; right: boolean } | null>(null);
  const priorInnerPanesRef = useRef<{ navCollapsed: boolean; rightCollapsed: boolean } | null>(null);
  const suppressTargetEchoRef = useRef(false);

  const [store, setStore] = useState<InterviewStoreState>(() =>
    loadInterviewStore(bridgeRef.current.getTargetSettings())
  );
  const [wm, setWm] = useState<WindowManagerState>(() => loadWindowManagerState());
  const [ui, setUi] = useState<UiCollapseState>(() => loadUiCollapseState());
  const [snapshot, setSnapshot] = useState<SharedCareerSnapshot>(() =>
    readSharedCareerSnapshot(bridgeRef.current)
  );
  const [saveState, setSaveState] = useState<'saved' | 'error'>('saved');
  const [hostBounds, setHostBounds] = useState<{ w: number; h: number }>({ w: 960, h: 620 });

  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [activeLeftDockWin, setActiveLeftDockWin] = useState<ManagedWindowId | null>(null);
  const [activeBottomDockWin, setActiveBottomDockWin] = useState<ManagedWindowId | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(
    null
  );
  const [dockTaskDraft, setDockTaskDraft] = useState('');

  const storeRef = useRef(store);
  storeRef.current = store;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const notify = useCallback(
    (type: 'success' | 'info' | 'error', text: string) => {
      setToast({ type, text });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const activeSession: InterviewSession = useMemo(
    () => store.sessions.find((s) => s.id === store.activeSessionId) || store.sessions[0],
    [store.activeSessionId, store.sessions]
  );

  const sections = useMemo(
    () => parseMarkdownSections(store.knowledgeMarkdown),
    [store.knowledgeMarkdown]
  );
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;

  const checklists = useMemo(() => extractChecklists(sections), [sections]);
  const templates = useMemo(() => extractTemplates(sections), [sections]);
  const metrics = useMemo(() => computeSessionMetrics(activeSession), [activeSession]);

  // Persist stores
  useEffect(() => {
    const res = saveInterviewStore(store, bridgeRef.current);
    setSaveState(res.ok ? 'saved' : 'error');
  }, [store, bridgeRef]);

  useEffect(() => {
    saveWindowManagerState(wm);
  }, [wm]);

  useEffect(() => {
    saveUiCollapseState(ui);
  }, [ui]);

  // Observe container bounds for strict window clamping
  useEffect(() => {
    const el = workspaceBodyRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box || box.width < 120 || box.height < 120) return;
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      setHostBounds({ w, h });
      setWm((prev) => {
        const nextRects: Record<ManagedWindowId, WindowRect> = { ...prev.rects };
        let changed = false;
        for (const id of MANAGED_WINDOW_IDS) {
          const clamped = clampRect(prev.rects[id], w, h);
          if (
            clamped.x !== prev.rects[id].x ||
            clamped.y !== prev.rects[id].y ||
            clamped.w !== prev.rects[id].w ||
            clamped.h !== prev.rects[id].h
          ) {
            nextRects[id] = clamped;
            changed = true;
          }
        }
        return changed ? { ...prev, rects: nextRects } : prev;
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Listen for storage updates from other Career Engine modules
  useEffect(() => {
    const refresh = () => setSnapshot(readSharedCareerSnapshot(bridgeRef.current));
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [bridgeRef]);

  const updateActiveSession = useCallback(
    (updater: (prev: InterviewSession) => InterviewSession) => {
      setStore((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === prev.activeSessionId
            ? { ...updater(s), updatedAt: new Date().toISOString() }
            : s
        ),
      }));
    },
    []
  );

  const handleHeaderFieldChange = (field: 'company' | 'position' | 'date', value: string) => {
    updateActiveSession((prev) => ({ ...prev, [field]: value }));
    if (!suppressTargetEchoRef.current && (field === 'company' || field === 'position')) {
      bridgeRef.current.syncTargetSettings(
        field === 'company' ? { companyName: value } : { jobTitle: value }
      );
    }
  };

  const handleCopy = useCallback(
    (text: string, label: string) => {
      if (!navigator.clipboard) {
        notify('info', 'Clipboard access unavailable in this browser context.');
        return;
      }
      void navigator.clipboard
        .writeText(text)
        .then(() => notify('success', label))
        .catch(() => notify('error', 'Could not write to clipboard.'));
    },
    [notify]
  );

  const handleAddStructuredItem = useCallback(
    (
      category: StructuredItem['category'],
      text: string,
      opts?: { syncTask?: boolean; source?: StructuredItem['source'] }
    ) => {
      const clean = text.trim();
      if (!clean) return;
      const item: StructuredItem = {
        id: makeId('si'),
        category,
        text: clean,
        isPrivate: category === 'concern' || category === 'gap',
        done: false,
        syncedToWorkspace: false,
        source: opts?.source || 'manual',
        createdAt: new Date().toISOString(),
      };
      if (category === 'task' && opts?.syncTask) {
        const cur = storeRef.current.sessions.find(
          (s) => s.id === storeRef.current.activeSessionId
        );
        const ctx = [cur?.position, cur?.company].filter(Boolean).join(' @ ');
        item.syncedToWorkspace = syncTaskToCareerEngine(bridgeRef.current, item, ctx);
      }
      updateActiveSession((prev) => ({
        ...prev,
        structuredItems: [item, ...prev.structuredItems],
      }));
    },
    [bridgeRef, updateActiveSession]
  );

  const handleConvertCanvasNote = useCallback(
    (node: CanvasNode, target: CanvasConvertTarget) => {
      const clean = node.text.trim();
      if (!clean) {
        notify('info', 'Add text to the canvas note before converting it.');
        return;
      }
      if (target === 'question') {
        const id = makeId('q-cv');
        updateActiveSession((prev) => ({
          ...prev,
          selectedQuestionId: id,
          questions: [
            ...prev.questions,
            {
              id,
              question: clean,
              sourceCode: '12.02',
              hint: 'Converted from visual interview canvas.',
              answer: '',
              isCustom: true,
              isPrivate: node.category === 'Concern',
            },
          ],
        }));
        notify('success', 'Added canvas note to Question & answer bank.');
        return;
      }
      handleAddStructuredItem(target, clean, {
        syncTask: target === 'task',
        source: 'canvas',
      });
      const labels: Record<Exclude<CanvasConvertTarget, 'question'>, string> = {
        requirement: 'employer requirements',
        'employer-response': 'employer responses',
        gap: 'qualification gaps (private)',
        concern: 'professional concerns (private)',
        opportunity: 'career opportunities',
        'follow-up': 'follow-up questions',
        task: 'actionable tasks & synced to Career Engine',
      };
      notify('success', `Converted note into ${labels[target]}.`);
    },
    [handleAddStructuredItem, notify, updateActiveSession]
  );

  // --- Unified 5-Window Manager actions ---
  const bringToFront = useCallback((id: ManagedWindowId) => {
    setWm((prev) => ({
      ...prev,
      zOrder: [...prev.zOrder.filter((w) => w !== id), id],
    }));
  }, []);

  const placeWindow = useCallback(
    (id: ManagedWindowId, nextPlace: WindowPlacement) => {
      setWm((prev) => {
        const next: WindowManagerState = {
          ...prev,
          places: { ...prev.places, [id]: nextPlace },
          lastOpenPlace:
            nextPlace === 'closed' || nextPlace === 'min'
              ? prev.lastOpenPlace
              : { ...prev.lastOpenPlace, [id]: nextPlace },
          zOrder: [...prev.zOrder.filter((w) => w !== id), id],
          maximized: prev.maximized === id && nextPlace !== 'float' ? null : prev.maximized,
          rightTab: nextPlace === 'dock-right' ? WINDOW_TO_RIGHT_TAB[id] : prev.rightTab,
          rects:
            nextPlace === 'float'
              ? { ...prev.rects, [id]: clampRect(prev.rects[id], hostBounds.w, hostBounds.h) }
              : prev.rects,
        };
        return next;
      });
      if (nextPlace === 'dock-right') {
        setUi((prev) => ({ ...prev, rightCollapsed: false }));
      } else if (nextPlace === 'dock-left') {
        setActiveLeftDockWin(id);
      } else if (nextPlace === 'dock-bottom') {
        setActiveBottomDockWin(id);
      }
    },
    [hostBounds.h, hostBounds.w]
  );

  const openOrRestoreWindow = useCallback(
    (id: ManagedWindowId) => {
      const place = wm.places[id];
      if (place === 'closed' || place === 'min') {
        const preferred =
          place === 'closed' && id === 'canvas' ? 'dock-right' : wm.lastOpenPlace[id];
        placeWindow(id, preferred);
      } else if (place === 'dock-right') {
        setUi((prev) => ({ ...prev, rightCollapsed: false }));
        setWm((prev) => ({ ...prev, rightTab: WINDOW_TO_RIGHT_TAB[id] }));
      } else if (place === 'dock-left') {
        setActiveLeftDockWin(id);
      } else if (place === 'dock-bottom') {
        setActiveBottomDockWin(id);
      } else {
        bringToFront(id);
      }
    },
    [bringToFront, placeWindow, wm.lastOpenPlace, wm.places]
  );

  const showRightDockTab = useCallback((tab: RightDockTab) => {
    const mappedWin = RIGHT_TAB_TO_WINDOW[tab];
    setUi((prev) => ({ ...prev, rightCollapsed: false }));
    setWm((prev) => {
      const places = { ...prev.places };
      if (mappedWin) {
        places[mappedWin] = 'dock-right';
      }
      return {
        ...prev,
        places,
        lastOpenPlace: mappedWin
          ? { ...prev.lastOpenPlace, [mappedWin]: 'dock-right' }
          : prev.lastOpenPlace,
        maximized: mappedWin && prev.maximized === mappedWin ? null : prev.maximized,
        rightTab: tab,
      };
    });
  }, []);

  const toggleMaximizeWindow = useCallback((id: ManagedWindowId) => {
    setWm((prev) => ({
      ...prev,
      places: { ...prev.places, [id]: 'float' },
      zOrder: [...prev.zOrder.filter((w) => w !== id), id],
      maximized: prev.maximized === id ? null : id,
    }));
  }, []);

  const togglePinWindow = useCallback((id: ManagedWindowId) => {
    setWm((prev) => ({
      ...prev,
      pinned: { ...prev.pinned, [id]: !prev.pinned[id] },
      zOrder: [...prev.zOrder.filter((w) => w !== id), id],
    }));
  }, []);

  const setFocusMode = useCallback(
    (enabled: boolean) => {
      if (enabled) {
        if (!uiRef.current.focusMode) {
          priorOuterRailsRef.current = bridgeRef.current.getOuterPanelsCollapsed();
          priorInnerPanesRef.current = {
            navCollapsed: uiRef.current.navCollapsed,
            rightCollapsed: uiRef.current.rightCollapsed,
          };
        }
        bridgeRef.current.setOuterPanelsCollapsed({ left: true, right: true });
        setUi((prev) => ({ ...prev, navCollapsed: true, rightCollapsed: true, focusMode: true }));
      } else {
        if (priorOuterRailsRef.current) {
          bridgeRef.current.setOuterPanelsCollapsed(priorOuterRailsRef.current);
          priorOuterRailsRef.current = null;
        }
        const inner = priorInnerPanesRef.current;
        priorInnerPanesRef.current = null;
        setUi((prev) => ({
          ...prev,
          navCollapsed: inner ? inner.navCollapsed : false,
          rightCollapsed: inner ? inner.rightCollapsed : false,
          focusMode: false,
        }));
      }
    },
    [bridgeRef]
  );

  const setMode = useCallback(
    (mode: InterviewMode) => {
      updateActiveSession((prev) => ({ ...prev, mode, tab: MODE_TARGET_TAB[mode] }));
    },
    [updateActiveSession]
  );

  const applyPreset = useCallback(
    (presetId: WorkspacePresetId) => {
      setPresetsOpen(false);
      if (presetId === 'focus-mode') {
        setFocusMode(true);
        notify('info', 'Focus Mode enabled — outer rails and side panes collapsed.');
        return;
      }

      if (uiRef.current.focusMode) {
        setFocusMode(false);
      }

      const basePlaces: Record<ManagedWindowId, WindowPlacement> = {
        resume: 'closed',
        portfolio: 'closed',
        canvas: 'closed',
        knowledge: 'closed',
        notebook: 'closed',
      };

      const presetRightW = Math.min(400, Math.max(300, Math.round(hostBounds.w * 0.36)));

      switch (presetId) {
        case 'general-prep':
          setMode('Prepare');
          basePlaces.knowledge = 'dock-right';
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Knowledge', rightWidth: presetRightW }));
          break;
        case 'live-interview':
          setMode('Live');
          basePlaces.canvas = 'dock-right';
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Canvas', rightWidth: Math.max(360, presetRightW) }));
          break;
        case 'technical-interview':
          setMode('Live');
          basePlaces.resume = 'dock-right';
          basePlaces.portfolio = 'float';
          setUi((p) => ({ ...p, navCollapsed: true, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({
            ...p,
            places: basePlaces,
            maximized: null,
            rightMaximized: false,
            rightTab: 'Resume',
            rightWidth: presetRightW,
            rects: {
              ...p.rects,
              portfolio: clampRect({ x: 32, y: 36, w: 460, h: 430 }, hostBounds.w, hostBounds.h),
            },
          }));
          break;
        case 'employment-history':
          updateActiveSession((p) => ({ ...p, tab: 'Employment history' }));
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Awareness', rightWidth: presetRightW }));
          break;
        case 'company-research':
          updateActiveSession((p) => ({ ...p, tab: 'Knowledge base' }));
          basePlaces.canvas = 'dock-right';
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Canvas', rightWidth: Math.max(360, presetRightW) }));
          break;
        case 'offer-evaluation':
          setMode('Offer evaluation');
          basePlaces.notebook = 'dock-right';
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Notebook', rightWidth: presetRightW }));
          break;
        case 'interview-review':
          setMode('Review');
          basePlaces.notebook = 'dock-right';
          setUi((p) => ({ ...p, navCollapsed: false, rightCollapsed: false, focusMode: false }));
          setWm((p) => ({ ...p, places: basePlaces, maximized: null, rightMaximized: false, rightTab: 'Notebook', rightWidth: presetRightW }));
          break;
      }
      const label = WORKSPACE_PRESETS.find((p) => p.id === presetId)?.label || presetId;
      notify('info', `Applied preset: ${label}.`);
    },
    [hostBounds.h, hostBounds.w, notify, setFocusMode, setMode, updateActiveSession]
  );

  const resetLayout = () => {
    if (ui.focusMode) setFocusMode(false);
    setWm({
      ...DEFAULT_WINDOW_MANAGER,
      rightWidth: Math.min(380, Math.max(300, Math.round(hostBounds.w * 0.35))),
    });
    setUi({ navCollapsed: false, rightCollapsed: false, focusMode: false, groups: {}, cards: {} });
    notify('info', 'Restored default workspace layout.');
  };

  // --- Pointer drag & resize for floating windows and dock dividers ---
  const dragOpRef = useRef<
    | { kind: 'win-move'; id: ManagedWindowId; sx: number; sy: number; ox: number; oy: number }
    | { kind: 'win-resize'; id: ManagedWindowId; sx: number; sy: number; ow: number; oh: number }
    | { kind: 'right-split'; sx: number; ow: number }
    | { kind: 'nav-split'; sx: number; ow: number }
    | { kind: 'bottom-split'; sy: number; oh: number }
    | null
  >(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const op = dragOpRef.current;
      if (!op) return;
      const box = workspaceBodyRef.current?.getBoundingClientRect();
      const bw = box ? Math.round(box.width) : hostBounds.w;
      const bh = box ? Math.round(box.height) : hostBounds.h;

      if (op.kind === 'win-move') {
        setWm((prev) => ({
          ...prev,
          rects: {
            ...prev.rects,
            [op.id]: clampRect(
              { ...prev.rects[op.id], x: op.ox + (e.clientX - op.sx), y: op.oy + (e.clientY - op.sy) },
              bw,
              bh
            ),
          },
        }));
      } else if (op.kind === 'win-resize') {
        setWm((prev) => ({
          ...prev,
          rects: {
            ...prev.rects,
            [op.id]: clampRect(
              {
                ...prev.rects[op.id],
                w: op.ow + (e.clientX - op.sx),
                h: op.oh + (e.clientY - op.sy),
              },
              bw,
              bh
            ),
          },
        }));
      } else if (op.kind === 'right-split') {
        const nextW = Math.max(260, Math.min(Math.round(bw * 0.65), op.ow - (e.clientX - op.sx)));
        setWm((prev) => ({ ...prev, rightWidth: nextW }));
      } else if (op.kind === 'nav-split') {
        const nextW = Math.max(176, Math.min(300, op.ow + (e.clientX - op.sx)));
        setWm((prev) => ({ ...prev, navWidth: nextW }));
      } else if (op.kind === 'bottom-split') {
        const nextH = Math.max(160, Math.min(Math.round(bh * 0.55), op.oh - (e.clientY - op.sy)));
        setWm((prev) => ({ ...prev, bottomDockHeight: nextH }));
      }
    };
    const onUp = () => {
      dragOpRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [hostBounds.h, hostBounds.w]);

  const handleWindowTitleKeyDown = (
    id: ManagedWindowId,
    e: React.KeyboardEvent<HTMLDivElement>
  ) => {
    const step = e.shiftKey ? 28 : 12;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    setWm((prev) => ({
      ...prev,
      rects: {
        ...prev.rects,
        [id]: clampRect(
          { ...prev.rects[id], x: prev.rects[id].x + dx, y: prev.rects[id].y + dy },
          hostBounds.w,
          hostBounds.h
        ),
      },
    }));
  };

  // --- Knowledge & Reference mutations ---
  const handleImportKnowledge = (filename: string, content: string) => {
    if (!content.trim()) return;
    setStore((prev) => {
      const backup = {
        id: makeId('ver'),
        label: `Before importing ${filename}`,
        savedAt: new Date().toISOString(),
        sectionCount: (prev.knowledgeMarkdown.match(/^#{2,4} /gm) || []).length,
        charCount: prev.knowledgeMarkdown.length,
        content: prev.knowledgeMarkdown,
      };
      const imported = {
        id: makeId('ver'),
        label: `Imported · ${filename}`,
        savedAt: new Date().toISOString(),
        sectionCount: (content.match(/^#{2,4} /gm) || []).length,
        charCount: content.length,
        content,
      };
      return {
        ...prev,
        knowledgeTitle: filename,
        knowledgeMarkdown: content,
        knowledgeVersions: [imported, backup, ...prev.knowledgeVersions].slice(0, 15),
      };
    });
    notify('success', `Imported “${filename}” and saved previous snapshot.`);
  };

  const handleSaveKnowledgeSnapshot = (label: string) => {
    setStore((prev) => ({
      ...prev,
      knowledgeVersions: [
        {
          id: makeId('ver'),
          label,
          savedAt: new Date().toISOString(),
          sectionCount: (prev.knowledgeMarkdown.match(/^#{2,4} /gm) || []).length,
          charCount: prev.knowledgeMarkdown.length,
          content: prev.knowledgeMarkdown,
        },
        ...prev.knowledgeVersions,
      ].slice(0, 15),
    }));
    notify('success', `Saved snapshot “${label}”.`);
  };

  const handleRestoreKnowledgeVersion = (versionId: string) => {
    const found = store.knowledgeVersions.find((v) => v.id === versionId);
    if (!found) return;
    setStore((prev) => ({ ...prev, knowledgeMarkdown: found.content }));
    notify('success', `Restored version “${found.label}”.`);
  };

  const handleDeleteKnowledgeVersion = (versionId: string) => {
    setStore((prev) => ({
      ...prev,
      knowledgeVersions: prev.knowledgeVersions.filter((v) => v.id !== versionId),
    }));
    notify('info', 'Removed version snapshot.');
  };

  const handleInsertTemplate = (tpl: KnowledgeTemplate) => {
    if (tpl.target === 'follow-up') {
      updateActiveSession((prev) => ({
        ...prev,
        tab: 'Follow-up',
        mode: 'Follow-up',
        followUp: prev.followUp.trim() ? `${prev.followUp.trim()}\n\n${tpl.body}` : tpl.body,
      }));
      notify('success', 'Inserted template into Follow-up draft.');
    } else {
      updateActiveSession((prev) => {
        const key = `${prev.framework}-Proposal`;
        const fallbackKey = `${prev.framework}-Action`;
        const targetKey = prev.framework === 'Negotiation' ? key : fallbackKey;
        return {
          ...prev,
          tab: 'Communication',
          frameworkParts: { ...prev.frameworkParts, [targetKey]: tpl.body },
        };
      });
      notify('success', 'Inserted template into Communication builder.');
    }
  };

  // --- Export helpers ---
  const handleExport = (kind: 'safe-md' | 'safe-json' | 'internal-md' | 'internal-json') => {
    setExportOpen(false);
    const slug = (activeSession.company || activeSession.position || 'session')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (kind === 'safe-md') {
      triggerTextDownload(
        `interview-${slug}-employer-safe.md`,
        buildExportMarkdown(activeSession, 'employer-safe')
      );
      notify('success', 'Exported employer-safe Markdown (private notes excluded).');
    } else if (kind === 'safe-json') {
      triggerTextDownload(
        `interview-${slug}-employer-safe.json`,
        buildExportJson(activeSession, 'employer-safe'),
        'application/json'
      );
      notify('success', 'Exported employer-safe JSON.');
    } else if (kind === 'internal-md') {
      triggerTextDownload(
        `interview-${slug}-internal-backup.md`,
        buildExportMarkdown(activeSession, 'internal-backup')
      );
      notify('info', 'Exported internal full backup (includes private notes).');
    } else {
      triggerTextDownload(
        `interview-${slug}-internal-backup.json`,
        buildExportJson(activeSession, 'internal-backup'),
        'application/json'
      );
      notify('info', 'Exported internal full JSON backup.');
    }
  };

  // --- Apply an Action Desk draft into session state ---
  const handleApplyDraft = (draft: ActionDraftEntry) => {
    const p = draft.applyPayload;
    if (!p) return;
    const ctx = [activeSession.position, activeSession.company].filter(Boolean).join(' @ ');
    updateActiveSession((prev) => {
      const additions: StructuredItem[] = [];
      const now = new Date().toISOString();
      if (p.requirements) {
        const existing = new Set(prev.structuredItems.map((i) => i.text.toLowerCase()));
        for (const r of p.requirements) {
          if (!existing.has(r.toLowerCase())) {
            additions.push({
              id: makeId('si'),
              category: 'requirement',
              text: r,
              isPrivate: false,
              source: 'action',
              createdAt: now,
            });
          }
        }
      }
      if (p.gaps) {
        const existing = new Set(prev.structuredItems.map((i) => i.text.toLowerCase()));
        for (const g of p.gaps) {
          if (!existing.has(g.toLowerCase())) {
            additions.push({
              id: makeId('si'),
              category: 'gap',
              text: g,
              isPrivate: true,
              source: 'action',
              createdAt: now,
            });
          }
        }
      }
      if (p.tasks) {
        for (const t of p.tasks) {
          const item: StructuredItem = {
            id: makeId('si'),
            category: 'task',
            text: t,
            isPrivate: false,
            done: false,
            syncedToWorkspace: false,
            source: 'action',
            createdAt: now,
          };
          item.syncedToWorkspace = syncTaskToCareerEngine(bridgeRef.current, item, ctx);
          additions.push(item);
        }
      }

      const nextQuestions = p.questions
        ? [
            ...prev.questions,
            ...p.questions
              .filter(
                (nq) =>
                  !prev.questions.some(
                    (eq) => eq.question.toLowerCase() === nq.question.toLowerCase()
                  )
              )
              .map((nq) => ({
                id: makeId('q-ai'),
                question: nq.question,
                sourceCode: nq.sourceCode,
                hint: nq.hint,
                answer: nq.answer || '',
                isCustom: true,
              })),
          ]
        : prev.questions.map((q) =>
            p.selectedAnswer && q.id === p.selectedAnswer.questionId
              ? { ...q, answer: p.selectedAnswer.answer }
              : q
          );

      return {
        ...prev,
        structuredItems: [...additions, ...prev.structuredItems],
        questions: nextQuestions,
        followUp: p.followUpDraft ? p.followUpDraft : prev.followUp,
        records: {
          ...prev.records,
          risks: p.historyNote
            ? [prev.records.risks, p.historyNote].filter(Boolean).join('\n\n')
            : prev.records.risks,
          verification: p.referenceNote
            ? [prev.records.verification, p.referenceNote].filter(Boolean).join('\n\n')
            : prev.records.verification,
        },
        actionDrafts: prev.actionDrafts.map((d) =>
          d.id === draft.id ? { ...d, applied: true } : d
        ),
      };
    });
    notify('success', `Applied “${draft.title}” to active session.`);
  };

  // --- Launch or create a linked job session ---
  const openOrCreateJobSession = useCallback(
    (job: LaunchJobPayload) => {
      const companyNorm = (job.company || '').trim().toLowerCase();
      const posNorm = (job.position || '').trim().toLowerCase();
      const existing = storeRef.current.sessions.find(
        (s) =>
          (job.id && s.linkedAppId === job.id) ||
          (companyNorm &&
            posNorm &&
            s.company.trim().toLowerCase() === companyNorm &&
            s.position.trim().toLowerCase() === posNorm)
      );

      if (existing) {
        setStore((prev) => ({
          ...prev,
          activeSessionId: existing.id,
          sessions: prev.sessions.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  location: job.location || s.location,
                  jobPosting: job.description || s.jobPosting,
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        }));
        notify('info', `Switched to interview session: ${existing.position || existing.company}.`);
      } else {
        const created = createBlankSession({
          company: job.company,
          position: job.position,
          location: job.location || '',
          jobPosting: job.description || '',
          linkedAppId: job.id,
          linkedSource: job.source || 'application',
        });
        setStore((prev) => ({
          ...prev,
          activeSessionId: created.id,
          sessions: [created, ...prev.sessions],
        }));
        notify('success', `Created interview session for ${job.position} at ${job.company}.`);
      }

      suppressTargetEchoRef.current = true;
      bridgeRef.current.syncTargetSettings({
        companyName: job.company,
        jobTitle: job.position,
        ...(job.location ? { location: job.location } : {}),
        ...(job.description ? { jobPosting: job.description } : {}),
      });
      window.setTimeout(() => {
        suppressTargetEchoRef.current = false;
      }, 80);
    },
    [bridgeRef, notify]
  );

  // --- Imperative bridge exposed to outer Career Engine shell ---
  useEffect(() => {
    controllerRef.current = {
      notifyTargetSettings: (payload) => {
        suppressTargetEchoRef.current = true;
        setStore((prev) => ({
          ...prev,
          sessions: prev.sessions.map((s) => {
            if (s.id !== prev.activeSessionId) return s;
            if (
              s.company === payload.companyName &&
              s.position === payload.jobTitle &&
              s.location === payload.location &&
              s.jobPosting === payload.jobPosting
            ) {
              return s;
            }
            return {
              ...s,
              company: payload.companyName,
              position: payload.jobTitle,
              location: payload.location,
              jobPosting: payload.jobPosting,
              updatedAt: new Date().toISOString(),
            };
          }),
        }));
        window.setTimeout(() => {
          suppressTargetEchoRef.current = false;
        }, 50);
      },
      runAction: (actionId) => {
        const cur =
          storeRef.current.sessions.find((s) => s.id === storeRef.current.activeSessionId) ||
          storeRef.current.sessions[0];
        if (!cur) return;
        if (actionId === 'save-session') {
          const res = saveInterviewStore(storeRef.current, bridgeRef.current);
          notify(res.ok ? 'success' : 'error', res.ok ? 'Interview session saved.' : 'Save failed.');
          return;
        }
        if (actionId === 'export-notes') {
          const slug = (cur.company || cur.position || 'session')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-');
          triggerTextDownload(
            `interview-${slug}-employer-safe.md`,
            buildExportMarkdown(cur, 'employer-safe')
          );
          notify('success', 'Exported employer-safe interview notes.');
          return;
        }
        setBusyAction(actionId);
        const freshSnap = readSharedCareerSnapshot(bridgeRef.current);
        setSnapshot(freshSnap);
        void runInterviewAction(actionId, cur, freshSnap, sectionsRef.current)
          .then((draft) => {
            setStore((prev) => ({
              ...prev,
              sessions: prev.sessions.map((s) =>
                s.id === prev.activeSessionId
                  ? {
                      ...s,
                      tab: draft.targetTab || s.tab,
                      actionDrafts: [draft, ...s.actionDrafts].slice(0, 12),
                      updatedAt: new Date().toISOString(),
                    }
                  : s
              ),
            }));
            setActiveDraftId(draft.id);
            notify(
              'success',
              draft.source === 'ai'
                ? `${draft.title} generated via ${draft.providerLabel}.`
                : `${draft.title} drafted locally from workspace data.`
            );
          })
          .finally(() => setBusyAction(null));
      },
      getExportSnapshot: (mode = 'employer-safe') => {
        const cur =
          storeRef.current.sessions.find((s) => s.id === storeRef.current.activeSessionId) ||
          storeRef.current.sessions[0];
        return {
          title: `${cur.position || 'Interview'} — ${cur.company || 'Workspace'}`,
          markdown: buildExportMarkdown(cur, mode),
          json: buildExportJson(cur, mode),
          company: cur.company,
          position: cur.position,
          employerSafe: mode === 'employer-safe',
        };
      },
      openJobSession: openOrCreateJobSession,
      setActiveVisible: (visible) => {
        if (visible) {
          setSnapshot(readSharedCareerSnapshot(bridgeRef.current));
        } else if (uiRef.current.focusMode && priorOuterRailsRef.current) {
          bridgeRef.current.setOuterPanelsCollapsed(priorOuterRailsRef.current);
          priorOuterRailsRef.current = null;
          setUi((prev) => ({ ...prev, focusMode: false }));
        }
      },
    };
  }, [bridgeRef, controllerRef, notify, openOrCreateJobSession]);

  // --- Render helper for any of the 5 managed window contents ---
  const renderManagedWindowBody = (id: ManagedWindowId) => {
    const selectedQ =
      activeSession.questions.find((q) => q.id === activeSession.selectedQuestionId) ||
      activeSession.questions[0];

    switch (id) {
      case 'canvas':
        return (
          <InterviewCanvas
            canvas={activeSession.canvas}
            sessionLabel={[activeSession.position, activeSession.company].filter(Boolean).join(' · ')}
            onChange={(next) => updateActiveSession((prev) => ({ ...prev, canvas: next }))}
            onConvertNote={handleConvertCanvasNote}
            onNotify={notify}
          />
        );
      case 'resume':
        return (
          <ResumeWindowView
            snapshot={snapshot}
            selectedResumeId={activeSession.selectedResumeId}
            onSelectResume={(rid) =>
              updateActiveSession((prev) => ({ ...prev, selectedResumeId: rid }))
            }
            onOpenCareerDoc={() => bridgeRef.current.openTab('resume')}
            onCopy={handleCopy}
            onNotify={notify}
          />
        );
      case 'portfolio':
        return (
          <PortfolioWindowView
            snapshot={snapshot}
            pinnedIds={activeSession.pinnedProjectIds}
            onTogglePin={(pid) =>
              updateActiveSession((prev) => ({
                ...prev,
                pinnedProjectIds: prev.pinnedProjectIds.includes(pid)
                  ? prev.pinnedProjectIds.filter((x) => x !== pid)
                  : [...prev.pinnedProjectIds, pid],
              }))
            }
            onOpenPortfolioTab={() => bridgeRef.current.openTab('portfolio')}
            onCopy={handleCopy}
            onNotify={notify}
          />
        );
      case 'knowledge':
        return (
          <KnowledgeWindowView
            sections={sections}
            initialCode={
              activeSession.tab === 'Question & answer bank' || activeSession.tab === 'Practice'
                ? selectedQ?.sourceCode
                : TAB_SOURCE_CODE[activeSession.tab]
            }
            onOpenFullLibrary={() =>
              updateActiveSession((prev) => ({ ...prev, tab: 'Knowledge base' }))
            }
            onInsertFollowUp={(text) => {
              updateActiveSession((prev) => ({
                ...prev,
                tab: 'Follow-up',
                followUp: prev.followUp.trim() ? `${prev.followUp.trim()}\n\n${text}` : text,
              }));
              notify('success', 'Appended guidance into Follow-up draft.');
            }}
          />
        );
      case 'notebook':
        return (
          <NotebookWindowView
            session={activeSession}
            onUpdateRecord={(k, val) =>
              updateActiveSession((prev) => ({
                ...prev,
                records: { ...prev.records, [k]: val },
              }))
            }
            onSendToCanvas={(text, isPrivate) => {
              const offset = (activeSession.canvas.notes.length % 6) * 24;
              const node: CanvasNode = {
                id: makeId('cn'),
                kind: 'sticky',
                category: isPrivate ? 'General' : 'Follow-up',
                text,
                x: 48 + offset,
                y: 48 + offset,
                w: 220,
                h: 120,
              };
              updateActiveSession((prev) => ({
                ...prev,
                canvas: { ...prev.canvas, notes: [...prev.canvas.notes, node] },
              }));
              showRightDockTab('Canvas');
              notify('success', 'Added note to visual Canvas.');
            }}
            onAddTask={(text) => {
              handleAddStructuredItem('task', text, { syncTask: true });
              notify('success', 'Task added and synced to Career Engine.');
            }}
            onCopy={handleCopy}
          />
        );
    }
  };

  const leftDockedWins = MANAGED_WINDOW_IDS.filter((id) => wm.places[id] === 'dock-left');
  const bottomDockedWins = MANAGED_WINDOW_IDS.filter((id) => wm.places[id] === 'dock-bottom');
  const floatingWins = MANAGED_WINDOW_IDS.filter(
    (id) => wm.places[id] === 'float' || wm.maximized === id
  );

  const resolvedLeftDockWin =
    activeLeftDockWin && leftDockedWins.includes(activeLeftDockWin)
      ? activeLeftDockWin
      : leftDockedWins[0] || null;
  const resolvedBottomDockWin =
    activeBottomDockWin && bottomDockedWins.includes(activeBottomDockWin)
      ? activeBottomDockWin
      : bottomDockedWins[0] || null;

  const rightDockTabs: RightDockTab[] = useMemo(() => {
    const list: RightDockTab[] = [...RIGHT_DOCK_BASE_TABS];
    if (wm.places.resume === 'dock-right' && !list.includes('Resume')) list.push('Resume');
    if (wm.places.portfolio === 'dock-right' && !list.includes('Portfolio')) list.push('Portfolio');
    return list;
  }, [wm.places.portfolio, wm.places.resume]);

  const activeRightManagedWin = RIGHT_TAB_TO_WINDOW[wm.rightTab];
  const activeDraft = activeSession.actionDrafts.find((d) => d.id === activeDraftId) || null;
  const currentSourceCode =
    activeSession.tab === 'Question & answer bank' || activeSession.tab === 'Practice'
      ? activeSession.questions.find((q) => q.id === activeSession.selectedQuestionId)
          ?.sourceCode || '11.08'
      : TAB_SOURCE_CODE[activeSession.tab];
  const currentSourceSection = findSectionByCode(sections, currentSourceCode);
  const sessionTasks = activeSession.structuredItems.filter((i) => i.category === 'task');

  return (
    <div
      className="iw-root relative flex flex-col w-full h-full overflow-hidden bg-[#141619] text-[#ECEFF4]"
      onClick={() => {
        if (sessionMenuOpen) setSessionMenuOpen(false);
        if (presetsOpen) setPresetsOpen(false);
        if (exportOpen) setExportOpen(false);
      }}
    >
      {/* Top Session & Role Control Strip */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#2B3038] bg-[#181B20] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setUi((p) => ({ ...p, navCollapsed: !p.navCollapsed }))}
            aria-expanded={!ui.navCollapsed}
            title={ui.navCollapsed ? 'Show interview sidebar' : 'Hide interview sidebar'}
            className="h-8 w-8 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#323842] text-[#A6AFBC] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            {ui.navCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          {/* Multi-session switcher */}
          <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setSessionMenuOpen((v) => !v);
                setPresetsOpen(false);
                setExportOpen(false);
              }}
              className="h-8 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#323842] text-[12px] font-medium text-[#ECEFF4] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <span>Sessions ({store.sessions.length})</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#7F8998]" />
            </button>
            {sessionMenuOpen && (
              <div className="absolute left-0 top-9 z-50 w-72 rounded-md bg-[#1B1E23] border border-[#343B46] shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-[#2B3038]">
                  <span className="text-[11.5px] font-medium text-[#9AA4B2]">Saved interviews</span>
                  <button
                    type="button"
                    onClick={() => {
                      const target = bridgeRef.current.getTargetSettings();
                      const created = createBlankSession({
                        company: target.companyName,
                        position: target.jobTitle,
                        location: target.location,
                        jobPosting: target.jobPosting,
                        linkedSource: 'manual',
                      });
                      setStore((prev) => ({
                        ...prev,
                        activeSessionId: created.id,
                        sessions: [created, ...prev.sessions],
                      }));
                      setSessionMenuOpen(false);
                      notify('success', 'Started new interview session.');
                    }}
                    className="text-[11.5px] text-[#34D399] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>New session</span>
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-[#252A32]">
                  {store.sessions.map((sess) => {
                    const isActive = sess.id === activeSession.id;
                    const m = computeSessionMetrics(sess);
                    return (
                      <div
                        key={sess.id}
                        className={`px-3 py-2 flex items-center justify-between gap-2 ${
                          isActive ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setStore((prev) => ({ ...prev, activeSessionId: sess.id }));
                            setActiveDraftId(null);
                            setSessionMenuOpen(false);
                            suppressTargetEchoRef.current = true;
                            bridgeRef.current.syncTargetSettings({
                              companyName: sess.company,
                              jobTitle: sess.position,
                              location: sess.location,
                              jobPosting: sess.jobPosting,
                            });
                            window.setTimeout(() => {
                              suppressTargetEchoRef.current = false;
                            }, 60);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-[12.5px] font-medium text-[#ECEFF4] truncate">
                            {sess.position || 'Untitled role'}
                          </div>
                          <div className="text-[11px] text-[#7F8998] truncate iw-mono tabular-nums">
                            {sess.company || 'No company'} · {m.prepPct}% prep
                            {m.fitPct !== null ? ` · ${m.fitPct}% fit` : ''}
                          </div>
                        </button>
                        {store.sessions.length > 1 &&
                          (confirmDeleteSessionId === sess.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setStore((prev) => {
                                  const remaining = prev.sessions.filter((x) => x.id !== sess.id);
                                  return {
                                    ...prev,
                                    sessions: remaining,
                                    activeSessionId:
                                      prev.activeSessionId === sess.id
                                        ? remaining[0].id
                                        : prev.activeSessionId,
                                  };
                                });
                                setConfirmDeleteSessionId(null);
                                notify('info', 'Deleted interview session.');
                              }}
                              className="px-2 py-0.5 rounded bg-[#7A3139] text-[10.5px] text-white cursor-pointer"
                            >
                              Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSessionId(sess.id)}
                              aria-label="Delete session"
                              className="p-1 text-[#7F8998] hover:text-[#F598A1] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <input
            type="text"
            aria-label="Company"
            value={activeSession.company}
            onChange={(e) => handleHeaderFieldChange('company', e.target.value)}
            placeholder="Company"
            className="h-8 min-w-[110px] max-w-[200px] flex-1 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
          <input
            type="text"
            aria-label="Position"
            value={activeSession.position}
            onChange={(e) => handleHeaderFieldChange('position', e.target.value)}
            placeholder="Position"
            className="h-8 min-w-[120px] max-w-[220px] flex-1 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
          <input
            type="date"
            aria-label="Interview date"
            value={activeSession.date}
            onChange={(e) => handleHeaderFieldChange('date', e.target.value)}
            className="h-8 px-2 rounded bg-[#141619] border border-[#2F3540] text-[12px] text-[#DCE1E9] iw-mono shrink-0 focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Presets menu */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setPresetsOpen((v) => !v);
                setSessionMenuOpen(false);
                setExportOpen(false);
              }}
              className="h-8 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#323842] text-[12px] text-[#DCE1E9] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Presets</span>
            </button>
            {presetsOpen && (
              <div className="absolute right-0 top-9 z-50 w-72 rounded-md bg-[#1B1E23] border border-[#343B46] shadow-2xl py-1">
                {WORKSPACE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className="w-full px-3 py-2 text-left hover:bg-[#262B33] cursor-pointer"
                  >
                    <div className="text-[12.5px] font-medium text-[#ECEFF4]">{preset.label}</div>
                    <div className="text-[11px] text-[#7F8998]">{preset.description}</div>
                  </button>
                ))}
                <div className="my-1 border-t border-[#2B3038]" />
                <button
                  type="button"
                  onClick={() => {
                    setPresetsOpen(false);
                    resetLayout();
                  }}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#A6AFBC] hover:bg-[#262B33] hover:text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore default layout</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFocusMode(!ui.focusMode)}
            className={`h-8 px-2.5 rounded border text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
              ui.focusMode
                ? 'bg-[#10B981]/20 border-[#10B981] text-[#34D399]'
                : 'bg-[#22262C] hover:bg-[#2B3038] border-[#323842] text-[#DCE1E9]'
            }`}
            title="Collapse or restore outer Target Settings and Action Desk panels"
          >
            {ui.focusMode ? 'Exit focus' : 'Focus'}
          </button>

          {/* Export boundary menu */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setExportOpen((v) => !v);
                setPresetsOpen(false);
                setSessionMenuOpen(false);
              }}
              className="h-8 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#323842] text-[12px] text-[#DCE1E9] flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
            {exportOpen && (
              <div className="absolute right-0 top-9 z-50 w-64 rounded-md bg-[#1B1E23] border border-[#343B46] shadow-2xl py-1">
                <div className="px-3 py-1 text-[11px] text-[#34D399]">
                  Employer-safe (private excluded)
                </div>
                <button
                  type="button"
                  onClick={() => handleExport('safe-md')}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
                >
                  Brief as Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('safe-json')}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
                >
                  Structured JSON (.json)
                </button>
                <div className="my-1 border-t border-[#2B3038]" />
                <div className="px-3 py-1 text-[11px] text-[#F598A1]">
                  Internal backup (includes private)
                </div>
                <button
                  type="button"
                  onClick={() => handleExport('internal-md')}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
                >
                  Full session Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('internal-json')}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
                >
                  Full session JSON (.json)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setUi((p) => ({ ...p, rightCollapsed: !p.rightCollapsed }))}
            aria-expanded={!ui.rightCollapsed}
            title={ui.rightCollapsed ? 'Show right dock' : 'Hide right dock'}
            className="h-8 w-8 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#323842] text-[#A6AFBC] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            {ui.rightCollapsed ? (
              <PanelRightOpen className="w-4 h-4" />
            ) : (
              <PanelRightClose className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Operating Modes Bar + 4 Tabular Metrics */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5 border-b border-[#2B3038] bg-[#16191D] shrink-0">
        <div
          role="tablist"
          aria-label="Interview operating modes"
          className="flex items-center gap-0.5 p-0.5 rounded bg-[#111316] border border-[#262B33] overflow-x-auto max-w-full"
        >
          {INTERVIEW_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={activeSession.mode === m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded text-[12px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeSession.mode === m
                  ? 'bg-[#242932] text-[#34D399] font-medium'
                  : 'text-[#9AA4B2] hover:text-[#ECEFF4]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-[12px] iw-mono tabular-nums overflow-x-auto">
          <div className="whitespace-nowrap">
            <span className="text-[#7F8998] mr-1.5">Prep</span>
            <span className="font-semibold text-[#ECEFF4]">{metrics.prepPct}%</span>
          </div>
          <span className="text-[#2F3540]" aria-hidden="true">
            ·
          </span>
          <div className="whitespace-nowrap">
            <span className="text-[#7F8998] mr-1.5">Answers</span>
            <span className="font-semibold text-[#ECEFF4]">
              {metrics.answeredCount}/{metrics.questionTotal}
            </span>
          </div>
          <span className="text-[#2F3540]" aria-hidden="true">
            ·
          </span>
          <div className="whitespace-nowrap">
            <span className="text-[#7F8998] mr-1.5">Fit</span>
            <span className="font-semibold text-[#34D399]">
              {metrics.fitPct !== null ? `${metrics.fitPct}%` : '—'}
            </span>
          </div>
          <span className="text-[#2F3540]" aria-hidden="true">
            ·
          </span>
          <div className="whitespace-nowrap">
            <span className="text-[#7F8998] mr-1.5">Guide</span>
            <span className="font-semibold text-[#ECEFF4]">{sections.length}</span>
          </div>
        </div>
      </div>

      {/* Main Container-Bounded Split Area */}
      <div ref={workspaceBodyRef} className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Internal Interview Navigation Sidebar */}
          {!ui.navCollapsed && (
            <>
              <nav
                aria-label="Interview workspace sections"
                style={{ width: wm.navWidth }}
                className="shrink-0 overflow-y-auto border-r border-[#2B3038] bg-[#16191D] py-3 px-2.5 space-y-4"
              >
                {NAV_GROUPS.map((group) => {
                  const collapsed = Boolean(ui.groups[group.label]);
                  return (
                    <div key={group.label}>
                      <button
                        type="button"
                        onClick={() =>
                          setUi((p) => ({
                            ...p,
                            groups: { ...p.groups, [group.label]: !collapsed },
                          }))
                        }
                        aria-expanded={!collapsed}
                        className="w-full flex items-center justify-between px-2 py-1 text-[11.5px] font-medium text-[#7F8998] hover:text-[#DCE1E9] cursor-pointer"
                      >
                        <span>{group.label}</span>
                        {collapsed ? (
                          <ChevronRight className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {!collapsed && (
                        <div className="mt-1 space-y-0.5">
                          {group.items.map((tab) => {
                            const active = activeSession.tab === tab;
                            return (
                              <button
                                key={tab}
                                type="button"
                                onClick={() =>
                                  updateActiveSession((prev) => ({
                                    ...prev,
                                    tab: tab as InterviewNavTab,
                                  }))
                                }
                                className={`w-full text-left px-2.5 py-1.5 rounded text-[12.5px] truncate cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#10B981]/14 text-[#34D399] font-medium'
                                    : 'text-[#B4BCC8] hover:bg-[#1E2228] hover:text-[#ECEFF4]'
                                }`}
                              >
                                {tab}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>
              <div
                role="separator"
                aria-orientation="vertical"
                title="Drag to resize sidebar"
                onPointerDown={(e) => {
                  dragOpRef.current = { kind: 'nav-split', sx: e.clientX, ow: wm.navWidth };
                }}
                className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#10B981]/50 transition-colors"
              />
            </>
          )}

          {/* Optional Left Dock */}
          {resolvedLeftDockWin && (
            <section
              aria-label="Left dock"
              style={{ width: Math.min(wm.leftDockWidth, Math.round(hostBounds.w * 0.36)) }}
              className="shrink-0 flex flex-col border-r border-[#2B3038] bg-[#181B20] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-b border-[#2B3038]">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {leftDockedWins.map((wid) => (
                    <button
                      key={wid}
                      type="button"
                      onClick={() => setActiveLeftDockWin(wid)}
                      className={`px-2 py-0.5 rounded text-[11.5px] whitespace-nowrap cursor-pointer ${
                        resolvedLeftDockWin === wid
                          ? 'bg-[#252A32] text-[#34D399] font-medium'
                          : 'text-[#9AA4B2] hover:text-white'
                      }`}
                    >
                      {MANAGED_WINDOW_LABELS[wid]}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="Float window"
                    onClick={() => placeWindow(resolvedLeftDockWin, 'float')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Dock right"
                    onClick={() => placeWindow(resolvedLeftDockWin, 'dock-right')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <PanelRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Close"
                    onClick={() => placeWindow(resolvedLeftDockWin, 'closed')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                {renderManagedWindowBody(resolvedLeftDockWin)}
              </div>
            </section>
          )}

          {/* Center Independently Scrollable Grid Workspace */}
          {!wm.rightMaximized && (
            <main className="flex-1 min-w-0 overflow-y-auto p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-[#ECEFF4] iw-display">
                    {activeSession.tab}
                  </h2>
                  <p className="text-[12px] text-[#7F8998] mt-0.5">
                    {activeSession.position || 'Target position'}
                    {activeSession.company ? ` · ${activeSession.company}` : ''}
                    {activeSession.location ? ` · ${activeSession.location}` : ''}
                  </p>
                </div>
                {busyAction && (
                  <span className="text-[12px] text-[#34D399]">
                    Preparing structured draft…
                  </span>
                )}
              </div>

              {/* Action Desk generated draft output card */}
              {activeDraft && (
                <section className="rounded-md bg-[#1B1E23] border border-[#10B981]/50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-[14px] font-semibold text-[#ECEFF4]">
                        {activeDraft.title}
                      </h3>
                      <p className="text-[11.5px] text-[#8E98A8] mt-0.5">
                        {activeDraft.providerLabel} · {activeDraft.summary}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {activeDraft.applyPayload && (
                        <button
                          type="button"
                          disabled={activeDraft.applied}
                          onClick={() => handleApplyDraft(activeDraft)}
                          className="h-7 px-2.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-[11.5px] font-medium text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" />
                          <span>{activeDraft.applied ? 'Applied' : 'Apply to session'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(activeDraft.markdown, `Copied ${activeDraft.title}.`)
                        }
                        className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          bridgeRef.current.sendToAiChat(
                            `Refine this ${activeDraft.title} for ${activeSession.position || 'my target role'} at ${activeSession.company || 'the employer'} using only verified details.`,
                            activeDraft.markdown
                          )
                        }
                        className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#34D399] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        <span>AI Chat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDraftId(null)}
                        aria-label="Dismiss draft"
                        className="h-7 w-7 rounded hover:bg-[#262B33] text-[#8E98A8] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <pre className="p-3 rounded bg-[#141619] border border-[#252A32] text-[12.5px] leading-[1.6] text-[#D2D8E0] whitespace-pre-wrap max-h-60 overflow-y-auto font-sans">
                    {activeDraft.markdown}
                  </pre>
                </section>
              )}

              <WorkspaceViews
                session={activeSession}
                snapshot={snapshot}
                sections={sections}
                checklists={checklists}
                templates={templates}
                knowledgeTitle={store.knowledgeTitle}
                knowledgeVersions={store.knowledgeVersions}
                references={store.references}
                collapsedCards={ui.cards}
                onToggleCard={(cardId) =>
                  setUi((p) => ({ ...p, cards: { ...p.cards, [cardId]: !p.cards[cardId] } }))
                }
                onUpdateSession={updateActiveSession}
                onAddStructuredItem={handleAddStructuredItem}
                onToggleTaskDone={(itemId) =>
                  updateActiveSession((prev) => ({
                    ...prev,
                    structuredItems: prev.structuredItems.map((i) =>
                      i.id === itemId ? { ...i, done: !i.done } : i
                    ),
                  }))
                }
                onRemoveStructuredItem={(itemId) =>
                  updateActiveSession((prev) => ({
                    ...prev,
                    structuredItems: prev.structuredItems.filter((i) => i.id !== itemId),
                  }))
                }
                onSyncTaskNow={(item) => {
                  const ctx = [activeSession.position, activeSession.company]
                    .filter(Boolean)
                    .join(' @ ');
                  const ok = syncTaskToCareerEngine(bridgeRef.current, item, ctx);
                  if (ok) {
                    updateActiveSession((prev) => ({
                      ...prev,
                      structuredItems: prev.structuredItems.map((i) =>
                        i.id === item.id ? { ...i, syncedToWorkspace: true } : i
                      ),
                    }));
                    notify('success', 'Task synced to Career Engine workspace.');
                  }
                }}
                onImportKnowledge={handleImportKnowledge}
                onSaveKnowledgeSnapshot={handleSaveKnowledgeSnapshot}
                onRestoreKnowledgeVersion={handleRestoreKnowledgeVersion}
                onDeleteKnowledgeVersion={handleDeleteKnowledgeVersion}
                onInsertTemplate={handleInsertTemplate}
                onAddReference={(ref: Omit<ReferenceContact, 'id'>) => {
                  setStore((prev) => ({
                    ...prev,
                    references: [{ ...ref, id: makeId('ref') }, ...prev.references],
                  }));
                  notify('success', `Saved reference ${ref.name}.`);
                }}
                onUpdateReferenceStatus={(id, status) =>
                  setStore((prev) => ({
                    ...prev,
                    references: prev.references.map((r) =>
                      r.id === id ? { ...r, consentStatus: status } : r
                    ),
                  }))
                }
                onRemoveReference={(id) =>
                  setStore((prev) => ({
                    ...prev,
                    references: prev.references.filter((r) => r.id !== id),
                  }))
                }
                onCopy={handleCopy}
                onExportEmployerSafe={() => handleExport('safe-md')}
                onOpenWindow={openOrRestoreWindow}
                onOpenJobSession={(opp) =>
                  openOrCreateJobSession({
                    id: opp.id,
                    company: opp.company,
                    position: opp.position,
                    location: opp.location,
                    description: opp.description,
                    source: opp.kind,
                  })
                }
              />
            </main>
          )}

          {/* Contextual Resizable Right Dock */}
          {!ui.rightCollapsed && (
            <>
              {!wm.rightMaximized && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  title="Drag to resize right dock"
                  onPointerDown={(e) => {
                    dragOpRef.current = { kind: 'right-split', sx: e.clientX, ow: wm.rightWidth };
                  }}
                  className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#10B981]/50 transition-colors"
                />
              )}
              <aside
                aria-label="Contextual interview dock"
                style={wm.rightMaximized ? undefined : { width: Math.min(wm.rightWidth, Math.max(260, hostBounds.w - 260)) }}
                className={`${
                  wm.rightMaximized ? 'flex-1' : 'shrink-0'
                } flex flex-col border-l border-[#2B3038] bg-[#181B20] overflow-hidden`}
              >
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[#2B3038] shrink-0">
                  <span className="text-[12px] font-semibold text-[#DCE1E9] truncate">
                    {wm.rightTab}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {activeRightManagedWin && (
                      <>
                        <button
                          type="button"
                          title="Undock into floating window"
                          onClick={() => placeWindow(activeRightManagedWin, 'float')}
                          className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Dock left"
                          onClick={() => placeWindow(activeRightManagedWin, 'dock-left')}
                          className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                        >
                          <PanelLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Dock bottom"
                          onClick={() => placeWindow(activeRightManagedWin, 'dock-bottom')}
                          className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                        >
                          <PanelBottom className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      title={wm.rightMaximized ? 'Restore dock width' : 'Expand dock within workspace'}
                      onClick={() =>
                        setWm((p) => ({ ...p, rightMaximized: !p.rightMaximized }))
                      }
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      {wm.rightMaximized ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Hide right dock"
                      onClick={() => {
                        setWm((p) => ({ ...p, rightMaximized: false }));
                        setUi((p) => ({ ...p, rightCollapsed: true }));
                      }}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Right Dock Tab Bar */}
                <div
                  role="tablist"
                  aria-label="Dock tool panels"
                  className="flex items-center gap-0.5 px-2 py-1 border-b border-[#2B3038] bg-[#15181C] overflow-x-auto shrink-0"
                >
                  {rightDockTabs.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={wm.rightTab === tab}
                      onClick={() => showRightDockTab(tab)}
                      className={`px-2 py-1 rounded text-[11.5px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        wm.rightTab === tab
                          ? 'bg-[#252A32] text-[#34D399] font-medium'
                          : 'text-[#8E98A8] hover:text-[#ECEFF4]'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-0 overflow-hidden">
                  {activeRightManagedWin ? (
                    renderManagedWindowBody(activeRightManagedWin)
                  ) : wm.rightTab === 'Awareness' ? (
                    <div className="p-3.5 overflow-y-auto h-full space-y-4 text-[12.5px]">
                      <div className="space-y-2">
                        <div className="text-[11.5px] font-medium text-[#34D399]">
                          Current focus
                        </div>
                        <p className="text-[#D2D8E0] leading-[1.6]">
                          {TAB_AWARENESS_HINT[activeSession.tab]}
                        </p>
                        <label className="flex items-start gap-2 pt-1 text-[12px] text-[#A6AFBC] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeSession.checks.pause)}
                            onChange={(e) =>
                              updateActiveSession((prev) => ({
                                ...prev,
                                checks: { ...prev.checks, pause: e.target.checked },
                              }))
                            }
                            className="mt-0.5 accent-[#10B981] cursor-pointer"
                          />
                          <span>
                            Listen fully, answer concisely, and ask for clarification when needed.
                          </span>
                        </label>
                      </div>

                      <div className="pt-3 border-t border-[#2B3038] space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[#ECEFF4]">
                            Knowledge reference
                          </span>
                          <span className="text-[11px] text-[#7F8998] iw-mono">
                            MD {currentSourceCode}
                          </span>
                        </div>
                        <div className="text-[12px] text-[#9AA4B2]">
                          {currentSourceSection?.title || 'Section unavailable'}
                        </div>
                        <div className="mt-1.5 p-2.5 rounded bg-[#141619] border border-[#252A32] text-[12px] leading-[1.55] text-[#C5CCD6] whitespace-pre-wrap max-h-56 overflow-y-auto">
                          {currentSourceSection?.body ||
                            'Import a Markdown guide containing this section.'}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#2B3038] space-y-1.5">
                        <div className="flex items-baseline justify-between">
                          <span className="text-[12px] font-semibold text-[#ECEFF4]">
                            Quick note
                          </span>
                          <span className="text-[11px] text-[#7F8998]">Private</span>
                        </div>
                        <textarea
                          value={activeSession.records.quick}
                          onChange={(e) =>
                            updateActiveSession((prev) => ({
                              ...prev,
                              records: { ...prev.records, quick: e.target.value },
                            }))
                          }
                          placeholder="Jot rapid call reminders…"
                          className="w-full min-h-[88px] rounded bg-[#141619] border border-[#2F3540] p-2.5 text-[12.5px] leading-[1.5] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
                        />
                      </div>
                    </div>
                  ) : wm.rightTab === 'Questions' ? (
                    <div className="p-3 overflow-y-auto h-full divide-y divide-[#252A32]">
                      {activeSession.questions.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() =>
                            updateActiveSession((prev) => ({
                              ...prev,
                              selectedQuestionId: q.id,
                              tab:
                                prev.tab === 'Practice' ? 'Practice' : 'Question & answer bank',
                            }))
                          }
                          className="w-full py-2.5 text-left hover:bg-[#20242B] px-1.5 -mx-1.5 rounded cursor-pointer"
                        >
                          <div className="text-[12.5px] text-[#ECEFF4] font-medium">
                            {q.question}
                          </div>
                          <div className="text-[11px] text-[#7F8998] iw-mono mt-0.5">
                            {q.answer.trim() ? 'Prepared' : 'Needs draft'} · MD {q.sourceCode}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : wm.rightTab === 'Documents' ? (
                    <div className="p-3.5 overflow-y-auto h-full space-y-3 text-[12.5px]">
                      <p className="text-[#8E98A8]">
                        Launch synced Career Engine viewers docked here or as container-bounded
                        floating windows.
                      </p>
                      {(
                        [
                          [
                            'resume',
                            'Resume viewer',
                            `${snapshot.resumes.length} synced · Career Doc & Profile`,
                          ],
                          [
                            'portfolio',
                            'Portfolio projects',
                            `${snapshot.projects.length} synced · ${activeSession.pinnedProjectIds.length} pinned`,
                          ],
                          [
                            'knowledge',
                            'Knowledge guide',
                            `${sections.length} indexed sections`,
                          ],
                          ['canvas', 'Visual canvas', `${activeSession.canvas.notes.length} notes`],
                          ['notebook', 'Session notebook', 'Private + employer-safe pads'],
                        ] as const
                      ).map(([id, title, sub]) => (
                        <div
                          key={id}
                          className="py-2.5 border-b border-[#252A32] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-[#ECEFF4]">{title}</div>
                            <div className="text-[11px] text-[#7F8998] truncate">{sub}</div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => placeWindow(id, 'dock-right')}
                              className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] text-[11px] text-[#DCE1E9] cursor-pointer"
                            >
                              Dock
                            </button>
                            <button
                              type="button"
                              onClick={() => placeWindow(id, 'float')}
                              className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] text-[11px] text-[#34D399] cursor-pointer"
                            >
                              Float
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 overflow-y-auto h-full space-y-3 text-[12.5px]">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!dockTaskDraft.trim()) return;
                          handleAddStructuredItem('task', dockTaskDraft.trim(), { syncTask: true });
                          setDockTaskDraft('');
                          notify('success', 'Task added and synced.');
                        }}
                        className="flex gap-1.5"
                      >
                        <input
                          type="text"
                          value={dockTaskDraft}
                          onChange={(e) => setDockTaskDraft(e.target.value)}
                          placeholder="Add task (syncs to Career Engine)…"
                          className="flex-1 min-w-0 h-8 px-2 rounded bg-[#141619] border border-[#2F3540] text-[12px] text-[#ECEFF4]"
                        />
                        <button
                          type="submit"
                          className="h-8 px-2.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] text-white cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                      {sessionTasks.length > 0 ? (
                        <div className="divide-y divide-[#252A32]">
                          {sessionTasks.map((t) => (
                            <label
                              key={t.id}
                              className="py-2 flex items-start gap-2 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(t.done)}
                                onChange={() =>
                                  updateActiveSession((prev) => ({
                                    ...prev,
                                    structuredItems: prev.structuredItems.map((i) =>
                                      i.id === t.id ? { ...i, done: !i.done } : i
                                    ),
                                  }))
                                }
                                className="mt-0.5 accent-[#10B981]"
                              />
                              <span
                                className={
                                  t.done ? 'line-through text-[#7F8998]' : 'text-[#DCE1E9]'
                                }
                              >
                                {t.text}
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[#8E98A8]">
                          Tasks created here or converted from Canvas notes stay synced with Career
                          Engine.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </aside>
            </>
          )}
        </div>

        {/* Optional Bottom Dock */}
        {resolvedBottomDockWin && (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              title="Drag to resize bottom dock"
              onPointerDown={(e) => {
                dragOpRef.current = {
                  kind: 'bottom-split',
                  sy: e.clientY,
                  oh: wm.bottomDockHeight,
                };
              }}
              className="h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-[#10B981]/50 transition-colors"
            />
            <section
              aria-label="Bottom dock"
              style={{ height: wm.bottomDockHeight }}
              className="shrink-0 flex flex-col border-t border-[#2B3038] bg-[#181B20] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-2.5 py-1 border-b border-[#2B3038]">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {bottomDockedWins.map((wid) => (
                    <button
                      key={wid}
                      type="button"
                      onClick={() => setActiveBottomDockWin(wid)}
                      className={`px-2 py-0.5 rounded text-[11.5px] whitespace-nowrap cursor-pointer ${
                        resolvedBottomDockWin === wid
                          ? 'bg-[#252A32] text-[#34D399] font-medium'
                          : 'text-[#9AA4B2] hover:text-white'
                      }`}
                    >
                      {MANAGED_WINDOW_LABELS[wid]}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title="Float window"
                    onClick={() => placeWindow(resolvedBottomDockWin, 'float')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Dock right"
                    onClick={() => placeWindow(resolvedBottomDockWin, 'dock-right')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <PanelRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Close"
                    onClick={() => placeWindow(resolvedBottomDockWin, 'closed')}
                    className="p-1 text-[#8E98A8] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                {renderManagedWindowBody(resolvedBottomDockWin)}
              </div>
            </section>
          </>
        )}

        {/* Strictly Container-Bounded Floating & Maximized Window Layer */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-30">
          {floatingWins.map((id) => {
            const isMax = wm.maximized === id;
            const isPinned = wm.pinned[id];
            const zIndex = (isPinned ? 20 : 10) + wm.zOrder.indexOf(id);
            const rect = clampRect(wm.rects[id], hostBounds.w, hostBounds.h);

            return (
              <section
                key={id}
                aria-label={`${MANAGED_WINDOW_LABELS[id]} window`}
                onPointerDown={() => bringToFront(id)}
                style={
                  isMax
                    ? { inset: 8, zIndex: 40 }
                    : { left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex }
                }
                className="absolute pointer-events-auto flex flex-col rounded-md bg-[#1B1E23] border border-[#3A414D] shadow-2xl overflow-hidden"
              >
                <div
                  tabIndex={0}
                  onKeyDown={(e) => handleWindowTitleKeyDown(id, e)}
                  onPointerDown={(e) => {
                    if (isMax || (e.target as HTMLElement).closest('button')) return;
                    dragOpRef.current = {
                      kind: 'win-move',
                      id,
                      sx: e.clientX,
                      sy: e.clientY,
                      ox: rect.x,
                      oy: rect.y,
                    };
                  }}
                  title="Drag to move inside workspace; arrow keys also move"
                  className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[#2B3038] bg-[#16191D] cursor-move shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#10B981]"
                >
                  <div className="text-[12.5px] font-semibold text-[#ECEFF4] truncate">
                    {MANAGED_WINDOW_LABELS[id]}
                    {isPinned && (
                      <span className="ml-1.5 text-[11px] font-normal text-[#34D399]">Pinned</span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title="Dock left"
                      onClick={() => placeWindow(id, 'dock-left')}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <PanelLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Dock right"
                      onClick={() => placeWindow(id, 'dock-right')}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <PanelRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Dock bottom"
                      onClick={() => placeWindow(id, 'dock-bottom')}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <PanelBottom className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={isPinned ? 'Unpin window' : 'Pin on top'}
                      onClick={() => togglePinWindow(id)}
                      className={`p-1 rounded hover:bg-[#262B33] cursor-pointer ${
                        isPinned ? 'text-[#34D399]' : 'text-[#8E98A8] hover:text-white'
                      }`}
                    >
                      {isPinned ? (
                        <PinOff className="w-3.5 h-3.5" />
                      ) : (
                        <Pin className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Minimize to taskbar"
                      onClick={() => placeWindow(id, 'min')}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={isMax ? 'Restore size' : 'Maximize inside workspace'}
                      onClick={() => toggleMaximizeWindow(id)}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      {isMax ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Close window"
                      onClick={() => placeWindow(id, 'closed')}
                      className="p-1 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden bg-[#181B20]">
                  {renderManagedWindowBody(id)}
                </div>
                {!isMax && (
                  <div
                    title="Drag to resize window"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragOpRef.current = {
                        kind: 'win-resize',
                        id,
                        sx: e.clientX,
                        sy: e.clientY,
                        ow: rect.w,
                        oh: rect.h,
                      };
                    }}
                    className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-[#7F8998]"
                  >
                    <svg viewBox="0 0 12 12" className="w-3 h-3">
                      <path d="M10 2L2 10M10 6L6 10" stroke="currentColor" strokeWidth="1.25" />
                    </svg>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Non-blocking in-workspace toast */}
        {toast && (
          <div
            role="status"
            className={`absolute right-3 bottom-3 z-50 px-3 py-1.5 rounded-md border text-[12px] shadow-xl max-w-sm ${
              toast.type === 'success'
                ? 'bg-[#162620] border-[#25674D] text-[#A7F3D0]'
                : toast.type === 'error'
                ? 'bg-[#2B1B1D] border-[#7A3139] text-[#FECDD3]'
                : 'bg-[#1E232B] border-[#38404E] text-[#DCE1E9]'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* Compact Bottom Window Manager Taskbar */}
      <footer
        aria-label="Window manager taskbar"
        className="h-9 px-3 border-t border-[#2B3038] bg-[#16191D] flex items-center justify-between gap-2 shrink-0 overflow-x-auto"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          {MANAGED_WINDOW_IDS.map((id) => {
            const place = wm.places[id];
            const open = place !== 'closed';
            const stateHint =
              place === 'min'
                ? ' · min'
                : place === 'float'
                ? ' · float'
                : place === 'dock-left'
                ? ' · left'
                : place === 'dock-bottom'
                ? ' · bottom'
                : place === 'dock-right'
                ? ' · dock'
                : '';
            return (
              <button
                key={id}
                type="button"
                onClick={() => openOrRestoreWindow(id)}
                className={`h-6 px-2.5 rounded text-[11.5px] border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  open
                    ? 'bg-[#222730] border-[#343C4A] text-[#ECEFF4]'
                    : 'bg-transparent border-transparent text-[#8E98A8] hover:text-[#ECEFF4] hover:bg-[#1E2228]'
                }`}
              >
                <span>{MANAGED_WINDOW_LABELS[id]}</span>
                {stateHint && <span className="text-[#34D399]">{stateHint}</span>}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[#7F8998] whitespace-nowrap shrink-0">
          {ui.rightCollapsed && (
            <button
              type="button"
              onClick={() => setUi((p) => ({ ...p, rightCollapsed: false }))}
              className="text-[#34D399] hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3" />
              <span>Show right dock</span>
            </button>
          )}
          <span className="iw-mono">
            {saveState === 'saved' ? 'Saved locally' : 'Storage full — export backup'}
          </span>
        </div>
      </footer>
    </div>
  );
};
