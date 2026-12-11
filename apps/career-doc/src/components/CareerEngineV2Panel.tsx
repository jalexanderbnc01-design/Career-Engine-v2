import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  GitCompare,
  History,
  Link2,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { phase3Readers } from '../core/data';
import {
  diffResumeVersions,
  renderResumeVersionMarkdown,
} from '../core/intelligence/identityVersioning';
import {
  diffCoverLetterRevisions,
  renderCoverLetterMarkdown,
} from '../core/intelligence/tailoringAndLetters';
import { getCareerEngineCore } from '../core/runtime';
import { downloadTextAsset } from '../core/shared/documentExportAdapter';
import { openDataStewardFromAnyFrame } from '../core/shared/stewardDeepLink';
import type {
  CoverLetterDraftRecord,
  CoverLetterRevision,
  EvidenceLinkRecord,
  ResumeVersionContent,
  ResumeVersionRecord,
} from '../core/types';
import type { CoverLetterDocument, ResumeDocument } from '../types/career';

function getSharedCore() {
  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      const api = (
        window.parent as Window & {
          __ceDataStewardWorkspace?: { getCore?: typeof getCareerEngineCore };
        }
      ).__ceDataStewardWorkspace;
      if (api?.getCore) {
        return api.getCore();
      }
    }
  } catch {
    // Fallback to local non-booted singleton when standalone or cross-origin
  }
  return getCareerEngineCore();
}

function resumeDocToVersionContent(doc: ResumeDocument): ResumeVersionContent {
  const skills = Array.from(
    new Set([
      ...(doc.skills?.technical || []),
      ...(doc.skills?.software || []),
      ...(doc.skills?.professional || []),
      ...(doc.skills?.industry || []),
    ])
  ).filter(Boolean);

  return {
    fullName: doc.personal?.fullName || '',
    headline: doc.summary?.headline || doc.personal?.title || '',
    location: doc.personal?.location || '',
    email: doc.personal?.email || '',
    phone: doc.personal?.phone || '',
    summary: doc.summary?.summary || '',
    skills,
    roles: (doc.workExperience || []).map((w) => ({
      id: w.id,
      company: w.company,
      title: w.position,
      location: w.location || '',
      startDate: w.startDate || '',
      endDate: w.isCurrent ? 'Present' : w.endDate || '',
      bullets: [...(w.responsibilities || []), ...(w.achievements || [])].filter(Boolean),
    })),
    education: (doc.education || []).map((e) => ({
      institution: e.institution,
      degree: e.degree,
      fieldOfStudy: e.fieldOfStudy || '',
      dates: [e.startDate, e.graduationDate].filter(Boolean).join(' – '),
    })),
    certifications: (doc.certifications || []).map((c) => ({
      name: c.name,
      issuer: c.issuer || '',
      date: c.date || '',
    })),
    projects: (doc.projects || []).map((p) => ({
      name: p.name,
      url: p.url || '',
      summary: p.description || '',
    })),
  };
}

function mapWritingStyleToTone(style?: string): CoverLetterRevision['tone'] {
  if (style === 'Technical') return 'analytical';
  if (style === 'Conversational') return 'collaborative';
  return 'direct';
}

type ResumePanelProps = {
  mode: 'resume';
  resume: ResumeDocument;
  onRestoreDraftCopy: (version: ResumeVersionRecord) => void;
};

type CoverLetterPanelProps = {
  mode: 'cover-letter';
  coverLetter: CoverLetterDocument;
  onLoadRevisionIntoEditor: (rev: CoverLetterRevision) => void;
};

export const CareerEngineV2Panel: React.FC<ResumePanelProps | CoverLetterPanelProps> = (props) => {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [notice, setNotice] = useState<{ text: string; proposalId?: string } | null>(null);
  const [versions, setVersions] = useState<ResumeVersionRecord[]>([]);
  const [evidenceLinks, setEvidenceLinks] = useState<EvidenceLinkRecord[]>([]);
  const [letters, setLetters] = useState<CoverLetterDraftRecord[]>([]);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [revA, setRevA] = useState<number>(1);
  const [revB, setRevB] = useState<number>(1);

  const reload = useCallback(() => {
    setVersions(phase3Readers.resumeVersions());
    setEvidenceLinks(phase3Readers.evidenceLinks());
    setLetters(phase3Readers.coverLetters());
  }, []);

  useEffect(() => {
    reload();
    const onChange = () => reload();
    window.addEventListener('storage', onChange);
    window.addEventListener('ce:resumes-updated', onChange);
    return () => {
      window.removeEventListener('storage', onChange);
      window.removeEventListener('ce:resumes-updated', onChange);
    };
  }, [reload]);

  useEffect(() => {
    if (versions.length > 0 && !compareB) setCompareB(versions[0].id);
    if (versions.length > 1 && !compareA) setCompareA(versions[1].id);
  }, [versions, compareA, compareB]);

  const resumeDiff = useMemo(() => {
    const a = versions.find((v) => v.id === compareA);
    const b = versions.find((v) => v.id === compareB);
    if (!a || !b || a.id === b.id) return null;
    return diffResumeVersions(a, b);
  }, [versions, compareA, compareB]);

  const matchedLetter = useMemo(() => {
    if (props.mode !== 'cover-letter') return null;
    const cl = props.coverLetter;
    return (
      letters.find((l) => l.sourceCoverLetterId === cl.id) ||
      letters.find(
        (l) =>
          cl.employer?.companyName &&
          cl.employer?.jobTitle &&
          l.company.toLowerCase() === cl.employer.companyName.toLowerCase() &&
          l.roleTitle.toLowerCase() === cl.employer.jobTitle.toLowerCase()
      ) ||
      null
    );
  }, [props, letters]);

  useEffect(() => {
    if (matchedLetter && matchedLetter.revisions.length > 0) {
      const nums = matchedLetter.revisions.map((r) => r.revision).sort((a, b) => a - b);
      setRevA(nums[Math.max(0, nums.length - 2)]);
      setRevB(nums[nums.length - 1]);
    }
  }, [matchedLetter?.id, matchedLetter?.revisions.length]);

  const letterDiff = useMemo(() => {
    if (!matchedLetter || matchedLetter.revisions.length < 2) return null;
    const a = matchedLetter.revisions.find((r) => r.revision === revA);
    const b = matchedLetter.revisions.find((r) => r.revision === revB);
    if (!a || !b || a.revision === b.revision) return null;
    return diffCoverLetterRevisions(a, b);
  }, [matchedLetter, revA, revB]);

  const handleQueueResumeSnapshot = () => {
    if (props.mode !== 'resume') return;
    const core = getSharedCore();
    const content = resumeDocToVersionContent(props.resume);
    const snapLabel =
      label.trim() || `${props.resume.name || 'Resume'} — ${new Date().toISOString().slice(0, 10)}`;
    const res = core.queueSaveResumeVersion({
      label: snapLabel,
      sourceResumeId: props.resume.id,
      sourceWorkspace: 'career-doc',
      targetRole: content.headline || props.resume.name || 'General',
      targetOpportunityId: props.resume.linkedJobId,
      notes: 'Queued from Career Doc Resume Builder.',
      content,
    });
    setLabel('');
    setNotice({ text: res.message, proposalId: res.proposal?.id });
    reload();
  };

  const handleQueueCoverLetterRevision = () => {
    if (props.mode !== 'cover-letter') return;
    const cl = props.coverLetter;
    const paras = (cl.content?.paragraphs || []).map((p) => p.text.trim()).filter(Boolean);
    const opening = paras[0] || '';
    const closing = paras.length > 1 ? paras[paras.length - 1] : '';
    const bodyParagraphs = paras.length > 2 ? paras.slice(1, -1) : [];
    const core = getSharedCore();
    const res = core.queueSaveCoverLetter({
      id: matchedLetter?.id,
      title: cl.title || 'Cover Letter',
      company: cl.employer?.companyName || 'Employer',
      roleTitle: cl.employer?.jobTitle || 'Role',
      opportunityId: cl.linkedJobId,
      sourceCoverLetterId: cl.id,
      status: matchedLetter?.status || 'draft',
      revision: {
        tone: mapWritingStyleToTone(cl.writingStyle),
        greeting: cl.content?.salutation || 'Dear Hiring Team,',
        opening,
        bodyParagraphs,
        closing,
        signOff: cl.content?.closingSignOff || 'Sincerely,',
        signatureName: cl.content?.signatureName || cl.applicant?.fullName || '',
        rationale: 'Queued from Career Doc Cover Letter Studio.',
        citedBulletIds: [],
        source: 'user-edited',
        providerLabel: 'Career Doc editor',
      },
    });
    setNotice({ text: res.message, proposalId: res.proposal?.id });
    reload();
  };

  return (
    <div className="shrink-0 border-b border-slate-200 bg-slate-50 text-slate-800">
      <div className="px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => {
            reload();
            setOpen((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 font-medium text-slate-800 hover:text-slate-950 cursor-pointer"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <History className="w-3.5 h-3.5 text-slate-500" />
          {props.mode === 'resume' ? (
            <span>
              V2 Version History &amp; Evidence ·{' '}
              <span className="font-mono text-slate-600">
                {versions.length} snapshot{versions.length === 1 ? '' : 's'} · {evidenceLinks.length} evidence link{evidenceLinks.length === 1 ? '' : 's'}
              </span>
            </span>
          ) : (
            <span>
              V2 Cover Letter Revisions ·{' '}
              <span className="font-mono text-slate-600">
                {matchedLetter ? `${matchedLetter.revisions.length} revision(s)` : 'Not snapshot yet'} · Manual-only
              </span>
            </span>
          )}
        </button>

        <div className="flex items-center gap-3">
          {props.mode === 'resume' && (
            <>
              <button
                type="button"
                onClick={handleQueueResumeSnapshot}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Queue V2 snapshot
              </button>
              <button
                type="button"
                onClick={() => openDataStewardFromAnyFrame('readiness', 'tab:identity')}
                className="inline-flex items-center gap-0.5 text-[11px] text-blue-700 hover:underline cursor-pointer"
              >
                Identity (#42)
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </>
          )}
          {props.mode === 'cover-letter' && (
            <>
              <button
                type="button"
                onClick={handleQueueCoverLetterRevision}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Queue V2 revision
              </button>
              <button
                type="button"
                onClick={() => openDataStewardFromAnyFrame('readiness', 'tab:prep')}
                className="inline-flex items-center gap-0.5 text-[11px] text-blue-700 hover:underline cursor-pointer"
              >
                App Prep (#04)
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-1.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-700">
          <span>{notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.proposalId && (
              <button
                type="button"
                onClick={() => openDataStewardFromAnyFrame('approvals', notice.proposalId)}
                className="text-blue-700 font-medium hover:underline cursor-pointer"
              >
                Review in Approvals
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {open && props.mode === 'resume' && (
        <div className="px-4 py-3 border-t border-slate-200 bg-white space-y-3 text-xs max-h-[300px] overflow-y-auto">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`Snapshot label (default: ${props.resume.name || 'Resume'})`}
              className="flex-1 min-w-[200px] max-w-[360px] px-2 py-1 border border-slate-300 text-xs text-slate-900"
            />
            <button
              type="button"
              onClick={handleQueueResumeSnapshot}
              className="px-2.5 py-1 bg-slate-900 text-white text-xs font-medium cursor-pointer"
            >
              Queue immutable snapshot
            </button>
            <span className="text-[11px] text-slate-500">
              Restoring always adds a new Career Doc draft copy without overwriting approved snapshots.
            </span>
          </div>

          {versions.length > 0 && (
            <div className="divide-y divide-slate-200 border border-slate-200">
              {versions.slice(0, 8).map((v) => (
                <div key={v.id} className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-slate-500 mr-1.5">v{v.versionNumber}</span>
                    <span className="font-medium text-slate-900">{v.label}</span>
                    <span className="text-slate-500 ml-2">
                      {v.status === 'approved' ? 'approved (locked)' : v.status} · {v.checksum}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        props.onRestoreDraftCopy(v);
                        setNotice({ text: `Created non-destructive draft copy from v${v.versionNumber} (${v.label}).` });
                      }}
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore as Draft Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextAsset(`${v.label}-v${v.versionNumber}`, 'md', renderResumeVersionMarkdown(v))}
                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      MD
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextAsset(`${v.label}-v${v.versionNumber}`, 'json', JSON.stringify(v, null, 2))}
                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      JSON
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {versions.length >= 2 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <GitCompare className="w-3.5 h-3.5 text-slate-500" />
                <select
                  value={compareA}
                  onChange={(e) => setCompareA(e.target.value)}
                  className="px-2 py-0.5 border border-slate-300 text-xs"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Base v{v.versionNumber} — {v.label}
                    </option>
                  ))}
                </select>
                <span>→</span>
                <select
                  value={compareB}
                  onChange={(e) => setCompareB(e.target.value)}
                  className="px-2 py-0.5 border border-slate-300 text-xs"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Target v{v.versionNumber} — {v.label}
                    </option>
                  ))}
                </select>
                {resumeDiff && (
                  <span className="font-mono text-slate-600">
                    +{resumeDiff.addedCount} −{resumeDiff.removedCount} ~{resumeDiff.changedCount}
                  </span>
                )}
              </div>
              {resumeDiff && resumeDiff.entries.slice(0, 6).map((e, i) => (
                <div key={i} className="text-[11px] text-slate-700 pl-5">
                  <span className="font-medium">{e.section} · {e.field}</span> ({e.change}): {e.after || e.before}
                </div>
              ))}
            </div>
          )}

          {evidenceLinks.length > 0 && (
            <div className="border-t border-slate-200 pt-2 space-y-1">
              <div className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                <Link2 className="w-3 h-3" />
                Linked evidence ({evidenceLinks.length})
              </div>
              <div className="text-[11px] text-slate-700">
                {evidenceLinks
                  .slice(0, 6)
                  .map((e) => `${e.fromLabel} → ${e.toLabel}`)
                  .join(' · ')}
              </div>
            </div>
          )}
        </div>
      )}

      {open && props.mode === 'cover-letter' && (
        <div className="px-4 py-3 border-t border-slate-200 bg-white space-y-2.5 text-xs max-h-[260px] overflow-y-auto">
          {!matchedLetter || matchedLetter.revisions.length === 0 ? (
            <div className="text-slate-600">
              No immutable V2 revisions saved for this letter yet. Click <strong>Queue V2 revision</strong> above to submit rev 1 for approval.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {matchedLetter.revisions.map((r) => (
                    <button
                      key={r.revision}
                      type="button"
                      onClick={() => {
                        props.onLoadRevisionIntoEditor(r);
                        setNotice({ text: `Loaded V2 revision v${r.revision} into editor.` });
                      }}
                      className="px-2 py-0.5 border border-slate-300 hover:bg-slate-100 font-mono text-[11px] cursor-pointer"
                    >
                      Load v{r.revision} ({r.tone})
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextAsset(matchedLetter.title, 'md', renderCoverLetterMarkdown(matchedLetter))
                  }
                  className="text-[11px] text-slate-700 hover:underline cursor-pointer"
                >
                  Export Markdown
                </button>
              </div>
              {matchedLetter.revisions.length >= 2 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <GitCompare className="w-3.5 h-3.5 text-slate-500" />
                    <select
                      value={revA}
                      onChange={(e) => setRevA(Number(e.target.value))}
                      className="px-1.5 py-0.5 border border-slate-300 font-mono"
                    >
                      {matchedLetter.revisions.map((r) => (
                        <option key={r.revision} value={r.revision}>
                          v{r.revision}
                        </option>
                      ))}
                    </select>
                    <span>→</span>
                    <select
                      value={revB}
                      onChange={(e) => setRevB(Number(e.target.value))}
                      className="px-1.5 py-0.5 border border-slate-300 font-mono"
                    >
                      {matchedLetter.revisions.map((r) => (
                        <option key={r.revision} value={r.revision}>
                          v{r.revision}
                        </option>
                      ))}
                    </select>
                  </div>
                  {letterDiff?.entries.map((e, i) => (
                    <div key={i} className="text-[11px] text-slate-700 pl-5">
                      <span className="font-medium">{e.section}</span> ({e.change}): {e.after || e.before}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
