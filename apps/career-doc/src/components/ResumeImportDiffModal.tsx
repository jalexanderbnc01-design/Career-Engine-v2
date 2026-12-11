import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Briefcase,
  Check,
  FolderGit2,
  GraduationCap,
  Lock,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CareerProfile,
  EducationItem,
  PersonalInfo,
  ProjectItem,
  WorkExperienceItem,
} from '../types/career';
import type { ProfileFieldLocks } from '../types/profile';

interface ResumeImportDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProfile: CareerProfile;
  parsedData: {
    fileName?: string;
    parserMode?: string;
    personal?: Partial<PersonalInfo>;
    summary?: { headline?: string; summary?: string; careerObjectives?: string };
    workExperience?: WorkExperienceItem[];
    education?: EducationItem[];
    skills?: {
      technical?: string[];
      software?: string[];
      professional?: string[];
      industry?: string[];
    };
    projects?: ProjectItem[];
    unclear?: string[];
  } | null;
  fieldLocks?: ProfileFieldLocks;
  theme?: 'light' | 'graphite';
  onApplyChanges: (approvedDelta: {
    personal?: PersonalInfo;
    summary?: { headline?: string; summary?: string };
    workExperience: WorkExperienceItem[];
    education: EducationItem[];
    skills: CareerProfile['skills'];
    projects: ProjectItem[];
    addedSkills?: Array<{ name: string; category: string }>;
  }) => void;
}

interface DiffItem<T> {
  id: string;
  type: 'new' | 'update' | 'unchanged';
  title: string;
  subtitle?: string;
  current?: T;
  proposed: T;
  checked: boolean;
  locked?: boolean;
}

interface PersonalFieldDiff {
  key: keyof PersonalInfo;
  label: string;
  current: string;
  proposed: string;
  type: 'new' | 'update' | 'unchanged';
  checked: boolean;
  locked: boolean;
}

interface SummaryFieldDiff {
  key: 'headline' | 'summary';
  label: string;
  current: string;
  proposed: string;
  type: 'new' | 'update' | 'unchanged';
  checked: boolean;
  locked: boolean;
}

export function ResumeImportDiffModal({
  isOpen,
  onClose,
  currentProfile,
  parsedData,
  fieldLocks,
  theme = 'graphite',
  onApplyChanges,
}: ResumeImportDiffModalProps) {
  const [personalDiffs, setPersonalDiffs] = useState<PersonalFieldDiff[]>([]);
  const [summaryDiffs, setSummaryDiffs] = useState<SummaryFieldDiff[]>([]);
  const [workDiffs, setWorkDiffs] = useState<Array<DiffItem<WorkExperienceItem>>>([]);
  const [eduDiffs, setEduDiffs] = useState<Array<DiffItem<EducationItem>>>([]);
  const [projectDiffs, setProjectDiffs] = useState<Array<DiffItem<ProjectItem>>>([]);
  const [skillDiffs, setSkillDiffs] = useState<
    Array<{ category: string; name: string; type: 'new' | 'unchanged'; checked: boolean }>
  >([]);

  useEffect(() => {
    if (!isOpen || !parsedData) return;

    const proposedPersonal = parsedData.personal || {};
    const currentPersonal = currentProfile.personal;
    const personalFields: Array<{ key: keyof PersonalInfo; label: string; locked: boolean }> = [
      { key: 'fullName', label: 'Full Name', locked: false },
      { key: 'title', label: 'Headline / Title', locked: Boolean(fieldLocks?.headline) },
      { key: 'email', label: 'Email', locked: false },
      { key: 'phone', label: 'Phone', locked: false },
      { key: 'location', label: 'Location', locked: Boolean(fieldLocks?.location) },
      { key: 'linkedin', label: 'LinkedIn', locked: false },
      { key: 'portfolio', label: 'Portfolio', locked: false },
      { key: 'website', label: 'Website / GitHub', locked: false },
    ];

    const personDiffs: PersonalFieldDiff[] = [];
    personalFields.forEach(({ key, label, locked }) => {
      const propVal = (proposedPersonal[key] || '').trim();
      const currVal = (currentPersonal[key] || '').trim();
      if (!propVal) return;
      const type = !currVal ? 'new' : propVal === currVal ? 'unchanged' : 'update';
      const isBlocked = locked && type === 'update';
      personDiffs.push({
        key,
        label,
        current: currVal,
        proposed: propVal,
        type,
        locked: isBlocked,
        checked: type !== 'unchanged' && !isBlocked,
      });
    });
    setPersonalDiffs(personDiffs);

    const sumDiffs: SummaryFieldDiff[] = [];
    const propHeadline = (parsedData.summary?.headline || '').trim();
    const currHeadline = (currentProfile.summary?.headline || '').trim();
    if (propHeadline && propHeadline !== (proposedPersonal.title || '').trim()) {
      const type = !currHeadline ? 'new' : propHeadline === currHeadline ? 'unchanged' : 'update';
      const isBlocked = Boolean(fieldLocks?.headline) && type === 'update';
      sumDiffs.push({
        key: 'headline',
        label: 'Summary Headline',
        current: currHeadline,
        proposed: propHeadline,
        type,
        locked: isBlocked,
        checked: type === 'new' && !isBlocked,
      });
    }
    const propBio = (parsedData.summary?.summary || '').trim();
    const currBio = (currentProfile.summary?.summary || '').trim();
    if (propBio) {
      const type = !currBio ? 'new' : propBio === currBio ? 'unchanged' : 'update';
      const isBlocked = Boolean(fieldLocks?.bio) && type === 'update';
      sumDiffs.push({
        key: 'summary',
        label: 'Summary / Bio',
        current: currBio,
        proposed: propBio,
        type,
        locked: isBlocked,
        checked: type === 'new' && !isBlocked,
      });
    }
    setSummaryDiffs(sumDiffs);

    const currentWork = currentProfile.workExperience || [];
    const proposedWork = parsedData.workExperience || [];
    setWorkDiffs(
      proposedWork.map((prop, idx) => {
        const match = currentWork.find(
          (c) =>
            c.company.trim().toLowerCase() === prop.company.trim().toLowerCase() ||
            (c.company.trim().toLowerCase().includes(prop.company.trim().toLowerCase()) &&
              prop.company.trim().length > 3)
        );
        const type = match ? 'update' : 'new';
        const isLocked = Boolean(match && fieldLocks?.roles?.[match.id]);
        return {
          id: match?.id || prop.id || `work-new-${Date.now()}-${idx}`,
          type,
          title: prop.position,
          subtitle: prop.company,
          current: match,
          proposed: prop,
          locked: isLocked,
          checked: type === 'new' && !isLocked,
        };
      })
    );

    const currentEdu = currentProfile.education || [];
    setEduDiffs(
      (parsedData.education || []).map((prop, idx) => {
        const match = currentEdu.find(
          (c) =>
            c.institution.trim().toLowerCase() === prop.institution.trim().toLowerCase() &&
            c.degree.trim().toLowerCase() === prop.degree.trim().toLowerCase()
        );
        const type = match ? 'update' : 'new';
        return {
          id: match?.id || prop.id || `edu-new-${Date.now()}-${idx}`,
          type,
          title: prop.degree,
          subtitle: prop.institution,
          current: match,
          proposed: prop,
          checked: type === 'new',
        };
      })
    );

    const currentProj = currentProfile.projects || [];
    setProjectDiffs(
      (parsedData.projects || []).map((prop, idx) => {
        const match = currentProj.find(
          (c) => c.name.trim().toLowerCase() === prop.name.trim().toLowerCase()
        );
        const type = match ? 'update' : 'new';
        return {
          id: match?.id || prop.id || `proj-new-${Date.now()}-${idx}`,
          type,
          title: prop.name,
          current: match,
          proposed: prop,
          checked: type === 'new',
        };
      })
    );

    const allExistingSkills = new Set(
      [
        ...(currentProfile.skills?.technical || []),
        ...(currentProfile.skills?.software || []),
        ...(currentProfile.skills?.professional || []),
        ...(currentProfile.skills?.industry || []),
      ].map((s) => s.toLowerCase())
    );
    const proposedSkills = parsedData.skills || {};
    const sDiffs: Array<{ category: string; name: string; type: 'new' | 'unchanged'; checked: boolean }> = [];
    (['software', 'technical', 'industry', 'professional'] as const).forEach((cat) => {
      (proposedSkills[cat] || []).forEach((skillName) => {
        const clean = skillName.trim();
        if (!clean) return;
        const exists = allExistingSkills.has(clean.toLowerCase());
        sDiffs.push({
          category: cat,
          name: clean,
          type: exists ? 'unchanged' : 'new',
          checked: !exists,
        });
      });
    });
    setSkillDiffs(sDiffs);
  }, [isOpen, parsedData, currentProfile, fieldLocks]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !parsedData) return null;

  const dark = theme === 'graphite';
  const unclearWarnings = parsedData.unclear || [];
  const totalSelected =
    personalDiffs.filter((d) => d.checked).length +
    summaryDiffs.filter((d) => d.checked).length +
    workDiffs.filter((d) => d.checked).length +
    eduDiffs.filter((d) => d.checked).length +
    projectDiffs.filter((d) => d.checked).length +
    skillDiffs.filter((d) => d.checked).length;
  const lockedCount =
    personalDiffs.filter((d) => d.locked).length +
    summaryDiffs.filter((d) => d.locked).length +
    workDiffs.filter((d) => d.locked).length;

  const handleApply = () => {
    const approvedPersonal: PersonalInfo = { ...currentProfile.personal };
    personalDiffs.forEach((d) => {
      if (d.checked && !d.locked && d.proposed) {
        approvedPersonal[d.key] = d.proposed;
      }
    });

    const approvedSummary: { headline?: string; summary?: string } = {};
    summaryDiffs.forEach((d) => {
      if (d.checked && !d.locked && d.proposed) {
        approvedSummary[d.key] = d.proposed;
      }
    });

    const approvedWorkMap = new Map<string, WorkExperienceItem>();
    (currentProfile.workExperience || []).forEach((w) => approvedWorkMap.set(w.id, w));
    workDiffs.forEach((d) => {
      if (d.checked && !d.locked) {
        approvedWorkMap.set(d.id, { ...d.proposed, id: d.id });
      }
    });

    const approvedEduMap = new Map<string, EducationItem>();
    (currentProfile.education || []).forEach((e) => approvedEduMap.set(e.id, e));
    eduDiffs.forEach((d) => {
      if (d.checked) {
        approvedEduMap.set(d.id, { ...d.proposed, id: d.id });
      }
    });

    const approvedProjMap = new Map<string, ProjectItem>();
    (currentProfile.projects || []).forEach((p) => approvedProjMap.set(p.id, p));
    projectDiffs.forEach((d) => {
      if (d.checked) {
        approvedProjMap.set(d.id, { ...d.proposed, id: d.id });
      }
    });

    const nextSkills: CareerProfile['skills'] = {
      technical: [...(currentProfile.skills?.technical || [])],
      software: [...(currentProfile.skills?.software || [])],
      professional: [...(currentProfile.skills?.professional || [])],
      industry: [...(currentProfile.skills?.industry || [])],
    };
    const addedSkills: Array<{ name: string; category: string }> = [];

    skillDiffs.forEach((s) => {
      if (s.checked && s.type === 'new') {
        const list = nextSkills[s.category as keyof typeof nextSkills];
        if (list && !list.some((x) => x.toLowerCase() === s.name.toLowerCase())) {
          list.push(s.name);
        }
        addedSkills.push({ name: s.name, category: s.category });
      }
    });

    onApplyChanges({
      personal: approvedPersonal,
      summary: approvedSummary,
      workExperience: Array.from(approvedWorkMap.values()),
      education: Array.from(approvedEduMap.values()),
      skills: nextSkills,
      projects: Array.from(approvedProjMap.values()),
      addedSkills,
    });
    onClose();
  };

  const modalShell = dark
    ? 'bg-[#18191e] border border-[#282b34] text-[#f1f3f5]'
    : 'bg-white border border-slate-200 text-slate-900';
  const headerBar = dark
    ? 'bg-[#202228] border-b border-[#282b34]'
    : 'bg-slate-50 border-b border-slate-200';
  const footerBar = dark
    ? 'bg-[#202228] border-t border-[#282b34]'
    : 'bg-slate-50 border-t border-slate-200';
  const sectionHead = dark
    ? 'text-[#949ba6] border-b border-[#282b34]'
    : 'text-slate-600 border-b border-slate-200';
  const rowActive = dark
    ? 'bg-[#202228] border-[#3d4251]'
    : 'bg-slate-50 border-slate-300';
  const rowInactive = dark
    ? 'bg-[#14161a] border-[#282b34] opacity-75'
    : 'bg-white border-slate-200 opacity-75';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resume-diff-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`${modalShell} rounded-lg w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden`}>
        <div className={`${headerBar} px-5 py-3.5 flex items-start justify-between gap-4 shrink-0`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="resume-diff-title" className="text-sm font-bold tracking-tight">
                Staged Resume Import Diff (L3 Parser)
              </h3>
              {parsedData.fileName && (
                <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[#14161a] border border-[#282b34] text-[#949ba6] truncate max-w-[260px]">
                  {parsedData.fileName}
                </span>
              )}
              {lockedCount > 0 && (
                <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                  <Lock className="w-3 h-3" />
                  {lockedCount} Protected by L1 Lock
                </span>
              )}
            </div>
            <p className={`text-xs mt-1 ${dark ? 'text-[#949ba6]' : 'text-slate-500'}`}>
              Net-new items are checked by default. L1-locked fields stay protected unless unlocked on your Profile first.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resume diff modal"
            className={`p-1.5 rounded cursor-pointer transition-colors ${
              dark ? 'text-[#949ba6] hover:text-white hover:bg-[#272a32]' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {unclearWarnings.length > 0 && (
            <div
              className={`p-3.5 rounded-md border space-y-1 ${
                dark
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Parser Notes</span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5 opacity-90">
                {unclearWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {personalDiffs.length > 0 && (
            <div className="space-y-2.5">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <User className="w-3.5 h-3.5" />
                <span>Identity &amp; Contact ({personalDiffs.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {personalDiffs.map((diff) => (
                  <label
                    key={diff.key}
                    className={`flex items-start gap-2.5 p-3 rounded-md border transition-colors ${
                      diff.locked ? 'cursor-not-allowed opacity-70 border-emerald-500/30 bg-[#14161a]' : 'cursor-pointer'
                    } ${!diff.locked && (diff.checked ? rowActive : rowInactive)}`}
                  >
                    <input
                      type="checkbox"
                      checked={diff.checked}
                      disabled={diff.type === 'unchanged' || diff.locked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPersonalDiffs((prev) =>
                          prev.map((p) => (p.key === diff.key ? { ...p, checked } : p))
                        );
                      }}
                      className="mt-0.5 accent-[#2e6ff2]"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{diff.label}</span>
                        {diff.locked ? (
                          <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 shrink-0">
                            <Lock className="w-2.5 h-2.5" />
                            L1 LOCKED
                          </span>
                        ) : (
                          <span
                            className={`font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded shrink-0 ${
                              diff.type === 'new'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : diff.type === 'update'
                                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                : 'bg-[#272a32] text-[#949ba6]'
                            }`}
                          >
                            {diff.type}
                          </span>
                        )}
                      </div>
                      <div className={`truncate ${dark ? 'text-[#f1f3f5]' : 'text-slate-800'}`}>{diff.proposed}</div>
                      {diff.current && diff.current !== diff.proposed && (
                        <div className="text-[11px] text-[#6b7280] truncate">Current: {diff.current}</div>
                      )}
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {summaryDiffs.length > 0 && (
            <div className="space-y-2.5">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <BookOpen className="w-3.5 h-3.5" />
                <span>Summary &amp; Bio ({summaryDiffs.length})</span>
              </div>
              <div className="space-y-2">
                {summaryDiffs.map((diff) => (
                  <label
                    key={diff.key}
                    className={`flex items-start gap-2.5 p-3 rounded-md border ${
                      diff.locked ? 'cursor-not-allowed opacity-70 border-emerald-500/30 bg-[#14161a]' : 'cursor-pointer'
                    } ${!diff.locked && (diff.checked ? rowActive : rowInactive)}`}
                  >
                    <input
                      type="checkbox"
                      checked={diff.checked}
                      disabled={diff.type === 'unchanged' || diff.locked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSummaryDiffs((prev) =>
                          prev.map((s) => (s.key === diff.key ? { ...s, checked } : s))
                        );
                      }}
                      className="mt-0.5 accent-[#2e6ff2]"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{diff.label}</span>
                        {diff.locked ? (
                          <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                            <Lock className="w-2.5 h-2.5" />
                            Protected by L1 Lock
                          </span>
                        ) : (
                          <span className="font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            {diff.type}
                          </span>
                        )}
                      </div>
                      <p className={`leading-relaxed ${dark ? 'text-[#d0d5dd]' : 'text-slate-700'}`}>
                        {diff.proposed}
                      </p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {workDiffs.length > 0 && (
            <div className="space-y-2.5">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <Briefcase className="w-3.5 h-3.5" />
                <span>Work Chronology ({workDiffs.length})</span>
              </div>
              <div className="space-y-2">
                {workDiffs.map((diff) => (
                  <label
                    key={diff.id}
                    className={`flex items-start gap-2.5 p-3 rounded-md border ${
                      diff.locked ? 'cursor-not-allowed opacity-70 border-emerald-500/30 bg-[#14161a]' : 'cursor-pointer'
                    } ${!diff.locked && (diff.checked ? rowActive : rowInactive)}`}
                  >
                    <input
                      type="checkbox"
                      checked={diff.checked}
                      disabled={Boolean(diff.locked)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setWorkDiffs((prev) =>
                          prev.map((w) => (w.id === diff.id ? { ...w, checked } : w))
                        );
                      }}
                      className="mt-0.5 accent-[#2e6ff2]"
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{diff.proposed.position}</span>
                          <span className="text-[#949ba6] ml-1.5">@ {diff.proposed.company}</span>
                        </div>
                        {diff.locked ? (
                          <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                            <Lock className="w-2.5 h-2.5" />
                            Protected by L1 Lock
                          </span>
                        ) : (
                          <span
                            className={`font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded ${
                              diff.type === 'new'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {diff.type}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-[#949ba6]">
                        {diff.proposed.startDate || 'Start unspecified'} – {diff.proposed.isCurrent ? 'Present' : diff.proposed.endDate || 'End unspecified'}
                        {diff.proposed.location ? ` · ${diff.proposed.location}` : ''}
                      </div>
                      {diff.proposed.responsibilities?.length > 0 && (
                        <ul className={`list-disc pl-4 space-y-0.5 ${dark ? 'text-[#d0d5dd]' : 'text-slate-600'}`}>
                          {diff.proposed.responsibilities.slice(0, 4).map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {skillDiffs.length > 0 && (
            <div className="space-y-2.5">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <Wrench className="w-3.5 h-3.5" />
                <span>Skills Detected ({skillDiffs.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {skillDiffs.map((skill, idx) => (
                  <label
                    key={`${skill.category}-${skill.name}-${idx}`}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-md border cursor-pointer ${
                      skill.checked ? rowActive : rowInactive
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={skill.checked}
                      disabled={skill.type === 'unchanged'}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSkillDiffs((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, checked } : s))
                        );
                      }}
                      className="accent-[#2e6ff2]"
                    />
                    <span className="font-medium truncate flex-1">{skill.name}</span>
                    <span className="font-mono-tabular text-[10px] text-[#949ba6] shrink-0">
                      {skill.type === 'unchanged' ? 'EXISTS' : 'NEW'}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {eduDiffs.length > 0 && (
            <div className="space-y-2">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Education ({eduDiffs.length})</span>
              </div>
              {eduDiffs.map((diff) => (
                <label
                  key={diff.id}
                  className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer ${
                    diff.checked ? rowActive : rowInactive
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={diff.checked}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEduDiffs((prev) =>
                        prev.map((item) => (item.id === diff.id ? { ...item, checked } : item))
                      );
                    }}
                    className="mt-0.5 accent-[#2e6ff2]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold">
                      {diff.proposed.degree} — {diff.proposed.institution}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[#949ba6]">
                      {diff.proposed.graduationDate || 'Year unspecified'}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          )}

          {projectDiffs.length > 0 && (
            <div className="space-y-2">
              <div className={`flex items-center gap-2 font-mono-tabular text-[11px] font-semibold uppercase tracking-wider pb-1.5 ${sectionHead}`}>
                <FolderGit2 className="w-3.5 h-3.5" />
                <span>Projects ({projectDiffs.length})</span>
              </div>
              {projectDiffs.map((diff) => (
                <label
                  key={diff.id}
                  className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer ${
                    diff.checked ? rowActive : rowInactive
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={diff.checked}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setProjectDiffs((prev) =>
                        prev.map((item) => (item.id === diff.id ? { ...item, checked } : item))
                      );
                    }}
                    className="mt-0.5 accent-[#2e6ff2]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold">{diff.proposed.name}</div>
                    <p className="text-[#949ba6] mt-0.5">{diff.proposed.description}</p>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className={`${footerBar} px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0`}>
          <span className="font-mono-tabular text-[11px] text-[#949ba6]">
            {totalSelected} selected for merge{lockedCount > 0 ? ` · ${lockedCount} locked` : ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                dark
                  ? 'bg-[#18191e] border-[#282b34] text-[#d0d5dd] hover:bg-[#272a32]'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer transition-colors whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Apply Selected Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
