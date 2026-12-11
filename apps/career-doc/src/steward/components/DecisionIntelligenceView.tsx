import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trash2,
} from 'lucide-react';
import {
  buildOptionFromCareerRoute,
  buildOptionFromOpportunity,
  buildOptionFromResumeVersion,
  buildOptionFromSkillOrGap,
  createBlankDecisionDraft,
  DECISION_CATEGORIES,
  getDecisionCategoryMeta,
  renderDecisionJson,
  renderDecisionMarkdown,
  scoreDecisionMatrix,
} from '../../core/intelligence/decisionIntelligence';
import { makeCoreId } from '../../core/shared/safeJson';
import type {
  AnalyzedOpportunity,
  CareerDecisionRecord,
  CareerRouteSummary,
  CoreSeverity,
  DecisionCategory,
  DecisionEvidenceItem,
  DecisionOption,
  DecisionStatus,
  ResumeVersionRecord,
} from '../../core/types';

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATUS_BADGE: Record<DecisionStatus, string> = {
  draft: 'text-[#A6AFBC] border-[#2B3038] bg-[#111215]',
  decided: 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10',
  revisiting: 'text-[#D97706] border-[#D97706]/40 bg-[#D97706]/10',
  archived: 'text-[#7C8696] border-[#2B3038] bg-[#191C21]',
};

export interface DecisionIntelligenceViewProps {
  decisions: CareerDecisionRecord[];
  opportunities: AnalyzedOpportunity[];
  careerRoutes: CareerRouteSummary[];
  resumeVersions: ResumeVersionRecord[];
  missingSkills: Array<{ skill: string; count: number }>;
  knownSkills: string[];
  initialDecisionId?: string;
  onQueueSaveDecision: (record: CareerDecisionRecord) => { ok: boolean; message: string };
  onQueueArchiveDecision: (decisionId: string, nextStatus: DecisionStatus) => { ok: boolean; message: string };
}

export const DecisionIntelligenceView: React.FC<DecisionIntelligenceViewProps> = ({
  decisions,
  opportunities,
  careerRoutes,
  resumeVersions,
  missingSkills,
  knownSkills,
  initialDecisionId,
  onQueueSaveDecision,
  onQueueArchiveDecision,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | DecisionCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DecisionStatus>('all');
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [draft, setDraft] = useState<CareerDecisionRecord>(() => {
    const match = initialDecisionId
      ? decisions.find((d) => d.id === initialDecisionId)
      : decisions[0];
    return match ? structuredClone(match) : createBlankDecisionDraft('job-opportunities');
  });
  const [dirty, setDirty] = useState(false);

  // Quick add form inputs
  const [evLabel, setEvLabel] = useState('');
  const [evKind, setEvKind] = useState<DecisionEvidenceItem['kind']>('note');
  const [evRef, setEvRef] = useState('');
  const [assumptionInput, setAssumptionInput] = useState('');
  const [unknownInput, setUnknownInput] = useState('');
  const [riskDesc, setRiskDesc] = useState('');
  const [riskSeverity, setRiskSeverity] = useState<CoreSeverity>('medium');
  const [riskMitigation, setRiskMitigation] = useState('');
  const [followUpInput, setFollowUpInput] = useState('');

  const isSaved = useMemo(() => decisions.some((d) => d.id === draft.id), [decisions, draft.id]);

  const filteredDecisions = useMemo(
    () =>
      decisions.filter((d) => {
        if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
        if (statusFilter !== 'all' && d.status !== statusFilter) return false;
        return true;
      }),
    [decisions, categoryFilter, statusFilter]
  );

  const liveRec = useMemo(
    () => scoreDecisionMatrix(draft.options, draft.criteria, draft.scores),
    [draft.options, draft.criteria, draft.scores]
  );

  const totalWeight = useMemo(
    () => draft.criteria.reduce((sum, c) => sum + Math.max(0, c.weight), 0),
    [draft.criteria]
  );

  const catMeta = getDecisionCategoryMeta(draft.category);

  const mutate = (updater: (prev: CareerDecisionRecord) => CareerDecisionRecord) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
    setNotice(null);
  };

  const selectSaved = (rec: CareerDecisionRecord) => {
    setDraft(structuredClone(rec));
    setDirty(false);
    setNotice(null);
  };

  const createNew = (category: DecisionCategory) => {
    setDraft(createBlankDecisionDraft(category));
    setDirty(true);
    setShowNewMenu(false);
    setNotice(null);
  };

  const getScoreValue = (optionId: string, criterionId: string): number | null => {
    const found = draft.scores.find((s) => s.optionId === optionId && s.criterionId === criterionId);
    return found ? found.score : null;
  };

  const setScoreValue = (optionId: string, criterionId: string, score: number | null) => {
    mutate((prev) => {
      const rest = prev.scores.filter((s) => !(s.optionId === optionId && s.criterionId === criterionId));
      return {
        ...prev,
        scores: [...rest, { optionId, criterionId, score, note: '' }],
      };
    });
  };

  const appendImportedOption = (opt: DecisionOption) => {
    mutate((prev) => {
      const hasDup = opt.sourceId && prev.options.some((o) => o.sourceKind === opt.sourceKind && o.sourceId === opt.sourceId);
      if (hasDup) return prev;
      // Replace untouched placeholder options if both are still blank Option A / Option B
      const isDefaultBlank =
        prev.options.length === 2 &&
        prev.options[0].label === 'Option A' &&
        !prev.options[0].summary &&
        prev.options[1].label === 'Option B' &&
        !prev.options[1].summary;
      return {
        ...prev,
        options: isDefaultBlank ? [opt] : [...prev.options, opt],
        unknowns: Array.from(new Set([...prev.unknowns, ...opt.unknownFacts.map((u) => `${opt.label}: ${u}`)])),
      };
    });
  };

  const handleQueueSave = () => {
    const payload: CareerDecisionRecord = {
      ...draft,
      recommendation: liveRec,
    };
    const res = onQueueSaveDecision(payload);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) setDirty(false);
  };

  const handleQueueArchiveToggle = () => {
    if (!isSaved) return;
    const nextStatus: DecisionStatus = draft.status === 'archived' ? 'revisiting' : 'archived';
    const res = onQueueArchiveDecision(draft.id, nextStatus);
    setNotice({ ok: res.ok, text: res.message });
  };

  const slug = (draft.title || 'decision').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'decision';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left rail: Saved Decisions */}
      <aside className="xl:col-span-3 border border-[#2B3038] bg-[#171A1F]">
        <div className="p-3 border-b border-[#2B3038] bg-[#191C21] flex items-center justify-between gap-2 relative">
          <div>
            <h2 className="text-[12.5px] font-semibold text-[#ECEFF4]">Saved Decisions</h2>
            <p className="text-[10.5px] text-[#7C8696] ds-mono tabular-nums">{decisions.length} stored</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewMenu((v) => !v)}
            className="inline-flex items-center gap-1 bg-[#2563EB] hover:bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
          {showNewMenu ? (
            <div className="absolute right-3 top-12 z-20 w-56 border border-[#2B3038] bg-[#111215] divide-y divide-[#2B3038]">
              {DECISION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => createNew(cat.id)}
                  className="w-full text-left px-3 py-2 text-[11.5px] text-[#ECEFF4] hover:bg-[#22262C] cursor-pointer"
                >
                  <div className="font-medium">{cat.label}</div>
                  <div className="text-[10px] text-[#7C8696]">{cat.defaultCriteria.length} starter criteria</div>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="p-2.5 border-b border-[#2B3038] space-y-1.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | DecisionCategory)}
            className="w-full border border-[#2B3038] bg-[#1B1E23] px-2 py-1 text-[11px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
          >
            <option value="all">All 6 categories</option>
            {DECISION_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {(['all', 'draft', 'decided', 'revisiting', 'archived'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`border px-1.5 py-0.5 text-[10px] capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#ECEFF4]'
                    : 'border-[#2B3038] bg-[#111215] text-[#7C8696]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {filteredDecisions.length === 0 ? (
          <div className="p-4 text-[11.5px] text-[#7C8696]">
            {decisions.length === 0
              ? 'No approved decisions saved yet. Draft a comparison on the right and queue it for approval.'
              : 'No saved decisions match the selected filter.'}
          </div>
        ) : (
          <div className="divide-y divide-[#2B3038] max-h-[600px] overflow-y-auto">
            {filteredDecisions.map((rec) => {
              const active = rec.id === draft.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => selectSaved(rec)}
                  className={`w-full text-left px-3 py-2.5 cursor-pointer ${
                    active ? 'bg-[#22262C]' : 'hover:bg-[#1B1E23]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[#ECEFF4] truncate">{rec.title}</span>
                    <span className={`border px-1 py-0.5 text-[9.5px] uppercase shrink-0 ${STATUS_BADGE[rec.status]}`}>
                      {rec.status}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-[#7C8696]">
                    <span>{getDecisionCategoryMeta(rec.category).shortLabel}</span>
                    <span className="ds-mono tabular-nums">{rec.options.length} opts</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right studio: 10-section Decision Editor */}
      <div className="xl:col-span-9 space-y-4">
        {/* Toolbar */}
        <div className="border border-[#2B3038] bg-[#191C21] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className={`border px-1.5 py-0.5 text-[10px] uppercase font-semibold ${STATUS_BADGE[draft.status]}`}>
              {draft.status}
            </span>
            <span className="text-[#A6AFBC]">{catMeta.label}</span>
            {dirty || !isSaved ? (
              <span className="text-[#D97706] text-[10.5px]">
                · {isSaved ? 'Unsaved draft edits' : 'Unsaved new analysis'}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleQueueSave}
              className="inline-flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Queue Save Decision
            </button>
            {isSaved ? (
              <button
                type="button"
                onClick={handleQueueArchiveToggle}
                className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
              >
                {draft.status === 'archived' ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 text-[#7C8696]" />
                    Queue Reopen
                  </>
                ) : (
                  <>
                    <Archive className="w-3.5 h-3.5 text-[#7C8696]" />
                    Queue Archive
                  </>
                )}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => downloadFile(`decision-${slug}.md`, renderDecisionMarkdown(draft), 'text/markdown;charset=utf-8')}
              className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#7C8696]" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => downloadFile(`decision-${slug}.json`, renderDecisionJson(draft), 'application/json;charset=utf-8')}
              className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-[#7C8696]" />
              Export .json
            </button>
          </div>
        </div>

        {notice ? (
          <div
            className={`border px-3.5 py-2 text-[11.5px] ${
              notice.ok
                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
            }`}
          >
            {notice.text}
          </div>
        ) : null}

        {/* 1. Objective & Category */}
        <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-3">
          <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
            1. Objective &amp; Category
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[10.5px] text-[#7C8696] mb-1">Decision title</label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => mutate((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g., Compare Q2 frontend roles in Columbus vs. remote"
                className="w-full border border-[#2B3038] bg-[#111215] px-2.5 py-1.5 text-[12.5px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-[10.5px] text-[#7C8696] mb-1">Category</label>
              <select
                value={draft.category}
                onChange={(e) => mutate((p) => ({ ...p, category: e.target.value as DecisionCategory }))}
                className="w-full border border-[#2B3038] bg-[#1B1E23] px-2.5 py-1.5 text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
              >
                {DECISION_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[10.5px] text-[#7C8696] mb-1">Objective / decision framing</label>
            <textarea
              rows={2}
              value={draft.objective}
              onChange={(e) => mutate((p) => ({ ...p, objective: e.target.value }))}
              placeholder="State what outcome you are optimizing for, constraints, and decision deadline if known."
              className="w-full border border-[#2B3038] bg-[#111215] px-2.5 py-1.5 text-[12px] text-[#ECEFF4] placeholder:text-[#7C8696] focus:outline-none focus:border-[#2563EB]"
            />
          </div>
        </section>

        {/* 2. Options + Import real local records */}
        <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              2. Options ({draft.options.length})
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowImportPanel((v) => !v)}
                className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                {showImportPanel ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                Import real records
              </button>
              <button
                type="button"
                onClick={() =>
                  mutate((p) => ({
                    ...p,
                    options: [
                      ...p.options,
                      {
                        id: makeCoreId('opt'),
                        label: `Option ${String.fromCharCode(65 + p.options.length)}`,
                        summary: '',
                        sourceKind: 'manual',
                        knownFacts: [],
                        unknownFacts: [],
                      },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add option
              </button>
            </div>
          </div>

          {showImportPanel ? (
            <div className="border border-[#2B3038] bg-[#111215] p-3 space-y-2.5 text-[11px]">
              <div className="text-[#7C8696]">
                {catMeta.importHint} Missing details stay explicitly marked unknown.
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696] mb-1">
                    Saved opportunities ({opportunities.length})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {opportunities.length === 0 ? (
                      <div className="text-[#7C8696]">None saved yet.</div>
                    ) : (
                      opportunities.slice(0, 12).map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => appendImportedOption(buildOptionFromOpportunity(o))}
                          className="w-full text-left border border-[#2B3038] bg-[#171A1F] hover:bg-[#22262C] px-2 py-1 text-[#ECEFF4] truncate cursor-pointer"
                        >
                          + {o.title} @ {o.company}
                        </button>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696] mb-1">
                    Career Plan routes ({careerRoutes.length})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {careerRoutes.length === 0 ? (
                      <div className="text-[#7C8696]">No routes found.</div>
                    ) : (
                      careerRoutes.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => appendImportedOption(buildOptionFromCareerRoute(r))}
                          className="w-full text-left border border-[#2B3038] bg-[#171A1F] hover:bg-[#22262C] px-2 py-1 text-[#ECEFF4] truncate cursor-pointer"
                        >
                          + {r.name}{r.isActive ? ' (active)' : ''}
                        </button>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696] mb-1">
                    Resume snapshots ({resumeVersions.length})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {resumeVersions.length === 0 ? (
                      <div className="text-[#7C8696]">No snapshots saved.</div>
                    ) : (
                      resumeVersions.slice(0, 10).map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => appendImportedOption(buildOptionFromResumeVersion(v))}
                          className="w-full text-left border border-[#2B3038] bg-[#171A1F] hover:bg-[#22262C] px-2 py-1 text-[#ECEFF4] truncate cursor-pointer"
                        >
                          + {v.label} (v{v.versionNumber})
                        </button>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696] mb-1">
                    Missing job gaps / skills ({missingSkills.length + knownSkills.length})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {missingSkills.length === 0 && knownSkills.length === 0 ? (
                      <div className="text-[#7C8696]">No recorded skills or gaps yet.</div>
                    ) : (
                      <>
                        {missingSkills.slice(0, 6).map((g) => (
                          <button
                            key={`gap-${g.skill}`}
                            type="button"
                            onClick={() =>
                              appendImportedOption(
                                buildOptionFromSkillOrGap(g.skill, `Missing in ${g.count} analyzed job posting(s).`)
                              )
                            }
                            className="w-full text-left border border-[#2B3038] bg-[#171A1F] hover:bg-[#22262C] px-2 py-1 text-[#D97706] truncate cursor-pointer"
                          >
                            + Gap: {g.skill} ({g.count})
                          </button>
                        ))}
                        {knownSkills.slice(0, 6).map((sk) => (
                          <button
                            key={`sk-${sk}`}
                            type="button"
                            onClick={() =>
                              appendImportedOption(buildOptionFromSkillOrGap(sk, 'Recorded skill in career profile/graph.'))
                            }
                            className="w-full text-left border border-[#2B3038] bg-[#171A1F] hover:bg-[#22262C] px-2 py-1 text-[#ECEFF4] truncate cursor-pointer"
                          >
                            + Skill: {sk}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {draft.options.map((opt) => (
              <div key={opt.id} className="border border-[#2B3038] bg-[#111215] p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt.label}
                    onChange={(e) =>
                      mutate((p) => ({
                        ...p,
                        options: p.options.map((o) => (o.id === opt.id ? { ...o, label: e.target.value } : o)),
                      }))
                    }
                    className="flex-1 border border-[#2B3038] bg-[#171A1F] px-2 py-1 text-[12px] font-medium text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
                  />
                  <span className="ds-mono text-[9.5px] uppercase text-[#7C8696]">{opt.sourceKind}</span>
                  <button
                    type="button"
                    disabled={draft.options.length <= 1}
                    onClick={() =>
                      mutate((p) => ({
                        ...p,
                        options: p.options.filter((o) => o.id !== opt.id),
                        scores: p.scores.filter((s) => s.optionId !== opt.id),
                      }))
                    }
                    className="text-[#7C8696] hover:text-[#EF4444] disabled:opacity-30 cursor-pointer"
                    title="Remove option"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={opt.summary}
                  onChange={(e) =>
                    mutate((p) => ({
                      ...p,
                      options: p.options.map((o) => (o.id === opt.id ? { ...o, summary: e.target.value } : o)),
                    }))
                  }
                  placeholder="Short factual summary..."
                  className="w-full border border-[#2B3038] bg-[#171A1F] px-2 py-1 text-[11px] text-[#A6AFBC] placeholder:text-[#7C8696] focus:outline-none focus:border-[#2563EB]"
                />
                {opt.knownFacts.length > 0 ? (
                  <div className="text-[10.5px] text-[#A6AFBC]">Known: {opt.knownFacts.join(' · ')}</div>
                ) : null}
                {opt.unknownFacts.length > 0 ? (
                  <div className="text-[10.5px] text-[#D97706]">Unknown: {opt.unknownFacts.join(' · ')}</div>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        {/* 3. Weighted Evaluation Criteria Matrix (Unknown excluded) */}
        <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
                3. Evaluation Criteria Matrix (1–5 or Unknown)
              </div>
              <p className="text-[11px] text-[#7C8696]">
                Unknown cells (<span className="ds-mono">null</span>) are excluded from the weighted denominator rather than coerced to 0 or 3. Total raw weight:{' '}
                <span className="ds-mono tabular-nums text-[#ECEFF4]">{totalWeight}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                mutate((p) => ({
                  ...p,
                  criteria: [
                    ...p.criteria,
                    { id: makeCoreId('crt'), label: 'New criterion', weight: 15, description: '' },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Add criterion
            </button>
          </div>

          <div className="overflow-x-auto border border-[#2B3038]">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead>
                <tr className="bg-[#191C21] border-b border-[#2B3038] text-[10px] uppercase tracking-[0.05em] text-[#7C8696]">
                  <th className="px-3 py-2 min-w-[200px]">Criterion</th>
                  <th className="px-2.5 py-2 w-24">Weight</th>
                  {draft.options.map((opt) => (
                    <th key={opt.id} className="px-2.5 py-2 min-w-[120px] text-[#ECEFF4]">
                      {opt.label || 'Untitled'}
                    </th>
                  ))}
                  <th className="px-2 py-2 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3038]">
                {draft.criteria.map((crt) => {
                  const normPct = totalWeight > 0 ? Math.round((Math.max(0, crt.weight) / totalWeight) * 100) : 0;
                  return (
                    <tr key={crt.id}>
                      <td className="px-3 py-2 align-top">
                        <input
                          type="text"
                          value={crt.label}
                          onChange={(e) =>
                            mutate((p) => ({
                              ...p,
                              criteria: p.criteria.map((c) => (c.id === crt.id ? { ...c, label: e.target.value } : c)),
                            }))
                          }
                          className="w-full border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
                        />
                        <input
                          type="text"
                          value={crt.description}
                          onChange={(e) =>
                            mutate((p) => ({
                              ...p,
                              criteria: p.criteria.map((c) => (c.id === crt.id ? { ...c, description: e.target.value } : c)),
                            }))
                          }
                          placeholder="Optional scoring rubric note..."
                          className="mt-1 w-full border border-transparent hover:border-[#2B3038] bg-transparent px-1 py-0.5 text-[10.5px] text-[#7C8696]"
                        />
                      </td>
                      <td className="px-2.5 py-2 align-top">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={crt.weight}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            mutate((p) => ({
                              ...p,
                              criteria: p.criteria.map((c) => (c.id === crt.id ? { ...c, weight: val } : c)),
                            }));
                          }}
                          className="w-16 border border-[#2B3038] bg-[#111215] px-1.5 py-1 text-[11.5px] ds-mono tabular-nums text-[#ECEFF4]"
                        />
                        <div className="ds-mono tabular-nums text-[10px] text-[#7C8696] mt-0.5">{normPct}%</div>
                      </td>
                      {draft.options.map((opt) => {
                        const val = getScoreValue(opt.id, crt.id);
                        return (
                          <td key={opt.id} className="px-2.5 py-2 align-top">
                            <select
                              value={val === null ? '' : String(val)}
                              onChange={(e) =>
                                setScoreValue(opt.id, crt.id, e.target.value === '' ? null : Number(e.target.value))
                              }
                              className={`w-full border px-2 py-1 text-[11.5px] ds-mono cursor-pointer ${
                                val === null
                                  ? 'border-[#2B3038] bg-[#111215] text-[#7C8696]'
                                  : 'border-[#2563EB]/50 bg-[#1B1E23] text-[#ECEFF4]'
                              }`}
                            >
                              <option value="">Unknown</option>
                              <option value="1">1 — Weak</option>
                              <option value="2">2 — Below</option>
                              <option value="3">3 — Adequate</option>
                              <option value="4">4 — Strong</option>
                              <option value="5">5 — Excellent</option>
                            </select>
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 align-top">
                        <button
                          type="button"
                          disabled={draft.criteria.length <= 1}
                          onClick={() =>
                            mutate((p) => ({
                              ...p,
                              criteria: p.criteria.filter((c) => c.id !== crt.id),
                              scores: p.scores.filter((s) => s.criterionId !== crt.id),
                            }))
                          }
                          className="text-[#7C8696] hover:text-[#EF4444] disabled:opacity-30 cursor-pointer"
                          title="Remove criterion"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* 8. Transparent Recommendation Summary (placed directly under matrix for immediate feedback) */}
        <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
          <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
            4. Transparent Recommendation Summary
          </div>
          <p className="text-[12.5px] text-[#ECEFF4]">{liveRec.summaryText}</p>
          {liveRec.coverageWarning ? (
            <div className="border border-[#D97706]/40 bg-[#D97706]/10 px-3 py-1.5 text-[11.5px] text-[#D97706]">
              {liveRec.coverageWarning}
            </div>
          ) : null}
          <div className="border border-[#2B3038] overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead>
                <tr className="bg-[#191C21] border-b border-[#2B3038] text-[10px] uppercase tracking-[0.05em] text-[#7C8696]">
                  <th className="px-3 py-1.5 w-14">Rank</th>
                  <th className="px-3 py-1.5">Option</th>
                  <th className="px-3 py-1.5">Weighted Score</th>
                  <th className="px-3 py-1.5">Criteria Scored</th>
                  <th className="px-3 py-1.5">Weight Coverage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3038]">
                {liveRec.rankings.map((row) => (
                  <tr key={row.optionId}>
                    <td className="px-3 py-2 ds-mono tabular-nums text-[#ECEFF4]">
                      {row.rank !== null ? `#${row.rank}` : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[#ECEFF4]">{row.optionLabel}</div>
                      {row.caution ? <div className="text-[10.5px] text-[#D97706]">{row.caution}</div> : null}
                    </td>
                    <td className="px-3 py-2 ds-mono tabular-nums font-semibold text-[#ECEFF4]">
                      {row.weightedScorePct !== null ? `${row.weightedScorePct}%` : 'Insufficient data'}
                    </td>
                    <td className="px-3 py-2 ds-mono tabular-nums text-[#A6AFBC]">
                      {row.scoredCriteriaCount}/{row.totalCriteriaCount}
                    </td>
                    <td className="px-3 py-2 ds-mono tabular-nums text-[#A6AFBC]">
                      {row.scoredWeightPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. Evidence & 7. Risks */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              5. Supporting Evidence ({draft.evidence.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              <select
                value={evKind}
                onChange={(e) => setEvKind(e.target.value as DecisionEvidenceItem['kind'])}
                className="border border-[#2B3038] bg-[#1B1E23] px-2 py-1 text-[11px] text-[#ECEFF4]"
              >
                <option value="note">Note</option>
                <option value="job-posting">Job posting</option>
                <option value="career-route">Career route</option>
                <option value="role-bullet">Role bullet</option>
                <option value="portfolio">Portfolio</option>
                <option value="resume-version">Resume version</option>
                <option value="interview">Interview</option>
              </select>
              <input
                type="text"
                value={evLabel}
                onChange={(e) => setEvLabel(e.target.value)}
                placeholder="Evidence claim or citation..."
                className="flex-1 min-w-[140px] border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
              />
              <input
                type="text"
                value={evRef}
                onChange={(e) => setEvRef(e.target.value)}
                placeholder="Ref / ID (optional)"
                className="w-28 border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11px] text-[#A6AFBC]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!evLabel.trim()) return;
                  mutate((p) => ({
                    ...p,
                    evidence: [
                      ...p.evidence,
                      { id: makeCoreId('ev'), kind: evKind, label: evLabel.trim(), ref: evRef.trim() },
                    ],
                  }));
                  setEvLabel('');
                  setEvRef('');
                }}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                Add
              </button>
            </div>
            {draft.evidence.length === 0 ? (
              <div className="text-[11px] text-[#7C8696]">No supporting evidence attached yet.</div>
            ) : (
              <ul className="divide-y divide-[#2B3038] border border-[#2B3038] text-[11.5px]">
                {draft.evidence.map((ev) => (
                  <li key={ev.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#ECEFF4]">
                      <span className="ds-mono text-[10px] uppercase text-[#60A5FA] mr-1.5">[{ev.kind}]</span>
                      {ev.label}
                      {ev.ref ? <span className="text-[#7C8696] ml-1">({ev.ref})</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => mutate((p) => ({ ...p, evidence: p.evidence.filter((e) => e.id !== ev.id) }))}
                      className="text-[#7C8696] hover:text-[#EF4444] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              6. Risks &amp; Mitigations ({draft.risks.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              <select
                value={riskSeverity}
                onChange={(e) => setRiskSeverity(e.target.value as CoreSeverity)}
                className="border border-[#2B3038] bg-[#1B1E23] px-2 py-1 text-[11px] text-[#ECEFF4]"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="info">Info</option>
              </select>
              <input
                type="text"
                value={riskDesc}
                onChange={(e) => setRiskDesc(e.target.value)}
                placeholder="Risk description..."
                className="flex-1 min-w-[140px] border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
              />
              <input
                type="text"
                value={riskMitigation}
                onChange={(e) => setRiskMitigation(e.target.value)}
                placeholder="Mitigation..."
                className="flex-1 min-w-[120px] border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11px] text-[#A6AFBC]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!riskDesc.trim()) return;
                  mutate((p) => ({
                    ...p,
                    risks: [
                      ...p.risks,
                      {
                        id: makeCoreId('rsk'),
                        severity: riskSeverity,
                        description: riskDesc.trim(),
                        mitigation: riskMitigation.trim(),
                      },
                    ],
                  }));
                  setRiskDesc('');
                  setRiskMitigation('');
                }}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                Add
              </button>
            </div>
            {draft.risks.length === 0 ? (
              <div className="text-[11px] text-[#7C8696]">No risks listed yet.</div>
            ) : (
              <ul className="divide-y divide-[#2B3038] border border-[#2B3038] text-[11.5px]">
                {draft.risks.map((r) => (
                  <li key={r.id} className="px-2.5 py-1.5 flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`ds-mono text-[10px] uppercase mr-1.5 ${
                          r.severity === 'high' ? 'text-[#EF4444]' : r.severity === 'medium' ? 'text-[#D97706]' : 'text-[#60A5FA]'
                        }`}
                      >
                        [{r.severity}]
                      </span>
                      <span className="text-[#ECEFF4]">{r.description}</span>
                      {r.mitigation ? <div className="text-[10.5px] text-[#7C8696]">Mitigation: {r.mitigation}</div> : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => mutate((p) => ({ ...p, risks: p.risks.filter((x) => x.id !== r.id) }))}
                      className="text-[#7C8696] hover:text-[#EF4444] cursor-pointer mt-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 7. Assumptions & 8. Unknown Information */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              7. Assumptions ({draft.assumptions.length})
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={assumptionInput}
                onChange={(e) => setAssumptionInput(e.target.value)}
                placeholder="Explicit assumption underlying your scores..."
                className="flex-1 border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!assumptionInput.trim()) return;
                  mutate((p) => ({ ...p, assumptions: [...p.assumptions, assumptionInput.trim()] }));
                  setAssumptionInput('');
                }}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                Add
              </button>
            </div>
            {draft.assumptions.length === 0 ? (
              <div className="text-[11px] text-[#7C8696]">No assumptions documented.</div>
            ) : (
              <ul className="divide-y divide-[#2B3038] border border-[#2B3038] text-[11.5px]">
                {draft.assumptions.map((item, idx) => (
                  <li key={idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[#A6AFBC]">
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        mutate((p) => ({ ...p, assumptions: p.assumptions.filter((_, i) => i !== idx) }))
                      }
                      className="text-[#7C8696] hover:text-[#EF4444] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              8. Unknown Information ({draft.unknowns.length})
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={unknownInput}
                onChange={(e) => setUnknownInput(e.target.value)}
                placeholder="Missing fact to verify before committing..."
                className="flex-1 border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!unknownInput.trim()) return;
                  mutate((p) => ({ ...p, unknowns: [...p.unknowns, unknownInput.trim()] }));
                  setUnknownInput('');
                }}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                Add
              </button>
            </div>
            {draft.unknowns.length === 0 ? (
              <div className="text-[11px] text-[#7C8696]">No unknowns recorded yet.</div>
            ) : (
              <ul className="divide-y divide-[#2B3038] border border-[#2B3038] text-[11.5px]">
                {draft.unknowns.map((item, idx) => (
                  <li key={idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[#D97706]">
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        mutate((p) => ({ ...p, unknowns: p.unknowns.filter((_, i) => i !== idx) }))
                      }
                      className="text-[#7C8696] hover:text-[#EF4444] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 9. User Decision & 10. Follow-Up Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              9. User Decision
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] text-[#7C8696] mb-1">Chosen option</label>
                <select
                  value={draft.userDecision.selectedOptionId || ''}
                  onChange={(e) => {
                    const id = e.target.value || null;
                    const opt = draft.options.find((o) => o.id === id);
                    mutate((p) => ({
                      ...p,
                      userDecision: {
                        ...p.userDecision,
                        selectedOptionId: id,
                        selectedOptionLabel: opt ? opt.label : null,
                        decidedAt: id ? p.userDecision.decidedAt || new Date().toISOString().slice(0, 10) : null,
                      },
                    }));
                  }}
                  className="w-full border border-[#2B3038] bg-[#1B1E23] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
                >
                  <option value="">Undecided</option>
                  {draft.options.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] text-[#7C8696] mb-1">Lifecycle status</label>
                <select
                  value={draft.status}
                  onChange={(e) => mutate((p) => ({ ...p, status: e.target.value as DecisionStatus }))}
                  className="w-full border border-[#2B3038] bg-[#1B1E23] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
                >
                  <option value="draft">Draft</option>
                  <option value="decided">Decided</option>
                  <option value="revisiting">Revisiting</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[10.5px] text-[#7C8696] mb-1">Decision rationale</label>
              <textarea
                rows={3}
                value={draft.userDecision.rationale}
                onChange={(e) =>
                  mutate((p) => ({
                    ...p,
                    userDecision: { ...p.userDecision, rationale: e.target.value },
                  }))
                }
                placeholder="Explain why you selected (or deferred) this option, including trade-offs accepted..."
                className="w-full border border-[#2B3038] bg-[#111215] px-2 py-1.5 text-[11.5px] text-[#ECEFF4] placeholder:text-[#7C8696]"
              />
            </div>
            {draft.userDecision.decidedAt ? (
              <div className="ds-mono text-[10.5px] text-[#7C8696]">
                Recorded date: {draft.userDecision.decidedAt}
              </div>
            ) : null}
          </section>

          <section className="border border-[#2B3038] bg-[#171A1F] p-4 space-y-2.5">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696]">
              10. Follow-Up Actions ({draft.followUpActions.filter((f) => f.done).length}/{draft.followUpActions.length})
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                placeholder="Next concrete verification or action step..."
                className="flex-1 border border-[#2B3038] bg-[#111215] px-2 py-1 text-[11.5px] text-[#ECEFF4]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!followUpInput.trim()) return;
                  mutate((p) => ({
                    ...p,
                    followUpActions: [
                      ...p.followUpActions,
                      { id: makeCoreId('fup'), label: followUpInput.trim(), done: false },
                    ],
                  }));
                  setFollowUpInput('');
                }}
                className="border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1 text-[11px] text-[#ECEFF4] cursor-pointer"
              >
                Add
              </button>
            </div>
            {draft.followUpActions.length === 0 ? (
              <div className="text-[11px] text-[#7C8696]">No follow-up actions tracked yet.</div>
            ) : (
              <ul className="divide-y divide-[#2B3038] border border-[#2B3038] text-[11.5px]">
                {draft.followUpActions.map((item) => (
                  <li key={item.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        mutate((p) => ({
                          ...p,
                          followUpActions: p.followUpActions.map((f) =>
                            f.id === item.id ? { ...f, done: !f.done } : f
                          ),
                        }))
                      }
                      className="flex items-center gap-2 text-left text-[#ECEFF4] cursor-pointer"
                    >
                      {item.done ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[#7C8696] shrink-0" />
                      )}
                      <span className={item.done ? 'line-through text-[#7C8696]' : ''}>{item.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        mutate((p) => ({
                          ...p,
                          followUpActions: p.followUpActions.filter((f) => f.id !== item.id),
                        }))
                      }
                      className="text-[#7C8696] hover:text-[#EF4444] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
