/**
 * P2-08 — Professional Identity Intelligence (Handshake Challenge #42 Foundation).
 *
 * Strictly read-only analyzer over the frozen canonical career graph.
 * Inspects identity completeness, employment timeline consistency, qualification-
 * to-evidence mapping, resume versions from Career Doc (no competing resume
 * editor), missing information checklist, and canonical-vs-legacy sync drift.
 */
import type {
  AnalyzedOpportunity,
  EvidenceLinkRecord,
  IdentityIntelligenceReport,
  NormalizedEmploymentRecord,
  QualificationEvidenceRow,
  ReadOnlyCareerGraph,
  TimelineIssue,
} from '../types';
import { analyzeResumeQuality } from './identityVersioning';

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function parseFlexibleMonthIndex(raw: string, treatPresentAsNow: boolean): number | null {
  const value = (raw || '').trim();
  if (!value) return null;
  if (/^(present|current|now|ongoing|today)$/i.test(value)) {
    if (!treatPresentAsNow) return null;
    const now = new Date();
    return now.getUTCFullYear() * 12 + now.getUTCMonth();
  }
  const isoMatch = value.match(/^(\d{4})(?:[-/](\d{1,2}))?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = isoMatch[2] ? Math.min(12, Math.max(1, Number(isoMatch[2]))) - 1 : 0;
    if (year >= 1950 && year <= 2100) return year * 12 + month;
  }
  const namedMatch = value.match(/^([a-zA-Z]+)\.?\s+(\d{4})$/);
  if (namedMatch) {
    const m = MONTH_MAP[namedMatch[1].toLowerCase()];
    const year = Number(namedMatch[2]);
    if (typeof m === 'number' && year >= 1950 && year <= 2100) {
      return year * 12 + m;
    }
  }
  const monthSlashYear = value.match(/^(\d{1,2})\/(\d{4})$/);
  if (monthSlashYear) {
    const month = Math.min(12, Math.max(1, Number(monthSlashYear[1]))) - 1;
    const year = Number(monthSlashYear[2]);
    if (year >= 1950 && year <= 2100) return year * 12 + month;
  }
  return null;
}

function roleLabel(role: NormalizedEmploymentRecord): string {
  return `${role.title || 'Untitled role'} @ ${role.company || 'Unknown employer'}`;
}

function formatMonthsSpan(months: number): string {
  if (months < 12) return `${months} month${months === 1 ? '' : 's'}`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem === 0
    ? `${years} year${years === 1 ? '' : 's'}`
    : `${years}y ${rem}m`;
}

function analyzeTimeline(roles: readonly NormalizedEmploymentRecord[]): TimelineIssue[] {
  const issues: TimelineIssue[] = [];
  const parsedRanges: Array<{
    role: NormalizedEmploymentRecord;
    label: string;
    start: number;
    end: number;
  }> = [];

  const nowIdx = new Date().getUTCFullYear() * 12 + new Date().getUTCMonth();

  for (const role of roles) {
    const label = roleLabel(role);
    const start = parseFlexibleMonthIndex(role.startDate, false);
    if (start === null) {
      issues.push({
        id: `tl-missing-${role.id}`,
        kind: 'missing-start-date',
        severity: 'medium',
        roleLabel: label,
        detail: role.startDate
          ? `Start date "${role.startDate}" could not be parsed (expected YYYY-MM or Mon YYYY).`
          : 'No start date recorded in canonical employment history.',
      });
      continue;
    }
    const endRaw = role.endDate?.trim() || 'Present';
    const parsedEnd = parseFlexibleMonthIndex(endRaw, true);
    const end = parsedEnd === null ? nowIdx : parsedEnd;
    if (end < start) {
      issues.push({
        id: `tl-reversed-${role.id}`,
        kind: 'reversed-range',
        severity: 'high',
        roleLabel: label,
        detail: `End date (${role.endDate}) precedes start date (${role.startDate}).`,
      });
      continue;
    }
    parsedRanges.push({ role, label, start, end });
  }

  parsedRanges.sort((a, b) => a.start - b.start || a.end - b.end);

  for (let i = 1; i < parsedRanges.length; i += 1) {
    const prev = parsedRanges[i - 1];
    const curr = parsedRanges[i];
    if (curr.start < prev.end) {
      const overlapMonths = Math.min(prev.end, curr.end) - curr.start;
      if (overlapMonths >= 2) {
        issues.push({
          id: `tl-overlap-${prev.role.id}-${curr.role.id}`,
          kind: 'overlap',
          severity: 'info',
          roleLabel: `${prev.label} / ${curr.label}`,
          detail: `Dates overlap by ~${formatMonthsSpan(overlapMonths)}. Confirm concurrent work, contract overlap, or adjust month dates if unintentional.`,
        });
      }
    } else if (curr.start - prev.end > 4) {
      const gapMonths = curr.start - prev.end;
      issues.push({
        id: `tl-gap-${prev.role.id}-${curr.role.id}`,
        kind: 'gap',
        severity: 'info',
        roleLabel: `${prev.label} -> ${curr.label}`,
        detail: `~${formatMonthsSpan(gapMonths)} gap between recorded end date (${prev.role.endDate || 'Present'}) and next start date (${curr.role.startDate}).`,
      });
    }
  }

  return issues;
}

export function analyzeProfessionalIdentity(
  graph: Readonly<ReadOnlyCareerGraph>,
  options?: {
    evidenceLinks?: readonly EvidenceLinkRecord[];
    snapshotCount?: number;
    targetOpportunity?: AnalyzedOpportunity | null;
  }
): IdentityIntelligenceReport {
  const { identity, employment, skills, resumes, careerPlans, syncComparison } = graph;
  const evidenceLinks = options?.evidenceLinks || [];
  const fieldChecks: Array<[string, string]> = [
    ['Full name', identity.fullName],
    ['Headline / target title', identity.headline],
    ['Location', identity.location],
    ['Email', identity.email],
    ['Phone', identity.phone],
    ['Summary / bio', identity.bio],
  ];
  const missingFields = fieldChecks.filter(([, val]) => !val || !val.trim()).map(([label]) => label);
  const filled = fieldChecks.length - missingFields.length;

  const roles = employment.canonicalRoles;
  const rolesWithBullets = roles.filter((r) => r.bullets.length > 0).length;
  const timelineIssues = analyzeTimeline(roles);

  // Build searchable evidence buckets from real stored bullets, resumes, and portfolio items
  const roleEvidenceEntries = roles.map((r) => ({
    label: `Role: ${roleLabel(r)}`,
    haystack: `${r.title} ${r.company} ${r.bullets.join(' ')}`.toLowerCase(),
  }));
  const resumeEvidenceEntries = resumes.items.map((r) => ({
    label: `Resume: ${r.title}`,
    haystack: `${r.title} ${r.targetRole || ''}`.toLowerCase(),
  }));
  const portfolioEvidenceEntries = resumes.portfolioItems.map((p) => ({
    label: `Portfolio: ${p.title}`,
    haystack: `${p.title} ${p.summary}`.toLowerCase(),
  }));
  const allEvidence = [
    ...roleEvidenceEntries,
    ...portfolioEvidenceEntries,
    ...resumeEvidenceEntries,
  ];

  const qualificationMapping: QualificationEvidenceRow[] = skills.items.slice(0, 60).map((sk) => {
    const token = sk.normalized.trim();
    const matches: string[] = [];
    if (token.length >= 2) {
      for (const entry of allEvidence) {
        if (entry.haystack.includes(token)) {
          matches.push(entry.label);
          if (matches.length >= 3) break;
        }
      }
    }
    const explicitMatches = evidenceLinks
      .filter(
        (lnk) =>
          lnk.fromKind === 'skill' &&
          (lnk.fromLabel.trim().toLowerCase() === token || lnk.fromId.trim().toLowerCase() === token)
      )
      .map((lnk) => `Linked ${lnk.toKind}: ${lnk.toLabel}`);
    for (const label of explicitMatches) {
      if (!matches.includes(label)) {
        matches.unshift(label);
      }
    }
    return {
      skillName: sk.name,
      category: sk.category || 'General',
      level: sk.level || 'Recorded',
      sources: [...sk.sources],
      evidencedInResumeOrPortfolio: matches.length > 0,
      evidenceMatches: matches.slice(0, 5),
    };
  });

  const missingInformation: IdentityIntelligenceReport['missingInformation'] = [];
  if (!identity.hasCanonical) {
    missingInformation.push({
      label: 'Create canonical master profile',
      severity: 'high',
      remediation: 'manual',
      detail: 'Open the Profile tab to enter authoritative identity, experience, and skills.',
    });
  }
  for (const field of missingFields) {
    missingInformation.push({
      label: `Missing ${field.toLowerCase()}`,
      severity: field === 'Full name' || field === 'Headline / target title' ? 'high' : 'info',
      remediation: 'manual',
      detail: `Add ${field.toLowerCase()} in the Profile tab for grounded tailoring packages.`,
    });
  }
  if (roles.length === 0) {
    missingInformation.push({
      label: 'No canonical employment roles stored',
      severity: 'high',
      remediation: 'manual',
      detail: 'Add past roles and verified bullets in Profile so Application Prep can cite real experience.',
    });
  } else if (rolesWithBullets < roles.length) {
    missingInformation.push({
      label: `${roles.length - rolesWithBullets} role(s) have zero responsibility bullets`,
      severity: 'medium',
      remediation: 'manual',
      detail: `Roles needing bullets: ${employment.rolesMissingBullets.slice(0, 4).join(', ')}.`,
    });
  }
  if (resumes.items.length === 0) {
    missingInformation.push({
      label: 'No saved resume version detected in Career Doc',
      severity: 'medium',
      remediation: 'manual',
      detail: 'Open Profile / Career Doc to save a baseline resume before preparing tailored drafts.',
    });
  }
  if (syncComparison.legacyDriftCount > 0 || syncComparison.hasSchemaRisk) {
    missingInformation.push({
      label: `${syncComparison.legacyDriftCount} legacy mirror field(s) out of sync`,
      severity: syncComparison.hasSchemaRisk ? 'high' : 'medium',
      remediation: 'proposal',
      detail: 'Queue a canonical-wins field sync proposal below or in Approvals.',
    });
  }
  if (identity.hasCanonical && (identity.compiledStale || syncComparison.compiledDriftCount > 0)) {
    missingInformation.push({
      label: 'Compiled profile context is outdated or missing',
      severity: 'medium',
      remediation: 'proposal',
      detail: 'Queue a compiled profile refresh proposal so downstream tools stay current.',
    });
  }
  if (skills.missingFromCanonical.length > 0 && identity.hasCanonical) {
    missingInformation.push({
      label: `${skills.missingFromCanonical.length} Skills Graph item(s) not mirrored into Profile`,
      severity: 'medium',
      remediation: 'proposal',
      detail: 'Queue the Skills Graph import proposal from Findings.',
    });
  }

  const unevidencedSkillsCount = qualificationMapping.filter(
    (q) => !q.evidencedInResumeOrPortfolio
  ).length;
  if (qualificationMapping.length > 0 && unevidencedSkillsCount > 0) {
    missingInformation.push({
      label: `${unevidencedSkillsCount} of ${qualificationMapping.length} recorded skill(s) lack matching bullet or portfolio evidence`,
      severity: 'info',
      remediation: 'manual',
      detail: 'Reference verified skills inside employment bullets or portfolio descriptions where accurate.',
    });
  }

  let readinessStatus: IdentityIntelligenceReport['readinessStatus'] = 'ready-for-tailoring';
  let readinessSummary = `Canonical profile holds ${filled}/${fieldChecks.length} core fields, ${rolesWithBullets}/${roles.length} documented role(s), and ${resumes.items.length} resume record(s).`;

  const hasHighIssue =
    !identity.hasCanonical ||
    roles.length === 0 ||
    missingFields.includes('Full name') ||
    timelineIssues.some((t) => t.kind === 'reversed-range');

  if (!identity.hasCanonical || (filled <= 2 && roles.length === 0)) {
    readinessStatus = 'needs-setup';
    readinessSummary =
      'Authoritative identity data is incomplete. Populate Profile and at least one role with verified bullets to enable grounded readiness outputs.';
  } else if (
    hasHighIssue ||
    syncComparison.hasSchemaRisk ||
    syncComparison.legacyDriftCount > 0 ||
    identity.compiledStale ||
    rolesWithBullets === 0 ||
    resumes.items.length === 0
  ) {
    readinessStatus = 'needs-attention';
    readinessSummary = `Core profile is present (${filled}/${fieldChecks.length} fields, ${roles.length} role(s)), with ${missingInformation.filter((m) => m.severity !== 'info').length} recommended sync or completeness item(s) open.`;
  }

  const evidencedSkillsCount = qualificationMapping.filter(
    (q) => q.evidencedInResumeOrPortfolio
  ).length;
  const qualityReport = analyzeResumeQuality(
    graph,
    timelineIssues,
    evidenceLinks,
    evidencedSkillsCount,
    options?.targetOpportunity ?? null
  );

  return {
    generatedAt: graph.capturedAt,
    hasCanonicalProfile: identity.hasCanonical,
    identityCompleteness: {
      filled,
      total: fieldChecks.length,
      missingFields,
    },
    roleCount: roles.length,
    rolesWithBullets,
    timelineIssues,
    qualificationMapping,
    resumeVersions: resumes.items.map((r) => ({ ...r })),
    portfolioCount: resumes.canonicalPortfolioCount,
    linkedPlanEvidenceCount: careerPlans.existingEvidenceLinkCount,
    missingInformation,
    syncSummary: {
      legacyDriftCount: syncComparison.legacyDriftCount,
      compiledDriftCount: syncComparison.compiledDriftCount,
      hasSchemaRisk: syncComparison.hasSchemaRisk,
    },
    readinessStatus,
    readinessSummary,
    qualityReport,
    snapshotCount: options?.snapshotCount ?? 0,
    evidenceLinkCount: evidenceLinks.length,
  };
}
