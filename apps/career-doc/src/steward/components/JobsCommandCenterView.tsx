import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildManualJobImportRow,
  parseJsonJobImport,
  parsePastedJobPosting,
} from '../../core/intelligence/jobCommandCenter';
import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  DEFAULT_JOB_RANKING_WEIGHTS,
  type CoreSnapshot,
  type FollowUpBucket,
  type JobRankingWeights,
  type JobSearchPreferences,
  type ParsedJobImportRow,
  type RecordEntityType,
  type StewardViewId,
} from '../../core/types';
import { LineageStrip } from './LineageStrip';

type JobsSubView = 'opportunities' | 'duplicates' | 'followups';
type ImportMode = 'manual' | 'paste' | 'json';

export interface JobsCommandCenterViewProps {
  snapshot: CoreSnapshot;
  focusedItemId?: string;
  onQueueImportJobs: (rows: ParsedJobImportRow[]) => void;
  onQueueConsolidateJobs: () => void;
  onQueueEnrichOpportunity: (input: {
    opportunityId: string;
    title: string;
    company: string;
    location?: string;
    url?: string;
    description: string;
  }) => void;
  onQueueAssignRoute: (input: {
    jobId: string;
    title: string;
    company: string;
    routeId: string;
    routeName: string;
    source?: string;
  }) => void;
  onQueueSavePrefs: (prefs: JobSearchPreferences) => void;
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
  onOpenPrepForOpportunity: (opportunityId: string) => void;
  onOpenQualityForOpportunity: (opportunityId: string) => void;
  onNavigateView: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onFlash?: (kind: 'info' | 'success' | 'error', text: string) => void;
}

const INPUT_CLS =
  'w-full px-2.5 py-1.5 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] placeholder-[#626C7C] focus:outline-none focus:border-[#60A5FA]';
const BTN_SECONDARY =
  'inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';
const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';

const WEIGHT_LABELS: Array<{ key: keyof JobRankingWeights; label: string }> = [
  { key: 'skillOverlap', label: 'Verified skill overlap' },
  { key: 'evidenceDepth', label: 'Role bullet evidence depth' },
  { key: 'locationMatch', label: 'Location / remote alignment' },
  { key: 'careerRoute', label: 'Career Plan route link' },
  { key: 'interviewActivity', label: 'Interview session activity' },
  { key: 'packageProgress', label: 'Saved prep package' },
];

export const JobsCommandCenterView: React.FC<JobsCommandCenterViewProps> = ({
  snapshot,
  focusedItemId,
  onQueueImportJobs,
  onQueueConsolidateJobs,
  onQueueEnrichOpportunity,
  onQueueAssignRoute,
  onQueueSavePrefs,
  onQueueRecordLink,
  onQueueRemoveRecordLink,
  onOpenPrepForOpportunity,
  onOpenQualityForOpportunity,
  onNavigateView,
  onNavigateTab,
  onFlash,
}) => {
  const report = snapshot.jobReport;
  const opportunities = report?.rankedOpportunities || [];
  const existingRaw = snapshot.graph?.opportunities.unique || [];
  const statusIntel = report?.statusIntelligence;
  const routes = snapshot.careerRoutes;

  const [subView, setSubView] = useState<JobsSubView>('opportunities');
  const [selectedOppId, setSelectedOppId] = useState<string>(opportunities[0]?.id || '');
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'remote' | 'hybrid' | 'onsite' | 'unknown'>('all');
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('paste');
  const [showCriteria, setShowCriteria] = useState(false);

  // Import state
  const [manual, setManual] = useState({
    title: '',
    company: '',
    location: '',
    workMode: 'unknown' as 'remote' | 'hybrid' | 'onsite' | 'unknown',
    salaryText: '',
    url: '',
    status: 'Saved',
    description: '',
  });
  const [pasteText, setPasteText] = useState('');
  const [pasteTitleOverride, setPasteTitleOverride] = useState('');
  const [pasteCompanyOverride, setPasteCompanyOverride] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Criteria & follow-up thresholds editor state
  const [draftPrefs, setDraftPrefs] = useState<JobSearchPreferences>(snapshot.jobSearchPrefs);
  useEffect(() => {
    setDraftPrefs(snapshot.jobSearchPrefs);
  }, [snapshot.jobSearchPrefs]);

  // Inline posting enrichment
  const [enrichText, setEnrichText] = useState('');
  const [showEnrichBox, setShowEnrichBox] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState(routes[0]?.id || '');

  // Follow-ups state
  const [bucketFilter, setBucketFilter] = useState<'all' | FollowUpBucket>('all');
  const [expandedFollowUpId, setExpandedFollowUpId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (opportunities.length > 0 && !opportunities.some((o) => o.id === selectedOppId)) {
      setSelectedOppId(opportunities[0].id);
    }
  }, [opportunities, selectedOppId]);

  useEffect(() => {
    if (!focusedItemId) return;
    if (focusedItemId.startsWith('followup:')) {
      setSubView('followups');
    } else if (focusedItemId.startsWith('job:')) {
      const id = focusedItemId.slice(4);
      setSubView('opportunities');
      if (id) setSelectedOppId(id);
    }
  }, [focusedItemId]);

  const filteredOpps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return opportunities.filter((o) => {
      if (modeFilter !== 'all' && (o.workMode || 'unknown') !== modeFilter) return false;
      if (!q) return true;
      return `${o.title} ${o.company} ${o.location} ${o.status}`.toLowerCase().includes(q);
    });
  }, [opportunities, search, modeFilter]);

  const selectedOpp =
    opportunities.find((o) => o.id === selectedOppId) || filteredOpps[0] || null;

  useEffect(() => {
    setShowEnrichBox(false);
    setEnrichText(selectedOpp?.description || '');
    setSelectedRouteId(selectedOpp?.careerRouteId || routes[0]?.id || '');
  }, [selectedOpp?.id, selectedOpp?.careerRouteId, routes]);

  const parsedPastePreview = useMemo(() => {
    if (importMode !== 'paste' || !pasteText.trim()) return null;
    const row = parsePastedJobPosting(pasteText, existingRaw);
    return {
      ...row,
      title: pasteTitleOverride.trim() || row.title,
      company: pasteCompanyOverride.trim() || row.company,
    };
  }, [importMode, pasteText, pasteTitleOverride, pasteCompanyOverride, existingRaw]);

  const parsedJsonPreview = useMemo(() => {
    if (importMode !== 'json' || !jsonText.trim()) return null;
    return parseJsonJobImport(jsonText, existingRaw);
  }, [importMode, jsonText, existingRaw]);

  const handleQueueImport = () => {
    setImportError(null);
    if (importMode === 'manual') {
      const res = buildManualJobImportRow(manual, existingRaw);
      if (res.error || !res.row) {
        setImportError(res.error || 'Invalid entry.');
        return;
      }
      onQueueImportJobs([res.row]);
      setManual({
        title: '',
        company: '',
        location: '',
        workMode: 'unknown',
        salaryText: '',
        url: '',
        status: 'Saved',
        description: '',
      });
      setShowImport(false);
      return;
    }
    if (importMode === 'paste') {
      if (!parsedPastePreview || !parsedPastePreview.title || !parsedPastePreview.company) {
        setImportError('Provide both title and company (detected or overridden above) before queueing.');
        return;
      }
      onQueueImportJobs([parsedPastePreview]);
      setPasteText('');
      setPasteTitleOverride('');
      setPasteCompanyOverride('');
      setShowImport(false);
      return;
    }
    if (!parsedJsonPreview || parsedJsonPreview.validRows.length === 0) {
      setImportError(parsedJsonPreview?.errors[0] || 'No valid job rows found in JSON.');
      return;
    }
    onQueueImportJobs(parsedJsonPreview.validRows);
    setJsonText('');
    setShowImport(false);
  };

  const handleCopyTemplate = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
      onFlash?.('success', 'Copied manual follow-up template to clipboard.');
    } catch {
      onFlash?.('error', 'Clipboard write unavailable in this browser context.');
    }
  };

  const weightSum = Object.values(draftPrefs.weights).reduce((a, b) => a + b, 0);

  if (!report) {
    return (
      <div className="py-8 text-[12.5px] text-[#7C8696]">
        Run a Data Steward inspection to analyze saved jobs and tracked applications.
      </div>
    );
  }

  const followUpItems = (statusIntel?.items || []).filter(
    (item) => bucketFilter === 'all' || item.bucket === bucketFilter
  );

  const bucketTone = (bucket: FollowUpBucket) => {
    if (bucket === 'overdue') return 'text-[#EF4444]';
    if (bucket === 'due-soon') return 'text-[#D97706]';
    if (bucket === 'active') return 'text-[#10B981]';
    return 'text-[#7C8696]';
  };

  return (
    <div className="space-y-4">
      {/* Compact metrics strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 border border-[#2B3038] bg-[#191C21] divide-y md:divide-y-0 md:divide-x divide-[#2B3038]">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Unique roles</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {report.totalUniqueOpportunities}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">With posting text</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {report.withPostingTextCount}/{report.totalUniqueOpportunities}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Duplicates</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {report.duplicateEntryCount}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Follow-ups due</div>
          <div
            className={`ds-mono tabular-nums text-[15px] font-semibold ${
              (statusIntel?.overdueCount ?? 0) > 0 ? 'text-[#EF4444]' : 'text-[#ECEFF4]'
            }`}
          >
            {(statusIntel?.overdueCount ?? 0) + (statusIntel?.dueSoonCount ?? 0)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Cadence rule</div>
          <div className="ds-mono tabular-nums text-[13px] font-medium text-[#A6AFBC] pt-0.5">
            {snapshot.jobSearchPrefs.thresholds.initialFollowUpDays}d /{' '}
            {snapshot.jobSearchPrefs.thresholds.overdueFollowUpDays}d /{' '}
            {snapshot.jobSearchPrefs.thresholds.postInterviewDays}d
          </div>
        </div>
      </div>

      {/* Sub-tabs + utility triggers */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3038]">
        <div className="flex items-center gap-0.5 overflow-x-auto ds-scroll">
          {(
            [
              ['opportunities', 'Opportunities', report.totalUniqueOpportunities],
              ['duplicates', 'Duplicates', report.duplicateClusters.length],
              [
                'followups',
                'Follow-Ups',
                (statusIntel?.overdueCount ?? 0) + (statusIntel?.dueSoonCount ?? 0),
              ],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubView(id)}
              className={`px-3 py-2 text-[12px] whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer ${
                subView === id
                  ? 'border-[#60A5FA] text-[#ECEFF4] font-medium'
                  : 'border-transparent text-[#A6AFBC] hover:text-[#ECEFF4]'
              }`}
            >
              {label}
              <span className="ml-1.5 ds-mono tabular-nums text-[11px] text-[#7C8696]">
                {count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-1.5">
          <button
            type="button"
            onClick={() => {
              setShowCriteria((v) => !v);
              setShowImport(false);
            }}
            className={BTN_SECONDARY}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Criteria &amp; Cadence
          </button>
          <button
            type="button"
            onClick={() => {
              setShowImport((v) => !v);
              setShowCriteria(false);
              setImportError(null);
            }}
            className={BTN_PRIMARY}
          >
            <Plus className="w-3.5 h-3.5" />
            Import Job
          </button>
        </div>
      </div>

      {/* Collapsible Import Panel */}
      {showImport && (
        <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-[12px]">
              {(['paste', 'manual', 'json'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setImportMode(m);
                    setImportError(null);
                  }}
                  className={`pb-1 border-b cursor-pointer ${
                    importMode === m
                      ? 'border-[#60A5FA] text-[#ECEFF4] font-medium'
                      : 'border-transparent text-[#7C8696] hover:text-[#ECEFF4]'
                  }`}
                >
                  {m === 'paste' ? 'Paste Posting' : m === 'manual' ? 'Manual Entry' : 'JSON Import'}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#7C8696]">
              Missing details remain explicitly Unknown · zero web scraping or fabrication
            </span>
          </div>

          {importMode === 'paste' && (
            <div className="space-y-2.5">
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste real job posting text (include title, company, location, URL, and qualifications when available)…"
                className={INPUT_CLS}
              />
              {parsedPastePreview && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 border-t border-[#2B3038] pt-2.5">
                  <input
                    type="text"
                    value={pasteTitleOverride}
                    onChange={(e) => setPasteTitleOverride(e.target.value)}
                    placeholder={`Detected title: ${parsedPastePreview.title || '(required — enter title)'}`}
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    value={pasteCompanyOverride}
                    onChange={(e) => setPasteCompanyOverride(e.target.value)}
                    placeholder={`Detected company: ${parsedPastePreview.company || '(required — enter company)'}`}
                    className={INPUT_CLS}
                  />
                  <div className="md:col-span-2 text-[11.5px] text-[#A6AFBC] space-y-0.5">
                    <div>
                      Location: <span className="text-[#ECEFF4]">{parsedPastePreview.location}</span> · Work mode:{' '}
                      <span className="text-[#ECEFF4]">{parsedPastePreview.workMode}</span> · Salary:{' '}
                      <span className="text-[#ECEFF4]">{parsedPastePreview.salaryText || 'Unknown'}</span>
                    </div>
                    {parsedPastePreview.unknownFields.length > 0 && (
                      <div className="text-[#7C8696]">
                        Explicitly unknown: {parsedPastePreview.unknownFields.join(', ')}
                      </div>
                    )}
                    {parsedPastePreview.duplicateWarning && (
                      <div className="text-[#D97706]">{parsedPastePreview.duplicateWarning}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {importMode === 'manual' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={manual.title}
                onChange={(e) => setManual((p) => ({ ...p, title: e.target.value }))}
                placeholder="Job title *"
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={manual.company}
                onChange={(e) => setManual((p) => ({ ...p, company: e.target.value }))}
                placeholder="Company *"
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={manual.location}
                onChange={(e) => setManual((p) => ({ ...p, location: e.target.value }))}
                placeholder="Location (blank = Unknown)"
                className={INPUT_CLS}
              />
              <select
                value={manual.workMode}
                onChange={(e) =>
                  setManual((p) => ({ ...p, workMode: e.target.value as typeof p.workMode }))
                }
                className={INPUT_CLS}
              >
                <option value="unknown">Work mode: Unknown</option>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">On-site</option>
              </select>
              <input
                type="text"
                value={manual.salaryText}
                onChange={(e) => setManual((p) => ({ ...p, salaryText: e.target.value }))}
                placeholder="Literal salary range (optional)"
                className={INPUT_CLS}
              />
              <input
                type="url"
                value={manual.url}
                onChange={(e) => setManual((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://posting-url (optional)"
                className={INPUT_CLS}
              />
              <textarea
                rows={4}
                value={manual.description}
                onChange={(e) => setManual((p) => ({ ...p, description: e.target.value }))}
                placeholder="Paste literal job description / requirements (leave blank if unavailable)…"
                className={`${INPUT_CLS} md:col-span-3`}
              />
            </div>
          )}

          {importMode === 'json' && (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='[{"title":"Data Analyst","company":"Example Co","location":"Columbus, OH","url":"https://...","description":"..."}]'
                className={`${INPUT_CLS} ds-mono text-[11.5px]`}
              />
              {parsedJsonPreview && (
                <div className="text-[11.5px] space-y-0.5">
                  <div className="text-[#10B981]">
                    {parsedJsonPreview.validRows.length} valid row(s) parsed (max 50 per proposal)
                  </div>
                  {parsedJsonPreview.errors.slice(0, 4).map((err, i) => (
                    <div key={i} className="text-[#FCA5A5]">
                      {err}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {importError && <div className="text-[12px] text-[#FCA5A5]">{importError}</div>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowImport(false)} className={BTN_SECONDARY}>
              Cancel
            </button>
            <button type="button" onClick={handleQueueImport} className={BTN_PRIMARY}>
              Queue import for approval
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Criteria & Cadence Panel */}
      {showCriteria && (
        <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-semibold text-[#ECEFF4]">Ranking criteria weights</span>
                <span className="ds-mono tabular-nums text-[11px] text-[#7C8696]">
                  Raw sum: {weightSum} (normalized to 100)
                </span>
              </div>
              {WEIGHT_LABELS.map(({ key, label }) => (
                <label key={key} className="flex items-center justify-between gap-3 text-[12px]">
                  <span className="text-[#A6AFBC] flex-1">{label}</span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={draftPrefs.weights[key]}
                    onChange={(e) =>
                      setDraftPrefs((p) => ({
                        ...p,
                        weights: { ...p.weights, [key]: Number(e.target.value) },
                      }))
                    }
                    className="w-32"
                  />
                  <span className="ds-mono tabular-nums w-8 text-right text-[#ECEFF4]">
                    {draftPrefs.weights[key]}
                  </span>
                </label>
              ))}
            </div>

            <div className="space-y-2.5">
              <div className="text-[12.5px] font-semibold text-[#ECEFF4]">
                Follow-up recommendation thresholds
              </div>
              <p className="text-[11.5px] text-[#7C8696]">
                Applications without recorded activity dates always remain Date Unknown.
              </p>
              <label className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-[#A6AFBC]">Initial follow-up (days)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={draftPrefs.thresholds.initialFollowUpDays}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({
                      ...p,
                      thresholds: { ...p.thresholds, initialFollowUpDays: Number(e.target.value) || 7 },
                    }))
                  }
                  className="w-20 h-8 px-2 bg-[#141619] border border-[#2B3038] ds-mono tabular-nums text-[#ECEFF4]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-[#A6AFBC]">Overdue follow-up (days)</span>
                <input
                  type="number"
                  min={2}
                  max={180}
                  value={draftPrefs.thresholds.overdueFollowUpDays}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({
                      ...p,
                      thresholds: { ...p.thresholds, overdueFollowUpDays: Number(e.target.value) || 14 },
                    }))
                  }
                  className="w-20 h-8 px-2 bg-[#141619] border border-[#2B3038] ds-mono tabular-nums text-[#ECEFF4]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-[#A6AFBC]">Post-interview check-in (days)</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={draftPrefs.thresholds.postInterviewDays}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({
                      ...p,
                      thresholds: { ...p.thresholds, postInterviewDays: Number(e.target.value) || 3 },
                    }))
                  }
                  className="w-20 h-8 px-2 bg-[#141619] border border-[#2B3038] ds-mono tabular-nums text-[#ECEFF4]"
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#2B3038] pt-3">
            <button
              type="button"
              onClick={() =>
                setDraftPrefs({
                  schemaVersion: 1,
                  weights: { ...DEFAULT_JOB_RANKING_WEIGHTS },
                  thresholds: { ...DEFAULT_FOLLOW_UP_THRESHOLDS },
                  updatedAt: new Date().toISOString(),
                })
              }
              className={BTN_SECONDARY}
            >
              Reset defaults
            </button>
            <button
              type="button"
              onClick={() => {
                onQueueSavePrefs(draftPrefs);
                setShowCriteria(false);
              }}
              className={BTN_PRIMARY}
            >
              Queue preferences save
            </button>
          </div>
        </div>
      )}

      {/* 1. Opportunities table + Inspector */}
      {subView === 'opportunities' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by role, company, or location…"
              className="h-8 px-2.5 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] placeholder-[#626C7C] flex-1 min-w-[200px] max-w-[340px]"
            />
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
              className="h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
            >
              <option value="all">All work modes</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-site</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>

          {filteredOpps.length === 0 ? (
            <div className="border border-[#2B3038] bg-[#191C21] p-6 text-[12.5px] text-[#A6AFBC]">
              {opportunities.length === 0
                ? 'No saved jobs or tracked applications detected yet. Click Import Job above to paste a real posting, add one manually, or import JSON.'
                : 'No opportunities match the active filter.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-6 overflow-x-auto border border-[#2B3038] bg-[#191C21]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#2B3038] bg-[#171A1F] text-[11px] text-[#7C8696]">
                      <th className="py-2 px-2.5 font-medium">#</th>
                      <th className="py-2 px-2.5 font-medium">Role · Company</th>
                      <th className="py-2 px-2.5 font-medium">Match</th>
                      <th className="py-2 px-2.5 font-medium text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B3038]">
                    {filteredOpps.map((opp) => {
                      const active = selectedOpp?.id === opp.id;
                      return (
                        <tr
                          key={opp.id}
                          onClick={() => setSelectedOppId(opp.id)}
                          className={`cursor-pointer ${active ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'}`}
                        >
                          <td className="py-2 px-2.5 ds-mono tabular-nums text-[#7C8696]">
                            {opp.rankIndex}
                          </td>
                          <td className="py-2 px-2.5 min-w-0">
                            <div className="text-[#ECEFF4] font-medium truncate max-w-[230px]">
                              {opp.title}
                            </div>
                            <div className="text-[11px] text-[#7C8696] truncate max-w-[230px]">
                              {opp.company} · {opp.location} · {opp.workMode || 'unknown'}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-[11.5px] whitespace-nowrap">
                            {opp.compatibilityStatus === 'scored' ? (
                              <span className="ds-mono tabular-nums text-[#ECEFF4]">
                                {opp.matchedSkills.length}/{opp.extractedRequirements.length}
                              </span>
                            ) : (
                              <span className="text-[#7C8696]">No text</span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right ds-mono tabular-nums text-[#ECEFF4]">
                            {opp.rankScore}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Right-hand Opportunity Analysis Inspector */}
              {selectedOpp && (
                <div className="lg:col-span-6 border border-[#2B3038] bg-[#191C21] p-4 space-y-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-[14px] font-semibold text-[#ECEFF4]">
                          {selectedOpp.title}
                        </h3>
                        <div className="text-[12px] text-[#A6AFBC]">
                          {selectedOpp.company} · {selectedOpp.location} · {selectedOpp.workMode || 'unknown'}
                        </div>
                      </div>
                      <span className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
                        {selectedOpp.rankScore}/100
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[#7C8696]">
                      Status: {selectedOpp.status} · Salary: {selectedOpp.salaryText || 'Unknown'} · Source:{' '}
                      {selectedOpp.sourceKeys.join(', ')}
                    </div>
                  </div>

                  {/* Compatibility breakdown */}
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-medium text-[#ECEFF4]">
                      Explainable compatibility breakdown
                    </div>
                    {selectedOpp.compatibilityStatus === 'unavailable-no-posting-text' && (
                      <div className="text-[11.5px] text-[#D97706]">
                        Unavailable — posting text missing. Skill overlap and bullet depth receive 0 points until real posting text is attached.
                      </div>
                    )}
                    <div className="divide-y divide-[#2B3038] border-t border-b border-[#2B3038] text-[11.5px]">
                      {(selectedOpp.compatibilityBreakdown || []).map((f) => (
                        <div key={f.key} className="py-1.5 flex items-baseline justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-[#ECEFF4]">{f.label}</span>
                            <div className="text-[11px] text-[#7C8696]">{f.detail}</div>
                          </div>
                          <span className="ds-mono tabular-nums text-[#ECEFF4] shrink-0">
                            {f.available ? `${f.earned}/${f.weight}` : `—/${f.weight}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Required vs preferred signals */}
                  {selectedOpp.hasPostingText && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px]">
                      <div className="space-y-1">
                        <div className="font-medium text-[#10B981]">
                          Matched verified skills ({selectedOpp.matchedSkills.length})
                        </div>
                        <div className="text-[#ECEFF4]/90">
                          {selectedOpp.matchedSkills.length > 0
                            ? selectedOpp.matchedSkills.join(' · ')
                            : 'None detected in profile'}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="font-medium text-[#D97706]">
                          Missing / unverified ({selectedOpp.missingRequirements.length})
                        </div>
                        <div className="text-[#A6AFBC]">
                          {selectedOpp.missingRequirements.length > 0
                            ? selectedOpp.missingRequirements.join(' · ')
                            : 'None'}
                        </div>
                      </div>
                      {(selectedOpp.preferredSignals?.length || 0) > 0 && (
                        <div className="sm:col-span-2 text-[#7C8696]">
                          Preferred signals: {selectedOpp.preferredSignals!.join(' · ')}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline enrich posting text */}
                  <div className="space-y-2 border-t border-[#2B3038] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowEnrichBox((v) => !v)}
                        className="text-[12px] text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        {showEnrichBox
                          ? 'Hide posting text editor'
                          : selectedOpp.hasPostingText
                          ? 'Update saved posting text'
                          : 'Attach / paste missing posting text'}
                      </button>

                      {routes.length > 0 && (
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            value={selectedRouteId}
                            onChange={(e) => setSelectedRouteId(e.target.value)}
                            className="h-7 px-2 bg-[#141619] border border-[#2B3038] text-[11.5px] text-[#ECEFF4] max-w-[160px]"
                          >
                            {routes.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const route = routes.find((r) => r.id === selectedRouteId);
                              if (!route) return;
                              onQueueAssignRoute({
                                jobId: selectedOpp.id,
                                title: selectedOpp.title,
                                company: selectedOpp.company,
                                routeId: route.id,
                                routeName: route.name,
                                source: selectedOpp.sourceKeys[0],
                              });
                            }}
                            className="h-7 px-2 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[11.5px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                          >
                            Assign route
                          </button>
                        </div>
                      )}
                    </div>

                    {showEnrichBox && (
                      <div className="space-y-2">
                        <textarea
                          rows={4}
                          value={enrichText}
                          onChange={(e) => setEnrichText(e.target.value)}
                          placeholder="Paste at least 20 characters of literal employer posting text…"
                          className={INPUT_CLS}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowEnrichBox(false)}
                            className={BTN_SECONDARY}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={enrichText.trim().length < 20}
                            onClick={() => {
                              onQueueEnrichOpportunity({
                                opportunityId: selectedOpp.id,
                                title: selectedOpp.title,
                                company: selectedOpp.company,
                                location: selectedOpp.location,
                                url: selectedOpp.url,
                                description: enrichText.trim(),
                              });
                              setShowEnrichBox(false);
                            }}
                            className={BTN_PRIMARY}
                          >
                            Queue text attachment
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Cross-workspace 8-node progression */}
                  <LineageStrip
                    compact
                    snapshot={snapshot}
                    anchor={{
                      type: 'opportunity',
                      id: selectedOpp.id,
                      company: selectedOpp.company,
                      roleTitle: selectedOpp.title,
                      title: `${selectedOpp.title} @ ${selectedOpp.company}`,
                    }}
                    onNavigateView={onNavigateView}
                    onNavigateTab={onNavigateTab}
                    onQueueLink={onQueueRecordLink}
                    onQueueUnlink={onQueueRemoveRecordLink}
                  />

                  {/* Handoff actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPrepForOpportunity(selectedOpp.id)}
                      className={BTN_PRIMARY}
                    >
                      Prepare Application (#04)
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenQualityForOpportunity(selectedOpp.id)}
                      className={BTN_SECONDARY}
                    >
                      Check Resume Quality (#42)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Duplicate Clusters */}
      {subView === 'duplicates' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-[#7C8696]">
              Detected across primary and legacy saved-job keys ({report.fragmentedKeyCount} source key(s) present).
            </p>
            <button
              type="button"
              disabled={report.duplicateEntryCount === 0}
              onClick={onQueueConsolidateJobs}
              className={BTN_SECONDARY}
            >
              Queue deduplication proposal
            </button>
          </div>
          {report.duplicateClusters.length === 0 ? (
            <div className="border border-[#2B3038] bg-[#191C21] p-5 text-[12.5px] text-[#10B981]">
              Zero duplicate saved job postings detected.
            </div>
          ) : (
            <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21]">
              {report.duplicateClusters.map((c) => (
                <div key={c.dedupeKey} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <div>
                    <span className="text-[#ECEFF4] font-medium">{c.title}</span>{' '}
                    <span className="text-[#A6AFBC]">— {c.company}</span>
                  </div>
                  <div className="ds-mono tabular-nums text-[11.5px] text-[#7C8696]">
                    {c.occurrences} entries · {c.sourceKeys.join(', ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Applications Rail Follow-Up Intelligence */}
      {subView === 'followups' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-3">
              {(
                [
                  ['all', 'All', statusIntel?.totalTracked ?? 0],
                  ['overdue', 'Overdue', statusIntel?.overdueCount ?? 0],
                  ['due-soon', 'Due Soon', statusIntel?.dueSoonCount ?? 0],
                  ['date-unknown', 'Date Unknown', statusIntel?.dateUnknownCount ?? 0],
                  ['active', 'Active', statusIntel?.activeCount ?? 0],
                  ['closed', 'Closed', statusIntel?.closedCount ?? 0],
                ] as const
              ).map(([b, label, count]) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBucketFilter(b)}
                  className={`cursor-pointer ${
                    bucketFilter === b
                      ? 'text-[#ECEFF4] font-medium underline underline-offset-4'
                      : 'text-[#7C8696] hover:text-[#ECEFF4]'
                  }`}
                >
                  {label}{' '}
                  <span className="ds-mono tabular-nums text-[11px]">{count}</span>
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#7C8696]">
              Read-only over Applications Rail · manual outreach templates only
            </span>
          </div>

          {followUpItems.length === 0 ? (
            <div className="border border-[#2B3038] bg-[#191C21] p-5 text-[12.5px] text-[#7C8696]">
              No tracked applications fall into this follow-up bucket.
            </div>
          ) : (
            <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21]">
              {followUpItems.map((item) => {
                const expanded = expandedFollowUpId === item.applicationId;
                return (
                  <div key={item.applicationId} className="px-4 py-3 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
                      <div>
                        <span className="font-medium text-[#ECEFF4]">{item.role}</span>{' '}
                        <span className="text-[#A6AFBC]">— {item.company}</span>
                        <span className="text-[11.5px] text-[#7C8696] ml-2">
                          {item.status}
                          {item.hasSavedPackage ? ' · package saved' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11.5px]">
                        <span className="ds-mono tabular-nums text-[#7C8696]">
                          {item.referenceDate
                            ? `${item.daysSinceActivity}d since ${item.referenceDateLabel.toLowerCase()} (${item.referenceDate})`
                            : 'Activity date unknown'}
                        </span>
                        <span className={`font-medium ${bucketTone(item.bucket)}`}>
                          {item.bucket}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="text-[#A6AFBC]">{item.recommendation}</span>
                      {item.bucket !== 'closed' && (
                        <div className="inline-flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedFollowUpId(expanded ? null : item.applicationId)
                            }
                            className="text-[11.5px] text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            {expanded ? 'Hide template' : 'Preview template'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyTemplate(item.applicationId, item.manualDraftTemplate)
                            }
                            className="inline-flex items-center gap-1 text-[11.5px] text-[#ECEFF4] hover:text-[#60A5FA] cursor-pointer"
                          >
                            {copiedId === item.applicationId ? (
                              <Check className="w-3 h-3 text-[#10B981]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            Copy template
                          </button>
                        </div>
                      )}
                    </div>
                    {expanded && (
                      <pre className="p-3 bg-[#141619] border border-[#2B3038] text-[11.5px] text-[#ECEFF4]/90 whitespace-pre-wrap font-sans">
                        {item.manualDraftTemplate}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
