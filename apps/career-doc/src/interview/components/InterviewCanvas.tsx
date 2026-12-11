import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  Frame,
  Hand,
  Link2,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Plus,
  Square,
  StickyNote,
  Trash2,
  Type,
} from 'lucide-react';
import {
  buildCanvasTemplate,
  CANVAS_CATEGORIES,
  CANVAS_CATEGORY_STYLE,
  CanvasTemplateId,
} from '../constants';
import { makeId, triggerTextDownload } from '../storage';
import {
  CanvasCategory,
  CanvasConvertTarget,
  CanvasNode,
  CanvasNodeKind,
  CanvasState,
  CanvasTool,
} from '../types';

interface InterviewCanvasProps {
  canvas: CanvasState;
  sessionLabel: string;
  onChange: (next: CanvasState) => void;
  onConvertNote: (node: CanvasNode, target: CanvasConvertTarget) => void;
  onNotify: (type: 'success' | 'info', text: string) => void;
}

const CONVERT_TARGETS: Array<{ id: CanvasConvertTarget; label: string; hint: string }> = [
  { id: 'requirement', label: 'Employer requirement', hint: 'Overview' },
  { id: 'question', label: 'Interview question', hint: 'Q&A bank' },
  { id: 'employer-response', label: 'Employer response', hint: 'Review' },
  { id: 'gap', label: 'Qualification gap', hint: 'Private' },
  { id: 'concern', label: 'Professional concern', hint: 'Private' },
  { id: 'opportunity', label: 'Career opportunity', hint: 'Overview' },
  { id: 'follow-up', label: 'Follow-up question', hint: 'Follow-up' },
  { id: 'task', label: 'Actionable task', hint: 'Synced' },
];

type DragMode =
  | { type: 'pan'; startX: number; startY: number; origX: number; origY: number }
  | { type: 'node'; id: string; startX: number; startY: number; origX: number; origY: number }
  | { type: 'resize'; id: string; startX: number; startY: number; origW: number; origH: number };

export const InterviewCanvas: React.FC<InterviewCanvasProps> = ({
  canvas,
  sessionLabel,
  onChange,
  onConvertNote,
  onNotify,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const latestCanvasRef = useRef(canvas);
  latestCanvasRef.current = canvas;

  const [tool, setTool] = useState<CanvasTool>('select');
  const [activeCategory, setActiveCategory] = useState<CanvasCategory>('General');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const dragRef = useRef<DragMode | null>(null);

  const selectedNode = useMemo(
    () => canvas.notes.find((n) => n.id === selectedId) || null,
    [canvas.notes, selectedId]
  );

  const sortedNodes = useMemo(() => {
    // Keep frames behind regular notes/shapes
    return [...canvas.notes].sort((a, b) => {
      if (a.kind === 'frame' && b.kind !== 'frame') return -1;
      if (a.kind !== 'frame' && b.kind === 'frame') return 1;
      return 0;
    });
  }, [canvas.notes]);

  const updateView = useCallback(
    (patch: Partial<CanvasState['view']>) => {
      const cur = latestCanvasRef.current;
      onChange({
        ...cur,
        view: {
          x: patch.x ?? cur.view.x,
          y: patch.y ?? cur.view.y,
          z: Math.max(0.35, Math.min(2, Number((patch.z ?? cur.view.z).toFixed(2)))),
        },
      });
    },
    [onChange]
  );

  const fitToNotes = useCallback(() => {
    const cur = latestCanvasRef.current;
    const stage = stageRef.current;
    if (!stage || cur.notes.length === 0) {
      updateView({ x: 0, y: 0, z: 1 });
      return;
    }
    const rect = stage.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of cur.notes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    const pad = 48;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const availW = Math.max(180, rect.width - 52);
    const availH = Math.max(140, rect.height - 44);
    const z = Math.max(0.35, Math.min(1.25, Math.min(availW / contentW, availH / contentH)));
    const x = Math.round((availW - (maxX - minX) * z) / 2 - minX * z + 42);
    const y = Math.round((availH - (maxY - minY) * z) / 2 - minY * z + 12);
    updateView({ x, y, z });
  }, [updateView]);

  const addNode = useCallback(
    (kind: CanvasNodeKind) => {
      const cur = latestCanvasRef.current;
      const stage = stageRef.current;
      const rect = stage?.getBoundingClientRect();
      const offset = (cur.notes.length % 7) * 24;
      const centerX = rect ? (rect.width * 0.45 - cur.view.x) / cur.view.z : 120;
      const centerY = rect ? (rect.height * 0.35 - cur.view.y) / cur.view.z : 90;
      const defaults: Record<CanvasNodeKind, { w: number; h: number; text: string }> = {
        sticky: { w: 208, h: 112, text: '' },
        text: { w: 196, h: 64, text: 'Label or quick note' },
        shape: { w: 196, h: 88, text: 'Step or concept' },
        frame: { w: 380, h: 240, text: 'Group frame' },
      };
      const spec = defaults[kind];
      const node: CanvasNode = {
        id: makeId('cn'),
        kind,
        category: activeCategory,
        text: spec.text,
        x: Math.round(centerX - spec.w / 2 + offset),
        y: Math.round(centerY - spec.h / 2 + offset),
        w: spec.w,
        h: spec.h,
      };
      onChange({ ...cur, notes: [...cur.notes, node] });
      setSelectedId(node.id);
      setTool('select');
    },
    [activeCategory, onChange]
  );

  const updateNode = useCallback(
    (id: string, patch: Partial<CanvasNode>) => {
      const cur = latestCanvasRef.current;
      onChange({
        ...cur,
        notes: cur.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      });
    },
    [onChange]
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const cur = latestCanvasRef.current;
    onChange({
      ...cur,
      notes: cur.notes.filter((n) => n.id !== selectedId),
      links: cur.links.filter((l) => l.from !== selectedId && l.to !== selectedId),
    });
    setSelectedId(null);
    setLinkSourceId((prev) => (prev === selectedId ? null : prev));
    setConvertOpen(false);
  }, [onChange, selectedId]);

  const handleCategoryChange = (cat: CanvasCategory) => {
    setActiveCategory(cat);
    if (selectedId) {
      updateNode(selectedId, { category: cat });
    }
  };

  const handleNodeSelect = (id: string) => {
    if (tool === 'connect') {
      if (!linkSourceId) {
        setLinkSourceId(id);
        setSelectedId(id);
        return;
      }
      if (linkSourceId === id) {
        setLinkSourceId(null);
        return;
      }
      const cur = latestCanvasRef.current;
      const existing = cur.links.find(
        (l) =>
          (l.from === linkSourceId && l.to === id) ||
          (l.from === id && l.to === linkSourceId)
      );
      const nextLinks = existing
        ? cur.links.filter((l) => l.id !== existing.id)
        : [...cur.links, { id: makeId('cl'), from: linkSourceId, to: id }];
      onChange({ ...cur, links: nextLinks });
      setLinkSourceId(null);
      setSelectedId(id);
      return;
    }
    setSelectedId(id);
    const found = canvas.notes.find((n) => n.id === id);
    if (found) setActiveCategory(found.category);
  };

  const insertTemplate = (templateId: CanvasTemplateId, label: string) => {
    const cur = latestCanvasRef.current;
    const tpl = buildCanvasTemplate(templateId);
    const maxY = cur.notes.reduce((m, n) => Math.max(m, n.y + n.h), 0);
    const shiftY = cur.notes.length > 0 ? maxY + 56 : 0;
    const shifted = tpl.notes.map((n) => ({ ...n, y: n.y + shiftY }));
    onChange({
      ...cur,
      notes: [...cur.notes, ...shifted],
      links: [...cur.links, ...tpl.links],
    });
    setMoreOpen(false);
    onNotify('success', `Inserted ${label} template.`);
    window.requestAnimationFrame(() => fitToNotes());
  };

  const exportMarkdown = () => {
    const cur = latestCanvasRef.current;
    const nodeById = new Map(cur.notes.map((n) => [n.id, n]));
    const lines = [
      `# Interview Canvas — ${sessionLabel || 'Session'}`,
      `_Private visual notes · ${cur.notes.length} items · ${cur.links.length} links_`,
      '',
    ];
    for (const cat of CANVAS_CATEGORIES) {
      const group = cur.notes.filter((n) => n.category === cat);
      if (group.length === 0) continue;
      lines.push(`## ${cat}`);
      for (const n of group) {
        lines.push(`- (${n.kind}) ${n.text.replace(/\r?\n+/g, ' ').trim() || 'Untitled note'}`);
      }
      lines.push('');
    }
    if (cur.links.length > 0) {
      lines.push('## Connections');
      for (const l of cur.links) {
        const a = nodeById.get(l.from)?.text.split('\n')[0] || l.from;
        const b = nodeById.get(l.to)?.text.split('\n')[0] || l.to;
        lines.push(`- ${a} → ${b}`);
      }
      lines.push('');
    }
    triggerTextDownload('interview-canvas-notes.md', lines.join('\n'));
    setMoreOpen(false);
    onNotify('success', 'Exported canvas notes as Markdown.');
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const cur = latestCanvasRef.current;
      if (drag.type === 'pan') {
        onChange({
          ...cur,
          view: {
            ...cur.view,
            x: Math.round(drag.origX + (e.clientX - drag.startX)),
            y: Math.round(drag.origY + (e.clientY - drag.startY)),
          },
        });
      } else if (drag.type === 'node') {
        const dx = (e.clientX - drag.startX) / cur.view.z;
        const dy = (e.clientY - drag.startY) / cur.view.z;
        onChange({
          ...cur,
          notes: cur.notes.map((n) =>
            n.id === drag.id
              ? { ...n, x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) }
              : n
          ),
        });
      } else if (drag.type === 'resize') {
        const dx = (e.clientX - drag.startX) / cur.view.z;
        const dy = (e.clientY - drag.startY) / cur.view.z;
        onChange({
          ...cur,
          notes: cur.notes.map((n) =>
            n.id === drag.id
              ? {
                  ...n,
                  w: Math.max(132, Math.round(drag.origW + dx)),
                  h: Math.max(54, Math.round(drag.origH + dy)),
                }
              : n
          ),
        });
      }
    };
    const handlePointerUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [onChange]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-canvas-node]') || target.closest('[data-canvas-chrome]')) return;
    setMoreOpen(false);
    setConvertOpen(false);
    setConfirmClear(false);
    setSelectedId(null);
    if (tool === 'pan' || e.button === 1 || e.button === 0) {
      dragRef.current = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origX: canvas.view.x,
        origY: canvas.view.y,
      };
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      updateView({ z: canvas.view.z + delta });
    }
  };

  const nodeMap = useMemo(() => new Map(canvas.notes.map((n) => [n.id, n])), [canvas.notes]);

  return (
    <div className="flex flex-col h-full min-h-[260px] bg-[#121417] text-[#ECEFF4] select-none">
      {/* Slim contextual toolbar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-[#2B3038] bg-[#181B20] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <select
            aria-label="Note category"
            value={activeCategory}
            onChange={(e) => handleCategoryChange(e.target.value as CanvasCategory)}
            className="h-7 px-2 rounded bg-[#22262C] border border-[#323842] text-[12px] text-[#ECEFF4] focus-visible:outline-none focus-visible:border-[#10B981]"
          >
            {CANVAS_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="relative">
            <button
              type="button"
              disabled={!selectedNode}
              onClick={() => {
                setConvertOpen((v) => !v);
                setMoreOpen(false);
              }}
              className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2A2F38] disabled:opacity-40 disabled:pointer-events-none border border-[#323842] text-[11.5px] text-[#DCE1E9] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              title="Convert selected note into a structured interview record"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Convert to</span>
            </button>
            {convertOpen && selectedNode && (
              <div className="absolute left-0 top-8 z-40 w-56 rounded-md bg-[#1B1E23] border border-[#343B46] shadow-xl py-1">
                <div className="px-2.5 py-1 text-[11px] text-[#8892A2] border-b border-[#2B3038]">
                  Promote note into record
                </div>
                {CONVERT_TARGETS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onConvertNote(selectedNode, t.id);
                      setConvertOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="truncate">{t.label}</span>
                    <span className="text-[11px] text-[#7F8998] shrink-0">{t.hint}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 relative shrink-0">
          {tool === 'connect' && (
            <span className="text-[11px] text-[#34D399] whitespace-nowrap">
              {linkSourceId ? 'Click second note' : 'Pick start note'}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setMoreOpen((v) => !v);
              setConvertOpen(false);
            }}
            aria-label="Canvas options"
            className="h-7 px-2 rounded bg-[#22262C] hover:bg-[#2A2F38] border border-[#323842] text-[11.5px] text-[#DCE1E9] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
            <span>Templates</span>
          </button>
          {moreOpen && (
            <div className="absolute right-0 top-8 z-40 w-56 rounded-md bg-[#1B1E23] border border-[#343B46] shadow-xl py-1">
              <div className="px-2.5 py-1 text-[11px] text-[#8892A2] border-b border-[#2B3038]">
                Insert diagram template
              </div>
              <button
                type="button"
                onClick={() => insertTemplate('breakdown', 'Interview breakdown')}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
              >
                Interview breakdown
              </button>
              <button
                type="button"
                onClick={() => insertTemplate('star-map', 'STAR story map')}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
              >
                STAR story map
              </button>
              <button
                type="button"
                onClick={() => insertTemplate('company-research', 'Company research')}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
              >
                Company research map
              </button>
              <button
                type="button"
                onClick={() => insertTemplate('offer-compare', 'Offer comparison')}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
              >
                Offer decision frame
              </button>
              <div className="my-1 border-t border-[#2B3038]" />
              <button
                type="button"
                onClick={exportMarkdown}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#9AA4B2]" />
                <span>Export Markdown</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  updateView({ x: 0, y: 0, z: 1 });
                  setMoreOpen(false);
                }}
                className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#ECEFF4] hover:bg-[#262B33] cursor-pointer"
              >
                Reset view
              </button>
              {canvas.notes.length > 0 && (
                <>
                  <div className="my-1 border-t border-[#2B3038]" />
                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="w-full px-2.5 py-1.5 text-left text-[12px] text-[#F598A1] hover:bg-[#2B1B1D] cursor-pointer"
                    >
                      Clear canvas…
                    </button>
                  ) : (
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-[#2B1B1D]">
                      <span className="text-[11px] text-[#F598A1]">Remove all?</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onChange({ notes: [], links: [], view: { x: 0, y: 0, z: 1 } });
                            setSelectedId(null);
                            setLinkSourceId(null);
                            setConfirmClear(false);
                            setMoreOpen(false);
                          }}
                          className="px-2 py-0.5 rounded bg-[#7A3139] text-[11px] text-white cursor-pointer"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="px-1.5 py-0.5 text-[11px] text-[#CBD2DC] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Stage */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onWheel={handleWheel}
        className={`relative flex-1 overflow-hidden iw-canvas-dots ${
          tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
      >
        {/* Compact vertical left tool rail */}
        <div
          data-canvas-chrome
          role="toolbar"
          aria-label="Canvas drawing tools"
          className="absolute left-2.5 top-2.5 z-20 flex flex-col gap-1 p-1 rounded-md bg-[#1B1E23]/95 border border-[#2F3540]"
        >
          <button
            type="button"
            title="Select and move"
            aria-label="Select and move"
            onClick={() => {
              setTool('select');
              setLinkSourceId(null);
            }}
            className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer transition-colors ${
              tool === 'select'
                ? 'bg-[#10B981]/20 text-[#34D399]'
                : 'text-[#A6AFBC] hover:bg-[#262B33] hover:text-white'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Pan canvas"
            aria-label="Pan canvas"
            onClick={() => {
              setTool('pan');
              setLinkSourceId(null);
            }}
            className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer transition-colors ${
              tool === 'pan'
                ? 'bg-[#10B981]/20 text-[#34D399]'
                : 'text-[#A6AFBC] hover:bg-[#262B33] hover:text-white'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
          </button>
          <div className="h-px bg-[#2B3038] my-0.5" />
          <button
            type="button"
            title="Add sticky note"
            aria-label="Add sticky note"
            onClick={() => addNode('sticky')}
            className="w-7 h-7 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Add plain text"
            aria-label="Add plain text"
            onClick={() => addNode('text')}
            className="w-7 h-7 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Type className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Add diagram shape"
            aria-label="Add diagram shape"
            onClick={() => addNode('shape')}
            className="w-7 h-7 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Add dashed frame"
            aria-label="Add dashed frame"
            onClick={() => addNode('frame')}
            className="w-7 h-7 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Frame className="w-3.5 h-3.5" />
          </button>
          <div className="h-px bg-[#2B3038] my-0.5" />
          <button
            type="button"
            title="Connect two notes"
            aria-label="Connect two notes"
            onClick={() => {
              setTool((prev) => (prev === 'connect' ? 'select' : 'connect'));
              setLinkSourceId(null);
            }}
            className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer transition-colors ${
              tool === 'connect'
                ? 'bg-[#10B981]/20 text-[#34D399]'
                : 'text-[#A6AFBC] hover:bg-[#262B33] hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Delete selected item"
            aria-label="Delete selected item"
            disabled={!selectedId}
            onClick={deleteSelected}
            className="w-7 h-7 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#2B1B1D] hover:text-[#F598A1] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Empty state */}
        {canvas.notes.length === 0 && (
          <div
            data-canvas-chrome
            className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none"
          >
            <p className="text-[13px] font-medium text-[#D2D8E0]">Visual interview canvas</p>
            <p className="text-[12px] text-[#7F8998] mt-1 max-w-[260px]">
              Map requirements, live answers, and follow-ups, then convert any note into a session record.
            </p>
            <div className="flex items-center gap-2 mt-3 pointer-events-auto">
              <button
                type="button"
                onClick={() => addNode('sticky')}
                className="px-3 py-1.5 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] font-medium text-white cursor-pointer whitespace-nowrap"
              >
                Add sticky note
              </button>
              <button
                type="button"
                onClick={() => insertTemplate('breakdown', 'Interview breakdown')}
                className="px-3 py-1.5 rounded bg-[#22262C] hover:bg-[#2B3038] border border-[#343B46] text-[12px] text-[#DCE1E9] cursor-pointer whitespace-nowrap"
              >
                Load breakdown
              </button>
            </div>
          </div>
        )}

        {/* World layer */}
        <div
          style={{
            transform: `translate(${canvas.view.x}px, ${canvas.view.y}px) scale(${canvas.view.z})`,
            transformOrigin: '0 0',
          }}
          className="absolute inset-0"
        >
          {/* SVG connectors */}
          <svg
            className="absolute overflow-visible pointer-events-none"
            width="1"
            height="1"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="iw-arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="3.5"
                orient="auto"
              >
                <path d="M0,0 L7,3.5 L0,7 Z" fill="#5D6778" />
              </marker>
            </defs>
            {canvas.links.map((link) => {
              const a = nodeMap.get(link.from);
              const b = nodeMap.get(link.to);
              if (!a || !b) return null;
              const x1 = a.x + a.w / 2;
              const y1 = a.y + a.h / 2;
              const x2 = b.x + b.w / 2;
              const y2 = b.y + b.h / 2;
              return (
                <line
                  key={link.id}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#5D6778"
                  strokeWidth={1.6}
                  markerEnd="url(#iw-arrow)"
                />
              );
            })}
          </svg>

          {/* Nodes */}
          {sortedNodes.map((node) => {
            const palette = CANVAS_CATEGORY_STYLE[node.category] || CANVAS_CATEGORY_STYLE.General;
            const isSelected = node.id === selectedId;
            const isLinkSource = node.id === linkSourceId;
            const isFrame = node.kind === 'frame';
            const isText = node.kind === 'text';

            return (
              <div
                key={node.id}
                data-canvas-node
                onPointerDown={(e) => {
                  e.stopPropagation();
                  handleNodeSelect(node.id);
                  if (tool === 'connect' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
                  dragRef.current = {
                    type: 'node',
                    id: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  };
                }}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.w,
                  height: node.h,
                  backgroundColor: isFrame
                    ? 'rgba(27,30,35,0.42)'
                    : isText
                    ? 'transparent'
                    : palette.surface,
                  borderColor: isLinkSource
                    ? '#10B981'
                    : isSelected
                    ? '#60A5FA'
                    : isText
                    ? 'transparent'
                    : palette.border,
                  borderStyle: isFrame ? 'dashed' : 'solid',
                }}
                className={`absolute flex flex-col border ${
                  node.kind === 'shape' ? 'rounded-xl' : 'rounded-md'
                } ${isSelected ? 'ring-1 ring-[#60A5FA]/60' : ''}`}
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    handleNodeSelect(node.id);
                    if (tool === 'connect') return;
                    dragRef.current = {
                      type: 'node',
                      id: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    };
                  }}
                  className="flex items-center justify-between px-2 py-1 cursor-move shrink-0"
                >
                  <span
                    style={{ color: palette.label }}
                    className="text-[10.5px] font-medium truncate"
                  >
                    {isFrame ? 'Frame' : node.category}
                  </span>
                  {node.category === 'Concern' && (
                    <span className="text-[10px] text-[#F598A1]/80 shrink-0">Private</span>
                  )}
                </div>
                <textarea
                  value={node.text}
                  onFocus={() => handleNodeSelect(node.id)}
                  onChange={(e) => updateNode(node.id, { text: e.target.value })}
                  placeholder={isFrame ? 'Frame title…' : 'Type note…'}
                  className={`flex-1 w-full resize-none bg-transparent px-2 pb-2 text-[12px] leading-[1.45] text-[#ECEFF4] placeholder:text-[#6B7482] focus:outline-none select-text ${
                    isFrame ? 'max-h-7 font-semibold' : ''
                  }`}
                />
                {isSelected && (
                  <div
                    title="Drag to resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        type: 'resize',
                        id: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origW: node.w,
                        origH: node.h,
                      };
                    }}
                    className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize"
                  >
                    <svg viewBox="0 0 12 12" className="w-3 h-3 text-[#7F8998]">
                      <path d="M10 2L2 10M10 6L6 10" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Bottom-left count */}
        <div
          data-canvas-chrome
          className="absolute left-2.5 bottom-2 z-20 text-[11px] text-[#7F8998] iw-mono tabular-nums pointer-events-none"
        >
          {canvas.notes.length} notes · {canvas.links.length} links
        </div>

        {/* Bottom-right zoom & fit controls */}
        <div
          data-canvas-chrome
          className="absolute right-2.5 bottom-2 z-20 flex items-center gap-0.5 p-0.5 rounded bg-[#1B1E23]/95 border border-[#2F3540]"
        >
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => updateView({ z: canvas.view.z - 0.15 })}
            className="w-6 h-6 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-1.5 text-[11px] text-[#DCE1E9] iw-mono tabular-nums">
            {Math.round(canvas.view.z * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => updateView({ z: canvas.view.z + 0.15 })}
            className="w-6 h-6 rounded flex items-center justify-center text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Fit to notes"
            title="Fit to notes"
            onClick={fitToNotes}
            className="h-6 px-1.5 rounded flex items-center gap-1 text-[11px] text-[#A6AFBC] hover:bg-[#262B33] hover:text-white cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>
      </div>
    </div>
  );
};
