import type { CareerProfile, WorkExperienceItem } from './career';

export type AuthorityRank = 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'L6';

export type SkillGraphLevel = 'learning' | 'working' | 'strong' | 'expert';

export type ProfileTopView = 'social' | 'compiled' | 'precedence';

export type FeedTabId =
  | 'all'
  | 'notion'
  | 'experience'
  | 'skills'
  | 'jobs'
  | 'ai-queue';

export type PipelineSourceId =
  | 'src_manual'
  | 'src_skills'
  | 'src_resume'
  | 'src_notion'
  | 'src_jobs'
  | 'src_ai';

export type PipelineStatusLabel =
  | 'LOCKED'
  | 'UNLOCKED'
  | 'VERIFIED'
  | 'SYNCED'
  | 'INDEXED'
  | 'ACTIVE'
  | 'GUARDED';

export interface ProfileFieldLocks {
  headline: boolean;
  bio: boolean;
  location: boolean;
  roles: Record<string, boolean>;
}

export interface CanonicalIdentity {
  fullName: string;
  monogram: string;
  studioTag: string;
  handle: string;
  organizationLine: string;
  headline: string;
  location: string;
  email: string;
  phone: string;
  linkedin: string;
  portfolio: string;
  website: string;
  statusBanner: string;
  bio: string;
}

export interface PipelineSourceMeta {
  id: PipelineSourceId;
  rank: AuthorityRank;
  name: string;
  status: PipelineStatusLabel;
  countLabel: string;
  accent: 'emerald' | 'cobalt' | 'amber' | 'violet' | 'cyan';
  description: string;
  lastSyncedAt: string;
}

export interface CanonicalSkill {
  id: string;
  name: string;
  category: string;
  domain: 'Engineering' | 'Data & AI' | 'Cloud & DevOps';
  level: number; // 0 - 100
  graphLevel: SkillGraphLevel;
  proof: string;
  verified: boolean;
  isTarget?: boolean;
  lastUpdatedAt: string;
}

export interface SkillRoleRequirement {
  skillId: string;
  skillName: string;
  requiredLevel: SkillGraphLevel;
}

export interface SkillTargetRole {
  id: string;
  name: string;
  domain: string;
  requirements: SkillRoleRequirement[];
}

export interface SearchLane {
  id: 'lane_a' | 'lane_b' | 'lane_c' | 'lane_d';
  shortLabel: string;
  label: string;
  keywords: string[];
  active: boolean;
}

export interface SavedJobSnapshot {
  id: string;
  company: string;
  title: string;
  location: string;
  payRange: string;
  laneId?: SearchLane['id'];
  source: string;
  url?: string;
  description: string;
  requiredSkills: string[];
  savedAt: string;
  packetStaged: boolean;
  pinnedToAi: boolean;
  isReference?: boolean;
}

export interface ComputedJobFit extends SavedJobSnapshot {
  fitPct: number;
  matchedSkills: string[];
  missingSkills: string[];
  laneActive: boolean;
}

export type HitlProposalStatus = 'pending' | 'approved' | 'dismissed';

export interface AiProposedPatch {
  kind: 'add_skill' | 'boost_skill' | 'update_bio' | 'update_headline' | 'memory_rule' | 'milestone';
  skillName?: string;
  skillCategory?: string;
  skillDelta?: number;
  proposedText?: string;
  proof?: string;
}

export type FeedPostKind = 'showcase' | 'skillMilestone' | 'notionSnippet' | 'aiProposal' | 'milestone' | 'importAudit';

export interface ProfileFeedPost {
  id: string;
  kind: FeedPostKind;
  category: Exclude<FeedTabId, 'all' | 'jobs'>;
  sourceRank: AuthorityRank | 'HITL';
  sourceLabel: string;
  accent: 'emerald' | 'cobalt' | 'amber' | 'violet' | 'cyan';
  timestamp: string;
  createdAt: string;
  headline: string;
  body: string;
  pinnedToAi: boolean;
  tags: string[];
  domainTag?: string;
  referencePath?: string;
  referenceUrl?: string;
  stats?: Array<{ label: string; value: string }>;
  targetSkill?: string;
  snippet?: string;
  hitlStatus?: HitlProposalStatus;
  proposedPatch?: AiProposedPatch;
  mergeNote?: string;
}

export interface RoleMetadata {
  sourceRank: 'L1' | 'L3' | 'L1/L3';
  pinnedToAi: boolean;
  summary?: string;
}

export interface TargetSettingsSnapshot {
  companyName: string;
  jobTitle: string;
  location: string;
  jobPosting: string;
  resumeStyle: string;
  tone: string;
}

export interface CanonicalProfileState {
  version: number;
  updatedAt: string;
  lastFullSyncAt: string;
  identity: CanonicalIdentity;
  fieldLocks: ProfileFieldLocks;
  skills: CanonicalSkill[];
  targetRoles: SkillTargetRole[];
  selectedTargetRoleId: string;
  workExperience: WorkExperienceItem[];
  roleMeta: Record<string, RoleMetadata>;
  searchLanes: SearchLane[];
  savedJobs: SavedJobSnapshot[];
  posts: ProfileFeedPost[];
  targetSettings: TargetSettingsSnapshot;
  sources: PipelineSourceMeta[];
}

export interface CompiledProfilePacket {
  schema: string;
  generatedAt: string;
  syncPercentage: number;
  targetRole: {
    id: string;
    name: string;
    weightedCoveragePct: number;
    requiredMet: number;
    requiredTotal: number;
  };
  activeJob: {
    id: string;
    company: string;
    title: string;
    location: string;
    fitPct?: number;
  } | null;
  jsonObject: Record<string, unknown>;
  jsonText: string;
  systemPrompt: string;
  estimatedTokens: number;
}

export interface ParsedResumePayload {
  fileName?: string;
  parserMode: 'api' | 'client-docx' | 'client-pdf' | 'client-text' | 'pasted-text';
  personal?: Partial<CareerProfile['personal']>;
  summary?: {
    headline?: string;
    summary?: string;
    careerObjectives?: string;
  };
  workExperience?: WorkExperienceItem[];
  education?: CareerProfile['education'];
  skills?: {
    technical?: string[];
    software?: string[];
    professional?: string[];
    industry?: string[];
  };
  projects?: CareerProfile['projects'];
  unclear?: string[];
}
