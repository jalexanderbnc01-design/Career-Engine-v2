/**
 * P3-09 to P3-11 — Strictly read-only Resume Tailoring, Evidence-Based Cover
 * Letter Drafting/Revision Diffing, and Manual-Only Package JSON Serialization
 * (Handshake Challenge #04).
 *
 * All tailored bullets come verbatim from canonical employment records.
 * Unverified job requirements are never injected as candidate qualifications.
 * All application submissions remain permanently manual-only.
 */
import { getConfiguredAiStatus, tryConfiguredAiCompletion } from '../shared/aiCompletion';
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AnalyzedOpportunity,
  type ApplicationPrepPackage,
  type CoverLetterDraftRecord,
  type CoverLetterRevision,
  type CoverLetterRevisionDiff,
  type CoverLetterStatus,
  type CoverLetterTone,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
  type ResumeVersionContent,
  type ResumeVersionRecord,
  type SelectableCanonicalBullet,
} from '../types';

const COVER_LETTERS_KEY = 'career_engine_core_cover_letters_v1';

function buildStableBulletId(roleId: string, idx: number, text: string): string {
  let h = 5381;
  const s = `${roleId}::${text.trim().toLowerCase()}`;
  for (let i = 0; i < s.length; i += 1) {
    h = ((h << 5) + h) ^ s.charCodeAt(i);
  }
  return `blt_${roleId}_${idx}_${(h >>> 0).toString(36).slice(0, 6)}`;
}

export function buildSelectableCanonicalBullets(
  graph: Readonly<ReadOnlyCareerGraph>,
  opportunity?: AnalyzedOpportunity | null,
  baseVersion?: ResumeVersionRecord | null
): SelectableCanonicalBullet[] {
  const reqs = opportunity?.extractedRequirements || [];
  const titleWords = (opportunity?.title || '')
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((w) => w.length >= 3);

  const sourceRoles = baseVersion
    ? baseVersion.content.roles
    : graph.employment.canonicalRoles.map((r) => ({
        id: r.id,
        company: r.company,
        title: r.title,
        location: '',
        startDate: r.startDate,
        endDate: r.endDate,
        bullets: [...r.bullets],
      }));

  const out: SelectableCanonicalBullet[] = [];
  for (const role of sourceRoles) {
    const dates = [role.startDate, role.endDate || 'Present'].filter(Boolean).join(' – ');
    const roleLabel = `${role.title || 'Role'} @ ${role.company || 'Employer'}`;
    role.bullets.forEach((raw, idx) => {
      const bullet = raw.trim();
      if (!bullet) return;
      const lower = bullet.toLowerCase();
      const matchedRequirements = reqs.filter((req) => lower.includes(req.toLowerCase()));
      let relevanceScore = matchedRequirements.length * 3;
      for (const tw of titleWords) {
        if (lower.includes(tw)) relevanceScore += 1;
      }
      out.push({
        bulletId: buildStableBulletId(role.id, idx, bullet),
        roleId: role.id,
        roleLabel,
        company: role.company,
        title: role.title,
        dates,
        bullet,
        matchedRequirements,
        relevanceScore,
      });
    });
  }

  return out;
}

/**
 * Assembles a tailored ResumeVersionContent keeping ONLY explicitly checked
 * verbatim verified bullets and verified canonical/base skills.
 * Any skill not already present in the candidate's verified skill catalog is excluded.
 */
export function buildTailoredResumeContent(input: {
  graph: Readonly<ReadOnlyCareerGraph>;
  baseVersion?: ResumeVersionRecord | null;
  selectedBulletIds: readonly string[];
  selectedSkills: readonly string[];
  tailoredHeadline: string;
  tailoredSummary: string;
}): ResumeVersionContent {
  const { graph, baseVersion, selectedBulletIds, selectedSkills, tailoredHeadline, tailoredSummary } = input;
  const allBullets = buildSelectableCanonicalBullets(graph, null, baseVersion);
  const chosenSet = new Set(selectedBulletIds);
  const allowedSkillsMap = new Map<string, string>();
  for (const sk of graph.skills.items) {
    allowedSkillsMap.set(sk.name.toLowerCase().trim(), sk.name);
  }
  for (const sk of baseVersion?.content.skills || []) {
    allowedSkillsMap.set(sk.toLowerCase().trim(), sk);
  }

  const verifiedSkills = Array.from(
    new Map(
      selectedSkills
        .map((s) => allowedSkillsMap.get(s.toLowerCase().trim()))
        .filter((s): s is string => Boolean(s))
        .map((s) => [s.toLowerCase(), s])
    ).values()
  );

  const sourceRoles = baseVersion
    ? baseVersion.content.roles
    : graph.employment.canonicalRoles.map((r) => ({
        id: r.id,
        company: r.company,
        title: r.title,
        location: '',
        startDate: r.startDate,
        endDate: r.endDate,
        bullets: [...r.bullets],
      }));

  const bulletsByRole = new Map<string, string[]>();
  for (const b of allBullets) {
    if (!chosenSet.has(b.bulletId)) continue;
    const arr = bulletsByRole.get(b.roleId) || [];
    arr.push(b.bullet);
    bulletsByRole.set(b.roleId, arr);
  }

  const roles = sourceRoles
    .map((r) => ({
      ...r,
      bullets: bulletsByRole.get(r.id) || [],
    }))
    .filter((r) => r.bullets.length > 0);

  return {
    fullName: baseVersion?.content.fullName || graph.identity.fullName || '',
    headline: tailoredHeadline.trim() || baseVersion?.content.headline || graph.identity.headline || '',
    location: baseVersion?.content.location || graph.identity.location || '',
    email: baseVersion?.content.email || graph.identity.email || '',
    phone: baseVersion?.content.phone || graph.identity.phone || '',
    summary: tailoredSummary.trim() || baseVersion?.content.summary || graph.identity.bio || '',
    skills: verifiedSkills,
    roles,
    education: baseVersion?.content.education ? [...baseVersion.content.education] : [],
    certifications: baseVersion?.content.certifications ? [...baseVersion.content.certifications] : [],
    projects: baseVersion?.content.projects
      ? [...baseVersion.content.projects]
      : graph.resumes.portfolioItems.map((p) => ({ name: p.title, url: p.url, summary: p.summary })),
  };
}

export async function generateTailoredSummaryDraft(input: {
  graph: Readonly<ReadOnlyCareerGraph>;
  opportunity: AnalyzedOpportunity;
  selectedBullets: readonly SelectableCanonicalBullet[];
  selectedSkills: readonly string[];
}): Promise<{ headline: string; summary: string; source: 'configured-ai' | 'local-deterministic'; providerLabel: string }> {
  const { graph, opportunity, selectedBullets, selectedSkills } = input;
  const baseHeadline = graph.identity.headline || opportunity.title;
  const headline = baseHeadline;
  const topSkills = selectedSkills.slice(0, 6);
  const roleCount = new Set(selectedBullets.map((b) => b.roleId)).size || graph.employment.canonicalRoles.length;
  const deterministic = [
    `${baseHeadline}${graph.identity.location ? ` based in ${graph.identity.location}` : ''} targeting the ${opportunity.title} role at ${opportunity.company}.`,
    topSkills.length > 0
      ? `Verified background spans ${topSkills.join(', ')}.`
      : 'Review and select verified skills to reflect confirmed qualifications.',
    selectedBullets.length > 0
      ? `Supported by ${selectedBullets.length} documented accomplishment bullet(s) across ${roleCount} recorded role(s).`
      : graph.identity.bio || '',
  ]
    .filter(Boolean)
    .join(' ');

  const ai = getConfiguredAiStatus();
  if (ai.configured && (selectedBullets.length > 0 || topSkills.length > 0)) {
    const sys =
      'Write a single concise 2-3 sentence professional resume summary strictly grounded in the candidate data provided. NEVER invent employers, degrees, certifications, years of experience, metrics, or unverified skills. Return plain text only.';
    const user = [
      `Target: ${opportunity.title} @ ${opportunity.company}`,
      `Current headline: ${baseHeadline}`,
      `Verified skills: ${topSkills.join(', ') || 'None'}`,
      `Unverified requirements (DO NOT CLAIM): ${opportunity.missingRequirements.join(', ') || 'None'}`,
      'Selected verbatim bullets:',
      ...selectedBullets.slice(0, 6).map((b) => `- ${b.bullet} (${b.roleLabel})`),
    ].join('\n');
    const res = await tryConfiguredAiCompletion(sys, user, 6500);
    if (res && res.text.trim().length >= 50 && res.text.trim().length <= 750) {
      return {
        headline,
        summary: res.text.replace(/\s+/g, ' ').trim(),
        source: 'configured-ai',
        providerLabel: res.providerLabel,
      };
    }
  }

  return {
    headline,
    summary: deterministic,
    source: 'local-deterministic',
    providerLabel: 'Deterministic local template',
  };
}

export async function generateStructuredCoverLetterRevision(input: {
  graph: Readonly<ReadOnlyCareerGraph>;
  opportunity: AnalyzedOpportunity;
  selectedBullets: readonly SelectableCanonicalBullet[];
  tone: CoverLetterTone;
  userNotes?: string;
}): Promise<Omit<CoverLetterRevision, 'revision' | 'createdAt'>> {
  const { graph, opportunity, selectedBullets, tone, userNotes } = input;
  const sender = graph.identity.fullName || '[Your Name — update in Profile]';
  const headline = graph.identity.headline || 'Professional';
  const locPart =
    opportunity.location && opportunity.location !== 'Unspecified' && opportunity.location !== 'Unknown'
      ? ` in ${opportunity.location}`
      : '';
  const matched = opportunity.matchedSkills.slice(0, 5);
  const openingByTone: Record<CoverLetterTone, string> = {
    direct: `I am applying for the ${opportunity.title} position at ${opportunity.company}${locPart}. As a ${headline}, my documented experience aligns with ${matched.length ? matched.join(', ') : 'the core scope of this role'}.`,
    analytical: `I am writing to share my qualifications for the ${opportunity.title} role at ${opportunity.company}${locPart}. Reviewing the saved posting details alongside my verified history highlights direct alignment in ${matched.length ? matched.join(', ') : 'structured execution and problem solving'}.`,
    collaborative: `I would welcome the opportunity to contribute to the team at ${opportunity.company} as a ${opportunity.title}${locPart}. Drawing on my background as a ${headline}, I bring verified hands-on experience with ${matched.length ? matched.join(', ') : 'cross-functional delivery and dependable execution'}.`,
  };

  const primaryBullets = selectedBullets.slice(0, 4);
  const bodyParagraphs: string[] = [];
  if (primaryBullets.length > 0) {
    bodyParagraphs.push(
      `Key examples directly from my recorded employment history include: ${primaryBullets
        .map((b) => `${b.bullet.replace(/\.$/, '')} (${b.roleLabel})`)
        .join('; ')}.`
    );
  } else {
    bodyParagraphs.push(
      '[Select verified employment bullets in the Tailor Resume step or add bullets to your canonical Profile before exporting.]'
    );
  }
  if (userNotes?.trim()) {
    bodyParagraphs.push(userNotes.trim());
  }
  if (opportunity.missingRequirements.length > 0) {
    bodyParagraphs.push(
      `[Manual review reminder — remove before exporting and only discuss if genuinely accurate: ${opportunity.missingRequirements.slice(0, 5).join(', ')}.]`
    );
  }

  let opening = openingByTone[tone];
  let closing = `Thank you for reviewing my application for the ${opportunity.title} position at ${opportunity.company}. I appreciate your time and would welcome a conversation about how my verified background fits your needs.`;
  let source: CoverLetterRevision['source'] = 'local-deterministic';
  let providerLabel = 'Deterministic local template';

  const ai = getConfiguredAiStatus();
  if (ai.configured && primaryBullets.length > 0) {
    const sys =
      'Return strict JSON with keys "opening", "bodyParagraphs" (array of 1-2 strings), and "closing". Draft a grounded cover letter matching the requested tone using ONLY the supplied facts and bullets. Never invent employers, dates, degrees, metrics, or unverified skills. Never claim the application was submitted.';
    const user = JSON.stringify({
      tone,
      target: { title: opportunity.title, company: opportunity.company, location: opportunity.location },
      candidate: { fullName: sender, headline, location: graph.identity.location },
      matchedSkills: matched,
      unverifiedDoNotClaim: opportunity.missingRequirements.slice(0, 8),
      verifiedBullets: primaryBullets.map((b) => ({ role: b.roleLabel, bullet: b.bullet })),
      userNotes: userNotes?.trim() || '',
    });
    const res = await tryConfiguredAiCompletion(sys, user, 7000);
    if (res?.text && !/\bi have submitted\b/i.test(res.text)) {
      const stripped = res.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
      try {
        const parsed = JSON.parse(stripped) as Record<string, unknown>;
        if (
          typeof parsed.opening === 'string' &&
          parsed.opening.trim().length >= 30 &&
          Array.isArray(parsed.bodyParagraphs) &&
          parsed.bodyParagraphs.every((p) => typeof p === 'string') &&
          typeof parsed.closing === 'string' &&
          parsed.closing.trim().length >= 25
        ) {
          opening = parsed.opening.trim();
          bodyParagraphs.splice(
            0,
            bodyParagraphs.length,
            ...(parsed.bodyParagraphs as string[]).map((p) => p.trim()).filter(Boolean).slice(0, 3)
          );
          closing = parsed.closing.trim();
          source = 'configured-ai';
          providerLabel = res.providerLabel;
        }
      } catch {
        // Keep deterministic grounded template on malformed model output
      }
    }
  }

  return {
    tone,
    greeting: `Dear Hiring Team at ${opportunity.company},`,
    opening,
    bodyParagraphs,
    closing,
    signOff: 'Sincerely,',
    signatureName: sender,
    rationale: `Generated in ${tone} tone from ${primaryBullets.length} verified bullet(s).`,
    citedBulletIds: primaryBullets.map((b) => b.bulletId),
    source,
    providerLabel,
  };
}

export function formatCoverLetterRevisionText(rev: CoverLetterRevision): string {
  return [
    rev.greeting,
    '',
    rev.opening,
    '',
    ...rev.bodyParagraphs.flatMap((p) => [p, '']),
    rev.closing,
    '',
    rev.signOff,
    rev.signatureName,
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function diffCoverLetterRevisions(
  base: CoverLetterRevision,
  target: CoverLetterRevision
): CoverLetterRevisionDiff {
  const entries: CoverLetterRevisionDiff['entries'] = [];
  const check = (section: string, a: string, b: string) => {
    const ca = a.trim();
    const cb = b.trim();
    if (ca === cb) return;
    entries.push({
      section,
      change: !ca ? 'added' : !cb ? 'removed' : 'changed',
      before: ca || '(empty)',
      after: cb || '(empty)',
    });
  };
  check('Tone', base.tone, target.tone);
  check('Greeting', base.greeting, target.greeting);
  check('Opening', base.opening, target.opening);
  const maxBody = Math.max(base.bodyParagraphs.length, target.bodyParagraphs.length);
  for (let i = 0; i < maxBody; i += 1) {
    check(`Body paragraph ${i + 1}`, base.bodyParagraphs[i] || '', target.bodyParagraphs[i] || '');
  }
  check('Closing', base.closing, target.closing);
  check('Sign-off', `${base.signOff} ${base.signatureName}`, `${target.signOff} ${target.signatureName}`);
  return { baseRevision: base.revision, targetRevision: target.revision, entries };
}

export function buildSaveCoverLetterProposal(input: {
  id?: string;
  title: string;
  company: string;
  roleTitle: string;
  opportunityId?: string;
  applicationId?: string;
  sourceCoverLetterId?: string;
  status?: CoverLetterStatus;
  existingRevisionCount?: number;
  revision: Omit<CoverLetterRevision, 'revision' | 'createdAt'>;
}): ProposalDraft {
  const id = input.id || makeCoreId('clet');
  const nextRev = (input.existingRevisionCount || 0) + 1;
  return {
    fingerprint: `save-cover-letter:${id}:r${nextRev}:${Date.now().toString(36)}`,
    title: `Save cover letter rev ${nextRev}: ${input.roleTitle} @ ${input.company}`,
    rationale:
      'Appends an immutable cover letter revision locally inside career_engine_core_cover_letters_v1. Prior revisions stay preserved; nothing is emailed or submitted.',
    originAgent: 'document-agent',
    domain: 'resumes',
    actionType: 'save-cover-letter-draft',
    riskTier: 'low',
    reversible: true,
    targetKeys: [COVER_LETTERS_KEY],
    diff: [
      {
        field: 'Document',
        before: input.existingRevisionCount ? `${input.existingRevisionCount} prior revision(s)` : 'New cover letter record',
        after: `${input.title} (rev ${nextRev} · ${input.status || 'draft'})`,
      },
      {
        field: 'Tone & grounding',
        before: 'Unsaved editor revision',
        after: `${input.revision.tone} tone · ${input.revision.citedBulletIds.length} verified bullet citation(s)`,
      },
      {
        field: 'Delivery mode',
        before: 'Draft',
        after: 'Manual copy/export only (no outbound email)',
      },
    ],
    payload: {
      letterInput: {
        ...input,
        id,
      },
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function renderCoverLetterMarkdown(
  letter: CoverLetterDraftRecord,
  revision?: CoverLetterRevision
): string {
  const rev =
    revision ||
    letter.revisions.find((r) => r.revision === letter.activeRevision) ||
    letter.revisions[0];
  if (!rev) return `# ${letter.title}\n`;
  return [
    `# ${letter.title}`,
    '',
    `- **Company:** ${letter.company}`,
    `- **Role:** ${letter.roleTitle}`,
    `- **Revision:** v${rev.revision} (${letter.status} · ${rev.tone} tone)`,
    `- **Source:** ${rev.providerLabel}`,
    '- **Delivery mode:** Manual-only (never auto-sent)',
    '',
    formatCoverLetterRevisionText(rev),
    '',
  ].join('\n');
}

export function renderApplicationPackageJson(input: {
  pkg: ApplicationPrepPackage;
  resumeVersion?: ResumeVersionRecord | null;
  coverLetter?: CoverLetterDraftRecord | null;
}): string {
  return JSON.stringify(
    {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      submissionMode: 'manual-only',
      package: { ...input.pkg, submissionMode: 'manual-only' },
      resumeVersion: input.resumeVersion || null,
      coverLetter: input.coverLetter || null,
    },
    null,
    2
  );
}
