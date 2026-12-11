/**
 * P3-05 to P3-08 — Strictly read-only Job Search Command Center helpers
 * (Handshake Challenge #26): manual / pasted-text / JSON job import parsing,
 * required vs. preferred signal extraction strictly from saved text, and
 * Applications Rail status & follow-up recommendation intelligence.
 *
 * Unknown or unavailable posting fields remain explicitly unknown.
 * Zero fabricated listings or compatibility scores.
 */
import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  DEFAULT_JOB_RANKING_WEIGHTS,
  DEFAULT_PROPOSAL_TTL_MS,
  type ApplicationFollowUpItem,
  type ApplicationPrepPackage,
  type ApplicationStatusIntelligence,
  type FollowUpBucket,
  type JobImportValidationResult,
  type JobSearchPreferences,
  type NormalizedApplicationRecord,
  type NormalizedOpportunityRecord,
  type ParsedJobImportRow,
  type ProposalDraft,
} from '../types';

const PRIMARY_SAVED_JOBS_KEY = 'career_engine_saved_jobs_v1';
const CAREER_PLAN_JOB_ROUTES_KEY = 'career_engine_career_plan_job_routes_v1';
const JOB_PREFS_KEY = 'career_engine_core_job_prefs_v1';

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED_STATUS_RE = /\b(reject|rejected|declined|withdrawn|archived|closed|ghosted|not selected|hired|accepted)\b/i;
const INTERVIEW_STATUS_RE = /\b(interview|interviewing|phone screen|screen|onsite|final round|technical round|assessment)\b/i;
const OFFER_STATUS_RE = /\b(offer|negotiating)\b/i;

const SALARY_RE = /(\$\s?\d{2,3}(?:,\d{3})+(?:\s*[-–to]+\s*\$?\s?\d{2,3}(?:,\d{3})+)?(?:\s*(?:\/yr|\/year|per year|annually|k))?|\$\s?\d{2,3}(?:\.\d{2})?\s*[-–to]+\s*\$?\s?\d{2,3}(?:\.\d{2})?\s*(?:\/hr|\/hour|per hour|hourly)|\$\s?\d{2,3}(?:\.\d{2})?\s*(?:\/hr|\/hour|per hour|hourly)|\$\s?\d{2,3}k\s*[-–to]+\s*\$?\s?\d{2,3}k)/i;
const URL_RE = /https?:\/\/[^\s)>"']+/i;
const CITY_STATE_RE = /\b([A-Z][a-zA-Z .'-]{2,28},\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC))\b/;

export function detectWorkMode(text: string): 'remote' | 'hybrid' | 'onsite' | 'unknown' {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return 'unknown';
  if (/\bhybrid\b/.test(lower)) return 'hybrid';
  if (/\b(fully remote|100% remote|remote[- ]only|remote position|remote role|work from home|\bremote\b)\b/.test(lower)) {
    return 'remote';
  }
  if (/\b(on[- ]site|onsite|in[- ]person|in[- ]office)\b/.test(lower)) return 'onsite';
  return 'unknown';
}

export function extractLiteralSalary(text: string): string | null {
  const m = (text || '').match(SALARY_RE);
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

function normKey(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findDuplicateWarning(
  row: { title: string; company: string; url: string },
  existing: readonly NormalizedOpportunityRecord[]
): string | undefined {
  const url = row.url.trim().toLowerCase().replace(/\/+$/, '');
  const tc = `${normKey(row.company)}::${normKey(row.title)}`;
  const match = existing.find((e) => {
    const eu = e.url.trim().toLowerCase().replace(/\/+$/, '');
    if (url && eu && url === eu) return true;
    return `${normKey(e.company)}::${normKey(e.title)}` === tc;
  });
  return match
    ? `Matches existing saved opportunity "${match.title} @ ${match.company}" — approving will merge and keep the longer description.`
    : undefined;
}

function collectUnknownFields(row: {
  location: string;
  workMode: string;
  salaryText: string | null;
  url: string;
  description: string;
}): string[] {
  const out: string[] = [];
  if (!row.location.trim() || row.location === 'Unknown') out.push('Location');
  if (row.workMode === 'unknown') out.push('Work mode');
  if (!row.salaryText) out.push('Compensation');
  if (!row.url.trim()) out.push('Posting URL');
  if (row.description.trim().length < 20) out.push('Posting text');
  return out;
}

/**
 * Deterministically parses pasted plain-text job postings.
 * Never fabricates missing company, title, location, work mode, or pay fields.
 */
export function parsePastedJobPosting(
  rawText: string,
  existing: readonly NormalizedOpportunityRecord[] = []
): ParsedJobImportRow {
  const clean = (rawText || '').trim();
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const readLabeled = (re: RegExp): string => {
    for (const line of lines.slice(0, 20)) {
      const m = line.match(re);
      if (m && m[1]?.trim()) return m[1].trim();
    }
    return '';
  };

  let title = readLabeled(/^(?:job\s*title|title|role|position)\s*:\s*(.+)$/i);
  let company = readLabeled(/^(?:company|employer|organization)\s*:\s*(.+)$/i);
  let location = readLabeled(/^(?:location|city|workplace)\s*:\s*(.+)$/i);
  const url = readLabeled(/^(?:url|link|apply\s*url)\s*:\s*(https?:\/\/\S+)$/i) || (clean.match(URL_RE)?.[0] || '');

  if (!title && lines[0]) {
    const atMatch = lines[0].match(/^(.{3,80}?)\s+(?:at|@|\||—|-)\s+(.{2,60})$/i);
    if (atMatch) {
      title = atMatch[1].trim();
      if (!company) company = atMatch[2].trim();
    } else if (lines[0].length <= 90 && !URL_RE.test(lines[0])) {
      title = lines[0];
    }
  }
  if (!company && lines[1] && lines[1].length <= 65 && !/^(location|salary|pay|about|summary|description|responsibilities|requirements|http)/i.test(lines[1])) {
    company = lines[1].split(/[|•]/)[0].trim();
  }
  if (!location) {
    const cityMatch = clean.slice(0, 800).match(CITY_STATE_RE);
    if (cityMatch) {
      location = cityMatch[1];
    } else if (/\bremote\b/i.test(clean.slice(0, 400))) {
      location = 'Remote';
    }
  }

  const workMode = detectWorkMode(`${location} ${clean.slice(0, 1200)}`);
  const salaryText = extractLiteralSalary(clean);
  const resolvedLocation = location || 'Unknown';

  const row: ParsedJobImportRow = {
    title: title || '',
    company: company || '',
    location: resolvedLocation,
    workMode,
    salaryText,
    url,
    status: 'Saved',
    description: clean,
    sourceMode: 'paste',
    unknownFields: collectUnknownFields({
      location: resolvedLocation,
      workMode,
      salaryText,
      url,
      description: clean,
    }),
  };
  if (row.title && row.company) {
    row.duplicateWarning = findDuplicateWarning(row, existing);
  }
  return row;
}

export function buildManualJobImportRow(
  input: {
    title: string;
    company: string;
    location?: string;
    workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
    salaryText?: string;
    url?: string;
    status?: string;
    description?: string;
  },
  existing: readonly NormalizedOpportunityRecord[] = []
): { row?: ParsedJobImportRow; error?: string } {
  const title = (input.title || '').trim();
  const company = (input.company || '').trim();
  if (!title || !company) {
    return { error: 'Both job title and company name are required.' };
  }
  const description = (input.description || '').trim();
  const location = (input.location || '').trim() || 'Unknown';
  const workMode =
    input.workMode && input.workMode !== 'unknown'
      ? input.workMode
      : detectWorkMode(`${location} ${description.slice(0, 600)}`);
  const salaryText = (input.salaryText || '').trim() || extractLiteralSalary(description);
  const url = (input.url || '').trim();
  if (url && !/^https?:\/\//i.test(url)) {
    return { error: 'Posting URL must begin with http:// or https://.' };
  }
  const row: ParsedJobImportRow = {
    title,
    company,
    location,
    workMode,
    salaryText,
    url,
    status: (input.status || 'Saved').trim() || 'Saved',
    description,
    sourceMode: 'manual',
    unknownFields: collectUnknownFields({ location, workMode, salaryText, url, description }),
  };
  row.duplicateWarning = findDuplicateWarning(row, existing);
  return { row };
}

/**
 * Validates JSON input containing a job object, array of jobs, or `{ jobs: [...] }`.
 */
export function parseJsonJobImport(
  jsonText: string,
  existing: readonly NormalizedOpportunityRecord[] = []
): JobImportValidationResult {
  const rawText = (jsonText || '').trim();
  if (!rawText) {
    return { validRows: [], errors: ['Paste a JSON object or array of job listings to validate.'] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      validRows: [],
      errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : 'could not parse input'}.`],
    };
  }
  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).jobs)
    ? ((parsed as Record<string, unknown>).jobs as unknown[])
    : parsed && typeof parsed === 'object'
    ? [parsed]
    : [];

  if (list.length === 0) {
    return { validRows: [], errors: ['JSON payload did not contain any job listing objects.'] };
  }
  if (list.length > 50) {
    return { validRows: [], errors: ['Import batch is capped at 50 job listings per approval.'] };
  }

  const validRows: ParsedJobImportRow[] = [];
  const errors: string[] = [];
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  list.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`Row ${idx + 1}: expected a JSON object.`);
      return;
    }
    const r = entry as Record<string, unknown>;
    const title = str(r.title) || str(r.jobTitle) || str(r.position) || str(r.role);
    const company = str(r.company) || str(r.companyName) || str(r.organization);
    if (!title || !company) {
      errors.push(`Row ${idx + 1}: missing required "title" or "company".`);
      return;
    }
    const url = str(r.url) || str(r.applyUrl) || str(r.link);
    if (url && !/^https?:\/\//i.test(url)) {
      errors.push(`Row ${idx + 1} (${title}): URL must start with http:// or https://.`);
      return;
    }
    const description =
      str(r.description) || str(r.jobDescription) || str(r.posting) || str(r.summary);
    const location = str(r.location) || str(r.jobLocation) || 'Unknown';
    const rawMode = str(r.workMode).toLowerCase();
    const workMode: ParsedJobImportRow['workMode'] =
      rawMode === 'remote' || rawMode === 'hybrid' || rawMode === 'onsite'
        ? rawMode
        : detectWorkMode(`${location} ${description.slice(0, 600)}`);
    const salaryText = str(r.salary) || str(r.compensation) || extractLiteralSalary(description);

    const row: ParsedJobImportRow = {
      title,
      company,
      location,
      workMode,
      salaryText: salaryText || null,
      url,
      status: str(r.status) || 'Saved',
      description,
      sourceMode: 'json',
      unknownFields: collectUnknownFields({ location, workMode, salaryText: salaryText || null, url, description }),
    };
    row.duplicateWarning = findDuplicateWarning(row, existing);
    validRows.push(row);
  });

  return { validRows, errors };
}

/**
 * Separates extracted posting statements into explicit required vs. preferred signals
 * strictly based on section headers or line wording inside saved posting text.
 */
export function splitRequiredAndPreferredSignals(
  postingText: string,
  extractedRequirements: readonly string[]
): { requiredSignals: string[]; preferredSignals: string[] } {
  const raw = (postingText || '').trim();
  if (!raw || extractedRequirements.length === 0) {
    return { requiredSignals: [], preferredSignals: [] };
  }
  const preferredSectionMatch = raw.match(
    /(?:preferred qualifications|nice to have|bonus points?|desired skills?|plus if you have)([\s\S]{0,1200})/i
  );
  const preferredZone = (preferredSectionMatch?.[1] || '').toLowerCase();

  const requiredSignals: string[] = [];
  const preferredSignals: string[] = [];
  for (const req of extractedRequirements) {
    const lower = req.toLowerCase();
    const isLinePreferred = /\b(preferred|nice to have|plus|bonus|desired|optional)\b/i.test(lower);
    const inPrefZone = Boolean(preferredZone && preferredZone.includes(lower));
    if (isLinePreferred || inPrefZone) {
      preferredSignals.push(req);
    } else {
      requiredSignals.push(req);
    }
  }
  return { requiredSignals, preferredSignals };
}

function buildManualFollowUpTemplate(app: NormalizedApplicationRecord, bucket: FollowUpBucket): string {
  const role = app.role || 'the role';
  const company = app.company || 'your team';
  if (INTERVIEW_STATUS_RE.test(app.status)) {
    return [
      `Subject: Following up — ${role} interview`,
      '',
      `Hello ${company} Hiring Team,`,
      '',
      `Thank you again for taking the time to speak about the ${role} position. I remain interested in the role and wanted to share a brief manual check-in in case any additional work samples or context would be helpful as you finalize next steps.`,
      '',
      'Best regards,',
      '[Your Name]',
    ].join('\n');
  }
  const opener =
    bucket === 'overdue'
      ? `I am checking in briefly on my application for the ${role} position submitted earlier.`
      : `I hope your week is going well. I wanted to follow up briefly on my application for the ${role} position.`;
  return [
    `Subject: Application follow-up — ${role}`,
    '',
    `Hello ${company} Hiring Team,`,
    '',
    `${opener} I remain enthusiastic about contributing to ${company} and would be glad to answer any questions or share relevant portfolio examples.`,
    '',
    'Best regards,',
    '[Your Name]',
  ].join('\n');
}

export function analyzeApplicationStatusIntelligence(
  applications: readonly NormalizedApplicationRecord[],
  prefs?: JobSearchPreferences | null,
  savedPackages: readonly ApplicationPrepPackage[] = [],
  nowMs = Date.now()
): ApplicationStatusIntelligence {
  const thresholds = prefs?.thresholds || DEFAULT_FOLLOW_UP_THRESHOLDS;
  const pkgSet = new Set(
    savedPackages.map((p) => `${p.company.toLowerCase().trim()}::${p.roleTitle.toLowerCase().trim()}`)
  );
  const byStatusCounts: Record<string, number> = {};

  const items: ApplicationFollowUpItem[] = applications.map((app) => {
    const statusLabel = app.status || 'Tracked';
    byStatusCounts[statusLabel] = (byStatusCounts[statusLabel] || 0) + 1;
    const isClosed = CLOSED_STATUS_RE.test(statusLabel);
    const isInterview = INTERVIEW_STATUS_RE.test(statusLabel);
    const isOffer = OFFER_STATUS_RE.test(statusLabel);
    const hasSavedPackage = pkgSet.has(
      `${app.company.toLowerCase().trim()}::${app.role.toLowerCase().trim()}`
    );

    let referenceDate: string | null = null;
    let referenceDateLabel = 'Date unknown';
    if (isInterview && app.interviewAt) {
      referenceDate = app.interviewAt;
      referenceDateLabel = 'Interview date';
    } else if (app.updatedAt) {
      referenceDate = app.updatedAt;
      referenceDateLabel = 'Last updated';
    } else if (app.appliedAt) {
      referenceDate = app.appliedAt;
      referenceDateLabel = 'Applied date';
    }

    const parsedMs = referenceDate ? Date.parse(referenceDate) : Number.NaN;
    const daysSinceActivity = Number.isFinite(parsedMs)
      ? Math.max(0, Math.floor((nowMs - parsedMs) / DAY_MS))
      : null;

    const initialThreshold = isInterview
      ? thresholds.postInterviewDays
      : thresholds.initialFollowUpDays;
    const overdueThreshold = isInterview
      ? Math.max(thresholds.postInterviewDays + 4, thresholds.initialFollowUpDays)
      : thresholds.overdueFollowUpDays;

    let bucket: FollowUpBucket;
    let recommendation: string;
    if (isClosed) {
      bucket = 'closed';
      recommendation = 'Terminal status — no follow-up needed.';
    } else if (isOffer) {
      bucket = 'active';
      recommendation = 'Active offer stage — review compensation, start timeline, and Career Plan fit manually.';
    } else if (daysSinceActivity === null) {
      bucket = 'date-unknown';
      recommendation = 'No applied or update timestamp stored on this record. Add a date in Applications Rail so follow-up cadence stays accurate.';
    } else if (daysSinceActivity >= overdueThreshold) {
      bucket = 'overdue';
      recommendation = isInterview
        ? `${daysSinceActivity}d since interview (threshold ${overdueThreshold}d). Consider a polite manual status check-in.`
        : `${daysSinceActivity}d with no recorded update (threshold ${overdueThreshold}d). Send one final manual follow-up or archive as stale.`;
    } else if (daysSinceActivity >= initialThreshold) {
      bucket = 'due-soon';
      recommendation = isInterview
        ? `${daysSinceActivity}d since interview (window ${initialThreshold}d). Send a brief manual thank-you or follow-up note if not yet sent.`
        : `${daysSinceActivity}d since last activity (window ${initialThreshold}d). Good timing for a concise manual check-in.`;
    } else {
      bucket = 'active';
      const remaining = initialThreshold - daysSinceActivity;
      recommendation = `Recent activity (${daysSinceActivity}d ago). Next manual follow-up window opens in ~${remaining}d.`;
    }

    return {
      applicationId: app.id,
      company: app.company,
      role: app.role,
      status: statusLabel,
      stageGroup: app.stageGroup || statusLabel,
      source: app.source,
      referenceDate,
      referenceDateLabel,
      daysSinceActivity,
      thresholdDays: initialThreshold,
      bucket,
      recommendation,
      manualDraftTemplate: buildManualFollowUpTemplate(app, bucket),
      hasSavedPackage,
      hasInterviewSession: app.hasInterviewSession,
    };
  });

  const bucketRank: Record<FollowUpBucket, number> = {
    overdue: 0,
    'due-soon': 1,
    'date-unknown': 2,
    active: 3,
    closed: 4,
  };
  items.sort(
    (a, b) =>
      bucketRank[a.bucket] - bucketRank[b.bucket] ||
      (b.daysSinceActivity ?? -1) - (a.daysSinceActivity ?? -1) ||
      a.company.localeCompare(b.company)
  );

  return {
    evaluatedAt: new Date(nowMs).toISOString(),
    totalTracked: items.length,
    byStatusCounts,
    overdueCount: items.filter((i) => i.bucket === 'overdue').length,
    dueSoonCount: items.filter((i) => i.bucket === 'due-soon').length,
    activeCount: items.filter((i) => i.bucket === 'active').length,
    dateUnknownCount: items.filter((i) => i.bucket === 'date-unknown').length,
    closedCount: items.filter((i) => i.bucket === 'closed').length,
    items,
  };
}

// --- Read-only ProposalDraft builders ---

export function buildImportJobsProposal(rows: ParsedJobImportRow[]): ProposalDraft | null {
  if (rows.length === 0) return null;
  const label =
    rows.length === 1
      ? `Import saved job: ${rows[0].title} @ ${rows[0].company}`
      : `Import ${rows.length} job opportunities (${rows[0].sourceMode})`;
  return {
    fingerprint: `import-jobs:${rows.map((r) => `${normKey(r.company)}:${normKey(r.title)}`).sort().join('|').slice(0, 120)}`,
    title: label,
    rationale: `Adds or merges ${rows.length} validated job posting(s) into ${PRIMARY_SAVED_JOBS_KEY}. Missing attributes stay explicitly unknown; no external requests or fabrication occurred.`,
    originAgent: 'opportunity-agent',
    domain: 'opportunities',
    actionType: 'import-job-opportunities',
    riskTier: 'low',
    reversible: true,
    targetKeys: [PRIMARY_SAVED_JOBS_KEY],
    diff: rows.slice(0, 8).map((r) => ({
      field: `${r.title} @ ${r.company}`,
      before: r.duplicateWarning ? 'Existing saved entry (will merge)' : 'Not saved locally',
      after: `${r.location} · ${r.workMode} · ${r.description.length >= 20 ? `${r.description.length} chars posting text` : 'posting text unavailable'}`,
    })),
    payload: { rows },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildEnrichOpportunityProposal(input: {
  opportunityId: string;
  title: string;
  company: string;
  location?: string;
  url?: string;
  description: string;
}): ProposalDraft | null {
  const clean = input.description.trim();
  if (clean.length < 20) return null;
  const salaryText = extractLiteralSalary(clean);
  const workMode = detectWorkMode(`${input.location || ''} ${clean.slice(0, 800)}`);
  return {
    fingerprint: `enrich-job:${input.opportunityId}:${clean.length}`,
    title: `Attach posting text: ${input.title} @ ${input.company}`,
    rationale: 'Stores pasted employer job posting text inside the primary saved-jobs key so deterministic requirement matching can evaluate verified skills.',
    originAgent: 'opportunity-agent',
    domain: 'opportunities',
    actionType: 'enrich-opportunity-posting',
    riskTier: 'low',
    reversible: true,
    targetKeys: [PRIMARY_SAVED_JOBS_KEY],
    diff: [
      { field: 'Opportunity', before: 'Missing or partial posting text', after: `${input.title} @ ${input.company}` },
      { field: 'Posting text', before: 'Unavailable', after: `${clean.length} characters pasted` },
      ...(salaryText ? [{ field: 'Literal compensation detected', before: 'Unknown', after: salaryText }] : []),
    ],
    payload: {
      enrichment: {
        opportunityId: input.opportunityId,
        title: input.title,
        company: input.company,
        location: input.location || '',
        url: input.url || '',
        description: clean,
        salaryText,
        workMode,
      },
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildAssignCareerRouteProposal(input: {
  jobId: string;
  title: string;
  company: string;
  routeId: string;
  routeName: string;
  source?: string;
}): ProposalDraft {
  return {
    fingerprint: `assign-route:${input.jobId}:${input.routeId}`,
    title: `Assign route "${input.routeName}" to ${input.title} @ ${input.company}`,
    rationale: 'Records this opportunity inside the Career Plan job-route mapping key without overwriting existing route assignments.',
    originAgent: 'opportunity-agent',
    domain: 'careerPlans',
    actionType: 'assign-job-career-route',
    riskTier: 'low',
    reversible: true,
    targetKeys: [CAREER_PLAN_JOB_ROUTES_KEY],
    diff: [
      { field: 'Opportunity', before: `${input.title} @ ${input.company}`, after: `${input.title} @ ${input.company}` },
      { field: 'Career Plan route', before: 'Unassigned / existing list', after: input.routeName },
    ],
    payload: { assignment: input },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildSaveJobPrefsProposal(
  current: JobSearchPreferences,
  next: JobSearchPreferences
): ProposalDraft {
  const dw = DEFAULT_JOB_RANKING_WEIGHTS;
  const wSum = Object.values(next.weights).reduce((a, b) => a + b, 0) || Object.values(dw).reduce((a, b) => a + b, 0);
  return {
    fingerprint: `save-job-prefs:${JSON.stringify(next.weights)}:${JSON.stringify(next.thresholds)}`,
    title: 'Save Job Command Center ranking weights & follow-up thresholds',
    rationale: 'Persists configurable additive compatibility weights and application follow-up day thresholds inside the schema-versioned preferences store.',
    originAgent: 'opportunity-agent',
    domain: 'opportunities',
    actionType: 'save-job-search-prefs',
    riskTier: 'low',
    reversible: true,
    targetKeys: [JOB_PREFS_KEY],
    diff: [
      {
        field: 'Follow-up cadence',
        before: `${current.thresholds.initialFollowUpDays}d due / ${current.thresholds.overdueFollowUpDays}d overdue / ${current.thresholds.postInterviewDays}d post-interview`,
        after: `${next.thresholds.initialFollowUpDays}d due / ${next.thresholds.overdueFollowUpDays}d overdue / ${next.thresholds.postInterviewDays}d post-interview`,
      },
      {
        field: 'Ranking weight points',
        before: `Skill ${current.weights.skillOverlap}, Evidence ${current.weights.evidenceDepth}, Location ${current.weights.locationMatch}, Route ${current.weights.careerRoute}, Interview ${current.weights.interviewActivity}, Package ${current.weights.packageProgress}`,
        after: `Skill ${next.weights.skillOverlap}, Evidence ${next.weights.evidenceDepth}, Location ${next.weights.locationMatch}, Route ${next.weights.careerRoute}, Interview ${next.weights.interviewActivity}, Package ${next.weights.packageProgress} (sum ${wSum})`,
      },
    ],
    payload: { prefs: next },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}
