import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  History,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALIGNMENT_CRITERIA,
  COMMUNICATION_FRAMEWORKS,
  PREP_CHECKLIST,
} from '../constants';
import { findSectionByCode } from '../knowledgeParser';
import { computeSessionMetrics, computeSkillMatch } from '../storage';
import {
  CommunicationFramework,
  InterviewQuestionItem,
  InterviewSession,
  KnowledgeChecklistItem,
  KnowledgeSection,
  KnowledgeTemplate,
  KnowledgeVersion,
  ReferenceContact,
  SharedCareerSnapshot,
  StructuredItem,
} from '../types';

interface CollapsibleCardProps {
  id: string;
  title: string;
  meta?: string;
  isPrivate?: boolean;
  collapsed: boolean;
  onToggle: (id: string) => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}

const CollapsibleCard: React.FC<CollapsibleCardProps> = ({
  id,
  title,
  meta,
  isPrivate,
  collapsed,
  onToggle,
  actions,
  children,
  wide,
}) => (
  <section
    className={`rounded-md bg-[#1B1E23] border border-[#2B3038] ${wide ? 'xl:col-span-2' : ''}`}
  >
    <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#252A32]">
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={!collapsed}
        className="flex items-center gap-2 text-left min-w-0 cursor-pointer group"
      >
        {collapsed ? (
          <ChevronRight className="w-4 h-4 text-[#7F8998] shrink-0 group-hover:text-white" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#7F8998] shrink-0 group-hover:text-white" />
        )}
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-[#ECEFF4] truncate">{title}</h3>
          {(meta || isPrivate) && (
            <p className="text-[11.5px] text-[#7F8998] truncate mt-0.5">
              {meta}
              {meta && isPrivate ? ' · ' : ''}
              {isPrivate && (
                <span className="text-[#F598A1]">Private · excluded from employer exports</span>
              )}
            </p>
          )}
        </div>
      </button>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
    {!collapsed && <div className="p-4">{children}</div>}
  </section>
);

interface WorkspaceViewsProps {
  session: InterviewSession;
  snapshot: SharedCareerSnapshot;
  sections: KnowledgeSection[];
  checklists: KnowledgeChecklistItem[];
  templates: KnowledgeTemplate[];
  knowledgeTitle: string;
  knowledgeVersions: KnowledgeVersion[];
  references: ReferenceContact[];
  collapsedCards: Record<string, boolean>;
  onToggleCard: (cardId: string) => void;
  onUpdateSession: (updater: (prev: InterviewSession) => InterviewSession) => void;
  onAddStructuredItem: (
    category: StructuredItem['category'],
    text: string,
    opts?: { syncTask?: boolean; source?: StructuredItem['source'] }
  ) => void;
  onToggleTaskDone: (itemId: string) => void;
  onRemoveStructuredItem: (itemId: string) => void;
  onSyncTaskNow: (item: StructuredItem) => void;
  onImportKnowledge: (filename: string, content: string) => void;
  onSaveKnowledgeSnapshot: (label: string) => void;
  onRestoreKnowledgeVersion: (versionId: string) => void;
  onDeleteKnowledgeVersion: (versionId: string) => void;
  onInsertTemplate: (tpl: KnowledgeTemplate) => void;
  onAddReference: (ref: Omit<ReferenceContact, 'id'>) => void;
  onUpdateReferenceStatus: (id: string, status: ReferenceContact['consentStatus']) => void;
  onRemoveReference: (id: string) => void;
  onCopy: (text: string, label: string) => void;
  onExportEmployerSafe: () => void;
  onOpenWindow: (win: 'resume' | 'portfolio' | 'canvas' | 'knowledge' | 'notebook') => void;
  onOpenJobSession: (opp: SharedCareerSnapshot['opportunities'][number]) => void;
}

export const WorkspaceViews: React.FC<WorkspaceViewsProps> = ({
  session,
  snapshot,
  sections,
  checklists,
  templates,
  knowledgeTitle,
  knowledgeVersions,
  references,
  collapsedCards,
  onToggleCard,
  onUpdateSession,
  onAddStructuredItem,
  onToggleTaskDone,
  onRemoveStructuredItem,
  onSyncTaskNow,
  onImportKnowledge,
  onSaveKnowledgeSnapshot,
  onRestoreKnowledgeVersion,
  onDeleteKnowledgeVersion,
  onInsertTemplate,
  onAddReference,
  onUpdateReferenceStatus,
  onRemoveReference,
  onCopy,
  onExportEmployerSafe,
  onOpenWindow,
  onOpenJobSession,
}) => {
  const mdInputRef = useRef<HTMLInputElement | null>(null);
  const [reqInput, setReqInput] = useState('');
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newQuestionPrivate, setNewQuestionPrivate] = useState(false);
  const [showAddQuestion, setShowAddQuestion] = useState(false);

  // Practice mode state
  const [hideHints, setHideHints] = useState(true);
  const [revealAnswer, setRevealAnswer] = useState(false);
  const [timerSec, setTimerSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);

  // Follow-up & review inputs
  const [followQInput, setFollowQInput] = useState('');
  const [taskInput, setTaskInput] = useState('');

  // Reference creator
  const [refFormOpen, setRefFormOpen] = useState(false);
  const [refName, setRefName] = useState('');
  const [refRole, setRefRole] = useState('');
  const [refCompany, setRefCompany] = useState('');
  const [refRelationship, setRefRelationship] = useState('');
  const [refContact, setRefContact] = useState('');
  const [refScope, setRefScope] = useState('');
  const [refConsent, setRefConsent] = useState<ReferenceContact['consentStatus']>('Pending');

  // Knowledge base state
  const [kbQuery, setKbQuery] = useState('');
  const [kbSubTab, setKbSubTab] = useState<'sections' | 'checklists' | 'templates' | 'versions'>(
    'sections'
  );
  const [kbPage, setKbPage] = useState(0);
  const [readingSection, setReadingSection] = useState<KnowledgeSection | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [confirmDeleteVer, setConfirmDeleteVer] = useState<string | null>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setTimerSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const formatTimer = (total: number) => {
    const mins = Math.floor(total / 60)
      .toString()
      .padStart(2, '0');
    const secs = (total % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const selectedQuestion: InterviewQuestionItem =
    session.questions.find((q) => q.id === session.selectedQuestionId) || session.questions[0];

  const metrics = useMemo(() => computeSessionMetrics(session), [session]);
  const skillMatch = useMemo(
    () =>
      computeSkillMatch(
        [
          session.jobPosting,
          session.requirementsText,
          ...session.structuredItems
            .filter((i) => i.category === 'requirement')
            .map((i) => i.text),
        ].join('\n'),
        snapshot.skills
      ),
    [session.jobPosting, session.requirementsText, session.structuredItems, snapshot.skills]
  );

  const filteredSections = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter((s) => `${s.title} ${s.body}`.toLowerCase().includes(q));
  }, [kbQuery, sections]);

  const kbPageSize = 8;
  const kbTotalPages = Math.max(1, Math.ceil(filteredSections.length / kbPageSize));
  const safeKbPage = Math.min(kbPage, kbTotalPages - 1);
  const pagedSections = filteredSections.slice(
    safeKbPage * kbPageSize,
    safeKbPage * kbPageSize + kbPageSize
  );

  const filteredChecklists = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    if (!q) return checklists;
    return checklists.filter((c) => `${c.sectionTitle} ${c.text}`.toLowerCase().includes(q));
  }, [kbQuery, checklists]);

  const filteredTemplates = useMemo(() => {
    const q = kbQuery.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) => `${t.label} ${t.body}`.toLowerCase().includes(q));
  }, [kbQuery, templates]);

  const updateRecord = (key: keyof InterviewSession['records'], value: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      records: { ...prev.records, [key]: value },
    }));
  };

  const updateQuestionAnswer = (questionId: string, answer: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === questionId ? { ...q, answer } : q)),
    }));
  };

  const toggleQuestionPrivacy = (questionId: string) => {
    onUpdateSession((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, isPrivate: !q.isPrivate } : q
      ),
    }));
  };

  const handleAddCustomQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    const text = newQuestionText.trim();
    if (!text) return;
    const id = `q-custom-${Date.now().toString(36)}`;
    onUpdateSession((prev) => ({
      ...prev,
      selectedQuestionId: id,
      questions: [
        ...prev.questions,
        {
          id,
          question: text,
          sourceCode: '12.02',
          hint: 'Custom question added for this interview session.',
          answer: '',
          isCustom: true,
          isPrivate: newQuestionPrivate,
        },
      ],
    }));
    setNewQuestionText('');
    setNewQuestionPrivate(false);
    setShowAddQuestion(false);
  };

  const handleDeleteCustomQuestion = (id: string) => {
    onUpdateSession((prev) => {
      const next = prev.questions.filter((q) => q.id !== id);
      return {
        ...prev,
        questions: next,
        selectedQuestionId:
          prev.selectedQuestionId === id ? next[0]?.id || '' : prev.selectedQuestionId,
      };
    });
  };

  const byCategory = (cat: StructuredItem['category']) =>
    session.structuredItems.filter((i) => i.category === cat);

  const assembledFramework = useMemo(() => {
    const parts = COMMUNICATION_FRAMEWORKS[session.framework];
    return parts
      .map((label) => (session.frameworkParts[`${session.framework}-${label}`] || '').trim())
      .filter(Boolean)
      .join(' ');
  }, [session.framework, session.frameworkParts]);

  const handleMdFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    onImportKnowledge(file.name, text);
  };

  const handleSubmitReference = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refName.trim()) return;
    onAddReference({
      name: refName.trim(),
      role: refRole.trim(),
      company: refCompany.trim(),
      relationship: refRelationship.trim(),
      contact: refContact.trim(),
      scope: refScope.trim(),
      consentStatus: refConsent,
      notes: '',
    });
    setRefName('');
    setRefRole('');
    setRefCompany('');
    setRefRelationship('');
    setRefContact('');
    setRefScope('');
    setRefConsent('Pending');
    setRefFormOpen(false);
  };

  // --- OVERVIEW ---
  if (session.tab === 'Overview') {
    const reqItems = byCategory('requirement');
    const gapItems = byCategory('gap');
    const oppItems = byCategory('opportunity');
    const concernItems = byCategory('concern');

    return (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <CollapsibleCard
          id="ov-prep"
          title="Preparation checklist"
          meta={`${metrics.prepDone} of ${metrics.prepTotal} completed`}
          collapsed={Boolean(collapsedCards['ov-prep'])}
          onToggle={onToggleCard}
        >
          <div className="divide-y divide-[#252A32]">
            {PREP_CHECKLIST.map((label, idx) => {
              const checked = Boolean(session.checks[`p${idx}`]);
              return (
                <label
                  key={label}
                  className="flex items-center gap-3 py-2 text-[13px] cursor-pointer hover:text-white transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      onUpdateSession((prev) => ({
                        ...prev,
                        checks: { ...prev.checks, [`p${idx}`]: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 rounded accent-[#10B981] cursor-pointer"
                  />
                  <span className={checked ? 'line-through text-[#7F8998]' : 'text-[#DCE1E9]'}>
                    {label}
                  </span>
                </label>
              );
            })}
          </div>
        </CollapsibleCard>

        <CollapsibleCard
          id="ov-skills"
          title="Requirements & Skills Graph overlap"
          meta={`${skillMatch.matched.length} matched · ${skillMatch.gaps.length} potential gaps`}
          collapsed={Boolean(collapsedCards['ov-skills'])}
          onToggle={onToggleCard}
          actions={
            <button
              type="button"
              onClick={() => onOpenWindow('resume')}
              className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] cursor-pointer whitespace-nowrap"
            >
              Open Resume
            </button>
          }
        >
          <div className="space-y-3 text-[12.5px]">
            <div>
              <div className="text-[12px] font-medium text-[#34D399]">Matched tracked skills</div>
              <p className="text-[#C5CCD6] mt-1 leading-[1.55]">
                {skillMatch.matched.length > 0
                  ? skillMatch.matched.join(' · ')
                  : 'Paste a job description in Target Settings or add requirements below to compute matches against your Skills Graph.'}
              </p>
            </div>
            <div className="pt-2.5 border-t border-[#252A32]">
              <div className="text-[12px] font-medium text-[#F59E0B]">
                Keywords to verify or ramp
              </div>
              <p className="text-[#C5CCD6] mt-1 leading-[1.55]">
                {skillMatch.gaps.length > 0
                  ? skillMatch.gaps.join(' · ')
                  : 'No unmatched keywords flagged yet.'}
              </p>
            </div>
            <div className="pt-2.5 border-t border-[#252A32]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reqInput.trim()) return;
                  onAddStructuredItem('requirement', reqInput.trim());
                  setReqInput('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={reqInput}
                  onChange={(e) => setReqInput(e.target.value)}
                  placeholder="Capture a key role requirement…"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[12px] text-[#ECEFF4] cursor-pointer whitespace-nowrap"
                >
                  Add
                </button>
              </form>
              {reqItems.length > 0 && (
                <ul className="mt-2.5 divide-y divide-[#252A32]">
                  {reqItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start justify-between gap-2 py-1.5 text-[12.5px] text-[#DCE1E9]"
                    >
                      <span>{item.text}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveStructuredItem(item.id)}
                        aria-label="Remove requirement"
                        className="text-[#7F8998] hover:text-[#F598A1] p-0.5 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </CollapsibleCard>

        <CollapsibleCard
          id="ov-notes"
          title="Role notes & priorities"
          meta="Synced to this interview session"
          collapsed={Boolean(collapsedCards['ov-notes'])}
          onToggle={onToggleCard}
          actions={
            <button
              type="button"
              onClick={() => onOpenWindow('canvas')}
              className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#34D399] cursor-pointer whitespace-nowrap"
            >
              Open Canvas
            </button>
          }
        >
          <textarea
            value={session.requirementsText}
            onChange={(e) =>
              onUpdateSession((prev) => ({ ...prev, requirementsText: e.target.value }))
            }
            placeholder="Summarize must-have skills, team scope, software stack, and key points to verify during the interview…"
            className="w-full min-h-[140px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        <CollapsibleCard
          id="ov-signals"
          title="Captured signals & open items"
          meta={`${oppItems.length} opportunities · ${gapItems.length} gaps · ${concernItems.length} concerns`}
          collapsed={Boolean(collapsedCards['ov-signals'])}
          onToggle={onToggleCard}
        >
          {oppItems.length + gapItems.length + concernItems.length === 0 ? (
            <p className="text-[12.5px] text-[#8E98A8] leading-[1.6]">
              Convert sticky notes on the visual Canvas or run{' '}
              <strong className="text-[#DCE1E9]">Identify qualification gaps</strong> in the right
              Action Desk to collect structured opportunities, gaps, and private concerns here.
            </p>
          ) : (
            <div className="divide-y divide-[#252A32]">
              {[...oppItems, ...gapItems, ...concernItems].map((item) => (
                <div
                  key={item.id}
                  className="py-2 flex items-start justify-between gap-2 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <div
                      className={`text-[11px] font-medium ${
                        item.category === 'opportunity'
                          ? 'text-[#34D399]'
                          : item.category === 'gap'
                          ? 'text-[#F59E0B]'
                          : 'text-[#F598A1]'
                      }`}
                    >
                      {item.category === 'opportunity'
                        ? 'Opportunity'
                        : item.category === 'gap'
                        ? 'Qualification gap · Private'
                        : 'Concern · Private'}
                    </div>
                    <p className="text-[#DCE1E9] mt-0.5">{item.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveStructuredItem(item.id)}
                    aria-label="Remove item"
                    className="text-[#7F8998] hover:text-[#F598A1] p-0.5 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CollapsibleCard>

        {snapshot.opportunities.length > 0 && (
          <CollapsibleCard
            id="ov-linked-opps"
            title="Start or switch from Career Engine applications"
            meta={`${snapshot.opportunities.length} tracked records`}
            collapsed={Boolean(collapsedCards['ov-linked-opps'])}
            onToggle={onToggleCard}
            wide
          >
            <div className="divide-y divide-[#252A32]">
              {snapshot.opportunities.slice(0, 6).map((opp) => (
                <div
                  key={`${opp.kind}-${opp.id}`}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#ECEFF4] truncate">
                      {opp.position} — {opp.company}
                    </div>
                    <div className="text-[11.5px] text-[#7F8998] truncate">
                      {opp.kind === 'application' ? 'Application' : 'Opportunity'} · {opp.status}
                      {opp.location ? ` · ${opp.location}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenJobSession(opp)}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#34D399] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Prep interview
                  </button>
                </div>
              ))}
            </div>
          </CollapsibleCard>
        )}
      </div>
    );
  }

  // --- QUESTION & ANSWER BANK / PRACTICE ---
  if (session.tab === 'Question & answer bank' || session.tab === 'Practice') {
    const isPractice = session.tab === 'Practice';
    const qIndex = session.questions.findIndex((q) => q.id === selectedQuestion.id);
    const linkedSource = findSectionByCode(sections, selectedQuestion.sourceCode);

    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id={isPractice ? 'pr-active' : 'qa-active'}
          title={selectedQuestion.question}
          meta={`Question ${qIndex + 1} of ${session.questions.length} · MD ${selectedQuestion.sourceCode}`}
          isPrivate={selectedQuestion.isPrivate}
          collapsed={Boolean(collapsedCards[isPractice ? 'pr-active' : 'qa-active'])}
          onToggle={onToggleCard}
          actions={
            <div className="flex items-center gap-1.5">
              {isPractice ? (
                <>
                  <span className="text-[12.5px] font-medium text-[#34D399] iw-mono tabular-nums px-1.5">
                    {formatTimer(timerSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTimerRunning((r) => !r)}
                    className="h-7 px-2.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[11.5px] font-medium text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{timerRunning ? 'Pause' : 'Start'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerSec(0);
                    }}
                    aria-label="Reset timer"
                    className="h-7 w-7 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[#A6AFBC] flex items-center justify-center cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => toggleQuestionPrivacy(selectedQuestion.id)}
                    className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#A6AFBC] hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    {selectedQuestion.isPrivate ? 'Mark shareable' : 'Mark private'}
                  </button>
                  <button
                    type="button"
                    disabled={!selectedQuestion.answer.trim()}
                    onClick={() => onCopy(selectedQuestion.answer, 'Copied talking points.')}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] disabled:opacity-40 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                </>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            {isPractice && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#252A32]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHideHints((v) => !v)}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] flex items-center gap-1 cursor-pointer"
                  >
                    {hideHints ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{hideHints ? 'Show hint' : 'Hide hint'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevealAnswer((v) => !v)}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] cursor-pointer"
                  >
                    {revealAnswer ? 'Hide talking points' : 'Reveal talking points'}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const prevIdx =
                        (qIndex - 1 + session.questions.length) % session.questions.length;
                      onUpdateSession((prev) => ({
                        ...prev,
                        selectedQuestionId: prev.questions[prevIdx].id,
                      }));
                      setTimerSec(0);
                      setTimerRunning(false);
                    }}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = (qIndex + 1) % session.questions.length;
                      onUpdateSession((prev) => ({
                        ...prev,
                        selectedQuestionId: prev.questions[nextIdx].id,
                      }));
                      setTimerSec(0);
                      setTimerRunning(false);
                    }}
                    className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] cursor-pointer"
                  >
                    Next question
                  </button>
                </div>
              </div>
            )}

            {(!isPractice || !hideHints) && (
              <p className="text-[12.5px] text-[#9AA4B2] leading-[1.55] max-w-[70ch]">
                {selectedQuestion.hint}
              </p>
            )}

            {(!isPractice || revealAnswer) ? (
              <div>
                <label className="block text-[12px] font-medium text-[#C5CCD6] mb-1.5">
                  Your approved talking points
                </label>
                <textarea
                  value={selectedQuestion.answer}
                  onChange={(e) => updateQuestionAnswer(selectedQuestion.id, e.target.value)}
                  placeholder="Write concise, truthful talking points anchored in your verified experience…"
                  className="w-full min-h-[156px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13.5px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
                />
              </div>
            ) : (
              <div className="rounded bg-[#141619] border border-[#2B3038] p-4 text-[12.5px] text-[#8E98A8]">
                Talking points hidden for rehearsal. Deliver your answer aloud aiming for 60–90
                seconds, then click <strong className="text-[#ECEFF4]">Reveal talking points</strong>{' '}
                to check what you covered.
              </div>
            )}

            {linkedSource && !isPractice && (
              <div className="pt-2.5 border-t border-[#252A32] flex items-center justify-between gap-2 text-[12px]">
                <span className="text-[#8E98A8] truncate">
                  Cited guide section: <span className="text-[#DCE1E9]">{linkedSource.title}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setReadingSection(linkedSource)}
                  className="text-[#34D399] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Read section
                </button>
              </div>
            )}
          </div>
        </CollapsibleCard>

        {isPractice ? (
          <CollapsibleCard
            id="pr-review"
            title="Practice self-review"
            meta="Pacing, clarity, and phrasing improvements"
            isPrivate
            collapsed={Boolean(collapsedCards['pr-review'])}
            onToggle={onToggleCard}
          >
            <textarea
              value={session.records.practice}
              onChange={(e) => updateRecord('practice', e.target.value)}
              placeholder="Note what felt clear, where you hesitated, or which example needs sharper detail…"
              className="w-full min-h-[130px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
            />
          </CollapsibleCard>
        ) : (
          <CollapsibleCard
            id="qa-list"
            title="Question library"
            meta={`${metrics.answeredCount} of ${metrics.questionTotal} prepared`}
            collapsed={Boolean(collapsedCards['qa-list'])}
            onToggle={onToggleCard}
            actions={
              <button
                type="button"
                onClick={() => setShowAddQuestion((v) => !v)}
                className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#34D399]" />
                <span>Add question</span>
              </button>
            }
          >
            {showAddQuestion && (
              <form
                onSubmit={handleAddCustomQuestion}
                className="mb-3 pb-3 border-b border-[#252A32] space-y-2"
              >
                <input
                  type="text"
                  value={newQuestionText}
                  onChange={(e) => setNewQuestionText(e.target.value)}
                  placeholder="Enter custom or technical interview question…"
                  className="w-full h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[12px] text-[#9AA4B2] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newQuestionPrivate}
                      onChange={(e) => setNewQuestionPrivate(e.target.checked)}
                      className="accent-[#10B981]"
                    />
                    <span>Private (exclude from employer exports)</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAddQuestion(false)}
                      className="h-7 px-2.5 text-[12px] text-[#9AA4B2] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="h-7 px-3 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-medium text-white cursor-pointer"
                    >
                      Save question
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="divide-y divide-[#252A32]">
              {session.questions.map((q) => {
                const isSelected = q.id === selectedQuestion.id;
                const answered = q.answer.trim().length > 0;
                return (
                  <div
                    key={q.id}
                    className={`flex items-center justify-between gap-3 py-2.5 px-2.5 -mx-2.5 rounded transition-colors ${
                      isSelected ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSession((prev) => ({ ...prev, selectedQuestionId: q.id }))
                      }
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-[13px] font-medium text-[#ECEFF4]">{q.question}</div>
                      <div className="text-[11.5px] text-[#7F8998] mt-0.5 iw-mono tabular-nums">
                        <span className={answered ? 'text-[#34D399]' : ''}>
                          {answered ? 'Prepared' : 'Needs draft'}
                        </span>
                        {' · '}MD {q.sourceCode}
                        {q.isPrivate ? ' · Private' : ''}
                        {q.isCustom ? ' · Custom' : ''}
                      </div>
                    </button>
                    {q.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomQuestion(q.id)}
                        aria-label="Delete custom question"
                        className="p-1 text-[#7F8998] hover:text-[#F598A1] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </CollapsibleCard>
        )}

        {readingSection && (
          <SectionReaderModal section={readingSection} onClose={() => setReadingSection(null)} />
        )}
      </div>
    );
  }

  // --- EMPLOYMENT HISTORY ---
  if (session.tab === 'Employment history') {
    const sec1305 = findSectionByCode(sections, '13.05');
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="eh-records"
          title="Employment records: dates, duties, and achievements"
          meta="Keep dates exact and aligned with your resume"
          isPrivate
          collapsed={Boolean(collapsedCards['eh-records'])}
          onToggle={onToggleCard}
          actions={
            sec1305 && (
              <button
                type="button"
                onClick={() => setReadingSection(sec1305)}
                className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#34D399] cursor-pointer whitespace-nowrap"
              >
                Read MD 13.05
              </button>
            )
          }
        >
          <textarea
            value={session.records.history}
            onChange={(e) => updateRecord('history', e.target.value)}
            placeholder="Enter verified employment dates, exact job titles, key deliverables, and factual achievements…"
            className="w-full min-h-[130px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        <CollapsibleCard
          id="eh-departure"
          title="Departure explanations & lessons learned"
          meta="Factual, neutral, and accountable"
          isPrivate
          collapsed={Boolean(collapsedCards['eh-departure'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.departure}
            onChange={(e) => updateRecord('departure', e.target.value)}
            placeholder="Draft concise 2–3 sentence neutral explanations focused on facts, ownership, and concrete improvements…"
            className="w-full min-h-[120px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        <CollapsibleCard
          id="eh-risks"
          title="Unverified concerns & verification plan"
          meta="Distinguish verified facts from assumptions"
          isPrivate
          collapsed={Boolean(collapsedCards['eh-risks'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.risks}
            onChange={(e) => updateRecord('risks', e.target.value)}
            placeholder="List items to confirm (HR verification scope, rehire eligibility, exact end dates) separately from confirmed facts…"
            className="w-full min-h-[120px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        {readingSection && (
          <SectionReaderModal section={readingSection} onClose={() => setReadingSection(null)} />
        )}
      </div>
    );
  }

  // --- REFERENCES ---
  if (session.tab === 'References') {
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="ref-directory"
          title="Approved professional references"
          meta={`${references.length} saved across sessions`}
          collapsed={Boolean(collapsedCards['ref-directory'])}
          onToggle={onToggleCard}
          actions={
            <button
              type="button"
              onClick={() => setRefFormOpen((v) => !v)}
              className="h-7 px-2.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[11.5px] font-medium text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add reference</span>
            </button>
          }
        >
          {refFormOpen && (
            <form
              onSubmit={handleSubmitReference}
              className="mb-4 pb-4 border-b border-[#252A32] grid grid-cols-1 md:grid-cols-2 gap-2.5"
            >
              <input
                required
                value={refName}
                onChange={(e) => setRefName(e.target.value)}
                placeholder="Full name *"
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <input
                value={refRole}
                onChange={(e) => setRefRole(e.target.value)}
                placeholder="Role / title"
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <input
                value={refCompany}
                onChange={(e) => setRefCompany(e.target.value)}
                placeholder="Organization"
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <input
                value={refRelationship}
                onChange={(e) => setRefRelationship(e.target.value)}
                placeholder="Relationship (e.g., Senior Engineer, Lead)"
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <input
                value={refContact}
                onChange={(e) => setRefContact(e.target.value)}
                placeholder="Email or phone (optional)"
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <select
                value={refConsent}
                onChange={(e) =>
                  setRefConsent(e.target.value as ReferenceContact['consentStatus'])
                }
                className="h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              >
                <option value="Confirmed">Confirmed permission</option>
                <option value="Pending">Permission pending</option>
                <option value="HR Verification Only">HR verification only</option>
              </select>
              <input
                value={refScope}
                onChange={(e) => setRefScope(e.target.value)}
                placeholder="What work they can speak to accurately"
                className="md:col-span-2 h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4]"
              />
              <div className="md:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRefFormOpen(false)}
                  className="h-7 px-3 text-[12px] text-[#9AA4B2] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-7 px-3 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-medium text-white cursor-pointer"
                >
                  Save reference
                </button>
              </div>
            </form>
          )}

          {references.length > 0 ? (
            <div className="divide-y divide-[#252A32]">
              {references.map((r) => (
                <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[13.5px] font-semibold text-[#ECEFF4]">
                      {r.name}
                      {r.role ? ` — ${r.role}` : ''}
                    </div>
                    <div className="text-[12px] text-[#8E98A8]">
                      {[r.company, r.relationship, r.contact].filter(Boolean).join(' · ')}
                    </div>
                    {r.scope && <p className="text-[12px] text-[#C5CCD6] pt-0.5">{r.scope}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Consent status for ${r.name}`}
                      value={r.consentStatus}
                      onChange={(e) =>
                        onUpdateReferenceStatus(
                          r.id,
                          e.target.value as ReferenceContact['consentStatus']
                        )
                      }
                      className="h-7 px-2 rounded bg-[#22262C] border border-[#323842] text-[11.5px] text-[#ECEFF4]"
                    >
                      <option value="Confirmed">Confirmed</option>
                      <option value="Pending">Pending</option>
                      <option value="HR Verification Only">HR only</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => onRemoveReference(r.id)}
                      aria-label={`Remove ${r.name}`}
                      className="p-1 text-[#7F8998] hover:text-[#F598A1] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-[#8E98A8]">
              No structured references added yet. Track contacts, consent status, and verified
              project scope above.
            </p>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          id="ref-verification"
          title="HR verification policies & wording"
          meta="Session notes"
          isPrivate
          collapsed={Boolean(collapsedCards['ref-verification'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.verification}
            onChange={(e) => updateRecord('verification', e.target.value)}
            placeholder="Record HR verification phone/portal details, supervisor-contact phrasing, and consent notes…"
            className="w-full min-h-[120px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>
      </div>
    );
  }

  // --- COMMUNICATION ---
  if (session.tab === 'Communication') {
    const frameworks = Object.keys(COMMUNICATION_FRAMEWORKS) as CommunicationFramework[];
    const fields = COMMUNICATION_FRAMEWORKS[session.framework];
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="com-builder"
          title="Structured response builder"
          meta={`${session.framework} framework · ${fields.length} steps`}
          collapsed={Boolean(collapsedCards['com-builder'])}
          onToggle={onToggleCard}
          actions={
            <button
              type="button"
              disabled={!assembledFramework}
              onClick={() => onCopy(assembledFramework, `Copied ${session.framework} response.`)}
              className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] disabled:opacity-40 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3 h-3" />
              <span>Copy assembled</span>
            </button>
          }
        >
          <div className="flex flex-wrap gap-1 p-1 rounded bg-[#141619] border border-[#2B3038] mb-4">
            {frameworks.map((fw) => (
              <button
                key={fw}
                type="button"
                onClick={() => onUpdateSession((prev) => ({ ...prev, framework: fw }))}
                className={`px-2.5 py-1 rounded text-[12px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  session.framework === fw
                    ? 'bg-[#252A32] text-[#34D399] font-medium'
                    : 'text-[#9AA4B2] hover:text-white'
                }`}
              >
                {fw}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {fields.map((part) => {
              const key = `${session.framework}-${part}`;
              return (
                <div key={key}>
                  <label className="block text-[12px] font-medium text-[#C5CCD6] mb-1">
                    {part}
                  </label>
                  <textarea
                    value={session.frameworkParts[key] || ''}
                    onChange={(e) =>
                      onUpdateSession((prev) => ({
                        ...prev,
                        frameworkParts: { ...prev.frameworkParts, [key]: e.target.value },
                      }))
                    }
                    placeholder={`Draft the ${part.toLowerCase()} using specific, accurate details…`}
                    className="w-full min-h-[76px] rounded bg-[#141619] border border-[#2F3540] p-2.5 text-[13px] leading-[1.55] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
                  />
                </div>
              );
            })}
          </div>

          {assembledFramework && (
            <div className="mt-4 pt-3.5 border-t border-[#252A32]">
              <div className="text-[12px] font-medium text-[#8E98A8] mb-1.5">
                Assembled spoken preview
              </div>
              <p className="text-[13px] leading-[1.65] text-[#ECEFF4] max-w-[70ch]">
                {assembledFramework}
              </p>
            </div>
          )}
        </CollapsibleCard>
      </div>
    );
  }

  // --- CAREER ALIGNMENT ---
  if (session.tab === 'Career alignment') {
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="al-matrix"
          title="Weighted employer evaluation"
          meta={
            metrics.fitPct !== null
              ? `Overall fit: ${metrics.fitPct}% (all 8 criteria rated)`
              : `${metrics.ratedCount} of 8 rated · score every category to unlock weighted fit`
          }
          collapsed={Boolean(collapsedCards['al-matrix'])}
          onToggle={onToggleCard}
          actions={
            metrics.fitPct !== null && (
              <span className="text-[16px] font-semibold text-[#34D399] iw-mono tabular-nums">
                {metrics.fitPct}%
              </span>
            )
          }
        >
          <div className="divide-y divide-[#252A32]">
            {ALIGNMENT_CRITERIA.map(({ key, weight }) => {
              const current = session.ratings[key];
              return (
                <div
                  key={key}
                  className="py-2.5 flex items-center justify-between gap-3 text-[13px]"
                >
                  <div>
                    <span className="text-[#ECEFF4] font-medium">{key}</span>
                    <span className="text-[#7F8998] text-[12px] iw-mono tabular-nums ml-2">
                      {weight}%
                    </span>
                  </div>
                  <div className="flex items-center gap-1" role="radiogroup" aria-label={key}>
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() =>
                          onUpdateSession((prev) => ({
                            ...prev,
                            ratings: {
                              ...prev.ratings,
                              [key]: prev.ratings[key] === score ? '' : score,
                            },
                          }))
                        }
                        className={`w-7 h-7 rounded text-[12px] iw-mono tabular-nums border cursor-pointer transition-colors ${
                          current === score
                            ? 'bg-[#10B981]/20 border-[#10B981] text-[#34D399] font-semibold'
                            : 'bg-[#141619] border-[#2F3540] text-[#9AA4B2] hover:text-white'
                        }`}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CollapsibleCard>

        <CollapsibleCard
          id="al-offer"
          title="Offer terms, obligations, and tradeoffs"
          meta="Compensation, benefits, schedule, and decision timeline"
          isPrivate
          collapsed={Boolean(collapsedCards['al-offer'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.offer}
            onChange={(e) => updateRecord('offer', e.target.value)}
            placeholder="Record base pay, shift/remote commitments, probation terms, equipment policy, benefits, and questions before signing…"
            className="w-full min-h-[140px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>
      </div>
    );
  }

  // --- INTERVIEW REVIEW ---
  if (session.tab === 'Interview review') {
    const tasks = byCategory('task');
    const responses = byCategory('employer-response');
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="rev-summary"
          title="Post-interview debrief"
          meta="Questions asked, tone, expectations, and missing qualifications"
          isPrivate
          collapsed={Boolean(collapsedCards['rev-summary'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.review}
            onChange={(e) => onUpdateSession((prev) => ({ ...prev, review: e.target.value }))}
            placeholder="Capture what happened while fresh: difficult moments, strong reactions, feedback received, and stated next steps…"
            className="w-full min-h-[150px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        {responses.length > 0 && (
          <CollapsibleCard
            id="rev-responses"
            title="Captured employer responses"
            meta={`${responses.length} converted from Canvas`}
            collapsed={Boolean(collapsedCards['rev-responses'])}
            onToggle={onToggleCard}
          >
            <ul className="divide-y divide-[#252A32]">
              {responses.map((r) => (
                <li
                  key={r.id}
                  className="py-2 flex items-start justify-between gap-2 text-[12.5px] text-[#DCE1E9]"
                >
                  <span>{r.text}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveStructuredItem(r.id)}
                    aria-label="Remove employer response"
                    className="text-[#7F8998] hover:text-[#F598A1] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </CollapsibleCard>
        )}

        <CollapsibleCard
          id="rev-tasks"
          title="Actionable follow-through tasks"
          meta={`${tasks.filter((t) => t.done).length} of ${tasks.length} done`}
          collapsed={Boolean(collapsedCards['rev-tasks'])}
          onToggle={onToggleCard}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!taskInput.trim()) return;
              onAddStructuredItem('task', taskInput.trim(), { syncTask: true });
              setTaskInput('');
            }}
            className="flex gap-2 mb-3"
          >
            <input
              type="text"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="Add prep or development task (syncs to Career Engine)…"
              className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
            />
            <button
              type="submit"
              className="h-8 px-3 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-medium text-white cursor-pointer whitespace-nowrap"
            >
              Add & sync
            </button>
          </form>

          {tasks.length > 0 ? (
            <div className="divide-y divide-[#252A32]">
              {tasks.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between gap-2 text-[12.5px]">
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(t.done)}
                      onChange={() => onToggleTaskDone(t.id)}
                      className="accent-[#10B981] w-4 h-4 shrink-0 cursor-pointer"
                    />
                    <span className={`truncate ${t.done ? 'line-through text-[#7F8998]' : 'text-[#DCE1E9]'}`}>
                      {t.text}
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    {t.syncedToWorkspace ? (
                      <span className="text-[11px] text-[#34D399]">Synced</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSyncTaskNow(t)}
                        className="text-[11px] text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        Sync
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveStructuredItem(t.id)}
                      aria-label="Remove task"
                      className="text-[#7F8998] hover:text-[#F598A1] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-[#8E98A8]">
              No tasks logged for this interview yet.
            </p>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          id="rev-improve"
          title="Professional development plan"
          meta="Skills or portfolio evidence to strengthen next"
          isPrivate
          collapsed={Boolean(collapsedCards['rev-improve'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.improve}
            onChange={(e) => updateRecord('improve', e.target.value)}
            placeholder="Outline concrete skills, drills, or portfolio samples to prepare before the next round…"
            className="w-full min-h-[110px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>
      </div>
    );
  }

  // --- FOLLOW-UP ---
  if (session.tab === 'Follow-up') {
    const followQs = byCategory('follow-up');
    return (
      <div className="grid grid-cols-1 gap-4">
        <CollapsibleCard
          id="fu-draft"
          title="Employer follow-up message"
          meta="Employer-safe surface · private notes are never included when copying or exporting"
          collapsed={Boolean(collapsedCards['fu-draft'])}
          onToggle={onToggleCard}
          actions={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!session.followUp.trim()}
                onClick={() => onCopy(session.followUp, 'Copied employer-safe follow-up message.')}
                className="h-7 px-2.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-40 text-[11.5px] font-medium text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                <span>Copy message</span>
              </button>
              <button
                type="button"
                onClick={onExportEmployerSafe}
                className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>Export safe brief</span>
              </button>
            </div>
          }
        >
          <textarea
            value={session.followUp}
            onChange={(e) => onUpdateSession((prev) => ({ ...prev, followUp: e.target.value }))}
            placeholder="Write a thank-you email, clarification note, or polite status check-in — or insert a template from Knowledge base…"
            className="w-full min-h-[190px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>

        <CollapsibleCard
          id="fu-questions"
          title="Follow-up questions to ask"
          meta={`${followQs.length} items`}
          collapsed={Boolean(collapsedCards['fu-questions'])}
          onToggle={onToggleCard}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!followQInput.trim()) return;
              onAddStructuredItem('follow-up', followQInput.trim());
              setFollowQInput('');
            }}
            className="flex gap-2 mb-3"
          >
            <input
              type="text"
              value={followQInput}
              onChange={(e) => setFollowQInput(e.target.value)}
              placeholder="Add a clarifying question for the hiring team…"
              className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
            />
            <button
              type="submit"
              className="h-8 px-3 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[12px] text-[#ECEFF4] cursor-pointer"
            >
              Add
            </button>
          </form>
          {followQs.length > 0 ? (
            <ul className="divide-y divide-[#252A32]">
              {followQs.map((q) => (
                <li
                  key={q.id}
                  className="py-2 flex items-start justify-between gap-2 text-[12.5px] text-[#DCE1E9]"
                >
                  <span>{q.text}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveStructuredItem(q.id)}
                    aria-label="Remove follow-up question"
                    className="text-[#7F8998] hover:text-[#F598A1] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-[#8E98A8]">No follow-up questions queued yet.</p>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          id="fu-contact"
          title="Employer contact, status, and next check-in"
          isPrivate
          collapsed={Boolean(collapsedCards['fu-contact'])}
          onToggle={onToggleCard}
        >
          <textarea
            value={session.records.relationship}
            onChange={(e) => updateRecord('relationship', e.target.value)}
            placeholder="Interviewer names, emails, current status, and target follow-up date…"
            className="w-full min-h-[100px] rounded bg-[#141619] border border-[#2F3540] p-3 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </CollapsibleCard>
      </div>
    );
  }

  // --- KNOWLEDGE BASE ---
  return (
    <div className="grid grid-cols-1 gap-4">
      <section className="rounded-md bg-[#1B1E23] border border-[#2B3038] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[#ECEFF4]">{knowledgeTitle}</h3>
            <p className="text-[12px] text-[#7F8998] iw-mono tabular-nums mt-0.5">
              {sections.length} indexed sections · {checklists.length} checklist items ·{' '}
              {templates.length} templates · {knowledgeVersions.length} versions
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={mdInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              className="hidden"
              onChange={(e) => void handleMdFileChange(e)}
            />
            <button
              type="button"
              onClick={() => mdInputRef.current?.click()}
              className="h-8 px-3 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[12px] text-[#ECEFF4] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Markdown</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#252A32]">
          <div className="flex items-center gap-1 p-0.5 rounded bg-[#141619] border border-[#2B3038]">
            {(
              [
                ['sections', `Sections (${filteredSections.length})`],
                ['checklists', `Checklists (${filteredChecklists.length})`],
                ['templates', `Templates (${filteredTemplates.length})`],
                ['versions', `Versions (${knowledgeVersions.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setKbSubTab(id)}
                className={`px-2.5 py-1 rounded text-[12px] whitespace-nowrap cursor-pointer transition-colors ${
                  kbSubTab === id
                    ? 'bg-[#252A32] text-[#34D399] font-medium'
                    : 'text-[#9AA4B2] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {kbSubTab !== 'versions' && (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#7F8998] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={kbQuery}
                onChange={(e) => {
                  setKbQuery(e.target.value);
                  setKbPage(0);
                }}
                placeholder="Search headings or content…"
                className="w-full h-8 pl-8 pr-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F] focus-visible:outline-none focus-visible:border-[#10B981]"
              />
            </div>
          )}
        </div>

        {kbSubTab === 'sections' && (
          <>
            <div className="divide-y divide-[#252A32]">
              {pagedSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setReadingSection(sec)}
                  className="w-full py-3 text-left hover:bg-[#20242B] px-2 -mx-2 rounded transition-colors cursor-pointer"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13.5px] font-medium text-[#ECEFF4]">{sec.title}</span>
                    <span className="text-[11px] text-[#7F8998] iw-mono shrink-0">
                      {sec.isPrivate ? (
                        <span className="text-[#F598A1]">Private · {sec.code}</span>
                      ) : (
                        sec.code
                      )}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#8E98A8] mt-0.5 line-clamp-2">
                    {sec.body.replace(/\s+/g, ' ').slice(0, 150)}
                  </p>
                </button>
              ))}
              {pagedSections.length === 0 && (
                <p className="py-6 text-[12.5px] text-[#8E98A8]">
                  No sections match “{kbQuery}”.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#252A32] text-[12px] text-[#8E98A8]">
              <button
                type="button"
                disabled={safeKbPage === 0}
                onClick={() => setKbPage((p) => Math.max(0, p - 1))}
                className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] disabled:opacity-40 text-[#ECEFF4] cursor-pointer"
              >
                Previous
              </button>
              <span className="iw-mono tabular-nums">
                {filteredSections.length} sections · Page {safeKbPage + 1} of {kbTotalPages}
              </span>
              <button
                type="button"
                disabled={safeKbPage + 1 >= kbTotalPages}
                onClick={() => setKbPage((p) => Math.min(kbTotalPages - 1, p + 1))}
                className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] disabled:opacity-40 text-[#ECEFF4] cursor-pointer"
              >
                Next
              </button>
            </div>
          </>
        )}

        {kbSubTab === 'checklists' && (
          <div className="divide-y divide-[#252A32] max-h-[520px] overflow-y-auto pr-1">
            {filteredChecklists.map((item) => {
              const checked =
                session.knowledgeChecks[item.id] !== undefined
                  ? session.knowledgeChecks[item.id]
                  : item.defaultChecked;
              return (
                <label
                  key={item.id}
                  className="flex items-start gap-2.5 py-2.5 text-[12.5px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      onUpdateSession((prev) => ({
                        ...prev,
                        knowledgeChecks: { ...prev.knowledgeChecks, [item.id]: e.target.checked },
                      }))
                    }
                    className="mt-0.5 w-4 h-4 accent-[#10B981] shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className={checked ? 'line-through text-[#7F8998]' : 'text-[#DCE1E9]'}>
                      {item.text}
                    </div>
                    <div className="text-[11px] text-[#707A89] iw-mono mt-0.5">
                      {item.sectionTitle}
                    </div>
                  </div>
                </label>
              );
            })}
            {filteredChecklists.length === 0 && (
              <p className="py-6 text-[12.5px] text-[#8E98A8]">No checklist items found.</p>
            )}
          </div>
        )}

        {kbSubTab === 'templates' && (
          <div className="divide-y divide-[#252A32] max-h-[540px] overflow-y-auto pr-1">
            {filteredTemplates.map((tpl) => (
              <div key={tpl.id} className="py-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-[13px] font-semibold text-[#ECEFF4]">{tpl.label}</h4>
                    <div className="text-[11px] text-[#7F8998] iw-mono">
                      MD {tpl.sectionCode} · Target: {tpl.target}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCopy(tpl.body, 'Copied template text.')}
                      className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11px] text-[#DCE1E9] cursor-pointer"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => onInsertTemplate(tpl)}
                      className="h-7 px-2.5 rounded bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[11px] text-[#34D399] font-medium cursor-pointer whitespace-nowrap"
                    >
                      Insert to {tpl.target === 'follow-up' ? 'Follow-up' : 'Communication'}
                    </button>
                  </div>
                </div>
                <pre className="p-2.5 rounded bg-[#141619] border border-[#252A32] text-[12px] leading-[1.55] text-[#C5CCD6] whitespace-pre-wrap max-h-44 overflow-y-auto font-sans">
                  {tpl.body}
                </pre>
              </div>
            ))}
            {filteredTemplates.length === 0 && (
              <p className="py-6 text-[12.5px] text-[#8E98A8]">
                No communication templates matched your filter.
              </p>
            )}
          </div>
        )}

        {kbSubTab === 'versions' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSaveKnowledgeSnapshot(
                  snapshotLabel.trim() || `Snapshot · ${new Date().toLocaleDateString()}`
                );
                setSnapshotLabel('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Label a new version snapshot…"
                className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#141619] border border-[#2F3540] text-[12.5px] text-[#ECEFF4] placeholder:text-[#66707F]"
              />
              <button
                type="submit"
                className="h-8 px-3 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-medium text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                <span>Save snapshot</span>
              </button>
            </form>

            <div className="divide-y divide-[#252A32]">
              {knowledgeVersions.map((ver) => (
                <div key={ver.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#ECEFF4] truncate">
                      {ver.label}
                    </div>
                    <div className="text-[11px] text-[#7F8998] iw-mono tabular-nums">
                      {new Date(ver.savedAt).toLocaleString()} · {ver.sectionCount} sections ·{' '}
                      {Math.round(ver.charCount / 1024)} KB
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRestoreKnowledgeVersion(ver.id)}
                      className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#34D399] flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                    {knowledgeVersions.length > 1 &&
                      (confirmDeleteVer === ver.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteKnowledgeVersion(ver.id);
                              setConfirmDeleteVer(null);
                            }}
                            className="h-7 px-2 rounded bg-[#7A3139] text-[11px] text-white cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteVer(null)}
                            className="h-7 px-1.5 text-[11px] text-[#A6AFBC] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteVer(ver.id)}
                          aria-label="Delete version"
                          className="h-7 w-7 rounded bg-[#22262C] hover:bg-[#2B1B1D] text-[#8E98A8] hover:text-[#F598A1] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {readingSection && (
        <SectionReaderModal section={readingSection} onClose={() => setReadingSection(null)} />
      )}
    </div>
  );
};

const SectionReaderModal: React.FC<{ section: KnowledgeSection; onClose: () => void }> = ({
  section,
  onClose,
}) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label={section.title}
    className="absolute inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
    onClick={onClose}
  >
    <div
      className="w-full max-w-2xl max-h-[82%] flex flex-col rounded-md bg-[#1B1E23] border border-[#343B46] shadow-2xl overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#2B3038] bg-[#181B20]">
        <div>
          <h4 className="text-[14.5px] font-semibold text-[#ECEFF4]">{section.title}</h4>
          <p className="text-[11.5px] text-[#7F8998] mt-0.5">
            Section {section.code}
            {section.isPrivate ? ' · Private guidance' : ' · Reference guidance'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close section reader"
          className="h-7 w-7 rounded hover:bg-[#262B33] text-[#A6AFBC] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 overflow-y-auto text-[13px] leading-[1.65] text-[#D2D8E0] whitespace-pre-wrap">
        {section.body}
      </div>
    </div>
  </div>
);
