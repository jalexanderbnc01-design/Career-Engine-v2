import {
  readMainUiWorkspace,
  ShellStorageBridge,
  writeMainUiWorkspace,
} from '../shared/mainUiStorage';
import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type {
  CareerPlanOverviewMetrics,
  InterviewGapSummary,
  NormalizedApplicationRecord,
  NormalizedResumeRecord,
} from '../types';
import { readCanonicalRaw } from './identityAndEmployment';
import { opportunitiesRepository } from './skillsAndOpportunities';
import { asRecord, asString, KEYS } from './storageKeys';

function readPlanStateRaw(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  return safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerPlanState));
}

function readPlanRoutesRaw(): Record<string, Record<string, unknown>> {
  if (typeof window === 'undefined') return {};
  const raw = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(KEYS.careerPlanJobRoutes)
  );
  if (!raw) return {};
  const out: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const rec = asRecord(v);
    if (rec) out[k] = rec;
  }
  return out;
}

function formatGradeCode(level: unknown): string {
  const n = typeof level === 'number' && Number.isFinite(level) ? level : 0;
  return `L${String(Math.max(0, Math.min(99, Math.round(n)))).padStart(2, '0')}`;
}

export const applicationsRepository = {
  read(bridge?: ShellStorageBridge): {
    items: NormalizedApplicationRecord[];
    interviewSessionCount: number;
    interviewGaps: InterviewGapSummary[];
  } {
    const mainWs = readMainUiWorkspace(bridge);
    const docRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerDocWorkspace))
        : null;
    const intRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.interviewSessions))
        : null;
    const analyticsRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.interviewAnalytics))
        : null;
    const planState = readPlanStateRaw();
    const jobRoutes = readPlanRoutesRaw();

    const sessions = Array.isArray(intRaw?.sessions)
      ? intRaw.sessions.map((s) => asRecord(s)).filter((s): s is Record<string, unknown> => Boolean(s))
      : [];

    const existingPlanNotesText = (() => {
      const routes = Array.isArray(planState?.routes) ? planState.routes : [];
      const texts: string[] = [];
      for (const r of routes) {
        const notes = Array.isArray(asRecord(r)?.notes) ? (asRecord(r)?.notes as unknown[]) : [];
        for (const n of notes) {
          texts.push(asString(asRecord(n)?.text).toLowerCase());
        }
      }
      return texts.join('\n');
    })();

    const gapMap = new Map<string, InterviewGapSummary>();
    const addGap = (gap: string, sessionId: string, company: string, position: string) => {
      const clean = gap.trim();
      if (!clean || clean.length < 2) return;
      const key = clean.toLowerCase();
      if (gapMap.has(key)) return;
      gapMap.set(key, {
        sessionId,
        company,
        position,
        gap: clean,
        trackedInCareerPlan: existingPlanNotesText.includes(key),
      });
    };

    const topGaps = Array.isArray(analyticsRaw?.topGaps)
      ? analyticsRaw.topGaps
      : Array.isArray(analyticsRaw?.recurringGaps)
      ? analyticsRaw.recurringGaps
      : [];
    for (const g of topGaps) {
      if (typeof g === 'string') {
        addGap(g, 'analytics', 'Interview Analytics', 'Recurring gap');
      } else {
        const rec = asRecord(g);
        const label = asString(rec?.skill) || asString(rec?.name) || asString(rec?.label);
        if (label) addGap(label, 'analytics', 'Interview Analytics', 'Recurring gap');
      }
    }

    for (const s of sessions) {
      const sid = asString(s.id, 'session');
      const company = asString(s.company, 'Target company');
      const position = asString(s.position, 'Target role');
      for (const field of ['skillGaps', 'gaps', 'missingSkills']) {
        const arr = s[field];
        if (!Array.isArray(arr)) continue;
        for (const entry of arr) {
          const text = typeof entry === 'string' ? entry : asString(asRecord(entry)?.text) || asString(asRecord(entry)?.name);
          if (text) addGap(text, sid, company, position);
        }
      }
    }

    const apps: NormalizedApplicationRecord[] = [];
    const seen = new Set<string>();
    const routesList = Array.isArray(planState?.routes)
      ? planState.routes.map((r) => asRecord(r)).filter((r): r is Record<string, unknown> => Boolean(r))
      : [];
    const routeNameById = new Map(routesList.map((r) => [asString(r.id), asString(r.name)]));

    const pickDate = (...vals: unknown[]): string | null => {
      for (const v of vals) {
        const s = asString(v);
        if (s && Number.isFinite(Date.parse(s))) return s;
      }
      return null;
    };

    const pushApp = (
      id: string,
      company: string,
      role: string,
      status: string,
      source: string,
      meta: Record<string, unknown>
    ) => {
      const key = `${company.toLowerCase()}::${role.toLowerCase()}`;
      if ((!company && !role) || seen.has(key)) return;
      seen.add(key);
      const matchedSession = sessions.find(
        (s) =>
          asString(s.company).toLowerCase() === company.toLowerCase() &&
          asString(s.position).toLowerCase() === role.toLowerCase()
      );
      const matchedRouteEntry = Object.values(jobRoutes).find(
        (jr) =>
          asString(jr.company).toLowerCase() === company.toLowerCase() &&
          asString(jr.title).toLowerCase() === role.toLowerCase()
      );
      const matchedRouteIds = Array.isArray(matchedRouteEntry?.routeIds)
        ? matchedRouteEntry.routeIds.filter((x): x is string => typeof x === 'string')
        : [];
      const careerRouteId = matchedRouteIds[0] || undefined;
      apps.push({
        id,
        company: company || 'Employer',
        role: role || 'Role',
        status: status || 'Tracked',
        source,
        description:
          asString(meta.description) || asString(meta.jobDescription) || asString(meta.summary) || undefined,
        url: asString(meta.url) || asString(meta.jobUrl) || asString(meta.sourceUrl) || undefined,
        location: asString(meta.location) || asString(meta.jobLocation) || undefined,
        stageGroup: asString(meta.group) || asString(meta.stage) || asString(meta.column) || undefined,
        notes: asString(meta.notes) || asString(meta.applicationNotes) || asString(meta.nextStep) || undefined,
        appliedAt: pickDate(meta.appliedAt, meta.appliedDate, meta.applicationDate, meta.dateApplied, meta.createdAt),
        updatedAt: pickDate(meta.updatedAt, meta.lastUpdated, meta.lastActivityAt, meta.modifiedAt),
        followUpAt: pickDate(meta.followUpAt, meta.nextFollowUp, meta.reminderDate),
        interviewAt: pickDate(meta.interviewAt, meta.interviewDate, matchedSession?.updatedAt),
        interviewSessionId: matchedSession ? asString(matchedSession.id) || undefined : undefined,
        careerRouteId,
        careerRouteName: careerRouteId ? routeNameById.get(careerRouteId) || careerRouteId : undefined,
        hasInterviewSession: Boolean(matchedSession),
        hasCareerPlanRoute: Boolean(matchedRouteEntry),
      });
    };

    const mainApps = Array.isArray(mainWs?.applications) ? mainWs.applications : [];
    for (const a of mainApps) {
      const r = asRecord(a);
      if (!r) continue;
      pushApp(
        asString(r.id, makeCoreId('app')),
        asString(r.company) || asString(r.organization),
        asString(r.role) || asString(r.title) || asString(r.position) || asString(r.jobTitle),
        asString(r.status, 'Applied'),
        'main-ui',
        r
      );
    }

    const docJobs = Array.isArray(docRaw?.jobs)
      ? docRaw.jobs
      : Array.isArray(docRaw?.applications)
      ? docRaw.applications
      : [];
    for (const a of docJobs) {
      const r = asRecord(a);
      if (!r || r.isNoteOnly === true) continue;
      pushApp(
        asString(r.id, makeCoreId('app')),
        asString(r.company) || asString(r.companyName),
        asString(r.role) || asString(r.title) || asString(r.position) || asString(r.jobTitle),
        asString(r.status, 'Tracked'),
        'career-doc',
        r
      );
    }

    return {
      items: apps,
      interviewSessionCount: sessions.length,
      interviewGaps: Array.from(gapMap.values()),
    };
  },
};

export const resumesRepository = {
  read(): {
    items: NormalizedResumeRecord[];
    canonicalPortfolioCount: number;
    portfolioItems: Array<{ id: string; title: string; url: string; summary: string }>;
  } {
    const docRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerDocWorkspace))
        : null;
    const canonical = readCanonicalRaw();
    const items: NormalizedResumeRecord[] = [];

    const resumesRaw = Array.isArray(docRaw?.resumes)
      ? docRaw.resumes
      : Array.isArray(docRaw?.documents)
      ? docRaw.documents
      : [];
    for (const r of resumesRaw) {
      const rec = asRecord(r);
      if (!rec) continue;
      items.push({
        id: asString(rec.id, makeCoreId('res')),
        title: asString(rec.title) || asString(rec.name, 'Untitled resume'),
        updatedAt: asString(rec.updatedAt) || null,
        source: 'career-doc',
        versionLabel: asString(rec.version) || asString(rec.style) || undefined,
        targetRole: asString(rec.targetRole) || asString(rec.role) || undefined,
      });
    }
    if (items.length === 0 && docRaw && (docRaw.resume || docRaw.profile)) {
      const resObj = asRecord(docRaw.resume);
      items.push({
        id: 'career-doc-active',
        title: asString(resObj?.title, 'Active Career Doc Resume'),
        updatedAt: asString(docRaw.updatedAt) || null,
        source: 'career-doc',
        versionLabel: asString(resObj?.style) || 'active',
      });
    }
    const portfolioRaw = Array.isArray(canonical?.portfolio) ? canonical.portfolio : [];
    const portfolioItems = portfolioRaw
      .map((entry, idx) => {
        const rec = asRecord(entry);
        if (!rec) return null;
        const title = asString(rec.title) || asString(rec.name);
        if (!title) return null;
        return {
          id: asString(rec.id, `port-${idx}`),
          title,
          url: asString(rec.url),
          summary: asString(rec.summary) || asString(rec.description),
        };
      })
      .filter((x): x is { id: string; title: string; url: string; summary: string } => Boolean(x));

    return {
      items,
      canonicalPortfolioCount: portfolioItems.length,
      portfolioItems,
    };
  },
};

export const careerPlansRepository = {
  read(bridge?: ShellStorageBridge): CareerPlanOverviewMetrics {
    const state = readPlanStateRaw();
    const routes = Array.isArray(state?.routes)
      ? state.routes.map((r) => asRecord(r)).filter((r): r is Record<string, unknown> => Boolean(r))
      : [];
    const nodes = Array.isArray(state?.nodes)
      ? state.nodes.map((n) => asRecord(n)).filter((n): n is Record<string, unknown> => Boolean(n))
      : [];
    const exists = Boolean(state && routes.length > 0 && nodes.length > 0);
    if (!exists) {
      return {
        exists: false,
        activeRouteId: '',
        activeRouteName: '',
        currentStageTitle: '',
        currentGrade: '',
        progressPct: 0,
        doneBlocks: 0,
        totalBlocks: 0,
        openMilestoneTasks: [],
        existingEvidenceLinkCount: 0,
        linkableCanonicalEvidence: [],
        orphanedJobRouteIds: [],
        summaryExists: Boolean(
          typeof window !== 'undefined' && window.localStorage.getItem(KEYS.careerPlanSummary)
        ),
        summaryStale: false,
        summaryDiffFields: [],
      };
    }

    const activeRouteId = asString(state?.activeRouteId);
    const activeRoute =
      routes.find((r) => asString(r.id) === activeRouteId) || routes[0];
    const waypointIds = Array.isArray(activeRoute.waypoints)
      ? activeRoute.waypoints.filter((x): x is string => typeof x === 'string')
      : [];
    const nodeMap = new Map(nodes.map((n) => [asString(n.id), n]));
    const routeNodes = waypointIds
      .map((id) => nodeMap.get(id))
      .filter((n): n is Record<string, unknown> => Boolean(n));

    const totalBlocks = routeNodes.length || nodes.length;
    const activeBlockPool = routeNodes.length ? routeNodes : nodes;
    const doneBlocks = activeBlockPool.filter((n) => asString(n.status) === 'done').length;
    const progressPct = totalBlocks > 0 ? Math.round((doneBlocks / totalBlocks) * 100) : 0;

    const currentNode =
      activeBlockPool.find((n) => asString(n.status) === 'current') ||
      nodes.find((n) => asString(n.status) === 'current') ||
      activeBlockPool[0];
    const currentStageTitle = asString(currentNode?.title, 'Current stage');
    const currentGrade = formatGradeCode(currentNode?.level);

    // Compare open criteria on active current/planned blocks against Main UI learning list
    const mainWs = readMainUiWorkspace(bridge);
    const learning = Array.isArray(mainWs?.learning) ? mainWs.learning : [];
    const syncedTexts = new Set(
      learning.map((l) => (asString(asRecord(l)?.title) || asString(asRecord(l)?.text)).toLowerCase())
    );
    const planTasksLog =
      typeof window !== 'undefined'
        ? safeJsonParse<Array<Record<string, unknown>>>(window.localStorage.getItem(KEYS.careerPlanTasks)) || []
        : [];
    for (const t of planTasksLog) {
      const txt = asString(t.text).toLowerCase();
      if (txt) syncedTexts.add(txt);
    }

    const openMilestoneTasks: CareerPlanOverviewMetrics['openMilestoneTasks'] = [];
    for (const block of activeBlockPool) {
      const status = asString(block.status);
      if (status === 'done' || status === 'foundation') continue;
      const criteria = Array.isArray(block.criteria) ? block.criteria : [];
      const bTitle = asString(block.title, 'Stage');
      for (const c of criteria) {
        const cr = asRecord(c);
        if (!cr || cr.done === true) continue;
        const text = asString(cr.text);
        if (!text) continue;
        const lower = text.toLowerCase();
        const alreadySynced =
          syncedTexts.has(lower) ||
          Array.from(syncedTexts).some((s) => s.includes(lower));
        openMilestoneTasks.push({
          id: asString(cr.id, makeCoreId('crit')),
          blockTitle: bTitle,
          text,
          alreadySynced,
        });
      }
    }

    // Evidence links across route nodes vs canonical portfolio/resume
    let existingEvidenceLinkCount = 0;
    const existingRefs = new Set<string>();
    for (const n of nodes) {
      const links = Array.isArray(n.links) ? n.links : [];
      existingEvidenceLinkCount += links.length;
      for (const l of links) {
        const rec = asRecord(l);
        const titleKey = asString(rec?.title).toLowerCase();
        const refKey = asString(rec?.ref).toLowerCase();
        if (titleKey) existingRefs.add(titleKey);
        if (refKey) existingRefs.add(refKey);
      }
    }

    const linkableCanonicalEvidence: CareerPlanOverviewMetrics['linkableCanonicalEvidence'] = [];
    if (currentNode) {
      const targetBlockId = asString(currentNode.id);
      const targetBlockTitle = asString(currentNode.title, 'Current stage');
      const canonical = readCanonicalRaw();
      const portfolio = Array.isArray(canonical?.portfolio) ? canonical.portfolio : [];
      for (const item of portfolio.slice(0, 4)) {
        const pr = asRecord(item);
        const title = asString(pr?.title) || asString(pr?.name);
        const ref = asString(pr?.url) || `profile://portfolio/${asString(pr?.id, title)}`;
        if (title && !existingRefs.has(title.toLowerCase()) && !existingRefs.has(ref.toLowerCase())) {
          linkableCanonicalEvidence.push({
            targetBlockId,
            targetBlockTitle,
            title,
            type: 'portfolio',
            ref,
          });
        }
      }
      const resumes = resumesRepository.read().items;
      for (const res of resumes.slice(0, 2)) {
        const ref = `career-doc://resume/${res.id}`;
        if (!existingRefs.has(res.title.toLowerCase()) && !existingRefs.has(ref.toLowerCase())) {
          linkableCanonicalEvidence.push({
            targetBlockId,
            targetBlockTitle,
            title: res.title,
            type: 'resume',
            ref,
          });
        }
      }
    }

    // Check orphaned job-route assignments pointing to non-existent route IDs
    const validRouteIds = new Set(routes.map((r) => asString(r.id)));
    const jobRoutes = readPlanRoutesRaw();
    const opps = opportunitiesRepository.read().unique;
    const knownJobIds = new Set(opps.map((o) => o.id));
    const orphanedJobRouteIds: Array<{ jobId: string; title: string; company: string }> = [];
    for (const [jobId, entry] of Object.entries(jobRoutes)) {
      const rIds = Array.isArray(entry.routeIds)
        ? entry.routeIds.filter((x): x is string => typeof x === 'string')
        : [];
      const hasMissingRoute = rIds.length === 0 || rIds.some((id) => !validRouteIds.has(id));
      const removedSavedJob = opps.length > 0 && asString(entry.source) === 'saved' && !knownJobIds.has(jobId);
      if (hasMissingRoute || removedSavedJob) {
        orphanedJobRouteIds.push({
          jobId,
          title: asString(entry.title, jobId),
          company: asString(entry.company, 'Employer'),
        });
      }
    }

    // Compare Main UI overview summary cache
    const summaryRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerPlanSummary))
        : null;
    const summaryDiffFields: string[] = [];
    const activeRouteName = asString(activeRoute.name, 'Active route');
    if (!summaryRaw) {
      summaryDiffFields.push('summary record missing');
    } else {
      if (asString(summaryRaw.activeRouteName) !== activeRouteName) {
        summaryDiffFields.push('activeRouteName');
      }
      if (asString(summaryRaw.currentStageTitle) !== currentStageTitle) {
        summaryDiffFields.push('currentStageTitle');
      }
      if (typeof summaryRaw.progressPct === 'number' && summaryRaw.progressPct !== progressPct) {
        summaryDiffFields.push('progressPct');
      }
    }

    return {
      exists,
      activeRouteId: asString(activeRoute.id),
      activeRouteName,
      currentStageTitle,
      currentGrade,
      progressPct,
      doneBlocks,
      totalBlocks,
      openMilestoneTasks,
      existingEvidenceLinkCount,
      linkableCanonicalEvidence,
      orphanedJobRouteIds,
      summaryExists: Boolean(summaryRaw),
      summaryStale: summaryDiffFields.length > 0,
      summaryDiffFields,
    };
  },

  refreshSummary(bridge?: ShellStorageBridge): { before: string; after: string; summary: Record<string, unknown> } {
    const metrics = this.read(bridge);
    if (!metrics.exists) {
      throw new Error('Career Plan workspace has not been initialized yet.');
    }
    const prev = safeJsonParse<Record<string, unknown>>(
      window.localStorage.getItem(KEYS.careerPlanSummary)
    );
    const now = new Date().toISOString();
    const summary = {
      ...(prev || {}),
      activeRouteId: metrics.activeRouteId,
      activeRouteName: metrics.activeRouteName,
      currentStageTitle: metrics.currentStageTitle,
      currentGrade: metrics.currentGrade,
      progressPct: metrics.progressPct,
      doneBlocks: metrics.doneBlocks,
      totalBlocks: metrics.totalBlocks,
      updatedAt: now,
    };
    window.localStorage.setItem(KEYS.careerPlanSummary, JSON.stringify(summary));
    return {
      before: prev
        ? `${asString(prev.activeRouteName, 'Unset')} · ${asString(prev.currentStageTitle, 'Unset')} (${String(prev.progressPct ?? '?')}%)`
        : 'Missing summary snapshot',
      after: `${metrics.activeRouteName} · ${metrics.currentStageTitle} (${metrics.progressPct}%)`,
      summary,
    };
  },

  pruneOrphanedJobRoutes(): { before: string; after: string; removedCount: number } {
    const state = readPlanStateRaw();
    const routes = Array.isArray(state?.routes) ? state.routes : [];
    const validRouteIds = new Set(routes.map((r) => asString(asRecord(r)?.id)).filter(Boolean));
    const jobRoutes = readPlanRoutesRaw();
    const beforeCount = Object.keys(jobRoutes).length;
    const opps = opportunitiesRepository.read().unique;
    const knownJobIds = new Set(opps.map((o) => o.id));
    const next: Record<string, Record<string, unknown>> = {};
    let removedCount = 0;

    for (const [jobId, entry] of Object.entries(jobRoutes)) {
      const rIds = Array.isArray(entry.routeIds)
        ? entry.routeIds.filter((id): id is string => typeof id === 'string' && validRouteIds.has(id))
        : [];
      const removedSavedJob = opps.length > 0 && asString(entry.source) === 'saved' && !knownJobIds.has(jobId);
      if (rIds.length === 0 || removedSavedJob) {
        removedCount += 1;
        continue;
      }
      next[jobId] = { ...entry, routeIds: rIds };
    }
    window.localStorage.setItem(KEYS.careerPlanJobRoutes, JSON.stringify(next));
    return {
      before: `${beforeCount} job-route entries`,
      after: `${Object.keys(next).length} valid job-route entries (${removedCount} pruned)`,
      removedCount,
    };
  },

  addInterviewGapsAsRouteNotes(gaps: string[]): { before: string; after: string; addedCount: number } {
    const state = readPlanStateRaw();
    if (!state || !Array.isArray(state.routes) || state.routes.length === 0) {
      throw new Error('Career Plan routes have not been initialized yet.');
    }
    const routes = state.routes.map((r) => ({ ...(asRecord(r) || {}) }));
    const activeId = asString(state.activeRouteId);
    const idx = Math.max(0, routes.findIndex((r) => asString(r.id) === activeId));
    const targetRoute = routes[idx];
    const notes = Array.isArray(targetRoute.notes) ? [...targetRoute.notes] : [];
    const beforeCount = notes.length;
    const existingText = notes.map((n) => asString(asRecord(n)?.text).toLowerCase()).join('\n');
    let addedCount = 0;
    const now = new Date().toISOString();

    for (const gap of gaps) {
      const clean = gap.trim();
      if (!clean || existingText.includes(clean.toLowerCase())) continue;
      notes.push({
        id: makeCoreId('cpn'),
        type: 'task',
        text: `Close interview skill gap: ${clean}`,
        done: false,
        createdAt: now,
      });
      addedCount += 1;
    }
    targetRoute.notes = notes;
    routes[idx] = targetRoute;
    state.routes = routes;
    window.localStorage.setItem(KEYS.careerPlanState, JSON.stringify(state));
    return {
      before: `${beforeCount} notes on ${asString(targetRoute.name, 'active route')}`,
      after: `${notes.length} notes (+${addedCount} tracked interview gaps)`,
      addedCount,
    };
  },

  syncOpenMilestonesToWorkspaceTasks(
    bridge?: ShellStorageBridge
  ): { before: string; after: string; addedCount: number } {
    const metrics = this.read(bridge);
    const unsynced = metrics.openMilestoneTasks.filter((t) => !t.alreadySynced).slice(0, 12);
    const mainWs = readMainUiWorkspace(bridge) || {};
    const learning = Array.isArray(mainWs.learning) ? [...mainWs.learning] : [];
    const beforeCount = learning.length;
    const planLog =
      safeJsonParse<Array<Record<string, unknown>>>(window.localStorage.getItem(KEYS.careerPlanTasks)) || [];
    const now = new Date().toISOString();
    let addedCount = 0;

    for (const item of unsynced) {
      const label = `[${item.blockTitle}] ${item.text}`;
      learning.push({
        id: `cp-task-${item.id}`,
        title: label,
        topic: metrics.activeRouteName || 'Career Plan',
        done: false,
        completed: false,
        source: 'data-steward-career-plan',
        createdAt: now,
      });
      planLog.push({
        id: item.id,
        text: item.text,
        contextLabel: item.blockTitle,
        done: false,
        syncedAt: now,
      });
      addedCount += 1;
    }
    mainWs.learning = learning;
    writeMainUiWorkspace(mainWs, bridge);
    window.localStorage.setItem(KEYS.careerPlanTasks, JSON.stringify(planLog.slice(-150)));
    return {
      before: `${beforeCount} workspace tracker tasks`,
      after: `${learning.length} workspace tracker tasks (+${addedCount} milestone criteria)`,
      addedCount,
    };
  },

  linkEvidenceItems(
    items: Array<{ targetBlockId: string; title: string; type: string; ref: string }>
  ): { before: string; after: string; addedCount: number } {
    const state = readPlanStateRaw();
    if (!state || !Array.isArray(state.nodes)) {
      throw new Error('Career Plan nodes have not been initialized yet.');
    }
    const nodes = state.nodes.map((n) => ({ ...(asRecord(n) || {}) }));
    let beforeCount = 0;
    for (const n of nodes) {
      if (Array.isArray(n.links)) beforeCount += n.links.length;
    }
    let addedCount = 0;
    for (const ev of items) {
      const node = nodes.find((n) => asString(n.id) === ev.targetBlockId);
      if (!node) continue;
      const links = Array.isArray(node.links) ? [...node.links] : [];
      const dup = links.some(
        (l) =>
          asString(asRecord(l)?.title).toLowerCase() === ev.title.toLowerCase() ||
          asString(asRecord(l)?.ref).toLowerCase() === ev.ref.toLowerCase()
      );
      if (dup) continue;
      links.push({
        id: makeCoreId('evd'),
        title: ev.title,
        type: ev.type === 'resume' ? 'document' : 'portfolio',
        ref: ev.ref,
      });
      node.links = links;
      addedCount += 1;
    }
    state.nodes = nodes;
    window.localStorage.setItem(KEYS.careerPlanState, JSON.stringify(state));
    return {
      before: `${beforeCount} linked evidence records in Career Plan`,
      after: `${beforeCount + addedCount} linked evidence records (+${addedCount} linked)`,
      addedCount,
    };
  },
};
