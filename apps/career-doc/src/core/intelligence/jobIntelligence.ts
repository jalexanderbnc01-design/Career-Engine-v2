/**
 * P2-09 & P3-06 — Job Intelligence (Handshake Challenge #26).
 *
 * Strictly read-only analyzer over existing normalized opportunities and
 * tracked applications (no competing job board). Extracts explicit requirement
 * phrases strictly from saved posting text — never invents requirements,
 * salary figures, or skill percentages when posting text is empty.
 */
import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  DEFAULT_JOB_RANKING_WEIGHTS,
  type AnalyzedOpportunity,
  type ApplicationPrepPackage,
  type CareerRouteSummary,
  type CompatibilityFactor,
  type JobIntelligenceReport,
  type JobRankingWeights,
  type JobSearchPreferences,
  type NormalizedOpportunityRecord,
  type ReadOnlyCareerGraph,
} from '../types';
import {
  analyzeApplicationStatusIntelligence,
  detectWorkMode,
  extractLiteralSalary,
  splitRequiredAndPreferredSignals,
} from './jobCommandCenter';

const KNOWN_SKILL_LEXICON = [
  'typescript',
  'javascript',
  'react',
  'next.js',
  'node.js',
  'python',
  'sql',
  'postgresql',
  'mysql',
  'sqlite',
  'aws',
  'azure',
  'gcp',
  'docker',
  'kubernetes',
  'git',
  'rest api',
  'graphql',
  'html',
  'css',
  'tailwind',
  'excel',
  'power bi',
  'tableau',
  'salesforce',
  'jira',
  'agile',
  'scrum',
  'ci/cd',
  'linux',
  'data analysis',
  'project management',
  'customer service',
  'operations management',
  'inventory management',
  'supply chain',
  'logistics',
  'budgeting',
  'forecasting',
  'stakeholder management',
  'technical writing',
  'communication',
  'leadership',
  'troubleshooting',
  'networking',
  'cybersecurity',
  'java',
  'c#',
  '.net',
  'go',
  'rust',
  'figma',
  'product management',
  'qa testing',
  'automation',
];

const REQUIREMENT_LINE_CUE =
  /\b(experience with|proficiency in|proficient in|knowledge of|familiarity with|ability to|strong|required|must have|minimum|years of|bachelor|degree|certification|certified|license|hands-on|background in|skills in|expertise in)\b/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(haystackLower: string, termLower: string): boolean {
  const clean = termLower.trim();
  if (clean.length < 2) return false;
  if (/^[a-z0-9 ]+$/.test(clean)) {
    const regex = new RegExp(`(^|[^a-z0-9])${escapeRegExp(clean)}([^a-z0-9]|$)`, 'i');
    return regex.test(haystackLower);
  }
  return haystackLower.includes(clean);
}

function normalizeWeights(raw?: Partial<JobRankingWeights> | null): JobRankingWeights {
  const base: JobRankingWeights = {
    skillOverlap: Math.max(0, Math.min(100, Number(raw?.skillOverlap ?? DEFAULT_JOB_RANKING_WEIGHTS.skillOverlap) || 0)),
    evidenceDepth: Math.max(0, Math.min(100, Number(raw?.evidenceDepth ?? DEFAULT_JOB_RANKING_WEIGHTS.evidenceDepth) || 0)),
    locationMatch: Math.max(0, Math.min(100, Number(raw?.locationMatch ?? DEFAULT_JOB_RANKING_WEIGHTS.locationMatch) || 0)),
    careerRoute: Math.max(0, Math.min(100, Number(raw?.careerRoute ?? DEFAULT_JOB_RANKING_WEIGHTS.careerRoute) || 0)),
    interviewActivity: Math.max(0, Math.min(100, Number(raw?.interviewActivity ?? DEFAULT_JOB_RANKING_WEIGHTS.interviewActivity) || 0)),
    packageProgress: Math.max(0, Math.min(100, Number(raw?.packageProgress ?? DEFAULT_JOB_RANKING_WEIGHTS.packageProgress) || 0)),
  };
  const total =
    base.skillOverlap +
    base.evidenceDepth +
    base.locationMatch +
    base.careerRoute +
    base.interviewActivity +
    base.packageProgress;
  if (total <= 0) return { ...DEFAULT_JOB_RANKING_WEIGHTS };
  if (total === 100) return base;
  const scale = 100 / total;
  return {
    skillOverlap: Math.round(base.skillOverlap * scale),
    evidenceDepth: Math.round(base.evidenceDepth * scale),
    locationMatch: Math.round(base.locationMatch * scale),
    careerRoute: Math.round(base.careerRoute * scale),
    interviewActivity: Math.round(base.interviewActivity * scale),
    packageProgress: Math.round(base.packageProgress * scale),
  };
}

function resolvePrefs(raw?: JobSearchPreferences | null): JobSearchPreferences {
  const t = raw?.thresholds;
  const initial = Math.max(1, Math.min(90, Math.round(Number(t?.initialFollowUpDays ?? DEFAULT_FOLLOW_UP_THRESHOLDS.initialFollowUpDays) || 7)));
  const overdue = Math.max(initial + 1, Math.min(180, Math.round(Number(t?.overdueFollowUpDays ?? DEFAULT_FOLLOW_UP_THRESHOLDS.overdueFollowUpDays) || 14)));
  const postInterview = Math.max(1, Math.min(60, Math.round(Number(t?.postInterviewDays ?? DEFAULT_FOLLOW_UP_THRESHOLDS.postInterviewDays) || 3)));
  return {
    schemaVersion: 1,
    weights: {
      skillOverlap: Math.max(0, Math.min(100, Number(raw?.weights?.skillOverlap ?? DEFAULT_JOB_RANKING_WEIGHTS.skillOverlap) || 0)),
      evidenceDepth: Math.max(0, Math.min(100, Number(raw?.weights?.evidenceDepth ?? DEFAULT_JOB_RANKING_WEIGHTS.evidenceDepth) || 0)),
      locationMatch: Math.max(0, Math.min(100, Number(raw?.weights?.locationMatch ?? DEFAULT_JOB_RANKING_WEIGHTS.locationMatch) || 0)),
      careerRoute: Math.max(0, Math.min(100, Number(raw?.weights?.careerRoute ?? DEFAULT_JOB_RANKING_WEIGHTS.careerRoute) || 0)),
      interviewActivity: Math.max(0, Math.min(100, Number(raw?.weights?.interviewActivity ?? DEFAULT_JOB_RANKING_WEIGHTS.interviewActivity) || 0)),
      packageProgress: Math.max(0, Math.min(100, Number(raw?.weights?.packageProgress ?? DEFAULT_JOB_RANKING_WEIGHTS.packageProgress) || 0)),
    },
    thresholds: {
      initialFollowUpDays: initial,
      overdueFollowUpDays: overdue,
      postInterviewDays: postInterview,
    },
    updatedAt: raw?.updatedAt || new Date().toISOString(),
  };
}

/**
 * Deterministic requirement extraction grounded purely in stored posting text.
 * Returns an empty list whenever no posting text was saved.
 */
export function extractRequirementsFromText(
  text: string,
  extraKnownSkills: readonly string[] = []
): string[] {
  const raw = (text || '').trim();
  if (!raw) return [];

  const lower = raw.toLowerCase();
  const extracted = new Map<string, string>();

  const candidateTerms = Array.from(
    new Set([
      ...KNOWN_SKILL_LEXICON,
      ...extraKnownSkills.map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 48),
    ])
  );

  for (const term of candidateTerms) {
    const key = term.toLowerCase();
    if (containsTerm(lower, key) && !extracted.has(key)) {
      const display =
        term === term.toLowerCase() && term.length <= 4 && !term.includes(' ')
          ? term.toUpperCase()
          : term;
      extracted.set(key, display);
    }
  }

  const lines = raw
    .split(/\r?\n|•|▪|●/)
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((line) => line.length >= 12 && line.length <= 120);

  for (const line of lines) {
    if (extracted.size >= 14) break;
    if (!REQUIREMENT_LINE_CUE.test(line)) continue;
    const key = line.toLowerCase();
    if (!extracted.has(key)) {
      extracted.set(key, line.replace(/[.;:\s]+$/, ''));
    }
  }

  return Array.from(extracted.values()).slice(0, 14);
}

function evaluateLocationAlignment(
  jobLocation: string,
  profileLocation: string
): boolean | null {
  const job = (jobLocation || '').trim().toLowerCase();
  if (!job || job === 'unspecified' || job === 'unknown') return null;
  if (/\b(remote|anywhere|work from home|wfh)\b/.test(job)) return true;
  const prof = (profileLocation || '').trim().toLowerCase();
  if (!prof) return null;
  const profTokens = prof
    .split(/[,\s/|-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (profTokens.length === 0) return null;
  return profTokens.some((tok) => containsTerm(job, tok));
}

export function analyzeJobOpportunities(
  graph: Readonly<ReadOnlyCareerGraph>,
  savedPackages: readonly ApplicationPrepPackage[] = [],
  prefs?: JobSearchPreferences | null,
  routes: readonly CareerRouteSummary[] = [],
  nowMs = Date.now()
): JobIntelligenceReport {
  const activePrefs = resolvePrefs(prefs);
  const w = normalizeWeights(activePrefs.weights);
  const statusIntelligence = analyzeApplicationStatusIntelligence(
    graph.applications.items,
    activePrefs,
    savedPackages,
    nowMs
  );
  const followUpByAppId = new Map(statusIntelligence.items.map((i) => [i.applicationId, i]));

  const userSkills = graph.skills.items;
  const userSkillNames = userSkills.map((s) => s.name);
  const roleBulletCorpus = graph.employment.canonicalRoles
    .map((r) => `${r.title} ${r.bullets.join(' ')}`)
    .join(' ')
    .toLowerCase();
  const profileLocation = graph.identity.location;

  const appByDedupeKey = new Map<string, (typeof graph.applications.items)[number]>();
  for (const app of graph.applications.items) {
    const key = `${app.role.toLowerCase().trim()}::${app.company.toLowerCase().trim()}`;
    if (!appByDedupeKey.has(key)) {
      appByDedupeKey.set(key, app);
    }
  }

  const savedPkgOppIds = new Set(savedPackages.map((p) => p.opportunityId));
  const savedPkgCompanyRole = new Set(
    savedPackages.map((p) => `${p.roleTitle.toLowerCase().trim()}::${p.company.toLowerCase().trim()}`)
  );

  // Merge unique saved jobs plus tracked applications not already present in saved jobs
  const combined: NormalizedOpportunityRecord[] = [...graph.opportunities.unique];
  const seenKeys = new Set(combined.map((o) => o.dedupeKey));
  for (const app of graph.applications.items) {
    const key = `${app.role.toLowerCase().trim()}::${app.company.toLowerCase().trim()}`;
    if (!app.role.trim() && !app.company.trim()) continue;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    combined.push({
      id: `app:${app.id}`,
      dedupeKey: key,
      title: app.role || 'Tracked application',
      company: app.company || 'Unknown employer',
      location: app.location || '',
      status: app.status || 'tracked',
      url: app.url || '',
      description: app.description || '',
      sourceKeys: [app.source || 'applications'],
      raw: {},
    });
  }

  const analyzed: AnalyzedOpportunity[] = combined.map((opp) => {
    const linkedApp = appByDedupeKey.get(opp.dedupeKey);
    const locationRaw = (opp.location || linkedApp?.location || '').trim();
    const urlRaw = (opp.url || linkedApp?.url || '').trim();
    const postingText = ((opp.description || '').trim().length >= (linkedApp?.description || '').trim().length
      ? opp.description
      : linkedApp?.description || ''
    ).trim();
    const hasPostingText = postingText.length >= 20;
    const rawSalary =
      typeof opp.raw?.salaryText === 'string' && opp.raw.salaryText.trim()
        ? opp.raw.salaryText.trim()
        : typeof opp.raw?.salary === 'string' && opp.raw.salary.trim()
        ? opp.raw.salary.trim()
        : null;
    const salaryText = rawSalary || (hasPostingText ? extractLiteralSalary(postingText) : null);
    const rawWorkMode = opp.raw?.workMode;
    const workMode: 'remote' | 'hybrid' | 'onsite' | 'unknown' =
      rawWorkMode === 'remote' || rawWorkMode === 'hybrid' || rawWorkMode === 'onsite'
        ? rawWorkMode
        : detectWorkMode(`${locationRaw} ${opp.title} ${postingText.slice(0, 900)}`);

    const extractedRequirements = hasPostingText
      ? extractRequirementsFromText(postingText, userSkillNames)
      : [];
    const { requiredSignals, preferredSignals } = splitRequiredAndPreferredSignals(
      postingText,
      extractedRequirements
    );

    const matchedSkills: string[] = [];
    const missingRequirements: string[] = [];
    let bulletBackedCount = 0;

    if (hasPostingText) {
      for (const req of extractedRequirements) {
        const reqLower = req.toLowerCase();
        const directSkillMatch = userSkills.some(
          (sk) =>
            containsTerm(reqLower, sk.normalized) ||
            containsTerm(sk.normalized, reqLower)
        );
        const bulletMatch = reqLower.length <= 28 && containsTerm(roleBulletCorpus, reqLower);
        if (directSkillMatch || bulletMatch) {
          matchedSkills.push(req);
          if (bulletMatch) bulletBackedCount += 1;
        } else {
          missingRequirements.push(req);
        }
      }
    }

    const locationAligned = evaluateLocationAlignment(locationRaw, profileLocation);
    const hasInterviewSession = Boolean(linkedApp?.hasInterviewSession);
    const hasCareerPlanRoute = Boolean(linkedApp?.hasCareerPlanRoute);
    const hasSavedPackage =
      savedPkgOppIds.has(opp.id) || savedPkgCompanyRole.has(opp.dedupeKey);
    const followUp = linkedApp ? followUpByAppId.get(linkedApp.id) : undefined;

    const compatibilityStatus: AnalyzedOpportunity['compatibilityStatus'] = !hasPostingText
      ? 'unavailable-no-posting-text'
      : extractedRequirements.length === 0
      ? 'text-without-keywords'
      : 'scored';

    const compatibilityBreakdown: CompatibilityFactor[] = [];
    const rationaleParts: string[] = [];

    if (compatibilityStatus === 'scored') {
      const skillEarned = Math.round((matchedSkills.length / extractedRequirements.length) * w.skillOverlap);
      compatibilityBreakdown.push({
        key: 'skillOverlap',
        label: 'Verified skill overlap',
        weight: w.skillOverlap,
        earned: skillEarned,
        available: true,
        detail: `${matchedSkills.length} of ${extractedRequirements.length} extracted requirement(s) matched`,
      });
      rationaleParts.push(`${matchedSkills.length}/${extractedRequirements.length} requirements matched`);

      const evidenceEarned = Math.round((bulletBackedCount / extractedRequirements.length) * w.evidenceDepth);
      compatibilityBreakdown.push({
        key: 'evidenceDepth',
        label: 'Role bullet evidence depth',
        weight: w.evidenceDepth,
        earned: evidenceEarned,
        available: true,
        detail: `${bulletBackedCount} of ${extractedRequirements.length} requirement(s) cited in employment bullets`,
      });
    } else if (compatibilityStatus === 'text-without-keywords') {
      compatibilityBreakdown.push({
        key: 'skillOverlap',
        label: 'Verified skill overlap',
        weight: w.skillOverlap,
        earned: 0,
        available: false,
        detail: 'Posting text saved, no standard requirement tokens detected',
      });
      compatibilityBreakdown.push({
        key: 'evidenceDepth',
        label: 'Role bullet evidence depth',
        weight: w.evidenceDepth,
        earned: 0,
        available: false,
        detail: 'Requires extracted requirement tokens',
      });
      rationaleParts.push('Posting text saved (no standard requirement tokens detected)');
    } else {
      compatibilityBreakdown.push({
        key: 'skillOverlap',
        label: 'Verified skill overlap',
        weight: w.skillOverlap,
        earned: 0,
        available: false,
        detail: 'Unavailable — posting text missing (not scored)',
      });
      compatibilityBreakdown.push({
        key: 'evidenceDepth',
        label: 'Role bullet evidence depth',
        weight: w.evidenceDepth,
        earned: 0,
        available: false,
        detail: 'Unavailable — posting text missing (not scored)',
      });
      rationaleParts.push('Unavailable — posting text missing');
    }

    compatibilityBreakdown.push({
      key: 'locationMatch',
      label: 'Location / remote alignment',
      weight: w.locationMatch,
      earned: locationAligned === true ? w.locationMatch : 0,
      available: locationAligned !== null,
      detail:
        locationAligned === true
          ? /\bremote\b/i.test(locationRaw)
            ? 'Remote role'
            : `Matches profile location (${locationRaw})`
          : locationAligned === false
          ? `Differs from profile location (${locationRaw})`
          : 'Unknown — location not specified',
    });
    if (locationAligned === true) {
      rationaleParts.push(/\bremote\b/i.test(locationRaw) ? 'Remote role' : 'Matches profile location');
    } else if (locationAligned === false) {
      rationaleParts.push(`Location differs (${locationRaw})`);
    }

    compatibilityBreakdown.push({
      key: 'careerRoute',
      label: 'Career Plan route alignment',
      weight: w.careerRoute,
      earned: hasCareerPlanRoute ? w.careerRoute : 0,
      available: true,
      detail: hasCareerPlanRoute
        ? `Assigned to ${linkedApp?.careerRouteName || 'Career Plan route'}`
        : 'Not yet assigned to a Career Plan route',
    });
    if (hasCareerPlanRoute) {
      rationaleParts.push('Assigned to Career Plan route');
    }

    compatibilityBreakdown.push({
      key: 'interviewActivity',
      label: 'Interview workspace activity',
      weight: w.interviewActivity,
      earned: hasInterviewSession ? w.interviewActivity : 0,
      available: true,
      detail: hasInterviewSession ? 'Linked Interview Workspace session' : 'No interview session linked',
    });
    if (hasInterviewSession) {
      rationaleParts.push('Active Interview Workspace session');
    }

    compatibilityBreakdown.push({
      key: 'packageProgress',
      label: 'Application package saved',
      weight: w.packageProgress,
      earned: hasSavedPackage ? w.packageProgress : 0,
      available: true,
      detail: hasSavedPackage ? 'Manual-only draft package saved' : 'No package drafted yet',
    });
    if (hasSavedPackage) {
      rationaleParts.push('Draft package saved');
    }

    const rankScore = compatibilityBreakdown.reduce((sum, f) => sum + f.earned, 0);

    let readinessState: AnalyzedOpportunity['readinessState'];
    if (hasSavedPackage) {
      readinessState = 'package-drafted';
    } else if (!hasPostingText) {
      readinessState = 'missing-posting-text';
    } else if (
      extractedRequirements.length > 0 &&
      matchedSkills.length < Math.ceil(extractedRequirements.length * 0.5)
    ) {
      readinessState = 'needs-gap-review';
    } else {
      readinessState = 'ready-to-prepare';
    }

    return {
      id: opp.id,
      dedupeKey: opp.dedupeKey,
      title: opp.title,
      company: opp.company,
      location: locationRaw || 'Unspecified',
      status: opp.status || 'saved',
      url: urlRaw,
      sourceKeys: [...opp.sourceKeys],
      hasPostingText,
      extractedRequirements,
      matchedSkills,
      missingRequirements,
      locationAligned,
      hasInterviewSession,
      hasCareerPlanRoute,
      hasSavedPackage,
      rankIndex: 0,
      rankRationale: rationaleParts.join(' · '),
      rankScore,
      readinessState,
      description: postingText,
      workMode,
      salaryText,
      requiredSignals,
      preferredSignals,
      compatibilityStatus,
      compatibilityBreakdown,
      linkedApplicationId: linkedApp?.id,
      interviewSessionId: linkedApp?.interviewSessionId,
      careerRouteId: linkedApp?.careerRouteId,
      careerRouteName: linkedApp?.careerRouteName,
      followUpBucket: followUp?.bucket,
      daysSinceActivity: followUp?.daysSinceActivity ?? null,
    };
  });

  analyzed.sort(
    (a, b) =>
      b.rankScore - a.rankScore ||
      Number(b.hasPostingText) - Number(a.hasPostingText) ||
      a.company.localeCompare(b.company) ||
      a.title.localeCompare(b.title)
  );
  analyzed.forEach((item, idx) => {
    item.rankIndex = idx + 1;
  });

  return {
    generatedAt: graph.capturedAt,
    totalUniqueOpportunities: analyzed.length,
    duplicateEntryCount: graph.opportunities.duplicateEntryCount,
    fragmentedKeyCount: graph.opportunities.fragmentedKeyCount,
    duplicateClusters: graph.opportunities.duplicateClusters.map((c) => ({
      ...c,
      sourceKeys: [...c.sourceKeys],
    })),
    withPostingTextCount: analyzed.filter((o) => o.hasPostingText).length,
    rankedOpportunities: analyzed,
    statusIntelligence,
    activePrefs,
    availableRoutes: routes.map((r) => ({ id: r.id, name: r.name })),
  };
}
