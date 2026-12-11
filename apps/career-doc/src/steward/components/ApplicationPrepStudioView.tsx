import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  GitCompare,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { renderApplicationPackageMarkdown } from '../../core/intelligence/applicationPrep';
import {
  buildSelectableCanonicalBullets,
  buildTailoredResumeContent,
  diffCoverLetterRevisions,
  formatCoverLetterRevisionText,
  renderApplicationPackageJson,
  renderCoverLetterMarkdown,
} from '../../core/intelligence/tailoringAndLetters';
import {
  downloadCoverLetterDocx,
  downloadCoverLetterPdf,
  downloadResumeContentDocx,
  downloadResumeContentPdf,
  downloadTextAsset,
} from '../../core/shared/documentExportAdapter';
import { makeCoreId } from '../../core/shared/safeJson';
import type {
  ApplicationExportRecord,
  ApplicationPackageChecklistItem,
  ApplicationPackageStatus,
  ApplicationPrepPackage,
  CoreSnapshot,
  CoverLetterRevision,
  CoverLetterStatus,
  CoverLetterTone,
  RecordEntityType,
  ResumeVersionContent,
  ResumeVersionRecord,
  StewardViewId,
} from '../../core/types';
import { formatShortDateTime } from '../format';
import { LineageStrip } from './LineageStrip';

type PrepStep = 'tailor' | 'letter' | 'package';

const PACKAGE_STATUSES: Array<{ id: ApplicationPackageStatus; label: string }> = [
  { id: 'draft', label: 'Draft' },
  { id: 'in-review', label: 'In review' },
  { id: 'ready-to-submit', label: 'Ready to submit' },
  { id: 'submitted-manually', label: 'Submitted manually' },
  { id: 'archived', label: 'Archived' },
];

const DEFAULT_CHECKLIST: ApplicationPackageChecklistItem[] = [
  { id: 'chk-bullets', label: 'Verify every selected resume bullet matches true work history', done: false, required: true },
  { id: 'chk-gaps', label: 'Confirm zero unverified job requirements were added', done: false, required: true },
  { id: 'chk-letter', label: 'Proofread cover letter greeting, company, and role title', done: false, required: true },
  { id: 'chk-export', label: 'Export final DOCX/PDF files and inspect formatting', done: false, required: true },
  { id: 'chk-portal', label: 'Submit application manually on employer portal', done: false, required: true },
];

const INPUT_CLS =
  'w-full px-2.5 py-1.5 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] placeholder-[#626C7C] focus:outline-none focus:border-[#60A5FA]';
const BTN_SECONDARY =
  'inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';
const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';

export interface ApplicationPrepStudioViewProps {
  snapshot: CoreSnapshot;
  initialOpportunityId?: string;
  focusedItemId?: string;
  onGeneratePackage: (
    opportunityId: string,
    resumeId?: string,
    userNotes?: string
  ) => Promise<ApplicationPrepPackage | null>;
  onQueueSavePackage: (pkg: ApplicationPrepPackage) => void;
  onQueueSaveResumeVersion: (input: {
    label: string;
    sourceResumeId: string;
    sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
    targetRole: string;
    targetOpportunityId?: string;
    parentVersionId?: string;
    notes?: string;
    content: ResumeVersionContent;
  }) => void;
  onQueueSaveCoverLetter: (input: {
    id?: string;
    title: string;
    company: string;
    roleTitle: string;
    opportunityId?: string;
    applicationId?: string;
    status?: CoverLetterStatus;
    revision: Omit<CoverLetterRevision, 'revision' | 'createdAt'>;
  }) => void;
  onDraftTailoredSummary: (
    opportunityId: string,
    selectedBulletIds: readonly string[],
    selectedSkills: readonly string[]
  ) => Promise<{
    headline: string;
    summary: string;
    source: 'configured-ai' | 'local-deterministic';
    providerLabel: string;
  } | null>;
  onDraftCoverLetterRevision: (
    opportunityId: string,
    selectedBulletIds: readonly string[],
    tone: CoverLetterTone,
    userNotes?: string
  ) => Promise<Omit<CoverLetterRevision, 'revision' | 'createdAt'> | null>;
  onQueueRecordLink: (input: {
    fromType: RecordEntityType;
    fromId: string;
    fromLabel: string;
    toType: RecordEntityType;
    toId: string;
    toLabel: string;
    relation?: string;
  }) => void;
  onQueueRemoveRecordLink: (linkId: string) => void;
  onNavigateView: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onFlash?: (kind: 'info' | 'success' | 'error', text: string) => void;
}

export const ApplicationPrepStudioView: React.FC<ApplicationPrepStudioViewProps> = ({
  snapshot,
  initialOpportunityId,
  focusedItemId,
  onGeneratePackage,
  onQueueSavePackage,
  onQueueSaveResumeVersion,
  onQueueSaveCoverLetter,
  onDraftTailoredSummary,
  onDraftCoverLetterRevision,
  onQueueRecordLink,
  onQueueRemoveRecordLink,
  onNavigateView,
  onNavigateTab,
  onFlash,
}) => {
  const graph = snapshot.graph;
  const opportunities = snapshot.jobReport?.rankedOpportunities || [];
  const versions = snapshot.resumeVersions;
  const coverLetters = snapshot.coverLetters;
  const savedPackages = snapshot.savedPackages;

  const [step, setStep] = useState<PrepStep>('tailor');
  const [selectedOppId, setSelectedOppId] = useState<string>(
    initialOpportunityId || opportunities[0]?.id || ''
  );
  const [baseVersionId, setBaseVersionId] = useState<string>(versions[0]?.id || 'canonical');

  useEffect(() => {
    if (initialOpportunityId && opportunities.some((o) => o.id === initialOpportunityId)) {
      setSelectedOppId(initialOpportunityId);
    } else if (opportunities.length > 0 && !opportunities.some((o) => o.id === selectedOppId)) {
      setSelectedOppId(opportunities[0].id);
    }
  }, [initialOpportunityId, opportunities, selectedOppId]);

  useEffect(() => {
    if (!focusedItemId) return;
    if (focusedItemId.startsWith('clet:')) {
      const id = focusedItemId.slice(5);
      const found = coverLetters.find((c) => c.id === id);
      if (found?.opportunityId) setSelectedOppId(found.opportunityId);
      setStep('letter');
    } else if (focusedItemId.startsWith('pkg:')) {
      const id = focusedItemId.slice(4);
      const found = savedPackages.find((p) => p.id === id);
      if (found?.opportunityId) setSelectedOppId(found.opportunityId);
      setStep('package');
    }
  }, [focusedItemId, coverLetters, savedPackages]);

  const opp = opportunities.find((o) => o.id === selectedOppId) || null;
  const baseVersion = baseVersionId !== 'canonical'
    ? versions.find((v) => v.id === baseVersionId) || null
    : null;
  const existingPkg = opp
    ? savedPackages.find((p) => p.opportunityId === opp.id) || null
    : null;
  const existingLetter = opp
    ? coverLetters.find(
        (c) =>
          c.opportunityId === opp.id ||
          (c.company.toLowerCase() === opp.company.toLowerCase() &&
            c.roleTitle.toLowerCase() === opp.title.toLowerCase())
      ) || null
    : null;

  const selectableBullets = useMemo(
    () => (graph ? buildSelectableCanonicalBullets(graph, opp, baseVersion) : []),
    [graph, opp, baseVersion]
  );

  const verifiedSkillCatalog = useMemo(() => {
    const map = new Map<string, string>();
    for (const sk of graph?.skills.items || []) {
      map.set(sk.name.toLowerCase().trim(), sk.name);
    }
    for (const sk of baseVersion?.content.skills || []) {
      map.set(sk.toLowerCase().trim(), sk);
    }
    return Array.from(map.values());
  }, [graph, baseVersion]);

  // Step 1: Tailored resume state
  const [selectedBulletIds, setSelectedBulletIds] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [tailoredHeadline, setTailoredHeadline] = useState('');
  const [tailoredSummary, setTailoredSummary] = useState('');
  const [summaryMeta, setSummaryMeta] = useState('Unmodified canonical baseline');
  const [busySummary, setBusySummary] = useState(false);

  // Step 2: Cover letter state
  const [tone, setTone] = useState<CoverLetterTone>('direct');
  const [letterNotes, setLetterNotes] = useState('');
  const [greeting, setGreeting] = useState('Dear Hiring Team,');
  const [opening, setOpening] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [closing, setClosing] = useState('');
  const [signOff, setSignOff] = useState('Sincerely,');
  const [signatureName, setSignatureName] = useState(graph?.identity.fullName || '');
  const [letterSource, setLetterSource] = useState<CoverLetterRevision['source']>('user-edited');
  const [letterProvider, setLetterProvider] = useState('Manual editor');
  const [busyLetter, setBusyLetter] = useState(false);
  const [diffRevA, setDiffRevA] = useState<number>(1);
  const [diffRevB, setDiffRevB] = useState<number>(1);
  const [copiedLetter, setCopiedLetter] = useState(false);

  // Step 3: Package checklist, status, export log
  const [packageId, setPackageId] = useState<string>(() => makeCoreId('pkg'));
  const [packageStatus, setPackageStatus] = useState<ApplicationPackageStatus>('draft');
  const [checklist, setChecklist] = useState<ApplicationPackageChecklistItem[]>(DEFAULT_CHECKLIST);
  const [newCheckLabel, setNewCheckLabel] = useState('');
  const [exportHistory, setExportHistory] = useState<ApplicationExportRecord[]>([]);
  const [manualSubmittedAt, setManualSubmittedAt] = useState<string | null>(null);
  const [busyFullDraft, setBusyFullDraft] = useState(false);

  // Rehydrate studio state whenever selected opportunity or saved record changes
  useEffect(() => {
    if (!graph || !opp) return;
    if (existingPkg?.selectedBulletIds?.length) {
      setSelectedBulletIds(existingPkg.selectedBulletIds);
    } else {
      const sorted = [...selectableBullets].sort((a, b) => b.relevanceScore - a.relevanceScore);
      setSelectedBulletIds(sorted.slice(0, 8).map((b) => b.bulletId));
    }
    if (existingPkg?.tailoredSkills?.length) {
      setSelectedSkills(existingPkg.tailoredSkills);
    } else {
      setSelectedSkills(verifiedSkillCatalog.slice(0, 14));
    }
    setTailoredHeadline(existingPkg?.tailoredHeadline || baseVersion?.content.headline || graph.identity.headline || '');
    setTailoredSummary(existingPkg?.tailoredSummary || baseVersion?.content.summary || graph.identity.bio || '');
    setSummaryMeta(existingPkg ? 'Loaded from saved package' : 'Canonical baseline');
    setPackageId(existingPkg?.id || makeCoreId('pkg'));
    setPackageStatus(existingPkg?.status || 'draft');
    setChecklist(
      existingPkg?.checklist?.length
        ? existingPkg.checklist.map((c) => ({ ...c }))
        : DEFAULT_CHECKLIST.map((c) => ({ ...c }))
    );
    setExportHistory(existingPkg?.exportHistory ? [...existingPkg.exportHistory] : []);
    setManualSubmittedAt(existingPkg?.manualSubmittedAt ?? null);
  }, [opp?.id, existingPkg?.id]);

  useEffect(() => {
    if (existingLetter && existingLetter.revisions.length > 0) {
      const latest =
        existingLetter.revisions.find((r) => r.revision === existingLetter.activeRevision) ||
        existingLetter.revisions[0];
      setTone(latest.tone);
      setGreeting(latest.greeting);
      setOpening(latest.opening);
      setBodyText(latest.bodyParagraphs.join('\n\n'));
      setClosing(latest.closing);
      setSignOff(latest.signOff);
      setSignatureName(latest.signatureName || graph?.identity.fullName || '');
      setLetterSource(latest.source);
      setLetterProvider(latest.providerLabel);
      const revNums = existingLetter.revisions.map((r) => r.revision).sort((a, b) => a - b);
      setDiffRevA(revNums[Math.max(0, revNums.length - 2)]);
      setDiffRevB(revNums[revNums.length - 1]);
    } else {
      setGreeting('Dear Hiring Team,');
      setOpening('');
      setBodyText('');
      setClosing('');
      setSignOff('Sincerely,');
      setSignatureName(graph?.identity.fullName || '');
      setLetterSource('user-edited');
      setLetterProvider('Manual editor');
    }
  }, [existingLetter?.id, existingLetter?.activeRevision, opp?.id]);

  const tailoredContent: ResumeVersionContent | null = useMemo(() => {
    if (!graph) return null;
    return buildTailoredResumeContent({
      graph,
      baseVersion,
      selectedBulletIds,
      selectedSkills,
      tailoredHeadline,
      tailoredSummary,
    });
  }, [graph, baseVersion, selectedBulletIds, selectedSkills, tailoredHeadline, tailoredSummary]);

  const currentLetterRevisionObj: CoverLetterRevision = useMemo(
    () => ({
      revision: (existingLetter?.revisions.length || 0) + 1,
      tone,
      greeting,
      opening,
      bodyParagraphs: bodyText
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean),
      closing,
      signOff,
      signatureName: signatureName || graph?.identity.fullName || '',
      rationale: `${tone} tone citing ${selectedBulletIds.length} selected verified bullet(s).`,
      citedBulletIds: [...selectedBulletIds],
      source: letterSource,
      providerLabel: letterProvider,
      createdAt: new Date().toISOString(),
    }),
    [existingLetter, tone, greeting, opening, bodyText, closing, signOff, signatureName, graph, selectedBulletIds, letterSource, letterProvider]
  );

  const letterDiff = useMemo(() => {
    if (!existingLetter || existingLetter.revisions.length < 2) return null;
    const base = existingLetter.revisions.find((r) => r.revision === diffRevA);
    const target = existingLetter.revisions.find((r) => r.revision === diffRevB);
    if (!base || !target || base.revision === target.revision) return null;
    return diffCoverLetterRevisions(base, target);
  }, [existingLetter, diffRevA, diffRevB]);

  const handleDraftSummary = async () => {
    if (!opp) return;
    setBusySummary(true);
    try {
      const res = await onDraftTailoredSummary(opp.id, selectedBulletIds, selectedSkills);
      if (res) {
        setTailoredHeadline(res.headline);
        setTailoredSummary(res.summary);
        setSummaryMeta(`${res.source} · ${res.providerLabel}`);
        onFlash?.('info', `Generated grounded summary draft (${res.providerLabel}).`);
      }
    } finally {
      setBusySummary(false);
    }
  };

  const handleDraftLetter = async () => {
    if (!opp) return;
    setBusyLetter(true);
    try {
      const rev = await onDraftCoverLetterRevision(opp.id, selectedBulletIds, tone, letterNotes);
      if (rev) {
        setGreeting(rev.greeting);
        setOpening(rev.opening);
        setBodyText(rev.bodyParagraphs.join('\n\n'));
        setClosing(rev.closing);
        setSignOff(rev.signOff);
        setSignatureName(rev.signatureName);
        setLetterSource(rev.source);
        setLetterProvider(rev.providerLabel);
        onFlash?.('info', `Generated ${tone} grounded cover letter draft (${rev.providerLabel}).`);
      }
    } finally {
      setBusyLetter(false);
    }
  };

  const handleQuickGenerate = async () => {
    if (!opp) return;
    setBusyFullDraft(true);
    try {
      const generated = await onGeneratePackage(opp.id, graph?.resumes.items[0]?.id, letterNotes);
      if (generated) {
        if (!opening.trim() && generated.coverLetterDraft) {
          const paras = generated.coverLetterDraft.split(/\n{2,}/).filter(Boolean);
          setGreeting(paras[0] || 'Dear Hiring Team,');
          setOpening(paras[1] || '');
          setBodyText(paras.slice(2, -1).join('\n\n'));
          setClosing(paras[paras.length - 1] || '');
          setLetterSource(generated.source);
          setLetterProvider(generated.providerLabel);
        }
        onFlash?.('info', `Prepared grounded starter draft (${generated.providerLabel}).`);
      }
    } finally {
      setBusyFullDraft(false);
    }
  };

  const buildCurrentPackage = (): ApplicationPrepPackage | null => {
    if (!graph || !opp) return null;
    const now = new Date().toISOString();
    const pickedBullets = selectableBullets
      .filter((b) => selectedBulletIds.includes(b.bulletId))
      .map((b) => ({ roleLabel: b.roleLabel, bullet: b.bullet }));
    return {
      id: packageId,
      opportunityId: opp.id,
      company: opp.company,
      roleTitle: opp.title,
      location: opp.location,
      opportunityUrl: opp.url,
      resumeId: baseVersion?.id || graph.resumes.items[0]?.id || 'canonical-profile',
      resumeTitle: baseVersion ? `${baseVersion.label} (v${baseVersion.versionNumber})` : 'Canonical Master Profile',
      verifiedIdentitySummary: tailoredSummary || graph.identity.bio || '',
      verifiedExperienceBullets: pickedBullets,
      verifiedRequirements: [...opp.matchedSkills],
      unverifiedRequirements: [...opp.missingRequirements],
      tailoringNotes: [
        `Selected ${pickedBullets.length} verbatim canonical bullet(s) and ${tailoredContent?.skills.length ?? 0} verified skill(s).`,
        opp.missingRequirements.length > 0
          ? `${opp.missingRequirements.length} unverified requirement(s) intentionally excluded from resume content.`
          : 'No unverified requirements excluded.',
      ],
      coverLetterDraft: opening.trim() ? formatCoverLetterRevisionText(currentLetterRevisionObj) : '',
      checklist,
      source: letterSource === 'configured-ai' ? 'configured-ai' : 'local-deterministic',
      providerLabel: letterProvider,
      groundingNotice:
        'All bullets and skills originate strictly from canonical records. Unverified posting requirements are never added.',
      submissionMode: 'manual-only',
      createdAt: existingPkg?.createdAt || now,
      updatedAt: now,
      savedInStore: Boolean(existingPkg),
      schemaVersion: 2,
      status: packageStatus,
      tailoredResumeVersionId: existingPkg?.tailoredResumeVersionId,
      tailoredHeadline,
      tailoredSummary,
      selectedBulletIds: [...selectedBulletIds],
      tailoredSkills: tailoredContent ? [...tailoredContent.skills] : [],
      coverLetterId: existingLetter?.id || existingPkg?.coverLetterId,
      linkedApplicationId: opp.linkedApplicationId || existingPkg?.linkedApplicationId,
      linkedInterviewId: opp.interviewSessionId || existingPkg?.linkedInterviewId,
      linkedRouteId: opp.careerRouteId || existingPkg?.linkedRouteId,
      exportHistory,
      manualSubmittedAt: packageStatus === 'submitted-manually' ? manualSubmittedAt || now : manualSubmittedAt,
    };
  };

  const recordExport = (format: ApplicationExportRecord['format'], label: string) => {
    setExportHistory((prev) => [
      { format, exportedAt: new Date().toISOString(), label },
      ...prev.slice(0, 29),
    ]);
    onFlash?.('success', `Exported ${label}. Queue package save to persist export timestamp.`);
  };

  if (!graph) {
    return (
      <div className="py-8 text-[12.5px] text-[#7C8696]">
        Run a Data Steward inspection to begin preparing grounded application packages.
      </div>
    );
  }

  if (opportunities.length === 0) {
    return (
      <div className="border border-[#2B3038] bg-[#191C21] p-6 text-[12.5px] text-[#A6AFBC]">
        No saved job opportunities found yet. Import or paste a real job posting inside the Jobs (#26) tab first.
      </div>
    );
  }

  const slug = opp
    ? `${opp.company}-${opp.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)
    : 'application-package';
  const completedChecks = checklist.filter((c) => c.done).length;

  return (
    <div className="space-y-4">
      {/* Locked manual-only policy hairline strip */}
      <div className="px-3.5 py-2 border border-[#2B3038] bg-[#171A1F] flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="inline-flex items-center gap-2 text-[#A6AFBC]">
          <ShieldAlert className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
          <span>
            <strong className="text-[#ECEFF4] font-medium">Manual submission only.</strong> Career Engine drafts, versions, and exports files locally — it never emails employers or submits forms.
          </span>
        </div>
        <span className="ds-mono tabular-nums text-[11px] text-[#7C8696]">
          submissionMode: manual-only
        </span>
      </div>

      {/* Target opportunity selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <select
            value={selectedOppId}
            onChange={(e) => setSelectedOppId(e.target.value)}
            className="h-8 px-2.5 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] flex-1 max-w-[420px]"
          >
            {opportunities.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title} @ {o.company}
                {o.hasSavedPackage ? ' [package saved]' : ''}
                {o.hasPostingText ? '' : ' [no posting text]'}
              </option>
            ))}
          </select>
          <span className="text-[11.5px] text-[#7C8696] ds-mono tabular-nums">
            {existingPkg ? `Saved · ${existingPkg.status || 'draft'}` : 'Unsaved workspace draft'}
          </span>
        </div>
        <button
          type="button"
          disabled={busyFullDraft || !opp}
          onClick={handleQuickGenerate}
          className={BTN_SECONDARY}
        >
          {busyFullDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Generate starter draft
        </button>
      </div>

      {/* Sub-step navigation */}
      <div className="flex items-center gap-0.5 border-b border-[#2B3038] overflow-x-auto ds-scroll">
        {(
          [
            ['tailor', `1. Tailor Resume (${selectedBulletIds.length} bullets)`],
            ['letter', `2. Cover Letter (${existingLetter ? `rev ${existingLetter.activeRevision}` : 'new'})`],
            ['package', `3. Checklist, Lineage & Export (${completedChecks}/${checklist.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setStep(id)}
            className={`px-3 py-2 text-[12px] whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer ${
              step === id
                ? 'border-[#60A5FA] text-[#ECEFF4] font-medium'
                : 'border-transparent text-[#A6AFBC] hover:text-[#ECEFF4]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {opp && (
        <>
          {/* STEP 1: TAILOR RESUME */}
          {step === 'tailor' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8 space-y-4">
                <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[#ECEFF4]">
                      Tailored headline &amp; summary
                    </span>
                    <div className="flex items-center gap-2">
                      <select
                        value={baseVersionId}
                        onChange={(e) => setBaseVersionId(e.target.value)}
                        className="h-7 px-2 bg-[#141619] border border-[#2B3038] text-[11.5px] text-[#ECEFF4]"
                      >
                        <option value="canonical">Base: Canonical profile</option>
                        {versions.map((v) => (
                          <option key={v.id} value={v.id}>
                            Base: v{v.versionNumber} {v.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busySummary}
                        onClick={handleDraftSummary}
                        className={BTN_SECONDARY}
                      >
                        {busySummary && <Loader2 className="w-3 h-3 animate-spin" />}
                        Draft Tailored Summary
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={tailoredHeadline}
                    onChange={(e) => setTailoredHeadline(e.target.value)}
                    placeholder="Tailored professional headline"
                    className={INPUT_CLS}
                  />
                  <textarea
                    rows={3}
                    value={tailoredSummary}
                    onChange={(e) => setTailoredSummary(e.target.value)}
                    placeholder="Grounded 2–3 sentence summary based strictly on checked bullets and verified skills"
                    className={INPUT_CLS}
                  />
                  <div className="text-[11px] text-[#7C8696]">Source: {summaryMeta}</div>
                </div>

                {/* Verbatim canonical bullets */}
                <div className="border border-[#2B3038] bg-[#191C21]">
                  <div className="px-4 py-2.5 border-b border-[#2B3038] bg-[#171A1F] flex items-center justify-between text-[12px]">
                    <span className="font-medium text-[#ECEFF4]">
                      Select verbatim canonical bullets ({selectedBulletIds.length}/{selectableBullets.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedBulletIds(
                          selectedBulletIds.length === selectableBullets.length
                            ? []
                            : selectableBullets.map((b) => b.bulletId)
                        )
                      }
                      className="text-[11.5px] text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      {selectedBulletIds.length === selectableBullets.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>
                  {selectableBullets.length === 0 ? (
                    <div className="p-4 text-[12px] text-[#7C8696]">
                      No canonical employment bullets stored yet. Add verified bullets inside Profile.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#2B3038] max-h-[360px] overflow-y-auto ds-scroll">
                      {selectableBullets.map((b) => {
                        const checked = selectedBulletIds.includes(b.bulletId);
                        return (
                          <label
                            key={b.bulletId}
                            className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-[#1F2329] cursor-pointer text-[12px]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedBulletIds((prev) =>
                                  e.target.checked
                                    ? [...prev, b.bulletId]
                                    : prev.filter((id) => id !== b.bulletId)
                                )
                              }
                              className="mt-1 shrink-0"
                            />
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-[#ECEFF4]">{b.bullet}</div>
                              <div className="text-[11px] text-[#7C8696]">
                                {b.roleLabel} · {b.dates}
                                {b.matchedRequirements.length > 0 && (
                                  <span className="text-[#10B981]">
                                    {' '}
                                    · matches {b.matchedRequirements.join(', ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Verified skills checkboxes */}
                <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-2.5">
                  <div className="text-[12.5px] font-medium text-[#ECEFF4]">
                    Verified skills included ({selectedSkills.length}/{verifiedSkillCatalog.length})
                  </div>
                  {verifiedSkillCatalog.length === 0 ? (
                    <p className="text-[12px] text-[#7C8696]">No verified skills saved in canonical profile.</p>
                  ) : (
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px]">
                      {verifiedSkillCatalog.map((skill) => {
                        const checked = selectedSkills.includes(skill);
                        return (
                          <label key={skill} className="inline-flex items-center gap-1.5 text-[#ECEFF4] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedSkills((prev) =>
                                  e.target.checked ? [...prev, skill] : prev.filter((s) => s !== skill)
                                )
                              }
                            />
                            {skill}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={!tailoredContent}
                    onClick={() => {
                      if (!tailoredContent) return;
                      onQueueSaveResumeVersion({
                        label: `${opp.company} — ${opp.title}`,
                        sourceResumeId: baseVersion?.id || graph.resumes.items[0]?.id || 'canonical-profile',
                        sourceWorkspace: 'tailoring',
                        targetRole: opp.title,
                        targetOpportunityId: opp.id,
                        parentVersionId: baseVersion?.id,
                        notes: `Tailored with ${selectedBulletIds.length} verbatim bullet(s) and ${tailoredContent.skills.length} verified skill(s).`,
                        content: tailoredContent,
                      });
                    }}
                    className={BTN_PRIMARY}
                  >
                    Queue tailored resume snapshot
                  </button>
                </div>
              </div>

              {/* Right guardrail column */}
              <aside className="lg:col-span-4 border border-[#2B3038] bg-[#191C21] p-4 space-y-3 text-[12px]">
                <div className="font-semibold text-[#ECEFF4]">Requirement honesty panel</div>
                {!opp.hasPostingText ? (
                  <p className="text-[#D97706] text-[11.5px]">
                    Posting text is missing for this role. Attach the posting in Jobs (#26) to see matched vs. unverified requirements.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1">
                      <div className="text-[11.5px] font-medium text-[#10B981]">
                        Verified matches ({opp.matchedSkills.length})
                      </div>
                      <div className="text-[11.5px] text-[#ECEFF4]/90">
                        {opp.matchedSkills.length > 0 ? opp.matchedSkills.join(' · ') : 'None'}
                      </div>
                    </div>
                    <div className="space-y-1 border-t border-[#2B3038] pt-2.5">
                      <div className="text-[11.5px] font-medium text-[#D97706]">
                        Gap — Not Added ({opp.missingRequirements.length})
                      </div>
                      <p className="text-[11px] text-[#7C8696]">
                        Never injected into tailored resume snapshots automatically.
                      </p>
                      <div className="text-[11.5px] text-[#A6AFBC]">
                        {opp.missingRequirements.length > 0 ? opp.missingRequirements.join(' · ') : 'None'}
                      </div>
                    </div>
                  </>
                )}
              </aside>
            </div>
          )}

          {/* STEP 2: COVER LETTER & REVISIONS */}
          {step === 'letter' && (
            <div className="space-y-4">
              <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-[12px]">
                    <span className="text-[#A6AFBC]">Tone:</span>
                    {(['direct', 'analytical', 'collaborative'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTone(t)}
                        className={`capitalize cursor-pointer ${
                          tone === t
                            ? 'text-[#ECEFF4] font-medium underline underline-offset-4'
                            : 'text-[#7C8696] hover:text-[#ECEFF4]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyLetter}
                      onClick={handleDraftLetter}
                      className={BTN_SECONDARY}
                    >
                      {busyLetter && <Loader2 className="w-3 h-3 animate-spin" />}
                      Draft Grounded Letter
                    </button>
                    <button
                      type="button"
                      disabled={!opening.trim()}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            formatCoverLetterRevisionText(currentLetterRevisionObj)
                          );
                          setCopiedLetter(true);
                          setTimeout(() => setCopiedLetter(false), 1800);
                          onFlash?.('success', 'Copied cover letter text.');
                        } catch {
                          onFlash?.('error', 'Clipboard unavailable.');
                        }
                      }}
                      className={BTN_SECONDARY}
                    >
                      {copiedLetter ? <Check className="w-3 h-3 text-[#10B981]" /> : <Copy className="w-3 h-3" />}
                      Copy
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={letterNotes}
                  onChange={(e) => setLetterNotes(e.target.value)}
                  placeholder="Optional user emphasis note (used when drafting; never fabricates experience)"
                  className={INPUT_CLS}
                />

                <div className="grid grid-cols-1 gap-2.5">
                  <input
                    type="text"
                    value={greeting}
                    onChange={(e) => {
                      setGreeting(e.target.value);
                      setLetterSource('user-edited');
                    }}
                    placeholder="Greeting"
                    className={INPUT_CLS}
                  />
                  <textarea
                    rows={3}
                    value={opening}
                    onChange={(e) => {
                      setOpening(e.target.value);
                      setLetterSource('user-edited');
                    }}
                    placeholder="Opening paragraph"
                    className={INPUT_CLS}
                  />
                  <textarea
                    rows={6}
                    value={bodyText}
                    onChange={(e) => {
                      setBodyText(e.target.value);
                      setLetterSource('user-edited');
                    }}
                    placeholder="Body paragraphs (separate paragraphs with a blank line)"
                    className={INPUT_CLS}
                  />
                  <textarea
                    rows={2}
                    value={closing}
                    onChange={(e) => {
                      setClosing(e.target.value);
                      setLetterSource('user-edited');
                    }}
                    placeholder="Closing paragraph"
                    className={INPUT_CLS}
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={signOff}
                      onChange={(e) => setSignOff(e.target.value)}
                      placeholder="Sign-off"
                      className={INPUT_CLS}
                    />
                    <input
                      type="text"
                      value={signatureName}
                      onChange={(e) => setSignatureName(e.target.value)}
                      placeholder="Signature name"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#7C8696]">
                    Source: {letterProvider} · Appending creates an immutable revision (prior revisions preserved).
                  </span>
                  <button
                    type="button"
                    disabled={!opening.trim()}
                    onClick={() =>
                      onQueueSaveCoverLetter({
                        id: existingLetter?.id,
                        title: `${opp.company} — ${opp.title} Cover Letter`,
                        company: opp.company,
                        roleTitle: opp.title,
                        opportunityId: opp.id,
                        applicationId: opp.linkedApplicationId,
                        status: existingLetter?.status || 'draft',
                        revision: {
                          tone,
                          greeting,
                          opening,
                          bodyParagraphs: bodyText
                            .split(/\n{2,}/)
                            .map((p) => p.trim())
                            .filter(Boolean),
                          closing,
                          signOff,
                          signatureName: signatureName || graph.identity.fullName || '',
                          rationale: `${tone} tone · ${selectedBulletIds.length} verified bullet citation(s)`,
                          citedBulletIds: [...selectedBulletIds],
                          source: letterSource,
                          providerLabel: letterProvider,
                        },
                      })
                    }
                    className={BTN_PRIMARY}
                  >
                    Queue new revision (v{(existingLetter?.revisions.length || 0) + 1})
                  </button>
                </div>
              </div>

              {/* Immutable revision history & diff */}
              {existingLetter && existingLetter.revisions.length > 0 && (
                <div className="space-y-3 border-t border-[#2B3038] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-medium text-[#ECEFF4]">
                      Saved revisions ({existingLetter.revisions.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      {existingLetter.revisions.map((r) => (
                        <button
                          key={r.revision}
                          type="button"
                          onClick={() => {
                            setTone(r.tone);
                            setGreeting(r.greeting);
                            setOpening(r.opening);
                            setBodyText(r.bodyParagraphs.join('\n\n'));
                            setClosing(r.closing);
                            setSignOff(r.signOff);
                            setSignatureName(r.signatureName);
                            onFlash?.('info', `Loaded rev v${r.revision} into editor.`);
                          }}
                          className="px-2 py-1 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] ds-mono text-[11px] text-[#ECEFF4] cursor-pointer"
                        >
                          v{r.revision} ({r.tone})
                        </button>
                      ))}
                    </div>
                  </div>

                  {existingLetter.revisions.length >= 2 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        <GitCompare className="w-3.5 h-3.5 text-[#7C8696]" />
                        <select
                          value={diffRevA}
                          onChange={(e) => setDiffRevA(Number(e.target.value))}
                          className="h-7 px-2 bg-[#141619] border border-[#2B3038] ds-mono text-[11.5px] text-[#ECEFF4]"
                        >
                          {existingLetter.revisions.map((r) => (
                            <option key={r.revision} value={r.revision}>
                              Base v{r.revision}
                            </option>
                          ))}
                        </select>
                        <span className="text-[#7C8696]">→</span>
                        <select
                          value={diffRevB}
                          onChange={(e) => setDiffRevB(Number(e.target.value))}
                          className="h-7 px-2 bg-[#141619] border border-[#2B3038] ds-mono text-[11.5px] text-[#ECEFF4]"
                        >
                          {existingLetter.revisions.map((r) => (
                            <option key={r.revision} value={r.revision}>
                              Target v{r.revision}
                            </option>
                          ))}
                        </select>
                      </div>
                      {letterDiff && letterDiff.entries.length > 0 ? (
                        <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21] text-[11.5px]">
                          {letterDiff.entries.map((e, i) => (
                            <div key={i} className="px-3 py-2 space-y-0.5">
                              <div className="text-[#ECEFF4] font-medium">
                                {e.section} · <span className="text-[#D97706]">{e.change}</span>
                              </div>
                              {e.before && <div className="text-[#7C8696]">− {e.before}</div>}
                              {e.after && <div className="text-[#ECEFF4]">+ {e.after}</div>}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11.5px] text-[#7C8696]">
                          Select two distinct revisions with text changes to view the diff.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: CHECKLIST, LINEAGE & EXPORT */}
          {step === 'package' && (
            <div className="space-y-4">
              {/* Status selector */}
              <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[#ECEFF4]">
                    Package lifecycle status
                  </span>
                  {manualSubmittedAt && (
                    <span className="ds-mono tabular-nums text-[11px] text-[#10B981]">
                      Submitted manually {formatShortDateTime(manualSubmittedAt)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PACKAGE_STATUSES.map((st) => {
                    const active = packageStatus === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setPackageStatus(st.id);
                          if (st.id === 'submitted-manually' && !manualSubmittedAt) {
                            setManualSubmittedAt(new Date().toISOString());
                          }
                        }}
                        className={`px-2.5 py-1.5 text-[12px] border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#22262C] border-[#60A5FA] text-[#ECEFF4] font-medium'
                            : 'bg-[#141619] border-[#2B3038] text-[#A6AFBC] hover:text-[#ECEFF4]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Preparation checklist */}
              <div className="border border-[#2B3038] bg-[#191C21]">
                <div className="px-4 py-2.5 border-b border-[#2B3038] bg-[#171A1F] text-[12px] font-medium text-[#ECEFF4]">
                  Pre-submission checklist ({completedChecks}/{checklist.length})
                </div>
                <div className="divide-y divide-[#2B3038]">
                  {checklist.map((item) => (
                    <label
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2 text-[12px] hover:bg-[#1F2329] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={(e) =>
                            setChecklist((prev) =>
                              prev.map((c) => (c.id === item.id ? { ...c, done: e.target.checked } : c))
                            )
                          }
                        />
                        <span className={item.done ? 'text-[#7C8696] line-through' : 'text-[#ECEFF4]'}>
                          {item.label}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#7C8696]">
                        {item.required ? 'required' : 'custom'}
                      </span>
                    </label>
                  ))}
                </div>
                <div className="p-3 border-t border-[#2B3038] flex items-center gap-2">
                  <input
                    type="text"
                    value={newCheckLabel}
                    onChange={(e) => setNewCheckLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newCheckLabel.trim()) {
                        setChecklist((prev) => [
                          ...prev,
                          { id: makeCoreId('chk'), label: newCheckLabel.trim(), done: false, required: false },
                        ]);
                        setNewCheckLabel('');
                      }
                    }}
                    placeholder="Add custom preparation check item…"
                    className={INPUT_CLS}
                  />
                  <button
                    type="button"
                    disabled={!newCheckLabel.trim()}
                    onClick={() => {
                      setChecklist((prev) => [
                        ...prev,
                        { id: makeCoreId('chk'), label: newCheckLabel.trim(), done: false, required: false },
                      ]);
                      setNewCheckLabel('');
                    }}
                    className={BTN_SECONDARY}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              </div>

              {/* Manual exports */}
              <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
                <div className="text-[12.5px] font-semibold text-[#ECEFF4]">
                  Manual-only exports
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!tailoredContent}
                    onClick={async () => {
                      if (!tailoredContent) return;
                      await downloadResumeContentDocx(tailoredContent, `${opp.company} ${opp.title} Resume`);
                      recordExport('resume-docx', `${slug}-resume.docx`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    <Download className="w-3 h-3" />
                    Resume DOCX
                  </button>
                  <button
                    type="button"
                    disabled={!tailoredContent}
                    onClick={() => {
                      if (!tailoredContent) return;
                      downloadResumeContentPdf(tailoredContent, `${opp.company} ${opp.title} Resume`);
                      recordExport('resume-pdf', `${slug}-resume.pdf`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    Resume PDF
                  </button>
                  <button
                    type="button"
                    disabled={!opening.trim()}
                    onClick={async () => {
                      await downloadCoverLetterDocx({
                        letter: existingLetter,
                        company: opp.company,
                        roleTitle: opp.title,
                        applicant: {
                          fullName: signatureName || graph.identity.fullName || '',
                          email: graph.identity.email || '',
                          phone: graph.identity.phone || '',
                          location: graph.identity.location || '',
                        },
                        revision: currentLetterRevisionObj,
                      });
                      recordExport('cover-letter-docx', `${slug}-cover-letter.docx`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    Cover Letter DOCX
                  </button>
                  <button
                    type="button"
                    disabled={!opening.trim()}
                    onClick={() => {
                      downloadCoverLetterPdf({
                        letter: existingLetter,
                        company: opp.company,
                        roleTitle: opp.title,
                        applicant: {
                          fullName: signatureName || graph.identity.fullName || '',
                          email: graph.identity.email || '',
                          phone: graph.identity.phone || '',
                          location: graph.identity.location || '',
                        },
                        revision: currentLetterRevisionObj,
                      });
                      recordExport('cover-letter-pdf', `${slug}-cover-letter.pdf`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    Cover Letter PDF
                  </button>
                  {existingLetter && (
                    <button
                      type="button"
                      onClick={() => {
                        downloadTextAsset(`${slug}-cover-letter`, 'md', renderCoverLetterMarkdown(existingLetter));
                        recordExport('package-markdown', `${slug}-cover-letter.md`);
                      }}
                      className={BTN_SECONDARY}
                    >
                      Cover Letter MD
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const pkg = buildCurrentPackage();
                      if (!pkg) return;
                      downloadTextAsset(`${slug}-package`, 'md', renderApplicationPackageMarkdown(pkg));
                      recordExport('package-markdown', `${slug}-package.md`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    Package Markdown
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pkg = buildCurrentPackage();
                      if (!pkg) return;
                      const json = renderApplicationPackageJson({
                        pkg,
                        resumeVersion: baseVersion,
                        coverLetter: existingLetter,
                      });
                      downloadTextAsset(`${slug}-package`, 'json', json);
                      recordExport('package-json', `${slug}-package.json`);
                    }}
                    className={BTN_SECONDARY}
                  >
                    Package JSON
                  </button>
                </div>

                {exportHistory.length > 0 && (
                  <div className="border-t border-[#2B3038] pt-2 text-[11px] text-[#7C8696] ds-mono tabular-nums space-y-0.5">
                    {exportHistory.slice(0, 5).map((ex, i) => (
                      <div key={i}>
                        {formatShortDateTime(ex.exportedAt)} · {ex.format} · {ex.label}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 8-node progression lineage */}
              <LineageStrip
                snapshot={snapshot}
                anchor={{
                  type: existingPkg ? 'package' : 'opportunity',
                  id: existingPkg ? existingPkg.id : opp.id,
                  company: opp.company,
                  roleTitle: opp.title,
                  title: `${opp.title} @ ${opp.company}`,
                }}
                onNavigateView={onNavigateView}
                onNavigateTab={onNavigateTab}
                onQueueLink={onQueueRecordLink}
                onQueueUnlink={onQueueRemoveRecordLink}
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const pkg = buildCurrentPackage();
                    if (pkg) onQueueSavePackage(pkg);
                  }}
                  className={BTN_PRIMARY}
                >
                  Queue manual-only package save
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
