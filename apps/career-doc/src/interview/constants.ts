import {
  CanvasCategory,
  CanvasNode,
  CanvasLink,
  CommunicationFramework,
  InterviewActionId,
  InterviewMode,
  InterviewNavTab,
  InterviewQuestionItem,
  ManagedWindowId,
  RightDockTab,
  WindowManagerState,
  WorkspacePresetId,
} from './types';

export const CORE_QUESTIONS: Omit<InterviewQuestionItem, 'answer'>[] = [
  {
    id: 'q-intro',
    question: 'Tell me about yourself.',
    sourceCode: '11.08',
    hint: 'Introduce your technical background, relevant strengths, and career direction cleanly.',
  },
  {
    id: 'q-why-role',
    question: 'Why do you want this role?',
    sourceCode: '14.03',
    hint: 'Connect your verified skills and project work directly to the stated responsibilities.',
  },
  {
    id: 'q-leave',
    question: 'Why did you leave your previous position?',
    sourceCode: '13.05',
    hint: 'Be factual, concise, and accountable. Highlight lessons learned and concrete improvement.',
    isPrivate: true,
  },
  {
    id: 'q-supervisor',
    question: 'Can we contact your former supervisor?',
    sourceCode: '13.06',
    hint: 'Offer honest approved references and ask about standard HR verification when appropriate.',
    isPrivate: true,
  },
  {
    id: 'q-remote',
    question: 'How do you manage remote work?',
    sourceCode: '11.04',
    hint: 'Describe daily routines, asynchronous communication habits, and reliable delivery examples.',
  },
  {
    id: 'q-skill-gap',
    question: 'What if you lack a required skill?',
    sourceCode: '12.02',
    hint: 'Be transparent about the gap, point to adjacent fluency, and share a concrete ramp plan.',
  },
  {
    id: 'q-tenure',
    question: 'How long do you intend to stay?',
    sourceCode: '14.07',
    hint: 'Commit to contributing seriously to the role without making promises you cannot keep.',
  },
  {
    id: 'q-difficult',
    question: 'Describe a difficult project.',
    sourceCode: '11.02',
    hint: 'Walk through a real situation, task, action, and measurable outcome calmly.',
  },
  {
    id: 'q-ask-employer',
    question: 'What questions do you have for us?',
    sourceCode: '12.02',
    hint: 'Ask about 90-day expectations, feedback cadence, onboarding support, and next steps.',
  },
];

export const NAV_GROUPS: Array<{ label: string; items: InterviewNavTab[] }> = [
  {
    label: 'Preparation',
    items: ['Overview', 'Question & answer bank', 'Communication', 'Career alignment'],
  },
  {
    label: 'Records',
    items: ['Employment history', 'References'],
  },
  {
    label: 'Execution',
    items: ['Practice', 'Interview review', 'Follow-up'],
  },
  {
    label: 'Reference',
    items: ['Knowledge base'],
  },
];

export const INTERVIEW_MODES: InterviewMode[] = [
  'Prepare',
  'Practice',
  'Live',
  'Review',
  'Follow-up',
  'Offer evaluation',
];

export const MODE_TARGET_TAB: Record<InterviewMode, InterviewNavTab> = {
  Prepare: 'Overview',
  Practice: 'Practice',
  Live: 'Question & answer bank',
  Review: 'Interview review',
  'Follow-up': 'Follow-up',
  'Offer evaluation': 'Career alignment',
};

export const TAB_SOURCE_CODE: Record<InterviewNavTab, string> = {
  Overview: '10.07',
  'Question & answer bank': '11.08',
  'Employment history': '13.05',
  References: '13.06',
  Communication: '12.06',
  'Career alignment': '14.03',
  Practice: '11.02',
  'Interview review': '11.03',
  'Follow-up': '12.03',
  'Knowledge base': '12.08',
};

export const TAB_AWARENESS_HINT: Record<InterviewNavTab, string> = {
  Overview: 'Anchor the role around three concrete employer requirements before drafting extra answers.',
  'Question & answer bank': 'Keep spoken answers under 90 seconds unless invited to go deeper on technical detail.',
  'Employment history': 'Private workspace. Separate verified facts from personal reflections before any call.',
  References: 'Confirm permission and context with each reference before sharing contact details.',
  Communication: 'Build from real actions and outcomes; insert a verified guide template when helpful.',
  'Career alignment': 'Rate every criterion 1–5 honestly. Weighted fit unlocks once all eight are scored.',
  Practice: 'Hide guidance prompts, run the timer, and note where your wording felt rushed or vague.',
  'Interview review': 'Capture employer answers and gaps within an hour while specifics are still accurate.',
  'Follow-up': 'Employer-safe messages exclude private employment concerns and internal quick notes.',
  'Knowledge base': 'Search sections, check off readiness items, insert templates, or restore earlier snapshots.',
};

export const ALIGNMENT_CRITERIA: Array<{ key: string; weight: number }> = [
  { key: 'Compensation', weight: 20 },
  { key: 'Remote accessibility', weight: 20 },
  { key: 'Career alignment', weight: 15 },
  { key: 'Stability', weight: 15 },
  { key: 'Work environment', weight: 10 },
  { key: 'Skill development', weight: 10 },
  { key: 'Career mobility', weight: 5 },
  { key: 'Benefits', weight: 5 },
];

export const PREP_CHECKLIST: string[] = [
  'Review job description',
  'Research employer',
  'Prepare introduction',
  'Review departure explanations',
  'Confirm references',
  'Prepare employer questions',
  'Test interview equipment',
  'Confirm interview time',
];

export const COMMUNICATION_FRAMEWORKS: Record<CommunicationFramework, string[]> = {
  STAR: ['Situation', 'Task', 'Action', 'Result'],
  Accountability: ['Event', 'Responsibility', 'Lesson', 'Improvement'],
  Technical: ['Problem', 'Process', 'Tools', 'Result'],
  Qualification: ['Requirement', 'Experience', 'Evidence'],
  'Career transition': ['Experience', 'Direction', 'Opportunity'],
  Reapplication: ['Interest', 'Feedback', 'Development', 'Future contact'],
  Negotiation: ['Requirement', 'Reasoning', 'Proposal'],
};

export const MANAGED_WINDOW_IDS: ManagedWindowId[] = [
  'resume',
  'portfolio',
  'canvas',
  'knowledge',
  'notebook',
];

export const MANAGED_WINDOW_LABELS: Record<ManagedWindowId, string> = {
  resume: 'Resume',
  portfolio: 'Portfolio',
  canvas: 'Canvas',
  knowledge: 'Knowledge',
  notebook: 'Notebook',
};

export const WINDOW_TO_RIGHT_TAB: Record<ManagedWindowId, RightDockTab> = {
  resume: 'Resume',
  portfolio: 'Portfolio',
  canvas: 'Canvas',
  knowledge: 'Knowledge',
  notebook: 'Notebook',
};

export const RIGHT_DOCK_BASE_TABS: RightDockTab[] = [
  'Awareness',
  'Canvas',
  'Notebook',
  'Questions',
  'Documents',
  'Knowledge',
  'Tasks',
];

export const CANVAS_CATEGORIES: CanvasCategory[] = [
  'General',
  'Question',
  'Employer answer',
  'Requirement',
  'Concern',
  'Follow-up',
  'Opportunity',
];

export const CANVAS_CATEGORY_STYLE: Record<
  CanvasCategory,
  { surface: string; border: string; label: string }
> = {
  General: { surface: '#1F2329', border: '#383F4B', label: '#CBD2DC' },
  Question: { surface: '#262319', border: '#6B5823', label: '#F3CF72' },
  'Employer answer': { surface: '#18232E', border: '#2D5982', label: '#8BC4F9' },
  Requirement: { surface: '#162620', border: '#25674D', label: '#5EE0AA' },
  Concern: { surface: '#2B1B1D', border: '#7A3139', label: '#F598A1' },
  'Follow-up': { surface: '#221D2D', border: '#594285', label: '#C4AEFA' },
  Opportunity: { surface: '#162526', border: '#266568', label: '#6AD8DC' },
};

export interface WorkspacePresetDef {
  id: WorkspacePresetId;
  label: string;
  description: string;
}

export const WORKSPACE_PRESETS: WorkspacePresetDef[] = [
  {
    id: 'general-prep',
    label: 'General Interview Preparation',
    description: 'Overview checklist with Knowledge guide docked right',
  },
  {
    id: 'live-interview',
    label: 'Live Interview',
    description: 'Question bank paired with live visual Canvas dock',
  },
  {
    id: 'technical-interview',
    label: 'Technical Interview',
    description: 'Question bank, Resume docked, and floating Portfolio',
  },
  {
    id: 'employment-history',
    label: 'Employment History',
    description: 'Private history records with Awareness source guidance',
  },
  {
    id: 'company-research',
    label: 'Company Research',
    description: 'Knowledge library paired with visual mapping Canvas',
  },
  {
    id: 'offer-evaluation',
    label: 'Offer Evaluation',
    description: 'Weighted alignment scorecard with Notebook docked',
  },
  {
    id: 'interview-review',
    label: 'Interview Review',
    description: 'Post-call debrief alongside private Notebook',
  },
  {
    id: 'focus-mode',
    label: 'Focus Mode',
    description: 'Collapse outer Career Engine rails and inner side panes',
  },
];

export type CanvasTemplateId = 'breakdown' | 'star-map' | 'offer-compare' | 'company-research';

export function buildCanvasTemplate(templateId: CanvasTemplateId): {
  notes: CanvasNode[];
  links: CanvasLink[];
} {
  const stamp = Date.now().toString(36);
  const mk = (
    suffix: string,
    kind: CanvasNode['kind'],
    category: CanvasCategory,
    text: string,
    x: number,
    y: number,
    w = 210,
    h = 112
  ): CanvasNode => ({
    id: `cn-${stamp}-${suffix}`,
    kind,
    category,
    text,
    x,
    y,
    w,
    h,
  });

  if (templateId === 'star-map') {
    const s = mk('s', 'sticky', 'General', 'Situation\nScope, team context, and initial constraint.', 36, 48);
    const t = mk('t', 'sticky', 'Requirement', 'Task\nYour exact ownership and deliverable.', 280, 48);
    const a = mk('a', 'sticky', 'Opportunity', 'Action\nKey decisions, tools, and tradeoffs made.', 36, 200);
    const r = mk('r', 'sticky', 'Employer answer', 'Result\nVerified outcome, metrics, and lesson.', 280, 200);
    return {
      notes: [s, t, a, r],
      links: [
        { id: `cl-${stamp}-1`, from: s.id, to: t.id },
        { id: `cl-${stamp}-2`, from: t.id, to: a.id },
        { id: `cl-${stamp}-3`, from: a.id, to: r.id },
      ],
    };
  }

  if (templateId === 'offer-compare') {
    const f = mk('f', 'frame', 'General', 'Offer Decision Frame', 24, 24, 520, 320);
    const c = mk('c', 'sticky', 'Requirement', 'Compensation & Benefits\nBase, bonus, PTO, health.', 48, 72, 215, 108);
    const rm = mk('rm', 'sticky', 'Opportunity', 'Remote & Schedule\nHours, flexibility, commute.', 295, 72, 215, 108);
    const rk = mk('rk', 'sticky', 'Concern', 'Risks & Questions\nExpectations, stability, scope.', 48, 208, 215, 108);
    const nx = mk('nx', 'sticky', 'Follow-up', 'Negotiation Ask\nPriority point and response date.', 295, 208, 215, 108);
    return {
      notes: [f, c, rm, rk, nx],
      links: [{ id: `cl-${stamp}-1`, from: rk.id, to: nx.id }],
    };
  }

  if (templateId === 'company-research') {
    const core = mk('core', 'shape', 'General', 'Target Employer\nCore services & clients', 176, 36, 208, 92);
    const p = mk('p', 'sticky', 'Requirement', 'Team Priorities\nActive projects & software stack', 32, 168);
    const o = mk('o', 'sticky', 'Opportunity', 'Where I Add Value\nMatched skills & proof pieces', 278, 168);
    const q = mk('q', 'sticky', 'Question', 'Smart Questions\n90-day success & workflow gaps', 154, 314, 232, 104);
    return {
      notes: [core, p, o, q],
      links: [
        { id: `cl-${stamp}-1`, from: core.id, to: p.id },
        { id: `cl-${stamp}-2`, from: core.id, to: o.id },
        { id: `cl-${stamp}-3`, from: p.id, to: q.id },
        { id: `cl-${stamp}-4`, from: o.id, to: q.id },
      ],
    };
  }

  // Default: interview breakdown
  const req = mk('req', 'sticky', 'Requirement', 'Core Role Requirement\nWhat problem are they hiring to solve?', 36, 40);
  const q = mk('q', 'sticky', 'Question', 'Key Question Asked\nCapture phrasing verbatim.', 284, 40);
  const ans = mk('ans', 'sticky', 'Employer answer', 'Employer Answer\nTeam signal, expectations, stack.', 36, 188);
  const con = mk('con', 'sticky', 'Concern', 'Private Concern / Gap\nClarify or verify after call.', 284, 188);
  const fu = mk('fu', 'sticky', 'Follow-up', 'Follow-Up Action\nThank-you point, artifact, deadline.', 160, 336, 224, 104);
  return {
    notes: [req, q, ans, con, fu],
    links: [
      { id: `cl-${stamp}-1`, from: req.id, to: q.id },
      { id: `cl-${stamp}-2`, from: q.id, to: ans.id },
      { id: `cl-${stamp}-3`, from: ans.id, to: fu.id },
      { id: `cl-${stamp}-4`, from: con.id, to: fu.id },
    ],
  };
}

export const DEFAULT_WINDOW_MANAGER: WindowManagerState = {
  version: 1,
  places: {
    resume: 'closed',
    portfolio: 'closed',
    canvas: 'dock-right',
    knowledge: 'closed',
    notebook: 'closed',
  },
  lastOpenPlace: {
    resume: 'float',
    portfolio: 'float',
    canvas: 'dock-right',
    knowledge: 'dock-right',
    notebook: 'dock-right',
  },
  rects: {
    resume: { x: 48, y: 40, w: 460, h: 460 },
    portfolio: { x: 104, y: 68, w: 480, h: 460 },
    canvas: { x: 76, y: 48, w: 580, h: 480 },
    knowledge: { x: 132, y: 60, w: 480, h: 460 },
    notebook: { x: 168, y: 88, w: 410, h: 400 },
  },
  zOrder: ['resume', 'portfolio', 'canvas', 'knowledge', 'notebook'],
  pinned: {
    resume: false,
    portfolio: false,
    canvas: false,
    knowledge: false,
    notebook: false,
  },
  maximized: null,
  rightTab: 'Awareness',
  rightWidth: 380,
  rightMaximized: false,
  navWidth: 220,
  leftDockWidth: 310,
  bottomDockHeight: 240,
};

export interface InterviewActionDef {
  id: InterviewActionId;
  label: string;
  group: 'Prepare' | 'Positioning' | 'Follow-through' | 'Session';
  shortTag: string;
}

export const INTERVIEW_ACTIONS: InterviewActionDef[] = [
  { id: 'analyze-requirements', label: 'Analyze job requirements', group: 'Prepare', shortTag: 'PARSE' },
  { id: 'generate-questions', label: 'Generate interview questions', group: 'Prepare', shortTag: 'Q&A' },
  { id: 'identify-gaps', label: 'Identify qualification gaps', group: 'Prepare', shortTag: 'GAPS' },
  { id: 'build-responses', label: 'Build professional responses', group: 'Positioning', shortTag: 'DRAFT' },
  { id: 'review-history', label: 'Review employment history', group: 'Positioning', shortTag: 'PRIV' },
  { id: 'prepare-references', label: 'Prepare reference explanations', group: 'Positioning', shortTag: 'REFS' },
  { id: 'generate-followup', label: 'Generate follow-up messages', group: 'Follow-through', shortTag: 'EMAIL' },
  { id: 'evaluate-alignment', label: 'Evaluate career alignment', group: 'Follow-through', shortTag: 'FIT' },
  { id: 'create-tasks', label: 'Create development tasks', group: 'Follow-through', shortTag: 'TASKS' },
  { id: 'generate-report', label: 'Generate interview report', group: 'Session', shortTag: 'BRIEF' },
  { id: 'save-session', label: 'Save interview session', group: 'Session', shortTag: 'SAVE' },
  { id: 'export-notes', label: 'Export interview notes', group: 'Session', shortTag: 'MD' },
];
