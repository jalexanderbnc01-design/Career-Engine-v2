import {
  ALIGNMENT_CRITERIA,
  CORE_QUESTIONS,
  DEFAULT_WINDOW_MANAGER,
  PREP_CHECKLIST,
} from './constants';
import { SEED_KNOWLEDGE_MARKDOWN, SEED_KNOWLEDGE_TITLE } from './seedKnowledge';
import {
  CareerEngineInterviewBridge,
  InterviewAnalyticsSummary,
  InterviewSession,
  InterviewStoreState,
  QuickDocRecord,
  SharedCareerSnapshot,
  SharedOpportunitySummary,
  SharedProjectSummary,
  SharedResumeSummary,
  SharedSkillSummary,
  StructuredItem,
  TargetSettingsPayload,
  UiCollapseState,
  WindowManagerState,
} from './types';
import { loadAiProviderConfig, formatHeaderProviderLabel } from '../services/aiProviderConfig';
import { safeJsonParse } from '../core/shared/safeJson';
import { readMainUiWorkspace } from '../core/shared/mainUiStorage';

export const INTERVIEW_STORE_KEY = 'career_engine_interview_sessions_v1';
export const INTERVIEW_LAYOUT_KEY = 'career_engine_interview_layout_v1';
export const INTERVIEW_UI_KEY = 'career_engine_interview_ui_v1';
export const INTERVIEW_ANALYTICS_KEY = 'career_engine_interview_analytics_v1';
export const INTERVIEW_TASKS_KEY = 'career_engine_interview_tasks_v1';
const LEGACY_ICC_KEY = 'icc-v1';
const LEGACY_ICC_LAYOUT_KEY = 'icc-workspace-layout-v2';

const CANONICAL_PROFILE_KEY = 'career_engine_canonical_profile_v1';
const CAREER_DOC_GUEST_KEY = 'career_engine_workspace_v1';
const SKILLS_DB_KEY = 'career_launch_system_db_v2';
const SKILLS_ACTIVE_ROLE_KEY = 'career_launch_system_active_role_v1';
const MAIN_UI_WORKSPACE_KEY = 'xelime-career-workspace-v2';
const STANDALONE_STORE_KEY = 'career_engine_standalone_store_v1';

const QUICK_DB_NAME = 'icc-reference-documents';
const QUICK_DB_STORE = 'documents';



export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createBlankSession(seed?: {
  company?: string;
  position?: string;
  location?: string;
  jobPosting?: string;
  linkedAppId?: string;
  linkedSource?: InterviewSession['linkedSource'];
}): InterviewSession {
  const now = new Date().toISOString();
  return {
    id: makeId('int'),
    linkedAppId: seed?.linkedAppId,
    linkedSource: seed?.linkedSource || 'manual',
    company: seed?.company || '',
    position: seed?.position || '',
    location: seed?.location || '',
    date: '',
    jobPosting: seed?.jobPosting || '',
    mode: 'Prepare',
    tab: 'Overview',
    selectedQuestionId: CORE_QUESTIONS[0].id,
    questions: CORE_QUESTIONS.map((q) => ({ ...q, answer: '' })),
    checks: {},
    knowledgeChecks: {},
    ratings: {},
    requirementsText: '',
    structuredItems: [],
    records: {
      history: '',
      departure: '',
      risks: '',
      references: '',
      verification: '',
      offer: '',
      practice: '',
      improve: '',
      relationship: '',
      quick: '',
      publicPad: '',
    },
    review: '',
    followUp: '',
    framework: 'STAR',
    frameworkParts: {},
    pinnedProjectIds: [],
    selectedResumeId: '',
    canvas: {
      notes: [],
      links: [],
      view: { x: 0, y: 0, z: 1 },
    },
    actionDrafts: [],
    createdAt: now,
    updatedAt: now,
  };
}

function tryMigrateLegacyIcc(): {
  session: InterviewSession | null;
  markdown: string | null;
} {
  try {
    const raw = window.localStorage.getItem(LEGACY_ICC_KEY);
    const legacy = safeJsonParse<Record<string, unknown>>(raw);
    if (!legacy || typeof legacy !== 'object') return { session: null, markdown: null };

    const session = createBlankSession({
      company: typeof legacy.company === 'string' ? legacy.company : '',
      position: typeof legacy.position === 'string' ? legacy.position : '',
      linkedSource: 'migrated',
    });

    if (typeof legacy.date === 'string') session.date = legacy.date;
    if (typeof legacy.requirements === 'string') session.requirementsText = legacy.requirements;
    if (typeof legacy.review === 'string') session.review = legacy.review;
    if (typeof legacy.follow === 'string') session.followUp = legacy.follow;
    if (legacy.checks && typeof legacy.checks === 'object') {
      session.checks = legacy.checks as Record<string, boolean>;
    }
    if (legacy.ratings && typeof legacy.ratings === 'object') {
      const out: Record<string, number | ''> = {};
      for (const [k, v] of Object.entries(legacy.ratings as Record<string, unknown>)) {
        const num = Number(v);
        out[k] = Number.isFinite(num) && num >= 1 && num <= 5 ? num : '';
      }
      session.ratings = out;
    }
    if (legacy.answers && typeof legacy.answers === 'object') {
      const ans = legacy.answers as Record<string, unknown>;
      session.questions = session.questions.map((q, idx) => ({
        ...q,
        answer: typeof ans[String(idx)] === 'string' ? (ans[String(idx)] as string) : q.answer,
      }));
    }
    if (legacy.records && typeof legacy.records === 'object') {
      const rec = legacy.records as Record<string, unknown>;
      session.records = {
        history: String(rec.history || ''),
        departure: String(rec.departure || ''),
        risks: String(rec.risks || ''),
        references: String(rec.references || ''),
        verification: String(rec.verification || ''),
        offer: String(rec.offer || ''),
        practice: String(rec.practice || ''),
        improve: String(rec.improve || ''),
        relationship: String(rec.relationship || ''),
        quick: String(rec.quick || ''),
        publicPad: '',
      };
    }
    if (legacy.parts && typeof legacy.parts === 'object') {
      session.frameworkParts = legacy.parts as Record<string, string>;
    }
    if (legacy.canvas && typeof legacy.canvas === 'object') {
      const cv = legacy.canvas as { notes?: unknown[]; links?: unknown[] };
      if (Array.isArray(cv.notes)) {
        session.canvas.notes = cv.notes
          .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
          .map((n, idx) => ({
            id: typeof n.id === 'string' ? n.id : `mig-n-${idx}`,
            kind:
              n.kind === 'text' || n.kind === 'shape' || n.kind === 'frame' ? n.kind : 'sticky',
            category:
              typeof n.category === 'string' &&
              [
                'General',
                'Question',
                'Employer answer',
                'Requirement',
                'Concern',
                'Follow-up',
                'Opportunity',
              ].includes(n.category)
                ? (n.category as InterviewSession['canvas']['notes'][number]['category'])
                : 'General',
            text: typeof n.text === 'string' ? n.text : '',
            x: Number.isFinite(Number(n.x)) ? Number(n.x) : 40 + idx * 32,
            y: Number.isFinite(Number(n.y)) ? Number(n.y) : 40 + idx * 32,
            w: Number.isFinite(Number(n.w)) ? Math.max(120, Number(n.w)) : 208,
            h: Number.isFinite(Number(n.h)) ? Math.max(64, Number(n.h)) : 112,
          }));
      }
      if (Array.isArray(cv.links)) {
        session.canvas.links = cv.links
          .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
          .map((l, idx) => ({
            id: typeof l.id === 'string' ? l.id : `mig-l-${idx}`,
            from: String(l.from || ''),
            to: String(l.to || ''),
          }))
          .filter((l) => l.from && l.to);
      }
    }

    const hasMeaningfulContent =
      Boolean(session.company || session.position || session.requirementsText || session.review || session.followUp) ||
      session.questions.some((q) => q.answer.trim().length > 0) ||
      session.canvas.notes.length > 0 ||
      Object.values(session.records).some((v) => v.trim().length > 0);

    const markdown =
      typeof legacy.md === 'string' && legacy.md.trim().length > 50 ? legacy.md : null;

    return { session: hasMeaningfulContent ? session : null, markdown };
  } catch {
    return { session: null, markdown: null };
  }
}

export function loadInterviewStore(initialTarget: TargetSettingsPayload): InterviewStoreState {
  const saved = safeJsonParse<InterviewStoreState>(
    typeof window !== 'undefined' ? window.localStorage.getItem(INTERVIEW_STORE_KEY) : null
  );

  if (saved && saved.version === 1 && Array.isArray(saved.sessions) && saved.sessions.length > 0) {
    const activeExists = saved.sessions.some((s) => s.id === saved.activeSessionId);
    return {
      ...saved,
      activeSessionId: activeExists ? saved.activeSessionId : saved.sessions[0].id,
      knowledgeTitle: saved.knowledgeTitle || SEED_KNOWLEDGE_TITLE,
      knowledgeMarkdown:
        typeof saved.knowledgeMarkdown === 'string' && saved.knowledgeMarkdown.trim().length > 0
          ? saved.knowledgeMarkdown
          : SEED_KNOWLEDGE_MARKDOWN,
      knowledgeVersions: Array.isArray(saved.knowledgeVersions) ? saved.knowledgeVersions : [],
      references: Array.isArray(saved.references) ? saved.references : [],
      employerSafeDefault: saved.employerSafeDefault !== false,
    };
  }

  const migrated = typeof window !== 'undefined' ? tryMigrateLegacyIcc() : { session: null, markdown: null };
  const initialSession =
    migrated.session ||
    createBlankSession({
      company: initialTarget.companyName,
      position: initialTarget.jobTitle,
      location: initialTarget.location,
      jobPosting: initialTarget.jobPosting,
      linkedSource: 'target-settings',
    });

  const md = migrated.markdown || SEED_KNOWLEDGE_MARKDOWN;
  return {
    version: 1,
    activeSessionId: initialSession.id,
    sessions: [initialSession],
    knowledgeTitle: SEED_KNOWLEDGE_TITLE,
    knowledgeMarkdown: md,
    knowledgeVersions: [
      {
        id: 'ver-initial-seed',
        label: 'Initial baseline · 2026 Job Problem.md',
        savedAt: new Date().toISOString(),
        sectionCount: (md.match(/^#{2,4} /gm) || []).length,
        charCount: md.length,
        content: md,
      },
    ],
    references: [],
    employerSafeDefault: true,
    migratedLegacyIcc: Boolean(migrated.session || migrated.markdown),
  };
}

export function computeSessionMetrics(session: InterviewSession): {
  prepDone: number;
  prepTotal: number;
  prepPct: number;
  answeredCount: number;
  questionTotal: number;
  fitPct: number | null;
  ratedCount: number;
} {
  const prepDone = PREP_CHECKLIST.filter((_, i) => Boolean(session.checks[`p${i}`])).length;
  const prepTotal = PREP_CHECKLIST.length;
  const prepPct = Math.round((prepDone / Math.max(1, prepTotal)) * 100);
  const answeredCount = session.questions.filter((q) => q.answer.trim().length > 0).length;
  const questionTotal = session.questions.length;
  const rated = ALIGNMENT_CRITERIA.filter(({ key }) => {
    const v = session.ratings[key];
    return typeof v === 'number' && v >= 1 && v <= 5;
  });
  const fitPct =
    rated.length === ALIGNMENT_CRITERIA.length
      ? Math.round(
          ALIGNMENT_CRITERIA.reduce((sum, { key, weight }) => {
            return sum + (Number(session.ratings[key]) * weight) / 5;
          }, 0)
        )
      : null;

  return {
    prepDone,
    prepTotal,
    prepPct,
    answeredCount,
    questionTotal,
    fitPct,
    ratedCount: rated.length,
  };
}

export function saveInterviewStore(
  state: InterviewStoreState,
  bridge?: CareerEngineInterviewBridge
): { ok: boolean; analytics: InterviewAnalyticsSummary } {
  const active = state.sessions.find((s) => s.id === state.activeSessionId) || state.sessions[0];
  const allMetrics = state.sessions.map(computeSessionMetrics);
  const avgPrep = allMetrics.length
    ? Math.round(allMetrics.reduce((a, b) => a + b.prepPct, 0) / allMetrics.length)
    : 0;
  const ratedFits = allMetrics.map((m) => m.fitPct).filter((v): v is number => v !== null);
  const avgFit = ratedFits.length
    ? Math.round(ratedFits.reduce((a, b) => a + b, 0) / ratedFits.length)
    : null;
  const totalAnswered = allMetrics.reduce((a, b) => a + b.answeredCount, 0);
  const totalTasksSynced = state.sessions.reduce(
    (sum, s) => sum + s.structuredItems.filter((i) => i.category === 'task' && i.syncedToWorkspace).length,
    0
  );

  const analytics: InterviewAnalyticsSummary = {
    sessionCount: state.sessions.length,
    averagePreparationPct: avgPrep,
    averageFitScorePct: avgFit,
    totalAnsweredQuestions: totalAnswered,
    totalTasksSynced,
    activeCompany: active?.company || '',
    activePosition: active?.position || '',
    updatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(INTERVIEW_STORE_KEY, JSON.stringify(state));
    window.localStorage.setItem(INTERVIEW_ANALYTICS_KEY, JSON.stringify(analytics));
    bridge?.onAnalyticsUpdated?.(analytics);
    window.dispatchEvent(new CustomEvent('ce:interview-analytics-updated', { detail: analytics }));
    return { ok: true, analytics };
  } catch {
    return { ok: false, analytics };
  }
}

export function loadWindowManagerState(): WindowManagerState {
  const saved = safeJsonParse<WindowManagerState>(
    typeof window !== 'undefined' ? window.localStorage.getItem(INTERVIEW_LAYOUT_KEY) : null
  );
  if (saved && saved.version === 1) {
    return {
      ...DEFAULT_WINDOW_MANAGER,
      ...saved,
      places: { ...DEFAULT_WINDOW_MANAGER.places, ...(saved.places || {}) },
      lastOpenPlace: { ...DEFAULT_WINDOW_MANAGER.lastOpenPlace, ...(saved.lastOpenPlace || {}) },
      rects: { ...DEFAULT_WINDOW_MANAGER.rects, ...(saved.rects || {}) },
      pinned: { ...DEFAULT_WINDOW_MANAGER.pinned, ...(saved.pinned || {}) },
      zOrder:
        Array.isArray(saved.zOrder) && saved.zOrder.length === 5
          ? saved.zOrder
          : DEFAULT_WINDOW_MANAGER.zOrder,
    };
  }
  const legacyLayout = safeJsonParse<{ width?: number }>(
    typeof window !== 'undefined' ? window.localStorage.getItem(LEGACY_ICC_LAYOUT_KEY) : null
  );
  return {
    ...DEFAULT_WINDOW_MANAGER,
    rightWidth:
      legacyLayout?.width && legacyLayout.width >= 280 && legacyLayout.width <= 620
        ? legacyLayout.width
        : DEFAULT_WINDOW_MANAGER.rightWidth,
  };
}

export function saveWindowManagerState(layout: WindowManagerState): void {
  try {
    window.localStorage.setItem(INTERVIEW_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadUiCollapseState(): UiCollapseState {
  const saved = safeJsonParse<UiCollapseState>(
    typeof window !== 'undefined' ? window.localStorage.getItem(INTERVIEW_UI_KEY) : null
  );
  return {
    navCollapsed: Boolean(saved?.navCollapsed),
    rightCollapsed: Boolean(saved?.rightCollapsed),
    focusMode: false,
    groups: saved?.groups && typeof saved.groups === 'object' ? saved.groups : {},
    cards: saved?.cards && typeof saved.cards === 'object' ? saved.cards : {},
  };
}

export function saveUiCollapseState(ui: UiCollapseState): void {
  try {
    window.localStorage.setItem(INTERVIEW_UI_KEY, JSON.stringify(ui));
  } catch {
    // Ignore storage quota errors
  }
}



export function syncTaskToCareerEngine(
  bridge: CareerEngineInterviewBridge | undefined,
  task: StructuredItem,
  contextLabel: string
): boolean {
  try {
    const current = safeJsonParse<Array<Record<string, unknown>>>(
      window.localStorage.getItem(INTERVIEW_TASKS_KEY)
    ) || [];
    const entry = {
      id: task.id,
      title: task.text,
      context: contextLabel,
      done: Boolean(task.done),
      source: 'Interview Workspace',
      createdAt: task.createdAt,
    };
    const nextList = [entry, ...current.filter((item) => item.id !== task.id)];
    window.localStorage.setItem(INTERVIEW_TASKS_KEY, JSON.stringify(nextList));

    // Also append to Main UI workspace learning/development tracker without duplicating
    const mainWs = readMainUiWorkspace(bridge);
    if (mainWs) {
      const learning = Array.isArray(mainWs.learning)
        ? (mainWs.learning as Array<Record<string, unknown>>)
        : [];
      const exists = learning.some((item) => item.id === `int-task-${task.id}`);
      if (!exists) {
        const nextWs = {
          ...mainWs,
          learning: [
            {
              id: `int-task-${task.id}`,
              title: task.text,
              topic: contextLabel || 'Interview Prep',
              status: task.done ? 'Completed' : 'In Progress',
              notes: 'Added from Interview Workspace',
              updatedAt: new Date().toISOString(),
            },
            ...learning,
          ],
        };
        const serialized = JSON.stringify(nextWs);
        if (bridge) {
          bridge.setShellStorageItem(MAIN_UI_WORKSPACE_KEY, serialized);
        } else {
          window.localStorage.setItem(MAIN_UI_WORKSPACE_KEY, serialized);
        }
      }
    }

    window.dispatchEvent(new CustomEvent('ce:interview-task-synced', { detail: entry }));
    return true;
  } catch {
    return false;
  }
}

export function readSharedCareerSnapshot(
  bridge?: CareerEngineInterviewBridge
): SharedCareerSnapshot {
  const resumes: SharedResumeSummary[] = [];
  const projects: SharedProjectSummary[] = [];
  const skillsMap = new Map<string, SharedSkillSummary>();
  const opportunities: SharedOpportunitySummary[] = [];

  let candidateName = 'Jaime A. Hernandez';
  let headline = 'CAD / BIM & Creative Technology';
  let location = 'Columbus, OH';
  let activeTargetRole = '';

  const addSkill = (s: SharedSkillSummary) => {
    const clean = s.name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const existing = skillsMap.get(key);
    if (!existing || (s.verified && !existing.verified)) {
      skillsMap.set(key, { ...s, name: clean });
    }
  };

  // 1. Canonical Master Profile
  const canonical = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(CANONICAL_PROFILE_KEY)
  );
  if (canonical) {
    const id = canonical.identity as Record<string, unknown> | undefined;
    if (id) {
      if (typeof id.fullName === 'string' && id.fullName.trim()) candidateName = id.fullName.trim();
      if (typeof id.headline === 'string' && id.headline.trim()) headline = id.headline.trim();
      if (typeof id.location === 'string' && id.location.trim()) location = id.location.trim();
    }
    const rawSkills = Array.isArray(canonical.skills) ? canonical.skills : [];
    const skillNames: string[] = [];
    for (const sk of rawSkills) {
      if (sk && typeof sk === 'object') {
        const obj = sk as Record<string, unknown>;
        const name = String(obj.name || obj.label || '').trim();
        if (name) {
          skillNames.push(name);
          addSkill({
            name,
            category: String(obj.category || obj.domain || 'General'),
            level: String(obj.level || obj.status || 'Active'),
            verified: obj.verified === true || obj.status === 'verified',
          });
        }
      }
    }
    const rawExp = Array.isArray(canonical.workExperience) ? canonical.workExperience : [];
    const experience = rawExp
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
      .map((e) => ({
        role: String(e.role || e.title || 'Role'),
        company: String(e.company || e.organization || ''),
        period: String(e.period || [e.startDate, e.endDate].filter(Boolean).join(' – ')),
        bullets: Array.isArray(e.bullets)
          ? e.bullets.map((b) => String(b)).filter(Boolean)
          : typeof e.summary === 'string' && e.summary
          ? [e.summary]
          : [],
      }));

    if (experience.length > 0 || skillNames.length > 0) {
      resumes.push({
        id: 'canonical-master-profile',
        title: `${candidateName} · Canonical Master Profile`,
        source: 'Canonical Profile',
        headline,
        summary: String((id && id.summary) || canonical.summary || ''),
        skills: skillNames,
        experience,
      });
    }

    const rawPosts = Array.isArray(canonical.posts) ? canonical.posts : [];
    for (const post of rawPosts) {
      if (!post || typeof post !== 'object') continue;
      const p = post as Record<string, unknown>;
      if (p.type === 'case-study' || p.type === 'project') {
        projects.push({
          id: `cp-${String(p.id || projects.length)}`,
          title: String(p.title || 'Featured work'),
          category: String(p.category || 'Case study'),
          summary: String(p.body || p.summary || ''),
          tools: Array.isArray(p.tags) ? p.tags.map(String) : [],
          outcome: String(p.impact || ''),
          url: String(p.url || ''),
          source: 'Canonical Profile',
        });
      }
    }
  }

  // 2. Career Doc workspace resumes
  const careerDoc = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(CAREER_DOC_GUEST_KEY)
  );
  if (careerDoc) {
    const docResumes = Array.isArray(careerDoc.resumes) ? careerDoc.resumes : [];
    for (const item of docResumes) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const content = (r.content || r.data || r) as Record<string, unknown>;
      const expRaw = Array.isArray(content.experience) ? content.experience : [];
      const skRaw = Array.isArray(content.skills) ? content.skills : [];
      const skills: string[] = [];
      for (const s of skRaw) {
        if (typeof s === 'string') skills.push(s);
        else if (s && typeof s === 'object') {
          const obj = s as Record<string, unknown>;
          if (typeof obj.name === 'string') skills.push(obj.name);
          if (Array.isArray(obj.items)) skills.push(...obj.items.map(String));
        }
      }
      resumes.push({
        id: `cd-${String(r.id || resumes.length)}`,
        title: String(r.title || r.name || 'Career Doc Resume'),
        source: 'Career Doc',
        headline: String(
          ((content.personalInfo as Record<string, unknown> | undefined)?.title) || headline
        ),
        summary: String(content.summary || ''),
        skills: Array.from(new Set(skills.filter(Boolean))),
        experience: expRaw
          .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
          .map((e) => ({
            role: String(e.position || e.role || e.title || 'Role'),
            company: String(e.company || ''),
            period: String(e.period || [e.startDate, e.endDate].filter(Boolean).join(' – ')),
            bullets: Array.isArray(e.highlights)
              ? e.highlights.map(String).filter(Boolean)
              : Array.isArray(e.bullets)
              ? e.bullets.map(String).filter(Boolean)
              : typeof e.description === 'string' && e.description
              ? [e.description]
              : [],
          })),
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
      });
    }
  }

  // 3. Skills Graph DB
  const skillsDb = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(SKILLS_DB_KEY)
  );
  const storedRole = window.localStorage.getItem(SKILLS_ACTIVE_ROLE_KEY) || '';
  if (storedRole) activeTargetRole = storedRole;
  if (skillsDb) {
    const nodes = Array.isArray(skillsDb.skills)
      ? skillsDb.skills
      : Array.isArray(skillsDb.nodes)
      ? skillsDb.nodes
      : [];
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const n = node as Record<string, unknown>;
      const name = String(n.name || n.label || n.title || '').trim();
      if (!name) continue;
      addSkill({
        name,
        category: String(n.domain || n.category || 'Technical'),
        level: String(n.level || n.proficiency || n.status || 'Tracked'),
        verified:
          n.verified === true ||
          n.status === 'verified' ||
          n.status === 'mastered' ||
          Number(n.level) >= 3,
      });
    }
  }

  // 4. Main UI workspace (projects, resumes, applications, opportunities, skills)
  const mainWs = readMainUiWorkspace(bridge);
  if (mainWs) {
    const rawProjects = Array.isArray(mainWs.projects) ? mainWs.projects : [];
    for (const proj of rawProjects) {
      if (!proj || typeof proj !== 'object') continue;
      const p = proj as Record<string, unknown>;
      projects.push({
        id: `mu-p-${String(p.id || projects.length)}`,
        title: String(p.title || p.name || 'Portfolio project'),
        category: String(p.category || p.type || p.role || 'Project'),
        summary: String(p.summary || p.description || ''),
        tools: Array.isArray(p.tools)
          ? p.tools.map(String)
          : Array.isArray(p.tags)
          ? p.tags.map(String)
          : typeof p.stack === 'string'
          ? p.stack.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
        outcome: String(p.outcome || p.impact || p.metrics || ''),
        url: String(p.url || p.link || p.demoUrl || ''),
        source: 'Main UI',
      });
    }

    const rawResumes = Array.isArray(mainWs.resumes) ? mainWs.resumes : [];
    for (const res of rawResumes) {
      if (!res || typeof res !== 'object') continue;
      const r = res as Record<string, unknown>;
      resumes.push({
        id: `mu-r-${String(r.id || resumes.length)}`,
        title: String(r.title || r.name || 'Workspace Resume'),
        source: 'Main UI',
        headline: String(r.targetRole || r.focus || headline),
        summary: String(r.summary || r.notes || ''),
        skills: Array.isArray(r.skills) ? r.skills.map(String) : [],
        experience: [],
        updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
      });
    }

    const rawApps = Array.isArray(mainWs.applications) ? mainWs.applications : [];
    for (const app of rawApps) {
      if (!app || typeof app !== 'object') continue;
      const a = app as Record<string, unknown>;
      opportunities.push({
        id: String(a.id || `app-${opportunities.length}`),
        company: String(a.company || a.organization || 'Employer'),
        position: String(a.role || a.title || a.position || 'Role'),
        location: String(a.location || ''),
        status: String(a.status || a.stage || 'Applied'),
        description: String(a.description || a.notes || ''),
        kind: 'application',
      });
    }

    const rawOpps = Array.isArray(mainWs.opportunities) ? mainWs.opportunities : [];
    for (const opp of rawOpps) {
      if (!opp || typeof opp !== 'object') continue;
      const o = opp as Record<string, unknown>;
      opportunities.push({
        id: String(o.id || `opp-${opportunities.length}`),
        company: String(o.company || o.organization || 'Employer'),
        position: String(o.role || o.title || o.position || 'Opportunity'),
        location: String(o.location || ''),
        status: String(o.status || o.priority || 'Saved'),
        description: String(o.description || o.notes || ''),
        kind: 'opportunity',
      });
    }

    const rawWsSkills = Array.isArray(mainWs.skills) ? mainWs.skills : [];
    for (const wsSkill of rawWsSkills) {
      if (typeof wsSkill === 'string') {
        addSkill({ name: wsSkill, category: 'Workspace', level: 'Listed', verified: false });
      } else if (wsSkill && typeof wsSkill === 'object') {
        const s = wsSkill as Record<string, unknown>;
        addSkill({
          name: String(s.name || s.title || ''),
          category: String(s.category || 'Workspace'),
          level: String(s.level || 'Listed'),
          verified: s.verified === true,
        });
      }
    }
  }

  const aiCfg = loadAiProviderConfig();
  const aiFmt = formatHeaderProviderLabel(aiCfg);

  return {
    candidateName,
    headline,
    location,
    activeTargetRole,
    resumes,
    projects,
    skills: Array.from(skillsMap.values()),
    opportunities,
    aiProviderName: aiFmt.providerName,
    aiModelName: aiFmt.modelName,
  };
}

const KNOWN_ROLE_KEYWORDS = [
  'AutoCAD',
  'Revit',
  'BIM',
  'Civil 3D',
  'MicroStation',
  'GIS',
  'ArcGIS',
  'QGIS',
  'CAD',
  'Blueprint',
  'OSP',
  'Fiber',
  'Utilities',
  'Drafting',
  'Blender',
  'SketchUp',
  'Rhino',
  'Three.js',
  'Unreal Engine',
  'Adobe Illustrator',
  'Photoshop',
  'InDesign',
  'Figma',
  'UI/UX',
  'Pre-press',
  'Print production',
  'React',
  'TypeScript',
  'JavaScript',
  'HTML',
  'CSS',
  'SQL',
  'Excel',
  'Navisworks',
  'Bluebeam',
  'QA/QC',
  'Documentation',
  'Remote',
  'Customer support',
  'Project coordination',
];

export function computeSkillMatch(
  jobText: string,
  skills: SharedSkillSummary[]
): { matched: string[]; gaps: string[] } {
  const haystack = jobText.toLowerCase();
  if (!haystack.trim()) return { matched: [], gaps: [] };

  const matched = new Set<string>();
  const skillNamesLower = new Set(skills.map((s) => s.name.toLowerCase()));

  for (const sk of skills) {
    const token = sk.name.trim().toLowerCase();
    if (token.length >= 2 && haystack.includes(token)) {
      matched.add(sk.name);
    }
  }

  const gaps = new Set<string>();
  for (const kw of KNOWN_ROLE_KEYWORDS) {
    const lower = kw.toLowerCase();
    if (haystack.includes(lower)) {
      const hasSkill =
        skillNamesLower.has(lower) ||
        Array.from(skillNamesLower).some((s) => s.includes(lower) || lower.includes(s));
      if (hasSkill) matched.add(kw);
      else gaps.add(kw);
    }
  }

  return {
    matched: Array.from(matched),
    gaps: Array.from(gaps),
  };
}

export function buildExportMarkdown(
  session: InterviewSession,
  mode: 'employer-safe' | 'internal-backup'
): string {
  const metrics = computeSessionMetrics(session);
  const title = `${session.position || 'Interview Role'}${session.company ? ` — ${session.company}` : ''}`;
  const lines: string[] = [
    `# ${title}`,
    mode === 'employer-safe'
      ? '_Export boundary: Employer-safe (private reflections, employment history risks, and internal concerns excluded)_'
      : '_Export boundary: Internal backup (includes private notes, concerns, and self-review)_',
    '',
    `- **Company:** ${session.company || 'Not specified'}`,
    `- **Position:** ${session.position || 'Not specified'}`,
    `- **Location:** ${session.location || 'Not specified'}`,
    `- **Interview date:** ${session.date || 'Not scheduled'}`,
    `- **Preparation:** ${metrics.prepDone}/${metrics.prepTotal} (${metrics.prepPct}%)`,
    `- **Answers prepared:** ${metrics.answeredCount}/${metrics.questionTotal}`,
    ...(mode === 'internal-backup' && metrics.fitPct !== null
      ? [`- **Weighted employer fit:** ${metrics.fitPct}%`]
      : []),
    '',
  ];

  const reqs = session.structuredItems.filter((i) => i.category === 'requirement');
  if (session.requirementsText.trim() || reqs.length > 0) {
    lines.push('## Role Requirements');
    if (session.requirementsText.trim()) lines.push(session.requirementsText.trim());
    for (const r of reqs) lines.push(`- ${r.text}`);
    lines.push('');
  }

  const questions = session.questions.filter(
    (q) => q.answer.trim().length > 0 && (mode === 'internal-backup' || !q.isPrivate)
  );
  if (questions.length > 0) {
    lines.push('## Prepared Talking Points');
    for (const q of questions) {
      lines.push(`### ${q.question}`);
      lines.push(q.answer.trim());
      lines.push('');
    }
  }

  if (session.followUp.trim()) {
    lines.push('## Follow-Up Draft');
    lines.push(session.followUp.trim());
    lines.push('');
  }

  const followUpQs = session.structuredItems.filter(
    (i) => i.category === 'follow-up' && (mode === 'internal-backup' || !i.isPrivate)
  );
  if (followUpQs.length > 0) {
    lines.push('## Questions & Follow-Ups');
    for (const f of followUpQs) lines.push(`- ${f.text}`);
    lines.push('');
  }

  if (session.records.publicPad.trim()) {
    lines.push('## Shared Discussion Notes');
    lines.push(session.records.publicPad.trim());
    lines.push('');
  }

  if (mode === 'internal-backup') {
    const employerResponses = session.structuredItems.filter((i) => i.category === 'employer-response');
    const gaps = session.structuredItems.filter((i) => i.category === 'gap');
    const concerns = session.structuredItems.filter((i) => i.category === 'concern');
    const opps = session.structuredItems.filter((i) => i.category === 'opportunity');
    const tasks = session.structuredItems.filter((i) => i.category === 'task');

    if (employerResponses.length) {
      lines.push('## Employer Responses');
      employerResponses.forEach((i) => lines.push(`- ${i.text}`));
      lines.push('');
    }
    if (opps.length) {
      lines.push('## Opportunities & Signals');
      opps.forEach((i) => lines.push(`- ${i.text}`));
      lines.push('');
    }
    if (gaps.length) {
      lines.push('## Qualification Gaps (Private)');
      gaps.forEach((i) => lines.push(`- ${i.text}`));
      lines.push('');
    }
    if (concerns.length) {
      lines.push('## Professional Concerns (Private)');
      concerns.forEach((i) => lines.push(`- ${i.text}`));
      lines.push('');
    }
    if (tasks.length) {
      lines.push('## Actionable Tasks');
      tasks.forEach((i) => lines.push(`- [${i.done ? 'x' : ' '}] ${i.text}`));
      lines.push('');
    }
    if (session.records.history || session.records.departure || session.records.risks) {
      lines.push('## Employment History (Private)');
      if (session.records.history) lines.push(`### Verified record\n${session.records.history}`);
      if (session.records.departure) lines.push(`### Departure explanation\n${session.records.departure}`);
      if (session.records.risks) lines.push(`### Unverified concerns / checks\n${session.records.risks}`);
      lines.push('');
    }
    if (session.review.trim() || session.records.improve.trim()) {
      lines.push('## Interview Review (Private)');
      if (session.review.trim()) lines.push(session.review.trim());
      if (session.records.improve.trim()) lines.push(`### Development plan\n${session.records.improve.trim()}`);
      lines.push('');
    }
    if (session.records.quick.trim()) {
      lines.push('## Private Notebook');
      lines.push(session.records.quick.trim());
      lines.push('');
    }
    if (session.canvas.notes.length > 0) {
      lines.push('## Canvas Notes (Private)');
      session.canvas.notes.forEach((n) => lines.push(`- **${n.category}** (${n.kind}): ${n.text.replace(/\n+/g, ' ')}`));
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function buildExportJson(
  session: InterviewSession,
  mode: 'employer-safe' | 'internal-backup'
): string {
  if (mode === 'internal-backup') {
    return JSON.stringify({ exportBoundary: 'internal-backup', session }, null, 2);
  }
  return JSON.stringify(
    {
      exportBoundary: 'employer-safe',
      company: session.company,
      position: session.position,
      location: session.location,
      date: session.date,
      requirements: session.structuredItems
        .filter((i) => i.category === 'requirement' && !i.isPrivate)
        .map((i) => i.text),
      talkingPoints: session.questions
        .filter((q) => !q.isPrivate && q.answer.trim().length > 0)
        .map((q) => ({ question: q.question, answer: q.answer })),
      followUpQuestions: session.structuredItems
        .filter((i) => i.category === 'follow-up' && !i.isPrivate)
        .map((i) => i.text),
      followUpDraft: session.followUp,
      sharedNotes: session.records.publicPad,
    },
    null,
    2
  );
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/markdown'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// IndexedDB helper for optional local private resume/portfolio file attachments
function openQuickDocsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(QUICK_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(QUICK_DB_STORE)) {
        db.createObjectStore(QUICK_DB_STORE, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

export async function getQuickDoc(slot: 'resume' | 'portfolio'): Promise<QuickDocRecord | null> {
  try {
    const db = await openQuickDocsDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(QUICK_DB_STORE, 'readonly');
      const store = tx.objectStore(QUICK_DB_STORE);
      const req = store.get(slot);
      req.onsuccess = () => {
        const val = req.result as QuickDocRecord | undefined;
        resolve(val && val.blob ? val : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveQuickDoc(slot: 'resume' | 'portfolio', file: File): Promise<QuickDocRecord> {
  const record: QuickDocRecord = {
    slot,
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
    updatedAt: new Date().toISOString(),
    blob: file,
  };
  const db = await openQuickDocsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUICK_DB_STORE, 'readwrite');
    tx.objectStore(QUICK_DB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save document'));
  });
  return record;
}

export async function removeQuickDoc(slot: 'resume' | 'portfolio'): Promise<void> {
  try {
    const db = await openQuickDocsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(QUICK_DB_STORE, 'readwrite');
      tx.objectStore(QUICK_DB_STORE).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore errors
  }
}
