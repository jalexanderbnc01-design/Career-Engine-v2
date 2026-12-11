/**
 * P2-10 — Application Preparation Intelligence (Handshake Challenge #04 Foundation).
 *
 * Generates grounded, manual-only draft application packages connecting an
 * existing saved opportunity, canonical identity summary, verbatim verified
 * employment bullets, an existing Career Doc resume reference, matched vs.
 * unverified requirements, checklist, and a cover-letter draft via the shared
 * AI completion bridge with deterministic local fallback.
 *
 * STRICT BOUNDARY:
 * `submissionMode` is permanently locked to `'manual-only'`. Career Engine
 * never submits applications, transmits employer forms, or sends emails.
 * Saving a package routes through `buildSaveApplicationPackageProposal()` into
 * the explicit Approvals queue.
 */
import { getConfiguredAiStatus, tryConfiguredAiCompletion } from '../shared/aiCompletion';
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AnalyzedOpportunity,
  type ApplicationPackageChecklistItem,
  type ApplicationPrepPackage,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
} from '../types';

const CORE_APP_PACKAGES_KEY = 'career_engine_core_app_packages_v1';

const GROUNDING_NOTICE =
  'Manual-only draft generated strictly from saved Career Engine records. Review every line for accuracy before exporting or applying directly on the employer portal. Career Engine does not auto-submit applications or send emails.';

function selectRelevantVerifiedBullets(
  opportunity: AnalyzedOpportunity,
  graph: Readonly<ReadOnlyCareerGraph>
): Array<{ roleLabel: string; bullet: string }> {
  const keywords = Array.from(
    new Set(
      [
        ...opportunity.title.toLowerCase().split(/[^a-z0-9+#.]+/),
        ...opportunity.extractedRequirements.flatMap((r) => r.toLowerCase().split(/[^a-z0-9+#.]+/)),
        ...opportunity.matchedSkills.flatMap((s) => s.toLowerCase().split(/[^a-z0-9+#.]+/)),
      ].filter((w) => w.length >= 3)
    )
  );

  const scored: Array<{ roleLabel: string; bullet: string; score: number; order: number }> = [];
  let order = 0;

  for (const role of graph.employment.canonicalRoles) {
    const label = `${role.title || 'Role'} @ ${role.company || 'Employer'}`;
    for (const rawBullet of role.bullets) {
      const bullet = rawBullet.trim();
      if (!bullet) continue;
      const lower = bullet.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 1;
      }
      scored.push({ roleLabel: label, bullet, score, order });
      order += 1;
    }
  }

  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, 6).map(({ roleLabel, bullet }) => ({ roleLabel, bullet }));
}

function buildDeterministicCoverLetter(input: {
  fullName: string;
  headline: string;
  location: string;
  opportunity: AnalyzedOpportunity;
  bullets: Array<{ roleLabel: string; bullet: string }>;
  userNotes?: string;
}): string {
  const { fullName, headline, location, opportunity, bullets, userNotes } = input;
  const sender = fullName || '[Your Name — update in Profile]';
  const roleLine = headline ? `${headline}${location ? ` based in ${location}` : ''}` : location ? `Professional based in ${location}` : 'Candidate';
  const matchedLine =
    opportunity.matchedSkills.length > 0
      ? `My documented background aligns directly with saved posting requirements including ${opportunity.matchedSkills.slice(0, 5).join(', ')}.`
      : 'My documented experience provides a practical foundation for the responsibilities outlined for this position.';

  const bulletBlock =
    bullets.length > 0
      ? bullets.map((b) => `- ${b.bullet} (${b.roleLabel})`).join('\n')
      : '- [Add verified employment accomplishment bullets inside Profile to populate cited examples here.]';

  const noteParagraph = userNotes?.trim()
    ? `\nAdditional focus noted for final manual tailoring: ${userNotes.trim()}\n`
    : '';

  const gapReminder =
    opportunity.missingRequirements.length > 0
      ? `\n[Manual review note — do not claim unverified items unless accurate: ${opportunity.missingRequirements.slice(0, 5).join(', ')}]\n`
      : '';

  return [
    `Dear Hiring Team at ${opportunity.company},`,
    '',
    `I am writing to express interest in the ${opportunity.title} role${opportunity.location && opportunity.location !== 'Unspecified' ? ` (${opportunity.location})` : ''}. As a ${roleLine}, ${matchedLine.charAt(0).toLowerCase()}${matchedLine.slice(1)}`,
    '',
    'Selected highlights from my saved employment history:',
    bulletBlock,
    noteParagraph + gapReminder,
    `Thank you for considering my application for ${opportunity.title}. I would welcome the opportunity to discuss how my verified experience can support ${opportunity.company}.`,
    '',
    'Sincerely,',
    sender,
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function generateApplicationPrepPackage(input: {
  opportunity: AnalyzedOpportunity;
  graph: Readonly<ReadOnlyCareerGraph>;
  resumeId?: string;
  userNotes?: string;
}): Promise<ApplicationPrepPackage> {
  const { opportunity, graph, resumeId, userNotes } = input;
  const now = new Date().toISOString();
  const identity = graph.identity;

  const chosenResume =
    (resumeId ? graph.resumes.items.find((r) => r.id === resumeId) : undefined) ||
    graph.resumes.items[0];

  const verifiedIdentitySummary = [
    identity.fullName || 'Name missing in canonical profile',
    identity.headline || 'Headline not set',
    identity.location || 'Location not set',
    identity.email ? `Email on file` : 'Email missing',
    `${graph.employment.canonicalRoles.length} canonical role(s)`,
    `${graph.skills.items.length} tracked skill(s)`,
  ].join(' · ');

  const verifiedExperienceBullets = selectRelevantVerifiedBullets(opportunity, graph);
  const verifiedRequirements = [...opportunity.matchedSkills];
  const unverifiedRequirements = [...opportunity.missingRequirements];

  const tailoringNotes: string[] = [];
  if (!opportunity.hasPostingText) {
    tailoringNotes.push(
      'No saved job description text was attached to this opportunity. Paste and review employer requirements before customizing your resume in Career Doc.'
    );
  }
  if (verifiedRequirements.length > 0) {
    tailoringNotes.push(
      `Highlight verified alignment clearly near the top of your resume: ${verifiedRequirements.slice(0, 6).join(', ')}.`
    );
  }
  if (unverifiedRequirements.length > 0) {
    tailoringNotes.push(
      `Confirm whether you hold direct experience for unverified requirement(s) before submitting: ${unverifiedRequirements.slice(0, 6).join(', ')}. Do not fabricate qualifications.`
    );
  }
  if (chosenResume) {
    tailoringNotes.push(
      `Base resume referenced from Career Doc: "${chosenResume.title}"${chosenResume.versionLabel ? ` (${chosenResume.versionLabel})` : ''}. Edit resume layout inside Career Doc if adjustments are needed.`
    );
  } else {
    tailoringNotes.push('No Career Doc resume was found. Create or save a baseline resume in Profile / Career Doc.');
  }
  if (verifiedExperienceBullets.length === 0) {
    tailoringNotes.push(
      'Zero canonical employment bullets were found. Add verified bullets in Profile so tailored drafts cite real accomplishments.'
    );
  }
  if (userNotes?.trim()) {
    tailoringNotes.push(`User tailoring note: ${userNotes.trim()}`);
  }

  let coverLetterDraft = buildDeterministicCoverLetter({
    fullName: identity.fullName,
    headline: identity.headline,
    location: identity.location,
    opportunity,
    bullets: verifiedExperienceBullets,
    userNotes,
  });
  let source: ApplicationPrepPackage['source'] = 'local-deterministic';
  let providerLabel = 'Deterministic local template';

  const aiStatus = getConfiguredAiStatus();
  if (aiStatus.configured && (identity.fullName || verifiedExperienceBullets.length > 0)) {
    const systemPrompt = [
      'You draft concise, professional cover letters strictly grounded in verified candidate records provided by the user.',
      'STRICT RULES: Cite ONLY the supplied name, headline, location, matched skills, and verbatim employment history. NEVER invent employers, degrees, certifications, years of experience, or metrics. NEVER claim you will submit the application. Keep under 260 words.',
    ].join(' ');
    const userPrompt = [
      `Target role: ${opportunity.title} at ${opportunity.company} (${opportunity.location})`,
      `Candidate: ${identity.fullName || '[Name pending]'} | ${identity.headline || '[Headline pending]'} | ${identity.location || ''}`,
      `Verified matched requirements: ${verifiedRequirements.join(', ') || 'None extracted'}`,
      `Unverified requirements (DO NOT claim unless present in bullets): ${unverifiedRequirements.join(', ') || 'None'}`,
      'Verified employment bullets:',
      ...(verifiedExperienceBullets.length
        ? verifiedExperienceBullets.map((b) => `- ${b.bullet} (${b.roleLabel})`)
        : ['- None supplied']),
      userNotes?.trim() ? `User tailoring focus: ${userNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const aiResult = await tryConfiguredAiCompletion(systemPrompt, userPrompt, 7000);
    if (aiResult && aiResult.text.length >= 80 && !/\bi have submitted\b/i.test(aiResult.text)) {
      coverLetterDraft = aiResult.text.trim().slice(0, 3500);
      source = 'configured-ai';
      providerLabel = aiResult.providerLabel;
    }
  }

  const checklist: ApplicationPackageChecklistItem[] = [
    {
      id: 'chk_identity',
      label: 'Canonical name, headline, and contact email verified in Profile',
      done: Boolean(identity.fullName.trim() && identity.headline.trim() && identity.email.trim()),
      required: true,
    },
    {
      id: 'chk_resume',
      label: chosenResume
        ? `Base resume selected in Career Doc (${chosenResume.title})`
        : 'Create or select a resume version in Career Doc',
      done: Boolean(chosenResume),
      required: true,
    },
    {
      id: 'chk_bullets',
      label: `Verified experience bullets cited (${verifiedExperienceBullets.length} attached)`,
      done: verifiedExperienceBullets.length > 0,
      required: true,
    },
    {
      id: 'chk_posting',
      label: opportunity.hasPostingText
        ? 'Saved posting requirements inspected'
        : 'Review full external job posting (description text not saved locally)',
      done: opportunity.hasPostingText,
      required: false,
    },
    {
      id: 'chk_gaps',
      label:
        unverifiedRequirements.length === 0
          ? 'No unverified posting requirements flagged'
          : `Manually check ${unverifiedRequirements.length} unverified requirement(s)`,
      done: opportunity.hasPostingText && unverifiedRequirements.length === 0,
      required: false,
    },
    {
      id: 'chk_manual_review',
      label: 'Human proofread complete prior to manual external submission',
      done: false,
      required: true,
    },
  ];

  return {
    id: makeCoreId('pkg'),
    opportunityId: opportunity.id,
    company: opportunity.company,
    roleTitle: opportunity.title,
    location: opportunity.location,
    opportunityUrl: opportunity.url,
    resumeId: chosenResume?.id || '',
    resumeTitle: chosenResume?.title || 'No Career Doc resume selected',
    verifiedIdentitySummary,
    verifiedExperienceBullets,
    verifiedRequirements,
    unverifiedRequirements,
    tailoringNotes,
    coverLetterDraft,
    checklist,
    source,
    providerLabel,
    groundingNotice: GROUNDING_NOTICE,
    submissionMode: 'manual-only',
    createdAt: now,
    updatedAt: now,
    savedInStore: false,
  };
}

export function buildSaveApplicationPackageProposal(
  pkg: ApplicationPrepPackage
): ProposalDraft {
  const enforced: ApplicationPrepPackage = {
    ...pkg,
    submissionMode: 'manual-only',
    updatedAt: new Date().toISOString(),
  };
  return {
    fingerprint: `save-app-package:${enforced.opportunityId}:${enforced.id}`,
    title: `Save manual-only draft package: ${enforced.roleTitle} @ ${enforced.company}`,
    rationale: `Stores the grounded manual-only application preparation package locally inside ${CORE_APP_PACKAGES_KEY}. Does not contact employers or submit any application.`,
    originAgent: 'document-agent',
    domain: 'applications',
    actionType: 'save-application-package',
    riskTier: 'low',
    reversible: true,
    targetKeys: [CORE_APP_PACKAGES_KEY],
    diff: [
      {
        field: 'Target role',
        before: pkg.savedInStore ? 'Previously saved revision' : 'In-memory preview draft',
        after: `${enforced.roleTitle} @ ${enforced.company} (manual-only)`,
      },
      {
        field: 'Attached resume & bullets',
        before: 'Not persisted',
        after: `${enforced.resumeTitle} · ${enforced.verifiedExperienceBullets.length} verified bullet(s)`,
      },
      {
        field: 'Submission mode',
        before: 'Draft preview',
        after: 'manual-only (auto-submit permanently disabled)',
      },
    ],
    payload: { package: enforced },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function renderApplicationPackageMarkdown(pkg: ApplicationPrepPackage): string {
  return [
    `# Application Preparation Package — ${pkg.roleTitle} @ ${pkg.company}`,
    '',
    `- **Submission mode:** Manual-only (do not auto-submit)`,
    `- **Location:** ${pkg.location || 'Unspecified'}`,
    pkg.opportunityUrl ? `- **Posting URL:** ${pkg.opportunityUrl}` : '',
    `- **Resume reference (Career Doc):** ${pkg.resumeTitle}`,
    `- **Draft source:** ${pkg.providerLabel}`,
    `- **Prepared at:** ${pkg.updatedAt}`,
    '',
    `> ${pkg.groundingNotice}`,
    '',
    '## Verified Identity Summary',
    pkg.verifiedIdentitySummary,
    '',
    '## Verified Matched Requirements',
    ...(pkg.verifiedRequirements.length
      ? pkg.verifiedRequirements.map((r) => `- ${r}`)
      : ['- None matched from saved posting text.']),
    '',
    '## Unverified Requirements (Confirm Manually)',
    ...(pkg.unverifiedRequirements.length
      ? pkg.unverifiedRequirements.map((r) => `- ${r}`)
      : ['- None flagged.']),
    '',
    '## Selected Verified Experience Bullets',
    ...(pkg.verifiedExperienceBullets.length
      ? pkg.verifiedExperienceBullets.map((b) => `- ${b.bullet} _(${b.roleLabel})_`)
      : ['- None recorded in canonical profile yet.']),
    '',
    '## Tailoring Notes',
    ...pkg.tailoringNotes.map((n) => `- ${n}`),
    '',
    '## Cover Letter Draft',
    pkg.coverLetterDraft,
    '',
    '## Manual Pre-Submission Checklist',
    ...pkg.checklist.map((c) => `- [${c.done ? 'x' : ' '}] ${c.label}`),
    '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}
