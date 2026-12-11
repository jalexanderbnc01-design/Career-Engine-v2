import type { SharedCareerSnapshot, TargetSettingsPayload } from '../interview/types';

export type NodeKind = 'position' | 'assessment' | 'development';

export type NodeStatus = 'done' | 'current' | 'planned' | 'blocked' | 'foundation';

export type CareerTrack = 'All' | 'Architecture' | 'Product design' | 'Software' | 'Business';

export type NoteType =
  | 'Strategy'
  | 'Checklist'
  | 'Financial'
  | 'Research'
  | 'Qualifications'
  | 'Risk'
  | 'Decision'
  | 'Business'
  | 'Document'
  | 'Reflection'
  | 'Training';

export type LinkType =
  | 'Reference'
  | 'Requirement'
  | 'Alternative'
  | 'Dependency'
  | 'Risk'
  | 'Financial'
  | 'Progression';

export type RouteStatus = 'Planned' | 'Active' | 'Paused' | 'Completed' | 'Blocked';

export type RoutePriority = 'Low' | 'Medium' | 'High';

export type RouteScope = 'all' | 'active' | 'compare';

export type CompletionFilter = 'all' | 'done' | 'pending';

export type MatrixTool = 'select' | 'pan' | 'connect';

export type RouteMode = '' | 'waypoint' | 'note';

export type CareerPlanTab =
  | 'Route overview'
  | 'Progression matrix'
  | 'Route planner'
  | 'Route comparison'
  | 'Career paths'
  | 'Assessments'
  | 'Development'
  | 'Milestones'
  | 'History'
  | 'Financial'
  | 'Business'
  | 'Knowledge'
  | 'Canvas editor';

export interface PlanTask {
  text: string;
  done: boolean;
  syncedId?: string;
}

export interface EvidenceLink {
  id: string;
  kind: 'profile' | 'resume' | 'portfolio';
  sourceId: string;
  label: string;
  detail?: string;
  url?: string;
}

export interface PlanNode {
  id: string;
  type: NodeKind;
  level: number;
  title: string;
  sub: string;
  status: NodeStatus;
  track: CareerTrack;
  x: number;
  y: number;
  w: number;
  h: number;
  notes: string;
  evidence: string;
  duration: string;
  tasks: PlanTask[];
  source?: string;
  evidenceLinks?: EvidenceLink[];
}

export interface PlanEdge {
  from: string;
  to: string;
  vertical?: boolean;
  custom?: boolean;
}

export interface RouteNoteLink {
  to: string;
  type: LinkType;
  auto?: boolean;
}

export interface RouteNote {
  id: string;
  title: string;
  body: string;
  type: NoteType;
  x: number;
  y: number;
  w: number;
  h: number;
  collapsed: boolean;
  autoLink: boolean;
  links: RouteNoteLink[];
  tasks: PlanTask[];
}

export interface FinanceRecord {
  savings: number | null;
  living: number | null;
  operating: number | null;
  revenue: number | null;
}

export interface CareerRoute {
  id: string;
  name: string;
  color: string;
  waypoints: string[];
  objective: string;
  notes: RouteNote[];
  visible: boolean;
  locked: boolean;
  status: RouteStatus;
  priority: RoutePriority;
  duration: string;
  risks: string;
  documents: string;
  comparison: Record<string, string>;
  finance?: FinanceRecord;
}

export interface RouteLayers {
  base: boolean;
  notes: boolean;
  links: boolean;
  paths: boolean;
}

export interface RouteFilters {
  dim: boolean;
  dependencies: boolean;
  completion: CompletionFilter;
}

export interface CareerPlanState {
  nodes: PlanNode[];
  edges: PlanEdge[];
  md: string;
  finance: FinanceRecord;
  selected: string | null;
  locked: boolean;
  inspector: boolean;
  width: number;
  tab: CareerPlanTab;
  filter: 'All paths' | Exclude<CareerTrack, 'All'>;
  routes: CareerRoute[];
  activeRoute: string | null;
  routeLayers: RouteLayers;
  routeScope: RouteScope;
  compareIds: string[];
  routeFilters: RouteFilters;
  notesGutterCollapsed?: boolean;
}

export interface RouteInspectTarget {
  route: string;
  note: string | null;
}

export interface RouteStats {
  blocks: number;
  stages: number;
  assessments: number;
  development: number;
  total: number;
  done: number;
  pct: number;
  next: string;
}

export interface JobRouteAssignment {
  jobId: string;
  company: string;
  position: string;
  location: string;
  status: string;
  source: 'columbus-jobs' | 'opportunity' | 'application' | 'manual';
  description?: string;
  routeIds: string[];
  updatedAt: string;
}

export type JobRouteMap = Record<string, JobRouteAssignment>;

export interface IncomingJobRoutePayload {
  id?: string;
  company: string;
  position: string;
  location?: string;
  status?: string;
  description?: string;
  source?: JobRouteAssignment['source'];
  routeId?: string;
  seedIndex?: number;
  openAfterAssign?: boolean;
}

export interface CareerPlanSummary {
  activeRouteId: string | null;
  activeRouteName: string;
  activeRouteColor: string;
  activeRouteStatus: string;
  currentStageCode: string;
  currentStageTitle: string;
  stagesCount: number;
  doneCriteria: number;
  totalCriteria: number;
  progressPct: number;
  nextMilestone: string;
  routeCount: number;
  assignedJobsCount: number;
  routesList: Array<{ id: string; name: string; color: string; status: string }>;
  updatedAt: string;
}

export interface InterviewGapSignal {
  id: string;
  text: string;
  kind: 'gap' | 'concern' | 'task';
  company: string;
  position: string;
  done?: boolean;
}

export interface ProfileEvidenceOption {
  id: string;
  kind: 'profile' | 'resume' | 'portfolio';
  sourceId: string;
  label: string;
  detail: string;
  url?: string;
}

export interface SharedJobOption {
  id: string;
  company: string;
  position: string;
  location: string;
  status: string;
  description: string;
  source: JobRouteAssignment['source'];
}

export interface CareerPlanContextData {
  snapshot: SharedCareerSnapshot;
  evidenceOptions: ProfileEvidenceOption[];
  interviewGaps: InterviewGapSignal[];
  interviewSessionCount: number;
  interviewAvgPrepPct: number | null;
  jobs: SharedJobOption[];
}

export interface MdSection {
  title: string;
  text: string;
  index: number;
}

export type CareerPlanActionId =
  | 'create-route'
  | 'analyze-route'
  | 'identify-gaps'
  | 'generate-dev-plan'
  | 'evaluate-readiness'
  | 'review-advancement'
  | 'generate-tasks'
  | 'compare-strategies'
  | 'evaluate-financial'
  | 'review-business'
  | 'generate-report'
  | 'save-plan'
  | 'export-markdown'
  | 'export-json'
  | 'print-matrix';

export interface CareerPlanDraftEntry {
  id: string;
  actionId: CareerPlanActionId;
  title: string;
  summary: string;
  markdown: string;
  source: 'ai' | 'local';
  providerLabel: string;
  createdAt: string;
  targetTab?: CareerPlanTab;
  applyTasks?: string[];
  applyNote?: { title: string; type: NoteType; body: string; tasks?: string[] };
}

export interface CareerPlanExportSnapshot {
  title: string;
  markdown: string;
  json: string;
  activeRoute: string;
  currentStage: string;
  employerSafe: boolean;
}

export interface CareerEngineCareerPlanBridge {
  getTargetSettings: () => TargetSettingsPayload;
  getOuterPanelsCollapsed: () => { left: boolean; right: boolean };
  setOuterPanelsCollapsed: (state: { left?: boolean; right?: boolean }) => void;
  openTab: (tabId: string) => void;
  openSettings: (section?: string) => void;
  sendToAiChat: (prompt: string, context?: string) => void;
  notifyToast: (kind: 'success' | 'info' | 'error', message: string) => void;
  getShellStorageItem: (key: string) => string | null;
  setShellStorageItem: (key: string, value: string) => void;
  onSummaryUpdated?: (summary: CareerPlanSummary) => void;
  openInterviewForJob?: (job: {
    id?: string;
    company: string;
    position: string;
    location?: string;
    description?: string;
    source?: string;
  }) => void;
}

export interface MountedCareerPlanHandle {
  updateBridge: (bridge: CareerEngineCareerPlanBridge) => void;
  notifyTargetSettings: (payload: TargetSettingsPayload) => void;
  runAction: (actionId: CareerPlanActionId) => void;
  getExportSnapshot: (mode: 'employer-safe' | 'internal-backup') => CareerPlanExportSnapshot;
  openRoute: (routeId?: string, tab?: CareerPlanTab) => void;
  assignJob: (payload: IncomingJobRoutePayload) => void;
  refreshExternalContext: () => void;
  setActiveVisible: (visible: boolean) => void;
  unmount: () => void;
}
