import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { useCareer } from '../store/CareerContext';
import {
  buildCareerProfilePatchFromCanonical,
  computeJobFit,
  computeSyncPercentage,
  computeWeightedCoverage,
  formatRelativeTime,
  getCompiledProfile,
  profileStore,
  useCanonicalProfile,
} from '../store/profileStore';
import type {
  ComputedJobFit,
  FeedTabId,
  ParsedResumePayload,
  PipelineSourceMeta,
  ProfileFeedPost,
  ProfileTopView,
} from '../types/profile';
import type { WorkExperienceItem } from '../types/career';
import { ensureStableProfileIds } from '../utils/profileIds';
import { parseResumeFile, parseResumePlainText } from '../utils/resumeParser';
import { toSafeHttpUrl } from '../utils/urlSafety';
import { ResumeImportDiffModal } from './ResumeImportDiffModal';
import { CompiledContextModal, CompiledContextPanel } from './CompiledContextModal';
import { ProfileEditDrawer } from './ProfileEditDrawer';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'cobalt' | 'emerald' | 'amber' | 'violet';
}

const SAMPLE_AI_PROPOSALS = [
  {
    headline: 'Proposed Skill Addition: Navisworks Clash Detection',
    body: 'Extracted from recent BIM / CAD Technical Designer session: highlight introductory Navisworks model review workflows as a developing skill in your graph.',
    tags: ['Navisworks', 'Revit', 'BIM Coordination', 'HITL Gate'],
    proposedPatch: {
      kind: 'add_skill' as const,
      skillName: 'Navisworks',
      skillCategory: 'BIM',
      skillDelta: 62,
      proof: 'Multi-discipline clash review & structural cross-checks',
    },
  },
  {
    headline: 'Proposed Skill Boost: Revit Family QA & Sheet Automation',
    body: 'Session notes indicate completed template work linking G001–R002 titleblocks with Revit schedules. Approve to boost Revit proficiency by +4%.',
    tags: ['Revit', 'Sheet Index', 'Automation', 'HITL Gate'],
    proposedPatch: {
      kind: 'boost_skill' as const,
      skillName: 'Revit',
      skillDelta: 4,
    },
  },
  {
    headline: 'Proposed Bio Refinement: Emphasize Remote AEC Coordination',
    body: 'Suggested rewrite highlighting remote multi-sheet BIM production support. Protected by L1 lock if Summary Bio is locked.',
    tags: ['Slate AI', 'Bio', 'L1 Precedence'],
    proposedPatch: {
      kind: 'update_bio' as const,
      proposedText:
        'Remote-ready CAD/BIM Drafter and Creative Technologist specializing in Civil 3D, AutoCAD OSP utility plans, Revit sheet packages, and interactive Three.js spatial tools.',
    },
  },
];

const SAMPLE_RESUME_TEXT = `Jaime A. Hernandez
Senior CAD / BIM Specialist & Creative Technologist
Columbus, OH | jaime@xelime.studio | linkedin.com/in/jaime-xelime

SUMMARY
Experienced CAD technician specializing in civil utility drafting, underground fiber routing, and BIM transitions.

EXPERIENCE
Spatial Automation Developer | XELIME Studio | 2024 - Present
- Built browser-based 3D spatial CAD inspection tools with Three.js, TypeScript, and React.
- Implemented automated sheet-index QA templates covering G001 through R002 architectural packages.

CAD Drafter | EMH&T | 2022 - 2024
- Updated civil engineering plans and municipal utility submittals.

SKILLS
AutoCAD, Civil 3D, Revit, TypeScript, React, Bluebeam Revu, Dynamo, Navisworks`;

const ACCENT_DOT: Record<PipelineSourceMeta['accent'], string> = {
  emerald: 'bg-emerald-400',
  cobalt: 'bg-[#2e6ff2]',
  amber: 'bg-amber-400',
  violet: 'bg-violet-400',
  cyan: 'bg-cyan-400',
};

const ACCENT_TAG: Record<PipelineSourceMeta['accent'], string> = {
  emerald: 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
  cobalt: 'bg-[#2e6ff2]/15 border-[#2e6ff2]/35 text-[#60a5fa]',
  amber: 'bg-amber-500/12 border-amber-500/30 text-amber-300',
  violet: 'bg-violet-500/12 border-violet-500/30 text-violet-300',
  cyan: 'bg-cyan-500/12 border-cyan-500/30 text-cyan-300',
};

const TOAST_DOT: Record<ToastMessage['tone'], string> = {
  cobalt: 'bg-[#2e6ff2]',
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  violet: 'bg-violet-400',
};

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when iframe denies Clipboard API
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface RoleEditorDraft {
  id: string;
  position: string;
  company: string;
  location: string;
  startDate: string;
  endDate: string;
  summary: string;
  bulletsText: string;
  techText: string;
}

interface ProfileModuleProps {
  embedded?: boolean;
}

export function ProfileModule({ embedded = false }: ProfileModuleProps) {
  const { profile: careerProfile, updateProfile: updateCareerProfile, jobs: careerJobs, addJob } =
    useCareer();
  const state = useCanonicalProfile();

  const [topView, setTopView] = useState<ProfileTopView>('social');
  const [feedTab, setFeedTab] = useState<FeedTabId>('all');

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (
        data.type === 'ce:profile-navigate-view' &&
        (data.view === 'social' || data.view === 'compiled' || data.view === 'precedence')
      ) {
        setTopView(data.view);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const [selectedSkillFilter, setSelectedSkillFilter] = useState<string | null>(null);
  const [expandedSnippets, setExpandedSnippets] = useState<Record<string, boolean>>({});
  const [milestoneSkillName, setMilestoneSkillName] = useState<string>('Revit');

  // Inline bio edit
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');

  // Inline add skill form
  const [addingSkill, setAddingSkill] = useState(false);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillLevel, setNewSkillLevel] = useState(70);
  const [newSkillCategory, setNewSkillCategory] = useState('CAD & Civil');

  // Composer state
  const [composerTitle, setComposerTitle] = useState('');
  const [composerBody, setComposerBody] = useState('');
  const [composerType, setComposerType] = useState<'milestone' | 'skill' | 'objective' | 'notion' | 'ai'>('milestone');
  const [composerTags, setComposerTags] = useState('');

  // Inline role editor & add role
  const [editingRole, setEditingRole] = useState<RoleEditorDraft | null>(null);
  const [addingRole, setAddingRole] = useState(false);

  // Modals & drawers
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [contextModalOpen, setContextModalOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteResumeText, setPasteResumeText] = useState('');
  const [importingResume, setImportingResume] = useState(false);
  const [parsedResume, setParsedResume] = useState<ParsedResumePayload | null>(null);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [sampleIdx, setSampleIdx] = useState(0);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bootstrappedRef = useRef(false);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'cobalt') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3000);
  }, []);

  // Reconcile once with CareerContext on mount & hydrate blank guest Career Doc profile
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    const isCareerBlank =
      !careerProfile.personal.fullName.trim() &&
      !careerProfile.summary.summary.trim() &&
      careerProfile.workExperience.length === 0;
    if (isCareerBlank) {
      updateCareerProfile((prev) =>
        ensureStableProfileIds(buildCareerProfilePatchFromCanonical(prev, profileStore.getState()))
      );
    } else {
      profileStore.syncFromCareerContext(careerProfile, careerJobs);
    }
  }, [careerProfile, careerJobs, updateCareerProfile]);

  // Keep saved jobs synced when Career Doc jobs change
  useEffect(() => {
    if (careerJobs.length > 0) {
      profileStore.syncPipeline('src_jobs', careerJobs);
    }
  }, [careerJobs]);

  const mirrorCanonicalIntoCareerDoc = useCallback(() => {
    const latest = profileStore.getState();
    updateCareerProfile((prev) =>
      ensureStableProfileIds(buildCareerProfilePatchFromCanonical(prev, latest))
    );
  }, [updateCareerProfile]);

  const syncPct = useMemo(() => computeSyncPercentage(state), [state]);
  const coverage = useMemo(() => computeWeightedCoverage(state), [state]);

  const scoredJobs = useMemo<ComputedJobFit[]>(() => {
    return state.savedJobs
      .map((job) => computeJobFit(job, state.skills, state.searchLanes, state.targetSettings))
      .sort((a, b) => b.fitPct - a.fitPct);
  }, [state.savedJobs, state.skills, state.searchLanes, state.targetSettings]);

  const avgJobFit = useMemo(() => {
    if (scoredJobs.length === 0) return 0;
    return Math.round(scoredJobs.reduce((sum, j) => sum + j.fitPct, 0) / scoredJobs.length);
  }, [scoredJobs]);

  const notionPinCount = useMemo(
    () => state.posts.filter((p) => p.category === 'notion' || p.pinnedToAi).length,
    [state.posts]
  );

  const pendingAiCount = useMemo(
    () => state.posts.filter((p) => p.kind === 'aiProposal' && p.hitlStatus === 'pending').length,
    [state.posts]
  );

  const skillNameSetLower = useMemo(
    () => new Set(state.skills.map((s) => s.name.toLowerCase())),
    [state.skills]
  );

  const matchesSkillFilter = useCallback(
    (tags: string[], haystack: string) => {
      if (!selectedSkillFilter) return true;
      const needle = selectedSkillFilter.toLowerCase();
      return (
        tags.some((t) => t.toLowerCase().includes(needle)) ||
        haystack.toLowerCase().includes(needle)
      );
    },
    [selectedSkillFilter]
  );

  const filteredPosts = useMemo(() => {
    return state.posts.filter((post) => {
      const tabOk = feedTab === 'all' || post.category === feedTab;
      if (!tabOk) return false;
      return matchesSkillFilter(
        post.tags,
        `${post.headline} ${post.body} ${post.domainTag || ''} ${post.snippet || ''}`
      );
    });
  }, [state.posts, feedTab, matchesSkillFilter]);

  const filteredRoles = useMemo(() => {
    if (feedTab !== 'all' && feedTab !== 'experience') return [];
    return state.workExperience.filter((role) =>
      matchesSkillFilter(
        role.technologies || [],
        `${role.position} ${role.company} ${(role.responsibilities || []).join(' ')}`
      )
    );
  }, [state.workExperience, feedTab, matchesSkillFilter]);

  const filteredJobs = useMemo(() => {
    if (feedTab !== 'all' && feedTab !== 'jobs') return [];
    const list = scoredJobs.filter((job) =>
      matchesSkillFilter(
        [...job.matchedSkills, ...job.missingSkills],
        `${job.title} ${job.company} ${job.description}`
      )
    );
    return feedTab === 'all' ? list.slice(0, 2) : list;
  }, [scoredJobs, feedTab, matchesSkillFilter]);

  const totalVisibleItems = filteredPosts.length + filteredRoles.length + filteredJobs.length;

  // Merged timeline order for "All Activity": showcase -> first role -> skill milestone -> remaining roles -> notion -> AI proposals -> matched jobs
  type StreamEntry =
    | { kind: 'post'; id: string; sortRank: number; post: ProfileFeedPost }
    | { kind: 'role'; id: string; sortRank: number; role: WorkExperienceItem }
    | { kind: 'job'; id: string; sortRank: number; job: ComputedJobFit };

  const orderedStream = useMemo<StreamEntry[]>(() => {
    const entries: StreamEntry[] = [];
    filteredPosts.forEach((post, i) => {
      let rank = 20 + i;
      if (post.kind === 'milestone' || post.kind === 'importAudit') rank = 5 + i;
      else if (post.kind === 'showcase') rank = 10 + i;
      else if (post.kind === 'aiProposal' && post.hitlStatus === 'pending') rank = 14 + i;
      else if (post.kind === 'skillMilestone') rank = 30 + i;
      else if (post.kind === 'notionSnippet') rank = 45 + i;
      else rank = 60 + i;
      entries.push({ kind: 'post', id: post.id, sortRank: rank, post });
    });
    filteredRoles.forEach((role, i) => {
      entries.push({ kind: 'role', id: role.id, sortRank: 22 + i * 12, role });
    });
    filteredJobs.forEach((job, i) => {
      entries.push({ kind: 'job', id: job.id, sortRank: 52 + i * 5, job });
    });
    return entries.sort((a, b) => a.sortRank - b.sortRank);
  }, [filteredPosts, filteredRoles, filteredJobs]);

  const handleCopy = useCallback(
    async (text: string, label: string) => {
      const ok = await copyTextSafely(text);
      pushToast(ok ? label : 'Clipboard blocked by browser — select text to copy manually.', ok ? 'cobalt' : 'amber');
    },
    [pushToast]
  );

  const handleDownloadJson = useCallback(
    (jsonText: string) => {
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = state.identity.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'canonical';
      a.href = url;
      a.download = `${slug}_canonical_profile.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast(`Exported ${slug}_canonical_profile.json`, 'emerald');
    },
    [state.identity.fullName, pushToast]
  );

  const handleResumeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingResume(true);
    try {
      const parsed = await parseResumeFile(file, false);
      setParsedResume(parsed);
      setDiffModalOpen(true);
      pushToast(`Parsed ${file.name} — review staged L3 diff`, 'amber');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to parse resume file.', 'amber');
      setPasteModalOpen(true);
    } finally {
      setImportingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleParsePastedResume = () => {
    const trimmed = pasteResumeText.trim();
    if (trimmed.length < 20) {
      pushToast('Paste at least a few lines of resume text to extract diffs.', 'amber');
      return;
    }
    const parsed = parseResumePlainText(trimmed, 'pasted-text', 'pasted_resume.txt');
    setParsedResume(parsed);
    setPasteModalOpen(false);
    setDiffModalOpen(true);
    pushToast('Extracted resume text — review L1-protected diff', 'amber');
  };

  const handleApplyResumeDiff: React.ComponentProps<typeof ResumeImportDiffModal>['onApplyChanges'] = (delta) => {
    const result = profileStore.applyResumeImport({
      fileName: parsedResume?.fileName,
      personal: delta.personal,
      summary: delta.summary,
      workExperience: delta.workExperience,
      addedSkills: delta.addedSkills || [],
    });
    updateCareerProfile((prev) => {
      const canonicalPatched = buildCareerProfilePatchFromCanonical(prev, profileStore.getState());
      return ensureStableProfileIds({
        ...canonicalPatched,
        education: delta.education,
        projects: delta.projects,
        lastImportedAt: new Date().toISOString(),
      });
    });
    if (result.blockedLocks.length > 0) {
      pushToast(
        `Merged ${result.appliedCount} updates · L1 lock kept ${result.blockedLocks.join(', ')}`,
        'emerald'
      );
    } else {
      pushToast(`Merged ${result.appliedCount} approved resume update(s)`, 'emerald');
    }
  };

  const handlePublishPost = () => {
    if (!composerTitle.trim() || !composerBody.trim()) {
      pushToast('Enter both a title and description to publish.', 'amber');
      return;
    }
    const created = profileStore.publishPost({
      headline: composerTitle,
      body: composerBody,
      sourceType: composerType,
      tagsRaw: composerTags,
    });
    setComposerTitle('');
    setComposerBody('');
    setComposerTags('');
    if (created.hitlStatus === 'pending') {
      pushToast('Staged item in AI Staging Queue for HITL review', 'amber');
    } else {
      pushToast('Published update & synced to compiled profile packet', 'emerald');
    }
  };

  const handleAddSkill = (e: React.FormEvent) => {
    e.preventDefault();
    const added = profileStore.upsertSkill({
      name: newSkillName,
      level: newSkillLevel,
      category: newSkillCategory,
    });
    if (!added) {
      pushToast('Enter a skill name first.', 'amber');
      return;
    }
    mirrorCanonicalIntoCareerDoc();
    setNewSkillName('');
    setNewSkillLevel(70);
    setAddingSkill(false);
    pushToast(`Synced ${added.name} (${added.level}%) to Profile & Skills Graph`, 'cobalt');
  };

  const startEditRole = (role: WorkExperienceItem) => {
    setAddingRole(false);
    setEditingRole({
      id: role.id,
      position: role.position,
      company: role.company,
      location: role.location || 'Columbus, OH',
      startDate: role.startDate || '',
      endDate: role.isCurrent ? 'Present' : role.endDate || '',
      summary: state.roleMeta[role.id]?.summary || '',
      bulletsText: (role.responsibilities || []).join('\n'),
      techText: (role.technologies || []).join(', '),
    });
  };

  const startAddRole = () => {
    setAddingRole(true);
    setEditingRole({
      id: `role_${Date.now()}`,
      position: '',
      company: '',
      location: 'Columbus, OH',
      startDate: '2024',
      endDate: 'Present',
      summary: '',
      bulletsText: '',
      techText: 'AutoCAD, Revit',
    });
  };

  const saveRoleDraft = () => {
    if (!editingRole) return;
    if (!editingRole.position.trim() || !editingRole.company.trim()) {
      pushToast('Role title and company name are required.', 'amber');
      return;
    }
    const responsibilities = editingRole.bulletsText
      .split('\n')
      .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean);
    const technologies = editingRole.techText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const isCurrent = /^present|current$/i.test(editingRole.endDate.trim());

    if (addingRole) {
      profileStore.addRole(
        {
          id: editingRole.id,
          company: editingRole.company.trim(),
          position: editingRole.position.trim(),
          location: editingRole.location.trim(),
          employmentType: 'Full-time',
          startDate: editingRole.startDate.trim(),
          endDate: isCurrent ? 'Present' : editingRole.endDate.trim(),
          isCurrent,
          responsibilities,
          achievements: [],
          technologies,
        },
        editingRole.summary.trim() || undefined
      );
      pushToast(`Added ${editingRole.company.trim()} role (L1 locked)`, 'emerald');
    } else {
      profileStore.updateRole(
        editingRole.id,
        (prev) => ({
          ...prev,
          company: editingRole.company.trim(),
          position: editingRole.position.trim(),
          location: editingRole.location.trim(),
          startDate: editingRole.startDate.trim(),
          endDate: isCurrent ? 'Present' : editingRole.endDate.trim(),
          isCurrent,
          responsibilities,
          technologies,
        }),
        editingRole.summary.trim()
      );
      pushToast(`Updated ${editingRole.company.trim()} chronology`, 'emerald');
    }
    mirrorCanonicalIntoCareerDoc();
    setEditingRole(null);
    setAddingRole(false);
  };

  const handleStageJobPacket = (job: ComputedJobFit) => {
    profileStore.stageJobPacket(job.id);
    const alreadyTracked = careerJobs.some(
      (j) =>
        j.company.trim().toLowerCase() === job.company.trim().toLowerCase() &&
        j.jobTitle.trim().toLowerCase() === job.title.trim().toLowerCase()
    );
    if (!alreadyTracked) {
      addJob({
        company: job.company,
        jobTitle: job.title,
        jobLocation: job.location,
        sourceUrl: job.url || '',
        department: '',
        companyAddress: '',
        hiringManager: '',
        applicationDate: new Date().toISOString().slice(0, 10),
        status: 'Saved',
        jobDescription: job.description,
        requiredQualifications: job.requiredSkills,
        preferredQualifications: [],
        responsibilities: [],
        technicalRequirements: job.requiredSkills,
      });
    }
    pushToast(`Staged ${job.title} @ ${job.company} in Career Doc tracker`, 'emerald');
  };

  const handleStageSampleAiProposal = () => {
    const sample = SAMPLE_AI_PROPOSALS[sampleIdx % SAMPLE_AI_PROPOSALS.length];
    setSampleIdx((n) => n + 1);
    profileStore.queueAiProposal(sample);
    setTopView('social');
    setFeedTab('ai-queue');
    setSelectedSkillFilter(null);
    pushToast('New Slate AI proposal queued for HITL review', 'amber');
  };

  const toggleSkillFilter = (name: string | null) => {
    setTopView('social');
    setSelectedSkillFilter((prev) => (prev === name ? null : name));
  };

  const activeMilestoneSkill =
    state.skills.find((s) => s.name.toLowerCase() === milestoneSkillName.toLowerCase()) ||
    state.skills.find((s) => s.name === 'Revit') ||
    state.skills[0];

  const profileForDiffModal = useMemo(
    () => buildCareerProfilePatchFromCanonical(careerProfile, state),
    [careerProfile, state]
  );

  const renderRoleCard = (role: WorkExperienceItem) => {
    const isLocked = Boolean(state.fieldLocks.roles[role.id]);
    const meta = state.roleMeta[role.id] || { sourceRank: 'L1/L3', pinnedToAi: true };
    const isEditing = editingRole?.id === role.id && !addingRole;

    return (
      <article
        key={role.id}
        className="bg-[#18191e] border border-[#282b34] hover:border-[#3d4251] rounded-md p-4 transition-colors duration-150 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-md bg-amber-500/12 border border-amber-500/30 text-amber-300 font-mono-tabular text-[10px] font-semibold flex items-center justify-center shrink-0">
              {meta.sourceRank}
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-[#f1f3f5] truncate">
                {role.company}
                <span className="font-normal text-[#949ba6]"> · {role.location || 'Columbus, OH'}</span>
              </div>
              <div className="font-mono-tabular text-[11px] text-[#949ba6]">
                {role.startDate || '—'} – {role.isCurrent ? 'Present' : role.endDate || '—'} · Work Chronology
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const locked = profileStore.toggleRoleLock(role.id);
                pushToast(
                  locked ? `L1-locked ${role.company} role` : `Unlocked ${role.company} role for L3 updates`,
                  locked ? 'emerald' : 'amber'
                );
              }}
              className={`inline-flex items-center gap-1 font-mono-tabular text-[10px] font-semibold px-2 py-0.5 rounded border cursor-pointer transition-colors whitespace-nowrap ${
                isLocked
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                  : 'bg-amber-500/12 border-amber-500/35 text-amber-300'
              }`}
              title="Protect this role against lower-authority resume import overwrites"
            >
              {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
              {isLocked ? 'L1 LOCKED' : 'UNLOCKED'}
            </button>
            <button
              type="button"
              onClick={() => (isEditing ? setEditingRole(null) : startEditRole(role))}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#282b34] bg-[#202228] hover:bg-[#272a32] text-[11px] text-[#d0d5dd] cursor-pointer whitespace-nowrap"
            >
              <Pencil className="w-2.5 h-2.5" />
              {isEditing ? 'Close' : 'Edit'}
            </button>
          </div>
        </div>

        {isEditing && editingRole ? (
          <div className="bg-[#14161a] border border-[#282b34] rounded-md p-3 space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={editingRole.position}
                onChange={(e) => setEditingRole({ ...editingRole, position: e.target.value })}
                placeholder="Role title"
                className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
              />
              <input
                type="text"
                value={editingRole.company}
                onChange={(e) => setEditingRole({ ...editingRole, company: e.target.value })}
                placeholder="Company"
                className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
              />
              <input
                type="text"
                value={editingRole.startDate}
                onChange={(e) => setEditingRole({ ...editingRole, startDate: e.target.value })}
                placeholder="Start (e.g. 2022)"
                className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none font-mono-tabular"
              />
              <input
                type="text"
                value={editingRole.endDate}
                onChange={(e) => setEditingRole({ ...editingRole, endDate: e.target.value })}
                placeholder="End or Present"
                className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none font-mono-tabular"
              />
            </div>
            <input
              type="text"
              value={editingRole.summary}
              onChange={(e) => setEditingRole({ ...editingRole, summary: e.target.value })}
              placeholder="Concise one-line role overview"
              className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
            />
            <textarea
              rows={3}
              value={editingRole.bulletsText}
              onChange={(e) => setEditingRole({ ...editingRole, bulletsText: e.target.value })}
              placeholder="One highlight per line..."
              className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] leading-relaxed focus:outline-none resize-y"
            />
            <input
              type="text"
              value={editingRole.techText}
              onChange={(e) => setEditingRole({ ...editingRole, techText: e.target.value })}
              placeholder="Skills / tools (comma separated)"
              className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] font-mono-tabular focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRole(null)}
                className="px-3 py-1 rounded border border-[#282b34] bg-[#18191e] text-[#d0d5dd] hover:bg-[#272a32] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveRoleDraft}
                className="px-3 py-1 rounded bg-[#2e6ff2] hover:bg-[#3b82f6] text-white font-semibold cursor-pointer"
              >
                Save Role
              </button>
            </div>
          </div>
        ) : (
          <>
            <div>
              <h3 className="text-[15px] font-bold text-[#f1f3f5] leading-snug">{role.position}</h3>
              {meta.summary && (
                <p className="text-[13px] text-[#d0d5dd] leading-relaxed mt-1">{meta.summary}</p>
              )}
            </div>

            {role.responsibilities.length > 0 && (
              <div className="bg-[#202228] border border-[#282b34] rounded-md px-3.5 py-2.5">
                <ul className="list-disc pl-4 space-y-1 text-[12.5px] text-[#d0d5dd] leading-relaxed">
                  {role.responsibilities.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </div>
            )}

            {(role.technologies || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {role.technologies.map((tag) => {
                  const matched = skillNameSetLower.has(tag.toLowerCase());
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleSkillFilter(tag)}
                      className={`font-mono-tabular text-[11px] px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                        matched
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-[#202228] border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5]'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        <div className="pt-2.5 border-t border-[#282b34] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              const pinned = profileStore.toggleRolePin(role.id);
              pushToast(
                pinned ? `Pinned ${role.company} to compiled context` : `Excluded ${role.company} from compiled context`,
                'violet'
              );
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer transition-colors whitespace-nowrap ${
              meta.pinnedToAi
                ? 'bg-violet-500/15 border-violet-500/35 text-violet-300'
                : 'bg-[#202228] border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5]'
            }`}
          >
            <Pin className="w-3 h-3" />
            {meta.pinnedToAi ? 'Pinned in AI Context' : 'Pin to AI Context'}
          </button>
          <span className="font-mono-tabular text-[10.5px] text-[#6b7280]">
            Synced with Career Doc Resume Builder
          </span>
        </div>
      </article>
    );
  };

  const renderJobCard = (job: ComputedJobFit) => {
    const safeUrl = toSafeHttpUrl(job.url);
    const fitBadgeStyle =
      job.fitPct >= 75
        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
        : job.fitPct >= 55
        ? 'bg-[#2e6ff2]/15 border-[#2e6ff2]/35 text-[#60a5fa]'
        : 'bg-amber-500/15 border-amber-500/35 text-amber-300';

    return (
      <article
        key={job.id}
        className="bg-[#18191e] border border-[#282b34] hover:border-[#3d4251] rounded-md p-4 transition-colors duration-150 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-mono-tabular text-[10.5px] font-semibold flex items-center justify-center shrink-0">
              L5
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-[#f1f3f5] truncate">
                {job.company}
                <span className="font-normal text-[#949ba6]"> · {job.location}</span>
              </div>
              <div className="font-mono-tabular text-[11px] text-[#949ba6]">
                {job.source}
                {job.isReference ? ' · Starter Match' : ''} · {job.laneActive ? 'Lane Active' : 'Lane Paused'}
              </div>
            </div>
          </div>

          <span className={`font-mono-tabular text-xs font-bold px-2.5 py-1 rounded border shrink-0 ${fitBadgeStyle}`}>
            {job.fitPct}% Match
          </span>
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-bold text-[#f1f3f5] leading-snug">{job.title}</h3>
            {safeUrl && (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono-tabular text-[10.5px] text-[#60a5fa] hover:underline"
              >
                Source <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}
          </div>
          <p className="text-[13px] text-[#d0d5dd] leading-relaxed mt-1">{job.description}</p>
        </div>

        <div className="bg-[#202228] border border-[#282b34] rounded-md p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#949ba6]">
              Compensation:{' '}
              <span className="font-mono-tabular font-semibold text-emerald-300">{job.payRange}</span>
            </span>
            <span className="font-mono-tabular text-[11px] text-[#949ba6]">
              {job.matchedSkills.length}/{job.matchedSkills.length + job.missingSkills.length} skills covered
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {job.matchedSkills.map((sk) => (
              <button
                key={`m-${sk}`}
                type="button"
                onClick={() => toggleSkillFilter(sk)}
                className="inline-flex items-center gap-1 font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 cursor-pointer"
              >
                <Check className="w-2.5 h-2.5" />
                {sk}
              </button>
            ))}
            {job.missingSkills.map((sk) => {
              const alreadyTarget = state.skills.some(
                (s) => s.name.toLowerCase() === sk.toLowerCase() && s.isTarget
              );
              return (
                <button
                  key={`g-${sk}`}
                  type="button"
                  onClick={() => {
                    profileStore.upsertSkill({
                      name: sk,
                      level: alreadyTarget ? 55 : 40,
                      isTarget: !alreadyTarget,
                      proof: `Target skill added from ${job.title} @ ${job.company}`,
                    });
                    mirrorCanonicalIntoCareerDoc();
                    pushToast(
                      alreadyTarget
                        ? `Promoted ${sk} to active Working tier (55%)`
                        : `Added ${sk} to Target Skills & Skills Graph`,
                      'cobalt'
                    );
                  }}
                  className="inline-flex items-center gap-1 font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/35 text-amber-300 hover:bg-amber-500/20 cursor-pointer transition-colors"
                  title={alreadyTarget ? 'Click to boost to Working (55%)' : 'Add to Target Skills & sync with Skills Graph'}
                >
                  <Plus className="w-2.5 h-2.5" />
                  {alreadyTarget ? `${sk} (Target — Boost)` : `Add ${sk}`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2.5 border-t border-[#282b34] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              profileStore.loadJobIntoTargetSettings(job);
              pushToast(`Loaded ${job.company} into Target Settings rail`, 'cobalt');
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Target className="w-3.5 h-3.5 text-[#60a5fa]" />
            Load into Target Settings
          </button>

          <button
            type="button"
            onClick={() => handleStageJobPacket(job)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              job.packetStaged
                ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300'
                : 'bg-[#2e6ff2] hover:bg-[#3b82f6] text-white'
            }`}
          >
            {job.packetStaged ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Packet Staged
              </>
            ) : (
              'Stage Tailored Packet'
            )}
          </button>
        </div>
      </article>
    );
  };

  const renderPostCard = (post: ProfileFeedPost) => {
    const isExpanded = Boolean(expandedSnippets[post.id]);
    const safeLink = toSafeHttpUrl(post.referenceUrl);

    return (
      <article
        key={post.id}
        className="bg-[#18191e] border border-[#282b34] hover:border-[#3d4251] rounded-md p-4 transition-colors duration-150 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-md border font-mono-tabular text-[10.5px] font-semibold flex items-center justify-center shrink-0 ${ACCENT_TAG[post.accent]}`}
            >
              {post.sourceRank}
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-[#f1f3f5] truncate">
                {state.identity.fullName}
                <span className="font-normal text-[#949ba6]"> · {post.domainTag || post.sourceLabel}</span>
              </div>
              <div className="font-mono-tabular text-[11px] text-[#949ba6] truncate">{post.timestamp}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {post.pinnedToAi && (
              <span className="font-mono-tabular text-[10px] font-semibold px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 text-violet-300 whitespace-nowrap">
                AI CONTEXT
              </span>
            )}
            <span className={`font-mono-tabular text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${ACCENT_TAG[post.accent]}`}>
              {post.sourceLabel}
            </span>
          </div>
        </div>

        <div>
          <h3 className="text-[15px] font-bold text-[#f1f3f5] leading-snug">{post.headline}</h3>
          <p className="text-[13px] text-[#d0d5dd] leading-relaxed mt-1">{post.body}</p>
        </div>

        {/* Showcase compact metric strip */}
        {post.kind === 'showcase' && post.stats && (
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#282b34] rounded-md bg-[#202228] divide-y sm:divide-y-0 sm:divide-x divide-[#282b34]">
            {post.stats.map((st) => (
              <div key={st.label} className="px-3 py-2.5">
                <div className="font-mono-tabular text-[10px] uppercase text-[#949ba6]">{st.label}</div>
                <div className="font-mono-tabular text-xs font-bold text-[#f1f3f5] mt-0.5">{st.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Live Skill Graph Milestone */}
        {post.kind === 'skillMilestone' && activeMilestoneSkill && (
          <div className="bg-[#202228] border border-[#282b34] rounded-md p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular text-[10.5px] uppercase text-[#949ba6]">Target Role</span>
                <select
                  value={state.selectedTargetRoleId}
                  onChange={(e) => profileStore.setSelectedTargetRole(e.target.value)}
                  className="bg-[#111215] border border-[#282b34] rounded px-2 py-1 text-xs text-[#f1f3f5] font-medium focus:outline-none focus:border-[#2e6ff2]"
                >
                  {state.targetRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="font-mono-tabular text-xs font-bold text-[#60a5fa]">
                {coverage.pct}% Weighted Coverage ({coverage.requiredMet}/{coverage.requiredTotal} met)
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#111215] overflow-hidden">
              <div
                className="h-full bg-[#2e6ff2] transition-all duration-200"
                style={{ width: `${coverage.pct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  value={activeMilestoneSkill.name}
                  onChange={(e) => setMilestoneSkillName(e.target.value)}
                  aria-label="Select skill to boost"
                  className="bg-[#111215] border border-[#282b34] rounded px-2 py-1 text-xs text-[#f1f3f5] focus:outline-none"
                >
                  {state.skills.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.level}%)
                    </option>
                  ))}
                </select>
                <span className="font-mono-tabular text-[10.5px] uppercase text-[#949ba6] truncate">
                  {activeMilestoneSkill.graphLevel} tier
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const updated = profileStore.boostSkill(activeMilestoneSkill.name, 3);
                  if (updated) {
                    mirrorCanonicalIntoCareerDoc();
                    pushToast(
                      `Verified ${updated.name} → ${updated.level}% (${updated.graphLevel})`,
                      'cobalt'
                    );
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer transition-colors whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                Boost / Verify (+3%)
              </button>
            </div>
          </div>
        )}

        {/* Notion / Knowledge Snippet */}
        {post.kind === 'notionSnippet' && (post.snippet || post.referencePath || safeLink) && (
          <div className="bg-[#202228] border border-[#282b34] rounded-md p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-tabular text-[11px] text-violet-300 truncate max-w-[420px]">
                {post.referencePath || 'Indexed Knowledge Excerpt (RAG)'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {safeLink && (
                  <a
                    href={safeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono-tabular text-[10.5px] text-[#60a5fa] hover:underline"
                  >
                    Open <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
                {post.snippet && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSnippets((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[11px] text-[#d0d5dd] cursor-pointer whitespace-nowrap"
                  >
                    {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    {isExpanded ? 'Hide Snippet' : 'Preview Snippet'}
                  </button>
                )}
              </div>
            </div>
            {isExpanded && post.snippet && (
              <pre className="font-mono-tabular text-[11px] text-[#d0d5dd] bg-[#111215] border border-[#282b34] rounded p-2.5 whitespace-pre-wrap leading-relaxed">
                {post.snippet}
              </pre>
            )}
          </div>
        )}

        {/* HITL Gate Controls */}
        {post.kind === 'aiProposal' && (
          <div className="bg-[#202228] border border-[#282b34] rounded-md p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="font-mono-tabular text-[10.5px] font-semibold uppercase">
                {post.hitlStatus === 'pending' && (
                  <span className="text-amber-300">HITL Gate · Awaiting Approval</span>
                )}
                {post.hitlStatus === 'approved' && (
                  <span className="text-emerald-300">Approved · Active in System Prompt</span>
                )}
                {post.hitlStatus === 'dismissed' && (
                  <span className="text-[#949ba6]">Dismissed · Excluded from Profile</span>
                )}
              </div>
              {post.mergeNote && <p className="text-[11.5px] text-[#949ba6]">{post.mergeNote}</p>}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {post.hitlStatus !== 'approved' && (
                <button
                  type="button"
                  onClick={() => {
                    const res = profileStore.resolveAiProposal(post.id, 'approved');
                    mirrorCanonicalIntoCareerDoc();
                    pushToast(res.note, res.blocked ? 'amber' : 'emerald');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3 h-3" />
                  Approve &amp; Merge
                </button>
              )}
              {post.hitlStatus !== 'dismissed' && (
                <button
                  type="button"
                  onClick={() => {
                    const res = profileStore.resolveAiProposal(post.id, 'dismissed');
                    pushToast(res.note, 'amber');
                  }}
                  className="px-2.5 py-1 rounded text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5] cursor-pointer whitespace-nowrap"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {post.tags.map((tag) => {
            const matched = skillNameSetLower.has(tag.toLowerCase());
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleSkillFilter(tag)}
                className={`font-mono-tabular text-[11px] px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                  matched
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-[#202228] border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5]'
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>

        <div className="pt-2.5 border-t border-[#282b34] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              const pinned = profileStore.togglePinPost(post.id);
              pushToast(
                pinned ? 'Pinned card into Slate AI compiled context' : 'Unpinned card from AI context',
                'violet'
              );
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer transition-colors whitespace-nowrap ${
              post.pinnedToAi
                ? 'bg-violet-500/15 border-violet-500/35 text-violet-300'
                : 'bg-[#202228] border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5]'
            }`}
          >
            <Pin className="w-3 h-3" />
            {post.pinnedToAi ? 'Pinned in AI Context' : 'Pin to AI Context'}
          </button>
          <span className="font-mono-tabular text-[10.5px] text-[#6b7280]">
            {post.pinnedToAi ? 'Included in getCompiledProfile()' : 'Archived from prompt'}
          </span>
        </div>
      </article>
    );
  };

  return (
    <div
      className={`${
        embedded ? 'min-h-screen' : 'min-h-[calc(100vh-56px)]'
      } bg-[#111215] text-[#f1f3f5]`}
    >
      {/* Hidden File Input for L3 Resume Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        onChange={handleResumeFileChange}
        className="hidden"
      />

      {/* Sticky Sub-Header Bar (Single-Elevation Graphite) */}
      <header className="sticky top-0 z-30 bg-[#14161a] border-b border-[#282b34] px-4 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <nav
          aria-label="Profile Workspace Views"
          className="flex items-center gap-1 bg-[#18191e] border border-[#282b34] rounded-md p-0.5 overflow-x-auto"
        >
          {(
            [
              { id: 'social', label: 'Social Profile' },
              { id: 'compiled', label: 'Compiled Context Packet' },
              { id: 'precedence', label: 'Sync & Precedence (L1–L6)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTopView(item.id)}
              className={`px-3 py-1 rounded text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                topView === item.id
                  ? 'bg-[#2e6ff2] text-white font-semibold'
                  : 'text-[#949ba6] hover:text-[#f1f3f5]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => {
              try {
                if (window.parent && window.parent !== window) {
                  window.parent.postMessage(
                    { type: 'ce:open-settings', section: 'profile' },
                    window.location.origin
                  );
                  return;
                }
              } catch {
                // Fall back to inline precedence tab when running standalone
              }
              setTopView('precedence');
            }}
            title="Open Profile & Locks in Settings"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-[#949ba6]" />
            Settings
          </button>
          <button
            type="button"
            onClick={() => setEditDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5 text-[#949ba6]" />
            Edit Profile
          </button>
          <button
            type="button"
            onClick={handleStageSampleAiProposal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-violet-500/12 hover:bg-violet-500/20 border border-violet-500/35 text-violet-300 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Stage AI Proposal
          </button>
          <button
            type="button"
            onClick={() => handleDownloadJson(getCompiledProfile(state).jsonText)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </header>

      {/* Main Centered Container */}
      <div className="max-w-[1180px] mx-auto px-4 py-4 pb-12 space-y-4">
        {/* HERO BANNER & IDENTITY CARD */}
        <section className="bg-[#18191e] border border-[#282b34] rounded-lg overflow-hidden">
          <div className="relative h-[156px] bg-[#14161a] border-b border-[#282b34] overflow-hidden">
            {/* Flat Architectural CAD Wireframe SVG */}
            <svg
              viewBox="0 0 1200 180"
              preserveAspectRatio="xMidYMid slice"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              <defs>
                <pattern id="ceCadGrid" width="36" height="36" patternUnits="userSpaceOnUse">
                  <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#22252e" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="1200" height="180" fill="url(#ceCadGrid)" />
              <polygon
                points="900,24 976,62 976,138 900,174 824,138 824,62"
                fill="none"
                stroke="#2e6ff2"
                strokeOpacity="0.45"
                strokeWidth="1.1"
              />
              <line x1="900" y1="24" x2="900" y2="100" stroke="#2e6ff2" strokeOpacity="0.4" strokeWidth="1" />
              <line x1="824" y1="62" x2="900" y2="100" stroke="#2e6ff2" strokeOpacity="0.4" strokeWidth="1" />
              <line x1="976" y1="62" x2="900" y2="100" stroke="#2e6ff2" strokeOpacity="0.4" strokeWidth="1" />
              <line
                x1="900"
                y1="100"
                x2="900"
                y2="174"
                stroke="#2e6ff2"
                strokeOpacity="0.3"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <circle
                cx="1068"
                cy="96"
                r="52"
                fill="none"
                stroke="#8b5cf6"
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="5 4"
              />
              <line x1="1010" y1="96" x2="1126" y2="96" stroke="#3d4251" strokeWidth="0.75" />
              <line x1="1068" y1="38" x2="1068" y2="154" stroke="#3d4251" strokeWidth="0.75" />
              <line x1="28" y1="146" x2="720" y2="146" stroke="#2e323d" strokeWidth="1" />
              <text
                x="32"
                y="138"
                fill="#6b7280"
                fontFamily="JetBrains Mono, monospace"
                fontSize="10"
              >
                SHEET G001 // XELIME CANONICAL PROFILE CONTROL PLANE // ELEV +100.00&apos;
              </text>
            </svg>

            {/* Availability Status Pill */}
            <div className="relative z-10 p-3 flex flex-wrap items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  profileStore.cycleStatusBanner();
                  pushToast('Updated availability status banner', 'emerald');
                }}
                title="Click to cycle availability status"
                className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#111215]/95 border border-emerald-500/35 hover:border-emerald-400 text-[11.5px] text-[#f1f3f5] cursor-pointer transition-colors max-w-full"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="truncate">{state.identity.statusBanner}</span>
              </button>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={importingResume}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[11.5px] font-medium text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  {importingResume ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  Import Resume (PDF/DOCX)
                </button>
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[11.5px] font-medium text-[#d0d5dd] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5 text-[#949ba6]" />
                  Paste Text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const added = profileStore.syncNotion();
                    pushToast(
                      added > 0
                        ? `Synced ${added} new Notion page(s) into knowledge pins`
                        : 'Notion knowledge pins verified — up to date',
                      'violet'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[11.5px] font-medium text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <FolderKanban className="w-3.5 h-3.5 text-violet-400" />
                  Sync Notion
                </button>
                <button
                  type="button"
                  onClick={() => setContextModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[11.5px] font-medium text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                  Inspect Context
                </button>
              </div>
            </div>
          </div>

          <div className="px-5 pb-4">
            <div className="flex flex-wrap items-end justify-between gap-3 -mt-10 mb-3 relative z-10">
              <div className="relative w-[88px] h-[88px] rounded-xl bg-[#202228] border-4 border-[#18191e] flex flex-col items-center justify-center shrink-0">
                <span className="font-ui text-2xl font-bold tracking-tight text-[#f1f3f5]">
                  {state.identity.monogram}
                </span>
                <span className="font-mono-tabular text-[9px] tracking-[0.16em] text-[#949ba6] -mt-0.5">
                  {state.identity.studioTag}
                </span>
                <span
                  title="L1 Canonical Verified Identity"
                  className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#2e6ff2] border-2 border-[#18191e] text-white flex items-center justify-center"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-11 sm:pt-0">
                <button
                  type="button"
                  onClick={() => setEditDrawerOpen(true)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
                >
                  Edit Bio &amp; Locks
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      `${state.identity.fullName} (${state.identity.handle}) — ${state.identity.headline} | ${state.identity.location}`,
                      'Copied shareable profile summary'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#949ba6]" />
                  Share Card
                </button>
                <button
                  type="button"
                  onClick={() => {
                    profileStore.syncAllSources(careerJobs);
                    mirrorCanonicalIntoCareerDoc();
                    pushToast('Synchronized all 6 pipelines & recompiled context packet', 'emerald');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync All 6 Sources
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="font-ui text-[22px] font-bold tracking-tight text-[#f1f3f5]">
                {state.identity.fullName}
              </h1>
              <span className="font-mono-tabular text-xs text-[#949ba6]">{state.identity.handle}</span>
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-md bg-[#2e6ff2]/12 border border-[#2e6ff2]/35">
                <span className="font-mono-tabular text-[11px] font-semibold text-[#60a5fa]">
                  {syncPct}% Master Profile Sync
                </span>
                <span className="w-12 h-1.5 rounded-full bg-[#111215] overflow-hidden hidden sm:inline-block">
                  <span
                    className="block h-full bg-[#2e6ff2] transition-all duration-200"
                    style={{ width: `${syncPct}%` }}
                  />
                </span>
              </div>
            </div>

            <p className="text-[13.5px] text-[#e4e7ec] mt-1.5 max-w-3xl leading-snug">
              {state.identity.headline}
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#949ba6] mt-2 mb-3.5">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#6b7280]" />
                {state.identity.location}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#6b7280]" />
                {state.identity.organizationLine}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                L1 Precedence Guard Active
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#6b7280]" />
                Last Sync:{' '}
                <span className="font-mono-tabular text-[#f1f3f5]">
                  {formatRelativeTime(state.lastFullSyncAt)}
                </span>
              </span>
            </div>

            {/* 4-Column Interactive Social Telemetry Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 border border-[#282b34] rounded-md bg-[#202228] divide-y md:divide-y-0 md:divide-x divide-[#282b34] overflow-hidden">
              <button
                type="button"
                onClick={() => setTopView('precedence')}
                className="px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#272a32] cursor-pointer transition-colors"
              >
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-[#f1f3f5]">
                    {state.sources.length}
                  </div>
                  <div className="text-[11px] text-[#949ba6]">Connected Pipelines</div>
                </div>
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-[#18191e] border border-[#282b34] text-emerald-300">
                  ACTIVE
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTopView('social');
                  setFeedTab('skills');
                  setSelectedSkillFilter(null);
                }}
                className="px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#272a32] cursor-pointer transition-colors"
              >
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-[#f1f3f5]">
                    {state.skills.length}
                  </div>
                  <div className="text-[11px] text-[#949ba6]">Verified Skills</div>
                </div>
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-[#18191e] border border-[#282b34] text-[#60a5fa]">
                  {coverage.pct}% ROLE
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTopView('social');
                  setFeedTab('notion');
                  setSelectedSkillFilter(null);
                }}
                className="px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#272a32] cursor-pointer transition-colors"
              >
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-[#f1f3f5]">
                    {notionPinCount}
                  </div>
                  <div className="text-[11px] text-[#949ba6]">Indexed Notion Pins</div>
                </div>
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-[#18191e] border border-[#282b34] text-violet-300">
                  RAG
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTopView('social');
                  setFeedTab('jobs');
                  setSelectedSkillFilter(null);
                }}
                className="px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#272a32] cursor-pointer transition-colors"
              >
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-[#f1f3f5]">
                    {state.savedJobs.length}
                  </div>
                  <div className="text-[11px] text-[#949ba6]">Saved Jobs Matched</div>
                </div>
                <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-[#18191e] border border-[#282b34] text-emerald-300">
                  {avgJobFit}% AVG
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* VIEW 1: SOCIAL PROFILE TWO-COLUMN WORKSPACE */}
        {topView === 'social' && (
          <div className="grid grid-cols-1 md:grid-cols-[292px_minmax(0,1fr)] gap-4 items-start">
            {/* Sticky Left Rail — About & Connected Stack */}
            <aside className="md:sticky md:top-14 space-y-4">
              {/* Summary Bio with L1 Precedence Lock */}
              <div className="bg-[#18191e] border border-[#282b34] rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#f1f3f5]">
                    About &amp; Positioning
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      const locked = profileStore.toggleFieldLock('bio');
                      pushToast(
                        locked ? 'L1 Lock enabled on Summary Bio' : 'L1 Lock released on Summary Bio',
                        locked ? 'emerald' : 'amber'
                      );
                    }}
                    className={`inline-flex items-center gap-1 font-mono-tabular text-[10px] font-semibold px-2 py-0.5 rounded border cursor-pointer transition-colors whitespace-nowrap ${
                      state.fieldLocks.bio
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                        : 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    {state.fieldLocks.bio ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    {state.fieldLocks.bio ? 'L1 LOCKED' : 'UNLOCKED'}
                  </button>
                </div>

                {editingBio ? (
                  <div className="space-y-2">
                    <textarea
                      rows={5}
                      value={bioDraft}
                      onChange={(e) => setBioDraft(e.target.value)}
                      className="w-full bg-[#111215] border border-[#2e6ff2] rounded-md px-2.5 py-2 text-[12.5px] text-[#f1f3f5] leading-relaxed resize-y focus:outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingBio(false)}
                        className="px-2.5 py-1 rounded text-[11px] bg-[#202228] border border-[#282b34] text-[#d0d5dd] hover:bg-[#272a32] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (bioDraft.trim()) {
                            profileStore.updateIdentity({ bio: bioDraft.trim() }, { bio: true });
                            mirrorCanonicalIntoCareerDoc();
                            pushToast('Saved & L1-locked Summary Bio', 'emerald');
                          }
                          setEditingBio(false);
                        }}
                        className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
                      >
                        Save L1 Bio
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[12.5px] text-[#d0d5dd] leading-relaxed">{state.identity.bio}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setBioDraft(state.identity.bio);
                        setEditingBio(true);
                      }}
                      className="w-full py-1.5 rounded-md text-[11.5px] font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#d0d5dd] cursor-pointer transition-colors"
                    >
                      Edit Summary Inline
                    </button>
                  </>
                )}
              </div>

              {/* Connected Data Sources (Authority L1 -> L6) */}
              <div className="bg-[#18191e] border border-[#282b34] rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#f1f3f5]">
                    Connected Sources
                  </h2>
                  <span className="font-mono-tabular text-[10px] text-emerald-400">6/6 SYNCED</span>
                </div>
                <div className="divide-y divide-[#282b34] border border-[#282b34] rounded-md bg-[#202228] overflow-hidden">
                  {state.sources.map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setTopView('precedence')}
                      title={`${src.description} (Last sync: ${formatRelativeTime(src.lastSyncedAt)})`}
                      className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#272a32] cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ACCENT_DOT[src.accent]}`} />
                        <span className="font-mono-tabular text-[10px] font-semibold text-[#949ba6] shrink-0">
                          {src.rank}
                        </span>
                        <span className="text-[11.5px] font-medium text-[#f1f3f5] truncate">
                          {src.name}
                        </span>
                      </div>
                      <span className="font-mono-tabular text-[10px] text-[#949ba6] shrink-0">
                        {src.countLabel}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Top Verified Skills (Bidirectional with Skills Graph) */}
              <div className="bg-[#18191e] border border-[#282b34] rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#f1f3f5]">
                    Verified Skills
                  </h2>
                  <div className="flex items-center gap-2">
                    {selectedSkillFilter && (
                      <button
                        type="button"
                        onClick={() => setSelectedSkillFilter(null)}
                        className="font-mono-tabular text-[10.5px] text-[#60a5fa] hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAddingSkill((v) => !v)}
                      className="inline-flex items-center gap-0.5 font-mono-tabular text-[10.5px] px-1.5 py-0.5 rounded bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#d0d5dd] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add
                    </button>
                  </div>
                </div>

                {addingSkill && (
                  <form
                    onSubmit={handleAddSkill}
                    className="p-2.5 rounded-md bg-[#14161a] border border-[#282b34] space-y-2 text-xs"
                  >
                    <input
                      type="text"
                      value={newSkillName}
                      onChange={(e) => setNewSkillName(e.target.value)}
                      placeholder="Skill name (e.g. TypeScript)"
                      className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2 py-1 text-xs text-[#f1f3f5] focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={newSkillCategory}
                        onChange={(e) => setNewSkillCategory(e.target.value)}
                        className="flex-1 bg-[#111215] border border-[#282b34] rounded px-2 py-1 text-[11px] text-[#f1f3f5] focus:outline-none"
                      >
                        <option value="CAD & Civil">CAD &amp; Civil</option>
                        <option value="BIM">BIM</option>
                        <option value="3D & Spatial Web">3D &amp; Spatial Web</option>
                        <option value="3D Modeling">3D Modeling</option>
                        <option value="Real-Time 3D">Real-Time 3D</option>
                        <option value="Full-Stack">Full-Stack</option>
                      </select>
                      <input
                        type="number"
                        min={10}
                        max={100}
                        value={newSkillLevel}
                        onChange={(e) => setNewSkillLevel(Number(e.target.value) || 50)}
                        aria-label="Skill proficiency percentage"
                        className="w-16 bg-[#111215] border border-[#282b34] rounded px-2 py-1 text-[11px] font-mono-tabular text-[#f1f3f5] focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddingSkill(false)}
                        className="px-2 py-1 rounded text-[11px] text-[#949ba6] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
                      >
                        Save &amp; Sync
                      </button>
                    </div>
                  </form>
                )}

                <p className="text-[11px] text-[#949ba6]">
                  Click any skill to filter stream proof. Updates sync with the Skills tab.
                </p>

                <div className="space-y-1.5">
                  {state.skills.map((sk) => {
                    const selected = selectedSkillFilter === sk.name;
                    return (
                      <div
                        key={sk.id}
                        className={`group rounded-md border px-2.5 py-2 transition-colors ${
                          selected
                            ? 'bg-[#2e6ff2]/14 border-[#2e6ff2]'
                            : 'bg-[#202228] border-[#282b34] hover:border-[#3d4251]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <button
                            type="button"
                            onClick={() => toggleSkillFilter(sk.name)}
                            className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer flex-1"
                          >
                            <span className="text-xs font-semibold text-[#f1f3f5] truncate">
                              {sk.name}
                            </span>
                            {sk.isTarget && (
                              <span className="font-mono-tabular text-[9px] uppercase px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 shrink-0">
                                target
                              </span>
                            )}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                profileStore.boostSkill(sk.name, -5);
                                mirrorCanonicalIntoCareerDoc();
                              }}
                              aria-label={`Decrease ${sk.name} proficiency`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-4 h-4 rounded bg-[#18191e] border border-[#282b34] text-[10px] text-[#949ba6] hover:text-white flex items-center justify-center cursor-pointer transition-opacity"
                            >
                              -
                            </button>
                            <span className="font-mono-tabular text-[11px] font-medium text-[#60a5fa] w-8 text-right">
                              {sk.level}%
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                profileStore.boostSkill(sk.name, 5);
                                mirrorCanonicalIntoCareerDoc();
                              }}
                              aria-label={`Increase ${sk.name} proficiency`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-4 h-4 rounded bg-[#18191e] border border-[#282b34] text-[10px] text-[#949ba6] hover:text-white flex items-center justify-center cursor-pointer transition-opacity"
                            >
                              +
                            </button>
                            {state.skills.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  profileStore.removeSkill(sk.id);
                                  mirrorCanonicalIntoCareerDoc();
                                  if (selectedSkillFilter === sk.name) setSelectedSkillFilter(null);
                                  pushToast(`Removed ${sk.name} from Profile & Skills Graph`, 'amber');
                                }}
                                aria-label={`Remove ${sk.name}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[#6b7280] hover:text-rose-400 cursor-pointer ml-0.5 transition-opacity"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSkillFilter(sk.name)}
                          className="w-full h-1.5 rounded-full bg-[#111215] overflow-hidden block cursor-pointer"
                          aria-label={`Filter activity by ${sk.name}`}
                        >
                          <span
                            className={`block h-full rounded-full transition-all duration-200 ${
                              sk.isTarget ? 'bg-amber-400' : 'bg-[#2e6ff2]'
                            }`}
                            style={{ width: `${sk.level}%` }}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Active Search Lanes (Synced with Columbus Jobs) */}
              <div className="bg-[#18191e] border border-[#282b34] rounded-md p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-[#f1f3f5]">
                    Active Search Lanes
                  </h2>
                  <span className="font-mono-tabular text-[10px] text-[#949ba6]">Columbus / Remote</span>
                </div>
                <div className="space-y-1.5">
                  {state.searchLanes.map((lane) => (
                    <button
                      key={lane.id}
                      type="button"
                      onClick={() => {
                        const updated = profileStore.toggleSearchLane(lane.id);
                        if (updated) {
                          pushToast(
                            `${updated.shortLabel} ${updated.active ? 'activated' : 'paused'} — match scores updated`,
                            'cobalt'
                          );
                        }
                      }}
                      className={`w-full px-2.5 py-2 rounded-md border text-left flex items-center justify-between gap-2 text-[11.5px] cursor-pointer transition-colors ${
                        lane.active
                          ? 'bg-[#2e6ff2]/10 border-[#2e6ff2]/40 text-[#f1f3f5]'
                          : 'bg-[#14161a] border-[#282b34] text-[#6b7280] hover:text-[#949ba6]'
                      }`}
                    >
                      <span className="truncate">{lane.label}</span>
                      <span
                        className={`font-mono-tabular text-[9.5px] font-semibold shrink-0 ${
                          lane.active ? 'text-[#60a5fa]' : 'text-[#6b7280]'
                        }`}
                      >
                        {lane.active ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            {/* Center Column — Interactive Social Stream & Composer */}
            <main className="space-y-3.5 min-w-0">
              {/* Inline Profile Update & Milestone Composer */}
              <div className="bg-[#18191e] border border-[#282b34] rounded-md p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-md bg-[#202228] border border-[#282b34] font-ui text-xs font-bold text-[#60a5fa] flex items-center justify-center shrink-0">
                    {state.identity.monogram}
                  </div>
                  <div className="flex-1 space-y-2 min-w-0">
                    <input
                      type="text"
                      value={composerTitle}
                      onChange={(e) => setComposerTitle(e.target.value)}
                      placeholder="Log a project milestone, skill proof, or career objective..."
                      className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-1.5 text-[13px] text-[#f1f3f5] placeholder:text-[#6b7280] focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={composerBody}
                      onChange={(e) => setComposerBody(e.target.value)}
                      placeholder="Add technical scope, CAD/BIM standards, or metrics to write into your canonical profile..."
                      className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-1.5 text-xs text-[#f1f3f5] placeholder:text-[#6b7280] leading-relaxed focus:outline-none resize-y"
                    />
                  </div>
                </div>
                <div className="pt-2 border-t border-[#282b34] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={composerType}
                      onChange={(e) => setComposerType(e.target.value as typeof composerType)}
                      aria-label="Update category and authority level"
                      className="bg-[#202228] border border-[#282b34] rounded-md px-2.5 py-1 text-[11.5px] font-mono-tabular text-[#f1f3f5] focus:outline-none focus:border-[#2e6ff2]"
                    >
                      <option value="milestone">Project Milestone (L1)</option>
                      <option value="skill">Skill Proof (L2)</option>
                      <option value="objective">Career Objective (L1)</option>
                      <option value="notion">Notion / KB Pin (L4)</option>
                      <option value="ai">AI Memory Proposal (HITL)</option>
                    </select>
                    <input
                      type="text"
                      value={composerTags}
                      onChange={(e) => setComposerTags(e.target.value)}
                      placeholder="Tags: AutoCAD, Three.js"
                      className="bg-[#202228] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1 text-[11.5px] font-mono-tabular text-[#f1f3f5] placeholder:text-[#6b7280] w-44 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handlePublishPost}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer transition-colors whitespace-nowrap"
                  >
                    Post &amp; Sync
                  </button>
                </div>
              </div>

              {/* Stream Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {(
                  [
                    { id: 'all', label: 'All Activity' },
                    { id: 'notion', label: 'Pinned Work & Notion' },
                    { id: 'experience', label: 'Experience & Resume' },
                    { id: 'skills', label: 'Skill Proofs' },
                    { id: 'jobs', label: 'Saved Job Matches' },
                    { id: 'ai-queue', label: 'AI Staging Queue', badge: pendingAiCount },
                  ] as Array<{ id: FeedTabId; label: string; badge?: number }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFeedTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      feedTab === tab.id
                        ? 'bg-[#2e6ff2] border-[#2e6ff2] text-white font-semibold'
                        : 'bg-[#18191e] border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5] hover:border-[#3d4251]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.badge === 'number' && tab.badge > 0 && (
                      <span
                        className={`font-mono-tabular text-[10px] font-bold px-1.5 py-0.2 rounded ${
                          feedTab === tab.id
                            ? 'bg-black/25 text-white'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setTopView('compiled')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#18191e] border border-[#282b34] text-[#949ba6] hover:text-[#f1f3f5] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Compiled Context
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>

              {/* Experience Tab Quick Action Header */}
              {feedTab === 'experience' && (
                <div className="flex items-center justify-between gap-2 bg-[#14161a] border border-[#282b34] rounded-md px-3.5 py-2">
                  <span className="font-mono-tabular text-[11px] text-[#949ba6]">
                    {state.workExperience.length} structured role(s) synced with Resume Builder
                  </span>
                  <button
                    type="button"
                    onClick={startAddRole}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Role
                  </button>
                </div>
              )}

              {/* Add New Role Inline Panel */}
              {addingRole && editingRole && (
                <div className="bg-[#18191e] border border-[#2e6ff2] rounded-md p-4 space-y-2.5 text-xs">
                  <div className="font-semibold text-sm text-[#f1f3f5]">Add Work Experience (L1 Locked)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editingRole.position}
                      onChange={(e) => setEditingRole({ ...editingRole, position: e.target.value })}
                      placeholder="Position title"
                      className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={editingRole.company}
                      onChange={(e) => setEditingRole({ ...editingRole, company: e.target.value })}
                      placeholder="Company name"
                      className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={editingRole.startDate}
                      onChange={(e) => setEditingRole({ ...editingRole, startDate: e.target.value })}
                      placeholder="Start date"
                      className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] font-mono-tabular focus:outline-none"
                    />
                    <input
                      type="text"
                      value={editingRole.endDate}
                      onChange={(e) => setEditingRole({ ...editingRole, endDate: e.target.value })}
                      placeholder="End date or Present"
                      className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] font-mono-tabular focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={editingRole.bulletsText}
                    onChange={(e) => setEditingRole({ ...editingRole, bulletsText: e.target.value })}
                    placeholder="Key accomplishments or responsibilities (one per line)"
                    className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded px-2.5 py-1.5 text-[#f1f3f5] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingRole(false);
                        setEditingRole(null);
                      }}
                      className="px-3 py-1 rounded bg-[#202228] border border-[#282b34] text-[#d0d5dd] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={saveRoleDraft}
                      className="px-3 py-1 rounded bg-[#2e6ff2] hover:bg-[#3b82f6] text-white font-semibold cursor-pointer"
                    >
                      Save Role
                    </button>
                  </div>
                </div>
              )}

              {/* Active Skill Filter Banner */}
              {selectedSkillFilter && (
                <div className="flex items-center justify-between gap-2 bg-[#2e6ff2]/12 border border-[#2e6ff2]/35 rounded-md px-3.5 py-2 text-xs text-[#93c5fd]">
                  <span>
                    Filtering stream by <strong className="text-white">{selectedSkillFilter}</strong> ({totalVisibleItems}{' '}
                    item{totalVisibleItems === 1 ? '' : 's'})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSkillFilter(null)}
                    className="px-2 py-0.5 rounded bg-[#18191e] border border-[#282b34] text-[11px] text-[#f1f3f5] hover:bg-[#272a32] cursor-pointer"
                  >
                    Clear Filter
                  </button>
                </div>
              )}

              {/* Stream Cards / Empty State */}
              {totalVisibleItems === 0 ? (
                <div className="bg-[#18191e] border border-[#282b34] rounded-md px-6 py-10 text-center space-y-2.5">
                  <div className="text-sm font-semibold text-[#f1f3f5]">
                    No profile activity matches this filter
                  </div>
                  <p className="text-xs text-[#949ba6] max-w-md mx-auto">
                    Clear the selected tab or skill filter to browse proofs, chronology, matched jobs, and staged AI updates across all six pipelines.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedTab('all');
                      setSelectedSkillFilter(null);
                    }}
                    className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {orderedStream.map((entry) => {
                    if (entry.kind === 'role') return renderRoleCard(entry.role);
                    if (entry.kind === 'job') return renderJobCard(entry.job);
                    return renderPostCard(entry.post);
                  })}
                  {feedTab === 'all' && scoredJobs.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setFeedTab('jobs')}
                      className="w-full py-2 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#202228] border border-[#282b34] text-[#60a5fa] cursor-pointer transition-colors"
                    >
                      View all {scoredJobs.length} matched saved jobs
                    </button>
                  )}
                </div>
              )}
            </main>
          </div>
        )}

        {/* VIEW 2: COMPILED CONTEXT PACKET */}
        {topView === 'compiled' && (
          <CompiledContextPanel
            state={state}
            onCopy={(text, label) => void handleCopy(text, label)}
            onDownloadJson={handleDownloadJson}
            onTransmitToAi={(rId, jId) => {
              profileStore.transmitCompiledToAiDesk(rId, jId);
              pushToast('Transmitted compiled profile packet to AI Operations Desk', 'emerald');
            }}
            onBack={() => setTopView('social')}
          />
        )}

        {/* VIEW 3: SYSTEM SYNC & PRECEDENCE MATRIX */}
        {topView === 'precedence' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#f1f3f5] tracking-tight">
                  6-Source Ingestion &amp; Authority Precedence Matrix
                </h2>
                <p className="text-xs text-[#949ba6] mt-0.5">
                  Strict conflict order: L1 Manual &gt; L2 Skills Graph &gt; L3 Resume Import &gt; L4 Notion &gt; L5 Saved Jobs &gt; L6 AI Chat.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    profileStore.syncAllSources(careerJobs);
                    mirrorCanonicalIntoCareerDoc();
                    pushToast('Verified and resynced all 6 pipelines', 'emerald');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync All 6
                </button>
                <button
                  type="button"
                  onClick={() => setTopView('social')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#d0d5dd] cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Profile
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {state.sources.map((src, idx) => (
                <div
                  key={src.id}
                  className="bg-[#18191e] border border-[#282b34] rounded-md p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono-tabular text-[10.5px] font-bold px-2 py-0.5 rounded border ${ACCENT_TAG[src.accent]}`}
                      >
                        RANK #{idx + 1} · {src.rank}
                      </span>
                      <span className="font-mono-tabular text-[10.5px] text-[#949ba6]">
                        {src.status} · {src.countLabel}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#f1f3f5]">{src.name}</h3>
                    <p className="text-xs text-[#949ba6] leading-relaxed">{src.description}</p>
                  </div>
                  <div className="pt-2.5 border-t border-[#282b34] flex items-center justify-between gap-2 font-mono-tabular text-[10.5px]">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <span className={`w-1.5 h-1.5 rounded-full ${ACCENT_DOT[src.accent]}`} />
                      {formatRelativeTime(src.lastSyncedAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        profileStore.syncPipeline(src.id, careerJobs);
                        mirrorCanonicalIntoCareerDoc();
                        pushToast(`Resynced ${src.name}`, 'cobalt');
                      }}
                      className="px-2 py-0.5 rounded bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer"
                    >
                      Verify &amp; Resync
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Paste Resume Text Modal (Companion to PDF/DOCX File Picker) */}
      {pasteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Paste resume text to stage import diff"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPasteModalOpen(false);
          }}
        >
          <div className="bg-[#18191e] border border-[#282b34] rounded-lg w-full max-w-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-3 bg-[#202228] border-b border-[#282b34] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#f1f3f5]">Paste Resume Text (L3 Diff Parser)</h3>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="p-1 text-[#949ba6] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#949ba6]">
                <span>Paste plain resume content to extract roles, skills, and contact diffs respecting L1 locks.</span>
                <button
                  type="button"
                  onClick={() => setPasteResumeText(SAMPLE_RESUME_TEXT)}
                  className="font-mono-tabular text-[11px] text-[#60a5fa] hover:underline cursor-pointer"
                >
                  Load Sample Resume
                </button>
              </div>
              <textarea
                rows={11}
                value={pasteResumeText}
                onChange={(e) => setPasteResumeText(e.target.value)}
                placeholder="Paste resume sections (Name, Summary, Experience, Skills, Education)..."
                className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md p-3 font-mono-tabular text-xs text-[#f1f3f5] leading-relaxed focus:outline-none resize-y"
              />
            </div>
            <div className="px-5 py-3 bg-[#202228] border-t border-[#282b34] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="px-3 py-1.5 rounded-md text-xs bg-[#18191e] border border-[#282b34] text-[#d0d5dd] hover:bg-[#272a32] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleParsePastedResume}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
              >
                Inspect Staged Diff
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lock-Aware Resume Import Diff Modal */}
      <ResumeImportDiffModal
        isOpen={diffModalOpen}
        onClose={() => setDiffModalOpen(false)}
        currentProfile={profileForDiffModal}
        parsedData={parsedResume}
        fieldLocks={state.fieldLocks}
        theme="graphite"
        onApplyChanges={handleApplyResumeDiff}
      />

      {/* Focused Live Compiled Context Modal */}
      <CompiledContextModal
        isOpen={contextModalOpen}
        onClose={() => setContextModalOpen(false)}
        state={state}
        onCopy={(text, label) => void handleCopy(text, label)}
        onDownloadJson={handleDownloadJson}
        onTransmitToAi={(rId, jId) => {
          profileStore.transmitCompiledToAiDesk(rId, jId);
          pushToast('Transmitted compiled profile packet to AI Operations Desk', 'emerald');
        }}
      />

      {/* Slide-Over Edit Profile, L1 Locks & Structured Record Drawer */}
      <ProfileEditDrawer
        isOpen={editDrawerOpen}
        onClose={() => setEditDrawerOpen(false)}
        canonical={state}
        careerProfile={careerProfile}
        onSaveIdentity={(patch, locks) => {
          profileStore.updateIdentity(patch, locks);
          mirrorCanonicalIntoCareerDoc();
          pushToast('Updated canonical profile & L1 precedence locks', 'emerald');
        }}
        onUpdateCareerProfile={updateCareerProfile}
      />

      {/* Non-Blocking Toast Stack */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="bg-[#202228] border border-[#3d4251] text-[#f1f3f5] px-3.5 py-2.5 rounded-md text-xs font-medium flex items-center gap-2"
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${TOAST_DOT[toast.tone]}`} />
            <span>{toast.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
