/**
 * P4-04 — Strictly read-only Career Decision Intelligence engine.
 *
 * Supports all 6 comparison categories with configurable evaluation criteria,
 * partial-coverage weighted scoring (`null` = Unknown, never coerced to 0 or 3),
 * explicit assumptions/unknowns/risks/evidence/follow-ups, and approval-gated
 * ProposalDraft builders.
 */
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AnalyzedOpportunity,
  type CareerDecisionRecord,
  type CareerRouteSummary,
  type DecisionCategory,
  type DecisionCriterion,
  type DecisionOption,
  type DecisionOptionRanking,
  type DecisionRecommendationSummary,
  type DecisionScoreEntry,
  type DecisionStatus,
  type ProposalDraft,
  type ResumeVersionRecord,
} from '../types';

const DECISIONS_STORAGE_KEY = 'career_engine_core_decisions_v1';

export const DECISION_CATEGORIES: Array<{
  id: DecisionCategory;
  label: string;
  shortLabel: string;
  importHint: string;
  defaultCriteria: Array<{ label: string; weight: number; description: string }>;
}> = [
  {
    id: 'job-opportunities',
    label: 'Job opportunities',
    shortLabel: 'Job offers & roles',
    importHint: 'Import saved opportunities from Job Command Center (#26).',
    defaultCriteria: [
      { label: 'Verified skill fit', weight: 30, description: 'Alignment with documented skills and bullets.' },
      { label: 'Role scope & growth', weight: 25, description: 'Skill progression and long-term route alignment.' },
      { label: 'Compensation clarity', weight: 20, description: 'Score only if literal compensation is known.' },
      { label: 'Location & work mode', weight: 15, description: 'Commute, hybrid, or remote sustainability.' },
      { label: 'Process momentum', weight: 10, description: 'Active responsiveness or interview progress.' },
    ],
  },
  {
    id: 'career-routes',
    label: 'Career routes',
    shortLabel: 'Career routes',
    importHint: 'Import routes from your Career Plan workspace.',
    defaultCriteria: [
      { label: 'Transferable experience', weight: 30, description: 'How much prior employment transfers directly.' },
      { label: 'Time to transition', weight: 25, description: 'Estimated runway given recorded gaps.' },
      { label: 'Local / remote demand', weight: 20, description: 'Evidence from saved opportunities you reviewed.' },
      { label: 'Sustainability & interest', weight: 25, description: 'Long-term fit with personal objectives.' },
    ],
  },
  {
    id: 'qualifications',
    label: 'Qualifications',
    shortLabel: 'Qualifications',
    importHint: 'Import missing job requirements or recorded skills.',
    defaultCriteria: [
      { label: 'Posting frequency', weight: 35, description: 'How often the credential or skill appears in target jobs.' },
      { label: 'Effort & cost feasibility', weight: 25, description: 'Keep Unknown until verified tuition/hours are collected.' },
      { label: 'Portability across routes', weight: 25, description: 'Value across multiple roles or employers.' },
      { label: 'Portfolio demonstrability', weight: 15, description: 'Ability to attach tangible evidence quickly.' },
    ],
  },
  {
    id: 'education-pathways',
    label: 'Education pathways',
    shortLabel: 'Education',
    importHint: 'Add degrees, bootcamps, or self-study paths manually (no tuition fabricated).',
    defaultCriteria: [
      { label: 'Verified cost & aid', weight: 30, description: 'Score only from confirmed institutional figures.' },
      { label: 'Schedule compatibility', weight: 25, description: 'Compatibility with current employment/commitments.' },
      { label: 'Employer recognition', weight: 25, description: 'Direct relevance to saved target postings.' },
      { label: 'Time to completion', weight: 20, description: 'Total duration before milestone payoff.' },
    ],
  },
  {
    id: 'professional-development',
    label: 'Professional development priorities',
    shortLabel: 'Dev priorities',
    importHint: 'Compare projects, mentoring, or interview-gap closure initiatives.',
    defaultCriteria: [
      { label: 'Immediate gap closure', weight: 35, description: 'Addresses recurring posting or interview gaps.' },
      { label: 'Weekly time fit', weight: 25, description: 'Realistic cadence within current bandwidth.' },
      { label: 'Measurable output', weight: 20, description: 'Produces a portfolio item or verified bullet.' },
      { label: 'Compounding value', weight: 20, description: 'Remains relevant across the next 12–24 months.' },
    ],
  },
  {
    id: 'resume-positioning',
    label: 'Resume positioning strategies',
    shortLabel: 'Resume positioning',
    importHint: 'Import saved resume version snapshots (#42).',
    defaultCriteria: [
      { label: 'Evidence density', weight: 35, description: 'Backed directly by verbatim bullets and metrics.' },
      { label: 'Target role clarity', weight: 30, description: 'Immediate headline and summary match for readers.' },
      { label: 'ATS keyword fidelity', weight: 20, description: 'Uses verified terminology from real postings.' },
      { label: 'Breadth vs. focus trade-off', weight: 15, description: 'Avoids diluting strongest specialization.' },
    ],
  },
];

export function getDecisionCategoryMeta(category: DecisionCategory) {
  return DECISION_CATEGORIES.find((c) => c.id === category) || DECISION_CATEGORIES[0];
}

export function scoreDecisionMatrix(
  options: readonly DecisionOption[],
  criteria: readonly DecisionCriterion[],
  scores: readonly DecisionScoreEntry[],
  nowIso = new Date().toISOString()
): DecisionRecommendationSummary {
  const totalWeight = criteria.reduce((sum, c) => sum + Math.max(0, Number(c.weight) || 0), 0);
  const scoreLookup = new Map<string, number | null>();
  for (const entry of scores) {
    const valid =
      typeof entry.score === 'number' && Number.isFinite(entry.score) && entry.score >= 1 && entry.score <= 5
        ? Math.round(entry.score)
        : null;
    scoreLookup.set(`${entry.optionId}::${entry.criterionId}`, valid);
  }

  const rawRankings: DecisionOptionRanking[] = options.map((opt) => {
    let weightedEarned = 0;
    let scoredWeight = 0;
    let scoredCriteriaCount = 0;

    for (const crit of criteria) {
      const w = Math.max(0, Number(crit.weight) || 0);
      if (w === 0) continue;
      const val = scoreLookup.get(`${opt.id}::${crit.id}`) ?? null;
      if (val !== null) {
        weightedEarned += (val / 5) * w;
        scoredWeight += w;
        scoredCriteriaCount += 1;
      }
    }

    const weightedScorePct = scoredWeight > 0 ? Math.round((weightedEarned / scoredWeight) * 100) : null;
    const scoredWeightPct = totalWeight > 0 ? Math.round((scoredWeight / totalWeight) * 100) : 0;
    let caution: string | undefined;
    if (scoredCriteriaCount === 0) {
      caution = 'No criteria scored yet (all values Unknown).';
    } else if (scoredWeightPct < 50) {
      caution = `Low weight coverage (${scoredWeightPct}% scored); gather unknown facts before finalizing.`;
    }

    return {
      optionId: opt.id,
      optionLabel: opt.label || 'Untitled option',
      weightedScorePct,
      scoredCriteriaCount,
      totalCriteriaCount: criteria.length,
      scoredWeightPct,
      rank: null,
      caution,
    };
  });

  rawRankings.sort((a, b) => {
    if (a.weightedScorePct === null && b.weightedScorePct === null) {
      return a.optionLabel.localeCompare(b.optionLabel);
    }
    if (a.weightedScorePct === null) return 1;
    if (b.weightedScorePct === null) return -1;
    return (
      b.weightedScorePct - a.weightedScorePct ||
      b.scoredWeightPct - a.scoredWeightPct ||
      a.optionLabel.localeCompare(b.optionLabel)
    );
  });

  let currentRank = 0;
  let lastScore: number | null = null;
  for (let i = 0; i < rawRankings.length; i += 1) {
    const r = rawRankings[i];
    if (r.weightedScorePct === null) continue;
    if (lastScore === null || r.weightedScorePct < lastScore) {
      currentRank = i + 1;
      lastScore = r.weightedScorePct;
    }
    r.rank = currentRank;
  }

  const scoredOnly = rawRankings.filter((r) => r.weightedScorePct !== null);
  const topScore = scoredOnly[0]?.weightedScorePct ?? null;
  const leaders = topScore !== null ? scoredOnly.filter((r) => r.weightedScorePct === topScore) : [];
  const isTie = leaders.length > 1;

  let coverageWarning: string | null = null;
  if (scoredOnly.length >= 2) {
    const coverages = scoredOnly.map((r) => r.scoredWeightPct);
    const spread = Math.max(...coverages) - Math.min(...coverages);
    if (spread >= 30) {
      coverageWarning = `Uneven evidence coverage across options (${Math.min(...coverages)}%–${Math.max(...coverages)}% of criterion weight scored). Unknown cells are excluded rather than assumed zero.`;
    }
  } else if (rawRankings.some((r) => r.scoredCriteriaCount > 0 && r.scoredWeightPct < 50)) {
    coverageWarning = 'At least one scored option covers under 50% of total criterion weight.';
  }

  let summaryText: string;
  if (options.length === 0 || criteria.length === 0) {
    summaryText = 'Add at least two options and one weighted criterion to compute a transparent comparison.';
  } else if (scoredOnly.length === 0) {
    summaryText = 'Insufficient scored inputs: rate one or more criteria (1–5) while leaving unknown attributes explicitly set to Unknown.';
  } else if (isTie) {
    summaryText = `Tie at ${topScore}% weighted score between ${leaders.map((l) => `"${l.optionLabel}"`).join(' and ')}. Review unknowns, risks, and evidence before recording your decision.`;
  } else {
    const lead = leaders[0];
    summaryText = `"${lead.optionLabel}" leads at ${lead.weightedScorePct}% across ${lead.scoredCriteriaCount}/${lead.totalCriteriaCount} scored criteria (${lead.scoredWeightPct}% of active weight). Final choice remains user-owned.`;
  }

  return {
    computedAt: nowIso,
    rankings: rawRankings,
    leadingOptionIds: leaders.map((l) => l.optionId),
    isTie,
    summaryText,
    coverageWarning,
  };
}

export function createBlankDecisionDraft(category: DecisionCategory): CareerDecisionRecord {
  const meta = getDecisionCategoryMeta(category);
  const now = new Date().toISOString();
  const criteria: DecisionCriterion[] = meta.defaultCriteria.map((c) => ({
    id: makeCoreId('crt'),
    label: c.label,
    weight: c.weight,
    description: c.description,
  }));
  const options: DecisionOption[] = [
    {
      id: makeCoreId('opt'),
      label: 'Option A',
      summary: '',
      sourceKind: 'manual',
      knownFacts: [],
      unknownFacts: [],
    },
    {
      id: makeCoreId('opt'),
      label: 'Option B',
      summary: '',
      sourceKind: 'manual',
      knownFacts: [],
      unknownFacts: [],
    },
  ];
  return {
    schemaVersion: 1,
    id: makeCoreId('dec'),
    category,
    title: `${meta.label} comparison`,
    objective: '',
    status: 'draft',
    options,
    criteria,
    scores: [],
    evidence: [],
    assumptions: [],
    unknowns: [],
    risks: [],
    recommendation: scoreDecisionMatrix(options, criteria, [], now),
    userDecision: {
      selectedOptionId: null,
      selectedOptionLabel: null,
      rationale: '',
      decidedAt: null,
    },
    followUpActions: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function buildOptionFromOpportunity(opp: AnalyzedOpportunity): DecisionOption {
  const knownFacts: string[] = [];
  const unknownFacts: string[] = [];
  if (opp.location && opp.location !== 'Unknown' && opp.location !== 'Unspecified') {
    knownFacts.push(`Location: ${opp.location}`);
  } else {
    unknownFacts.push('Location not recorded');
  }
  if (opp.workMode && opp.workMode !== 'unknown') {
    knownFacts.push(`Work mode: ${opp.workMode}`);
  } else {
    unknownFacts.push('Work mode unknown');
  }
  if (opp.salaryText) {
    knownFacts.push(`Literal compensation: ${opp.salaryText}`);
  } else {
    unknownFacts.push('Compensation not stated in saved posting');
  }
  if (opp.compatibilityStatus === 'scored') {
    knownFacts.push(`Requirement match: ${opp.matchedSkills.length}/${opp.extractedRequirements.length}`);
  } else {
    unknownFacts.push('Posting text unavailable for requirement overlap');
  }
  return {
    id: makeCoreId('opt'),
    label: `${opp.title} @ ${opp.company}`,
    summary: opp.rankRationale,
    sourceKind: 'opportunity',
    sourceId: opp.id,
    knownFacts,
    unknownFacts,
  };
}

export function buildOptionFromCareerRoute(route: CareerRouteSummary): DecisionOption {
  return {
    id: makeCoreId('opt'),
    label: route.name,
    summary: route.isActive ? 'Currently active Career Plan route.' : 'Saved alternative Career Plan route.',
    sourceKind: 'career-route',
    sourceId: route.id,
    knownFacts: [route.isActive ? 'Status: Active route' : 'Status: Alternate route'],
    unknownFacts: ['Verify current external hiring velocity manually'],
  };
}

export function buildOptionFromSkillOrGap(label: string, note: string): DecisionOption {
  return {
    id: makeCoreId('opt'),
    label,
    summary: note,
    sourceKind: 'skill',
    sourceId: label.toLowerCase(),
    knownFacts: [note],
    unknownFacts: ['Training hours and direct cost not recorded'],
  };
}

export function buildOptionFromResumeVersion(version: ResumeVersionRecord): DecisionOption {
  const bulletCount = version.content.roles.reduce((n, r) => n + r.bullets.length, 0);
  return {
    id: makeCoreId('opt'),
    label: `${version.label} (v${version.versionNumber})`,
    summary: `Target role: ${version.targetRole || version.content.headline || 'General'} · Status: ${version.status}`,
    sourceKind: 'resume-version',
    sourceId: version.id,
    knownFacts: [
      `${version.content.roles.length} role(s) · ${bulletCount} bullet(s) · ${version.content.skills.length} skill(s)`,
      `Checksum: ${version.checksum}`,
    ],
    unknownFacts: ['Recruiter callback rate not yet measured for this snapshot'],
  };
}

export function buildSaveDecisionProposal(
  record: CareerDecisionRecord,
  existing?: CareerDecisionRecord | null
): ProposalDraft {
  const recomputed: CareerDecisionRecord = {
    ...record,
    title: record.title.trim() || `${getDecisionCategoryMeta(record.category).label} comparison`,
    objective: record.objective.trim(),
    recommendation: scoreDecisionMatrix(record.options, record.criteria, record.scores),
  };
  return {
    fingerprint: `save-decision:${recomputed.id}:${recomputed.status}:${recomputed.options.length}:${recomputed.scores.length}:${Date.now().toString(36)}`,
    title: existing
      ? `Update career decision: ${recomputed.title}`
      : `Save career decision: ${recomputed.title}`,
    rationale: `Persists this structured ${getDecisionCategoryMeta(recomputed.category).label.toLowerCase()} analysis inside ${DECISIONS_STORAGE_KEY} with explicit approval and rollback capture.`,
    originAgent: 'career-strategist',
    domain: 'careerPlans',
    actionType: 'save-career-decision',
    riskTier: 'low',
    reversible: true,
    targetKeys: [DECISIONS_STORAGE_KEY],
    diff: [
      {
        field: 'Decision',
        before: existing ? `${existing.title} (${existing.status})` : 'New unsaved decision analysis',
        after: `${recomputed.title} (${recomputed.status})`,
      },
      {
        field: 'Matrix scope',
        before: existing
          ? `${existing.options.length} option(s) · ${existing.criteria.length} criteria · ${existing.scores.length} rating(s)`
          : '—',
        after: `${recomputed.options.length} option(s) · ${recomputed.criteria.length} criteria · ${recomputed.scores.filter((s) => s.score !== null).length} scored / ${recomputed.options.length * recomputed.criteria.length} cells`,
      },
      {
        field: 'Recorded choice',
        before: existing?.userDecision.selectedOptionLabel || 'Undecided',
        after: recomputed.userDecision.selectedOptionLabel || 'Undecided (draft)',
      },
    ],
    payload: { decision: recomputed },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildArchiveDecisionProposal(
  record: CareerDecisionRecord,
  nextStatus: DecisionStatus = 'archived'
): ProposalDraft {
  return {
    fingerprint: `archive-decision:${record.id}:${nextStatus}`,
    title: `${nextStatus === 'archived' ? 'Archive' : 'Reopen'} career decision: ${record.title}`,
    rationale: `Updates decision status to "${nextStatus}" inside ${DECISIONS_STORAGE_KEY} without deleting the historical analysis.`,
    originAgent: 'career-strategist',
    domain: 'careerPlans',
    actionType: 'archive-career-decision',
    riskTier: 'low',
    reversible: true,
    targetKeys: [DECISIONS_STORAGE_KEY],
    diff: [
      { field: 'Decision', before: record.title, after: record.title },
      { field: 'Status', before: record.status, after: nextStatus },
    ],
    payload: { decisionId: record.id, status: nextStatus },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function renderDecisionMarkdown(record: CareerDecisionRecord): string {
  const cat = getDecisionCategoryMeta(record.category);
  const rec = scoreDecisionMatrix(record.options, record.criteria, record.scores, record.updatedAt);
  const lines = [
    `# Career Decision Analysis — ${record.title}`,
    '',
    `- **Category:** ${cat.label}`,
    `- **Status:** ${record.status}`,
    `- **Updated:** ${record.updatedAt}`,
    `- **User decision:** ${record.userDecision.selectedOptionLabel || 'Undecided'}`,
    '',
    '## Objective',
    record.objective || '_No objective recorded yet._',
    '',
    '## Computed Comparison Summary',
    rec.summaryText,
    rec.coverageWarning ? `\n> Note: ${rec.coverageWarning}` : '',
    '',
    '| Rank | Option | Weighted Score | Coverage | Weight Scored |',
    '| --- | --- | --- | --- | --- |',
    ...rec.rankings.map(
      (r) =>
        `| ${r.rank ?? '—'} | ${r.optionLabel} | ${r.weightedScorePct !== null ? `${r.weightedScorePct}%` : 'Insufficient data'} | ${r.scoredCriteriaCount}/${r.totalCriteriaCount} | ${r.scoredWeightPct}% |`
    ),
    '',
    '## Evaluation Criteria',
    ...record.criteria.map((c) => `- **${c.label}** (weight ${c.weight})${c.description ? ` — ${c.description}` : ''}`),
    '',
    '## Supporting Evidence',
    ...(record.evidence.length > 0
      ? record.evidence.map((e) => `- [${e.kind}] ${e.label}${e.ref ? ` (${e.ref})` : ''}`)
      : ['_None attached yet._']),
    '',
    '## Assumptions',
    ...(record.assumptions.length > 0 ? record.assumptions.map((a) => `- ${a}`) : ['_None recorded._']),
    '',
    '## Unknown Information',
    ...(record.unknowns.length > 0 ? record.unknowns.map((u) => `- ${u}`) : ['_None listed._']),
    '',
    '## Risks',
    ...(record.risks.length > 0
      ? record.risks.map((r) => `- [${r.severity.toUpperCase()}] ${r.description}${r.mitigation ? ` — Mitigation: ${r.mitigation}` : ''}`)
      : ['_None recorded._']),
    '',
    '## User Rationale',
    record.userDecision.rationale || '_No rationale recorded yet._',
    '',
    '## Follow-Up Actions',
    ...(record.followUpActions.length > 0
      ? record.followUpActions.map((f) => `- [${f.done ? 'x' : ' '}] ${f.label}`)
      : ['_No follow-up actions listed._']),
    '',
  ];
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function renderDecisionJson(record: CareerDecisionRecord): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      decision: {
        ...record,
        recommendation: scoreDecisionMatrix(record.options, record.criteria, record.scores, record.updatedAt),
      },
    },
    null,
    2
  );
}
