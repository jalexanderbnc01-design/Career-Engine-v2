import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Copy, Download, Send, X } from 'lucide-react';
import type { CanonicalProfileState } from '../types/profile';
import { getCompiledProfile } from '../store/profileStore';

interface CompiledContextPanelProps {
  state: CanonicalProfileState;
  onCopy: (text: string, label: string) => void;
  onDownloadJson: (jsonText: string) => void;
  onTransmitToAi: (targetRoleId: string, activeJobId?: string) => void;
  onBack?: () => void;
}

export function CompiledContextPanel({
  state,
  onCopy,
  onDownloadJson,
  onTransmitToAi,
  onBack,
}: CompiledContextPanelProps) {
  const [roleId, setRoleId] = useState(state.selectedTargetRoleId);
  const [jobId, setJobId] = useState<string>('');

  useEffect(() => {
    setRoleId(state.selectedTargetRoleId);
  }, [state.selectedTargetRoleId]);

  const compiled = useMemo(
    () => getCompiledProfile(state, roleId || undefined, jobId || undefined),
    [state, roleId, jobId]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#f1f3f5] tracking-tight">
              Compiled Context Packet
            </h2>
            <code className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[#202228] border border-[#282b34] text-[#60a5fa]">
              getCompiledProfile()
            </code>
          </div>
          <p className="text-xs text-[#949ba6] mt-0.5">
            Every edit, pinned Notion note, skill weight boost, or approved AI insight updates this live context packet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onCopy(`${compiled.systemPrompt}\n\n${compiled.jsonText}`, 'Copied System Prompt + JSON packet')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Prompt + JSON
          </button>
          <button
            type="button"
            onClick={() => onDownloadJson(compiled.jsonText)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#f1f3f5] cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => onTransmitToAi(roleId, jobId || undefined)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Send to AI Desk
          </button>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#202228] hover:bg-[#272a32] border border-[#282b34] text-[#d0d5dd] cursor-pointer transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Profile
            </button>
          )}
        </div>
      </div>

      {/* Target Scope Bar */}
      <div className="bg-[#18191e] border border-[#282b34] rounded-md p-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-[#949ba6]">
          <span className="font-mono-tabular text-[11px] uppercase">Target Role</span>
          <select
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            className="bg-[#111215] border border-[#282b34] rounded px-2.5 py-1 text-xs text-[#f1f3f5] font-medium focus:outline-none focus:border-[#2e6ff2]"
          >
            {state.targetRoles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-xs text-[#949ba6]">
          <span className="font-mono-tabular text-[11px] uppercase">Active Job Scope</span>
          <select
            value={jobId}
            onChange={(e) => setJobId(e.target.value)}
            className="bg-[#111215] border border-[#282b34] rounded px-2.5 py-1 text-xs text-[#f1f3f5] font-medium focus:outline-none focus:border-[#2e6ff2] max-w-[280px]"
          >
            <option value="">
              Target Settings ({state.targetSettings.jobTitle || 'Default'})
            </option>
            {state.savedJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title} — {j.company}
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-3 font-mono-tabular text-[11px]">
          <span className="text-cyan-400">
            Coverage: {compiled.targetRole.weightedCoveragePct}% ({compiled.targetRole.requiredMet}/{compiled.targetRole.requiredTotal})
          </span>
          <span className="text-[#949ba6]">~{compiled.estimatedTokens.toLocaleString()} tokens</span>
        </div>
      </div>

      {/* Dual Code Panes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#18191e] border border-[#282b34] rounded-md overflow-hidden flex flex-col">
          <div className="bg-[#202228] border-b border-[#282b34] px-3.5 py-2 flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-[11px] font-semibold text-violet-400 uppercase tracking-wide">
              Slate AI System Prompt Injection
            </span>
            <button
              type="button"
              onClick={() => onCopy(compiled.systemPrompt, 'Copied Slate AI System Prompt')}
              className="font-mono-tabular text-[10px] text-[#949ba6] hover:text-white cursor-pointer"
            >
              COPY
            </button>
          </div>
          <pre className="p-3.5 font-mono-tabular text-[11.5px] leading-relaxed text-[#d0d5dd] whitespace-pre-wrap overflow-y-auto max-h-[480px]">
            {compiled.systemPrompt}
          </pre>
        </div>

        <div className="bg-[#18191e] border border-[#282b34] rounded-md overflow-hidden flex flex-col">
          <div className="bg-[#202228] border-b border-[#282b34] px-3.5 py-2 flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-[11px] font-semibold text-emerald-400 uppercase tracking-wide">
              Canonical Master Profile JSON
            </span>
            <button
              type="button"
              onClick={() => onCopy(compiled.jsonText, 'Copied master_profile.json')}
              className="font-mono-tabular text-[10px] text-[#949ba6] hover:text-white cursor-pointer"
            >
              COPY
            </button>
          </div>
          <pre className="p-3.5 font-mono-tabular text-[11.5px] leading-relaxed text-[#d0d5dd] whitespace-pre-wrap overflow-y-auto max-h-[480px]">
            {compiled.jsonText}
          </pre>
        </div>
      </div>
    </div>
  );
}

interface CompiledContextModalProps extends Omit<CompiledContextPanelProps, 'onBack'> {
  isOpen: boolean;
  onClose: () => void;
}

export function CompiledContextModal({
  isOpen,
  onClose,
  ...panelProps
}: CompiledContextModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Inspect Compiled Context Packet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[#111215] border border-[#282b34] rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="bg-[#18191e] border-b border-[#282b34] px-5 py-3 flex items-center justify-between gap-3 shrink-0">
          <span className="font-mono-tabular text-xs font-semibold text-[#f1f3f5] uppercase tracking-wider">
            Live Context Inspector
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close context inspector"
            className="p-1.5 rounded text-[#949ba6] hover:text-white hover:bg-[#272a32] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <CompiledContextPanel {...panelProps} />
        </div>
      </div>
    </div>
  );
}
