import { tryConfiguredAiCompletion } from '../core/shared/aiCompletion';
import { makeId } from '../interview/storage';
import { COMPARE_FIELDS } from './constants';
import {
  buildCareerPlanExportMarkdown,
  formatMoney,
  getActiveRoute,
  getComparisonRoutes,
  getFinancialRecord,
  getRouteStats,
  gradeCode,
  nodeById,
  resolveRoute,
} from './storage';
import type {
  CareerPlanActionId,
  CareerPlanContextData,
  CareerPlanDraftEntry,
  CareerPlanState,
  JobRouteMap,
} from './types';


function buildLocalDraft(
  actionId: CareerPlanActionId,
  state: CareerPlanState,
  ctx: CareerPlanContextData,
  jobMap: JobRouteMap
): Omit<CareerPlanDraftEntry, 'id' | 'createdAt' | 'source' | 'providerLabel'> {
  const active = getActiveRoute(state) || state.routes[0];
  const routeName = active?.name || 'Active route';
  const stats = getRouteStats(state, active);
  const blocks = resolveRoute(state, active);
  const waypoints = (active?.waypoints || [])
    .map((id) => nodeById(state.nodes, id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));
  const assessments = blocks.filter((b) => b.type === 'assessment');
  const devBlocks = blocks.filter((b) => b.type === 'development');
  const openTasks = [
    ...blocks.flatMap((b) =>
      b.tasks.filter((t) => !t.done).map((t) => ({ label: `${gradeCode(b.level)} ${b.title}`, text: t.text }))
    ),
    ...(active?.notes || []).flatMap((n) =>
      n.tasks.filter((t) => !t.done).map((t) => ({ label: `Note: ${n.title}`, text: t.text }))
    ),
  ];
  const assignedJobs = Object.values(jobMap).filter((j) => active && j.routeIds.includes(active.id));
  const verifiedSkills = ctx.snapshot.skills.filter((s) => s.verified);
  const interviewGapLines = ctx.interviewGaps.filter((g) => g.kind === 'gap' || g.kind === 'concern');

  switch (actionId) {
    case 'analyze-route': {
      const missingEvidence = blocks.filter(
        (b) => !b.evidence.trim() && (!b.evidenceLinks || b.evidenceLinks.length === 0)
      );
      const md = [
        `### Route analysis — ${routeName}`,
        '',
        active?.objective ? `**Objective:** ${active.objective}` : '_No objective text recorded yet._',
        `- **Status / priority:** ${active?.status || 'Planned'} · ${active?.priority || 'Medium'} · Timeline: ${active?.duration || 'Not set'}`,
        `- **Waypoints (${waypoints.length}):** ${waypoints.map((w) => `${gradeCode(w.level)} ${w.title}`).join(' → ') || 'None'}`,
        `- **Resolved dependencies:** ${assessments.length} assessments · ${devBlocks.length} development programs`,
        `- **Criteria completion:** ${stats.done}/${stats.total} (${stats.pct}%)`,
        `- **Blocks without linked evidence:** ${missingEvidence.length}/${blocks.length}`,
        `- **Assigned jobs / applications:** ${assignedJobs.length}`,
        '',
        `**Next recorded criterion:** ${stats.next}`,
        active?.risks ? `**Recorded risks:** ${active.risks}` : '**Recorded risks:** None recorded yet — document key blockers in Route details.',
      ].join('\n');
      return {
        actionId,
        title: `Route analysis · ${routeName}`,
        summary: `${stats.stages} stages · ${stats.done}/${stats.total} criteria (${stats.pct}%) · ${missingEvidence.length} blocks need evidence`,
        markdown: md,
        targetTab: 'Route overview',
        applyNote: {
          title: `Analysis — ${new Date().toISOString().slice(0, 10)}`,
          type: 'Strategy',
          body: `${stats.done}/${stats.total} criteria complete (${stats.pct}%). Next milestone: ${stats.next}. ${missingEvidence.length} resolved blocks still lack attached evidence.`,
        },
      };
    }

    case 'identify-gaps': {
      const pendingAssess = assessments.filter(
        (a) => a.status !== 'done' && a.tasks.some((t) => !t.done)
      );
      const md = [
        `### Qualification & readiness gaps — ${routeName}`,
        '',
        `- **Tracked Career Engine skills:** ${ctx.snapshot.skills.length} total (${verifiedSkills.length} verified)`,
        `- **Outstanding route assessments:** ${pendingAssess.length}/${assessments.length}`,
        ...pendingAssess.slice(0, 8).map((a) => `  - **${gradeCode(a.level)} ${a.title}** (${a.sub}) — ${a.evidence || a.evidenceLinks?.length ? 'Evidence attached' : 'No evidence recorded'}`),
        '',
        interviewGapLines.length
          ? `**Open gaps & concerns from Interview Workspace (${interviewGapLines.length}):**`
          : '**Interview Workspace gaps:** None logged across saved interview sessions.',
        ...interviewGapLines.slice(0, 8).map((g) => `- [${g.kind}] ${g.text} _(${g.position} · ${g.company})_`),
      ].join('\n');
      const suggestedTasks = [
        ...pendingAssess.slice(0, 3).map((a) => `Collect evidence for ${gradeCode(a.level)} ${a.title} (${a.sub})`),
        ...interviewGapLines.slice(0, 2).map((g) => `Address interview signal: ${g.text}`),
      ];
      return {
        actionId,
        title: 'Qualification gap review',
        summary: `${pendingAssess.length} open assessments · ${interviewGapLines.length} Interview Workspace gap signals`,
        markdown: md,
        targetTab: 'Assessments',
        applyTasks: suggestedTasks.length ? suggestedTasks : undefined,
      };
    }

    case 'generate-dev-plan': {
      const planItems = devBlocks.slice(0, 8).map(
        (d, idx) =>
          `${idx + 1}. **${gradeCode(d.level)} · ${d.title} (${d.sub})** — ${d.tasks.filter((t) => !t.done)[0]?.text || 'All listed criteria checked'}`
      );
      const gapStep = interviewGapLines[0]
        ? `\n**Immediate interview-aligned focus:** ${interviewGapLines[0].text} (${interviewGapLines[0].company})`
        : '';
      const md = [
        `### Development sequence — ${routeName}`,
        '',
        planItems.length ? planItems.join('\n') : '_Add waypoints to this route to resolve connected training & development programs._',
        gapStep,
      ]
        .filter(Boolean)
        .join('\n');
      return {
        actionId,
        title: `Development plan · ${routeName}`,
        summary: `${devBlocks.length} training & development blocks sequenced`,
        markdown: md,
        targetTab: 'Development',
        applyNote: {
          title: 'Development sequence',
          type: 'Training',
          body: devBlocks
            .slice(0, 6)
            .map((d) => `${gradeCode(d.level)} ${d.sub}: ${d.title}`)
            .join('\n'),
          tasks: devBlocks.slice(0, 4).map((d) => `Outline completion scope for ${gradeCode(d.level)} ${d.title}`),
        },
      };
    }

    case 'evaluate-readiness': {
      const evidenceCount = blocks.reduce(
        (sum, b) => sum + (b.evidenceLinks?.length || 0) + (b.evidence.trim() ? 1 : 0),
        0
      );
      const blocked = blocks.filter((b) => b.status === 'blocked');
      const md = [
        `### Career readiness snapshot — ${routeName}`,
        '',
        `- **Criteria completed:** ${stats.done}/${stats.total} (${stats.pct}%)`,
        `- **Evidence entries attached:** ${evidenceCount} across ${blocks.length} resolved blocks`,
        `- **Blocked items:** ${blocked.length}${blocked.length ? ` (${blocked.map((b) => `${gradeCode(b.level)} ${b.title}`).join(', ')})` : ''}`,
        `- **Available Profile / Resume / Portfolio items to link:** ${ctx.evidenceOptions.length}`,
        `- **Interview Workspace average prep:** ${ctx.interviewAvgPrepPct !== null ? `${ctx.interviewAvgPrepPct}% across ${ctx.interviewSessionCount} session(s)` : 'No sessions measured yet'}`,
        '',
        '_This check summarizes recorded progress and evidence only; it does not predict hiring outcomes._',
      ].join('\n');
      return {
        actionId,
        title: 'Career readiness evaluation',
        summary: `${stats.pct}% criteria · ${evidenceCount} evidence refs · ${blocked.length} blocked`,
        markdown: md,
        targetTab: 'Route overview',
      };
    }

    case 'review-advancement': {
      const posLines = waypoints.map((w) => {
        const done = w.tasks.filter((t) => t.done).length;
        const next = w.tasks.find((t) => !t.done)?.text || 'All stage criteria marked complete';
        return `- **${gradeCode(w.level)} · ${w.title}** (${done}/${w.tasks.length}) — Next: ${next}`;
      });
      return {
        actionId,
        title: 'Advancement requirements review',
        summary: `${waypoints.length} waypoint stages checked`,
        markdown: [
          `### Stage advancement requirements — ${routeName}`,
          '',
          ...(posLines.length ? posLines : ['_No waypoints linked to the active route._']),
        ].join('\n'),
        targetTab: 'Milestones',
      };
    }

    case 'generate-tasks': {
      const tasks = openTasks.slice(0, 6).map((t) => `${t.label}: ${t.text}`);
      return {
        actionId,
        title: 'Milestone task queue',
        summary: `${tasks.length} open tasks ready to sync into workspace Tasks`,
        markdown: tasks.length
          ? [`### Open milestone tasks — ${routeName}`, '', ...tasks.map((t) => `- [ ] ${t}`)].join('\n')
          : 'All recorded criteria on the active route are currently marked complete.',
        targetTab: 'Milestones',
        applyTasks: tasks,
      };
    }

    case 'compare-strategies': {
      const routes = getComparisonRoutes(state);
      const rows = routes.map((r) => {
        const st = getRouteStats(state, r);
        const filled = COMPARE_FIELDS.filter((f) => Boolean(r.comparison[f]?.trim())).length;
        return `- **${r.name}** (${r.status}, ${r.priority}) — ${st.stages} stages · ${st.done}/${st.total} criteria (${st.pct}%) · ${filled}/${COMPARE_FIELDS.length} comparison fields completed`;
      });
      return {
        actionId,
        title: 'Route strategy comparison',
        summary: `Comparing ${routes.length} career route(s) without fabricated rankings`,
        markdown: [
          '### Career route comparison summary',
          '',
          ...rows,
          '',
          '_Fill any blank criteria cells in the Route comparison table to record side-by-side assumptions honestly._',
        ].join('\n'),
        targetTab: 'Route comparison',
      };
    }

    case 'evaluate-financial': {
      const { record, routeScoped } = getFinancialRecord(state);
      const spend = Number(record.living || 0) + Number(record.operating || 0);
      const net = Number(record.revenue || 0) - Number(record.operating || 0);
      const runway = spend > 0 && record.savings !== null ? record.savings / spend : null;
      const missing: string[] = [];
      if (record.savings === null) missing.push('available savings');
      if (record.living === null) missing.push('monthly living expenses');
      if (record.operating === null) missing.push('monthly business operating expenses');
      if (record.revenue === null) missing.push('monthly business revenue');

      return {
        actionId,
        title: `Financial readiness (${routeScoped ? routeScoped.name : 'Shared'})`,
        summary:
          runway !== null
            ? `Runway ${runway.toFixed(1)} mo · Monthly spend ${formatMoney(spend)}`
            : 'Enter savings and expenses in Financial view to compute runway',
        markdown: [
          `### Financial readiness check — ${routeScoped ? routeScoped.name : 'Shared baseline'}`,
          '',
          `- **Available savings:** ${record.savings !== null ? formatMoney(record.savings) : 'Not entered'}`,
          `- **Monthly living expenses:** ${record.living !== null ? formatMoney(record.living) : 'Not entered'}`,
          `- **Monthly operating expenses:** ${record.operating !== null ? formatMoney(record.operating) : 'Not entered'}`,
          `- **Monthly business revenue:** ${record.revenue !== null ? formatMoney(record.revenue) : 'Not entered'}`,
          `- **Combined monthly spend:** ${formatMoney(spend)}`,
          `- **Net business income after operating costs:** ${formatMoney(net)}`,
          `- **Estimated cash runway (no income):** ${runway !== null ? `${runway.toFixed(1)} months` : 'Enter monthly expenses & savings'}`,
          missing.length ? `\n**Missing inputs:** ${missing.join(', ')}. Calculations treat missing expenses/revenue as zero.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        targetTab: 'Financial',
      };
    }

    case 'review-business': {
      const bizStages = state.nodes
        .filter((n) => n.type === 'position' && n.level >= 7)
        .sort((a, b) => a.level - b.level);
      const lines = bizStages.map((s) => {
        const done = s.tasks.filter((t) => t.done).length;
        return `- **${gradeCode(s.level)} · ${s.title}** (${done}/${s.tasks.length}) — ${s.tasks.find((t) => !t.done)?.text || 'Complete'}`;
      });
      return {
        actionId,
        title: 'Business ownership readiness',
        summary: `${bizStages.length} independent & ownership stages (L07–L12) reviewed`,
        markdown: [
          '### Business readiness checklist (L07 → L12)',
          '',
          ...lines,
          '',
          'Validate paying customer demand, operating costs, legal/licensing checks, and cash runway before reducing salaried income.',
        ].join('\n'),
        targetTab: 'Business',
      };
    }

    case 'generate-report': {
      const md = buildCareerPlanExportMarkdown(state, jobMap, 'employer-safe');
      return {
        actionId,
        title: 'Career progression report (employer-safe)',
        summary: 'Excludes private planning notes, reflections, risks, and financial inputs',
        markdown: md,
        targetTab: 'Route overview',
      };
    }

    default:
      return {
        actionId,
        title: 'Career Plan update',
        summary: 'Action completed.',
        markdown: '',
      };
  }
}

export async function runCareerPlanAction(
  actionId: CareerPlanActionId,
  state: CareerPlanState,
  ctx: CareerPlanContextData,
  jobMap: JobRouteMap
): Promise<CareerPlanDraftEntry> {
  const local = buildLocalDraft(actionId, state, ctx, jobMap);
  const canTryAi = actionId !== 'generate-report';

  if (canTryAi) {
    const active = getActiveRoute(state);
    const systemPrompt =
      'You are a grounded, factual career progression planning assistant. Never fabricate employers, credentials, rankings, financial forecasts, or hiring probabilities. Keep output concise, structured in plain Markdown, and honest about missing inputs.';
    const context = [
      `Candidate: ${ctx.snapshot.candidateName} (${ctx.snapshot.headline})`,
      `Active route: ${active?.name || 'None'} (${active?.status || 'Planned'})`,
      `Objective: ${active?.objective || 'Not set'}`,
      `Tracked skills (${ctx.snapshot.skills.length}): ${ctx.snapshot.skills.slice(0, 18).map((s) => s.name).join(', ') || 'None'}`,
    ].join('\n');

    const ai = await tryConfiguredAiCompletion(
      systemPrompt,
      `Task: ${local.title}\n\n${context}\n\nGrounded baseline (preserve factual accuracy):\n${local.markdown}`
    );
    if (ai) {
      return {
        id: makeId('cpact'),
        ...local,
        markdown: ai.text,
        source: 'ai',
        providerLabel: ai.providerLabel,
        createdAt: new Date().toISOString(),
      };
    }
  }

  return {
    id: makeId('cpact'),
    ...local,
    source: 'local',
    providerLabel: 'Structured local draft',
    createdAt: new Date().toISOString(),
  };
}
