import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Check,
  Download,
  GitCompare,
  Link2,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { deriveDefaultSyncSelections } from '../../core/intelligence/dataSteward';
import {
  analyzeResumeQuality,
  buildResumeContentFromGraph,
  diffResumeVersions,
  renderInteractiveProfileHtml,
  renderResumeVersionMarkdown,
} from '../../core/intelligence/identityVersioning';
import {
  downloadResumeContentDocx,
  downloadResumeContentPdf,
  downloadResumeVersionDocx,
  downloadResumeVersionPdf,
  downloadTextAsset,
} from '../../core/shared/documentExportAdapter';
import type {
  CanonicalIdentityPatch,
  CoreSnapshot,
  EvidenceSourceKind,
  EvidenceTargetKind,
  FieldSelectionMap,
  ResumeVersionContent,
  ResumeVersionRecord,
  ResumeVersionStatus,
  SyncFieldChoice,
} from '../../core/types';
import { formatShortDateTime } from '../format';

type IdentitySubView = 'structured' | 'versions' | 'evidence' | 'quality' | 'profile';

export interface IdentityChallengeViewProps {
  snapshot: CoreSnapshot;
  focusedItemId?: string;
  initialQualityOppId?: string;
  onQueueSyncProposal: (
    target: 'legacy-mirror' | 'compiled-profile',
    selections?: FieldSelectionMap
  ) => void;
  onQueueUpdateIdentity: (patch: CanonicalIdentityPatch) => void;
  onQueueSaveResumeVersion: (input: {
    label: string;
    sourceResumeId: string;
    sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
    targetRole: string;
    targetOpportunityId?: string;
    parentVersionId?: string;
    notes?: string;
    content: ResumeVersionContent;
    alsoCreateCareerDocDraft?: boolean;
  }) => void;
  onQueueUpdateVersionStatus: (versionId: string, status: ResumeVersionStatus) => void;
  onQueueSaveEvidenceLink: (input: {
    fromKind: EvidenceSourceKind;
    fromId: string;
    fromLabel: string;
    toKind: EvidenceTargetKind;
    toId: string;
    toLabel: string;
    toRef: string;
    note?: string;
  }) => void;
  onQueueRemoveEvidenceLink: (linkId: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onFlash?: (kind: 'info' | 'success' | 'error', text: string) => void;
}

const INPUT_CLS =
  'w-full px-2.5 py-1.5 bg-[#141619] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#626C7C] focus:outline-none focus:border-[#60A5FA]';
const BTN_SECONDARY =
  'inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';
const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40';

export const IdentityChallengeView: React.FC<IdentityChallengeViewProps> = ({
  snapshot,
  focusedItemId,
  initialQualityOppId,
  onQueueSyncProposal,
  onQueueUpdateIdentity,
  onQueueSaveResumeVersion,
  onQueueUpdateVersionStatus,
  onQueueSaveEvidenceLink,
  onQueueRemoveEvidenceLink,
  onNavigateTab,
  onFlash,
}) => {
  const [view, setView] = useState<IdentitySubView>('structured');
  const graph = snapshot.graph;
  const report = snapshot.identityReport;
  const versions = snapshot.resumeVersions;
  const evidenceLinks = snapshot.evidenceLinks;
  const opportunities = snapshot.jobReport?.rankedOpportunities || [];

  useEffect(() => {
    if (initialQualityOppId) {
      setQualityOppId(initialQualityOppId);
      setView('quality');
    }
  }, [initialQualityOppId]);

  useEffect(() => {
    if (!focusedItemId) return;
    if (focusedItemId.startsWith('rver:')) {
      const id = focusedItemId.slice(5);
      setView('versions');
      if (id) setSelectedVersionId(id);
    } else if (focusedItemId.startsWith('evl:')) {
      setView('evidence');
    } else if (focusedItemId === 'tab:identity:quality') {
      setView('quality');
    } else if (focusedItemId === 'tab:identity:profile') {
      setView('profile');
    }
  }, [focusedItemId]);

  // --- Structured Identity editor ---
  const [form, setForm] = useState<Required<CanonicalIdentityPatch>>({
    fullName: graph?.identity.fullName || '',
    headline: graph?.identity.headline || '',
    location: graph?.identity.location || '',
    email: graph?.identity.email || '',
    phone: graph?.identity.phone || '',
    bio: graph?.identity.bio || '',
  });
  useEffect(() => {
    if (!graph) return;
    setForm({
      fullName: graph.identity.fullName || '',
      headline: graph.identity.headline || '',
      location: graph.identity.location || '',
      email: graph.identity.email || '',
      phone: graph.identity.phone || '',
      bio: graph.identity.bio || '',
    });
  }, [
    graph?.identity.fullName,
    graph?.identity.headline,
    graph?.identity.location,
    graph?.identity.email,
    graph?.identity.phone,
    graph?.identity.bio,
  ]);

  const pendingFieldDiffs = useMemo(() => {
    if (!graph) return [];
    const pairs: Array<[keyof CanonicalIdentityPatch, string, string]> = [
      ['fullName', 'Full name', graph.identity.fullName || ''],
      ['headline', 'Headline / target title', graph.identity.headline || ''],
      ['location', 'Location', graph.identity.location || ''],
      ['email', 'Email', graph.identity.email || ''],
      ['phone', 'Phone', graph.identity.phone || ''],
      ['bio', 'Summary / bio', graph.identity.bio || ''],
    ];
    return pairs
      .filter(([key, , cur]) => form[key].trim() !== cur.trim())
      .map(([key, label, cur]) => ({ key, label, before: cur || '(empty)', after: form[key].trim() || '(empty)' }));
  }, [form, graph]);

  // --- Phase 2 preserved canonical-vs-legacy field override controls ---
  const legacyFields = graph?.syncComparison.legacyFields || [];
  const defaultSelections = useMemo(
    () => deriveDefaultSyncSelections(legacyFields),
    [legacyFields]
  );
  const [fieldOverrides, setFieldOverrides] = useState<FieldSelectionMap>(defaultSelections);
  useEffect(() => {
    setFieldOverrides((prev) => ({ ...defaultSelections, ...prev }));
  }, [defaultSelections]);

  // --- Resume Versions state ---
  const [snapLabel, setSnapLabel] = useState('');
  const [snapTargetRole, setSnapTargetRole] = useState('');
  const [snapNotes, setSnapNotes] = useState('');
  const [selectedVersionId, setSelectedVersionId] = useState<string>(versions[0]?.id || '');
  const [compareBaseId, setCompareBaseId] = useState<string>(versions[1]?.id || versions[0]?.id || '');
  const [compareTargetId, setCompareTargetId] = useState<string>(versions[0]?.id || '');
  const [alsoCopyCareerDoc, setAlsoCopyCareerDoc] = useState(false);

  useEffect(() => {
    if (versions.length > 0 && !versions.some((v) => v.id === selectedVersionId)) {
      setSelectedVersionId(versions[0].id);
    }
    if (versions.length > 0 && !versions.some((v) => v.id === compareTargetId)) {
      setCompareTargetId(versions[0].id);
    }
    if (versions.length > 1 && !versions.some((v) => v.id === compareBaseId)) {
      setCompareBaseId(versions[1].id);
    } else if (versions.length === 1 && compareBaseId !== versions[0].id) {
      setCompareBaseId(versions[0].id);
    }
  }, [versions, selectedVersionId, compareBaseId, compareTargetId]);

  const selectedVersion = versions.find((v) => v.id === selectedVersionId) || versions[0] || null;
  const activeDiff = useMemo(() => {
    const base = versions.find((v) => v.id === compareBaseId);
    const target = versions.find((v) => v.id === compareTargetId);
    if (!base || !target || base.id === target.id) return null;
    return diffResumeVersions(base, target);
  }, [versions, compareBaseId, compareTargetId]);

  const handleCaptureSnapshot = () => {
    if (!graph) return;
    const content = buildResumeContentFromGraph(graph);
    const label =
      snapLabel.trim() ||
      `Master Snapshot ${new Date().toISOString().slice(0, 10)}`;
    onQueueSaveResumeVersion({
      label,
      sourceResumeId: graph.resumes.items[0]?.id || 'canonical-profile',
      sourceWorkspace: 'readiness-hub',
      targetRole: snapTargetRole.trim() || graph.identity.headline || 'General',
      notes: snapNotes.trim(),
      content,
    });
    setSnapLabel('');
    setSnapNotes('');
  };

  const handleRestoreDraft = (ver: ResumeVersionRecord) => {
    onQueueSaveResumeVersion({
      label: `${ver.label} (Restored Draft)`,
      sourceResumeId: ver.sourceResumeId,
      sourceWorkspace: 'readiness-hub',
      targetRole: ver.targetRole,
      targetOpportunityId: ver.targetOpportunityId,
      parentVersionId: ver.id,
      notes: `Non-destructive draft restored from v${ver.versionNumber} (${ver.checksum}).`,
      content: JSON.parse(JSON.stringify(ver.content)) as ResumeVersionContent,
      alsoCreateCareerDocDraft: alsoCopyCareerDoc,
    });
  };

  // --- Evidence Map state ---
  const [fromKind, setFromKind] = useState<EvidenceSourceKind>('skill');
  const [fromId, setFromId] = useState('');
  const [fromCustomLabel, setFromCustomLabel] = useState('');
  const [toKind, setToKind] = useState<EvidenceTargetKind>('portfolio');
  const [toId, setToId] = useState('');
  const [toCustomLabel, setToCustomLabel] = useState('');
  const [toRef, setToRef] = useState('');
  const [evNote, setEvNote] = useState('');

  const sourceChoices = useMemo(() => {
    if (!graph) return [];
    if (fromKind === 'skill') {
      return graph.skills.items.map((s) => ({ id: s.normalized, label: s.name }));
    }
    if (fromKind === 'resume-version') {
      return versions.map((v) => ({ id: v.id, label: `${v.label} (v${v.versionNumber})` }));
    }
    const bullets: Array<{ id: string; label: string }> = [];
    for (const r of graph.employment.canonicalRoles) {
      r.bullets.forEach((b, idx) => {
        bullets.push({
          id: `${r.id}:${idx}`,
          label: `${r.title}: ${b.slice(0, 72)}${b.length > 72 ? '…' : ''}`,
        });
      });
    }
    return bullets;
  }, [fromKind, graph, versions]);

  const targetChoices = useMemo(() => {
    if (!graph) return [];
    if (toKind === 'portfolio' || toKind === 'project') {
      return graph.resumes.portfolioItems.map((p) => ({
        id: p.id,
        label: p.title,
        ref: p.url || p.id,
      }));
    }
    if (toKind === 'resume-doc') {
      return graph.resumes.items.map((r) => ({
        id: r.id,
        label: r.title,
        ref: `career-doc:${r.id}`,
      }));
    }
    if (toKind === 'career-plan-node') {
      return snapshot.careerRoutes.map((r) => ({
        id: r.id,
        label: r.name,
        ref: `career-plan:${r.id}`,
      }));
    }
    return [];
  }, [toKind, graph, snapshot.careerRoutes]);

  const handleQueueEvidence = () => {
    const pickedFrom = sourceChoices.find((c) => c.id === fromId);
    const pickedTo = targetChoices.find((c) => c.id === toId);
    const fLabel = (pickedFrom?.label || fromCustomLabel).trim();
    const tLabel = (pickedTo?.label || toCustomLabel).trim();
    if (!fLabel || !tLabel) {
      onFlash?.('error', 'Select or enter both a claim and an evidence artifact.');
      return;
    }
    onQueueSaveEvidenceLink({
      fromKind,
      fromId: pickedFrom?.id || fLabel.toLowerCase().replace(/\s+/g, '-'),
      fromLabel: fLabel,
      toKind,
      toId: pickedTo?.id || tLabel.toLowerCase().replace(/\s+/g, '-'),
      toLabel: tLabel,
      toRef: (toRef || pickedTo?.ref || '').trim(),
      note: evNote.trim(),
    });
    setEvNote('');
    setFromCustomLabel('');
    setToCustomLabel('');
    setToRef('');
  };

  // --- Quality Review state ---
  const [qualityOppId, setQualityOppId] = useState<string>(initialQualityOppId || '');
  const qualityTargetOpp = opportunities.find((o) => o.id === qualityOppId) || null;
  const qualityReport = useMemo(() => {
    if (!graph || !report) return null;
    if (!qualityTargetOpp && report.qualityReport) return report.qualityReport;
    const evidencedCount = report.qualificationMapping.filter(
      (q) => q.evidencedInResumeOrPortfolio
    ).length;
    return analyzeResumeQuality(
      graph,
      report.timelineIssues,
      evidenceLinks,
      evidencedCount,
      qualityTargetOpp
    );
  }, [graph, report, evidenceLinks, qualityTargetOpp]);

  // --- Interactive Profile state ---
  const [profileSourceId, setProfileSourceId] = useState<string>('canonical');
  const [profileSkillFilter, setProfileSkillFilter] = useState<string>('');
  const [profileSearch, setProfileSearch] = useState<string>('');

  const profileContent: ResumeVersionContent | null = useMemo(() => {
    if (profileSourceId !== 'canonical') {
      const ver = versions.find((v) => v.id === profileSourceId);
      if (ver) return ver.content;
    }
    return graph ? buildResumeContentFromGraph(graph) : null;
  }, [profileSourceId, versions, graph]);

  const filteredRoles = useMemo(() => {
    if (!profileContent) return [];
    const term = (profileSkillFilter || profileSearch).trim().toLowerCase();
    if (!term) return profileContent.roles;
    return profileContent.roles.filter((r) =>
      `${r.title} ${r.company} ${r.bullets.join(' ')}`.toLowerCase().includes(term)
    );
  }, [profileContent, profileSkillFilter, profileSearch]);

  const runDocxExport = async (fn: () => Promise<void>, label: string) => {
    try {
      await fn();
      onFlash?.('success', `Exported ${label}.`);
    } catch {
      onFlash?.('error', `Could not export ${label}.`);
    }
  };

  if (!graph || !report) {
    return (
      <div className="py-8 text-[12.5px] text-[#7C8696]">
        Run a Data Steward inspection to inspect canonical identity records.
      </div>
    );
  }

  const subTabs: Array<{ id: IdentitySubView; label: string; count?: number }> = [
    { id: 'structured', label: 'Structured Identity' },
    { id: 'versions', label: 'Resume Versions', count: versions.length },
    { id: 'evidence', label: 'Evidence Map', count: evidenceLinks.length },
    { id: 'quality', label: 'Quality Review', count: qualityReport?.issues.length },
    { id: 'profile', label: 'Interactive Profile' },
  ];

  const baseFileSlug = (profileContent?.fullName || 'professional-profile')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

  return (
    <div className="space-y-4">
      {/* Compact single-row KPI summary separated by hairline borders */}
      <div className="grid grid-cols-2 md:grid-cols-5 border border-[#2B3038] bg-[#191C21] divide-y md:divide-y-0 md:divide-x divide-[#2B3038]">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Core fields</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {report.identityCompleteness.filled}/{report.identityCompleteness.total}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Documented roles</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {report.rolesWithBullets}/{report.roleCount}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Version snapshots</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {versions.length}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Evidence links</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {evidenceLinks.length}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#7C8696]">Quality checks</div>
          <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
            {qualityReport ? `${qualityReport.passedChecks}/${qualityReport.totalChecks}` : '—'}
          </div>
        </div>
      </div>

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B3038]">
        <div className="flex items-center gap-0.5 overflow-x-auto ds-scroll">
          {subTabs.map((t) => {
            const active = view === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id)}
                className={`px-3 py-2 text-[12px] whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer ${
                  active
                    ? 'border-[#60A5FA] text-[#ECEFF4] font-medium'
                    : 'border-transparent text-[#A6AFBC] hover:text-[#ECEFF4]'
                }`}
              >
                {t.label}
                {typeof t.count === 'number' && (
                  <span className="ml-1.5 ds-mono tabular-nums text-[11px] text-[#7C8696]">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('profile')}
            className="inline-flex items-center gap-1 py-1.5 text-[11.5px] text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
          >
            Open Profile / Career Doc
            <ArrowUpRight className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* 1. Structured Identity & Canonical Sync */}
      {view === 'structured' && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-[13.5px] font-semibold text-[#ECEFF4]">
                  Canonical master identity
                </h3>
                <p className="text-[12px] text-[#7C8696]">
                  Single authority key: career_engine_canonical_profile_v1 · edits queue an approval proposal with rollback capture.
                </p>
              </div>
              <span
                className={`text-[12px] ${
                  report.readinessStatus === 'ready-for-tailoring'
                    ? 'text-[#10B981]'
                    : report.readinessStatus === 'needs-attention'
                    ? 'text-[#D97706]'
                    : 'text-[#A6AFBC]'
                }`}
              >
                {report.readinessStatus.replace(/-/g, ' ')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#191C21] border border-[#2B3038] p-4">
              <label className="space-y-1">
                <span className="block text-[11.5px] text-[#A6AFBC]">Full name</span>
                <input
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                  placeholder="Enter full name"
                  className={INPUT_CLS}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11.5px] text-[#A6AFBC]">Headline / target title</span>
                <input
                  type="text"
                  value={form.headline}
                  onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
                  placeholder="Enter target headline"
                  className={INPUT_CLS}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11.5px] text-[#A6AFBC]">Location</span>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                  placeholder="City, State"
                  className={INPUT_CLS}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11.5px] text-[#A6AFBC]">Email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="name@example.com"
                  className={INPUT_CLS}
                />
              </label>
              <label className="space-y-1 md:col-span-2">
                <span className="block text-[11.5px] text-[#A6AFBC]">Phone</span>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="Optional contact phone"
                  className={INPUT_CLS}
                />
              </label>
              <label className="space-y-1 md:col-span-2">
                <span className="block text-[11.5px] text-[#A6AFBC]">Professional summary / bio</span>
                <textarea
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
                  placeholder="Concise grounded summary of verified background"
                  className={INPUT_CLS}
                />
              </label>

              {pendingFieldDiffs.length > 0 && (
                <div className="md:col-span-2 border-t border-[#2B3038] pt-3 space-y-1.5">
                  <div className="text-[11.5px] font-medium text-[#ECEFF4]">
                    Pending edits ({pendingFieldDiffs.length})
                  </div>
                  {pendingFieldDiffs.map((d) => (
                    <div key={d.key} className="text-[11.5px] text-[#A6AFBC]">
                      <span className="text-[#ECEFF4]">{d.label}:</span>{' '}
                      <span className="text-[#7C8696] line-through">{d.before}</span>{' '}
                      → <span className="text-[#10B981]">{d.after}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11.5px] text-[#7C8696]">
                  Roles and employment dates remain edited in Profile to avoid duplicate records.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pendingFieldDiffs.length === 0}
                    onClick={() =>
                      setForm({
                        fullName: graph.identity.fullName || '',
                        headline: graph.identity.headline || '',
                        location: graph.identity.location || '',
                        email: graph.identity.email || '',
                        phone: graph.identity.phone || '',
                        bio: graph.identity.bio || '',
                      })
                    }
                    className={BTN_SECONDARY}
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    disabled={pendingFieldDiffs.length === 0}
                    onClick={() => {
                      const patch: CanonicalIdentityPatch = {};
                      for (const d of pendingFieldDiffs) {
                        patch[d.key] = form[d.key].trim();
                      }
                      onQueueUpdateIdentity(patch);
                    }}
                    className={BTN_PRIMARY}
                  >
                    Queue identity update ({pendingFieldDiffs.length})
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Preserved P2-01 Canonical-vs-Legacy mirror sync table */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13.5px] font-semibold text-[#ECEFF4]">
                  Canonical vs. legacy mirror sync
                </h3>
                <p className="text-[12px] text-[#7C8696]">
                  {report.syncSummary.legacyDriftCount} legacy field(s) differ ·{' '}
                  {report.syncSummary.compiledDriftCount} compiled context field(s) outdated
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onQueueSyncProposal('compiled-profile')}
                  className={BTN_SECONDARY}
                >
                  Queue compiled refresh
                </button>
                <button
                  type="button"
                  onClick={() => onQueueSyncProposal('legacy-mirror', fieldOverrides)}
                  className={BTN_SECONDARY}
                >
                  Queue legacy mirror sync
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#2B3038] bg-[#191C21]">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#2B3038] bg-[#171A1F] text-[11px] text-[#7C8696]">
                    <th className="py-2 px-3 font-medium">Field</th>
                    <th className="py-2 px-3 font-medium">Canonical</th>
                    <th className="py-2 px-3 font-medium">Legacy mirror</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium">Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3038]">
                  {legacyFields.map((row) => {
                    const choice: SyncFieldChoice =
                      fieldOverrides[row.fieldKey] || row.recommendedChoice;
                    return (
                      <tr key={row.fieldKey} className="hover:bg-[#1F2329]">
                        <td className="py-2 px-3 text-[#ECEFF4] whitespace-nowrap">{row.label}</td>
                        <td className="py-2 px-3 text-[#A6AFBC] max-w-[220px] truncate" title={row.canonicalPreview}>
                          {row.canonicalPreview}
                        </td>
                        <td className="py-2 px-3 text-[#7C8696] max-w-[220px] truncate" title={row.targetPreview}>
                          {row.targetPreview}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={
                              row.status === 'aligned'
                                ? 'text-[#10B981]'
                                : row.requiredForSafety
                                ? 'text-[#EF4444]'
                                : 'text-[#D97706]'
                            }
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#A6AFBC]">
                            <input
                              type="checkbox"
                              disabled={row.requiredForSafety || row.status === 'aligned'}
                              checked={choice === 'keep-legacy'}
                              onChange={(e) =>
                                setFieldOverrides((prev) => ({
                                  ...prev,
                                  [row.fieldKey]: e.target.checked ? 'keep-legacy' : 'canonical',
                                }))
                              }
                            />
                            {row.requiredForSafety
                              ? 'Canonical required'
                              : row.status === 'aligned'
                              ? 'Aligned'
                              : 'Keep legacy'}
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Chronology notice */}
          {report.timelineIssues.length > 0 && (
            <div className="border-t border-[#2B3038] pt-3 space-y-1.5">
              <div className="text-[12.5px] font-medium text-[#ECEFF4]">
                Employment chronology notes ({report.timelineIssues.length})
              </div>
              <div className="divide-y divide-[#2B3038] border-t border-b border-[#2B3038]">
                {report.timelineIssues.map((issue) => (
                  <div key={issue.id} className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                    <span className="text-[#ECEFF4]">{issue.roleLabel}</span>
                    <span className="text-[#7C8696]">{issue.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Resume Versions, Diff & Non-Destructive Restore */}
      {view === 'versions' && (
        <div className="space-y-5">
          {/* Capture form */}
          <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
            <div className="text-[13px] font-semibold text-[#ECEFF4]">
              Capture resume version snapshot
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={snapLabel}
                onChange={(e) => setSnapLabel(e.target.value)}
                placeholder="Label (e.g. Baseline Fall 2026)"
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={snapTargetRole}
                onChange={(e) => setSnapTargetRole(e.target.value)}
                placeholder={`Target role (${graph.identity.headline || 'General'})`}
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={snapNotes}
                onChange={(e) => setSnapNotes(e.target.value)}
                placeholder="Optional snapshot note"
                className={INPUT_CLS}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] text-[#7C8696]">
                Captures {graph.employment.canonicalRoles.length} role(s) and {graph.skills.items.length} skill(s) from canonical profile. Approved versions stay locked.
              </span>
              <button type="button" onClick={handleCaptureSnapshot} className={BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" />
                Queue baseline snapshot
              </button>
            </div>
          </div>

          {versions.length === 0 ? (
            <div className="border border-[#2B3038] bg-[#191C21] p-6 text-[12.5px] text-[#A6AFBC]">
              No resume version snapshots saved yet. Queue a baseline snapshot above to unlock side-by-side comparison, approval locking, and non-destructive draft restoration.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-medium text-[#ECEFF4]">
                  Saved snapshots ({versions.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#A6AFBC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoCopyCareerDoc}
                    onChange={(e) => setAlsoCopyCareerDoc(e.target.checked)}
                  />
                  When restoring, also add draft copy in Career Doc
                </label>
              </div>

              <div className="overflow-x-auto border border-[#2B3038] bg-[#191C21]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#2B3038] bg-[#171A1F] text-[11px] text-[#7C8696]">
                      <th className="py-2 px-3 font-medium">Ver</th>
                      <th className="py-2 px-3 font-medium">Label</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">Source · Checksum</th>
                      <th className="py-2 px-3 font-medium">Created</th>
                      <th className="py-2 px-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B3038]">
                    {versions.map((ver) => {
                      const active = selectedVersion?.id === ver.id;
                      const slug = `${ver.label}-v${ver.versionNumber}`
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-');
                      return (
                        <tr
                          key={ver.id}
                          onClick={() => setSelectedVersionId(ver.id)}
                          className={`cursor-pointer ${active ? 'bg-[#22262C]' : 'hover:bg-[#1F2329]'}`}
                        >
                          <td className="py-2 px-3 ds-mono tabular-nums text-[#ECEFF4] whitespace-nowrap">
                            v{ver.versionNumber}
                          </td>
                          <td className="py-2 px-3">
                            <div className="text-[#ECEFF4] font-medium">{ver.label}</div>
                            <div className="text-[11px] text-[#7C8696]">
                              {ver.targetRole || 'General'} · {ver.content.roles.length} role(s) · {ver.content.skills.length} skill(s)
                            </div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={
                                ver.status === 'approved'
                                  ? 'text-[#10B981]'
                                  : ver.status === 'archived'
                                  ? 'text-[#7C8696]'
                                  : 'text-[#60A5FA]'
                              }
                            >
                              {ver.status === 'approved' ? 'Approved (locked)' : ver.status}
                            </span>
                          </td>
                          <td className="py-2 px-3 ds-mono text-[11px] text-[#7C8696] whitespace-nowrap">
                            {ver.sourceWorkspace} · {ver.checksum}
                          </td>
                          <td className="py-2 px-3 ds-mono tabular-nums text-[11px] text-[#7C8696] whitespace-nowrap">
                            {formatShortDateTime(ver.createdAt)}
                          </td>
                          <td
                            className="py-2 px-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2 text-[11.5px]">
                              {ver.status === 'draft' && (
                                <button
                                  type="button"
                                  onClick={() => onQueueUpdateVersionStatus(ver.id, 'approved')}
                                  className="inline-flex items-center gap-1 text-[#10B981] hover:underline cursor-pointer"
                                  title="Queue approval lock"
                                >
                                  <Lock className="w-3 h-3" />
                                  Approve
                                </button>
                              )}
                              {ver.status !== 'archived' && (
                                <button
                                  type="button"
                                  onClick={() => onQueueUpdateVersionStatus(ver.id, 'archived')}
                                  className="inline-flex items-center gap-1 text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                                >
                                  <Archive className="w-3 h-3" />
                                  Archive
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRestoreDraft(ver)}
                                className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Restore draft
                              </button>
                              <button
                                type="button"
                                onClick={() => runDocxExport(() => downloadResumeVersionDocx(ver), `${slug}.docx`)}
                                className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                              >
                                DOCX
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadResumeVersionPdf(ver);
                                  onFlash?.('success', `Exported ${slug}.pdf.`);
                                }}
                                className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                              >
                                PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadTextAsset(slug, 'md', renderResumeVersionMarkdown(ver));
                                  onFlash?.('success', `Exported ${slug}.md.`);
                                }}
                                className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                              >
                                MD
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  downloadTextAsset(slug, 'json', JSON.stringify(ver, null, 2));
                                  onFlash?.('success', `Exported ${slug}.json.`);
                                }}
                                className="text-[#A6AFBC] hover:text-[#ECEFF4] cursor-pointer"
                              >
                                JSON
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Dual-select diff comparison */}
              <div className="border-t border-[#2B3038] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#ECEFF4]">
                    <GitCompare className="w-3.5 h-3.5 text-[#7C8696]" />
                    Compare versions
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <select
                      value={compareBaseId}
                      onChange={(e) => setCompareBaseId(e.target.value)}
                      className="h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
                    >
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          Base: v{v.versionNumber} — {v.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-[#7C8696]">→</span>
                    <select
                      value={compareTargetId}
                      onChange={(e) => setCompareTargetId(e.target.value)}
                      className="h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
                    >
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          Target: v{v.versionNumber} — {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {versions.length < 2 ? (
                  <p className="text-[12px] text-[#7C8696]">
                    Save at least two snapshots to compare field-level additions, removals, and changes.
                  </p>
                ) : !activeDiff ? (
                  <p className="text-[12px] text-[#7C8696]">
                    Select two different snapshot versions above to inspect differences.
                  </p>
                ) : activeDiff.entries.length === 0 ? (
                  <p className="text-[12px] text-[#10B981]">
                    Selected snapshots match identically (0 differences).
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="ds-mono tabular-nums text-[11.5px] text-[#A6AFBC]">
                      +{activeDiff.addedCount} added · −{activeDiff.removedCount} removed · ~{activeDiff.changedCount} changed
                    </div>
                    <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21]">
                      {activeDiff.entries.map((entry, idx) => (
                        <div key={`${entry.section}-${entry.field}-${idx}`} className="px-3 py-2 text-[12px] space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#ECEFF4] font-medium">
                              {entry.section} · {entry.field}
                            </span>
                            <span
                              className={`text-[11px] ${
                                entry.change === 'added'
                                  ? 'text-[#10B981]'
                                  : entry.change === 'removed'
                                  ? 'text-[#EF4444]'
                                  : 'text-[#D97706]'
                              }`}
                            >
                              {entry.change}
                            </span>
                          </div>
                          {entry.before && (
                            <div className="text-[11.5px] text-[#7C8696]">− {entry.before}</div>
                          )}
                          {entry.after && (
                            <div className="text-[11.5px] text-[#ECEFF4]">+ {entry.after}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* 3. Evidence Relationships */}
      {view === 'evidence' && (
        <div className="space-y-5">
          <div className="border border-[#2B3038] bg-[#191C21] p-4 space-y-3">
            <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#ECEFF4]">
              <Link2 className="w-3.5 h-3.5 text-[#7C8696]" />
              Link skill or accomplishment to verified evidence
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="block text-[11.5px] text-[#A6AFBC]">Claim type</label>
                <select
                  value={fromKind}
                  onChange={(e) => {
                    setFromKind(e.target.value as EvidenceSourceKind);
                    setFromId('');
                  }}
                  className={INPUT_CLS}
                >
                  <option value="skill">Recorded skill</option>
                  <option value="experience-bullet">Employment bullet</option>
                  <option value="resume-version">Resume version snapshot</option>
                </select>
                {sourceChoices.length > 0 ? (
                  <select
                    value={fromId}
                    onChange={(e) => setFromId(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="">Choose recorded item…</option>
                    {sourceChoices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={fromCustomLabel}
                    onChange={(e) => setFromCustomLabel(e.target.value)}
                    placeholder="Enter claim label"
                    className={INPUT_CLS}
                  />
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-[11.5px] text-[#A6AFBC]">Evidence artifact type</label>
                <select
                  value={toKind}
                  onChange={(e) => {
                    setToKind(e.target.value as EvidenceTargetKind);
                    setToId('');
                  }}
                  className={INPUT_CLS}
                >
                  <option value="portfolio">Portfolio item</option>
                  <option value="project">Project</option>
                  <option value="certification">Certification</option>
                  <option value="resume-doc">Career Doc resume</option>
                  <option value="career-plan-node">Career Plan route</option>
                </select>
                {targetChoices.length > 0 ? (
                  <select
                    value={toId}
                    onChange={(e) => setToId(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="">Choose stored artifact (or enter below)…</option>
                    {targetChoices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : null}
                {!toId && (
                  <input
                    type="text"
                    value={toCustomLabel}
                    onChange={(e) => setToCustomLabel(e.target.value)}
                    placeholder="Artifact title (e.g. AWS Solutions Architect)"
                    className={INPUT_CLS}
                  />
                )}
              </div>

              <input
                type="text"
                value={toRef}
                onChange={(e) => setToRef(e.target.value)}
                placeholder="Optional reference URL or credential ID"
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={evNote}
                onChange={(e) => setEvNote(e.target.value)}
                placeholder="Optional verification note"
                className={INPUT_CLS}
              />
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={handleQueueEvidence} className={BTN_PRIMARY}>
                Queue evidence link
              </button>
            </div>
          </div>

          {/* Saved evidence table */}
          <div className="space-y-2">
            <div className="text-[12.5px] font-medium text-[#ECEFF4]">
              Approved evidence links ({evidenceLinks.length})
            </div>
            {evidenceLinks.length === 0 ? (
              <p className="text-[12px] text-[#7C8696]">
                No explicit evidence links stored yet. Add one above to substantiate recorded skills.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#2B3038] bg-[#191C21]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#2B3038] bg-[#171A1F] text-[11px] text-[#7C8696]">
                      <th className="py-2 px-3 font-medium">Claim</th>
                      <th className="py-2 px-3 font-medium">Artifact</th>
                      <th className="py-2 px-3 font-medium">Note / reference</th>
                      <th className="py-2 px-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2B3038]">
                    {evidenceLinks.map((lnk) => (
                      <tr key={lnk.id} className="hover:bg-[#1F2329]">
                        <td className="py-2 px-3">
                          <div className="text-[#ECEFF4]">{lnk.fromLabel}</div>
                          <div className="text-[11px] text-[#7C8696]">{lnk.fromKind}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="text-[#ECEFF4]">{lnk.toLabel}</div>
                          <div className="text-[11px] text-[#7C8696]">{lnk.toKind}</div>
                        </td>
                        <td className="py-2 px-3 text-[11.5px] text-[#A6AFBC]">
                          {[lnk.note, lnk.toRef].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onQueueRemoveEvidenceLink(lnk.id)}
                            className="inline-flex items-center gap-1 text-[11.5px] text-[#7C8696] hover:text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Qualification coverage summary */}
          <div className="space-y-2 border-t border-[#2B3038] pt-4">
            <div className="text-[12.5px] font-medium text-[#ECEFF4]">
              Skill-to-evidence coverage ({report.qualificationMapping.filter((q) => q.evidencedInResumeOrPortfolio).length}/{report.qualificationMapping.length} backed)
            </div>
            {report.qualificationMapping.length === 0 ? (
              <p className="text-[12px] text-[#7C8696]">No canonical skills recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21]">
                {report.qualificationMapping.slice(0, 24).map((q) => (
                  <div key={q.skillName} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="text-[#ECEFF4]">{q.skillName}</span>
                    <span className={q.evidencedInResumeOrPortfolio ? 'text-[#10B981] text-[11.5px]' : 'text-[#7C8696] text-[11.5px]'}>
                      {q.evidencedInResumeOrPortfolio
                        ? q.evidenceMatches.join(' · ')
                        : 'No linked bullet, portfolio, or evidence record yet'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Deterministic Resume Quality Analysis */}
      {view === 'quality' && qualityReport && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[#ECEFF4]">
                Deterministic resume quality check
              </h3>
              <p className="text-[12px] text-[#7C8696]">
                Rule-based audit over real stored profile bullets, dates, evidence, and optional target job keywords.
              </p>
            </div>
            <select
              value={qualityOppId}
              onChange={(e) => setQualityOppId(e.target.value)}
              className="h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] max-w-[300px]"
            >
              <option value="">General check (no target job)</option>
              {opportunities.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title} @ {o.company}
                  {o.hasPostingText ? '' : ' (no posting text)'}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 border border-[#2B3038] bg-[#191C21] divide-y md:divide-y-0 md:divide-x divide-[#2B3038]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#7C8696]">Checks passed</div>
              <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
                {qualityReport.passedChecks}/{qualityReport.totalChecks}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#7C8696]">Action-verb bullets</div>
              <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
                {qualityReport.actionVerbBullets}/{qualityReport.totalBullets}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#7C8696]">Quantified bullets</div>
              <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
                {qualityReport.quantifiedBullets}/{qualityReport.totalBullets}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#7C8696]">Evidenced skills</div>
              <div className="ds-mono tabular-nums text-[15px] font-semibold text-[#ECEFF4]">
                {qualityReport.evidencedSkills}/{qualityReport.totalSkills}
              </div>
            </div>
          </div>

          {qualityReport.issues.length === 0 ? (
            <div className="border border-[#2B3038] bg-[#191C21] p-4 flex items-center gap-2 text-[12.5px] text-[#10B981]">
              <Check className="w-4 h-4 shrink-0" />
              All {qualityReport.totalChecks} deterministic checks passed for the current profile snapshot.
            </div>
          ) : (
            <div className="divide-y divide-[#2B3038] border border-[#2B3038] bg-[#191C21]">
              {qualityReport.issues.map((issue) => (
                <div key={issue.id} className="px-4 py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-medium text-[#ECEFF4]">{issue.title}</span>
                    <span
                      className={`text-[11px] ${
                        issue.severity === 'high'
                          ? 'text-[#EF4444]'
                          : issue.severity === 'medium'
                          ? 'text-[#D97706]'
                          : 'text-[#7C8696]'
                      }`}
                    >
                      {issue.severity} · {issue.category}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#A6AFBC]">{issue.detail}</p>
                  <p className="text-[11.5px] text-[#7C8696]">Next step: {issue.suggestion}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. Interactive Professional Profile */}
      {view === 'profile' && profileContent && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={profileSourceId}
                onChange={(e) => setProfileSourceId(e.target.value)}
                className="h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4]"
              >
                <option value="canonical">Live canonical profile</option>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    Snapshot v{v.versionNumber} — {v.label} ({v.status})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={profileSearch}
                onChange={(e) => {
                  setProfileSearch(e.target.value);
                  setProfileSkillFilter('');
                }}
                placeholder="Filter roles by keyword…"
                className="h-8 px-2.5 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] placeholder-[#626C7C] w-[200px]"
              />
              {profileSkillFilter && (
                <button
                  type="button"
                  onClick={() => setProfileSkillFilter('')}
                  className="text-[11.5px] text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Clear filter ({profileSkillFilter})
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  runDocxExport(
                    () => downloadResumeContentDocx(profileContent, profileContent.fullName || 'Resume'),
                    `${baseFileSlug}.docx`
                  )
                }
                className={BTN_SECONDARY}
              >
                <Download className="w-3 h-3" />
                DOCX
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadResumeContentPdf(profileContent, profileContent.fullName || 'Resume');
                  onFlash?.('success', `Exported ${baseFileSlug}.pdf.`);
                }}
                className={BTN_SECONDARY}
              >
                PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  const tempVer: ResumeVersionRecord = {
                    schemaVersion: 1,
                    id: 'live',
                    label: profileSourceId === 'canonical' ? 'Canonical Profile' : 'Snapshot',
                    versionNumber: 1,
                    sourceResumeId: 'canonical',
                    sourceWorkspace: 'readiness-hub',
                    targetRole: profileContent.headline,
                    status: 'draft',
                    notes: '',
                    checksum: 'live',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    content: profileContent,
                  };
                  downloadTextAsset(baseFileSlug, 'md', renderResumeVersionMarkdown(tempVer));
                  onFlash?.('success', `Exported ${baseFileSlug}.md.`);
                }}
                className={BTN_SECONDARY}
              >
                Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextAsset(baseFileSlug, 'json', JSON.stringify({ content: profileContent, evidenceLinks }, null, 2));
                  onFlash?.('success', `Exported ${baseFileSlug}.json.`);
                }}
                className={BTN_SECONDARY}
              >
                JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextAsset(baseFileSlug, 'html', renderInteractiveProfileHtml(profileContent, evidenceLinks));
                  onFlash?.('success', `Exported ${baseFileSlug}.html.`);
                }}
                className={BTN_PRIMARY}
              >
                Export HTML profile
              </button>
            </div>
          </div>

          <article className="border border-[#2B3038] bg-[#191C21] p-6 space-y-5">
            <header className="border-b border-[#2B3038] pb-4 space-y-1">
              <h2 className="text-[20px] font-semibold text-[#ECEFF4]">
                {profileContent.fullName || 'Unnamed candidate'}
              </h2>
              <div className="text-[13.5px] text-[#A6AFBC]">
                {profileContent.headline || 'No headline recorded'}
              </div>
              <div className="text-[12px] text-[#7C8696]">
                {[profileContent.location, profileContent.email, profileContent.phone]
                  .filter(Boolean)
                  .join(' · ') || 'Contact details not recorded'}
              </div>
            </header>

            {profileContent.summary && (
              <section className="space-y-1.5">
                <h3 className="text-[12px] font-semibold text-[#A6AFBC]">Summary</h3>
                <p className="text-[13px] leading-relaxed text-[#ECEFF4]">{profileContent.summary}</p>
              </section>
            )}

            <section className="space-y-1.5">
              <h3 className="text-[12px] font-semibold text-[#A6AFBC]">
                Verified skills (click a skill to filter roles)
              </h3>
              {profileContent.skills.length === 0 ? (
                <p className="text-[12px] text-[#7C8696]">No skills recorded.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                  {profileContent.skills.map((skill, idx) => {
                    const active = profileSkillFilter === skill;
                    return (
                      <React.Fragment key={skill}>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileSkillFilter(active ? '' : skill);
                            setProfileSearch('');
                          }}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'text-[#60A5FA] underline underline-offset-2 font-medium'
                              : 'text-[#ECEFF4] hover:text-[#60A5FA]'
                          }`}
                        >
                          {skill}
                        </button>
                        {idx < profileContent.skills.length - 1 && (
                          <span className="text-[#454D5A]">·</span>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-3 border-t border-[#2B3038] pt-4">
              <h3 className="text-[12px] font-semibold text-[#A6AFBC]">
                Experience ({filteredRoles.length} of {profileContent.roles.length})
              </h3>
              {filteredRoles.length === 0 ? (
                <p className="text-[12px] text-[#7C8696]">
                  {profileContent.roles.length === 0
                    ? 'No employment roles recorded in canonical profile.'
                    : 'No roles match the active filter.'}
                </p>
              ) : (
                <div className="divide-y divide-[#2B3038]">
                  {filteredRoles.map((role) => (
                    <div key={role.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="text-[13px] font-semibold text-[#ECEFF4]">
                          {role.title || 'Untitled role'}{' '}
                          <span className="font-normal text-[#A6AFBC]">— {role.company || 'Unknown employer'}</span>
                        </div>
                        <span className="ds-mono tabular-nums text-[11.5px] text-[#7C8696]">
                          {[role.startDate || 'Unknown', role.endDate || 'Present'].join(' – ')}
                        </span>
                      </div>
                      {role.bullets.length === 0 ? (
                        <p className="text-[12px] text-[#7C8696]">No responsibility bullets recorded.</p>
                      ) : (
                        <ul className="list-disc pl-5 space-y-1 text-[12.5px] text-[#ECEFF4]/90">
                          {role.bullets.map((b, i) => (
                            <li key={`${role.id}-b-${i}`}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {evidenceLinks.length > 0 && (
              <section className="space-y-1.5 border-t border-[#2B3038] pt-4">
                <h3 className="text-[12px] font-semibold text-[#A6AFBC]">Linked proof artifacts</h3>
                <div className="divide-y divide-[#2B3038]">
                  {evidenceLinks.map((e) => (
                    <div key={e.id} className="py-1.5 text-[12px] flex flex-wrap justify-between gap-2">
                      <span className="text-[#ECEFF4]">
                        {e.fromLabel} → {e.toLabel}
                      </span>
                      <span className="text-[#7C8696]">{e.toRef || e.toKind}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </article>
        </div>
      )}
    </div>
  );
};
