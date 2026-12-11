import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ARCHITECTURE_AUDIT_ITEMS,
  AUDIT_METADATA,
  AuditCategory,
  AuditDisposition,
  renderArchitectureAuditMarkdown,
  summarizeAuditDispositions,
} from '../../core/auditReportData';
import { downloadTextFile } from '../format';

function dispositionTone(disposition: AuditDisposition): string {
  switch (disposition) {
    case 'preserve':
      return 'text-[#10B981]';
    case 'repair':
      return 'text-[#D97706]';
    case 'reorganize':
      return 'text-[#A6AFBC]';
    case 'extend':
      return 'text-[#60A5FA]';
  }
}

export const AuditReportView: React.FC = () => {
  const [disposition, setDisposition] = useState<AuditDisposition | 'all'>('all');
  const [category, setCategory] = useState<AuditCategory | 'all'>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => summarizeAuditDispositions(), []);
  const categories = useMemo(
    () => Array.from(new Set(ARCHITECTURE_AUDIT_ITEMS.map((i) => i.category))),
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ARCHITECTURE_AUDIT_ITEMS.filter((item) => {
      if (disposition !== 'all' && item.disposition !== disposition) return false;
      if (category !== 'all' && item.category !== category) return false;
      if (q) {
        const hay = `${item.id} ${item.title} ${item.location} ${item.evidence} ${item.recommendation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [disposition, category, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <h2 className="ds-display text-[15px] font-semibold text-[#ECEFF4]">
            Assignment 1 — Architecture inspection report
          </h2>
          <p className="text-[12.5px] text-[#A6AFBC]">{AUDIT_METADATA.summary}</p>
          <div className="ds-mono text-[11px] text-[#7C8696]">
            Baseline {AUDIT_METADATA.inspectedDate} · {AUDIT_METADATA.storageKeyCount} legacy storage keys ·{' '}
            {AUDIT_METADATA.legacyEventChannelCount} custom events · {AUDIT_METADATA.careerDocSourceFiles} source files
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadTextFile(
              'CAREER_ENGINE_ARCHITECTURE_AUDIT.md',
              renderArchitectureAuditMarkdown(),
              'text/markdown;charset=utf-8'
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#22262C] hover:bg-[#2A2F37] border border-[#2B3038] text-[12px] text-[#ECEFF4] whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export Markdown
        </button>
      </div>

      {/* Disposition bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 border border-[#2B3038] bg-[#1B1E23]">
        {(
          [
            ['all', 'All items', ARCHITECTURE_AUDIT_ITEMS.length, 'text-[#ECEFF4]'],
            ['preserve', 'Preserve', counts.preserve, 'text-[#10B981]'],
            ['repair', 'Repair', counts.repair, 'text-[#D97706]'],
            ['reorganize', 'Reorganize', counts.reorganize, 'text-[#A6AFBC]'],
            ['extend', 'Extend', counts.extend, 'text-[#60A5FA]'],
          ] as const
        ).map(([id, label, count, color], idx) => (
          <button
            key={id}
            type="button"
            onClick={() => setDisposition(id)}
            className={`text-left px-3.5 py-2.5 border-r last:border-r-0 border-b sm:border-b-0 border-[#2B3038] transition-colors cursor-pointer ${
              disposition === id ? 'bg-[#22262C]' : 'hover:bg-[#1E2228]'
            } ${idx === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
          >
            <div className="text-[11px] text-[#7C8696]">{label}</div>
            <div className={`ds-mono text-[18px] font-semibold mt-0.5 ${color}`}>{count}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search findings, modules, or recommendations..."
          className="flex-1 min-w-[220px] px-3 py-1.5 bg-[#1B1E23] border border-[#2B3038] text-[12.5px] text-[#ECEFF4] placeholder-[#7C8696] focus:outline-none focus:border-[#2563EB]"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as AuditCategory | 'all')}
          aria-label="Filter audit category"
          className="px-2.5 py-1.5 bg-[#1B1E23] border border-[#2B3038] text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#2563EB]"
        >
          <option value="all">All 8 audit areas</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      <div className="border border-[#2B3038] bg-[#1B1E23] divide-y divide-[#2B3038]">
        {filtered.map((item) => (
          <div key={item.id} className="p-4 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-[11px] text-[#7C8696]">
                <span className="ds-mono text-[#A6AFBC]">{item.id}</span>
                <span className="mx-1.5">·</span>
                <span className={`uppercase font-semibold tracking-[0.04em] ${dispositionTone(item.disposition)}`}>
                  {item.disposition}
                </span>
                <span className="mx-1.5">·</span>
                <span>{item.category}</span>
                <span className="mx-1.5">·</span>
                <span className={item.status === 'Resolved in V2' ? 'text-[#10B981]' : 'text-[#A6AFBC]'}>
                  {item.status}
                </span>
              </div>
              <span className="text-[11px] text-[#7C8696] capitalize">
                Severity: {item.severity}
              </span>
            </div>

            <h3 className="text-[13.5px] font-medium text-[#ECEFF4]">{item.title}</h3>
            <div className="ds-mono text-[11px] text-[#7C8696] break-all">{item.location}</div>
            <p className="text-[12px] text-[#A6AFBC] pt-0.5">{item.evidence}</p>
            <div className="text-[12px] text-[#A6AFBC]">
              <span className="text-[#7C8696]">Risk:</span> {item.risk}
            </div>
            <div className="text-[12px] text-[#ECEFF4]">
              <span className="text-[#7C8696]">Action:</span> {item.recommendation}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="px-4 py-8 text-center text-[12.5px] text-[#7C8696]">
            No audit items match that search query.
          </div>
        )}
      </div>
    </div>
  );
};
