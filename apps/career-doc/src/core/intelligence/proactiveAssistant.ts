/**
 * P4-02 — Strictly read-only Proactive Career Assistant & Daily/Weekly
 * Briefing generator.
 *
 * Covers all 9 authorized trigger categories (jobs, applications, interviews,
 * resumes, identity, skills, careerPlans, approvals, findings). Produces
 * deduplicated recommendations grounded strictly in stored records plus
 * approval-gated ProposalDraft actions where applicable. No hidden background
 * execution or fabricated telemetry.
 */
import { makeCoreId } from '../shared/safeJson';
import type {
  ApplicationPrepPackage,
  CareerAnalyticsReport,
  CareerBriefingRecord,
  CareerDecisionRecord,
  CoreSeverity,
  ExecutionHistoryRecord,
  Finding,
  JobIntelligenceReport,
  ProactiveRecommendation,
  ProposalRecord,
  ReadOnlyCareerGraph,
  ResumeVersionRecord,
} from '../types';
import { buildCanonicalSyncProposalDraft, buildProposalDraftFromFinding } from './dataSteward';

const SEVERITY_ORDER: Record<CoreSeverity, number> = { high: 0, medium: 1, info: 2 };

export function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getIsoWeekKey(date = new Date()): string {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export interface ProactiveAssistantInput {
  graph: Readonly<ReadOnlyCareerGraph>;
  analytics: CareerAnalyticsReport;
  jobReport: JobIntelligenceReport | null;
  findings: readonly Finding[];
  proposals: readonly ProposalRecord[];
  history: readonly ExecutionHistoryRecord[];
  resumeVersions: readonly ResumeVersionRecord[];
  savedPackages: readonly ApplicationPrepPackage[];
  decisions: readonly CareerDecisionRecord[];
  dismissedFingerprints?: readonly string[];
  lastObservedTrigger?: string | null;
}

export function computeProactiveRecommendations(
  input: ProactiveAssistantInput
): ProactiveRecommendation[] {
  const {
    graph,
    analytics,
    jobReport,
    findings,
    proposals,
    resumeVersions,
    savedPackages,
    decisions,
    dismissedFingerprints = [],
    lastObservedTrigger,
  } = input;

  const dismissed = new Set(dismissedFingerprints);
  const seen = new Set<string>();
  const now = graph.capturedAt;
  const out: ProactiveRecommendation[] = [];

  const push = (rec: Omit<ProactiveRecommendation, 'id' | 'createdAt'>) => {
    if (seen.has(rec.fingerprint) || dismissed.has(rec.fingerprint)) return;
    seen.add(rec.fingerprint);
    out.push({
      ...rec,
      id: makeCoreId('prec'),
      createdAt: now,
    });
  };

  // 1. Approvals trigger
  const pending = proposals.filter((p) => p.status === 'pending');
  const expired = proposals.filter((p) => p.status === 'expired');
  if (pending.length > 0) {
    const soonest = pending
      .filter((p) => p.expiresAt)
      .sort((a, b) => Date.parse(a.expiresAt!) - Date.parse(b.expiresAt!))[0];
    push({
      fingerprint: `rec:approvals:pending:${pending.length}`,
      category: 'approvals',
      severity: pending.some((p) => p.riskTier === 'medium') ? 'high' : 'medium',
      title: `${pending.length} write proposal${pending.length === 1 ? '' : 's'} awaiting explicit review`,
      rationale: 'No career record changes are applied until you approve or revise queued proposals.',
      triggerEvidence: soonest?.expiresAt
        ? `Earliest expiration: ${soonest.expiresAt.slice(0, 10)}`
        : `${pending.length} pending in Approval Center`,
      actionLabel: 'Review Approvals',
      stewardView: 'approvals',
      stewardItemId: pending[0].id,
    });
  } else if (expired.length > 0) {
    push({
      fingerprint: `rec:approvals:expired:${expired.length}`,
      category: 'approvals',
      severity: 'info',
      title: `${expired.length} expired proposal${expired.length === 1 ? '' : 's'} can be refreshed or cleared`,
      rationale: 'Expired proposals stay safely blocked; reopen any still-relevant update to generate a fresh diff revision.',
      triggerEvidence: `${expired.length} expired record(s)`,
      actionLabel: 'Open Approvals',
      stewardView: 'approvals',
    });
  }

  // 2. Applications trigger
  const statusIntel = jobReport?.statusIntelligence;
  if (statusIntel && statusIntel.overdueCount > 0) {
    const first = statusIntel.items.find((i) => i.bucket === 'overdue')!;
    push({
      fingerprint: `rec:applications:overdue:${statusIntel.overdueCount}:${first.applicationId}`,
      category: 'applications',
      severity: 'high',
      title: `Overdue manual follow-up: ${first.role} @ ${first.company}${statusIntel.overdueCount > 1 ? ` (+${statusIntel.overdueCount - 1} more)` : ''}`,
      rationale: first.recommendation,
      triggerEvidence: `${first.daysSinceActivity ?? '?'}d since ${first.referenceDateLabel.toLowerCase()}`,
      actionLabel: 'Open Follow-Up Template',
      stewardView: 'readiness',
      stewardItemId: `followup:${first.applicationId}`,
    });
  } else if (statusIntel && statusIntel.dueSoonCount > 0) {
    const first = statusIntel.items.find((i) => i.bucket === 'due-soon')!;
    push({
      fingerprint: `rec:applications:due:${statusIntel.dueSoonCount}:${first.applicationId}`,
      category: 'applications',
      severity: 'medium',
      title: `Follow-up window open: ${first.role} @ ${first.company}`,
      rationale: first.recommendation,
      triggerEvidence: `${first.daysSinceActivity ?? '?'}d since ${first.referenceDateLabel.toLowerCase()}`,
      actionLabel: 'View Follow-Ups',
      stewardView: 'readiness',
      stewardItemId: `followup:${first.applicationId}`,
    });
  }
  if (statusIntel && statusIntel.dateUnknownCount > 0) {
    push({
      fingerprint: `rec:applications:nodate:${statusIntel.dateUnknownCount}`,
      category: 'applications',
      severity: 'info',
      title: `${statusIntel.dateUnknownCount} active application${statusIntel.dateUnknownCount === 1 ? '' : 's'} missing activity date`,
      rationale: 'Follow-up windows stay suppressed rather than guessing timestamps. Add dates inside Applications Rail when known.',
      triggerEvidence: `${statusIntel.dateUnknownCount} date-unknown active row(s)`,
      actionLabel: 'Inspect Status List',
      stewardView: 'readiness',
      stewardItemId: 'tab:jobs',
    });
  }

  // 3. Jobs trigger
  if (jobReport && jobReport.duplicateEntryCount > 0) {
    const dupFinding = findings.find((f) => f.suggestedActionType === 'consolidate-saved-jobs');
    push({
      fingerprint: `rec:jobs:duplicates:${jobReport.duplicateEntryCount}`,
      category: 'jobs',
      severity: 'medium',
      title: `Consolidate ${jobReport.duplicateEntryCount} duplicate saved job entr${jobReport.duplicateEntryCount === 1 ? 'y' : 'ies'}`,
      rationale: 'Merging overlapping saved-job storage keys retains the longer posting description under the primary key.',
      triggerEvidence: `${jobReport.duplicateClusters.length} duplicate cluster(s)`,
      findingId: dupFinding?.id,
      proposalDraft: dupFinding ? buildProposalDraftFromFinding(dupFinding, graph) ?? undefined : undefined,
      actionLabel: dupFinding ? 'Queue Consolidate' : 'Inspect Duplicates',
      stewardView: 'readiness',
      stewardItemId: 'tab:jobs',
    });
  }
  if (analytics.opportunityAnalysis.missingPostingText > 0) {
    const sample = jobReport?.rankedOpportunities.find((o) => !o.hasPostingText);
    push({
      fingerprint: `rec:jobs:missing-text:${analytics.opportunityAnalysis.missingPostingText}`,
      category: 'jobs',
      severity: 'info',
      title: `Paste posting text for ${analytics.opportunityAnalysis.missingPostingText} saved job${analytics.opportunityAnalysis.missingPostingText === 1 ? '' : 's'}`,
      rationale: 'Adding at least 20 characters of real employer description unlocks deterministic requirement matching and tailoring.',
      triggerEvidence: sample ? `Example: ${sample.title} @ ${sample.company}` : 'Missing description text',
      actionLabel: 'Enrich Posting',
      stewardView: 'readiness',
      stewardItemId: sample ? `job:${sample.id}` : 'tab:jobs',
    });
  }

  // 4. Interviews trigger
  if (analytics.careerPlanProgression.untrackedInterviewGaps > 0) {
    const gapFinding = findings.find((f) => f.suggestedActionType === 'sync-interview-gaps-to-plan');
    push({
      fingerprint: `rec:interviews:gaps:${analytics.careerPlanProgression.untrackedInterviewGaps}`,
      category: 'interviews',
      severity: 'medium',
      title: `Promote ${analytics.careerPlanProgression.untrackedInterviewGaps} interview feedback gap${analytics.careerPlanProgression.untrackedInterviewGaps === 1 ? '' : 's'} to Career Plan`,
      rationale: 'Recurring gaps captured during interview practice are not yet attached to your active Career Plan notes.',
      triggerEvidence: analytics.qualificationGaps.untrackedInterviewGaps.slice(0, 3).join(', '),
      findingId: gapFinding?.id,
      proposalDraft: gapFinding ? buildProposalDraftFromFinding(gapFinding, graph) ?? undefined : undefined,
      actionLabel: gapFinding ? 'Queue Sync Gaps' : 'Open Findings',
      stewardView: 'findings',
      stewardItemId: gapFinding?.id,
    });
  }

  // 5. Identity trigger
  if (graph.syncComparison.hasSchemaRisk || graph.syncComparison.legacyDriftCount > 0) {
    push({
      fingerprint: `rec:identity:legacy-drift:${graph.syncComparison.legacyDriftCount}:${graph.syncComparison.hasSchemaRisk}`,
      category: 'identity',
      severity: graph.syncComparison.hasSchemaRisk ? 'high' : 'medium',
      title: `Sync ${graph.syncComparison.legacyDriftCount || 1} drifted legacy profile mirror field${graph.syncComparison.legacyDriftCount === 1 ? '' : 's'}`,
      rationale: 'Aligns the legacy shell profile mirror to your authoritative canonical profile with canonical-wins defaults.',
      triggerEvidence: graph.syncComparison.hasSchemaRisk
        ? 'Missing required bullets[] array detected on legacy mirror'
        : `${graph.syncComparison.legacyDriftCount} differing mirrored field(s)`,
      proposalDraft: buildCanonicalSyncProposalDraft('legacy-mirror', graph),
      actionLabel: 'Queue Legacy Sync',
      stewardView: 'readiness',
      stewardItemId: 'tab:identity',
    });
  } else if (graph.identity.hasCanonical && (graph.identity.compiledStale || graph.syncComparison.compiledDriftCount > 0)) {
    push({
      fingerprint: 'rec:identity:compiled-stale',
      category: 'identity',
      severity: 'info',
      title: 'Refresh compiled AI profile context snapshot',
      rationale: 'Your canonical profile is newer than the compiled context snapshot referenced across workspaces.',
      triggerEvidence: 'Compiled profile snapshot stale or missing',
      proposalDraft: buildCanonicalSyncProposalDraft('compiled-profile', graph),
      actionLabel: 'Queue Refresh',
      stewardView: 'readiness',
      stewardItemId: 'tab:identity',
    });
  }

  // 6. Resumes trigger
  const readyPkgs = savedPackages.filter((p) => p.status === 'ready-to-submit');
  if (readyPkgs.length > 0) {
    push({
      fingerprint: `rec:resumes:ready-pkg:${readyPkgs.length}:${readyPkgs[0].id}`,
      category: 'resumes',
      severity: 'medium',
      title: `Ready for manual submission: ${readyPkgs[0].roleTitle} @ ${readyPkgs[0].company}`,
      rationale: 'Review exported resume/cover letter files and submit manually on the employer site (auto-submit is permanently off).',
      triggerEvidence: `${readyPkgs.length} package(s) in ready-to-submit status`,
      actionLabel: 'Open Prep Package',
      stewardView: 'readiness',
      stewardItemId: `pkg:${readyPkgs[0].id}`,
    });
  } else if (graph.identity.hasCanonical && resumeVersions.length === 0) {
    push({
      fingerprint: 'rec:resumes:no-snapshot',
      category: 'resumes',
      severity: 'info',
      title: 'Capture your first immutable baseline resume snapshot',
      rationale: 'Creates a checksummed reference version before tailoring resumes to specific postings.',
      triggerEvidence: '0 saved resume version snapshots',
      actionLabel: 'Save Snapshot',
      stewardView: 'readiness',
      stewardItemId: 'tab:identity',
    });
  }

  // 7. Skills trigger
  const skillsSyncFinding = findings.find((f) => f.suggestedActionType === 'sync-skills-graph-to-canonical');
  if (skillsSyncFinding) {
    push({
      fingerprint: `rec:skills:sync:${skillsSyncFinding.fingerprint}`,
      category: 'skills',
      severity: skillsSyncFinding.severity,
      title: skillsSyncFinding.title,
      rationale: skillsSyncFinding.summary,
      triggerEvidence: skillsSyncFinding.evidence,
      findingId: skillsSyncFinding.id,
      proposalDraft: buildProposalDraftFromFinding(skillsSyncFinding, graph) ?? undefined,
      actionLabel: 'Queue Skill Sync',
      stewardView: 'findings',
      stewardItemId: skillsSyncFinding.id,
    });
  } else if (analytics.qualificationGaps.topMissingJobSkills.length > 0) {
    const top = analytics.qualificationGaps.topMissingJobSkills.slice(0, 3);
    push({
      fingerprint: `rec:skills:top-gaps:${top.map((t) => t.skill.toLowerCase()).join(',')}`,
      category: 'skills',
      severity: 'info',
      title: `Recurring posting requirement gap: ${top[0].skill}`,
      rationale: 'Appears repeatedly across your saved postings with text without a match in verified skills or bullets.',
      triggerEvidence: top.map((t) => `${t.skill} (${t.count})`).join(' · '),
      actionLabel: 'Compare Priorities',
      stewardView: 'decisions',
    });
  }

  // 8. Career Plans trigger
  const milestoneFinding = findings.find((f) => f.suggestedActionType === 'sync-plan-milestones-to-tasks');
  if (milestoneFinding) {
    push({
      fingerprint: `rec:careerPlans:milestones:${milestoneFinding.fingerprint}`,
      category: 'careerPlans',
      severity: 'info',
      title: milestoneFinding.title,
      rationale: milestoneFinding.summary,
      triggerEvidence: milestoneFinding.evidence,
      findingId: milestoneFinding.id,
      proposalDraft: buildProposalDraftFromFinding(milestoneFinding, graph) ?? undefined,
      actionLabel: 'Queue Task Sync',
      stewardView: 'findings',
      stewardItemId: milestoneFinding.id,
    });
  } else if (analytics.opportunityAnalysis.scoredCount >= 2 && decisions.filter((d) => d.status !== 'archived').length === 0) {
    push({
      fingerprint: `rec:careerPlans:start-decision:${analytics.opportunityAnalysis.scoredCount}`,
      category: 'careerPlans',
      severity: 'info',
      title: 'Run a structured decision comparison across scored roles',
      rationale: 'Score saved opportunities side-by-side with explicit unknowns and record your rationale.',
      triggerEvidence: `${analytics.opportunityAnalysis.scoredCount} scored opportunities · 0 saved decisions`,
      actionLabel: 'Open Decisions',
      stewardView: 'decisions',
    });
  }

  // 9. Findings trigger (surface highest unresolved finding not already promoted above)
  const highFindings = findings.filter(
    (f) => f.severity === 'high' && !out.some((r) => r.findingId === f.id)
  );
  if (highFindings.length > 0) {
    const topF = highFindings[0];
    push({
      fingerprint: `rec:findings:high:${topF.fingerprint}`,
      category: 'findings',
      severity: 'high',
      title: `Unresolved high-severity finding: ${topF.title}`,
      rationale: topF.summary,
      triggerEvidence: lastObservedTrigger ? `Observed via ${lastObservedTrigger}` : topF.evidence,
      findingId: topF.id,
      proposalDraft: buildProposalDraftFromFinding(topF, graph) ?? undefined,
      actionLabel: topF.suggestedActionType ? 'Queue Fix Proposal' : 'Inspect Finding',
      stewardView: 'findings',
      stewardItemId: topF.id,
    });
  }

  return out.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.category.localeCompare(b.category) ||
      a.title.localeCompare(b.title)
  );
}

export function generateCareerBriefing(
  period: 'daily' | 'weekly',
  triggerMode: 'on-open' | 'manual',
  input: ProactiveAssistantInput,
  recommendations: readonly ProactiveRecommendation[],
  now = new Date()
): CareerBriefingRecord {
  const { analytics, proposals, history, decisions } = input;
  const periodKey = period === 'daily' ? getLocalDayKey(now) : getIsoWeekKey(now);
  const windowMs = (period === 'daily' ? 1 : 7) * 86_400_000;
  const cutoff = now.getTime() - windowMs;
  const recentExecutions = history.filter(
    (h) => h.outcome === 'executed' && Date.parse(h.executedAt) >= cutoff
  );
  const pendingCount = proposals.filter((p) => p.status === 'pending').length;
  const openDecisions = decisions.filter((d) => d.status === 'draft' || d.status === 'revisiting').length;

  const headlineParts: string[] = [];
  if (pendingCount > 0) headlineParts.push(`${pendingCount} pending approval(s)`);
  if (analytics.applicationPerformance.overdueCount > 0) {
    headlineParts.push(`${analytics.applicationPerformance.overdueCount} overdue follow-up(s)`);
  }
  if (analytics.stewardFindings.highCount > 0) {
    headlineParts.push(`${analytics.stewardFindings.highCount} high-severity finding(s)`);
  }
  const headline =
    headlineParts.length > 0
      ? `Attention needed: ${headlineParts.join(' · ')}.`
      : analytics.opportunityAnalysis.totalUnique === 0 && analytics.applicationPerformance.totalTracked === 0
      ? 'Workspace records are quiet — add profile details or import saved jobs to populate live briefings.'
      : `Steady state: ${analytics.applicationPerformance.activeCount} active application(s) and ${analytics.opportunityAnalysis.totalUnique} saved opportunit${analytics.opportunityAnalysis.totalUnique === 1 ? 'y' : 'ies'} tracked.`;

  const sections: CareerBriefingRecord['sections'] = [
    {
      heading: period === 'daily' ? 'Immediate priorities today' : 'Top priorities this week',
      items: recommendations.slice(0, 5).map((r) => `[${r.severity.toUpperCase()} · ${r.category}] ${r.title} — ${r.triggerEvidence}`),
      emptyNote: 'No urgent proactive recommendations fired from currently stored records.',
    },
    {
      heading: 'Pipeline & opportunity pulse',
      items: [
        analytics.applicationPerformance.totalTracked > 0
          ? `Applications: ${analytics.applicationPerformance.activeCount} active, ${analytics.applicationPerformance.dueSoonCount} due soon, ${analytics.applicationPerformance.overdueCount} overdue, ${analytics.applicationPerformance.dateUnknownCount} date-unknown, ${analytics.applicationPerformance.closedCount} closed.`
          : '',
        analytics.opportunityAnalysis.totalUnique > 0
          ? `Saved opportunities: ${analytics.opportunityAnalysis.totalUnique} unique (${analytics.opportunityAnalysis.withPostingText} with posting text; ${analytics.opportunityAnalysis.scoredCount} scored${analytics.opportunityAnalysis.averageMatchPct !== null ? `, mean overlap ${analytics.opportunityAnalysis.averageMatchPct}%` : ''}).`
          : '',
        analytics.interviewConversion.interviewSessionsRecorded > 0 || analytics.interviewConversion.interviewStageApps > 0
          ? `Interviews: ${analytics.interviewConversion.interviewStageApps} interview-stage app(s), ${analytics.interviewConversion.interviewSessionsRecorded} recorded practice session(s).`
          : '',
      ].filter(Boolean),
      emptyNote: 'Insufficient data: no saved job opportunities or tracked applications stored yet.',
    },
    {
      heading: period === 'daily' ? 'Readiness & activity (last 24h)' : 'Readiness, gaps & activity (last 7d)',
      items: [
        `Canonical profile: ${analytics.professionalReadiness.readinessLabel} (${analytics.professionalReadiness.profileCompletenessRatio.displayValue}).`,
        `Documents: ${analytics.professionalReadiness.resumeSnapshotCount} resume snapshot(s) (${analytics.professionalReadiness.approvedSnapshotCount} approved/locked) · ${analytics.professionalReadiness.coverLetterCount} cover letter(s).`,
        analytics.careerPlanProgression.hasCareerPlan
          ? `Career Plan: ${analytics.careerPlanProgression.activeRouteName || 'Active route'} · ${analytics.careerPlanProgression.blockCompletionRatio.displayValue}.`
          : 'Career Plan: no saved route blocks detected yet.',
        analytics.qualificationGaps.topMissingJobSkills.length > 0
          ? `Top unmatched posting terms: ${analytics.qualificationGaps.topMissingJobSkills.slice(0, 4).map((g) => `${g.skill} (${g.count})`).join(', ')}.`
          : '',
        recentExecutions.length > 0
          ? `Approved actions executed in window: ${recentExecutions.length} (latest: ${recentExecutions[0].title}).`
          : `Approved actions executed in window: 0.`,
        openDecisions > 0 ? `Open career decisions under review: ${openDecisions}.` : '',
      ].filter(Boolean),
      emptyNote: 'No profile or execution records recorded yet.',
    },
  ];

  return {
    schemaVersion: 1,
    id: `brf_${period}_${periodKey}`,
    period,
    periodKey,
    title: period === 'daily' ? `Daily Career Briefing — ${periodKey}` : `Weekly Career Briefing — ${periodKey}`,
    generatedAt: now.toISOString(),
    triggerMode,
    headline,
    metricsSummary: [
      { label: 'Active apps', value: String(analytics.applicationPerformance.activeCount) },
      { label: 'Overdue', value: String(analytics.applicationPerformance.overdueCount) },
      { label: 'Saved jobs', value: String(analytics.opportunityAnalysis.totalUnique) },
      { label: 'Pending approvals', value: String(pendingCount) },
      { label: 'Open findings', value: String(analytics.stewardFindings.openCount) },
      { label: period === 'daily' ? 'Done (24h)' : 'Done (7d)', value: String(recentExecutions.length) },
    ],
    sections,
    topRecommendationIds: recommendations.slice(0, 5).map((r) => r.id),
    lifecycleNote:
      'Generated locally from stored browser records on Data Steward open or manual refresh. No hidden worker runs while this tab is closed.',
  };
}

export function renderBriefingMarkdown(briefing: CareerBriefingRecord): string {
  const lines = [
    `# ${briefing.title}`,
    '',
    `- **Generated:** ${briefing.generatedAt}`,
    `- **Trigger:** ${briefing.triggerMode === 'manual' ? 'Manual refresh' : 'On-open refresh'}`,
    `- **Summary:** ${briefing.headline}`,
    '',
    briefing.metricsSummary.map((m) => `**${m.label}:** ${m.value}`).join(' · '),
    '',
  ];
  for (const sec of briefing.sections) {
    lines.push(`## ${sec.heading}`);
    if (sec.items.length === 0) {
      lines.push(`_${sec.emptyNote}_`);
    } else {
      for (const item of sec.items) lines.push(`- ${item}`);
    }
    lines.push('');
  }
  lines.push(`> ${briefing.lifecycleNote}`, '');
  return lines.join('\n');
}
