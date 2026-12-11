/**
 * P4-01 — Strictly read-only Career Intelligence Analytics engine.
 *
 * Every ratio exposes its literal numerator, denominator, and formula derived
 * strictly from stored career records. Whenever inputs are absent, metrics
 * emit `sufficientData: false` and `pct: null` instead of fabricated numbers.
 */
import {
  DOMAIN_META,
  type AnalyticsDistributionItem,
  type AnalyticsRatioMetric,
  type ApplicationPrepPackage,
  type CareerAnalyticsReport,
  type CareerPriorityItem,
  type CareerRouteSummary,
  type CoverLetterDraftRecord,
  type Finding,
  type IdentityIntelligenceReport,
  type InterviewSessionSummary,
  type JobIntelligenceReport,
  type ReadOnlyCareerGraph,
  type ResumeVersionRecord,
} from '../types';

const INTERVIEW_STAGE_RE = /\b(interview|interviewing|phone screen|screen|onsite|final round|technical round|assessment)\b/i;
const OFFER_STAGE_RE = /\b(offer|negotiating|accepted|hired)\b/i;

function makeRatio(input: {
  id: string;
  label: string;
  numerator: number;
  denominator: number;
  formula: string;
  insufficientReason: string;
  detail: string;
}): AnalyticsRatioMetric {
  const num = Math.max(0, input.numerator);
  const den = Math.max(0, input.denominator);
  if (den === 0) {
    return {
      id: input.id,
      label: input.label,
      numerator: 0,
      denominator: 0,
      pct: null,
      displayValue: 'Insufficient data',
      formula: input.formula,
      sufficientData: false,
      insufficientReason: input.insufficientReason,
      detail: input.insufficientReason,
    };
  }
  const pct = Math.round((num / den) * 100);
  return {
    id: input.id,
    label: input.label,
    numerator: num,
    denominator: den,
    pct,
    displayValue: `${pct}% (${num}/${den})`,
    formula: input.formula,
    sufficientData: true,
    detail: input.detail,
  };
}

function toDistribution(
  counts: Array<{ label: string; count: number; tone?: AnalyticsDistributionItem['tone'] }>,
  total: number
): AnalyticsDistributionItem[] {
  return counts
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((c) => ({
      label: c.label,
      count: c.count,
      sharePct: total > 0 ? Math.round((c.count / total) * 100) : null,
      tone: c.tone || 'neutral',
    }));
}

export interface CareerAnalyticsInput {
  graph: Readonly<ReadOnlyCareerGraph>;
  identityReport: IdentityIntelligenceReport | null;
  jobReport: JobIntelligenceReport | null;
  findings: readonly Finding[];
  allTrackedFindings: readonly Finding[];
  savedPackages: readonly ApplicationPrepPackage[];
  resumeVersions: readonly ResumeVersionRecord[];
  coverLetters: readonly CoverLetterDraftRecord[];
  careerRoutes: readonly CareerRouteSummary[];
  interviewSessions: readonly InterviewSessionSummary[];
  pendingApprovalsCount: number;
}

export function computeCareerAnalytics(input: CareerAnalyticsInput): CareerAnalyticsReport {
  const {
    graph,
    identityReport,
    jobReport,
    findings,
    allTrackedFindings,
    savedPackages,
    resumeVersions,
    coverLetters,
    careerRoutes,
    interviewSessions,
    pendingApprovalsCount,
  } = input;

  // 1. Application performance
  const apps = graph.applications.items;
  const statusIntel = jobReport?.statusIntelligence;
  const totalTracked = apps.length;
  const closedCount = statusIntel?.closedCount ?? 0;
  const overdueCount = statusIntel?.overdueCount ?? 0;
  const dueSoonCount = statusIntel?.dueSoonCount ?? 0;
  const dateUnknownCount = statusIntel?.dateUnknownCount ?? 0;
  const activeCount = Math.max(0, totalTracked - closedCount);
  const datedActiveCount = Math.max(0, activeCount - dateUnknownCount);
  const activeAppsWithPackage = statusIntel
    ? statusIntel.items.filter((i) => i.bucket !== 'closed' && i.hasSavedPackage).length
    : 0;

  const statusMap = new Map<string, number>();
  for (const app of apps) {
    const label = (app.status || 'Tracked').trim() || 'Tracked';
    statusMap.set(label, (statusMap.get(label) || 0) + 1);
  }
  const byStatus = toDistribution(
    Array.from(statusMap.entries()).map(([label, count]) => ({
      label,
      count,
      tone: OFFER_STAGE_RE.test(label)
        ? 'emerald'
        : INTERVIEW_STAGE_RE.test(label)
        ? 'sky'
        : /reject|declin|withdrawn|closed|archived/i.test(label)
        ? 'neutral'
        : 'amber',
    })),
    totalTracked
  );

  // 2. Opportunity analysis
  const ranked = jobReport?.rankedOpportunities || [];
  const totalUnique = ranked.length;
  const withPostingText = ranked.filter((o) => o.hasPostingText).length;
  const missingPostingText = totalUnique - withPostingText;
  const scoredOpps = ranked.filter(
    (o) => o.compatibilityStatus === 'scored' && o.extractedRequirements.length > 0
  );
  const averageMatchPct =
    scoredOpps.length > 0
      ? Math.round(
          scoredOpps.reduce(
            (sum, o) => sum + (o.matchedSkills.length / o.extractedRequirements.length) * 100,
            0
          ) / scoredOpps.length
        )
      : null;

  const workModeCounts = { remote: 0, hybrid: 0, onsite: 0, unknown: 0 };
  const readinessCounts = {
    'package-drafted': 0,
    'ready-to-prepare': 0,
    'needs-gap-review': 0,
    'missing-posting-text': 0,
  };
  for (const o of ranked) {
    workModeCounts[o.workMode || 'unknown'] += 1;
    readinessCounts[o.readinessState] += 1;
  }

  // 3. Interview conversion (strictly observed stage & session counts)
  const interviewStageApps = apps.filter(
    (a) => INTERVIEW_STAGE_RE.test(a.status) || OFFER_STAGE_RE.test(a.status) || a.hasInterviewSession
  ).length;
  const offerStageApps = apps.filter((a) => OFFER_STAGE_RE.test(a.status)).length;
  const interviewSessionsRecorded = interviewSessions.length;

  // 4. Professional readiness
  const compFilled = identityReport?.identityCompleteness.filled ?? 0;
  const compTotal = identityReport?.identityCompleteness.total ?? 6;
  const roleCount = graph.employment.canonicalRoles.length;
  const rolesWithBullets = graph.employment.canonicalRoles.filter((r) => r.bullets.length > 0).length;
  const qr = identityReport?.qualityReport;
  const totalSkills = graph.skills.items.length;
  const evidencedSkills =
    qr?.evidencedSkills ??
    (identityReport?.qualificationMapping.filter((q) => q.evidencedInResumeOrPortfolio).length ?? 0);
  const totalBullets = qr?.totalBullets ?? graph.employment.canonicalRoles.reduce((n, r) => n + r.bullets.length, 0);
  const actionVerbBullets = qr?.actionVerbBullets ?? 0;
  const quantifiedBullets = qr?.quantifiedBullets ?? 0;
  const approvedSnapshotCount = resumeVersions.filter((v) => v.status === 'approved').length;

  // 5. Career Plan progression
  const activeRoute = careerRoutes.find((r) => r.isActive) || null;
  const totalBlocks = graph.careerPlans.totalBlocks;
  const completedBlocks = graph.careerPlans.doneBlocks;
  const trackedInterviewGapsList = graph.applications.interviewGaps.filter((g) => g.trackedInCareerPlan);
  const untrackedInterviewGapsList = graph.applications.interviewGaps.filter((g) => !g.trackedInCareerPlan);

  // 6. Qualification gaps
  const gapFreq = new Map<string, { label: string; count: number }>();
  for (const opp of scoredOpps) {
    for (const missing of opp.missingRequirements) {
      const clean = missing.trim();
      if (!clean || clean.length > 48) continue;
      const key = clean.toLowerCase();
      const prev = gapFreq.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        gapFreq.set(key, { label: clean, count: 1 });
      }
    }
  }
  const topMissingJobSkills = Array.from(gapFreq.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 10)
    .map((g) => ({ skill: g.label, count: g.count }));
  const untrackedInterviewGaps = untrackedInterviewGapsList.map((g) => g.gap).slice(0, 10);

  // 7. Data Steward findings
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;
  const resolvedCount = allTrackedFindings.filter((f) => f.lifecycleStatus === 'resolved').length;
  const domainFindingMap = new Map<string, number>();
  for (const f of findings) {
    const label = DOMAIN_META[f.domain]?.shortLabel || f.domain;
    domainFindingMap.set(label, (domainFindingMap.get(label) || 0) + 1);
  }
  const findingsByDomain = toDistribution(
    Array.from(domainFindingMap.entries()).map(([label, count]) => ({ label, count, tone: 'amber' })),
    findings.length
  );

  // 8. Recommended priorities (derived strictly from live records)
  const recommendedPriorities: CareerPriorityItem[] = [];
  if (pendingApprovalsCount > 0) {
    recommendedPriorities.push({
      id: 'prio-approvals',
      severity: 'high',
      category: 'approvals',
      title: `Review ${pendingApprovalsCount} pending approval proposal${pendingApprovalsCount === 1 ? '' : 's'}`,
      rationale: 'Queued workspace modifications stay paused until explicitly approved, revised, or cancelled.',
      evidence: `${pendingApprovalsCount} pending item(s) in Approval Center`,
      actionLabel: 'Open Approvals',
      stewardView: 'approvals',
    });
  }
  if (overdueCount > 0) {
    recommendedPriorities.push({
      id: 'prio-overdue-followups',
      severity: 'high',
      category: 'applications',
      title: `Follow up manually on ${overdueCount} overdue application${overdueCount === 1 ? '' : 's'}`,
      rationale: 'Activity age crossed the configured overdue follow-up threshold.',
      evidence: `${overdueCount} overdue · ${dueSoonCount} due soon`,
      actionLabel: 'Open Follow-Ups',
      stewardView: 'readiness',
      stewardItemId: 'tab:jobs',
    });
  }
  if (!graph.identity.hasCanonical) {
    recommendedPriorities.push({
      id: 'prio-canonical-identity',
      severity: 'high',
      category: 'identity',
      title: 'Establish your canonical master profile',
      rationale: 'Resume snapshots, quality reviews, and evidence-based tailoring depend on verified canonical identity records.',
      evidence: 'career_engine_canonical_profile_v1 not present',
      actionLabel: 'Open Identity (#42)',
      stewardView: 'readiness',
      stewardItemId: 'tab:identity',
    });
  } else if (highCount > 0) {
    const firstHigh = findings.find((f) => f.severity === 'high')!;
    recommendedPriorities.push({
      id: `prio-finding-${firstHigh.id}`,
      severity: 'high',
      category: 'findings',
      title: firstHigh.title,
      rationale: firstHigh.summary,
      evidence: `${highCount} high-severity open finding(s)`,
      actionLabel: 'Inspect Finding',
      stewardView: 'findings',
      stewardItemId: firstHigh.id,
    });
  }
  if (missingPostingText > 0 && totalUnique > 0) {
    recommendedPriorities.push({
      id: 'prio-missing-postings',
      severity: 'medium',
      category: 'jobs',
      title: `Add posting text to ${missingPostingText} saved opportunit${missingPostingText === 1 ? 'y' : 'ies'}`,
      rationale: 'Skill overlap stays unavailable until at least 20 characters of real employer posting text are saved.',
      evidence: `${withPostingText}/${totalUnique} postings currently contain text`,
      actionLabel: 'Enrich Jobs (#26)',
      stewardView: 'readiness',
      stewardItemId: 'tab:jobs',
    });
  }
  if (graph.identity.hasCanonical && resumeVersions.length === 0) {
    recommendedPriorities.push({
      id: 'prio-baseline-snapshot',
      severity: 'medium',
      category: 'resumes',
      title: 'Save a baseline resume version snapshot',
      rationale: 'Versioning unlocks structured diffs, approved-snapshot locks, and non-destructive draft restoration.',
      evidence: '0 saved resume version snapshots',
      actionLabel: 'Create Snapshot',
      stewardView: 'readiness',
      stewardItemId: 'tab:identity',
    });
  }
  const readyPackages = savedPackages.filter((p) => p.status === 'ready-to-submit').length;
  if (readyPackages > 0) {
    recommendedPriorities.push({
      id: 'prio-ready-packages',
      severity: 'medium',
      category: 'resumes',
      title: `${readyPackages} manual application package${readyPackages === 1 ? '' : 's'} ready to submit`,
      rationale: 'Submission is permanently manual-only; export files and apply directly on the employer portal.',
      evidence: `${readyPackages} package(s) marked ready-to-submit`,
      actionLabel: 'Open Prep Studio',
      stewardView: 'readiness',
      stewardItemId: 'tab:prep',
    });
  }
  if (untrackedInterviewGaps.length > 0) {
    recommendedPriorities.push({
      id: 'prio-interview-gaps',
      severity: 'info',
      category: 'interviews',
      title: `Track ${untrackedInterviewGaps.length} interview skill gap${untrackedInterviewGaps.length === 1 ? '' : 's'} in Career Plan`,
      rationale: 'Connecting interview feedback to your active route keeps development priorities aligned.',
      evidence: untrackedInterviewGaps.slice(0, 3).join(', '),
      actionLabel: 'Review Findings',
      stewardView: 'findings',
    });
  }
  if (scoredOpps.length >= 2) {
    recommendedPriorities.push({
      id: 'prio-compare-jobs',
      severity: 'info',
      category: 'careerPlans',
      title: 'Compare top scored opportunities in Decisions',
      rationale: 'Use weighted evaluation criteria with explicit unknowns before focusing tailoring effort.',
      evidence: `${scoredOpps.length} opportunities have scored requirement overlap`,
      actionLabel: 'Open Decisions',
      stewardView: 'decisions',
    });
  }

  return {
    generatedAt: graph.capturedAt,
    applicationPerformance: {
      totalTracked,
      activeCount,
      closedCount,
      overdueCount,
      dueSoonCount,
      dateUnknownCount,
      staleRatio: makeRatio({
        id: 'app-stale',
        label: 'Overdue share (dated active)',
        numerator: overdueCount,
        denominator: datedActiveCount,
        formula: 'overdue active apps / active apps with dates',
        insufficientReason:
          activeCount === 0
            ? 'No active applications tracked yet.'
            : 'Active applications have no recorded activity dates.',
        detail: `${overdueCount} of ${datedActiveCount} dated active app(s) passed the overdue threshold.`,
      }),
      dateCoverageRatio: makeRatio({
        id: 'app-date-cov',
        label: 'Activity date coverage',
        numerator: datedActiveCount,
        denominator: activeCount,
        formula: 'active apps with date / active apps',
        insufficientReason: 'No active applications tracked yet.',
        detail: `${dateUnknownCount} active app(s) still marked date-unknown (never fabricated).`,
      }),
      packageCoverageRatio: makeRatio({
        id: 'app-pkg-cov',
        label: 'Prep package coverage',
        numerator: activeAppsWithPackage,
        denominator: activeCount,
        formula: 'active apps with saved package / active apps',
        insufficientReason: 'No active applications tracked yet.',
        detail: `${activeAppsWithPackage} of ${activeCount} active app(s) have a saved manual-only package.`,
      }),
      byStatus,
    },
    opportunityAnalysis: {
      totalUnique,
      withPostingText,
      missingPostingText,
      scoredCount: scoredOpps.length,
      duplicateEntries: jobReport?.duplicateEntryCount ?? 0,
      postingCoverageRatio: makeRatio({
        id: 'opp-posting-cov',
        label: 'Posting text coverage',
        numerator: withPostingText,
        denominator: totalUnique,
        formula: 'unique jobs with >=20 chars text / unique jobs',
        insufficientReason: 'No saved job opportunities found locally.',
        detail: `${missingPostingText} posting(s) lack description text for keyword extraction.`,
      }),
      averageMatchPct,
      averageMatchNote:
        scoredOpps.length > 0
          ? `Mean of matched / extracted requirements across ${scoredOpps.length} scored posting(s) only.`
          : 'Insufficient data: paste or import posting text with recognizable skills to compute overlap.',
      byWorkMode: toDistribution(
        [
          { label: 'Remote', count: workModeCounts.remote, tone: 'emerald' },
          { label: 'Hybrid', count: workModeCounts.hybrid, tone: 'sky' },
          { label: 'On-site', count: workModeCounts.onsite, tone: 'amber' },
          { label: 'Unknown', count: workModeCounts.unknown, tone: 'neutral' },
        ],
        totalUnique
      ),
      byReadiness: toDistribution(
        [
          { label: 'Package drafted', count: readinessCounts['package-drafted'], tone: 'emerald' },
          { label: 'Ready to prepare', count: readinessCounts['ready-to-prepare'], tone: 'sky' },
          { label: 'Needs gap review', count: readinessCounts['needs-gap-review'], tone: 'amber' },
          { label: 'Missing posting text', count: readinessCounts['missing-posting-text'], tone: 'neutral' },
        ],
        totalUnique
      ),
    },
    interviewConversion: {
      totalApplications: totalTracked,
      interviewStageApps,
      interviewSessionsRecorded,
      offerStageApps,
      applicationToInterviewRatio: makeRatio({
        id: 'conv-app-int',
        label: 'Tracked app to interview',
        numerator: interviewStageApps,
        denominator: totalTracked,
        formula: 'apps at interview/offer stage or with session / tracked apps',
        insufficientReason: 'Track applications in Applications Rail to compute observed conversion.',
        detail: `${interviewStageApps} of ${totalTracked} tracked application(s) reached interview signals (${interviewSessionsRecorded} interview session(s) stored).`,
      }),
      interviewToOfferRatio: makeRatio({
        id: 'conv-int-offer',
        label: 'Interview to offer stage',
        numerator: offerStageApps,
        denominator: interviewStageApps,
        formula: 'apps at offer/accepted/hired stage / interview-stage apps',
        insufficientReason: 'No interview-stage applications recorded yet.',
        detail: `${offerStageApps} of ${interviewStageApps} interview-stage application(s) reached offer/accepted status.`,
      }),
    },
    professionalReadiness: {
      hasCanonicalProfile: graph.identity.hasCanonical,
      profileCompletenessRatio: makeRatio({
        id: 'prof-complete',
        label: 'Canonical profile fields',
        numerator: compFilled,
        denominator: graph.identity.hasCanonical ? compTotal : 0,
        formula: 'filled core fields / total core fields',
        insufficientReason: 'Canonical master profile has not been initialized yet.',
        detail:
          identityReport && identityReport.identityCompleteness.missingFields.length > 0
            ? `Missing: ${identityReport.identityCompleteness.missingFields.join(', ')}.`
            : 'All core canonical contact and summary fields populated.',
      }),
      roleBulletCoverageRatio: makeRatio({
        id: 'prof-role-bullets',
        label: 'Roles with bullets',
        numerator: rolesWithBullets,
        denominator: roleCount,
        formula: 'canonical roles with >=1 bullet / canonical roles',
        insufficientReason: 'No canonical employment roles recorded yet.',
        detail: `${rolesWithBullets} of ${roleCount} role(s) contain verifiable bullet points.`,
      }),
      skillEvidenceRatio: makeRatio({
        id: 'prof-skill-ev',
        label: 'Evidenced skills',
        numerator: evidencedSkills,
        denominator: totalSkills,
        formula: 'skills backed by bullet, resume, portfolio, or link / recorded skills',
        insufficientReason: 'No skills recorded in profile or Skills Graph yet.',
        detail: `${evidencedSkills} of ${totalSkills} skill(s) tied to stored evidence.`,
      }),
      actionVerbRatio: makeRatio({
        id: 'prof-action-verbs',
        label: 'Action-verb bullet openings',
        numerator: actionVerbBullets,
        denominator: totalBullets,
        formula: 'bullets starting with direct action verb / total bullets',
        insufficientReason: 'Add employment bullets to measure phrasing quality.',
        detail: `${actionVerbBullets} of ${totalBullets} bullet(s) open with a direct action verb.`,
      }),
      quantifiedBulletRatio: makeRatio({
        id: 'prof-quant',
        label: 'Quantified bullets',
        numerator: quantifiedBullets,
        denominator: totalBullets,
        formula: 'bullets containing literal metric/scope / total bullets',
        insufficientReason: 'Add employment bullets to check factual quantification coverage.',
        detail: `${quantifiedBullets} of ${totalBullets} bullet(s) contain verifiable quantities.`,
      }),
      resumeSnapshotCount: resumeVersions.length,
      approvedSnapshotCount,
      coverLetterCount: coverLetters.length,
      readinessLabel:
        identityReport?.readinessStatus === 'ready-for-tailoring'
          ? 'Ready for tailoring'
          : identityReport?.readinessStatus === 'needs-attention'
          ? 'Needs attention'
          : 'Needs setup',
    },
    careerPlanProgression: {
      hasCareerPlan: graph.careerPlans.exists,
      activeRouteName: activeRoute?.name || null,
      totalRoutes: careerRoutes.length,
      totalBlocks,
      completedBlocks,
      blockCompletionRatio: makeRatio({
        id: 'plan-blocks',
        label: 'Career Plan block completion',
        numerator: completedBlocks,
        denominator: totalBlocks,
        formula: 'completed Career Plan blocks / total blocks',
        insufficientReason: graph.careerPlans.exists
          ? 'Active Career Plan currently holds 0 milestone blocks.'
          : 'No Career Plan workspace data saved yet.',
        detail: `${completedBlocks} of ${totalBlocks} milestone block(s) completed.`,
      }),
      routeAssignedJobs: graph.opportunities.jobRouteLinkCount,
      trackedInterviewGaps: trackedInterviewGapsList.length,
      untrackedInterviewGaps: untrackedInterviewGapsList.length,
    },
    qualificationGaps: {
      analyzedPostingsCount: scoredOpps.length,
      topMissingJobSkills,
      untrackedInterviewGaps,
      sufficientData: scoredOpps.length > 0 || untrackedInterviewGaps.length > 0,
      insufficientReason:
        scoredOpps.length === 0 && untrackedInterviewGaps.length === 0
          ? 'No scored job postings or interview session feedback gaps found yet.'
          : undefined,
    },
    stewardFindings: {
      openCount: findings.length,
      highCount,
      mediumCount,
      infoCount,
      resolvedCount,
      byDomain: findingsByDomain,
    },
    recommendedPriorities: recommendedPriorities.slice(0, 8),
  };
}
