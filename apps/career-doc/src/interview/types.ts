export type InterviewMode =
  | 'Prepare'
  | 'Practice'
  | 'Live'
  | 'Review'
  | 'Follow-up'
  | 'Offer evaluation';

export type InterviewNavTab =
  | 'Overview'
  | 'Question & answer bank'
  | 'Employment history'
  | 'References'
  | 'Communication'
  | 'Career alignment'
  | 'Practice'
  | 'Interview review'
  | 'Follow-up'
  | 'Knowledge base';

export type WorkspacePresetId =
  | 'general-prep'
  | 'live-interview'
  | 'technical-interview'
  | 'employment-history'
  | 'company-research'
  | 'offer-evaluation'
  | 'interview-review'
  | 'focus-mode';

export type ManagedWindowId =
  | 'resume'
  | 'portfolio'
  | 'canvas'
  | 'knowledge'
  | 'notebook';

export type WindowPlacement =
  | 'closed'
  | 'dock-right'
  | 'dock-left'
  | 'dock-bottom'
  | 'float'
  | 'min';

export type RightDockTab =
  | 'Awareness'
  | 'Canvas'
  | 'Notebook'
  | 'Questions'
  | 'Documents'
  | 'Knowledge'
  | 'Tasks'
  | 'Resume'
  | 'Portfolio';

export type CanvasCategory =
  | 'General'
  | 'Question'
  | 'Employer answer'
  | 'Requirement'
  | 'Concern'
  | 'Follow-up'
  | 'Opportunity';

export type CanvasNodeKind = 'sticky' | 'text' | 'shape' | 'frame';

export type CanvasTool = 'select' | 'pan' | 'connect';

export type CanvasConvertTarget =
  | 'requirement'
  | 'question'
  | 'employer-response'
  | 'gap'
  | 'concern'
  | 'opportunity'
  | 'follow-up'
  | 'task';

export type CommunicationFramework =
  | 'STAR'
  | 'Accountability'
  | 'Technical'
  | 'Qualification'
  | 'Career transition'
  | 'Reapplication'
  | 'Negotiation';

export type InterviewActionId =
  | 'analyze-requirements'
  | 'generate-questions'
  | 'build-responses'
  | 'review-history'
  | 'prepare-references'
  | 'identify-gaps'
  | 'generate-followup'
  | 'evaluate-alignment'
  | 'generate-report'
  | 'save-session'
  | 'export-notes'
  | 'create-tasks';

export interface InterviewQuestionItem {
  id: string;
  question: string;
  sourceCode: string;
  hint: string;
  answer: string;
  isCustom?: boolean;
  isPrivate?: boolean;
}

export interface StructuredItem {
  id: string;
  text: string;
  category:
    | 'requirement'
    | 'employer-response'
    | 'gap'
    | 'concern'
    | 'opportunity'
    | 'follow-up'
    | 'task';
  isPrivate: boolean;
  done?: boolean;
  syncedToWorkspace?: boolean;
  source?: 'manual' | 'canvas' | 'action' | 'job';
  createdAt: string;
}

export interface ReferenceContact {
  id: string;
  name: string;
  role: string;
  company: string;
  relationship: string;
  contact: string;
  scope: string;
  consentStatus: 'Confirmed' | 'Pending' | 'HR Verification Only';
  notes: string;
}

export interface CanvasNode {
  id: string;
  kind: CanvasNodeKind;
  category: CanvasCategory;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasLink {
  id: string;
  from: string;
  to: string;
}

export interface CanvasState {
  notes: CanvasNode[];
  links: CanvasLink[];
  view: {
    x: number;
    y: number;
    z: number;
  };
}

export interface KnowledgeSection {
  id: string;
  code: string;
  level: number;
  title: string;
  body: string;
  isPrivate: boolean;
}

export interface KnowledgeChecklistItem {
  id: string;
  sectionCode: string;
  sectionTitle: string;
  text: string;
  defaultChecked: boolean;
}

export interface KnowledgeTemplate {
  id: string;
  sectionCode: string;
  sectionTitle: string;
  label: string;
  body: string;
  target: 'follow-up' | 'communication';
}

export interface KnowledgeVersion {
  id: string;
  label: string;
  savedAt: string;
  sectionCount: number;
  charCount: number;
  content: string;
}

export interface ActionDraftEntry {
  id: string;
  actionId: InterviewActionId;
  title: string;
  summary: string;
  markdown: string;
  source: 'ai' | 'local';
  providerLabel: string;
  createdAt: string;
  targetTab?: InterviewNavTab;
  applyPayload?: {
    requirements?: string[];
    questions?: Array<{ question: string; sourceCode: string; hint: string; answer?: string }>;
    gaps?: string[];
    tasks?: string[];
    followUpDraft?: string;
    reviewNote?: string;
    historyNote?: string;
    referenceNote?: string;
    selectedAnswer?: { questionId: string; answer: string };
  };
  applied?: boolean;
}

export interface InterviewSession {
  id: string;
  linkedAppId?: string;
  linkedSource?: 'manual' | 'target-settings' | 'application' | 'opportunity' | 'columbus-jobs' | 'migrated';
  company: string;
  position: string;
  location: string;
  date: string;
  jobPosting: string;
  mode: InterviewMode;
  tab: InterviewNavTab;
  selectedQuestionId: string;
  questions: InterviewQuestionItem[];
  checks: Record<string, boolean>;
  knowledgeChecks: Record<string, boolean>;
  ratings: Record<string, number | ''>;
  requirementsText: string;
  structuredItems: StructuredItem[];
  records: {
    history: string;
    departure: string;
    risks: string;
    references: string;
    verification: string;
    offer: string;
    practice: string;
    improve: string;
    relationship: string;
    quick: string;
    publicPad: string;
  };
  review: string;
  followUp: string;
  framework: CommunicationFramework;
  frameworkParts: Record<string, string>;
  pinnedProjectIds: string[];
  selectedResumeId: string;
  canvas: CanvasState;
  actionDrafts: ActionDraftEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface InterviewStoreState {
  version: 1;
  activeSessionId: string;
  sessions: InterviewSession[];
  knowledgeTitle: string;
  knowledgeMarkdown: string;
  knowledgeVersions: KnowledgeVersion[];
  references: ReferenceContact[];
  employerSafeDefault: boolean;
  migratedLegacyIcc: boolean;
}

export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WindowManagerState {
  version: 1;
  places: Record<ManagedWindowId, WindowPlacement>;
  lastOpenPlace: Record<ManagedWindowId, Exclude<WindowPlacement, 'closed' | 'min'>>;
  rects: Record<ManagedWindowId, WindowRect>;
  zOrder: ManagedWindowId[];
  pinned: Record<ManagedWindowId, boolean>;
  maximized: ManagedWindowId | null;
  rightTab: RightDockTab;
  rightWidth: number;
  rightMaximized: boolean;
  navWidth: number;
  leftDockWidth: number;
  bottomDockHeight: number;
}

export interface UiCollapseState {
  navCollapsed: boolean;
  rightCollapsed: boolean;
  focusMode: boolean;
  groups: Record<string, boolean>;
  cards: Record<string, boolean>;
}

export interface QuickDocRecord {
  slot: 'resume' | 'portfolio';
  name: string;
  type: string;
  size: number;
  updatedAt: string;
  blob: Blob;
}

export interface TargetSettingsPayload {
  companyName: string;
  jobTitle: string;
  location: string;
  jobPosting: string;
  resumeStyle: string;
  tone: string;
}

export interface LaunchJobPayload {
  id?: string;
  company: string;
  position: string;
  location?: string;
  description?: string;
  source?: InterviewSession['linkedSource'];
}

export interface SharedResumeSummary {
  id: string;
  title: string;
  source: 'Career Doc' | 'Canonical Profile' | 'Main UI';
  headline: string;
  summary: string;
  skills: string[];
  experience: Array<{
    role: string;
    company: string;
    period: string;
    bullets: string[];
  }>;
  updatedAt?: string;
}

export interface SharedProjectSummary {
  id: string;
  title: string;
  category: string;
  summary: string;
  tools: string[];
  outcome: string;
  url: string;
  source: 'Main UI' | 'Canonical Profile';
}

export interface SharedSkillSummary {
  name: string;
  category: string;
  level: string;
  verified: boolean;
}

export interface SharedOpportunitySummary {
  id: string;
  company: string;
  position: string;
  location: string;
  status: string;
  description: string;
  kind: 'application' | 'opportunity';
}

export interface SharedCareerSnapshot {
  candidateName: string;
  headline: string;
  location: string;
  activeTargetRole: string;
  resumes: SharedResumeSummary[];
  projects: SharedProjectSummary[];
  skills: SharedSkillSummary[];
  opportunities: SharedOpportunitySummary[];
  aiProviderName: string;
  aiModelName: string;
}

export interface CareerEngineInterviewBridge {
  getTargetSettings: () => TargetSettingsPayload;
  syncTargetSettings: (patch: Partial<TargetSettingsPayload>) => void;
  getOuterPanelsCollapsed: () => { left: boolean; right: boolean };
  setOuterPanelsCollapsed: (state: { left: boolean; right: boolean }) => void;
  openTab: (tabId: string) => void;
  openSettings: (section?: string) => void;
  sendToAiChat: (prompt: string, contextText?: string) => void;
  showToast: (type: 'success' | 'error' | 'info', text: string) => void;
  getShellStorageItem: (key: string) => string | null;
  setShellStorageItem: (key: string, value: string) => void;
  onAnalyticsUpdated?: (summary: InterviewAnalyticsSummary) => void;
}

export interface InterviewAnalyticsSummary {
  sessionCount: number;
  averagePreparationPct: number;
  averageFitScorePct: number | null;
  totalAnsweredQuestions: number;
  totalTasksSynced: number;
  activeCompany: string;
  activePosition: string;
  updatedAt: string;
}

export interface MountedInterviewHandle {
  updateBridge: (nextBridge: CareerEngineInterviewBridge) => void;
  notifyTargetSettings: (payload: TargetSettingsPayload) => void;
  runAction: (actionId: InterviewActionId) => void;
  getExportSnapshot: (mode?: 'employer-safe' | 'internal-backup') => {
    title: string;
    markdown: string;
    json: string;
    company: string;
    position: string;
    employerSafe: boolean;
  };
  openJobSession: (job: LaunchJobPayload) => void;
  setActiveVisible: (visible: boolean) => void;
  unmount: () => void;
}
