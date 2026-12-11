import type {
  CareerPlanTab,
  CareerTrack,
  LinkType,
  NodeStatus,
  NoteType,
  RoutePriority,
  RouteStatus,
} from './types';

export const MATRIX_W = 1120;
export const MATRIX_H = 838;
export const ROW_H = 55;
export const GRID_TOP_Y = 74;
export const ROUTE_GUTTER = 330;

export const STORAGE_KEY = 'career-progression-workspace-v1';
export const JOB_ROUTES_KEY = 'career_engine_career_plan_job_routes_v1';
export const SUMMARY_KEY = 'career_engine_career_plan_summary_v1';
export const TASKS_KEY = 'career_engine_career_plan_tasks_v1';

export function rowY(level: number): number {
  return GRID_TOP_Y + (12 - level) * ROW_H;
}

export const MATRIX_COLUMNS: Array<{ x: number; w: number; label: string }> = [
  { x: 0, w: 64, label: 'GRADE' },
  { x: 64, w: 260, label: 'POSITION / CAREER STAGE' },
  { x: 324, w: 350, label: 'ASSESSMENT' },
  { x: 674, w: 446, label: 'TRAINING & DEVELOPMENT' },
];

export const ASSESSMENT_DEFS: Record<string, [string, string]> = {
  PR: ['Performance review', 'Review completed work and documented performance.'],
  TA: ['Technical assessment', 'Demonstrate technical competence with practical evidence.'],
  PA: ['Portfolio assessment', 'Review completed projects and permitted work samples.'],
  CA: ['Communication assessment', 'Practice concise, professional communication.'],
  RR: ['Reputation review', 'Verify reference status and prepare accurate explanations.'],
  IR: ['Interview readiness', 'Prepare interview responses, resume and references.'],
  FA: ['Financial assessment', 'Review income, costs, savings and financial runway.'],
  QA: ['Qualification assessment', 'Compare verified skills against requirements.'],
  MV: ['Market validation', 'Collect evidence of customer demand and willingness to pay.'],
  BR: ['Business readiness', 'Review operating plan, legal requirements and revenue.'],
  LR: ['Leadership review', 'Review delegation, decision-making and management.'],
  RA: ['Risk assessment', 'Identify dependencies, risks and mitigation.'],
};

export const DEVELOPMENT_DEFS: Record<string, string> = {
  EDR: 'Employment development & recovery',
  PSD: 'Professional skills development',
  TSD: 'Technical skills development',
  DDP: 'Design development program',
  PDP: 'Portfolio development program',
  FDP: 'Financial development program',
  FSP: 'Freelance services program',
  BDP: 'Business development program',
  BVP: 'Business validation program',
  LMP: 'Leadership & management program',
  BOP: 'Business operations program',
  BEP: 'Business expansion program',
};

export interface GradeSeedEntry {
  level: number;
  title: string;
  sub: string;
  status: NodeStatus;
  assessments: string[];
  development: string[];
  tasks: string[];
  track: CareerTrack;
}

export const GRADE_SEED: GradeSeedEntry[] = [
  {
    level: 12,
    title: 'Business group owner',
    sub: 'Long-term aspiration',
    status: 'planned',
    assessments: ['BR', 'LR', 'RA'],
    development: ['BEP', 'LMP'],
    tasks: [
      'Demonstrate sustainable operations',
      'Validate expansion before committing resources',
    ],
    track: 'Business',
  },
  {
    level: 11,
    title: 'Established business owner',
    sub: 'Sustainable operations',
    status: 'planned',
    assessments: ['FA', 'BR', 'PR'],
    development: ['BOP', 'LMP'],
    tasks: [
      'Demonstrate repeat revenue and profitability',
      'Maintain operating reserves and documented workflows',
    ],
    track: 'Business',
  },
  {
    level: 10,
    title: 'Founder / managing director',
    sub: 'Full-time ownership transition',
    status: 'planned',
    assessments: ['FA', 'BR', 'RA'],
    development: ['BOP', 'LMP'],
    tasks: [
      'Review runway and sustainable business income',
      'Plan a responsible employment transition',
      'Review applicable registration, licensing and agreements',
    ],
    track: 'Business',
  },
  {
    level: 9,
    title: 'Business founder',
    sub: 'Launch and validation',
    status: 'planned',
    assessments: ['MV', 'BR', 'FA'],
    development: ['BVP', 'BDP'],
    tasks: [
      'Validate a paying customer need',
      'Define offer, pricing and operating costs',
      'Review applicable legal requirements',
    ],
    track: 'Business',
  },
  {
    level: 8,
    title: 'Independent design professional',
    sub: 'Client and project development',
    status: 'planned',
    assessments: ['PR', 'PA', 'FA'],
    development: ['BDP', 'PDP'],
    tasks: [
      'Complete paid client work',
      'Document delivery and customer feedback',
      'Track revenue and costs',
    ],
    track: 'All',
  },
  {
    level: 7,
    title: 'Freelance designer',
    sub: 'Independent income',
    status: 'planned',
    assessments: ['PA', 'QA', 'CA'],
    development: ['FSP', 'PDP'],
    tasks: [
      'Define a service and pricing',
      'Build a client acquisition process',
      'Complete a permitted work sample',
    ],
    track: 'All',
  },
  {
    level: 6,
    title: 'Design specialist',
    sub: 'Technical + creative specialization',
    status: 'planned',
    assessments: ['TA', 'PA', 'PR'],
    development: ['DDP', 'TSD'],
    tasks: [
      'Complete a specialist project',
      'Document design decisions and technical quality',
    ],
    track: 'All',
  },
  {
    level: 5,
    title: 'Architectural / product designer',
    sub: 'Career alignment',
    status: 'planned',
    assessments: ['TA', 'PA', 'QA'],
    development: ['DDP', 'PDP'],
    tasks: [
      'Complete original design projects',
      'Demonstrate relevant technical skills',
      'Prepare a design portfolio',
    ],
    track: 'All',
  },
  {
    level: 4,
    title: 'Remote professional',
    sub: 'Financial and professional stability',
    status: 'planned',
    assessments: ['IR', 'TA', 'PR'],
    development: ['PSD', 'FDP'],
    tasks: [
      'Secure a suitable remote position',
      'Establish consistent income',
      'Document reliable professional performance',
    ],
    track: 'All',
  },
  {
    level: 3,
    title: 'Employment recovery',
    sub: 'Current planning focus',
    status: 'current',
    assessments: ['IR', 'RR', 'CA'],
    development: ['EDR', 'PSD'],
    tasks: [
      'Update resume and prepare interview answers',
      'Identify reliable references and verify policies',
      'Establish a consistent application and follow-up process',
    ],
    track: 'All',
  },
  {
    level: 2,
    title: 'CAD technician — EMH&T',
    sub: 'Previous professional experience',
    status: 'done',
    assessments: ['PR', 'TA', 'RR'],
    development: ['TSD', 'PSD'],
    tasks: [
      'Document responsibilities and permitted evidence',
      'Review professional lessons and reference options',
    ],
    track: 'All',
  },
  {
    level: 1,
    title: 'OSP drafter — Team Fishel',
    sub: 'Previous professional experience',
    status: 'done',
    assessments: ['PR', 'TA', 'QA'],
    development: ['TSD', 'PDP'],
    tasks: [
      'Document drafting accomplishments',
      'Collect permitted evidence of work and skills',
    ],
    track: 'All',
  },
  {
    level: 0,
    title: 'Architecture education',
    sub: 'Educational foundation · paused',
    status: 'foundation',
    assessments: ['QA', 'TA', 'PA'],
    development: ['TSD', 'DDP'],
    tasks: [
      'Confirm remaining coursework and education options',
      'Document academic projects and skills',
    ],
    track: 'All',
  },
];

export const SOURCE_MAP: Record<number, string> = {
  3: '10–13',
  4: '10, 11, 14',
  5: '03, 04',
  7: '04',
  10: '14',
  2: '13',
  1: '13',
  0: '02, 03',
};

export const TAB_NAMES: CareerPlanTab[] = [
  'Route overview',
  'Progression matrix',
  'Route planner',
  'Route comparison',
  'Career paths',
  'Assessments',
  'Development',
  'Milestones',
  'History',
  'Financial',
  'Business',
  'Knowledge',
  'Canvas editor',
];

export const PATH_FILTERS: Array<'All paths' | Exclude<CareerTrack, 'All'>> = [
  'All paths',
  'Architecture',
  'Product design',
  'Software',
  'Business',
];

export const TRACK_OPTIONS: CareerTrack[] = [
  'All',
  'Architecture',
  'Product design',
  'Software',
  'Business',
];

export const STATUS_OPTIONS: NodeStatus[] = [
  'foundation',
  'done',
  'current',
  'planned',
  'blocked',
];

export const STATUS_LABELS: Record<NodeStatus, string> = {
  done: 'Previous / completed',
  current: 'Current focus',
  planned: 'Planned',
  blocked: 'Blocked',
  foundation: 'Foundation / in progress',
};

export const ROUTE_STATUS_OPTIONS: RouteStatus[] = [
  'Planned',
  'Active',
  'Paused',
  'Completed',
  'Blocked',
];

export const ROUTE_PRIORITY_OPTIONS: RoutePriority[] = ['Low', 'Medium', 'High'];

export const NOTE_TYPES: NoteType[] = [
  'Strategy',
  'Checklist',
  'Financial',
  'Research',
  'Qualifications',
  'Risk',
  'Decision',
  'Business',
  'Document',
  'Reflection',
  'Training',
];

export const LINK_TYPES: LinkType[] = [
  'Reference',
  'Requirement',
  'Alternative',
  'Dependency',
  'Risk',
  'Financial',
  'Progression',
];

export const COMPARE_FIELDS: string[] = [
  'Required education',
  'Existing experience',
  'Startup costs',
  'Income potential',
  'Remote accessibility',
  'Development time',
  'Business potential',
  'Personal interest',
];

export const ROUTE_COLORS: string[] = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#d97706',
  '#14b8a6',
  '#ca8a04',
  '#64748b',
];

export const NOTE_TAB_MAP: Partial<Record<CareerPlanTab, NoteType[]>> = {
  'Route overview': NOTE_TYPES,
  Milestones: ['Checklist'],
  Financial: ['Financial'],
  Assessments: ['Qualifications'],
  Development: ['Training'],
  Knowledge: ['Research', 'Document'],
  Business: ['Business'],
  History: ['Reflection'],
  'Route comparison': ['Risk', 'Decision'],
  'Career paths': ['Strategy', 'Decision'],
};

export const CAREER_PATH_BRANCHES: Array<{
  title: string;
  track: Exclude<CareerTrack, 'All' | 'Business'>;
  summary: string;
  focusAreas: string[];
  stages: string[];
}> = [
  {
    title: 'Architecture & BIM',
    track: 'Architecture',
    summary:
      'Leverage civil/OSP CAD drafting foundations and paused architecture coursework toward architectural design and BIM specialization.',
    focusAreas: ['Revit & BIM coordination', 'Construction documentation', 'Original studio portfolio'],
    stages: ['p0', 'p2', 'p3', 'p4', 'p5', 'p6', 'p8'],
  },
  {
    title: 'Product & Spatial Design',
    track: 'Product design',
    summary:
      'Combine 3D visualization, systems thinking, and graphic precision to build digital or physical product deliverables.',
    focusAreas: ['Case-study documentation', 'CAD / 3D prototyping', 'Client communication'],
    stages: ['p0', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'],
  },
  {
    title: 'Software & Design Systems',
    track: 'Software',
    summary:
      'Build technical tooling, web systems, and workflow automation that improve remote flexibility and independent product potential.',
    focusAreas: ['Shipped technical builds', 'TypeScript / front-end delivery', 'Documentation & QA'],
    stages: ['p3', 'p4', 'p6', 'p7', 'p8', 'p9'],
  },
];

export const LINK_STYLE_META: Record<
  LinkType,
  { dash: string; colorOverride?: string; width: number; arrow: boolean }
> = {
  Reference: { dash: '3 4', width: 1.7, arrow: false },
  Requirement: { dash: '7 4', width: 1.9, arrow: true },
  Alternative: { dash: '9 5', width: 1.8, arrow: true },
  Dependency: { dash: '', width: 2.8, arrow: true },
  Risk: { dash: '7 4', colorOverride: '#e06c65', width: 2.0, arrow: true },
  Financial: { dash: '', colorOverride: '#d4a72c', width: 2.0, arrow: true },
  Progression: { dash: '', width: 2.0, arrow: true },
};

export const PRIVATE_NOTE_TYPES = new Set<NoteType>(['Reflection', 'Risk', 'Financial']);

export function isMatrixTab(tab: CareerPlanTab): boolean {
  return tab === 'Progression matrix' || tab === 'Canvas editor' || tab === 'Route planner';
}
