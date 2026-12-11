import { tryConfiguredAiCompletion } from '../core/shared/aiCompletion';
import { ALIGNMENT_CRITERIA } from './constants';
import { findSectionByCode } from './knowledgeParser';
import {
  buildExportMarkdown,
  computeSessionMetrics,
  computeSkillMatch,
  makeId,
} from './storage';
import {
  ActionDraftEntry,
  InterviewActionId,
  InterviewSession,
  KnowledgeSection,
  SharedCareerSnapshot,
} from './types';

function extractLinesFromPosting(text: string): string[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•\-*▪◦\d.)]+/, '').trim())
    .filter((l) => l.length >= 16 && l.length <= 180);

  const prioritized = rawLines.filter((l) =>
    /experience|proficien|knowledge|ability|skill|degree|certif|years|manage|design|draft|coordinate|communicat|support|cad|revit|bim|remote|tool|software/i.test(
      l
    )
  );

  const chosen = (prioritized.length >= 3 ? prioritized : rawLines).slice(0, 8);
  return Array.from(new Set(chosen));
}


function buildLocalDraft(
  actionId: InterviewActionId,
  session: InterviewSession,
  snapshot: SharedCareerSnapshot,
  sections: KnowledgeSection[]
): Omit<ActionDraftEntry, 'id' | 'createdAt' | 'source' | 'providerLabel'> {
  const company = session.company || 'Target Employer';
  const position = session.position || 'Target Role';
  const combinedSpec = [session.jobPosting, session.requirementsText].filter(Boolean).join('\n');
  const { matched, gaps } = computeSkillMatch(combinedSpec, snapshot.skills);
  const extractedReqs = extractLinesFromPosting(combinedSpec);
  const topResume = snapshot.resumes.find((r) => r.id === session.selectedResumeId) || snapshot.resumes[0];
  const topSkills =
    matched.length > 0
      ? matched.slice(0, 6)
      : snapshot.skills.slice(0, 6).map((s) => s.name);
  const topBullet = topResume?.experience?.[0]?.bullets?.[0] || '';
  const metrics = computeSessionMetrics(session);

  switch (actionId) {
    case 'analyze-requirements': {
      const reqList =
        extractedReqs.length > 0
          ? extractedReqs
          : [
              `Deliver day-to-day ${position} work accurately on schedule.`,
              'Collaborate clearly with reviewers, coordinators, and teammates.',
              'Document revisions cleanly and apply QA/QC checklists prior to handoff.',
            ];
      const markdown = [
        `### Requirement breakdown — ${position} at ${company}`,
        '',
        extractedReqs.length > 0
          ? `Extracted **${reqList.length}** concrete expectations from the job specification.`
          : 'No full job description is pasted in Target Settings yet — seeded baseline criteria below.',
        '',
        ...reqList.map((r) => `- ${r}`),
        '',
        `**Matched profile skills (${matched.length}):** ${matched.length ? matched.join(', ') : 'Paste the job posting in Target Settings to calculate live matches.'}`,
        `**Unmatched keywords (${gaps.length}):** ${gaps.length ? gaps.join(', ') : 'None flagged against tracked skills.'}`,
      ].join('\n');
      return {
        actionId,
        title: 'Job requirements analysis',
        summary: `${reqList.length} requirements parsed · ${matched.length} skill matches · ${gaps.length} potential gaps`,
        markdown,
        targetTab: 'Overview',
        applyPayload: { requirements: reqList, gaps },
      };
    }

    case 'generate-questions': {
      const roleQs = [
        {
          question: `How would you approach the first 30 days as a ${position} at ${company}?`,
          sourceCode: '14.03',
          hint: 'Emphasize learning existing standards, clarifying QA expectations, and shipping clean early wins.',
        },
        ...(matched[0]
          ? [
              {
                question: `Walk through a concrete deliverable where you relied on ${matched[0]}.`,
                sourceCode: '11.02',
                hint: 'Name the constraint, workflow steps, checks you ran, and the final deliverable.',
              },
            ]
          : []),
        ...(gaps[0]
          ? [
              {
                question: `This role mentions ${gaps[0]}. What is your current exposure and ramp plan?`,
                sourceCode: '12.02',
                hint: 'State your actual level honestly, bridge from an adjacent tool, and outline a concrete first-week study plan.',
              },
            ]
          : []),
        {
          question: `How do you catch drawing, layout, or handoff errors before submitting work to a reviewer?`,
          sourceCode: '10.07',
          hint: 'Describe your personal checklist, naming conventions, and verification pass.',
        },
      ];
      return {
        actionId,
        title: 'Role-specific interview questions',
        summary: `${roleQs.length} tailored questions ready to add to your Q&A bank`,
        markdown: roleQs
          .map((q, i) => `${i + 1}. **${q.question}** _(MD ${q.sourceCode})_\n   ${q.hint}`)
          .join('\n\n'),
        targetTab: 'Question & answer bank',
        applyPayload: { questions: roleQs },
      };
    }

    case 'build-responses': {
      const currentQ =
        session.questions.find((q) => q.id === session.selectedQuestionId) || session.questions[0];
      const skillPhrase = topSkills.length ? topSkills.slice(0, 3).join(', ') : 'technical drafting and structured documentation';
      const proofLine = topBullet
        ? `For example, in a recent role I handled: ${topBullet}`
        : `I can share a specific project example showing how I structured deliverables, communicated early on blockers, and met quality standards.`;
      const draft = [
        `In my recent background centered on ${skillPhrase}, I focus on clear scope verification, organized files, and dependable handoffs.`,
        proofLine,
        `For the ${position} team at ${company}, I would apply that same steady execution while keeping concise status updates visible.`,
      ].join(' ');
      return {
        actionId,
        title: `Draft talking points`,
        summary: `Structured draft for “${currentQ.question}” grounded in your profile`,
        markdown: `**Question:** ${currentQ.question}\n\n${draft}\n\n_Review every claim and replace placeholders with your exact verified experience before using._`,
        targetTab: 'Question & answer bank',
        applyPayload: { selectedAnswer: { questionId: currentQ.id, answer: draft } },
      };
    }

    case 'review-history': {
      const sec = findSectionByCode(sections, '13.05');
      const excerpt = sec ? sec.body.split(/\r?\n/).slice(0, 6).join('\n') : '';
      const guidance = [
        '### Private employment history check (excluded from employer exports)',
        '',
        '1. **Verify exact dates and titles** across resume, application form, and spoken explanation.',
        '2. **Keep departure statements to 2–3 neutral sentences:** factual context, ownership of what you learned, and concrete habits you practice today.',
        '3. **Separate assumptions from verified facts:** log anything uncertain under *Unverified concerns / verification plan* rather than speculating aloud.',
        excerpt ? `\n#### Reference excerpt (MD 13.05)\n${excerpt}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      return {
        actionId,
        title: 'Employment history review checklist',
        summary: 'Private factual framing aligned with guide section 13.05',
        markdown: guidance,
        targetTab: 'Employment history',
        applyPayload: {
          historyNote:
            'Checklist: confirm exact dates/titles, keep departure framing factual and under 3 sentences, and avoid speculating on unverified details.',
        },
      };
    }

    case 'prepare-references': {
      const sec = findSectionByCode(sections, '13.06');
      const wording = `I am happy to provide professional references who can speak directly to my day-to-day work quality, reliability, and collaboration. For formal date and title verification with prior employers, HR handles standard verification requests.`;
      return {
        actionId,
        title: 'Reference & verification wording',
        summary: 'Calm, accurate framing aligned with guide section 13.06',
        markdown: [
          '### Suggested wording when asked about supervisors or references',
          '',
          `> ${wording}`,
          '',
          '- Confirm permission and brief each reference with the exact job title and 2 priorities before sharing contact info.',
          sec ? `- Linked guide reference: **${sec.title}**.` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        targetTab: 'References',
        applyPayload: { referenceNote: wording },
      };
    }

    case 'identify-gaps': {
      const gapList =
        gaps.length > 0
          ? gaps.map((g) => `Bridge ${g}: state current exposure honestly and map an adjacent tool workflow.`)
          : [
              'No missing technical keywords detected yet — paste the full job specification in Target Settings for a sharper gap check.',
            ];
      return {
        actionId,
        title: 'Qualification gap comparison',
        summary: `${gaps.length} gap signals found against ${snapshot.skills.length} tracked skills`,
        markdown: [
          `### Skills Graph comparison — ${position}`,
          '',
          `**Verified / matched strengths:** ${matched.length ? matched.join(', ') : 'None matched yet'}`,
          '',
          '**Gaps & ramp angles:**',
          ...gapList.map((g) => `- ${g}`),
        ].join('\n'),
        targetTab: 'Overview',
        applyPayload: { gaps: gaps.length ? gaps : [] },
      };
    }

    case 'generate-followup': {
      const topReq = session.structuredItems.find((i) => i.category === 'requirement')?.text;
      const body = [
        `Subject: Thank you — ${position} interview (${snapshot.candidateName})`,
        '',
        `Hi [Interviewer Name],`,
        '',
        `Thank you for taking time to speak with me today about the ${position} position at ${company}. I appreciated learning more about your team's workflow and what matters most in the first few months.`,
        topReq
          ? `\nOur conversation reinforced my interest in supporting ${topReq.charAt(0).toLowerCase() + topReq.slice(1)}`
          : `\nI left the conversation genuinely excited about contributing organized execution and reliable follow-through to your team.`,
        '',
        `Please let me know if I can share any additional work samples or information as you move forward with next steps.`,
        '',
        `Best regards,`,
        snapshot.candidateName,
      ].join('\n');
      return {
        actionId,
        title: 'Employer-safe follow-up draft',
        summary: 'Thank-you message stripped of all private notes',
        markdown: body,
        targetTab: 'Follow-up',
        applyPayload: { followUpDraft: body },
      };
    }

    case 'evaluate-alignment': {
      const missing = ALIGNMENT_CRITERIA.filter(
        ({ key }) => typeof session.ratings[key] !== 'number'
      );
      const breakdown = ALIGNMENT_CRITERIA.map(({ key, weight }) => {
        const val = session.ratings[key];
        return `- **${key}** (${weight}%): ${typeof val === 'number' ? `${val}/5` : 'Not rated yet'}`;
      });
      return {
        actionId,
        title: 'Career alignment summary',
        summary:
          metrics.fitPct !== null
            ? `Weighted employer fit: ${metrics.fitPct}% (all 8 criteria rated)`
            : `${8 - missing.length}/8 criteria rated — score remaining items to calculate fit`,
        markdown: [
          `### Weighted evaluation — ${company}`,
          '',
          ...breakdown,
          '',
          metrics.fitPct !== null
            ? `**Calculated fit score:** ${metrics.fitPct}%`
            : `**Remaining to clarify in the interview:** ${missing.map((m) => m.key).join(', ')}.`,
        ].join('\n'),
        targetTab: 'Career alignment',
      };
    }

    case 'create-tasks': {
      const candidateTasks: string[] = [];
      if (gaps.length > 0) {
        candidateTasks.push(`Review quick fundamentals and terminology for ${gaps.slice(0, 2).join(' and ')}`);
      }
      if (metrics.answeredCount < 5) {
        candidateTasks.push(`Finish talking points for core interview questions (${company})`);
      }
      if (!session.followUp.trim()) {
        candidateTasks.push(`Customize and schedule thank-you follow-up for ${position} at ${company}`);
      }
      if (session.pinnedProjectIds.length === 0 && snapshot.projects.length > 0) {
        candidateTasks.push(`Pin 2 relevant portfolio projects for ${company} interview walkthrough`);
      }
      if (candidateTasks.length === 0) {
        candidateTasks.push(`Run one timed 10-minute rehearsal in Practice mode for ${position}`);
      }
      return {
        actionId,
        title: 'Suggested development & prep tasks',
        summary: `${candidateTasks.length} actionable tasks ready to sync to Career Engine`,
        markdown: candidateTasks.map((t) => `- [ ] ${t}`).join('\n'),
        targetTab: 'Interview review',
        applyPayload: { tasks: candidateTasks },
      };
    }

    case 'generate-report': {
      const md = buildExportMarkdown(session, 'employer-safe');
      return {
        actionId,
        title: 'Interview summary report (employer-safe)',
        summary: 'Compiled snapshot excluding private history risks and concerns',
        markdown: md,
        targetTab: 'Interview review',
      };
    }

    default:
      return {
        actionId,
        title: 'Session update',
        summary: 'Completed successfully.',
        markdown: '',
      };
  }
}

export async function runInterviewAction(
  actionId: InterviewActionId,
  session: InterviewSession,
  snapshot: SharedCareerSnapshot,
  sections: KnowledgeSection[]
): Promise<ActionDraftEntry> {
  const local = buildLocalDraft(actionId, session, snapshot, sections);
  const canTryAi = actionId !== 'save-session' && actionId !== 'export-notes' && actionId !== 'generate-report';

  if (canTryAi) {
    const systemPrompt =
      'You are a grounded, factual career interview preparation assistant. Never fabricate employers, dates, or achievements. Keep drafts concise, professional, and structured in plain Markdown.';
    const context = [
      `Candidate: ${snapshot.candidateName} (${snapshot.headline})`,
      `Company: ${session.company || 'Not specified'}`,
      `Position: ${session.position || 'Not specified'}`,
      `Location: ${session.location || 'Not specified'}`,
      `Tracked skills: ${snapshot.skills.slice(0, 20).map((s) => s.name).join(', ') || 'None listed'}`,
      session.jobPosting ? `Job posting excerpt:\n${session.jobPosting.slice(0, 1800)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const aiResult = await tryConfiguredAiCompletion(
      systemPrompt,
      `Task: ${local.title}\n\n${context}\n\nBaseline structure to improve using only facts above:\n${local.markdown}`
    );

    if (aiResult) {
      return {
        id: makeId('act'),
        ...local,
        markdown: aiResult.text,
        source: 'ai',
        providerLabel: aiResult.providerLabel,
        createdAt: new Date().toISOString(),
      };
    }
  }

  return {
    id: makeId('act'),
    ...local,
    source: 'local',
    providerLabel: 'Structured local draft',
    createdAt: new Date().toISOString(),
  };
}
