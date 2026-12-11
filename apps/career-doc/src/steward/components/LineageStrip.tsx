import React, { useState } from 'react';
import { ArrowRight, Link2, Unlink } from 'lucide-react';
import { resolveWorkspaceLineage } from '../../core/intelligence/recordGraph';
import type {
  CoreSnapshot,
  LineageNodeSlot,
  RecordEntityType,
  StewardViewId,
} from '../../core/types';

export interface LineageStripProps {
  snapshot: CoreSnapshot;
  anchor: {
    type: RecordEntityType;
    id: string;
    company?: string;
    roleTitle?: string;
    title?: string;
  };
  onNavigateView: (view: StewardViewId, itemId?: string) => void;
  onNavigateTab?: (tabId: string) => void;
  onQueueLink: (input: {
    fromType: RecordEntityType;
    fromId: string;
    fromLabel: string;
    toType: RecordEntityType;
    toId: string;
    toLabel: string;
    relation?: string;
  }) => void;
  onQueueUnlink: (linkId: string) => void;
  compact?: boolean;
}

export const LineageStrip: React.FC<LineageStripProps> = ({
  snapshot,
  anchor,
  onNavigateView,
  onNavigateTab,
  onQueueLink,
  onQueueUnlink,
  compact = false,
}) => {
  const [editingSlot, setEditingSlot] = useState<RecordEntityType | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState('');

  const chain = resolveWorkspaceLineage(anchor, {
    opportunities: snapshot.jobReport?.rankedOpportunities || [],
    applications: snapshot.graph?.applications.items || [],
    resumeVersions: snapshot.resumeVersions,
    coverLetters: snapshot.coverLetters,
    packages: snapshot.savedPackages,
    interviews: snapshot.interviewSessions,
    routes: snapshot.careerRoutes,
    links: snapshot.recordLinks,
  });

  const optionsForType = (
    entityType: RecordEntityType
  ): Array<{ id: string; label: string }> => {
    switch (entityType) {
      case 'opportunity':
        return (snapshot.jobReport?.rankedOpportunities || []).map((o) => ({
          id: o.id,
          label: `${o.title} @ ${o.company}`,
        }));
      case 'application':
        return (snapshot.graph?.applications.items || []).map((a) => ({
          id: a.id,
          label: `${a.role} @ ${a.company} (${a.status})`,
        }));
      case 'resume-version':
        return snapshot.resumeVersions.map((v) => ({
          id: v.id,
          label: `${v.label} (v${v.versionNumber} · ${v.status})`,
        }));
      case 'cover-letter':
        return snapshot.coverLetters.map((c) => ({
          id: c.id,
          label: `${c.title} (rev ${c.activeRevision})`,
        }));
      case 'package':
        return snapshot.savedPackages.map((p) => ({
          id: p.id,
          label: `${p.roleTitle} @ ${p.company} (${p.status || 'draft'})`,
        }));
      case 'interview':
        return snapshot.interviewSessions.map((i) => ({
          id: i.id,
          label: `${i.position} @ ${i.company}`,
        }));
      case 'career-route':
        return snapshot.careerRoutes.map((r) => ({
          id: r.id,
          label: r.isActive ? `${r.name} (active)` : r.name,
        }));
      default:
        return [];
    }
  };

  const handleSlotOpen = (slot: LineageNodeSlot) => {
    if (!slot.linked) return;
    if (slot.stewardView) {
      onNavigateView(slot.stewardView, slot.stewardItemId);
    } else if (slot.workspaceTabId && onNavigateTab) {
      onNavigateTab(slot.workspaceTabId);
    }
  };

  const handleConfirmLink = (slotType: RecordEntityType) => {
    const opts = optionsForType(slotType);
    const chosen = opts.find((o) => o.id === selectedTargetId);
    if (!chosen) return;
    onQueueLink({
      fromType: anchor.type,
      fromId: anchor.id,
      fromLabel: chain.anchorTitle,
      toType: slotType,
      toId: chosen.id,
      toLabel: chosen.label,
      relation: `${anchor.type}-to-${slotType}`,
    });
    setEditingSlot(null);
    setSelectedTargetId('');
  };

  const linkableTypes = new Set<RecordEntityType>([
    'opportunity',
    'application',
    'resume-version',
    'cover-letter',
    'package',
    'interview',
    'career-route',
  ]);

  const activeOptions = editingSlot ? optionsForType(editingSlot) : [];

  return (
    <section className="border-t border-b border-[#2B3038] py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="font-medium text-[#ECEFF4]">Cross-workspace progression</span>
        <span className="ds-mono tabular-nums text-[#7C8696]">
          {chain.connectedCount}/{chain.totalSlots} linked · explicit links require approval
        </span>
      </div>

      <div className="flex items-stretch gap-1 overflow-x-auto ds-scroll pb-1">
        {chain.slots.map((slot, idx) => {
          const isAnchor = slot.entityType === anchor.type;
          const canNavigate = slot.linked && Boolean(slot.stewardView || (slot.workspaceTabId && onNavigateTab));
          const canLink = !isAnchor && linkableTypes.has(slot.entityType);
          const originLabel =
            slot.origin === 'user-approved'
              ? 'Approved'
              : slot.origin === 'detected-match'
              ? 'Matched'
              : 'Unlinked';

          return (
            <React.Fragment key={slot.entityType}>
              <div
                className={`shrink-0 ${
                  compact ? 'w-[132px]' : 'w-[144px]'
                } px-2.5 py-2 border border-[#2B3038] flex flex-col justify-between gap-1.5 ${
                  isAnchor
                    ? 'bg-[#22262C] border-[#3E4652]'
                    : slot.linked
                    ? 'bg-[#191C21]'
                    : 'bg-[#141619]'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#7C8696]">
                    <span className="truncate">{slot.label}</span>
                  </div>
                  {canNavigate ? (
                    <button
                      type="button"
                      onClick={() => handleSlotOpen(slot)}
                      className="block w-full text-left text-[11.5px] font-medium text-[#60A5FA] hover:underline truncate cursor-pointer"
                      title={slot.recordTitle || slot.label}
                    >
                      {slot.recordTitle || 'Open'}
                    </button>
                  ) : (
                    <div
                      className={`text-[11.5px] truncate ${
                        slot.linked ? 'font-medium text-[#ECEFF4]' : 'text-[#626C7C]'
                      }`}
                      title={slot.recordTitle || 'Not linked'}
                    >
                      {slot.linked ? slot.recordTitle : 'Not linked'}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1 text-[10.5px]">
                  <span
                    className={
                      slot.origin === 'user-approved'
                        ? 'text-[#10B981]'
                        : slot.origin === 'detected-match'
                        ? 'text-[#A6AFBC]'
                        : 'text-[#626C7C]'
                    }
                  >
                    {isAnchor ? 'Current' : originLabel}
                  </span>
                  {canLink && slot.linkId ? (
                    <button
                      type="button"
                      onClick={() => onQueueUnlink(slot.linkId!)}
                      className="inline-flex items-center gap-0.5 text-[#7C8696] hover:text-[#FCA5A5] whitespace-nowrap cursor-pointer"
                      title={`Queue unlink for ${slot.label}`}
                    >
                      <Unlink className="w-2.5 h-2.5" />
                      Unlink
                    </button>
                  ) : canLink ? (
                    <button
                      type="button"
                      onClick={() => {
                        const opts = optionsForType(slot.entityType);
                        setEditingSlot(editingSlot === slot.entityType ? null : slot.entityType);
                        setSelectedTargetId(opts[0]?.id || '');
                      }}
                      className="inline-flex items-center gap-0.5 text-[#A6AFBC] hover:text-[#ECEFF4] whitespace-nowrap cursor-pointer"
                    >
                      <Link2 className="w-2.5 h-2.5" />
                      Link
                    </button>
                  ) : null}
                </div>
              </div>
              {idx < chain.slots.length - 1 && (
                <div className="shrink-0 flex items-center text-[#454D5A]">
                  <ArrowRight className="w-3 h-3" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {editingSlot && (
        <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
          <span className="text-[#A6AFBC] whitespace-nowrap">
            Link {editingSlot.replace('-', ' ')}:
          </span>
          {activeOptions.length === 0 ? (
            <span className="text-[#7C8696]">No saved records available in this workspace yet.</span>
          ) : (
            <>
              <select
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
                className="flex-1 min-w-[200px] max-w-[380px] h-8 px-2 bg-[#141619] border border-[#2B3038] text-[12px] text-[#ECEFF4] focus:outline-none focus:border-[#60A5FA]"
              >
                {activeOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleConfirmLink(editingSlot)}
                disabled={!selectedTargetId}
                className="h-8 px-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-[12px] font-medium whitespace-nowrap cursor-pointer"
              >
                Queue link
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setEditingSlot(null)}
            className="h-8 px-2 text-[#7C8696] hover:text-[#ECEFF4] text-[12px] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
};
