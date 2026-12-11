import { SEED_KNOWLEDGE_MARKDOWN } from '../interview/seedKnowledge';
import {
  computeSkillMatch,
  INTERVIEW_ANALYTICS_KEY,
  INTERVIEW_STORE_KEY,
  makeId,
  readSharedCareerSnapshot,
  triggerTextDownload,
} from '../interview/storage';
import type { InterviewAnalyticsSummary, InterviewStoreState } from '../interview/types';
import {
  ASSESSMENT_DEFS,
  COMPARE_FIELDS,
  DEVELOPMENT_DEFS,
  GRADE_SEED,
  GRID_TOP_Y,
  JOB_ROUTES_KEY,
  LINK_STYLE_META,
  LINK_TYPES,
  MATRIX_COLUMNS,
  MATRIX_H,
  MATRIX_W,
  NOTE_TAB_MAP,
  NOTE_TYPES,
  PATH_FILTERS,
  PRIVATE_NOTE_TYPES,
  ROUTE_COLORS,
  ROUTE_GUTTER,
  ROUTE_PRIORITY_OPTIONS,
  ROUTE_STATUS_OPTIONS,
  rowY,
  SOURCE_MAP,
  STATUS_OPTIONS,
  STORAGE_KEY,
  SUMMARY_KEY,
  TAB_NAMES,
  TASKS_KEY,
  TRACK_OPTIONS,
} from './constants';
import type {
  CareerEngineCareerPlanBridge,
  CareerPlanContextData,
  CareerPlanState,
  CareerPlanSummary,
  CareerPlanTab,
  CareerRoute,
  CareerTrack,
  EvidenceLink,
  FinanceRecord,
  IncomingJobRoutePayload,
  InterviewGapSignal,
  JobRouteAssignment,
  JobRouteMap,
  LinkType,
  MdSection,
  NodeKind,
  NodeStatus,
  NoteType,
  PlanEdge,
  PlanNode,
  PlanTask,
  ProfileEvidenceOption,
  RouteNote,
  RouteNoteLink,
  RouteStats,
  SharedJobOption,
} from './types';
import { safeJsonParse } from '../core/shared/safeJson';
import { readMainUiWorkspace } from '../core/shared/mainUiStorage';

const CANONICAL_PROFILE_KEY = 'career_engine_canonical_profile_v1';
const MAIN_UI_WORKSPACE_KEY = 'xelime-career-workspace-v2';
const STANDALONE_STORE_KEY = 'career_engine_standalone_store_v1';
const SAVED_JOBS_CANDIDATE_KEYS = [
  'columbus_jobs_saved_v1',
  'career_engine_saved_jobs_v1',
  'career_engine_columbus_saved_jobs_v1',
];



export function uid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return makeId('cp');
}

export function safeColor(value: string | undefined | null): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim()
    : ROUTE_COLORS[0];
}

export function safeHttpUrl(value: string | undefined | null): string {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function formatMoney(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(Number.isFinite(value) ? value : 0);
}

export function gradeCode(level: number): string {
  return `L${String(Math.max(0, Math.round(level))).padStart(2, '0')}`;
}

export function nodeById(nodes: PlanNode[], id: string | null | undefined): PlanNode | undefined {
  if (!id) return undefined;
  return nodes.find((n) => n.id === id);
}

export function routeNodeLabel(nodes: PlanNode[], id: string): string {
  const n = nodeById(nodes, id);
  return n ? `${gradeCode(n.level)} · ${n.title}` : 'Missing block';
}

export function createNote(
  title: string,
  body: string,
  y: number,
  links: string[] = [],
  tasks: string[] = [],
  type: NoteType = 'Strategy'
): RouteNote {
  return {
    id: uid(),
    title,
    body,
    type,
    x: 12,
    y,
    w: 234,
    h: 190,
    collapsed: false,
    autoLink: true,
    links: links.map((to) => ({ to, type: 'Reference' })),
    tasks: tasks.map((text) => ({ text, done: false })),
  };
}

export function createRoute(
  name: string,
  color: string,
  waypoints: string[],
  objective: string,
  notes: RouteNote[] = []
): CareerRoute {
  return {
    id: uid(),
    name,
    color: safeColor(color),
    waypoints,
    objective,
    notes,
    visible: true,
    locked: false,
    status: 'Planned',
    priority: 'Medium',
    duration: '',
    risks: '',
    documents: '',
    comparison: {},
  };
}

export function syncRouteNotesForRoute(nodes: PlanNode[], route: CareerRoute): CareerRoute {
  if (route.locked) return route;
  const nodeIds = new Set(nodes.map((n) => n.id));
  const nextNotes = route.notes.map((note) => {
    if (note.autoLink === false) return note;
    const manual = note.links.filter((l) => !l.auto);
    const autoLinks: RouteNoteLink[] = route.waypoints
      .filter((id) => nodeIds.has(id) && !manual.some((l) => l.to === id))
      .map((to) => ({ to, type: 'Reference', auto: true }));
    return { ...note, links: [...manual, ...autoLinks] };
  });
  return { ...route, notes: nextNotes };
}

export function createSeedNodesAndEdges(): { nodes: PlanNode[]; edges: PlanEdge[] } {
  const nodes: PlanNode[] = [];
  const edges: PlanEdge[] = [];

  for (const row of GRADE_SEED) {
    const pos: PlanNode = {
      id: `p${row.level}`,
      type: 'position',
      level: row.level,
      title: row.title,
      sub: row.sub,
      status: row.status,
      track: row.track,
      x: 76,
      y: rowY(row.level) + 7,
      w: 235,
      h: 40,
      notes: '',
      evidence: '',
      duration: '',
      tasks: row.tasks.map((text) => ({ text, done: false })),
      source: SOURCE_MAP[row.level] || '',
      evidenceLinks: [],
    };
    nodes.push(pos);

    let last = pos.id;
    row.assessments.forEach((code, idx) => {
      const def = ASSESSMENT_DEFS[code] || [code, ''];
      const id = `a${row.level}-${idx}`;
      nodes.push({
        id,
        type: 'assessment',
        level: row.level,
        title: code,
        sub: def[0],
        status: 'planned',
        track: 'All',
        x: 346 + idx * 108,
        y: rowY(row.level) + 9,
        w: 88,
        h: 36,
        notes: def[1],
        evidence: '',
        duration: '',
        tasks: [{ text: 'Record supporting evidence', done: false }],
        evidenceLinks: [],
      });
      edges.push({ from: last, to: id });
      last = id;
    });

    row.development.forEach((code, idx) => {
      const id = `d${row.level}-${idx}`;
      nodes.push({
        id,
        type: 'development',
        level: row.level,
        title: DEVELOPMENT_DEFS[code] || code,
        sub: code,
        status: 'planned',
        track: 'All',
        x: 696 + idx * 202,
        y: rowY(row.level) + 5,
        w: 176,
        h: 44,
        notes: '',
        evidence: '',
        duration: '',
        tasks: [{ text: 'Define learning activities and completion criteria', done: false }],
        evidenceLinks: [],
      });
      edges.push({ from: idx === 0 ? last : `d${row.level}-0`, to: id });
    });

    if (row.level < 12) {
      edges.push({ from: pos.id, to: `p${row.level + 1}`, vertical: true });
    }
  }

  return { nodes, edges };
}

export function createSeedRoutes(nodes: PlanNode[]): CareerRoute[] {
  const r1 = createRoute(
    'R01 · Employment recovery',
    ROUTE_COLORS[0],
    ['p3', 'p4', 'p5', 'p6'],
    'Establish remote income and move toward design-focused work.',
    [
      createNote(
        'Employment recovery → design',
        'Establish financial stability, rebuild references and develop design qualifications.',
        500,
        ['p3', 'p6'],
        [
          'Secure remote employment',
          'Develop professional references',
          'Complete portfolio revisions',
        ],
        'Strategy'
      ),
    ]
  );
  r1.status = 'Active';
  r1.priority = 'High';
  r1.visible = true;

  const r2 = createRoute(
    'R02 · Architecture',
    ROUTE_COLORS[1],
    ['p4', 'p5', 'p6', 'p8'],
    'Build architectural design skills and independent work.',
    [
      createNote(
        'Architecture development',
        'Plan Revit training, portfolio work and design experience.',
        340,
        ['p5', 'd5-0'],
        ['Complete a design project'],
        'Training'
      ),
    ]
  );
  r2.visible = false;

  const r3 = createRoute(
    'R03 · Business ownership',
    ROUTE_COLORS[2],
    ['p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12'],
    'Validate a business before transitioning to ownership.',
    [
      createNote(
        'Business validation',
        'Define services, test demand, track revenue and build financial runway.',
        120,
        ['p9', 'p12'],
        ['Validate demand', 'Review financial readiness'],
        'Business'
      ),
    ]
  );
  r3.visible = false;

  return [r1, r2, r3].map((r) => syncRouteNotesForRoute(nodes, r));
}

export function createDefaultState(): CareerPlanState {
  const { nodes, edges } = createSeedNodesAndEdges();
  const routes = createSeedRoutes(nodes);
  return {
    nodes,
    edges,
    md: SEED_KNOWLEDGE_MARKDOWN,
    finance: { savings: 0, living: 0, operating: 0, revenue: 0 },
    selected: 'p3',
    locked: true,
    inspector: true,
    width: 318,
    tab: 'Route overview',
    filter: 'All paths',
    routes,
    activeRoute: routes[0]?.id || null,
    routeLayers: { base: true, notes: true, links: true, paths: true },
    routeScope: 'active',
    compareIds: routes.map((r) => r.id),
    routeFilters: { dim: true, dependencies: true, completion: 'all' },
    notesGutterCollapsed: false,
  };
}

function normalizeFinance(raw: unknown, allowNull: boolean): FinanceRecord {
  const fallback = allowNull ? null : 0;
  if (!raw || typeof raw !== 'object') {
    return { savings: fallback, living: fallback, operating: fallback, revenue: fallback };
  }
  const obj = raw as Record<string, unknown>;
  const pick = (k: keyof FinanceRecord): number | null => {
    const v = obj[k];
    if (v === null || v === undefined || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    savings: pick('savings'),
    living: pick('living'),
    operating: pick('operating'),
    revenue: pick('revenue'),
  };
}

function normalizeTasks(raw: unknown): PlanTask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object' && typeof (t as Record<string, unknown>).text === 'string'))
    .map((t) => ({
      text: String(t.text).slice(0, 400),
      done: Boolean(t.done),
      ...(typeof t.syncedId === 'string' && t.syncedId ? { syncedId: t.syncedId } : {}),
    }));
}

function normalizeEvidenceLinks(raw: unknown): EvidenceLink[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const kind: EvidenceLink['kind'] =
        item.kind === 'profile' || item.kind === 'resume' || item.kind === 'portfolio'
          ? item.kind
          : 'profile';
      const url = safeHttpUrl(typeof item.url === 'string' ? item.url : '');
      return {
        id: typeof item.id === 'string' && item.id ? item.id : uid(),
        kind,
        sourceId: String(item.sourceId || ''),
        label: String(item.label || 'Linked evidence').slice(0, 220),
        ...(typeof item.detail === 'string' && item.detail ? { detail: item.detail.slice(0, 300) } : {}),
        ...(url ? { url } : {}),
      };
    })
    .filter((item) => item.sourceId || item.label);
}

export function validateAndNormalizeImport(
  raw: unknown,
  defaultTabOnMissing: CareerPlanTab = 'Route overview'
): { ok: true; state: CareerPlanState } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Backup must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    return { ok: false, error: 'Missing required nodes or edges arrays.' };
  }
  if (typeof obj.md !== 'string') {
    return { ok: false, error: 'Missing Markdown knowledge base field.' };
  }
  if (!obj.finance || typeof obj.finance !== 'object') {
    return { ok: false, error: 'Missing finance configuration object.' };
  }

  const validKinds = new Set<NodeKind>(['position', 'assessment', 'development']);
  const validStatuses = new Set<NodeStatus>(STATUS_OPTIONS);
  const validTracks = new Set<CareerTrack>(TRACK_OPTIONS);

  const nodes: PlanNode[] = [];
  const seenIds = new Set<string>();
  for (const item of obj.nodes) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'One or more matrix blocks are malformed.' };
    }
    const n = item as Record<string, unknown>;
    if (
      typeof n.id !== 'string' ||
      !n.id.trim() ||
      !validKinds.has(n.type as NodeKind) ||
      !Number.isFinite(Number(n.x)) ||
      !Number.isFinite(Number(n.y)) ||
      !Number.isFinite(Number(n.w)) ||
      !Number.isFinite(Number(n.h)) ||
      !Array.isArray(n.tasks)
    ) {
      return { ok: false, error: `Block "${String(n.id || '?')}" failed schema validation.` };
    }
    const cleanId = n.id.trim();
    if (seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    const level = Math.max(0, Math.min(20, Number.isFinite(Number(n.level)) ? Math.round(Number(n.level)) : 0));
    nodes.push({
      id: cleanId,
      type: n.type as NodeKind,
      level,
      title: String(n.title || 'Untitled block').slice(0, 180),
      sub: String(n.sub || '').slice(0, 220),
      status: validStatuses.has(n.status as NodeStatus) ? (n.status as NodeStatus) : 'planned',
      track: validTracks.has(n.track as CareerTrack) ? (n.track as CareerTrack) : 'All',
      x: Math.max(40, Math.min(MATRIX_W - 40, Number(n.x))),
      y: Math.max(40, Math.min(MATRIX_H - 20, Number(n.y))),
      w: Math.max(54, Math.min(500, Number(n.w))),
      h: Math.max(26, Math.min(180, Number(n.h))),
      notes: typeof n.notes === 'string' ? n.notes : '',
      evidence: typeof n.evidence === 'string' ? n.evidence : '',
      duration: typeof n.duration === 'string' ? n.duration.slice(0, 120) : '',
      tasks: normalizeTasks(n.tasks),
      source: typeof n.source === 'string' ? n.source.slice(0, 80) : SOURCE_MAP[level] || '',
      evidenceLinks: normalizeEvidenceLinks(n.evidenceLinks),
    });
  }

  const edges: PlanEdge[] = obj.edges
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
    .map((e) => ({
      from: String(e.from || ''),
      to: String(e.to || ''),
      ...(e.vertical ? { vertical: true } : {}),
      ...(e.custom ? { custom: true } : {}),
    }))
    .filter((e) => e.from && e.to && seenIds.has(e.from) && seenIds.has(e.to));

  const validNoteTypes = new Set<NoteType>(NOTE_TYPES);
  const validLinkTypes = new Set<LinkType>(LINK_TYPES);
  const validRouteStatuses = new Set(ROUTE_STATUS_OPTIONS);
  const validRoutePriorities = new Set(ROUTE_PRIORITY_OPTIONS);

  let routes: CareerRoute[];
  if (Array.isArray(obj.routes)) {
    routes = obj.routes
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).id === 'string'))
      .map((r, idx) => {
        const rawNotes = Array.isArray(r.notes) ? r.notes : [];
        const notes: RouteNote[] = rawNotes
          .filter((nt): nt is Record<string, unknown> => Boolean(nt && typeof nt === 'object' && typeof (nt as Record<string, unknown>).id === 'string'))
          .map((nt) => {
            const rawLinks = Array.isArray(nt.links) ? nt.links : [];
            const links: RouteNoteLink[] = rawLinks
              .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object' && typeof (l as Record<string, unknown>).to === 'string'))
              .map((l) => ({
                to: String(l.to),
                type: validLinkTypes.has(l.type as LinkType) ? (l.type as LinkType) : 'Reference',
                ...(l.auto ? { auto: true } : {}),
              }));
            return {
              id: String(nt.id),
              title: String(nt.title || 'Planning note').slice(0, 180),
              body: typeof nt.body === 'string' ? nt.body : '',
              type: validNoteTypes.has(nt.type as NoteType) ? (nt.type as NoteType) : 'Strategy',
              x: Number.isFinite(Number(nt.x)) ? Number(nt.x) : 12,
              y: Number.isFinite(Number(nt.y)) ? Number(nt.y) : 80,
              w: Number.isFinite(Number(nt.w)) ? Math.max(150, Math.min(ROUTE_GUTTER - 34, Number(nt.w))) : 234,
              h: Number.isFinite(Number(nt.h)) ? Math.max(100, Math.min(480, Number(nt.h))) : 190,
              collapsed: Boolean(nt.collapsed),
              autoLink: nt.autoLink !== false,
              links,
              tasks: normalizeTasks(nt.tasks),
            };
          });
        const compRaw = r.comparison && typeof r.comparison === 'object' ? (r.comparison as Record<string, unknown>) : {};
        const comparison: Record<string, string> = {};
        for (const [k, v] of Object.entries(compRaw)) {
          if (typeof v === 'string') comparison[k] = v;
        }
        const route: CareerRoute = {
          id: String(r.id),
          name: String(r.name || `Route ${idx + 1}`).slice(0, 140),
          color: safeColor(typeof r.color === 'string' ? r.color : ROUTE_COLORS[idx % ROUTE_COLORS.length]),
          waypoints: Array.isArray(r.waypoints) ? r.waypoints.filter((x): x is string => typeof x === 'string') : [],
          objective: typeof r.objective === 'string' ? r.objective : '',
          notes,
          visible: r.visible !== false,
          locked: Boolean(r.locked),
          status: validRouteStatuses.has(r.status as CareerRoute['status'])
            ? (r.status as CareerRoute['status'])
            : 'Planned',
          priority: validRoutePriorities.has(r.priority as CareerRoute['priority'])
            ? (r.priority as CareerRoute['priority'])
            : 'Medium',
          duration: typeof r.duration === 'string' ? r.duration.slice(0, 120) : '',
          risks: typeof r.risks === 'string' ? r.risks : '',
          documents: typeof r.documents === 'string' ? r.documents : '',
          comparison,
          ...(r.finance && typeof r.finance === 'object' ? { finance: normalizeFinance(r.finance, true) } : {}),
        };
        return syncRouteNotesForRoute(nodes, route);
      });
  } else {
    routes = createSeedRoutes(nodes);
  }

  const layersRaw = obj.routeLayers && typeof obj.routeLayers === 'object' ? (obj.routeLayers as Record<string, unknown>) : {};
  const filtersRaw = obj.routeFilters && typeof obj.routeFilters === 'object' ? (obj.routeFilters as Record<string, unknown>) : {};
  const tab = TAB_NAMES.includes(obj.tab as CareerPlanTab)
    ? (obj.tab as CareerPlanTab)
    : defaultTabOnMissing;
  const filter = PATH_FILTERS.includes(obj.filter as CareerPlanState['filter'])
    ? (obj.filter as CareerPlanState['filter'])
    : 'All paths';
  const activeRoute =
    typeof obj.activeRoute === 'string' && routes.some((r) => r.id === obj.activeRoute)
      ? obj.activeRoute
      : routes[0]?.id || null;
  const routeScope =
    obj.routeScope === 'all' || obj.routeScope === 'active' || obj.routeScope === 'compare'
      ? obj.routeScope
      : 'active';
  const compareIds = Array.isArray(obj.compareIds)
    ? obj.compareIds.filter((x): x is string => typeof x === 'string' && routes.some((r) => r.id === x))
    : routes.map((r) => r.id);

  return {
    ok: true,
    state: {
      nodes,
      edges,
      md: obj.md.trim().length > 0 ? obj.md : SEED_KNOWLEDGE_MARKDOWN,
      finance: normalizeFinance(obj.finance, false),
      selected: typeof obj.selected === 'string' && seenIds.has(obj.selected) ? obj.selected : nodes[0]?.id || null,
      locked: obj.locked !== false,
      inspector: obj.inspector !== false,
      width: Number.isFinite(Number(obj.width)) ? Math.max(248, Math.min(540, Number(obj.width))) : 318,
      tab,
      filter,
      routes,
      activeRoute,
      routeLayers: {
        base: layersRaw.base !== false,
        notes: layersRaw.notes !== false,
        links: layersRaw.links !== false,
        paths: layersRaw.paths !== false,
      },
      routeScope,
      compareIds: compareIds.length > 0 ? compareIds : routes.map((r) => r.id),
      routeFilters: {
        dim: filtersRaw.dim !== false,
        dependencies: filtersRaw.dependencies !== false,
        completion:
          filtersRaw.completion === 'done' || filtersRaw.completion === 'pending'
            ? filtersRaw.completion
            : 'all',
      },
      notesGutterCollapsed: Boolean(obj.notesGutterCollapsed),
    },
  };
}

export function loadCareerPlanState(): CareerPlanState {
  if (typeof window === 'undefined') return createDefaultState();
  const parsed = safeJsonParse<unknown>(window.localStorage.getItem(STORAGE_KEY));
  if (!parsed) return createDefaultState();
  const validated = validateAndNormalizeImport(parsed, 'Route overview');
  return validated.ok ? validated.state : createDefaultState();
}

export function getActiveRoute(state: CareerPlanState): CareerRoute | undefined {
  return state.routes.find((r) => r.id === state.activeRoute);
}

export function getScopeRoutes(state: CareerPlanState): CareerRoute[] {
  if (state.routeScope === 'all') return state.routes;
  if (state.routeScope === 'compare') {
    return state.routes.filter((r) => state.compareIds.includes(r.id));
  }
  const active = getActiveRoute(state);
  return active ? [active] : [];
}

export function getComparisonRoutes(state: CareerPlanState): CareerRoute[] {
  return state.routeScope === 'compare' ? getScopeRoutes(state) : state.routes;
}

/**
 * Resolves all blocks associated with a route via breadth-first traversal over
 * outgoing non-vertical edges from waypoints and linked notes without copying records.
 */
export function resolveRoute(state: CareerPlanState, route: CareerRoute | undefined): PlanNode[] {
  if (!route) return [];
  const byId = new Map(state.nodes.map((n) => [n.id, n]));
  const ids = new Set<string>(
    [...route.waypoints, ...route.notes.flatMap((n) => n.links.map((l) => l.to))].filter((id) =>
      byId.has(id)
    )
  );
  const queue = Array.from(ids);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const edge of state.edges) {
      if (edge.from !== id || edge.vertical || ids.has(edge.to)) continue;
      const target = byId.get(edge.to);
      if (target && target.type !== 'position') {
        ids.add(target.id);
        queue.push(target.id);
      }
    }
  }
  return Array.from(ids)
    .map((id) => byId.get(id))
    .filter((n): n is PlanNode => Boolean(n));
}

export function getContextIds(state: CareerPlanState): Set<string> {
  return new Set(getScopeRoutes(state).flatMap((r) => resolveRoute(state, r).map((n) => n.id)));
}

export function getFilteredNodes(state: CareerPlanState): PlanNode[] {
  const ids = getContextIds(state);
  return state.nodes.filter((n) => {
    if (state.routeScope !== 'all' && !ids.has(n.id)) return false;
    if (state.routeFilters.completion === 'all') return true;
    const isComplete =
      n.status === 'done' || (n.tasks.length > 0 && n.tasks.every((t) => t.done));
    return state.routeFilters.completion === 'done' ? isComplete : !isComplete;
  });
}

export function getRouteStats(state: CareerPlanState, route: CareerRoute | undefined): RouteStats {
  if (!route) {
    return {
      blocks: 0,
      stages: 0,
      assessments: 0,
      development: 0,
      total: 0,
      done: 0,
      pct: 0,
      next: 'Create or select a route to get started',
    };
  }
  const blocks = resolveRoute(state, route);
  const tasks: PlanTask[] = [
    ...blocks.flatMap((n) => n.tasks || []),
    ...route.notes.flatMap((n) => n.tasks || []),
  ];
  const done = tasks.filter((t) => t.done).length;
  const total = tasks.length;
  const stages = route.waypoints.filter((id) => nodeById(state.nodes, id)?.type === 'position').length;
  return {
    blocks: blocks.length,
    stages,
    assessments: blocks.filter((n) => n.type === 'assessment').length,
    development: blocks.filter((n) => n.type === 'development').length,
    total,
    done,
    pct: total > 0 ? Math.round((done / total) * 100) : 0,
    next: tasks.find((t) => !t.done)?.text || 'No outstanding recorded criteria',
  };
}

export function getRouteCanvasHeight(state: CareerPlanState): number {
  if (!state.routeLayers.notes || state.notesGutterCollapsed) return MATRIX_H;
  const bottoms = getScopeRoutes(state)
    .filter((r) => r.visible)
    .flatMap((r) => r.notes.map((n) => n.y + (n.collapsed ? 34 : n.h) + 18));
  return Math.max(MATRIX_H, ...bottoms);
}

export function getFinancialRecord(state: CareerPlanState): {
  record: FinanceRecord;
  routeScoped: CareerRoute | null;
} {
  const active = state.routeScope === 'active' ? getActiveRoute(state) : undefined;
  if (!active) return { record: state.finance, routeScoped: null };
  return {
    record: active.finance || { savings: null, living: null, operating: null, revenue: null },
    routeScoped: active,
  };
}

export function parseMdSections(markdown: string): MdSection[] {
  return markdown
    .split(/(?=^##\s+)/m)
    .filter((chunk) => chunk.trim().length > 0)
    .map((text, index) => ({
      title: text.split('\n')[0].replace(/^#+\s*/, '').trim(),
      text,
      index,
    }));
}

export function isKnowledgeRelevant(state: CareerPlanState, title: string): boolean {
  if (state.routeScope === 'all') return false;
  const cited = new Set<string>(
    getScopeRoutes(state).flatMap((r) =>
      resolveRoute(state, r).flatMap((n) => {
        const raw = String(n.source || '');
        const nums = new Set<string>();
        // Expand ranges like "10–13" or "10-13"
        const rangeMatches = raw.matchAll(/(\d+)\s*[–-]\s*(\d+)/g);
        for (const m of rangeMatches) {
          const start = Number(m[1]);
          const end = Number(m[2]);
          if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 20) {
            for (let k = start; k <= end; k++) nums.add(String(k));
          }
        }
        const singles = raw.match(/\d+/g) || [];
        for (const s of singles) nums.add(s.replace(/^0+/, '') || '0');
        return Array.from(nums);
      })
    )
  );
  const match = title.match(/^\s*(\d+)/);
  return Boolean(match && cited.has(match[1].replace(/^0+/, '') || '0'));
}

export function getRouteNotesForTab(
  state: CareerPlanState,
  tab: CareerPlanTab
): Array<{ route: CareerRoute; note: RouteNote }> {
  const allowed = NOTE_TAB_MAP[tab] || [];
  return getScopeRoutes(state).flatMap((route) =>
    route.notes
      .filter((note) => allowed.includes(note.type) || (tab === 'Milestones' && note.tasks.length > 0))
      .map((note) => ({ route, note }))
  );
}

export function buildCareerPlanSummary(
  state: CareerPlanState,
  jobMap: JobRouteMap
): CareerPlanSummary {
  const active = getActiveRoute(state) || state.routes[0];
  const stats = getRouteStats(state, active);
  const currentPos =
    state.nodes.find((n) => n.type === 'position' && n.status === 'current') ||
    (active ? nodeById(state.nodes, active.waypoints[0]) : undefined);
  const assignedJobsCount = Object.values(jobMap).filter((j) =>
    active ? j.routeIds.includes(active.id) : j.routeIds.length > 0
  ).length;
  return {
    activeRouteId: active?.id || null,
    activeRouteName: active?.name || 'No active route',
    activeRouteColor: safeColor(active?.color),
    activeRouteStatus: active?.status || 'Planned',
    currentStageCode: currentPos ? gradeCode(currentPos.level) : '—',
    currentStageTitle: currentPos?.title || 'No current stage set',
    stagesCount: stats.stages,
    doneCriteria: stats.done,
    totalCriteria: stats.total,
    progressPct: stats.pct,
    nextMilestone: stats.next,
    routeCount: state.routes.length,
    assignedJobsCount,
    routesList: state.routes.map((r) => ({
      id: r.id,
      name: r.name,
      color: safeColor(r.color),
      status: r.status,
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function saveCareerPlanState(
  state: CareerPlanState,
  jobMap: JobRouteMap,
  bridge?: CareerEngineCareerPlanBridge
): { ok: boolean; summary: CareerPlanSummary } {
  const summary = buildCareerPlanSummary(state, jobMap);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.localStorage.setItem(SUMMARY_KEY, JSON.stringify(summary));
    bridge?.onSummaryUpdated?.(summary);
    window.dispatchEvent(new CustomEvent('ce:career-plan-summary-updated', { detail: summary }));
    return { ok: true, summary };
  } catch {
    return { ok: false, summary };
  }
}

export function loadJobRouteMap(): JobRouteMap {
  if (typeof window === 'undefined') return {};
  const parsed = safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(JOB_ROUTES_KEY));
  if (!parsed || typeof parsed !== 'object') return {};
  const out: JobRouteMap = {};
  for (const [k, raw] of Object.entries(parsed)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const routeIds = Array.isArray(item.routeIds)
      ? Array.from(new Set(item.routeIds.filter((x): x is string => typeof x === 'string' && Boolean(x))))
      : [];
    if (routeIds.length === 0) continue;
    out[k] = {
      jobId: String(item.jobId || k),
      company: String(item.company || 'Employer'),
      position: String(item.position || 'Role'),
      location: String(item.location || ''),
      status: String(item.status || 'Saved'),
      source:
        item.source === 'columbus-jobs' ||
        item.source === 'opportunity' ||
        item.source === 'application'
          ? item.source
          : 'manual',
      description: typeof item.description === 'string' ? item.description : '',
      routeIds,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    };
  }
  return out;
}

export function saveJobRouteMap(map: JobRouteMap): void {
  try {
    window.localStorage.setItem(JOB_ROUTES_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('ce:career-plan-job-routes-updated', { detail: map }));
  } catch {
    // Ignore storage quota errors
  }
}

export function makeJobKey(payload: { id?: string; company: string; position: string }): string {
  if (payload.id && payload.id.trim()) return payload.id.trim();
  const slug = `${payload.company}-${payload.position}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return slug || makeId('job');
}

export function toggleJobRouteAssignment(
  current: JobRouteMap,
  payload: IncomingJobRoutePayload,
  routeId: string,
  forceState?: boolean
): JobRouteMap {
  const key = makeJobKey(payload);
  const existing = current[key];
  const prevRoutes = existing?.routeIds || [];
  const has = prevRoutes.includes(routeId);
  const nextHas = typeof forceState === 'boolean' ? forceState : !has;
  const nextRoutes = nextHas
    ? Array.from(new Set([...prevRoutes, routeId]))
    : prevRoutes.filter((id) => id !== routeId);

  const next: JobRouteMap = { ...current };
  if (nextRoutes.length === 0) {
    delete next[key];
  } else {
    next[key] = {
      jobId: key,
      company: payload.company || existing?.company || 'Employer',
      position: payload.position || existing?.position || 'Role',
      location: payload.location ?? existing?.location ?? '',
      status: payload.status || existing?.status || 'Saved',
      source: payload.source || existing?.source || 'manual',
      description: payload.description ?? existing?.description ?? '',
      routeIds: nextRoutes,
      updatedAt: new Date().toISOString(),
    };
  }
  return next;
}



export function syncPlanTaskToWorkspace(
  bridge: CareerEngineCareerPlanBridge | undefined,
  taskId: string,
  text: string,
  contextLabel: string,
  done: boolean
): boolean {
  const cleanText = text.trim();
  if (!cleanText) return false;
  try {
    const current =
      safeJsonParse<Array<Record<string, unknown>>>(window.localStorage.getItem(TASKS_KEY)) || [];
    const entry = {
      id: taskId,
      title: cleanText,
      context: contextLabel || 'Career Plan',
      done,
      source: 'Career Plan',
      updatedAt: new Date().toISOString(),
    };
    const nextList = [entry, ...current.filter((item) => item.id !== taskId)];
    window.localStorage.setItem(TASKS_KEY, JSON.stringify(nextList));

    const mainWs = readMainUiWorkspace(bridge);
    if (mainWs) {
      const learning = Array.isArray(mainWs.learning)
        ? (mainWs.learning as Array<Record<string, unknown>>)
        : [];
      const markerId = `cp-task-${taskId}`;
      const existingIdx = learning.findIndex((item) => item.id === markerId);
      const nextItem = {
        id: markerId,
        title: cleanText,
        topic: contextLabel || 'Career Plan',
        status: done ? 'Completed' : 'In Progress',
        notes: 'Synced from Career Plan workspace',
        updatedAt: new Date().toISOString(),
      };
      const nextLearning =
        existingIdx >= 0
          ? learning.map((item, idx) => (idx === existingIdx ? { ...item, ...nextItem } : item))
          : [nextItem, ...learning];
      const serialized = JSON.stringify({ ...mainWs, learning: nextLearning });
      if (bridge) {
        bridge.setShellStorageItem(MAIN_UI_WORKSPACE_KEY, serialized);
      } else {
        window.localStorage.setItem(MAIN_UI_WORKSPACE_KEY, serialized);
      }
    }

    window.dispatchEvent(new CustomEvent('ce:career-plan-task-synced', { detail: entry }));
    return true;
  } catch {
    return false;
  }
}

export function readCareerPlanContext(
  bridge: CareerEngineCareerPlanBridge | undefined,
  jobMap: JobRouteMap
): CareerPlanContextData {
  // Reuse Interview Workspace's readSharedCareerSnapshot directly (only needs getShellStorageItem)
  const snapshot = readSharedCareerSnapshot(
    bridge
      ? {
          getTargetSettings: bridge.getTargetSettings,
          syncTargetSettings: () => undefined,
          getOuterPanelsCollapsed: bridge.getOuterPanelsCollapsed,
          setOuterPanelsCollapsed: bridge.setOuterPanelsCollapsed,
          openTab: bridge.openTab,
          openSettings: bridge.openSettings,
          sendToAiChat: bridge.sendToAiChat,
          showToast: bridge.notifyToast,
          getShellStorageItem: bridge.getShellStorageItem,
          setShellStorageItem: bridge.setShellStorageItem,
        }
      : undefined
  );

  const evidenceOptions: ProfileEvidenceOption[] = [];

  // Pull work experience, education & certifications from Canonical Master Profile
  const canonical = safeJsonParse<Record<string, unknown>>(
    typeof window !== 'undefined' ? window.localStorage.getItem(CANONICAL_PROFILE_KEY) : null
  );
  if (canonical) {
    const rawExp = Array.isArray(canonical.workExperience) ? canonical.workExperience : [];
    rawExp.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const e = raw as Record<string, unknown>;
      const role = String(e.role || e.title || 'Role');
      const company = String(e.company || e.organization || '');
      const period = String(e.period || [e.startDate, e.endDate].filter(Boolean).join(' – '));
      evidenceOptions.push({
        id: `prof-exp-${String(e.id || idx)}`,
        kind: 'profile',
        sourceId: `exp:${String(e.id || idx)}`,
        label: company ? `${role} — ${company}` : role,
        detail: period ? `Profile experience · ${period}` : 'Profile experience',
      });
    });

    const rawEdu = Array.isArray(canonical.education) ? canonical.education : [];
    rawEdu.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const e = raw as Record<string, unknown>;
      const school = String(e.school || e.institution || 'Institution');
      const degree = String(e.degree || e.program || e.field || 'Education');
      evidenceOptions.push({
        id: `prof-edu-${String(e.id || idx)}`,
        kind: 'profile',
        sourceId: `edu:${String(e.id || idx)}`,
        label: `${degree} — ${school}`,
        detail: String(e.period || e.status || 'Profile education'),
      });
    });

    const rawCerts = Array.isArray(canonical.certifications) ? canonical.certifications : [];
    rawCerts.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const c = raw as Record<string, unknown>;
      const name = String(c.name || c.title || 'Credential');
      const issuer = String(c.issuer || c.organization || '');
      evidenceOptions.push({
        id: `prof-cert-${String(c.id || idx)}`,
        kind: 'profile',
        sourceId: `cert:${String(c.id || idx)}`,
        label: issuer ? `${name} (${issuer})` : name,
        detail: String(c.date || c.status || 'Profile certification'),
      });
    });
  }

  for (const res of snapshot.resumes) {
    evidenceOptions.push({
      id: `res-${res.id}`,
      kind: 'resume',
      sourceId: res.id,
      label: res.title,
      detail: `${res.source}${res.headline ? ` · ${res.headline}` : ''}`,
    });
  }

  for (const proj of snapshot.projects) {
    const cleanUrl = safeHttpUrl(proj.url);
    evidenceOptions.push({
      id: `proj-${proj.id}`,
      kind: 'portfolio',
      sourceId: proj.id,
      label: proj.title,
      detail: `${proj.source} · ${proj.category}${proj.tools.length ? ` (${proj.tools.slice(0, 3).join(', ')})` : ''}`,
      ...(cleanUrl ? { url: cleanUrl } : {}),
    });
  }

  // Pull Interview Workspace gaps, concerns, and open tasks
  const interviewGaps: InterviewGapSignal[] = [];
  let interviewSessionCount = 0;
  let interviewAvgPrepPct: number | null = null;
  if (typeof window !== 'undefined') {
    const intStore = safeJsonParse<InterviewStoreState>(
      window.localStorage.getItem(INTERVIEW_STORE_KEY)
    );
    if (intStore && Array.isArray(intStore.sessions)) {
      interviewSessionCount = intStore.sessions.length;
      for (const sess of intStore.sessions) {
        const company = sess.company || 'Interview session';
        const position = sess.position || 'Target role';
        const items = Array.isArray(sess.structuredItems) ? sess.structuredItems : [];
        for (const item of items) {
          if (item.category === 'gap' || item.category === 'concern' || (item.category === 'task' && !item.done)) {
            interviewGaps.push({
              id: `${sess.id}:${item.id}`,
              text: item.text,
              kind: item.category,
              company,
              position,
              done: item.done,
            });
          }
        }
        if (sess.jobPosting) {
          const match = computeSkillMatch(sess.jobPosting, snapshot.skills);
          for (const gapKw of match.gaps.slice(0, 6)) {
            const exists = interviewGaps.some(
              (g) => g.text.toLowerCase() === gapKw.toLowerCase() && g.company === company
            );
            if (!exists) {
              interviewGaps.push({
                id: `${sess.id}:kw:${gapKw}`,
                text: `Role keyword gap: ${gapKw}`,
                kind: 'gap',
                company,
                position,
              });
            }
          }
        }
      }
    }
    const analytics = safeJsonParse<InterviewAnalyticsSummary>(
      window.localStorage.getItem(INTERVIEW_ANALYTICS_KEY)
    );
    if (analytics && Number.isFinite(analytics.averagePreparationPct)) {
      interviewAvgPrepPct = analytics.averagePreparationPct;
    }
  }

  // Merge Opportunities, Applications, any saved Columbus Jobs, and already-assigned jobs
  const jobsById = new Map<string, SharedJobOption>();
  for (const opp of snapshot.opportunities) {
    jobsById.set(opp.id, {
      id: opp.id,
      company: opp.company,
      position: opp.position,
      location: opp.location,
      status: opp.status,
      description: opp.description,
      source: opp.kind,
    });
  }
  if (typeof window !== 'undefined') {
    for (const key of SAVED_JOBS_CANDIDATE_KEYS) {
      const raw = safeJsonParse<unknown>(window.localStorage.getItem(key));
      const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
      for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        const j = entry as Record<string, unknown>;
        const company = String(j.company || j.employer || '').trim();
        const position = String(j.title || j.position || j.role || '').trim();
        if (!company && !position) continue;
        const id = makeJobKey({ id: typeof j.id === 'string' ? j.id : undefined, company, position });
        if (!jobsById.has(id)) {
          jobsById.set(id, {
            id,
            company: company || 'Employer',
            position: position || 'Saved role',
            location: String(j.location || 'Columbus, OH'),
            status: String(j.status || 'Saved'),
            description: String(j.description || j.snippet || ''),
            source: 'columbus-jobs',
          });
        }
      }
    }
  }
  for (const assigned of Object.values(jobMap)) {
    if (!jobsById.has(assigned.jobId)) {
      jobsById.set(assigned.jobId, {
        id: assigned.jobId,
        company: assigned.company,
        position: assigned.position,
        location: assigned.location,
        status: assigned.status,
        description: assigned.description || '',
        source: assigned.source,
      });
    }
  }

  return {
    snapshot,
    evidenceOptions,
    interviewGaps,
    interviewSessionCount,
    interviewAvgPrepPct,
    jobs: Array.from(jobsById.values()),
  };
}

export function exportRoutesMarkdown(state: CareerPlanState): string {
  const sections = state.routes.map((r) => {
    const stats = getRouteStats(state, r);
    const notesBlock = r.notes
      .map(
        (n) =>
          `### ${n.title} (${n.type})\n\n${n.body || '_No body text_'}\n\nLinks: ${
            n.links.map((l) => `${routeNodeLabel(state.nodes, l.to)} (${l.type})`).join(', ') || 'None'
          }\n\n${n.tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n')}`
      )
      .join('\n\n');
    const compareBlock = COMPARE_FIELDS.map(
      (field) => `- **${field}:** ${r.comparison[field] || 'Not evaluated'}`
    ).join('\n');
    return [
      `## ${r.name}`,
      '',
      r.objective || '',
      '',
      `- **Status:** ${r.status} · **Priority:** ${r.priority} · **Timeline:** ${r.duration || 'Not set'}`,
      `- **Progress:** ${stats.done}/${stats.total} criteria (${stats.pct}%)`,
      `- **Path:** ${r.waypoints.map((id) => routeNodeLabel(state.nodes, id)).join(' → ') || 'No waypoints'}`,
      r.risks ? `- **Risks / blockers:** ${r.risks}` : '',
      r.documents ? `- **Documents / requirements:** ${r.documents}` : '',
      '',
      notesBlock,
      '',
      '### Comparison Notes',
      compareBlock,
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  });
  return `# Career Progression Routes\n\n${sections.join('\n\n---\n\n')}\n`;
}

export function buildCareerPlanExportMarkdown(
  state: CareerPlanState,
  jobMap: JobRouteMap,
  mode: 'employer-safe' | 'internal-backup'
): string {
  const active = getActiveRoute(state) || state.routes[0];
  const stats = getRouteStats(state, active);
  const blocks = resolveRoute(state, active);
  const currentPos = state.nodes.find((n) => n.type === 'position' && n.status === 'current');

  if (mode === 'internal-backup') {
    const fin = getFinancialRecord(state);
    const spend = Number(fin.record.living || 0) + Number(fin.record.operating || 0);
    const net = Number(fin.record.revenue || 0) - Number(fin.record.operating || 0);
    const runway =
      spend > 0 && fin.record.savings !== null
        ? `${(fin.record.savings / spend).toFixed(1)} months`
        : 'Not calculated';
    return [
      `# Career Progression Plan — Full Internal Export`,
      `_Export boundary: Internal backup (includes private notes, risks, reflections, and financial planning inputs)_`,
      '',
      `- **Active route:** ${active?.name || 'None'}`,
      `- **Current stage:** ${currentPos ? `${gradeCode(currentPos.level)} · ${currentPos.title}` : 'Not set'}`,
      `- **Progress:** ${stats.done}/${stats.total} criteria (${stats.pct}%)`,
      `- **Financial snapshot (${fin.routeScoped ? fin.routeScoped.name : 'Shared'}):** Savings ${fin.record.savings ?? 'blank'} · Monthly spend ${formatMoney(spend)} · Net business income ${formatMoney(net)} · Runway ${runway}`,
      '',
      exportRoutesMarkdown(state),
    ].join('\n');
  }

  const publicWaypoints = (active?.waypoints || [])
    .map((id) => nodeById(state.nodes, id))
    .filter((n): n is PlanNode => Boolean(n && n.level !== 3)); // Avoid exposing private "Employment recovery" heading publicly

  const verifiedEvidence = blocks
    .flatMap((b) => [
      ...(b.evidenceLinks || []).map((ev) => `- **${b.title}** (${ev.kind}): ${ev.label}`),
      ...(b.evidence.trim() ? [`- **${b.title}:** ${b.evidence.trim()}`] : []),
    ]);

  const publicNotes = (active?.notes || []).filter((n) => !PRIVATE_NOTE_TYPES.has(n.type));
  const assignedJobs = Object.values(jobMap).filter((j) => active && j.routeIds.includes(active.id));

  return [
    `# Career Development Summary${active ? ` — ${active.name.replace(/Employment recovery/gi, 'Target Trajectory')}` : ''}`,
    `_Export boundary: Employer-safe (private planning notes, risks, recovery reflections, and financial inputs excluded)_`,
    '',
    active?.objective ? `**Focus objective:** ${active.objective}` : '',
    `- **Recorded milestone completion:** ${stats.done}/${stats.total} (${stats.pct}%)`,
    `- **Target timeline:** ${active?.duration || 'Ongoing'}`,
    '',
    '## Target Progression Stages',
    ...(publicWaypoints.length
      ? publicWaypoints.map(
          (n) => `- **${gradeCode(n.level)} · ${n.title}** — ${n.sub}${n.duration ? ` (${n.duration})` : ''}`
        )
      : ['- Defined internally across active development stages.']),
    '',
    '## Active Development Focus',
    ...blocks
      .filter((b) => b.type === 'development' || b.type === 'assessment')
      .slice(0, 12)
      .map((b) => `- **${b.title}**${b.sub ? ` — ${b.sub}` : ''}`),
    ...(verifiedEvidence.length
      ? ['', '## Documented Evidence & Portfolio References', ...verifiedEvidence]
      : []),
    ...(publicNotes.length
      ? [
          '',
          '## Key Goals & Milestones',
          ...publicNotes.map((n) => `### ${n.title}\n${n.body.trim()}`),
        ]
      : []),
    ...(assignedJobs.length
      ? [
          '',
          '## Aligned Target Roles',
          ...assignedJobs.map((j) => `- ${j.position} — ${j.company} (${j.status})`),
        ]
      : []),
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim() + '\n';
}

export function buildCareerPlanExportJson(
  state: CareerPlanState,
  jobMap: JobRouteMap,
  mode: 'employer-safe' | 'internal-backup'
): string {
  if (mode === 'internal-backup') {
    // Emit the exact top-level schema so backups re-import seamlessly into Career Plan or the original HTML.
    return JSON.stringify(state, null, 2);
  }
  const active = getActiveRoute(state);
  const stats = getRouteStats(state, active);
  return JSON.stringify(
    {
      exportBoundary: 'employer-safe',
      activeRoute: active
        ? {
            name: active.name.replace(/Employment recovery/gi, 'Target Trajectory'),
            objective: active.objective,
            status: active.status,
            duration: active.duration,
            progressPct: stats.pct,
            stages: active.waypoints
              .map((id) => nodeById(state.nodes, id))
              .filter((n): n is PlanNode => Boolean(n && n.level !== 3))
              .map((n) => ({
                grade: gradeCode(n.level),
                title: n.title,
                subtitle: n.sub,
                evidence: n.evidence,
                evidenceLinks: n.evidenceLinks || [],
              })),
          }
        : null,
      assignedRoles: Object.values(jobMap)
        .filter((j) => active && j.routeIds.includes(active.id))
        .map((j) => ({ company: j.company, position: j.position, status: j.status })),
    },
    null,
    2
  );
}

export function printProgressionMatrix(state: CareerPlanState): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const HOST_ID = 'ce-career-plan-print-host';
  const STYLE_ID = 'ce-career-plan-print-style';
  document.getElementById(HOST_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${HOST_ID} { display: none; }
    @media print {
      @page { size: landscape; margin: 0.32in; }
      body > *:not(#${HOST_ID}) { display: none !important; }
      #${HOST_ID} {
        display: block !important;
        background: #ffffff !important;
        color: #161a1d !important;
        font-family: "DM Sans", "Plus Jakarta Sans", system-ui, sans-serif !important;
      }
      #${HOST_ID} svg { width: 100%; height: auto; display: block; }
    }
  `;

  const showRoutes = state.routeLayers.paths && getScopeRoutes(state).some((r) => r.visible);
  const leftPad = showRoutes ? 92 : 0;
  const totalW = MATRIX_W + leftPad;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const svg = el('svg', { viewBox: `0 0 ${totalW} ${MATRIX_H}`, width: totalW, height: MATRIX_H });
  svg.appendChild(el('rect', { x: 0, y: 0, width: totalW, height: MATRIX_H, fill: '#ffffff', stroke: '#c7cfd6', 'stroke-width': 1 }));
  svg.appendChild(el('text', { x: leftPad + 14, y: 24, 'font-size': 13, 'font-weight': 700, 'letter-spacing': '0.06em', fill: '#15191d' }, 'CAREER DEVELOPMENT MATRIX'));
  const active = getActiveRoute(state);
  const subtitle = active
    ? `ACTIVE ROUTE: ${active.name.toUpperCase()}  ·  PERSONAL GRADES / 2026 → FUTURE`
    : 'PERSONAL GRADES / DEVELOPMENT PATH / 2026 → FUTURE';
  svg.appendChild(el('text', { x: leftPad + 14, y: 39, 'font-size': 9, 'letter-spacing': '0.06em', fill: '#52606d' }, subtitle));

  // Column header band
  svg.appendChild(el('rect', { x: leftPad, y: 48, width: MATRIX_W, height: 26, fill: '#f3f5f7', stroke: '#cbd2d9', 'stroke-width': 0.8 }));
  for (const col of MATRIX_COLUMNS) {
    svg.appendChild(el('text', { x: leftPad + col.x + 8, y: 64, 'font-size': 8.5, 'font-weight': 700, 'letter-spacing': '0.06em', fill: '#334e68' }, col.label));
  }
  for (const vx of [64, 324, 674]) {
    svg.appendChild(el('line', { x1: leftPad + vx, y1: 48, x2: leftPad + vx, y2: MATRIX_H - 30, stroke: '#d9e2ec', 'stroke-width': 0.9 }));
  }

  for (const row of GRADE_SEED) {
    const ry = rowY(row.level);
    svg.appendChild(el('line', { x1: leftPad, y1: ry, x2: leftPad + MATRIX_W, y2: ry, stroke: '#e4e7eb', 'stroke-width': 0.8 }));
    const pos = nodeById(state.nodes, `p${row.level}`);
    const isCur = pos?.status === 'current';
    svg.appendChild(
      el(
        'text',
        {
          x: leftPad + 14,
          y: ry + 31,
          'font-size': 10.5,
          'font-weight': isCur ? 700 : 600,
          fill: isCur ? '#047857' : '#3e4c59',
        },
        `${gradeCode(row.level)}${isCur ? ' ●' : ''}`
      )
    );
  }

  // Edges
  const defs = el('defs', {});
  const arr = el('marker', { id: 'cpPrintArr', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 5, markerHeight: 5, orient: 'auto' });
  arr.appendChild(el('path', { d: 'M0 0L8 4L0 8Z', fill: '#616e7c' }));
  defs.appendChild(arr);
  svg.appendChild(defs);

  if (state.routeLayers.base) {
    for (const edge of state.edges) {
      const a = nodeById(state.nodes, edge.from);
      const b = nodeById(state.nodes, edge.to);
      if (!a || !b) continue;
      let d: string;
      if (edge.vertical) {
        const x = leftPad + a.x + 12;
        const y = a.y;
        const ex = leftPad + b.x + 12;
        const ey = b.y + b.h;
        d = `M${x} ${y} V${(y + ey) / 2} H${ex} V${ey + 1}`;
      } else {
        const x = leftPad + a.x + a.w;
        const y = a.y + a.h / 2;
        const ex = leftPad + b.x;
        const ey = b.y + b.h / 2;
        const mid = ex >= x + 5 ? (x + ex) / 2 : Math.max(x, ex) + 10;
        d =
          ex >= x + 5
            ? `M${x} ${y} H${mid} V${ey} H${ex - 1}`
            : `M${x} ${y} H${mid} V${ey - 10} H${ex - 8} V${ey} H${ex - 1}`;
      }
      svg.appendChild(
        el('path', {
          d,
          fill: 'none',
          stroke: '#7b8794',
          'stroke-width': 0.9,
          ...(edge.custom ? { 'stroke-dasharray': '4 3' } : {}),
          'marker-end': 'url(#cpPrintArr)',
        })
      );
    }
  }

  // Active route lines in print left gutter
  if (showRoutes) {
    const visibleRoutes = getScopeRoutes(state).filter((r) => r.visible);
    visibleRoutes.forEach((route, rIdx) => {
      const color = safeColor(route.color);
      const lane = leftPad - 14 - (rIdx % 6) * 11;
      const pts = route.waypoints.map((id) => nodeById(state.nodes, id)).filter((n): n is PlanNode => Boolean(n));
      for (let j = 1; j < pts.length; j++) {
        const a = pts[j - 1];
        const b = pts[j];
        const d = `M${leftPad + a.x - 2} ${a.y + a.h / 2} H${lane} V${b.y + b.h / 2} H${leftPad + b.x - 2}`;
        svg.appendChild(el('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }));
      }
      for (const pt of pts) {
        svg.appendChild(
          el('rect', {
            x: leftPad + pt.x - 2.5,
            y: pt.y - 2.5,
            width: pt.w + 5,
            height: pt.h + 5,
            rx: 3,
            fill: 'none',
            stroke: color,
            'stroke-width': 1.4,
          })
        );
      }
    });
  }

  const fillMap: Record<NodeStatus, { bg: string; border: string; text: string }> = {
    done: { bg: '#ecfdf5', border: '#6ee7b7', text: '#064e3b' },
    current: { bg: '#d1fae5', border: '#059669', text: '#022c22' },
    planned: { bg: '#f8fafc', border: '#cbd5e1', text: '#1e293b' },
    blocked: { bg: '#fef2f2', border: '#fca5a5', text: '#7f1d1d' },
    foundation: { bg: '#eff6ff', border: '#93c5fd', text: '#1e3a8a' },
  };

  const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

  for (const n of state.nodes) {
    const palette = fillMap[n.status] || fillMap.planned;
    svg.appendChild(
      el('rect', {
        x: leftPad + n.x,
        y: n.y,
        width: n.w,
        height: n.h,
        rx: 3,
        fill: palette.bg,
        stroke: palette.border,
        'stroke-width': n.status === 'current' ? 1.6 : 0.9,
      })
    );
    const maxChars = Math.max(10, Math.floor((n.w - 10) / 5.4));
    svg.appendChild(
      el(
        'text',
        {
          x: leftPad + n.x + 6,
          y: n.y + (n.h >= 40 ? 16 : 14),
          'font-size': n.type === 'assessment' ? 9.5 : 9.2,
          'font-weight': 700,
          fill: palette.text,
        },
        truncate(n.title, maxChars)
      )
    );
    if (n.sub) {
      svg.appendChild(
        el(
          'text',
          {
            x: leftPad + n.x + 6,
            y: n.y + (n.h >= 40 ? 29 : 26),
            'font-size': 7.4,
            fill: '#475569',
          },
          truncate(n.sub, Math.max(12, Math.floor((n.w - 10) / 4.2)))
        )
      );
    }
  }

  // Footer legend
  const ly = MATRIX_H - 13;
  svg.appendChild(el('line', { x1: leftPad, y1: MATRIX_H - 30, x2: leftPad + MATRIX_W, y2: MATRIX_H - 30, stroke: '#cbd5e1', 'stroke-width': 0.8 }));
  svg.appendChild(
    el(
      'text',
      { x: leftPad + 12, y: ly, 'font-size': 8.2, fill: '#475569' },
      'Legend:  Green tint = Previous experience  ·  Bold emerald = Current focus  ·  Slate = Planned  ·  Blue = Foundation  ·  Red = Blocked  ·  Dashed = Custom edge'
    )
  );
  svg.appendChild(
    el(
      'text',
      { x: leftPad + MATRIX_W - 12, y: ly, 'font-size': 8.2, 'text-anchor': 'end', fill: '#475569' },
      `Advance ↑ when requirements are met  ·  Printed ${new Date().toISOString().slice(0, 10)}`
    )
  );

  // Subtle vertical label for routes if shown
  if (showRoutes) {
    svg.appendChild(
      el('text', { x: 12, y: GRID_TOP_Y - 10, 'font-size': 7.5, 'font-weight': 700, fill: '#475569' }, 'ROUTES')
    );
  }

  // Unused import guard for LINK_STYLE_META keeping print extension consistent
  void LINK_STYLE_META;

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.appendChild(svg);
  document.head.appendChild(style);
  document.body.appendChild(host);

  const cleanup = () => {
    document.getElementById(HOST_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    window.print();
    window.setTimeout(cleanup, 4000);
  }, 50);
}

export { triggerTextDownload };
