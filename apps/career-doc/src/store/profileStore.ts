import { useSyncExternalStore } from 'react';
import type { CareerProfile, JobApplication, WorkExperienceItem } from '../types/career';
import type {
  AiProposedPatch,
  AuthorityRank,
  CanonicalIdentity,
  CanonicalProfileState,
  CanonicalSkill,
  CompiledProfilePacket,
  ComputedJobFit,
  PipelineSourceId,
  PipelineSourceMeta,
  ProfileFeedPost,
  RoleMetadata,
  SavedJobSnapshot,
  SearchLane,
  SkillGraphLevel,
  SkillTargetRole,
  TargetSettingsSnapshot,
} from '../types/profile';
import { toSafeHttpUrl } from '../utils/urlSafety';

export const CANONICAL_PROFILE_STORAGE_KEY = 'career_engine_canonical_profile_v1';
export const COMPILED_PROFILE_STORAGE_KEY = 'career_engine_compiled_profile_v1';
export const ACTIVE_LANES_STORAGE_KEY = 'career_engine_active_lanes_v1';
export const AI_PROPOSALS_STORAGE_KEY = 'career_engine_ai_proposals_v1';

const SKILLS_DB_KEY = 'career_launch_system_db_v2';
const NOTION_IMPORTS_KEY = 'career_launch_system_notion_imports_v1';
const SHELL_STANDALONE_STORE_KEY = 'career_engine_standalone_store_v1';
const SHELL_PROFILE_SYNC_KEY = 'slate_draftman_profile_sync';
const SAVED_JOBS_DIRECT_KEY = 'xelime-saved-jobs-v1';

export const STATUS_BANNER_OPTIONS = [
  'Open to Roles: CAD / BIM / Creative Technologist • Columbus, OH & Hybrid/Remote',
  'Active Build Mode: Slate OS & XELIME Spatial CAD Tooling • Columbus, OH',
  'Available for AEC / BIM Technical Design & Full-Stack Spatial Contracts',
  'Open to Print, Sign Production Art & Spatial Drafting Opportunities',
];

const LEVEL_RANK_VALUE: Record<SkillGraphLevel, number> = {
  learning: 1,
  working: 2,
  strong: 3,
  expert: 4,
};

export function proficiencyToGraphLevel(pct: number): SkillGraphLevel {
  if (pct >= 90) return 'expert';
  if (pct >= 75) return 'strong';
  if (pct >= 50) return 'working';
  return 'learning';
}

export function graphLevelToDefaultProficiency(level: string): number {
  switch (level) {
    case 'expert':
      return 94;
    case 'strong':
      return 83;
    case 'working':
      return 68;
    default:
      return 40;
  }
}

function categoryToDomain(category: string): CanonicalSkill['domain'] {
  const lower = category.toLowerCase();
  if (lower.includes('blender') || lower.includes('data') || lower.includes('ai') || lower.includes('3d modeling')) {
    return 'Data & AI';
  }
  if (lower.includes('unreal') || lower.includes('cloud') || lower.includes('devops') || lower.includes('real-time')) {
    return 'Cloud & DevOps';
  }
  return 'Engineering';
}

function domainToCategory(domain: string, name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('autocad') || lower.includes('civil') || lower.includes('microstation')) return 'CAD & Civil';
  if (lower.includes('revit') || lower.includes('navisworks') || lower.includes('bim')) return 'BIM';
  if (lower.includes('three') || lower.includes('webgl')) return '3D & Spatial Web';
  if (lower.includes('blender')) return '3D Modeling';
  if (lower.includes('unreal')) return 'Real-Time 3D';
  if (lower.includes('javascript') || lower.includes('typescript') || lower.includes('react') || lower.includes('node')) {
    return 'Full-Stack';
  }
  return domain || 'Technical';
}

function deriveMonogram(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function nowIso(): string {
  return new Date().toISOString();
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Just now';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

const DEFAULT_ROLES: SkillTargetRole[] = [
  {
    id: 'role_bim',
    name: 'BIM & Infra Lead',
    domain: 'Engineering',
    requirements: [
      { skillId: 'sk_civil', skillName: 'Civil 3D', requiredLevel: 'strong' },
      { skillId: 'sk_revit', skillName: 'Revit', requiredLevel: 'expert' },
    ],
  },
  {
    id: 'role_creative',
    name: 'Creative Technologist',
    domain: 'Data & AI',
    requirements: [
      { skillId: 'sk_blender', skillName: 'Blender', requiredLevel: 'strong' },
      { skillId: 'sk_three', skillName: 'Three.js', requiredLevel: 'strong' },
      { skillId: 'sk_unreal', skillName: 'Unreal Engine', requiredLevel: 'working' },
    ],
  },
  {
    id: 'role_frontend',
    name: 'Frontend Architect',
    domain: 'Engineering',
    requirements: [
      { skillId: 'sk_js', skillName: 'JavaScript', requiredLevel: 'expert' },
      { skillId: 'sk_three', skillName: 'Three.js', requiredLevel: 'strong' },
    ],
  },
];

const DEFAULT_WORK_EXPERIENCE: WorkExperienceItem[] = [
  {
    id: 'role_emht',
    company: 'EMH&T',
    position: 'CAD Drafter — Civil & Infrastructure',
    location: 'Columbus, OH',
    employmentType: 'Full-time',
    startDate: '2022',
    endDate: '2024',
    isCurrent: false,
    responsibilities: [
      'Prepared civil engineering plan sheets, grading/utility layouts, and municipal permit submittals across Central Ohio development projects.',
      'Executed QA/QC redline revisions adhering to agency CAD layer standards, titleblocks, and coordinate control tolerances.',
      'Coordinated sheet set indexing (G001–C104) with project engineers to resolve parcel boundary and right-of-way conflicts.',
    ],
    achievements: [
      'Maintained clean permit review turnaround across multi-sheet site and utility drawing packages.',
    ],
    technologies: ['AutoCAD', 'Civil 3D', 'Sheet Set Management', 'QA Detailing'],
  },
  {
    id: 'role_fishel',
    company: 'Team Fishel',
    position: 'CAD Drafting & Technical Documentation Specialist',
    location: 'Columbus, OH',
    employmentType: 'Full-time',
    startDate: '2020',
    endDate: '2022',
    isCurrent: false,
    responsibilities: [
      'Drafted underground outside plant (OSP) fiber optic routing plans, conduit alignments, and boring profile redlines.',
      'Cross-checked field survey notes, utility locate clearances, and depth callouts prior to construction release.',
      'Maintained as-built technical documentation packages and revision histories for regional telecom builds.',
    ],
    achievements: [
      'Reduced field rework queries by standardizing parcel crossing annotations and bore profile callouts.',
    ],
    technologies: ['AutoCAD', 'OSP Utilities', 'Redline Revisions', 'Technical Documentation'],
  },
];

const DEFAULT_REFERENCE_JOBS: SavedJobSnapshot[] = [
  {
    id: 'job_ref_austin_infra',
    company: 'Austin Infrastructure Group',
    title: 'BIM / CAD Technical Designer',
    location: 'Columbus, OH (Hybrid)',
    payRange: '$82,000 – $96,000/yr',
    laneId: 'lane_b',
    source: 'Columbus Job Feed',
    description:
      'Produce AutoCAD, Civil 3D, and Revit sheet sets for underground utility and commercial infrastructure projects. Collaborate with BIM leads on clash checks using Navisworks and Bluebeam Revu.',
    requiredSkills: ['AutoCAD', 'Civil 3D', 'Revit', 'Navisworks', 'Bluebeam Revu'],
    savedAt: '2026-12-09T16:00:00.000Z',
    packetStaged: false,
    pinnedToAi: false,
    isReference: true,
  },
  {
    id: 'job_ref_midwest_spatial',
    company: 'Scioto Spatial Studios',
    title: 'Creative Technologist — 3D Web & Visualization',
    location: 'Remote (US)',
    payRange: '$90,000 – $112,000/yr',
    laneId: 'lane_c',
    source: 'Saved Jobs',
    description:
      'Build browser-based architectural configurators and real-time 3D spatial prototypes with Three.js, JavaScript, TypeScript, Blender, and Unreal Engine.',
    requiredSkills: ['Three.js', 'JavaScript', 'Blender', 'Unreal Engine', 'TypeScript'],
    savedAt: '2026-12-08T19:30:00.000Z',
    packetStaged: false,
    pinnedToAi: false,
    isReference: true,
  },
  {
    id: 'job_ref_buckeye_bim',
    company: 'Buckeye AEC Remote Partners',
    title: 'AEC CAD / BIM Production Technician',
    location: 'Columbus, OH (Remote)',
    payRange: '$68,000 – $80,000/yr',
    laneId: 'lane_d',
    source: 'Columbus Job Feed',
    description:
      'Support architectural and MEP drafting teams with Revit transition models, AutoCAD detailing, sheet index maintenance, and Dynamo automation scripts.',
    requiredSkills: ['AutoCAD', 'Revit', 'Technical Documentation', 'Dynamo'],
    savedAt: '2026-12-07T14:15:00.000Z',
    packetStaged: false,
    pinnedToAi: false,
    isReference: true,
  },
];

function createDefaultState(): CanonicalProfileState {
  const ts = nowIso();
  return {
    version: 1,
    updatedAt: ts,
    lastFullSyncAt: ts,
    identity: {
      fullName: 'Jaime A. Hernandez',
      monogram: 'JH',
      studioTag: 'XELIME',
      handle: '@jaime.xelime • XELIME Studio',
      organizationLine: 'Founder, XELIME Studio',
      headline:
        'CAD / BIM Drafter & Creative Technologist | AutoCAD, Civil 3D, Revit, Three.js & Full-Stack',
      location: 'Columbus, OH (Hybrid / Remote)',
      email: 'jaime@xelime.studio',
      phone: '',
      linkedin: '',
      portfolio: '',
      website: '',
      statusBanner: STATUS_BANNER_OPTIONS[0],
      bio: 'Multidisciplinary CAD/BIM Drafter and Creative Technologist in Columbus, OH. Experienced in civil utility drafting, underground OSP fiber redlines, and multi-sheet architectural packages (EMH&T, Team Fishel), while building local-first 3D WebGL spatial tools and AI-orchestrated developer workspaces at XELIME Studio.',
    },
    fieldLocks: {
      headline: true,
      bio: true,
      location: false,
      roles: {
        role_emht: true,
        role_fishel: true,
      },
    },
    skills: [
      {
        id: 'sk_autocad',
        name: 'AutoCAD',
        category: 'CAD & Civil',
        domain: 'Engineering',
        level: 92,
        graphLevel: 'expert',
        proof: 'EMH&T / Team Fishel + G001–R002 Sheets',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_civil',
        name: 'Civil 3D',
        category: 'CAD & Civil',
        domain: 'Engineering',
        level: 82,
        graphLevel: 'strong',
        proof: 'OSP Fiber & Parcel Crossing Redlines',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_revit',
        name: 'Revit',
        category: 'BIM',
        domain: 'Engineering',
        level: 74,
        graphLevel: 'working',
        proof: 'BIM / Revit Transition Structural Models',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_three',
        name: 'Three.js',
        category: '3D & Spatial Web',
        domain: 'Engineering',
        level: 86,
        graphLevel: 'strong',
        proof: 'Browser 3D CAD & Spatial Viewer',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_js',
        name: 'JavaScript',
        category: 'Full-Stack',
        domain: 'Engineering',
        level: 88,
        graphLevel: 'strong',
        proof: 'Slate OS & Career Engine Architecture',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_blender',
        name: 'Blender',
        category: '3D Modeling',
        domain: 'Data & AI',
        level: 80,
        graphLevel: 'strong',
        proof: 'Architectural & Product Mockup Assets',
        verified: true,
        lastUpdatedAt: ts,
      },
      {
        id: 'sk_unreal',
        name: 'Unreal Engine',
        category: 'Real-Time 3D',
        domain: 'Cloud & DevOps',
        level: 66,
        graphLevel: 'working',
        proof: 'Interactive Architectural Visualization',
        verified: true,
        lastUpdatedAt: ts,
      },
    ],
    targetRoles: DEFAULT_ROLES,
    selectedTargetRoleId: 'role_bim',
    workExperience: DEFAULT_WORK_EXPERIENCE,
    roleMeta: {
      role_emht: {
        sourceRank: 'L1/L3',
        pinnedToAi: true,
        summary:
          'Delivered civil engineering drawings, grading/utility layouts, and municipal permit sheet sets across Central Ohio infrastructure projects.',
      },
      role_fishel: {
        sourceRank: 'L1/L3',
        pinnedToAi: true,
        summary:
          'Produced underground outside plant (OSP) fiber routing plans, boring profile redlines, and field-verified as-built documentation packages.',
      },
    },
    searchLanes: [
      {
        id: 'lane_a',
        shortLabel: 'Lane A',
        label: 'Lane A: Print & Sign Production Art',
        keywords: ['print', 'sign', 'pre-press', 'illustrator', 'photoshop', 'production art', 'graphic'],
        active: true,
      },
      {
        id: 'lane_b',
        shortLabel: 'Lane B',
        label: 'Lane B: CAD & Spatial Drafting',
        keywords: ['cad', 'autocad', 'civil', 'draft', 'utility', 'osp', 'fiber', 'gis', 'spatial'],
        active: true,
      },
      {
        id: 'lane_c',
        shortLabel: 'Lane C',
        label: 'Lane C: 3D Modeling & Blender',
        keywords: ['3d', 'blender', 'three.js', 'unreal', 'webgl', 'render', 'visualization', 'creative tech'],
        active: true,
      },
      {
        id: 'lane_d',
        shortLabel: 'Lane D',
        label: 'Lane D: AEC / BIM Remote Support',
        keywords: ['aec', 'bim', 'revit', 'navisworks', 'mep', 'architectural', 'structural', 'remote'],
        active: true,
      },
    ],
    savedJobs: DEFAULT_REFERENCE_JOBS,
    posts: [
      {
        id: 'post_showcase_1',
        kind: 'showcase',
        category: 'notion',
        sourceRank: 'L4',
        sourceLabel: 'Notion & Slate KB',
        accent: 'violet',
        timestamp: 'Pinned Showcase • Knowledge Base',
        createdAt: '2026-12-10T18:00:00.000Z',
        headline: 'XELIME Studio & Slate OS — Local-First Workspace & Control Plane',
        body: 'Architected a local-first engineering workstation unifying live job telemetry, 3D spatial CAD inspection, indexed knowledge retrieval, and multi-provider AI orchestration with strict human-in-the-loop (HITL) approval gates.',
        pinnedToAi: true,
        tags: ['JavaScript', 'Three.js', 'AutoCAD', 'Knowledge RAG', 'MCP'],
        domainTag: 'Spatial Systems',
        referencePath: 'E:\\slate\\architecture\\xelime-control-plane.md',
        stats: [
          { label: 'Connected Modules', value: '6 Unified Pipelines' },
          { label: 'Context Engine', value: 'Deterministic JSON' },
          { label: 'Execution Guard', value: 'L1–L6 HITL Gate' },
        ],
      },
      {
        id: 'post_skills_1',
        kind: 'skillMilestone',
        category: 'skills',
        sourceRank: 'L2',
        sourceLabel: 'Skills Graph',
        accent: 'cobalt',
        timestamp: 'Live Skill Graph Sync',
        createdAt: '2026-12-10T17:20:00.000Z',
        headline: 'Active Readiness Track: Revit & Civil 3D BIM Transition',
        body: 'Weighted role coverage updates bidirectionally with the Career Launch System node graph. Boost or verify skills below to recalculate readiness across your Profile and Skills tab.',
        pinnedToAi: false,
        tags: ['Revit', 'Civil 3D', 'AutoCAD', 'Three.js'],
        domainTag: 'BIM / Revit Transitions',
        targetSkill: 'Revit',
      },
      {
        id: 'post_notion_1',
        kind: 'notionSnippet',
        category: 'notion',
        sourceRank: 'L4',
        sourceLabel: 'Notion Connected Pages',
        accent: 'violet',
        timestamp: 'Knowledge Pin • notion://xelime/osp-sheet-standards',
        createdAt: '2026-12-10T15:10:00.000Z',
        headline: 'Underground Utilities / OSP & Architectural Sheet Index Standards (G001–R002)',
        body: 'Structured technical reference linking multi-sheet residential and commercial architectural sets (General Notes G001 through Roof Framing R002) with utility redline QA checklists.',
        pinnedToAi: true,
        tags: ['AutoCAD', 'Revit', 'Sheet Index', 'Documentation'],
        domainTag: 'Underground Utilities / OSP',
        referencePath: 'E:\\slate\\fieldnotes\\osp-sheet-standards.md',
        snippet:
          'SHEET INDEX & QA PROTOCOL: G001 General Notes & Symbols -> C101 Site & Utility Plan -> A101 Floor Plans -> S201 Structural Cross-Check -> R002 Roof Framing. All OSP crossings require verified depth callouts and parcel boundary ties.',
      },
      {
        id: 'post_ai_pending_1',
        kind: 'aiProposal',
        category: 'ai-queue',
        sourceRank: 'L6',
        sourceLabel: 'Slate AI Staging (HITL)',
        accent: 'amber',
        timestamp: 'Pending Approval • Proposed from AI Chat',
        createdAt: '2026-12-10T16:40:00.000Z',
        headline: 'Proposed Skill Addition: Bluebeam Revu Markup & Permit QA',
        body: 'Detected repeated mentions of Bluebeam Revu redline overlays and municipal permit comment responses across recent target job descriptions and drafting notes. Approve to add Bluebeam Revu (72%) to your Skills Graph.',
        pinnedToAi: false,
        tags: ['Bluebeam Revu', 'AutoCAD', 'QA Detailing', 'HITL Gate'],
        hitlStatus: 'pending',
        proposedPatch: {
          kind: 'add_skill',
          skillName: 'Bluebeam Revu',
          skillCategory: 'CAD & Civil',
          skillDelta: 72,
          proof: 'Municipal permit markups & redline overlay QA',
        },
      },
      {
        id: 'post_ai_approved_1',
        kind: 'aiProposal',
        category: 'ai-queue',
        sourceRank: 'L6',
        sourceLabel: 'Slate AI Memory',
        accent: 'violet',
        timestamp: 'Approved Preference • Session Memory',
        createdAt: '2026-12-09T21:00:00.000Z',
        headline: 'Learned Guardrail: Never Overwrite L1 Locked Profile Fields Automatically',
        body: 'Automated resume imports and conversational AI extractions must always stage proposed deltas for explicit review whenever a field carries an active L1 lock.',
        pinnedToAi: true,
        tags: ['Slate AI', 'HITL Guardrails'],
        hitlStatus: 'approved',
        proposedPatch: {
          kind: 'memory_rule',
          proposedText: 'Always enforce L1 field locks and stage compact HITL diff cards before mutating canonical profile fields.',
        },
      },
    ],
    targetSettings: {
      companyName: 'Austin Infrastructure Group',
      jobTitle: 'CAD Technical Drafter',
      location: 'Austin, TX (Hybrid)',
      jobPosting: '',
      resumeStyle: 'CAD Technician',
      tone: 'confident',
    },
    sources: buildSourceList(ts, {
      lockedFields: 4,
      skillsCount: 7,
      rolesCount: 2,
      notionCount: 2,
      jobsCount: 3,
      aiCount: 2,
      pendingAi: 1,
      bioLocked: true,
    }),
  };
}

function buildSourceList(
  ts: string,
  counts: {
    lockedFields: number;
    skillsCount: number;
    rolesCount: number;
    notionCount: number;
    jobsCount: number;
    aiCount: number;
    pendingAi: number;
    bioLocked: boolean;
  },
  prev?: PipelineSourceMeta[]
): PipelineSourceMeta[] {
  const prevMap = new Map((prev || []).map((s) => [s.id, s]));
  return [
    {
      id: 'src_manual',
      rank: 'L1',
      name: 'Manual Profile & Target Settings',
      status: counts.bioLocked ? 'LOCKED' : 'UNLOCKED',
      countLabel: `${counts.lockedFields} locks`,
      accent: 'emerald',
      description:
        'Explicit hard-override ground truth. Protected fields cannot be silently overwritten by resume parsers or AI proposals.',
      lastSyncedAt: prevMap.get('src_manual')?.lastSyncedAt || ts,
    },
    {
      id: 'src_skills',
      rank: 'L2',
      name: 'Skills Graph (Career Launch)',
      status: 'VERIFIED',
      countLabel: `${counts.skillsCount} nodes`,
      accent: 'cobalt',
      description:
        'Bidirectional weighted proficiency nodes synced directly with the Career Launch System node graph and role coverage score.',
      lastSyncedAt: prevMap.get('src_skills')?.lastSyncedAt || ts,
    },
    {
      id: 'src_resume',
      rank: 'L3',
      name: 'Resume Import Parser',
      status: 'SYNCED',
      countLabel: `${counts.rolesCount} roles`,
      accent: 'amber',
      description:
        'PDF, DOCX, and text resume parser routed through the lock-aware staged diff modal for human approval.',
      lastSyncedAt: prevMap.get('src_resume')?.lastSyncedAt || ts,
    },
    {
      id: 'src_notion',
      rank: 'L4',
      name: 'Notion & Knowledge Base',
      status: 'INDEXED',
      countLabel: `${counts.notionCount} pins`,
      accent: 'violet',
      description:
        'Pinned project artifacts and connected Notion pages bound directly into the compiled Slate AI prompt packet.',
      lastSyncedAt: prevMap.get('src_notion')?.lastSyncedAt || ts,
    },
    {
      id: 'src_jobs',
      rank: 'L5',
      name: 'Saved Jobs & Columbus Feed',
      status: 'ACTIVE',
      countLabel: `${counts.jobsCount} roles`,
      accent: 'emerald',
      description:
        'Bookmarked roles from Columbus Jobs, Job Feed, and Career Doc scored live against your verified skills and active search lanes.',
      lastSyncedAt: prevMap.get('src_jobs')?.lastSyncedAt || ts,
    },
    {
      id: 'src_ai',
      rank: 'L6',
      name: 'Slate AI Chat Memory',
      status: 'GUARDED',
      countLabel: counts.pendingAi > 0 ? `${counts.pendingAi} pending` : `${counts.aiCount} rules`,
      accent: 'cyan',
      description:
        'Conversational memory insights and profile patches queued behind explicit Approve & Merge / Dismiss HITL controls.',
      lastSyncedAt: prevMap.get('src_ai')?.lastSyncedAt || ts,
    },
  ];
}

function refreshSourceCounts(state: CanonicalProfileState, touchedId?: PipelineSourceId): CanonicalProfileState {
  const ts = nowIso();
  const lockedRoles = Object.values(state.fieldLocks.roles).filter(Boolean).length;
  const lockedFields =
    (state.fieldLocks.headline ? 1 : 0) +
    (state.fieldLocks.bio ? 1 : 0) +
    (state.fieldLocks.location ? 1 : 0) +
    lockedRoles;
  const notionCount = state.posts.filter((p) => p.category === 'notion' || p.pinnedToAi).length;
  const aiPosts = state.posts.filter((p) => p.kind === 'aiProposal');
  const pendingAi = aiPosts.filter((p) => p.hitlStatus === 'pending').length;

  const sources = buildSourceList(
    ts,
    {
      lockedFields,
      skillsCount: state.skills.length,
      rolesCount: state.workExperience.length,
      notionCount,
      jobsCount: state.savedJobs.length,
      aiCount: aiPosts.filter((p) => p.hitlStatus === 'approved').length,
      pendingAi,
      bioLocked: state.fieldLocks.bio,
    },
    state.sources.map((s) => (s.id === touchedId ? { ...s, lastSyncedAt: ts } : s))
  );

  return { ...state, sources };
}

export function computeWeightedCoverage(
  state: Pick<CanonicalProfileState, 'skills' | 'targetRoles' | 'selectedTargetRoleId'>,
  overrideRoleId?: string
): {
  roleId: string;
  roleName: string;
  pct: number;
  requiredMet: number;
  requiredTotal: number;
} {
  const role =
    state.targetRoles.find((r) => r.id === (overrideRoleId || state.selectedTargetRoleId)) ||
    state.targetRoles[0] ||
    DEFAULT_ROLES[0];

  if (!role || role.requirements.length === 0) {
    const avg =
      state.skills.length > 0
        ? Math.round(state.skills.reduce((sum, s) => sum + s.level, 0) / state.skills.length)
        : 0;
    return {
      roleId: role?.id || 'general',
      roleName: role?.name || 'Master Profile',
      pct: avg,
      requiredMet: state.skills.filter((s) => s.verified).length,
      requiredTotal: state.skills.length,
    };
  }

  let requiredMet = 0;
  let scoreSum = 0;
  for (const req of role.requirements) {
    const skill = state.skills.find(
      (s) =>
        s.id === req.skillId || s.name.trim().toLowerCase() === req.skillName.trim().toLowerCase()
    );
    const needed = LEVEL_RANK_VALUE[req.requiredLevel] || 3;
    const current = skill ? LEVEL_RANK_VALUE[proficiencyToGraphLevel(skill.level)] : 0;
    if (current >= needed) requiredMet++;
    const exactRatio = skill ? Math.min(1, skill.level / graphLevelToDefaultProficiency(req.requiredLevel)) : 0;
    scoreSum += exactRatio;
  }

  return {
    roleId: role.id,
    roleName: role.name,
    pct: Math.round((scoreSum / role.requirements.length) * 100),
    requiredMet,
    requiredTotal: role.requirements.length,
  };
}

export function computeJobFit(
  job: SavedJobSnapshot,
  skills: CanonicalSkill[],
  lanes: SearchLane[],
  targetSettings: TargetSettingsSnapshot
): ComputedJobFit {
  const skillNamesLower = new Set(skills.filter((s) => !s.isTarget || s.level >= 50).map((s) => s.name.toLowerCase()));
  const textBlob = `${job.title} ${job.description} ${job.requiredSkills.join(' ')}`.toLowerCase();

  let reqs = job.requiredSkills.filter(Boolean);
  if (reqs.length === 0) {
    const inferred = skills
      .filter((s) => textBlob.includes(s.name.toLowerCase()))
      .map((s) => s.name);
    reqs = inferred.length > 0 ? inferred : ['AutoCAD', 'Technical Documentation'];
  }

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const req of reqs) {
    if (skillNamesLower.has(req.toLowerCase())) {
      matchedSkills.push(req);
    } else {
      missingSkills.push(req);
    }
  }

  const skillRatio = reqs.length > 0 ? matchedSkills.length / reqs.length : 0.4;

  // Match active search lane
  const matchedLane = job.laneId
    ? lanes.find((l) => l.id === job.laneId)
    : lanes.find((l) => l.keywords.some((kw) => textBlob.includes(kw)));
  const laneActive = matchedLane ? matchedLane.active : lanes.some((l) => l.active);

  // Target job title token overlap bonus
  const titleTokens = targetSettings.jobTitle
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const titleOverlap =
    titleTokens.length > 0
      ? titleTokens.filter((tok) => job.title.toLowerCase().includes(tok)).length / titleTokens.length
      : 0;

  const rawScore = Math.round(skillRatio * 74 + (laneActive ? 14 : 2) + titleOverlap * 12);
  return {
    ...job,
    fitPct: Math.max(12, Math.min(99, rawScore)),
    matchedSkills,
    missingSkills,
    laneActive,
  };
}

export function computeSyncPercentage(state: CanonicalProfileState): number {
  let score = 0;
  if (state.identity.fullName.trim()) score += 12;
  if (state.identity.headline.trim()) score += 10;
  if (state.identity.bio.trim().length >= 40) score += 12;
  if (state.identity.location.trim()) score += 6;
  if (state.fieldLocks.bio || state.fieldLocks.headline) score += 8;
  score += Math.min(18, state.skills.length * 2.5);
  score += Math.min(12, state.workExperience.length * 6);
  const pinnedCount = state.posts.filter((p) => p.pinnedToAi).length;
  score += Math.min(10, pinnedCount * 3);
  score += Math.min(8, state.savedJobs.length * 2.5);
  const pendingCount = state.posts.filter((p) => p.kind === 'aiProposal' && p.hitlStatus === 'pending').length;
  if (pendingCount === 0) score += 4;
  return Math.max(20, Math.min(100, Math.round(score)));
}

export function getCompiledProfile(
  state: CanonicalProfileState,
  targetRoleId?: string,
  activeJobId?: string
): CompiledProfilePacket {
  const coverage = computeWeightedCoverage(state, targetRoleId);
  const syncPercentage = computeSyncPercentage(state);
  const activeLanes = state.searchLanes.filter((l) => l.active).map((l) => l.label);
  const pinnedPosts = state.posts.filter(
    (p) => p.pinnedToAi && !(p.kind === 'aiProposal' && p.hitlStatus !== 'approved')
  );
  const pinnedRoles = state.workExperience.filter((r) => state.roleMeta[r.id]?.pinnedToAi !== false);
  const targetSkills = state.skills.filter((s) => s.isTarget).map((s) => s.name);

  let activeJob: CompiledProfilePacket['activeJob'] = null;
  if (activeJobId) {
    const found = state.savedJobs.find((j) => j.id === activeJobId);
    if (found) {
      const computed = computeJobFit(found, state.skills, state.searchLanes, state.targetSettings);
      activeJob = {
        id: found.id,
        company: found.company,
        title: found.title,
        location: found.location,
        fitPct: computed.fitPct,
      };
    }
  } else if (state.targetSettings.jobTitle || state.targetSettings.companyName) {
    activeJob = {
      id: 'target_settings_rail',
      company: state.targetSettings.companyName || 'Target Company',
      title: state.targetSettings.jobTitle || 'Target Role',
      location: state.targetSettings.location || state.identity.location,
    };
  }

  const jsonObject = {
    schema: 'canonical-master-profile-v2.5',
    generated_at: state.updatedAt,
    profile_sync_pct: syncPercentage,
    authority_order: ['L1:manual', 'L2:skills_graph', 'L3:resume_import', 'L4:notion_kb', 'L5:saved_jobs', 'L6:ai_hitl'],
    layer1_identity: {
      full_name: state.identity.fullName,
      handle: state.identity.handle,
      headline: state.identity.headline,
      location: state.identity.location,
      status_banner: state.identity.statusBanner,
      bio: state.identity.bio,
      contact: {
        email: state.identity.email || undefined,
        phone: state.identity.phone || undefined,
        linkedin: state.identity.linkedin || undefined,
        portfolio: state.identity.portfolio || undefined,
        website: state.identity.website || undefined,
      },
      l1_locks: {
        headline: state.fieldLocks.headline,
        bio: state.fieldLocks.bio,
        location: state.fieldLocks.location,
        locked_role_ids: Object.entries(state.fieldLocks.roles)
          .filter(([, locked]) => locked)
          .map(([id]) => id),
      },
    },
    layer2_skills_graph: {
      target_role: coverage.roleName,
      weighted_coverage_pct: coverage.pct,
      required_met: `${coverage.requiredMet}/${coverage.requiredTotal}`,
      verified_skills: state.skills.map((s) => ({
        name: s.name,
        proficiency_pct: s.level,
        graph_level: s.graphLevel,
        category: s.category,
        target_gap: Boolean(s.isTarget),
        proof: s.proof,
      })),
    },
    layer3_experience_chronology: pinnedRoles.map((r) => ({
      id: r.id,
      company: r.company,
      position: r.position,
      dates: `${r.startDate || '—'} – ${r.isCurrent ? 'Present' : r.endDate || '—'}`,
      location: r.location,
      l1_locked: Boolean(state.fieldLocks.roles[r.id]),
      highlights: r.responsibilities,
      technologies: r.technologies,
    })),
    layer4_pinned_knowledge_and_memory: pinnedPosts.map((p) => ({
      id: p.id,
      rank: p.sourceRank,
      source: p.sourceLabel,
      headline: p.headline,
      domain: p.domainTag,
      reference: p.referencePath || p.referenceUrl,
      tags: p.tags,
      snippet: p.snippet,
    })),
    layer5_target_and_market_intent: {
      active_target: activeJob,
      resume_focus_style: state.targetSettings.resumeStyle,
      cover_letter_tone: state.targetSettings.tone,
      active_search_lanes: activeLanes,
      target_gap_skills: targetSkills,
      saved_jobs_count: state.savedJobs.length,
    },
  };

  const jsonText = JSON.stringify(jsonObject, null, 2);
  const promptLines = [
    '[CAREER ENGINE • CANONICAL MASTER PROFILE PACKET]',
    `IDENTITY: ${state.identity.fullName} (${state.identity.handle}) | ${state.identity.location}`,
    `STATUS: ${state.identity.statusBanner}`,
    `HEADLINE [L1_LOCK=${state.fieldLocks.headline}]: ${state.identity.headline}`,
    `BIO [L1_LOCK=${state.fieldLocks.bio}]: ${state.identity.bio}`,
    '',
    `[TARGET SCOPE: ${coverage.roleName} — ${coverage.pct}% Weighted Coverage (${coverage.requiredMet}/${coverage.requiredTotal} required met)]`,
    ...(activeJob
      ? [
          `ACTIVE ROLE FOCUS: ${activeJob.title} @ ${activeJob.company} (${activeJob.location})${
            typeof activeJob.fitPct === 'number' ? ` — ${activeJob.fitPct}% Match` : ''
          }`,
        ]
      : []),
    `PREFERENCES: Resume Style=${state.targetSettings.resumeStyle || 'Default'} | Cover Letter Tone=${state.targetSettings.tone || 'confident'}`,
    '',
    `[VERIFIED SKILLS GRAPH (${state.skills.length} NODES)]`,
    ...state.skills.map(
      (s) => `• ${s.name}: ${s.level}% [${s.graphLevel.toUpperCase()}${s.isTarget ? ' • TARGET' : ''}] — ${s.proof}`
    ),
    '',
    `[VERIFIED WORK CHRONOLOGY (${pinnedRoles.length} ROLES)]`,
    ...pinnedRoles.map(
      (r) =>
        `• ${r.position} @ ${r.company} (${r.startDate || '—'}–${r.isCurrent ? 'Present' : r.endDate || '—'})${
          state.fieldLocks.roles[r.id] ? ' [L1 LOCKED]' : ''
        }: ${r.responsibilities.slice(0, 2).join(' ')}`
    ),
    '',
    `[PINNED PORTFOLIO, NOTION & APPROVED AI MEMORY (${pinnedPosts.length} ITEMS)]`,
    ...pinnedPosts.map(
      (p) => `• [${p.sourceRank} • ${p.sourceLabel}] ${p.headline}: ${p.body}`
    ),
    '',
    '[ACTIVE SEARCH LANES]',
    activeLanes.length > 0 ? activeLanes.map((l) => `✓ ${l}`).join(' | ') : 'None currently active',
    ...(targetSkills.length > 0 ? ['', `[TARGET SKILL GAPS]: ${targetSkills.join(', ')}`] : []),
    '',
    '[CONFLICT RULE]: Enforce L1 Manual > L2 Skills Graph > L3 Resume Import > L4 Notion > L5 Saved Jobs > L6 AI Chat. Never alter L1-locked fields without explicit approval.',
  ];
  const systemPrompt = promptLines.join('\n');

  return {
    schema: 'canonical-master-profile-v2.5',
    generatedAt: state.updatedAt,
    syncPercentage,
    targetRole: {
      id: coverage.roleId,
      name: coverage.roleName,
      weightedCoveragePct: coverage.pct,
      requiredMet: coverage.requiredMet,
      requiredTotal: coverage.requiredTotal,
    },
    activeJob,
    jsonObject,
    jsonText,
    systemPrompt,
    estimatedTokens: Math.max(120, Math.round((systemPrompt.length + jsonText.length) / 4.2)),
  };
}

interface RawSkillsDb {
  skills?: Array<{
    id: string;
    name: string;
    domain?: string;
    level?: string;
    last_used_date?: string;
    notes?: string;
  }>;
  roles?: Array<{
    id: string;
    name: string;
    domain?: string;
  }>;
  role_requirements?: Array<{
    role_id: string;
    skill_id: string;
    required_level?: string;
  }>;
  [key: string]: unknown;
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

class CanonicalProfileStore {
  private state: CanonicalProfileState;
  private listeners = new Set<() => void>();
  private readonly senderId = `prof-${Math.random().toString(36).slice(2, 10)}`;
  private attached = false;

  constructor() {
    this.state = this.loadInitialState();
    this.attachListeners();
    this.persistCompiledSnapshot();
  }

  private loadInitialState(): CanonicalProfileState {
    const defaults = createDefaultState();
    if (typeof window === 'undefined') return defaults;

    const saved = safeParseJson<Partial<CanonicalProfileState>>(
      window.localStorage.getItem(CANONICAL_PROFILE_STORAGE_KEY)
    );

    let base: CanonicalProfileState;
    if (saved && saved.identity && Array.isArray(saved.skills)) {
      base = {
        ...defaults,
        ...saved,
        identity: { ...defaults.identity, ...saved.identity },
        fieldLocks: {
          ...defaults.fieldLocks,
          ...(saved.fieldLocks || {}),
          roles: {
            ...defaults.fieldLocks.roles,
            ...(saved.fieldLocks?.roles || {}),
          },
        },
        roleMeta: { ...defaults.roleMeta, ...(saved.roleMeta || {}) },
        targetSettings: { ...defaults.targetSettings, ...(saved.targetSettings || {}) },
        skills: saved.skills.length > 0 ? saved.skills : defaults.skills,
        workExperience: Array.isArray(saved.workExperience) ? saved.workExperience : defaults.workExperience,
        searchLanes:
          Array.isArray(saved.searchLanes) && saved.searchLanes.length === 4
            ? saved.searchLanes
            : defaults.searchLanes,
        savedJobs: Array.isArray(saved.savedJobs) ? saved.savedJobs : defaults.savedJobs,
        posts: Array.isArray(saved.posts) ? saved.posts : defaults.posts,
      };
    } else {
      base = defaults;
    }

    base = this.mergeSkillsGraphIntoState(base);
    base = this.mergeNotionImportsIntoState(base);
    base = this.mergeExternalSavedJobsIntoState(base);
    base = this.mergeExternalAiProposalsIntoState(base);
    return refreshSourceCounts(base);
  }

  private attachListeners() {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;

    window.addEventListener('storage', (event) => {
      if (!event.key) return;
      if (event.key === CANONICAL_PROFILE_STORAGE_KEY && event.newValue) {
        const parsed = safeParseJson<CanonicalProfileState>(event.newValue);
        if (parsed && parsed.updatedAt !== this.state.updatedAt) {
          this.state = refreshSourceCounts(parsed);
          this.persistCompiledSnapshot();
          this.emit();
        }
      } else if (event.key === SKILLS_DB_KEY) {
        const next = refreshSourceCounts(this.mergeSkillsGraphIntoState(this.state), 'src_skills');
        this.commit(next, { mirrorSkills: false, broadcastShell: true });
      } else if (event.key === NOTION_IMPORTS_KEY) {
        const next = refreshSourceCounts(this.mergeNotionImportsIntoState(this.state), 'src_notion');
        this.commit(next, { mirrorSkills: false, broadcastShell: true });
      } else if (event.key === SHELL_STANDALONE_STORE_KEY || event.key === SAVED_JOBS_DIRECT_KEY) {
        const next = refreshSourceCounts(this.mergeExternalSavedJobsIntoState(this.state), 'src_jobs');
        this.commit(next, { mirrorSkills: false, broadcastShell: false });
      } else if (event.key === AI_PROPOSALS_STORAGE_KEY) {
        const next = refreshSourceCounts(this.mergeExternalAiProposalsIntoState(this.state), 'src_ai');
        this.commit(next, { mirrorSkills: false, broadcastShell: true });
      }
    });

    window.addEventListener('message', (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.senderId === this.senderId) return;

      if (data.type === 'ce:target-settings-sync' && data.payload && typeof data.payload === 'object') {
        const p = data.payload as Partial<TargetSettingsSnapshot>;
        const nextTarget: TargetSettingsSnapshot = {
          companyName: typeof p.companyName === 'string' ? p.companyName : this.state.targetSettings.companyName,
          jobTitle: typeof p.jobTitle === 'string' ? p.jobTitle : this.state.targetSettings.jobTitle,
          location: typeof p.location === 'string' ? p.location : this.state.targetSettings.location,
          jobPosting: typeof p.jobPosting === 'string' ? p.jobPosting : this.state.targetSettings.jobPosting,
          resumeStyle: typeof p.resumeStyle === 'string' ? p.resumeStyle : this.state.targetSettings.resumeStyle,
          tone: typeof p.tone === 'string' ? p.tone : this.state.targetSettings.tone,
        };
        const changed = JSON.stringify(nextTarget) !== JSON.stringify(this.state.targetSettings);
        if (changed) {
          this.commit(
            refreshSourceCounts({ ...this.state, targetSettings: nextTarget }, 'src_manual'),
            { mirrorSkills: false, broadcastShell: true }
          );
        }
      } else if (data.type === 'ce:skills-updated') {
        const next = refreshSourceCounts(this.mergeSkillsGraphIntoState(this.state), 'src_skills');
        this.commit(next, { mirrorSkills: false, broadcastShell: true });
      } else if (data.type === 'ce:propose-profile-update' && data.payload && typeof data.payload === 'object') {
        const p = data.payload as {
          headline?: string;
          body?: string;
          tags?: string[];
          proposedPatch?: AiProposedPatch;
        };
        if (p.headline && p.body) {
          this.queueAiProposal({
            headline: String(p.headline).slice(0, 180),
            body: String(p.body).slice(0, 1200),
            tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 8) : ['Slate AI', 'HITL Gate'],
            proposedPatch: p.proposedPatch,
          });
        }
      } else if (data.type === 'ce:request-compiled-profile') {
        this.broadcastToParent('ce:compiled-profile-update', {
          compiled: getCompiledProfile(this.state),
          activeLanes: this.state.searchLanes,
        });
      } else if (data.type === 'ce:settings-profile-action') {
        const action = data.action;
        if (
          action === 'toggle-lock' &&
          (data.field === 'headline' || data.field === 'bio' || data.field === 'location')
        ) {
          const lockField: 'headline' | 'bio' | 'location' = data.field;
          const nextLocked =
            typeof data.locked === 'boolean' ? data.locked : !this.state.fieldLocks[lockField];
          this.commit(
            refreshSourceCounts(
              {
                ...this.state,
                fieldLocks: { ...this.state.fieldLocks, [lockField]: nextLocked },
              },
              'src_manual'
            ),
            { mirrorSkills: false, broadcastShell: true }
          );
        } else if (action === 'toggle-role-lock' && typeof data.roleId === 'string' && data.roleId) {
          const nextLocked =
            typeof data.locked === 'boolean'
              ? data.locked
              : !Boolean(this.state.fieldLocks.roles[data.roleId]);
          this.commit(
            refreshSourceCounts(
              {
                ...this.state,
                fieldLocks: {
                  ...this.state.fieldLocks,
                  roles: { ...this.state.fieldLocks.roles, [data.roleId]: nextLocked },
                },
              },
              'src_manual'
            ),
            { mirrorSkills: false, broadcastShell: true }
          );
        } else if (action === 'toggle-lane' && typeof data.laneId === 'string') {
          const incomingMap = new Map<string, boolean>();
          if (Array.isArray(data.lanes)) {
            for (const entry of data.lanes as Array<{ id?: unknown; active?: unknown }>) {
              if (entry && typeof entry.id === 'string' && typeof entry.active === 'boolean') {
                incomingMap.set(entry.id, entry.active);
              }
            }
          }
          const nextLanes = this.state.searchLanes.map((lane) => {
            if (incomingMap.has(lane.id)) {
              return { ...lane, active: incomingMap.get(lane.id)! };
            }
            return lane.id === data.laneId ? { ...lane, active: !lane.active } : lane;
          });
          if (
            nextLanes.some((lane) => lane.active) &&
            JSON.stringify(nextLanes) !== JSON.stringify(this.state.searchLanes)
          ) {
            this.commit(
              refreshSourceCounts({ ...this.state, searchLanes: nextLanes }, 'src_jobs'),
              { mirrorSkills: false, broadcastShell: true }
            );
          }
        } else if (action === 'sync-all') {
          this.syncAllSources();
        }
      } else if (data.type === 'ce:skills-set-role' && typeof data.roleId === 'string' && data.roleId) {
        if (this.state.targetRoles.some((r) => r.id === data.roleId)) {
          this.commit(
            { ...this.state, selectedTargetRoleId: data.roleId },
            { mirrorSkills: false, broadcastShell: false }
          );
        }
      }
    });
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): CanonicalProfileState => {
    return this.state;
  };

  private broadcastToParent(type: string, payload: unknown) {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    try {
      window.parent.postMessage(
        {
          type,
          senderId: this.senderId,
          updatedAt: this.state.updatedAt,
          payload,
        },
        window.location.origin
      );
    } catch {
      // Ignore detached frame messaging errors
    }
  }

  private persistCompiledSnapshot() {
    if (typeof window === 'undefined') return;
    try {
      const compiled = getCompiledProfile(this.state);
      window.localStorage.setItem(COMPILED_PROFILE_STORAGE_KEY, JSON.stringify(compiled));
      window.localStorage.setItem(
        ACTIVE_LANES_STORAGE_KEY,
        JSON.stringify(this.state.searchLanes.map((l) => ({ id: l.id, label: l.label, active: l.active })))
      );
    } catch {
      // Ignore quota errors
    }
  }

  private mirrorToSkillsGraph(state: CanonicalProfileState) {
    if (typeof window === 'undefined') return;
    try {
      const existing = safeParseJson<RawSkillsDb>(window.localStorage.getItem(SKILLS_DB_KEY)) || {};
      const existingByName = new Map(
        (existing.skills || []).map((s) => [s.name.trim().toLowerCase(), s])
      );
      const today = new Date().toISOString().slice(0, 10);
      const syncedSkills = state.skills.map((s) => {
        const prev = existingByName.get(s.name.trim().toLowerCase());
        return {
          ...(prev || {}),
          id: prev?.id || s.id,
          name: s.name,
          domain: prev?.domain || s.domain || categoryToDomain(s.category),
          level: proficiencyToGraphLevel(s.level),
          last_used_date: today,
          notes: s.proof || prev?.notes || `${s.category} skill synced from Master Profile.`,
        };
      });

      const nextDb: RawSkillsDb = {
        ...existing,
        skills: syncedSkills,
        roles:
          Array.isArray(existing.roles) && existing.roles.length > 0
            ? existing.roles
            : state.targetRoles.map((r) => ({ id: r.id, name: r.name, domain: r.domain })),
        role_requirements:
          Array.isArray(existing.role_requirements) && existing.role_requirements.length > 0
            ? existing.role_requirements
            : state.targetRoles.flatMap((r) =>
                r.requirements.map((req) => ({
                  role_id: r.id,
                  skill_id: req.skillId,
                  required_level: req.requiredLevel,
                }))
              ),
      };

      window.localStorage.setItem(SKILLS_DB_KEY, JSON.stringify(nextDb));
      this.broadcastToParent('ce:skills-updated', { count: syncedSkills.length });
    } catch {
      // Ignore quota/parse errors
    }
  }

  private mirrorToShellProfile(state: CanonicalProfileState) {
    if (typeof window === 'undefined') return;
    const legacyProfile = {
      name: state.identity.fullName,
      title: state.identity.headline,
      location: state.identity.location,
      email: state.identity.email,
      phone: state.identity.phone,
      summary: state.identity.bio,
      skills: state.skills.filter((s) => s.category !== 'CAD & Civil' && s.category !== 'BIM').map((s) => s.name),
      software: state.skills.map((s) => s.name),
      experience: state.workExperience.map((r) => {
        const items = Array.isArray(r.responsibilities) ? r.responsibilities : [];
        return {
          company: r.company,
          role: r.position,
          period: `${r.startDate || ''} - ${r.isCurrent ? 'Present' : r.endDate || ''}`.trim(),
          bullets: items,
          highlights: items,
        };
      }),
      compiledPrompt: getCompiledProfile(state).systemPrompt,
      updatedAt: state.updatedAt,
    };

    try {
      window.localStorage.setItem(SHELL_PROFILE_SYNC_KEY, JSON.stringify(legacyProfile));
    } catch {
      // Ignore quota errors
    }
    this.broadcastToParent('ce:profile-synced', {
      legacyProfile,
      compiled: getCompiledProfile(state),
      activeLanes: state.searchLanes,
    });
  }

  private mergeSkillsGraphIntoState(base: CanonicalProfileState): CanonicalProfileState {
    if (typeof window === 'undefined') return base;
    const rawDb = safeParseJson<RawSkillsDb>(window.localStorage.getItem(SKILLS_DB_KEY));
    if (!rawDb || !Array.isArray(rawDb.skills) || rawDb.skills.length === 0) return base;

    const existingMap = new Map(base.skills.map((s) => [s.name.trim().toLowerCase(), s]));
    const nextSkills: CanonicalSkill[] = [];
    const seen = new Set<string>();
    const ts = nowIso();

    for (const node of rawDb.skills) {
      if (!node || !node.name) continue;
      const key = node.name.trim().toLowerCase();
      seen.add(key);
      const prev = existingMap.get(key);
      const graphLevel = (['learning', 'working', 'strong', 'expert'].includes(node.level || '')
        ? node.level
        : 'working') as SkillGraphLevel;

      if (prev) {
        const levelChangedInGraph = proficiencyToGraphLevel(prev.level) !== graphLevel;
        nextSkills.push({
          ...prev,
          id: node.id || prev.id,
          domain: (node.domain as CanonicalSkill['domain']) || prev.domain,
          graphLevel,
          level: levelChangedInGraph ? graphLevelToDefaultProficiency(graphLevel) : prev.level,
          proof: prev.proof || node.notes || `${prev.category} verified node`,
        });
      } else {
        const category = domainToCategory(node.domain || '', node.name);
        nextSkills.push({
          id: node.id || `sk_${key.replace(/[^a-z0-9]+/g, '_')}`,
          name: node.name.trim(),
          category,
          domain: (node.domain as CanonicalSkill['domain']) || categoryToDomain(category),
          level: graphLevelToDefaultProficiency(graphLevel),
          graphLevel,
          proof: node.notes || 'Synced from Career Launch System graph',
          verified: graphLevel !== 'learning',
          lastUpdatedAt: ts,
        });
      }
    }

    // Preserve core canonical AutoCAD or target gap skills if graph still had initial defaults without AutoCAD
    for (const prev of base.skills) {
      const key = prev.name.trim().toLowerCase();
      if (!seen.has(key) && (prev.id === 'sk_autocad' || prev.isTarget)) {
        nextSkills.unshift(prev);
      }
    }

    // Read roles and role_requirements dynamically if present
    let targetRoles = base.targetRoles;
    if (Array.isArray(rawDb.roles) && rawDb.roles.length > 0 && Array.isArray(rawDb.role_requirements)) {
      const nameById = new Map(rawDb.skills.map((s) => [s.id, s.name]));
      targetRoles = rawDb.roles.map((r) => ({
        id: r.id,
        name: r.name,
        domain: r.domain || 'Engineering',
        requirements: (rawDb.role_requirements || [])
          .filter((req) => req.role_id === r.id)
          .map((req) => ({
            skillId: req.skill_id,
            skillName: nameById.get(req.skill_id) || req.skill_id,
            requiredLevel: (['learning', 'working', 'strong', 'expert'].includes(req.required_level || '')
              ? req.required_level
              : 'strong') as SkillGraphLevel,
          })),
      }));
    }

    return {
      ...base,
      skills: nextSkills.length > 0 ? nextSkills : base.skills,
      targetRoles,
    };
  }

  private mergeNotionImportsIntoState(base: CanonicalProfileState): CanonicalProfileState {
    if (typeof window === 'undefined') return base;
    const imports = safeParseJson<
      Array<{
        id?: string;
        title?: string;
        summary?: string;
        content?: string;
        text?: string;
        url?: string;
        tags?: string[];
        importedAt?: string;
      }>
    >(window.localStorage.getItem(NOTION_IMPORTS_KEY));

    if (!Array.isArray(imports) || imports.length === 0) return base;
    const existingIds = new Set(base.posts.map((p) => p.id));
    const added: ProfileFeedPost[] = [];

    for (const item of imports.slice(0, 12)) {
      const title = (item.title || '').trim();
      if (!title) continue;
      const id = `post_notion_import_${item.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`;
      if (existingIds.has(id)) continue;
      existingIds.add(id);
      const snippet = (item.content || item.text || item.summary || '').trim().slice(0, 600);
      added.push({
        id,
        kind: 'notionSnippet',
        category: 'notion',
        sourceRank: 'L4',
        sourceLabel: 'Notion Sync',
        accent: 'violet',
        timestamp: `Synced from Notion • ${formatRelativeTime(item.importedAt)}`,
        createdAt: item.importedAt || nowIso(),
        headline: title,
        body: (item.summary || snippet || 'Connected Notion page synced into the Master Profile RAG context.').slice(0, 260),
        pinnedToAi: true,
        tags: Array.isArray(item.tags) && item.tags.length > 0 ? item.tags.slice(0, 5) : ['Notion', 'Knowledge'],
        domainTag: 'Notion Sync',
        referenceUrl: toSafeHttpUrl(item.url) || undefined,
        snippet: snippet || undefined,
      });
    }

    if (added.length === 0) return base;
    return {
      ...base,
      posts: [...added, ...base.posts],
    };
  }

  private mergeExternalSavedJobsIntoState(
    base: CanonicalProfileState,
    careerDocJobs?: JobApplication[]
  ): CanonicalProfileState {
    if (typeof window === 'undefined') return base;
    const aggregated: SavedJobSnapshot[] = [];
    const seen = new Set<string>();
    const existingByKey = new Map(
      base.savedJobs.map((j) => [`${j.company.toLowerCase()}::${j.title.toLowerCase()}`, j])
    );

    const pushJob = (raw: {
      id?: string;
      company?: string;
      title?: string;
      jobTitle?: string;
      location?: string;
      jobLocation?: string;
      salary?: string | number;
      salaryLabel?: string;
      pay?: string;
      source?: string;
      url?: string;
      applyUrl?: string;
      sourceUrl?: string;
      description?: string;
      jobDescription?: string;
      skills?: string[];
      tags?: string[];
      requiredSkills?: string[];
      technicalRequirements?: string[];
      savedAt?: string;
      createdAt?: string;
    }, fallbackSource: string) => {
      const title = (raw.title || raw.jobTitle || '').trim();
      const company = (raw.company || '').trim() || 'Hiring Organization';
      if (!title) return;
      const key = `${company.toLowerCase()}::${title.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      const prev = existingByKey.get(key);
      const salaryText =
        raw.salaryLabel ||
        raw.pay ||
        (typeof raw.salary === 'number' ? `$${raw.salary.toLocaleString()}/yr` : raw.salary) ||
        'Compensation on source';
      const reqSkills = [
        ...(raw.requiredSkills || []),
        ...(raw.technicalRequirements || []),
        ...(raw.skills || []),
        ...(raw.tags || []),
      ]
        .map((s) => String(s).trim())
        .filter(Boolean)
        .slice(0, 8);

      aggregated.push({
        id: prev?.id || raw.id || `job_${seen.size}_${company.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`,
        company,
        title,
        location: (raw.location || raw.jobLocation || 'Columbus, OH / Remote').trim(),
        payRange: String(salaryText),
        laneId: prev?.laneId,
        source: raw.source || fallbackSource,
        url: toSafeHttpUrl(raw.url || raw.applyUrl || raw.sourceUrl) || undefined,
        description: (raw.description || raw.jobDescription || 'Saved role synchronized from Career Engine workspace.').slice(0, 600),
        requiredSkills: reqSkills,
        savedAt: raw.savedAt || raw.createdAt || prev?.savedAt || nowIso(),
        packetStaged: Boolean(prev?.packetStaged),
        pinnedToAi: Boolean(prev?.pinnedToAi),
        isReference: false,
      });
    };

    const standaloneEnvelope = safeParseJson<Record<string, string>>(
      window.localStorage.getItem(SHELL_STANDALONE_STORE_KEY)
    );
    const savedRaw = standaloneEnvelope?.[SAVED_JOBS_DIRECT_KEY] || window.localStorage.getItem(SAVED_JOBS_DIRECT_KEY);
    const savedList = safeParseJson<Array<Record<string, unknown>>>(savedRaw);
    if (Array.isArray(savedList)) {
      savedList.forEach((j) => pushJob(j as never, 'Job Feed'));
    }

    const trackerRaw = standaloneEnvelope?.jaime_job_tracker;
    const trackerList = safeParseJson<Array<Record<string, unknown>>>(trackerRaw || null);
    if (Array.isArray(trackerList)) {
      trackerList.forEach((j) => pushJob(j as never, 'Columbus Jobs'));
    }

    const xelimeRaw = standaloneEnvelope?.['xelime-career-workspace-v2'];
    const xelimeData = safeParseJson<{ opportunities?: Array<Record<string, unknown>> }>(xelimeRaw || null);
    if (Array.isArray(xelimeData?.opportunities)) {
      xelimeData.opportunities.forEach((j) => pushJob(j as never, 'XELIME Tracker'));
    }

    if (Array.isArray(careerDocJobs)) {
      careerDocJobs
        .filter((j) => !j.isNoteOnly)
        .forEach((j) => pushJob(j, 'Career Doc'));
    }

    // Keep live jobs first; if fewer than 1 external saved job, retain reference Columbus matches
    if (aggregated.length === 0) {
      return {
        ...base,
        savedJobs: base.savedJobs.length > 0 ? base.savedJobs : DEFAULT_REFERENCE_JOBS,
      };
    }

    return {
      ...base,
      savedJobs: aggregated.slice(0, 20),
    };
  }

  private mergeExternalAiProposalsIntoState(base: CanonicalProfileState): CanonicalProfileState {
    if (typeof window === 'undefined') return base;
    const list = safeParseJson<
      Array<{
        id: string;
        headline: string;
        body: string;
        tags?: string[];
        createdAt?: string;
        proposedPatch?: AiProposedPatch;
      }>
    >(window.localStorage.getItem(AI_PROPOSALS_STORAGE_KEY));

    if (!Array.isArray(list) || list.length === 0) return base;
    const existingIds = new Set(base.posts.map((p) => p.id));
    const added: ProfileFeedPost[] = [];
    for (const item of list) {
      if (!item?.id || !item.headline || existingIds.has(item.id)) continue;
      added.push({
        id: item.id,
        kind: 'aiProposal',
        category: 'ai-queue',
        sourceRank: 'L6',
        sourceLabel: 'Slate AI Staging (HITL)',
        accent: 'amber',
        timestamp: `Pending Approval • ${formatRelativeTime(item.createdAt)}`,
        createdAt: item.createdAt || nowIso(),
        headline: item.headline,
        body: item.body,
        pinnedToAi: false,
        tags: item.tags?.length ? item.tags : ['Slate AI', 'HITL Gate'],
        hitlStatus: 'pending',
        proposedPatch: item.proposedPatch,
      });
    }
    if (added.length === 0) return base;
    return { ...base, posts: [...added, ...base.posts] };
  }

  private commit(
    next: CanonicalProfileState,
    opts: { mirrorSkills?: boolean; broadcastShell?: boolean } = {}
  ) {
    const stamped: CanonicalProfileState = {
      ...next,
      updatedAt: nowIso(),
    };
    this.state = stamped;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CANONICAL_PROFILE_STORAGE_KEY, JSON.stringify(stamped));
      } catch {
        // Ignore quota errors
      }
    }
    this.persistCompiledSnapshot();
    if (opts.mirrorSkills) this.mirrorToSkillsGraph(stamped);
    if (opts.broadcastShell !== false) this.mirrorToShellProfile(stamped);
    this.emit();
  }

  // ---- Public Actions ----

  syncFromCareerContext(careerProfile: CareerProfile, careerJobs: JobApplication[]) {
    let next = this.state;
    let changed = false;

    const hasName = Boolean(careerProfile.personal.fullName?.trim());
    const hasBio = Boolean(careerProfile.summary.summary?.trim());
    const hasWork = Array.isArray(careerProfile.workExperience) && careerProfile.workExperience.length > 0;

    if (hasName && careerProfile.personal.fullName.trim() !== next.identity.fullName) {
      next = {
        ...next,
        identity: {
          ...next.identity,
          fullName: careerProfile.personal.fullName.trim(),
          monogram: deriveMonogram(careerProfile.personal.fullName.trim()),
        },
      };
      changed = true;
    }
    if (!next.fieldLocks.headline && careerProfile.summary.headline?.trim() && careerProfile.summary.headline.trim() !== next.identity.headline) {
      next = { ...next, identity: { ...next.identity, headline: careerProfile.summary.headline.trim() } };
      changed = true;
    }
    if (!next.fieldLocks.bio && hasBio && careerProfile.summary.summary.trim() !== next.identity.bio) {
      next = { ...next, identity: { ...next.identity, bio: careerProfile.summary.summary.trim() } };
      changed = true;
    }
    if (!next.fieldLocks.location && careerProfile.personal.location?.trim() && careerProfile.personal.location.trim() !== next.identity.location) {
      next = { ...next, identity: { ...next.identity, location: careerProfile.personal.location.trim() } };
      changed = true;
    }
    if (hasWork && JSON.stringify(careerProfile.workExperience) !== JSON.stringify(next.workExperience)) {
      const mergedRoles = careerProfile.workExperience.map((incoming) => {
        const existing = next.workExperience.find((r) => r.id === incoming.id);
        if (existing && next.fieldLocks.roles[existing.id]) return existing;
        return incoming;
      });
      next = { ...next, workExperience: mergedRoles };
      changed = true;
    }

    const withJobs = this.mergeExternalSavedJobsIntoState(next, careerJobs);
    if (withJobs.savedJobs.length !== next.savedJobs.length || JSON.stringify(withJobs.savedJobs.map((j) => j.id)) !== JSON.stringify(next.savedJobs.map((j) => j.id))) {
      next = withJobs;
      changed = true;
    }

    if (changed) {
      this.commit(refreshSourceCounts(next), { mirrorSkills: false, broadcastShell: true });
    }
  }

  updateIdentity(
    patch: Partial<CanonicalIdentity>,
    lockPatch?: Partial<Pick<CanonicalProfileState['fieldLocks'], 'headline' | 'bio' | 'location'>>
  ) {
    const fullName = patch.fullName !== undefined ? patch.fullName.trim() || this.state.identity.fullName : this.state.identity.fullName;
    const next: CanonicalProfileState = {
      ...this.state,
      identity: {
        ...this.state.identity,
        ...patch,
        fullName,
        monogram: deriveMonogram(fullName),
      },
      fieldLocks: lockPatch
        ? { ...this.state.fieldLocks, ...lockPatch }
        : this.state.fieldLocks,
    };
    this.commit(refreshSourceCounts(next, 'src_manual'));
  }

  cycleStatusBanner(): string {
    const idx = STATUS_BANNER_OPTIONS.indexOf(this.state.identity.statusBanner);
    const nextBanner = STATUS_BANNER_OPTIONS[(idx + 1) % STATUS_BANNER_OPTIONS.length];
    this.updateIdentity({ statusBanner: nextBanner });
    return nextBanner;
  }

  toggleFieldLock(field: 'headline' | 'bio' | 'location'): boolean {
    const nextVal = !this.state.fieldLocks[field];
    const next: CanonicalProfileState = {
      ...this.state,
      fieldLocks: {
        ...this.state.fieldLocks,
        [field]: nextVal,
      },
    };
    this.commit(refreshSourceCounts(next, 'src_manual'));
    return nextVal;
  }

  setSelectedTargetRole(roleId: string) {
    if (!this.state.targetRoles.some((r) => r.id === roleId)) return;
    this.commit({ ...this.state, selectedTargetRoleId: roleId }, { mirrorSkills: false });
  }

  upsertSkill(input: {
    name: string;
    level: number;
    category?: string;
    proof?: string;
    isTarget?: boolean;
  }): CanonicalSkill | null {
    const cleanName = input.name.trim();
    if (!cleanName) return null;
    const clamped = Math.max(5, Math.min(100, Math.round(input.level)));
    const graphLevel = proficiencyToGraphLevel(clamped);
    const ts = nowIso();

    const idx = this.state.skills.findIndex(
      (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    let savedSkill: CanonicalSkill;
    let nextSkills: CanonicalSkill[];

    if (idx !== -1) {
      const prev = this.state.skills[idx];
      savedSkill = {
        ...prev,
        level: clamped,
        graphLevel,
        category: input.category?.trim() || prev.category,
        proof: input.proof?.trim() || prev.proof,
        verified: clamped >= 50 ? true : prev.verified,
        isTarget: input.isTarget !== undefined ? input.isTarget : prev.isTarget && clamped < 70,
        lastUpdatedAt: ts,
      };
      nextSkills = this.state.skills.map((s, i) => (i === idx ? savedSkill : s));
    } else {
      const category = input.category?.trim() || domainToCategory('Engineering', cleanName);
      savedSkill = {
        id: `sk_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36).slice(-3)}`,
        name: cleanName,
        category,
        domain: categoryToDomain(category),
        level: clamped,
        graphLevel,
        proof: input.proof?.trim() || (input.isTarget ? 'Added from job match gap analysis' : 'Verified via Canonical Master Profile'),
        verified: !input.isTarget && clamped >= 50,
        isTarget: Boolean(input.isTarget),
        lastUpdatedAt: ts,
      };
      nextSkills = [...this.state.skills, savedSkill];
    }

    this.commit(refreshSourceCounts({ ...this.state, skills: nextSkills }, 'src_skills'), {
      mirrorSkills: true,
    });
    return savedSkill;
  }

  boostSkill(skillName: string, delta = 3): CanonicalSkill | null {
    const existing = this.state.skills.find(
      (s) => s.name.trim().toLowerCase() === skillName.trim().toLowerCase()
    );
    if (!existing) return null;
    return this.upsertSkill({
      name: existing.name,
      level: Math.min(100, existing.level + delta),
      isTarget: existing.level + delta >= 70 ? false : existing.isTarget,
    });
  }

  removeSkill(skillId: string) {
    const nextSkills = this.state.skills.filter((s) => s.id !== skillId);
    this.commit(refreshSourceCounts({ ...this.state, skills: nextSkills }, 'src_skills'), {
      mirrorSkills: true,
    });
  }

  toggleSearchLane(laneId: SearchLane['id']): SearchLane | undefined {
    const nextLanes = this.state.searchLanes.map((l) =>
      l.id === laneId ? { ...l, active: !l.active } : l
    );
    const updated = nextLanes.find((l) => l.id === laneId);
    this.commit(refreshSourceCounts({ ...this.state, searchLanes: nextLanes }, 'src_jobs'));
    return updated;
  }

  updateRole(roleId: string, updater: (role: WorkExperienceItem) => WorkExperienceItem, summary?: string) {
    const nextWork = this.state.workExperience.map((r) => (r.id === roleId ? updater(r) : r));
    const prevMeta: RoleMetadata = this.state.roleMeta[roleId] || { sourceRank: 'L1', pinnedToAi: true };
    const nextMeta = {
      ...this.state.roleMeta,
      [roleId]: {
        ...prevMeta,
        sourceRank: prevMeta.sourceRank === 'L3' ? 'L1/L3' : prevMeta.sourceRank,
        ...(summary !== undefined ? { summary } : {}),
      } as RoleMetadata,
    };
    this.commit(refreshSourceCounts({ ...this.state, workExperience: nextWork, roleMeta: nextMeta }, 'src_manual'));
  }

  addRole(role: WorkExperienceItem, summary?: string) {
    const nextWork = [role, ...this.state.workExperience];
    const nextMeta: Record<string, RoleMetadata> = {
      ...this.state.roleMeta,
      [role.id]: {
        sourceRank: 'L1',
        pinnedToAi: true,
        summary,
      },
    };
    this.commit(
      refreshSourceCounts(
        {
          ...this.state,
          workExperience: nextWork,
          roleMeta: nextMeta,
          fieldLocks: {
            ...this.state.fieldLocks,
            roles: { ...this.state.fieldLocks.roles, [role.id]: true },
          },
        },
        'src_manual'
      )
    );
  }

  toggleRoleLock(roleId: string): boolean {
    const nextVal = !this.state.fieldLocks.roles[roleId];
    this.commit(
      refreshSourceCounts(
        {
          ...this.state,
          fieldLocks: {
            ...this.state.fieldLocks,
            roles: { ...this.state.fieldLocks.roles, [roleId]: nextVal },
          },
        },
        'src_manual'
      )
    );
    return nextVal;
  }

  toggleRolePin(roleId: string): boolean {
    const prev = this.state.roleMeta[roleId] || { sourceRank: 'L1/L3' as const, pinnedToAi: true };
    const nextVal = !prev.pinnedToAi;
    this.commit(
      refreshSourceCounts(
        {
          ...this.state,
          roleMeta: {
            ...this.state.roleMeta,
            [roleId]: { ...prev, pinnedToAi: nextVal },
          },
        },
        'src_notion'
      )
    );
    return nextVal;
  }

  applyResumeImport(delta: {
    fileName?: string;
    personal?: Partial<CareerProfile['personal']>;
    summary?: { headline?: string; summary?: string };
    workExperience: WorkExperienceItem[];
    addedSkills: Array<{ name: string; category: string }>;
  }): { appliedCount: number; blockedLocks: string[] } {
    const blockedLocks: string[] = [];
    let appliedCount = 0;
    const identity = { ...this.state.identity };

    if (delta.personal) {
      if (delta.personal.fullName?.trim() && delta.personal.fullName.trim() !== identity.fullName) {
        identity.fullName = delta.personal.fullName.trim();
        identity.monogram = deriveMonogram(identity.fullName);
        appliedCount++;
      }
      if (delta.personal.email?.trim() && delta.personal.email.trim() !== identity.email) {
        identity.email = delta.personal.email.trim();
        appliedCount++;
      }
      if (delta.personal.phone?.trim() && delta.personal.phone.trim() !== identity.phone) {
        identity.phone = delta.personal.phone.trim();
        appliedCount++;
      }
      if (delta.personal.linkedin?.trim() && delta.personal.linkedin.trim() !== identity.linkedin) {
        identity.linkedin = delta.personal.linkedin.trim();
        appliedCount++;
      }
      if (delta.personal.portfolio?.trim() && delta.personal.portfolio.trim() !== identity.portfolio) {
        identity.portfolio = delta.personal.portfolio.trim();
        appliedCount++;
      }
      if (delta.personal.website?.trim() && delta.personal.website.trim() !== identity.website) {
        identity.website = delta.personal.website.trim();
        appliedCount++;
      }
      if (delta.personal.location?.trim() && delta.personal.location.trim() !== identity.location) {
        if (this.state.fieldLocks.location) {
          blockedLocks.push('Location');
        } else {
          identity.location = delta.personal.location.trim();
          appliedCount++;
        }
      }
      if (delta.personal.title?.trim() && delta.personal.title.trim() !== identity.headline) {
        if (this.state.fieldLocks.headline) {
          blockedLocks.push('Headline');
        } else {
          identity.headline = delta.personal.title.trim();
          appliedCount++;
        }
      }
    }

    if (delta.summary?.headline?.trim() && delta.summary.headline.trim() !== identity.headline) {
      if (this.state.fieldLocks.headline) {
        if (!blockedLocks.includes('Headline')) blockedLocks.push('Headline');
      } else {
        identity.headline = delta.summary.headline.trim();
        appliedCount++;
      }
    }
    if (delta.summary?.summary?.trim() && delta.summary.summary.trim() !== identity.bio) {
      if (this.state.fieldLocks.bio) {
        blockedLocks.push('Summary Bio');
      } else {
        identity.bio = delta.summary.summary.trim();
        appliedCount++;
      }
    }

    // Merge work experience enforcing per-role L1 locks
    const prevRoleMap = new Map(this.state.workExperience.map((r) => [r.id, r]));
    const nextRoleMeta = { ...this.state.roleMeta };
    const nextWork: WorkExperienceItem[] = delta.workExperience.map((role) => {
      const existing = prevRoleMap.get(role.id);
      if (existing && this.state.fieldLocks.roles[role.id]) {
        if (JSON.stringify(existing) !== JSON.stringify(role)) {
          blockedLocks.push(`${existing.company} role`);
        }
        return existing;
      }
      if (!existing) {
        nextRoleMeta[role.id] = { sourceRank: 'L3', pinnedToAi: true };
        appliedCount++;
      } else if (JSON.stringify(existing) !== JSON.stringify(role)) {
        appliedCount++;
      }
      return role;
    });

    // Merge newly approved skills
    const ts = nowIso();
    const nextSkills = [...this.state.skills];
    const existingLower = new Set(nextSkills.map((s) => s.name.toLowerCase()));
    for (const sk of delta.addedSkills) {
      const clean = sk.name.trim();
      if (!clean || existingLower.has(clean.toLowerCase())) continue;
      existingLower.add(clean.toLowerCase());
      const category = domainToCategory(sk.category, clean);
      nextSkills.push({
        id: `sk_imp_${clean.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36).slice(-3)}`,
        name: clean,
        category,
        domain: categoryToDomain(category),
        level: 70,
        graphLevel: 'working',
        proof: `Imported from ${delta.fileName || 'resume'} (L3 staged diff)`,
        verified: false,
        lastUpdatedAt: ts,
      });
      appliedCount++;
    }

    const auditPost: ProfileFeedPost = {
      id: `post_import_${Date.now()}`,
      kind: 'importAudit',
      category: 'experience',
      sourceRank: 'L3',
      sourceLabel: 'Resume Import Audit',
      accent: 'amber',
      timestamp: `Just now • ${delta.fileName || 'Staged Resume Import'}`,
      createdAt: ts,
      headline: `Staged Resume Merge Completed (${appliedCount} approved change${appliedCount === 1 ? '' : 's'})`,
      body:
        blockedLocks.length > 0
          ? `Merged approved deltas into the canonical record. L1 precedence protected: ${blockedLocks.join(', ')}.`
          : 'Merged approved deltas cleanly across Work Chronology, Skills Graph, and Career Doc.',
      pinnedToAi: false,
      tags: ['Resume Import', 'L3 Diff', ...delta.addedSkills.slice(0, 4).map((s) => s.name)],
    };

    const next = refreshSourceCounts(
      {
        ...this.state,
        identity,
        workExperience: nextWork,
        roleMeta: nextRoleMeta,
        skills: nextSkills,
        posts: [auditPost, ...this.state.posts],
      },
      'src_resume'
    );
    this.commit(next, { mirrorSkills: delta.addedSkills.length > 0 });
    return { appliedCount, blockedLocks };
  }

  publishPost(input: {
    headline: string;
    body: string;
    sourceType: 'milestone' | 'skill' | 'objective' | 'notion' | 'ai';
    tagsRaw: string;
  }): ProfileFeedPost {
    const ts = nowIso();
    const tags = input.tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    const finalTags = tags.length > 0 ? tags : ['XELIME', 'Milestone'];

    const metaByType: Record<
      typeof input.sourceType,
      {
        kind: ProfileFeedPost['kind'];
        category: ProfileFeedPost['category'];
        sourceRank: AuthorityRank;
        sourceLabel: string;
        accent: ProfileFeedPost['accent'];
        pinnedToAi: boolean;
        hitlStatus?: ProfileFeedPost['hitlStatus'];
        touchedSource: PipelineSourceId;
      }
    > = {
      milestone: {
        kind: 'milestone',
        category: 'experience',
        sourceRank: 'L1',
        sourceLabel: 'Project Milestone',
        accent: 'emerald',
        pinnedToAi: true,
        touchedSource: 'src_manual',
      },
      skill: {
        kind: 'milestone',
        category: 'skills',
        sourceRank: 'L2',
        sourceLabel: 'Skill Proof',
        accent: 'cobalt',
        pinnedToAi: true,
        touchedSource: 'src_skills',
      },
      objective: {
        kind: 'milestone',
        category: 'experience',
        sourceRank: 'L1',
        sourceLabel: 'Career Objective',
        accent: 'emerald',
        pinnedToAi: true,
        touchedSource: 'src_manual',
      },
      notion: {
        kind: 'notionSnippet',
        category: 'notion',
        sourceRank: 'L4',
        sourceLabel: 'Notion & Knowledge Pin',
        accent: 'violet',
        pinnedToAi: true,
        touchedSource: 'src_notion',
      },
      ai: {
        kind: 'aiProposal',
        category: 'ai-queue',
        sourceRank: 'L6',
        sourceLabel: 'Slate AI Staging (HITL)',
        accent: 'amber',
        pinnedToAi: false,
        hitlStatus: 'pending',
        touchedSource: 'src_ai',
      },
    };

    const meta = metaByType[input.sourceType];
    const post: ProfileFeedPost = {
      id: `post_${Date.now()}`,
      kind: meta.kind,
      category: meta.category,
      sourceRank: meta.sourceRank,
      sourceLabel: meta.sourceLabel,
      accent: meta.accent,
      timestamp: meta.hitlStatus === 'pending' ? 'Just now • Staged for HITL review' : 'Just now • Canonical Profile Composer',
      createdAt: ts,
      headline: input.headline.trim(),
      body: input.body.trim(),
      pinnedToAi: meta.pinnedToAi,
      tags: finalTags,
      ...(meta.kind === 'notionSnippet' ? { snippet: input.body.trim() } : {}),
      ...(meta.hitlStatus ? { hitlStatus: meta.hitlStatus, proposedPatch: { kind: 'memory_rule', proposedText: input.body.trim() } } : {}),
    };

    this.commit(
      refreshSourceCounts({ ...this.state, posts: [post, ...this.state.posts] }, meta.touchedSource)
    );
    return post;
  }

  togglePinPost(postId: string): boolean {
    let nextVal = false;
    const nextPosts = this.state.posts.map((p) => {
      if (p.id !== postId) return p;
      nextVal = !p.pinnedToAi;
      return { ...p, pinnedToAi: nextVal };
    });
    this.commit(refreshSourceCounts({ ...this.state, posts: nextPosts }, 'src_notion'));
    return nextVal;
  }

  queueAiProposal(input: {
    headline: string;
    body: string;
    tags: string[];
    proposedPatch?: AiProposedPatch;
  }): ProfileFeedPost {
    const ts = nowIso();
    const post: ProfileFeedPost = {
      id: `post_ai_${Date.now()}`,
      kind: 'aiProposal',
      category: 'ai-queue',
      sourceRank: 'L6',
      sourceLabel: 'Slate AI Staging (HITL)',
      accent: 'amber',
      timestamp: 'Just now • Proposed from AI Chat',
      createdAt: ts,
      headline: input.headline,
      body: input.body,
      pinnedToAi: false,
      tags: input.tags,
      hitlStatus: 'pending',
      proposedPatch: input.proposedPatch,
    };
    this.commit(refreshSourceCounts({ ...this.state, posts: [post, ...this.state.posts] }, 'src_ai'));
    return post;
  }

  resolveAiProposal(postId: string, decision: 'approved' | 'dismissed'): { note: string; blocked: boolean } {
    const target = this.state.posts.find((p) => p.id === postId);
    if (!target) return { note: 'Proposal not found.', blocked: false };

    let nextState = { ...this.state };
    let mirrorSkills = false;
    let blocked = false;
    let note =
      decision === 'approved'
        ? 'Approved and merged into compiled AI context.'
        : 'Dismissed without modifying canonical profile.';

    if (decision === 'approved' && target.proposedPatch) {
      const patch = target.proposedPatch;
      if (patch.kind === 'add_skill' && patch.skillName) {
        const clean = patch.skillName.trim();
        const exists = nextState.skills.some((s) => s.name.toLowerCase() === clean.toLowerCase());
        if (!exists) {
          const lvl = Math.max(40, Math.min(95, patch.skillDelta || 72));
          const cat = patch.skillCategory || domainToCategory('Engineering', clean);
          nextState.skills = [
            ...nextState.skills,
            {
              id: `sk_ai_${clean.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
              name: clean,
              category: cat,
              domain: categoryToDomain(cat),
              level: lvl,
              graphLevel: proficiencyToGraphLevel(lvl),
              proof: patch.proof || 'Approved via Slate AI HITL queue',
              verified: true,
              lastUpdatedAt: nowIso(),
            },
          ];
          mirrorSkills = true;
          note = `Approved: added ${clean} (${lvl}%) to Skills Graph & compiled context.`;
        } else {
          note = `Approved: ${clean} already exists in Skills Graph; context note pinned.`;
        }
      } else if (patch.kind === 'boost_skill' && patch.skillName) {
        const delta = patch.skillDelta || 4;
        nextState.skills = nextState.skills.map((s) => {
          if (s.name.toLowerCase() !== patch.skillName!.toLowerCase()) return s;
          const level = Math.min(100, s.level + delta);
          return { ...s, level, graphLevel: proficiencyToGraphLevel(level), lastUpdatedAt: nowIso() };
        });
        mirrorSkills = true;
        note = `Approved: boosted ${patch.skillName} by +${delta}% across Profile & Skills Graph.`;
      } else if (patch.kind === 'update_bio' && patch.proposedText) {
        if (nextState.fieldLocks.bio) {
          blocked = true;
          note = 'Bio is L1-locked — unlock Summary Bio to overwrite; insight pinned as AI memory note instead.';
        } else {
          nextState.identity = { ...nextState.identity, bio: patch.proposedText };
          note = 'Approved: updated Summary Bio from Slate AI proposal.';
        }
      } else if (patch.kind === 'update_headline' && patch.proposedText) {
        if (nextState.fieldLocks.headline) {
          blocked = true;
          note = 'Headline is L1-locked — unlock Headline to overwrite; insight pinned as AI memory note instead.';
        } else {
          nextState.identity = { ...nextState.identity, headline: patch.proposedText };
          note = 'Approved: updated Headline from Slate AI proposal.';
        }
      }
    }

    nextState.posts = nextState.posts.map((p) => {
      if (p.id !== postId) return p;
      return {
        ...p,
        hitlStatus: decision,
        pinnedToAi: decision === 'approved',
        accent: decision === 'approved' ? 'violet' : 'amber',
        sourceLabel: decision === 'approved' ? 'Slate AI Memory' : 'Dismissed Proposal',
        mergeNote: note,
      };
    });

    this.commit(refreshSourceCounts(nextState, mirrorSkills ? 'src_skills' : 'src_ai'), {
      mirrorSkills,
    });
    return { note, blocked };
  }

  stageJobPacket(jobId: string) {
    const nextJobs = this.state.savedJobs.map((j) =>
      j.id === jobId ? { ...j, packetStaged: true } : j
    );
    this.commit(refreshSourceCounts({ ...this.state, savedJobs: nextJobs }, 'src_jobs'));
  }

  toggleJobPin(jobId: string) {
    const nextJobs = this.state.savedJobs.map((j) =>
      j.id === jobId ? { ...j, pinnedToAi: !j.pinnedToAi } : j
    );
    this.commit(refreshSourceCounts({ ...this.state, savedJobs: nextJobs }, 'src_jobs'));
  }

  loadJobIntoTargetSettings(job: SavedJobSnapshot) {
    const nextTarget: TargetSettingsSnapshot = {
      ...this.state.targetSettings,
      companyName: job.company,
      jobTitle: job.title,
      location: job.location,
      jobPosting: [
        `${job.title} — ${job.company}`,
        `Location: ${job.location} | Pay: ${job.payRange}`,
        job.requiredSkills.length > 0 ? `Required Skills: ${job.requiredSkills.join(', ')}` : '',
        '',
        job.description,
      ]
        .filter((line) => line !== undefined)
        .join('\n')
        .trim(),
    };

    this.commit(
      refreshSourceCounts({ ...this.state, targetSettings: nextTarget }, 'src_manual')
    );
    this.broadcastToParent('ce:load-target-settings', nextTarget);
  }

  syncNotion(sourceOnly = true): number {
    const before = this.state.posts.length;
    let next = this.mergeNotionImportsIntoState(this.state);
    next = refreshSourceCounts(next, 'src_notion');
    this.commit(next, { mirrorSkills: false, broadcastShell: sourceOnly });
    return next.posts.length - before;
  }

  syncPipeline(sourceId: PipelineSourceId, careerJobs?: JobApplication[]) {
    let next = this.state;
    if (sourceId === 'src_skills') {
      next = this.mergeSkillsGraphIntoState(next);
    } else if (sourceId === 'src_notion') {
      next = this.mergeNotionImportsIntoState(next);
    } else if (sourceId === 'src_jobs') {
      next = this.mergeExternalSavedJobsIntoState(next, careerJobs);
    } else if (sourceId === 'src_ai') {
      next = this.mergeExternalAiProposalsIntoState(next);
    }
    this.commit(refreshSourceCounts(next, sourceId), {
      mirrorSkills: sourceId === 'src_skills',
    });
  }

  syncAllSources(careerJobs?: JobApplication[]) {
    const ts = nowIso();
    let next = this.state;
    next = this.mergeSkillsGraphIntoState(next);
    next = this.mergeNotionImportsIntoState(next);
    next = this.mergeExternalSavedJobsIntoState(next, careerJobs);
    next = this.mergeExternalAiProposalsIntoState(next);
    next = {
      ...next,
      lastFullSyncAt: ts,
      sources: next.sources.map((s) => ({ ...s, lastSyncedAt: ts })),
    };
    this.commit(refreshSourceCounts(next), { mirrorSkills: true, broadcastShell: true });
  }

  transmitCompiledToAiDesk(targetRoleId?: string, activeJobId?: string) {
    const compiled = getCompiledProfile(this.state, targetRoleId, activeJobId);
    this.broadcastToParent('ce:transmit-profile-to-ai', { compiled });
    return compiled;
  }
}

export const profileStore = new CanonicalProfileStore();

export function useCanonicalProfile(): CanonicalProfileState {
  return useSyncExternalStore(profileStore.subscribe, profileStore.getState, profileStore.getState);
}

export function buildCareerProfilePatchFromCanonical(
  prev: CareerProfile,
  canonical: CanonicalProfileState
): CareerProfile {
  const technical: string[] = [];
  const software: string[] = [];
  const professional: string[] = [];
  const industry: string[] = [];

  for (const sk of canonical.skills) {
    const cat = sk.category.toLowerCase();
    if (cat.includes('cad') || cat.includes('bim') || cat.includes('blender') || cat.includes('unreal')) {
      software.push(sk.name);
    } else if (cat.includes('full-stack') || cat.includes('web') || cat.includes('3d')) {
      technical.push(sk.name);
    } else if (cat.includes('industry')) {
      industry.push(sk.name);
    } else {
      professional.push(sk.name);
    }
  }

  return {
    ...prev,
    personal: {
      ...prev.personal,
      fullName: canonical.identity.fullName,
      title: canonical.identity.headline,
      location: canonical.identity.location,
      email: canonical.identity.email,
      phone: canonical.identity.phone,
      linkedin: canonical.identity.linkedin,
      portfolio: canonical.identity.portfolio,
      website: canonical.identity.website,
    },
    summary: {
      ...prev.summary,
      headline: canonical.identity.headline,
      summary: canonical.identity.bio,
    },
    workExperience: canonical.workExperience,
    skills: {
      technical,
      software,
      professional: Array.from(new Set([...professional, ...prev.skills.professional])),
      industry: Array.from(new Set([...industry, ...prev.skills.industry])),
    },
    updatedAt: canonical.updatedAt,
  };
}
