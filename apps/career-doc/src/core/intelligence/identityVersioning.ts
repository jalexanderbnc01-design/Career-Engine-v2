/**
 * P3-01 to P3-04 — Strictly read-only Professional Identity & Resume Versioning
 * intelligence helpers (Handshake Challenge #42).
 *
 * Zero storage write handles. All state mutations are returned as ProposalDraft
 * records for explicit approval via Operations Executor.
 */
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AnalyzedOpportunity,
  type CanonicalIdentityPatch,
  type DiffLine,
  type EvidenceLinkRecord,
  type EvidenceSourceKind,
  type EvidenceTargetKind,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
  type ResumeQualityIssue,
  type ResumeQualityReport,
  type ResumeVersionContent,
  type ResumeVersionDiff,
  type ResumeVersionDiffEntry,
  type ResumeVersionRecord,
  type TimelineIssue,
} from '../types';

const CANONICAL_PROFILE_KEY = 'career_engine_canonical_profile_v1';
const CAREER_DOC_KEY = 'career_engine_workspace_v1';
const RESUME_VERSIONS_KEY = 'career_engine_core_resume_versions_v1';
const EVIDENCE_LINKS_KEY = 'career_engine_core_evidence_links_v1';

const STRONG_ACTION_VERBS = new Set([
  'accelerated', 'achieved', 'administered', 'analyzed', 'architected', 'audited', 'automated',
  'balanced', 'built', 'centralized', 'collaborated', 'compiled', 'completed', 'configured',
  'consolidated', 'constructed', 'converted', 'coordinated', 'created', 'cut', 'decreased',
  'delivered', 'deployed', 'designed', 'developed', 'devised', 'directed', 'documented', 'drafted',
  'drove', 'eliminated', 'enabled', 'engineered', 'enhanced', 'established', 'evaluated', 'executed',
  'expanded', 'expedited', 'fabricated', 'facilitated', 'finalized', 'forecasted', 'formalized',
  'formulated', 'generated', 'guided', 'headed', 'identified', 'implemented', 'improved', 'increased',
  'initiated', 'inspected', 'installed', 'integrated', 'introduced', 'investigated', 'launched', 'led',
  'maintained', 'managed', 'mapped', 'mentored', 'migrated', 'modeled', 'modernized', 'monitored',
  'negotiated', 'operated', 'optimized', 'orchestrated', 'organized', 'outlined', 'overhauled',
  'oversaw', 'partnered', 'performed', 'piloted', 'planned', 'prepared', 'presented', 'prevented',
  'prioritized', 'processed', 'produced', 'programmed', 'projected', 'published', 'rebuilt',
  'reconciled', 'redesigned', 'reduced', 'refactored', 'refined', 'remediated', 'rendered',
  'reorganized', 'repaired', 'replaced', 'reported', 'researched', 'resolved', 'restored',
  'restructured', 'revamped', 'reviewed', 'revised', 'scheduled', 'secured', 'simplified', 'solved',
  'spearheaded', 'standardized', 'streamlined', 'strengthened', 'structured', 'supervised',
  'supported', 'surveyed', 'sustained', 'synthesized', 'tested', 'tracked', 'trained', 'transformed',
  'transitioned', 'troubleshot', 'unified', 'upgraded', 'validated', 'verified', 'wrote',
]);

const WEAK_LEAD_RE = /^(responsible for|duties included|helped|assisted with|worked on|tasked with|participated in|involved in|handled)\b/i;
const METRIC_RE = /(\d+\s*%|\$\s*\d|\b\d+(?:,\d{3})+\b|\b\d+\s*(?:\+|x|k|m|b|hrs?|hours?|days?|weeks?|months?|years?)\b|\b\d+\s+(?:[a-z]+\s+){0,2}(?:projects?|clients?|users?|teams?|sites?|units?|orders?|tickets?|drawings?|sheets?|models?|sq\.?\s*ft)\b)/i;

function preview(val: string, max = 96): string {
  const clean = (val || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function buildResumeContentFromGraph(
  graph: Readonly<ReadOnlyCareerGraph>
): ResumeVersionContent {
  return {
    fullName: graph.identity.fullName || '',
    headline: graph.identity.headline || '',
    location: graph.identity.location || '',
    email: graph.identity.email || '',
    phone: graph.identity.phone || '',
    summary: graph.identity.bio || '',
    skills: graph.skills.items.map((s) => s.name),
    roles: graph.employment.canonicalRoles.map((r) => ({
      id: r.id,
      company: r.company,
      title: r.title,
      location: '',
      startDate: r.startDate,
      endDate: r.endDate,
      bullets: [...r.bullets],
    })),
    education: [],
    certifications: [],
    projects: graph.resumes.portfolioItems.map((p) => ({
      name: p.title,
      url: p.url,
      summary: p.summary,
    })),
  };
}

export function computeResumeContentChecksum(content: ResumeVersionContent): string {
  const str = JSON.stringify(content);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function diffResumeVersions(
  base: ResumeVersionRecord,
  target: ResumeVersionRecord
): ResumeVersionDiff {
  const entries: ResumeVersionDiffEntry[] = [];
  const compareScalar = (
    section: ResumeVersionDiffEntry['section'],
    field: string,
    a: string,
    b: string
  ) => {
    const ca = (a || '').trim();
    const cb = (b || '').trim();
    if (ca === cb) return;
    entries.push({
      section,
      field,
      change: !ca ? 'added' : !cb ? 'removed' : 'changed',
      before: preview(ca),
      after: preview(cb),
    });
  };

  compareScalar('identity', 'Full name', base.content.fullName, target.content.fullName);
  compareScalar('identity', 'Headline', base.content.headline, target.content.headline);
  compareScalar('identity', 'Location', base.content.location, target.content.location);
  compareScalar('identity', 'Email', base.content.email, target.content.email);
  compareScalar('identity', 'Phone', base.content.phone, target.content.phone);
  compareScalar('summary', 'Summary', base.content.summary, target.content.summary);

  const baseSkills = new Map(base.content.skills.map((s) => [s.toLowerCase().trim(), s]));
  const targetSkills = new Map(target.content.skills.map((s) => [s.toLowerCase().trim(), s]));
  for (const [k, label] of targetSkills.entries()) {
    if (!baseSkills.has(k)) {
      entries.push({ section: 'skills', field: 'Skill', change: 'added', before: '(absent)', after: label });
    }
  }
  for (const [k, label] of baseSkills.entries()) {
    if (!targetSkills.has(k)) {
      entries.push({ section: 'skills', field: 'Skill', change: 'removed', before: label, after: '(removed)' });
    }
  }

  const roleKey = (r: { id: string; company: string; title: string }) =>
    `${r.company.toLowerCase().trim()}::${r.title.toLowerCase().trim()}`;
  const baseRoles = new Map(base.content.roles.map((r) => [roleKey(r), r]));
  const targetRoles = new Map(target.content.roles.map((r) => [roleKey(r), r]));

  for (const [rk, tRole] of targetRoles.entries()) {
    const label = `${tRole.title} @ ${tRole.company}`;
    const bRole = baseRoles.get(rk);
    if (!bRole) {
      entries.push({
        section: 'experience',
        field: label,
        change: 'added',
        before: '(role not included)',
        after: `${tRole.bullets.length} bullet(s) (${tRole.startDate || '?'} – ${tRole.endDate || 'Present'})`,
      });
      continue;
    }
    const bDates = `${bRole.startDate || ''} – ${bRole.endDate || ''}`.trim();
    const tDates = `${tRole.startDate || ''} – ${tRole.endDate || ''}`.trim();
    if (bDates !== tDates) {
      entries.push({
        section: 'experience',
        field: `${label} · dates`,
        change: 'changed',
        before: bDates || '(empty)',
        after: tDates || '(empty)',
      });
    }
    const bBullets = new Set(bRole.bullets.map((b) => b.trim()));
    const tBullets = new Set(tRole.bullets.map((b) => b.trim()));
    for (const tb of tBullets) {
      if (tb && !bBullets.has(tb)) {
        entries.push({
          section: 'experience',
          field: `${label} · bullet`,
          change: 'added',
          before: '(absent)',
          after: preview(tb, 120),
        });
      }
    }
    for (const bb of bBullets) {
      if (bb && !tBullets.has(bb)) {
        entries.push({
          section: 'experience',
          field: `${label} · bullet`,
          change: 'removed',
          before: preview(bb, 120),
          after: '(removed)',
        });
      }
    }
  }
  for (const [rk, bRole] of baseRoles.entries()) {
    if (!targetRoles.has(rk)) {
      const label = `${bRole.title} @ ${bRole.company}`;
      entries.push({
        section: 'experience',
        field: label,
        change: 'removed',
        before: `${bRole.bullets.length} bullet(s)`,
        after: '(role omitted)',
      });
    }
  }

  return {
    baseId: base.id,
    baseLabel: `${base.label} (v${base.versionNumber})`,
    targetId: target.id,
    targetLabel: `${target.label} (v${target.versionNumber})`,
    addedCount: entries.filter((e) => e.change === 'added').length,
    removedCount: entries.filter((e) => e.change === 'removed').length,
    changedCount: entries.filter((e) => e.change === 'changed').length,
    entries,
  };
}

export function analyzeResumeQuality(
  graph: Readonly<ReadOnlyCareerGraph>,
  timelineIssues: readonly TimelineIssue[],
  evidenceLinks: readonly EvidenceLinkRecord[] = [],
  evidencedSkillCount?: number,
  targetOpportunity?: AnalyzedOpportunity | null
): ResumeQualityReport {
  const issues: ResumeQualityIssue[] = [];
  const totalChecks = targetOpportunity?.hasPostingText ? 7 : 6;
  let passedChecks = 0;

  // 1. Contact & summary completeness
  const missingCore: string[] = [];
  if (!graph.identity.fullName.trim()) missingCore.push('full name');
  if (!graph.identity.headline.trim()) missingCore.push('headline');
  if (!graph.identity.email.trim()) missingCore.push('email');
  if (!graph.identity.bio.trim()) missingCore.push('summary');
  if (missingCore.length === 0) {
    passedChecks += 1;
  } else {
    issues.push({
      id: 'rq-core-fields',
      category: 'completeness',
      severity: missingCore.includes('full name') || missingCore.includes('email') ? 'high' : 'medium',
      title: `Missing core profile field(s): ${missingCore.join(', ')}`,
      detail: 'Complete header and summary fields are required for tailored resumes, cover letters, and exports.',
      suggestion: 'Fill missing values in Structured Identity below and approve the update.',
    });
  }

  // 2. Employment bullet presence
  const roles = graph.employment.canonicalRoles;
  const emptyRoles = roles.filter((r) => r.bullets.length === 0);
  if (roles.length > 0 && emptyRoles.length === 0) {
    passedChecks += 1;
  } else {
    issues.push({
      id: 'rq-role-bullets',
      category: 'completeness',
      severity: roles.length === 0 ? 'high' : 'medium',
      title:
        roles.length === 0
          ? 'No canonical employment roles recorded'
          : `${emptyRoles.length} of ${roles.length} role(s) have zero bullet points`,
      detail:
        roles.length === 0
          ? 'Application Prep only pulls verbatim bullets from saved employment history.'
          : `Empty role(s): ${emptyRoles.map((r) => `${r.title} @ ${r.company}`).slice(0, 4).join(', ')}.`,
      suggestion: 'Add concise accomplishment bullets inside Profile / Career Doc.',
    });
  }

  // Gather bullets
  const allBullets: Array<{ roleLabel: string; text: string }> = [];
  for (const role of roles) {
    const label = `${role.title || 'Role'} @ ${role.company || 'Employer'}`;
    for (const raw of role.bullets) {
      const text = raw.trim();
      if (text) allBullets.push({ roleLabel: label, text });
    }
  }

  let actionVerbBullets = 0;
  let quantifiedBullets = 0;
  const weakExamples: string[] = [];

  for (const b of allBullets) {
    const firstWord = (b.text.replace(/^[-*•\s]+/, '').split(/[^a-zA-Z]+/)[0] || '').toLowerCase();
    if (WEAK_LEAD_RE.test(b.text)) {
      if (weakExamples.length < 3) weakExamples.push(`"${preview(b.text, 58)}" (${b.roleLabel})`);
    } else if (STRONG_ACTION_VERBS.has(firstWord)) {
      actionVerbBullets += 1;
    }
    if (METRIC_RE.test(b.text)) {
      quantifiedBullets += 1;
    }
  }

  // 3. Action verb openings
  if (allBullets.length > 0 && weakExamples.length === 0 && actionVerbBullets >= Math.ceil(allBullets.length * 0.6)) {
    passedChecks += 1;
  } else if (allBullets.length > 0) {
    issues.push({
      id: 'rq-action-verbs',
      category: 'action-verbs',
      severity: 'info',
      title: `${actionVerbBullets}/${allBullets.length} bullet(s) start with a direct action verb`,
      detail:
        weakExamples.length > 0
          ? `Passive openings detected: ${weakExamples.join('; ')}.`
          : 'Leading bullets with specific outcome verbs improves quick recruiter scan readability.',
      suggestion: 'Revise passive phrasing (e.g., "Responsible for") into specific verbs reflecting actual work done.',
    });
  }

  // 4. Quantification coverage
  const targetQuant = allBullets.length > 0 ? Math.max(1, Math.ceil(allBullets.length * 0.35)) : 1;
  if (allBullets.length > 0 && quantifiedBullets >= targetQuant) {
    passedChecks += 1;
  } else if (allBullets.length > 0) {
    issues.push({
      id: 'rq-quantification',
      category: 'quantification',
      severity: 'info',
      title: `${quantifiedBullets}/${allBullets.length} bullet(s) include verifiable scope or numbers`,
      detail: 'Where true and verifiable, quantities (counts, cycle times, team size, percentages) strengthen evidence without exaggeration.',
      suggestion: 'Add only accurate, documented figures—never estimate or invent unverified metrics.',
    });
  }

  // 5. Chronology hygiene
  const seriousTimeline = timelineIssues.filter((t) => t.kind === 'reversed-range' || t.kind === 'missing-start-date');
  if (roles.length > 0 && seriousTimeline.length === 0) {
    passedChecks += 1;
  } else if (seriousTimeline.length > 0) {
    issues.push({
      id: 'rq-chronology',
      category: 'chronology',
      severity: seriousTimeline.some((t) => t.kind === 'reversed-range') ? 'high' : 'medium',
      title: `${seriousTimeline.length} employment chronology error(s) detected`,
      detail: seriousTimeline.map((t) => `${t.roleLabel}: ${t.detail}`).slice(0, 3).join(' · '),
      suggestion: 'Correct missing or reversed start/end dates in your canonical Profile.',
    });
  }

  // 6. Skill-to-evidence ratio
  const totalSkills = graph.skills.items.length;
  const linkedSkillNames = new Set(
    evidenceLinks
      .filter((l) => l.fromKind === 'skill')
      .map((l) => l.fromLabel.toLowerCase().trim())
  );
  const effectiveEvidenced =
    typeof evidencedSkillCount === 'number'
      ? Math.min(totalSkills, evidencedSkillCount)
      : Math.min(totalSkills, linkedSkillNames.size);
  if (totalSkills > 0 && effectiveEvidenced >= Math.ceil(totalSkills * 0.5)) {
    passedChecks += 1;
  } else if (totalSkills > 0) {
    issues.push({
      id: 'rq-evidence-coverage',
      category: 'evidence',
      severity: 'info',
      title: `${effectiveEvidenced}/${totalSkills} recorded skill(s) tied to bullet, resume, or portfolio evidence`,
      detail: 'Unbacked skill entries carry less weight during review than skills linked to documented projects or roles.',
      suggestion: 'Use the Evidence Map tab to connect verified skills to stored portfolio items or resume documents.',
    });
  }

  // 7. Optional target opportunity keyword coverage
  if (targetOpportunity?.hasPostingText) {
    const totalReqs = targetOpportunity.extractedRequirements.length;
    const matched = targetOpportunity.matchedSkills.length;
    if (totalReqs === 0 || matched >= Math.ceil(totalReqs * 0.65)) {
      passedChecks += 1;
    } else {
      issues.push({
        id: 'rq-target-keywords',
        category: 'keywords',
        severity: 'medium',
        title: `Target role overlap: ${matched}/${totalReqs} extracted requirement(s) matched`,
        detail: `Unmatched terms for ${targetOpportunity.title} @ ${targetOpportunity.company}: ${targetOpportunity.missingRequirements.slice(0, 6).join(', ')}.`,
        suggestion: 'Address genuinely held qualifications in a tailored version (#04); leave missing skills unclaimed.',
      });
    }
  }

  return {
    checkedAt: graph.capturedAt,
    targetOpportunityLabel: targetOpportunity
      ? `${targetOpportunity.title} @ ${targetOpportunity.company}`
      : undefined,
    totalBullets: allBullets.length,
    actionVerbBullets,
    quantifiedBullets,
    evidencedSkills: effectiveEvidenced,
    totalSkills,
    passedChecks,
    totalChecks,
    issues,
  };
}

// --- Read-only ProposalDraft builders ---

export function buildUpdateCanonicalIdentityProposal(
  graph: Readonly<ReadOnlyCareerGraph>,
  patch: CanonicalIdentityPatch
): ProposalDraft | null {
  const fields: Array<[keyof CanonicalIdentityPatch, string, string]> = [
    ['fullName', 'Full name', graph.identity.fullName],
    ['headline', 'Headline / target title', graph.identity.headline],
    ['location', 'Location', graph.identity.location],
    ['email', 'Email', graph.identity.email],
    ['phone', 'Phone', graph.identity.phone],
    ['bio', 'Summary / bio', graph.identity.bio],
  ];
  const diff: DiffLine[] = [];
  const cleanPatch: CanonicalIdentityPatch = {};
  for (const [key, label, before] of fields) {
    if (typeof patch[key] === 'string') {
      const next = patch[key]!.trim();
      if (next !== (before || '').trim()) {
        cleanPatch[key] = next;
        diff.push({ field: label, before: preview(before), after: preview(next) });
      }
    }
  }
  if (diff.length === 0) return null;
  return {
    fingerprint: `update-canonical-identity:${Object.keys(cleanPatch).sort().join(',')}:${computeResumeContentChecksum({
      ...buildResumeContentFromGraph(graph),
      ...cleanPatch,
      summary: cleanPatch.bio ?? graph.identity.bio,
    })}`,
    title: `Update canonical identity (${diff.length} field${diff.length === 1 ? '' : 's'})`,
    rationale:
      'Applies explicit structured identity edits to the single canonical master profile (career_engine_canonical_profile_v1). Prior state is captured for one-click rollback.',
    originAgent: 'document-agent',
    domain: 'identity',
    actionType: 'update-canonical-identity',
    riskTier: 'medium',
    reversible: true,
    targetKeys: [CANONICAL_PROFILE_KEY],
    diff,
    payload: { patch: cleanPatch },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildSaveResumeVersionProposal(input: {
  label: string;
  sourceResumeId: string;
  sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
  targetRole: string;
  targetOpportunityId?: string;
  parentVersionId?: string;
  notes?: string;
  content: ResumeVersionContent;
  alsoCreateCareerDocDraft?: boolean;
}): ProposalDraft {
  const id = makeCoreId('rver');
  const checksum = computeResumeContentChecksum(input.content);
  const label = input.label.trim() || 'Resume Version Snapshot';
  const targetKeys = input.alsoCreateCareerDocDraft
    ? [RESUME_VERSIONS_KEY, CAREER_DOC_KEY]
    : [RESUME_VERSIONS_KEY];
  return {
    fingerprint: `save-resume-version:${id}:${checksum}`,
    title: input.parentVersionId
      ? `Restore resume version as draft: ${label}`
      : `Save resume version snapshot: ${label}`,
    rationale: input.parentVersionId
      ? 'Creates a new non-destructive draft snapshot from an earlier version without modifying any approved snapshot.'
      : 'Saves a versioned, checksummed snapshot of resume content for comparison, tailoring, and rollback.',
    originAgent: 'document-agent',
    domain: 'resumes',
    actionType: 'save-resume-version',
    riskTier: 'low',
    reversible: true,
    targetKeys,
    diff: [
      { field: 'Snapshot label', before: input.parentVersionId ? `Forked from ${input.parentVersionId}` : 'New snapshot', after: label },
      { field: 'Target role', before: '—', after: input.targetRole.trim() || input.content.headline || 'General' },
      { field: 'Included content', before: '—', after: `${input.content.roles.length} role(s) · ${input.content.roles.reduce((n, r) => n + r.bullets.length, 0)} bullet(s) · ${input.content.skills.length} skill(s)` },
      ...(input.alsoCreateCareerDocDraft
        ? [{ field: 'Career Doc copy', before: 'Existing resumes untouched', after: `Adds "${label} (Draft Copy)"` }]
        : []),
    ],
    payload: {
      versionInput: {
        ...input,
        id,
        label,
        status: 'draft',
      },
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildUpdateResumeVersionStatusProposal(
  version: ResumeVersionRecord,
  nextStatus: ResumeVersionRecord['status']
): ProposalDraft {
  return {
    fingerprint: `resume-version-status:${version.id}:${nextStatus}`,
    title: `${nextStatus === 'approved' ? 'Approve & lock' : 'Archive'} resume version: ${version.label} (v${version.versionNumber})`,
    rationale:
      nextStatus === 'approved'
        ? 'Marks this snapshot approved so it cannot be overwritten silently in place. Subsequent edits require saving or restoring a new draft version.'
        : 'Moves this resume snapshot to archived status while keeping it available for version comparison and draft restoration.',
    originAgent: 'document-agent',
    domain: 'resumes',
    actionType: 'update-resume-version-status',
    riskTier: 'low',
    reversible: true,
    targetKeys: [RESUME_VERSIONS_KEY],
    diff: [
      { field: 'Version', before: `${version.label} (v${version.versionNumber})`, after: `${version.label} (v${version.versionNumber})` },
      { field: 'Status', before: version.status, after: nextStatus },
    ],
    payload: { versionId: version.id, status: nextStatus },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildSaveEvidenceLinkProposal(input: {
  fromKind: EvidenceSourceKind;
  fromId: string;
  fromLabel: string;
  toKind: EvidenceTargetKind;
  toId: string;
  toLabel: string;
  toRef: string;
  note?: string;
}): ProposalDraft {
  return {
    fingerprint: `save-evidence-link:${input.fromKind}:${input.fromId}:${input.toKind}:${input.toId}`,
    title: `Link evidence: ${input.fromLabel} → ${input.toLabel}`,
    rationale: 'Records a verified evidence relationship connecting a professional skill or role claim to a stored proof artifact.',
    originAgent: 'document-agent',
    domain: 'resumes',
    actionType: 'save-evidence-link',
    riskTier: 'low',
    reversible: true,
    targetKeys: [EVIDENCE_LINKS_KEY],
    diff: [
      { field: 'Claim', before: 'Unlinked', after: `${input.fromLabel} (${input.fromKind})` },
      { field: 'Evidence artifact', before: '—', after: `${input.toLabel} (${input.toKind})` },
      ...(input.note?.trim() ? [{ field: 'Note', before: '—', after: preview(input.note, 80) }] : []),
    ],
    payload: {
      link: {
        ...input,
        note: (input.note || '').trim(),
        verified: true,
      },
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildRemoveEvidenceLinkProposal(link: EvidenceLinkRecord): ProposalDraft {
  return {
    fingerprint: `remove-evidence-link:${link.id}`,
    title: `Remove evidence link: ${link.fromLabel} → ${link.toLabel}`,
    rationale: 'Removes this evidence relationship from the versioned link registry without deleting underlying skills or portfolio items.',
    originAgent: 'document-agent',
    domain: 'resumes',
    actionType: 'remove-evidence-link',
    riskTier: 'low',
    reversible: true,
    targetKeys: [EVIDENCE_LINKS_KEY],
    diff: [{ field: 'Evidence link', before: `${link.fromLabel} → ${link.toLabel}`, after: '(removed)' }],
    payload: { linkId: link.id },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function renderResumeVersionMarkdown(version: ResumeVersionRecord): string {
  const c = version.content;
  const contact = [c.location, c.email, c.phone].filter(Boolean).join(' · ');
  const lines = [
    `# ${c.fullName || 'Unnamed Candidate'}`,
    c.headline ? `**${c.headline}**` : '',
    contact,
    '',
    `> Snapshot: ${version.label} (v${version.versionNumber} · ${version.status}) · Checksum: ${version.checksum}`,
    '',
  ];
  if (c.summary) {
    lines.push('## Summary', c.summary, '');
  }
  if (c.skills.length > 0) {
    lines.push('## Skills', c.skills.join(', '), '');
  }
  if (c.roles.length > 0) {
    lines.push('## Experience');
    for (const r of c.roles) {
      const dates = [r.startDate, r.endDate || 'Present'].filter(Boolean).join(' – ');
      lines.push(`### ${r.title} — ${r.company}${dates ? ` (${dates})` : ''}`);
      for (const b of r.bullets) {
        lines.push(`- ${b}`);
      }
      lines.push('');
    }
  }
  if (c.projects.length > 0) {
    lines.push('## Projects & Portfolio');
    for (const p of c.projects) {
      lines.push(`- **${p.name}**${p.url ? ` (${p.url})` : ''}${p.summary ? `: ${p.summary}` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderInteractiveProfileHtml(
  content: ResumeVersionContent,
  evidenceLinks: readonly EvidenceLinkRecord[]
): string {
  const contact = [content.location, content.email, content.phone].filter(Boolean).map(escapeHtml).join(' · ');
  const skillsHtml = content.skills.length
    ? content.skills.map((s) => escapeHtml(s)).join(' · ')
    : 'No skills recorded';
  const rolesHtml = content.roles
    .map((r) => {
      const dates = escapeHtml([r.startDate, r.endDate || 'Present'].filter(Boolean).join(' – '));
      const bullets = r.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
      return `<article class="role"><div class="role-head"><h3>${escapeHtml(r.title)} — ${escapeHtml(r.company)}</h3><span>${dates}</span></div><ul>${bullets || '<li>No responsibility bullets recorded.</li>'}</ul></article>`;
    })
    .join('');
  const evidenceHtml = evidenceLinks.length
    ? `<ul>${evidenceLinks
        .map(
          (l) =>
            `<li><strong>${escapeHtml(l.fromLabel)}</strong> → ${escapeHtml(l.toLabel)}${l.note ? ` — ${escapeHtml(l.note)}` : ''}</li>`
        )
        .join('')}</ul>`
    : '<p class="muted">No verified evidence links recorded yet.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(content.fullName || 'Professional Profile')}</title>
<style>
body{margin:0;padding:40px 24px;background:#111215;color:#eceff4;font-family:system-ui,-apple-system,sans-serif;line-height:1.55}
main{max-width:860px;margin:0 auto;border:1px solid #2b3038;background:#171a1f;padding:36px}
h1{margin:0;font-size:28px;font-weight:600}
h2{margin:28px 0 10px;font-size:14px;font-weight:600;color:#a6b0bf;border-bottom:1px solid #2b3038;padding-bottom:6px}
h3{margin:0;font-size:15px;font-weight:600}
.sub{color:#a6b0bf;margin-top:4px;font-size:14px}
.contact,.muted{color:#7c8696;font-size:12.5px}
.role{margin:16px 0}
.role-head{display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}
.role-head span{font-family:ui-monospace,monospace;font-size:12px;color:#7c8696}
ul{margin:6px 0 0 18px;padding:0}
li{margin:4px 0;font-size:13.5px}
@media print{body{background:#fff;color:#111;padding:0}main{border:none;background:#fff;padding:0}h2{border-color:#ccc;color:#333}.sub,.contact,.muted,.role-head span{color:#555}}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(content.fullName || 'Unnamed Professional')}</h1>
${content.headline ? `<div class="sub">${escapeHtml(content.headline)}</div>` : ''}
${contact ? `<div class="contact">${contact}</div>` : ''}
${content.summary ? `<h2>Summary</h2><p>${escapeHtml(content.summary)}</p>` : ''}
<h2>Skills</h2>
<p>${skillsHtml}</p>
<h2>Experience</h2>
${rolesHtml || '<p class="muted">No employment roles recorded.</p>'}
<h2>Linked Evidence</h2>
${evidenceHtml}
</main>
</body>
</html>`;
}
