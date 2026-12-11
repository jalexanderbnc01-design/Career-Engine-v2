import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Pin,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { isSafeHttpUrl } from '../knowledgeParser';
import { getQuickDoc, removeQuickDoc, saveQuickDoc } from '../storage';
import {
  InterviewSession,
  KnowledgeSection,
  QuickDocRecord,
  SharedCareerSnapshot,
} from '../types';

interface LocalAttachmentPanelProps {
  slot: 'resume' | 'portfolio';
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

const LocalAttachmentPanel: React.FC<LocalAttachmentPanelProps> = ({ slot, onNotify }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [doc, setDoc] = useState<QuickDocRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadSlot = async () => {
    const rec = await getQuickDoc(slot);
    setDoc(rec);
  };

  useEffect(() => {
    void loadSlot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);

  useEffect(() => {
    if (!doc) {
      setPreviewUrl(null);
      setTextPreview(null);
      return;
    }
    const isText =
      doc.type.startsWith('text/') || /\.(md|txt|json)$/i.test(doc.name);
    if (isText) {
      setPreviewUrl(null);
      let cancelled = false;
      void doc.blob.text().then((txt) => {
        if (!cancelled) setTextPreview(txt);
      });
      return () => {
        cancelled = true;
      };
    }
    setTextPreview(null);
    const url = URL.createObjectURL(doc.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [doc]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const saved = await saveQuickDoc(slot, file);
      setDoc(saved);
      setConfirmRemove(false);
      onNotify('success', `Attached private reference “${file.name}”.`);
    } catch {
      onNotify('error', 'Could not store attachment in browser storage.');
    }
  };

  const handleRemove = async () => {
    await removeQuickDoc(slot);
    setDoc(null);
    setConfirmRemove(false);
    onNotify('info', `Removed attached ${slot} file.`);
  };

  const formatBytes = (bytes: number) =>
    bytes < 1024
      ? `${bytes} B`
      : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="pt-3 mt-3 border-t border-[#2B3038]">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-medium text-[#DCE1E9]">
            Local private file attachment
          </div>
          <div className="text-[11px] text-[#7F8998] truncate">
            {doc ? `${doc.name} · ${formatBytes(doc.size)}` : 'Stored offline in IndexedDB only'}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md"
            onChange={(e) => void handleFile(e)}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3 h-3" />
            <span>{doc ? 'Replace' : 'Attach file'}</span>
          </button>
          {doc && !confirmRemove && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              aria-label="Remove local attachment"
              className="h-7 w-7 rounded bg-[#22262C] hover:bg-[#2B1B1D] border border-[#343B46] text-[#A6AFBC] hover:text-[#F598A1] flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {doc && confirmRemove && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleRemove()}
                className="h-7 px-2 rounded bg-[#7A3139] text-[11px] text-white cursor-pointer"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="h-7 px-1.5 text-[11px] text-[#A6AFBC] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {doc && textPreview !== null && (
        <pre className="mt-2.5 p-2.5 rounded bg-[#141619] border border-[#2B3038] text-[11.5px] leading-[1.55] text-[#D2D8E0] whitespace-pre-wrap max-h-60 overflow-y-auto iw-mono">
          {textPreview}
        </pre>
      )}
      {doc && previewUrl && doc.type.startsWith('image/') && (
        <img
          src={previewUrl}
          alt={doc.name}
          className="mt-2.5 w-full rounded border border-[#2B3038] bg-[#141619] object-contain max-h-72"
        />
      )}
      {doc && previewUrl && doc.type === 'application/pdf' && (
        <object
          data={previewUrl}
          type="application/pdf"
          className="mt-2.5 w-full h-72 rounded border border-[#2B3038] bg-[#141619]"
        >
          <div className="p-3 text-[12px] text-[#9AA4B2]">
            PDF attached ({doc.name}). Inline PDF preview is not supported in this browser mode.
          </div>
        </object>
      )}
    </div>
  );
};

interface ResumeWindowViewProps {
  snapshot: SharedCareerSnapshot;
  selectedResumeId: string;
  onSelectResume: (id: string) => void;
  onOpenCareerDoc: () => void;
  onCopy: (text: string, label: string) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export const ResumeWindowView: React.FC<ResumeWindowViewProps> = ({
  snapshot,
  selectedResumeId,
  onSelectResume,
  onOpenCareerDoc,
  onCopy,
  onNotify,
}) => {
  const active =
    snapshot.resumes.find((r) => r.id === selectedResumeId) || snapshot.resumes[0] || null;
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const handleCopyBullet = (key: string, text: string) => {
    onCopy(text, 'Copied accomplishment bullet.');
    setCopiedIdx(key);
    window.setTimeout(() => setCopiedIdx((prev) => (prev === key ? null : prev)), 1400);
  };

  return (
    <div className="p-3.5 overflow-y-auto h-full text-[13px] text-[#DCE1E9]">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
        {snapshot.resumes.length > 0 ? (
          <select
            aria-label="Select tailored resume"
            value={active?.id || ''}
            onChange={(e) => onSelectResume(e.target.value)}
            className="flex-1 min-w-0 h-8 px-2.5 rounded bg-[#22262C] border border-[#323842] text-[12px] text-[#ECEFF4] focus-visible:outline-none focus-visible:border-[#10B981]"
          >
            {snapshot.resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.source})
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[12px] text-[#9AA4B2]">No synced resumes found yet</span>
        )}
        <button
          type="button"
          onClick={onOpenCareerDoc}
          className="h-8 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Career Doc
        </button>
      </div>

      {active ? (
        <div className="mt-3 space-y-4">
          <div>
            <h4 className="text-[15px] font-semibold text-[#ECEFF4]">{active.title}</h4>
            <p className="text-[12px] text-[#8E98A8] mt-0.5">
              {active.source} · {active.headline}
            </p>
            {active.summary && (
              <p className="text-[12.5px] leading-[1.6] text-[#C5CCD6] mt-2">{active.summary}</p>
            )}
          </div>

          {active.skills.length > 0 && (
            <div className="pt-3 border-t border-[#2B3038]">
              <div className="text-[12px] font-medium text-[#ECEFF4] mb-1">
                Listed skills ({active.skills.length})
              </div>
              <p className="text-[12px] leading-[1.6] text-[#A6AFBC]">
                {active.skills.join(' · ')}
              </p>
            </div>
          )}

          {active.experience.length > 0 && (
            <div className="pt-3 border-t border-[#2B3038] space-y-3">
              <div className="text-[12px] font-medium text-[#ECEFF4]">Experience highlights</div>
              {active.experience.map((exp, eIdx) => (
                <div key={`${exp.company}-${eIdx}`} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-[13px] text-[#ECEFF4]">{exp.role}</span>
                    {exp.period && (
                      <span className="text-[11px] text-[#7F8998] iw-mono tabular-nums shrink-0">
                        {exp.period}
                      </span>
                    )}
                  </div>
                  {exp.company && (
                    <div className="text-[12px] text-[#9AA4B2]">{exp.company}</div>
                  )}
                  <ul className="space-y-1.5 pt-0.5">
                    {exp.bullets.map((bullet, bIdx) => {
                      const k = `${eIdx}-${bIdx}`;
                      return (
                        <li
                          key={k}
                          className="group flex items-start justify-between gap-2 text-[12px] leading-[1.5] text-[#C5CCD6]"
                        >
                          <span>• {bullet}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyBullet(k, bullet)}
                            title="Copy bullet"
                            className="opacity-60 group-hover:opacity-100 p-1 text-[#9AA4B2] hover:text-[#34D399] shrink-0 cursor-pointer"
                          >
                            {copiedIdx === k ? (
                              <Check className="w-3 h-3 text-[#34D399]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="py-6 text-[12.5px] text-[#9AA4B2]">
          Save a resume inside <strong className="text-[#ECEFF4]">Career Doc</strong> or complete{' '}
          <strong className="text-[#ECEFF4]">Profile</strong> to view it live here, or attach a
          local reference file below.
        </div>
      )}

      <LocalAttachmentPanel slot="resume" onNotify={onNotify} />
    </div>
  );
};

interface PortfolioWindowViewProps {
  snapshot: SharedCareerSnapshot;
  pinnedIds: string[];
  onTogglePin: (id: string) => void;
  onOpenPortfolioTab: () => void;
  onCopy: (text: string, label: string) => void;
  onNotify: (type: 'success' | 'info' | 'error', text: string) => void;
}

export const PortfolioWindowView: React.FC<PortfolioWindowViewProps> = ({
  snapshot,
  pinnedIds,
  onTogglePin,
  onOpenPortfolioTab,
  onCopy,
  onNotify,
}) => {
  const ordered = useMemo(() => {
    const pinSet = new Set(pinnedIds);
    return [...snapshot.projects].sort((a, b) => Number(pinSet.has(b.id)) - Number(pinSet.has(a.id)));
  }, [pinnedIds, snapshot.projects]);

  return (
    <div className="p-3.5 overflow-y-auto h-full text-[13px] text-[#DCE1E9]">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
        <span className="text-[12px] text-[#9AA4B2] iw-mono tabular-nums">
          {snapshot.projects.length} synced projects · {pinnedIds.length} pinned
        </span>
        <button
          type="button"
          onClick={onOpenPortfolioTab}
          className="h-7 px-2.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#ECEFF4] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Portfolio Site
        </button>
      </div>

      {ordered.length > 0 ? (
        <div className="divide-y divide-[#2B3038] mt-1">
          {ordered.map((proj) => {
            const isPinned = pinnedIds.includes(proj.id);
            return (
              <div key={proj.id} className="py-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-[13.5px] font-semibold text-[#ECEFF4] truncate">
                      {proj.title}
                    </h4>
                    <div className="text-[11.5px] text-[#8E98A8]">
                      {proj.category} · {proj.source}
                      {isPinned ? ' · Pinned for call' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePin(proj.id)}
                      title={isPinned ? 'Unpin project' : 'Pin for this interview'}
                      className={`p-1.5 rounded cursor-pointer ${
                        isPinned
                          ? 'text-[#34D399] bg-[#10B981]/15'
                          : 'text-[#8E98A8] hover:text-white hover:bg-[#262B33]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCopy(
                          `${proj.title}: ${proj.summary}${proj.outcome ? ` Outcome: ${proj.outcome}` : ''}`,
                          'Copied project talking point.'
                        )
                      }
                      title="Copy project summary"
                      className="p-1.5 rounded text-[#8E98A8] hover:text-white hover:bg-[#262B33] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {proj.summary && (
                  <p className="text-[12px] leading-[1.55] text-[#C5CCD6]">{proj.summary}</p>
                )}
                {proj.outcome && (
                  <p className="text-[12px] text-[#34D399]">Outcome: {proj.outcome}</p>
                )}
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#7F8998]">
                  <span className="truncate">{proj.tools.join(' · ')}</span>
                  {isSafeHttpUrl(proj.url) && (
                    <a
                      href={proj.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#60A5FA] hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Link</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-6 text-[12.5px] text-[#9AA4B2]">
          Add projects inside <strong className="text-[#ECEFF4]">Main UI → Portfolio</strong> to
          pin live proof points here, or attach a local PDF/image showcase below.
        </div>
      )}

      <LocalAttachmentPanel slot="portfolio" onNotify={onNotify} />
    </div>
  );
};

interface KnowledgeWindowViewProps {
  sections: KnowledgeSection[];
  initialCode?: string;
  onOpenFullLibrary: () => void;
  onInsertFollowUp: (text: string) => void;
}

export const KnowledgeWindowView: React.FC<KnowledgeWindowViewProps> = ({
  sections,
  initialCode,
  onOpenFullLibrary,
  onInsertFollowUp,
}) => {
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string>('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter((s) => `${s.title} ${s.body}`.toLowerCase().includes(q));
  }, [query, sections]);

  const current = useMemo(() => {
    if (activeId) {
      const match = filtered.find((s) => s.id === activeId);
      if (match) return match;
    }
    if (initialCode) {
      const coded = filtered.find((s) => s.code === initialCode);
      if (coded) return coded;
    }
    return filtered[0] || null;
  }, [activeId, filtered, initialCode]);

  return (
    <div className="flex flex-col h-full text-[12.5px] text-[#DCE1E9]">
      <div className="flex items-center gap-2 p-2.5 border-b border-[#2B3038] bg-[#181B20] shrink-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#7F8998] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guide sections…"
            className="w-full h-7 pl-8 pr-2 rounded bg-[#22262C] border border-[#323842] text-[12px] text-[#ECEFF4] placeholder:text-[#707A89] focus-visible:outline-none focus-visible:border-[#10B981]"
          />
        </div>
        <button
          type="button"
          onClick={onOpenFullLibrary}
          className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11.5px] text-[#DCE1E9] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Full view
        </button>
      </div>

      <div className="px-2.5 py-2 border-b border-[#2B3038] shrink-0">
        <select
          aria-label="Choose knowledge section"
          value={current?.id || ''}
          onChange={(e) => setActiveId(e.target.value)}
          className="w-full h-8 px-2 rounded bg-[#22262C] border border-[#323842] text-[12px] text-[#ECEFF4] focus-visible:outline-none focus-visible:border-[#10B981]"
        >
          {filtered.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {current ? (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-[14px] font-semibold text-[#ECEFF4]">{current.title}</h4>
                <div className="text-[11px] text-[#7F8998] mt-0.5">
                  Section {current.code}
                  {current.isPrivate ? ' · Private context' : ' · Reference guidance'}
                </div>
              </div>
              {!current.isPrivate && (
                <button
                  type="button"
                  onClick={() => onInsertFollowUp(current.body)}
                  className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[11px] text-[#34D399] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Use in Follow-up
                </button>
              )}
            </div>
            <div className="text-[12.5px] leading-[1.6] text-[#C5CCD6] whitespace-pre-wrap">
              {current.body}
            </div>
          </div>
        ) : (
          <p className="text-[#8E98A8]">No sections match “{query}”.</p>
        )}
      </div>
    </div>
  );
};

interface NotebookWindowViewProps {
  session: InterviewSession;
  onUpdateRecord: (key: 'quick' | 'publicPad', value: string) => void;
  onSendToCanvas: (text: string, isPrivate: boolean) => void;
  onAddTask: (text: string) => void;
  onCopy: (text: string, label: string) => void;
}

export const NotebookWindowView: React.FC<NotebookWindowViewProps> = ({
  session,
  onUpdateRecord,
  onSendToCanvas,
  onAddTask,
  onCopy,
}) => {
  const [pad, setPad] = useState<'quick' | 'publicPad'>('quick');
  const value = session.records[pad] || '';
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;

  return (
    <div className="flex flex-col h-full text-[12.5px]">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[#2B3038] bg-[#181B20] shrink-0">
        <div className="flex items-center gap-1 p-0.5 rounded bg-[#141619] border border-[#2B3038]">
          <button
            type="button"
            onClick={() => setPad('quick')}
            className={`px-2 py-1 rounded text-[11.5px] cursor-pointer whitespace-nowrap ${
              pad === 'quick' ? 'bg-[#252A32] text-[#ECEFF4] font-medium' : 'text-[#8E98A8]'
            }`}
          >
            Private scratchpad
          </button>
          <button
            type="button"
            onClick={() => setPad('publicPad')}
            className={`px-2 py-1 rounded text-[11.5px] cursor-pointer whitespace-nowrap ${
              pad === 'publicPad' ? 'bg-[#252A32] text-[#ECEFF4] font-medium' : 'text-[#8E98A8]'
            }`}
          >
            Employer-safe notes
          </button>
        </div>
        <button
          type="button"
          onClick={() => onCopy(value, `Copied ${pad === 'quick' ? 'private' : 'employer-safe'} notes.`)}
          disabled={!value.trim()}
          className="h-7 px-2 rounded text-[11px] text-[#A6AFBC] hover:text-white hover:bg-[#262B33] disabled:opacity-40 flex items-center gap-1 cursor-pointer"
        >
          <Copy className="w-3 h-3" />
          <span>Copy</span>
        </button>
      </div>

      <textarea
        value={value}
        onChange={(e) => onUpdateRecord(pad, e.target.value)}
        placeholder={
          pad === 'quick'
            ? 'Private scratchpad — excluded from employer-safe exports…'
            : 'Clean discussion points safe to include in employer summaries…'
        }
        className="flex-1 w-full resize-none bg-[#141619] p-3.5 text-[13px] leading-[1.6] text-[#ECEFF4] placeholder:text-[#66707F] focus:outline-none"
      />

      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-t border-[#2B3038] bg-[#181B20] text-[11px] text-[#7F8998] shrink-0">
        <span className="iw-mono tabular-nums">
          {words} words · {pad === 'quick' ? 'Private' : 'Employer-safe'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => {
              const snippet = value.trim().split(/\r?\n/).slice(-1)[0] || value.trim();
              onAddTask(snippet.slice(0, 180));
            }}
            className="px-2 py-0.5 rounded bg-[#22262C] hover:bg-[#2B3038] text-[#DCE1E9] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-[#34D399]" />
            <span>Last line → Task</span>
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => onSendToCanvas(value.trim().slice(0, 260), pad === 'quick')}
            className="px-2 py-0.5 rounded bg-[#22262C] hover:bg-[#2B3038] text-[#DCE1E9] disabled:opacity-40 cursor-pointer"
          >
            → Canvas
          </button>
        </div>
      </div>
    </div>
  );
};
