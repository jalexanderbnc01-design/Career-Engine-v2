/**
 * P4-06 — Optional Slate Integration Readiness Adapter Contracts & Registry.
 *
 * Architectural contract:
 * - Default operating mode is `standalone`: Career Engine V2 services are the
 *   sole local authority and all 9 Slate adapters start disabled.
 * - Adapters never activate unless explicitly registered AND enabled by an
 *   external Slate host.
 * - No speculative network requests or direct modifications to Slate occur.
 * - Single-authority guard enforces that duplicate approval or execution
 *   authorities cannot run concurrently.
 */
import type {
  SlateAdapterContract,
  SlateAdapterId,
  SlateAdapterStatusRow,
  SlateOperatingMode,
  SlateRegistrySnapshot,
} from '../types';

export const SUPPORTED_SLATE_CONTRACT_MAJOR = 1;
export const CURRENT_SLATE_CONTRACT_VERSION = '1.0.0';

// Typed domain adapter interfaces for future Slate host integration
export interface SlateAiAdapter extends SlateAdapterContract {
  id: 'slate-ai';
  complete?: (req: {
    systemPrompt: string;
    userPrompt: string;
    timeoutMs: number;
    roleLabel?: string;
    signal?: AbortSignal;
  }) => Promise<{ text: string; providerLabel: string; latencyMs: number } | null>;
}

export interface SlateApprovalManagerAdapter extends SlateAdapterContract {
  id: 'slate-approval-manager';
  submitForApproval?: (req: {
    proposalId: string;
    title: string;
    domain: string;
    riskTier: 'low' | 'medium';
    summary: string;
  }) => Promise<{ accepted: boolean; externalTicketId?: string }>;
}

export interface SlateAutomationManagerAdapter extends SlateAdapterContract {
  id: 'slate-automation-manager';
  dispatchAuthorizedAction?: (req: {
    proposalId: string;
    actionType: string;
    authorizationToken: string;
    targetKeys: string[];
  }) => Promise<{ ok: boolean; detail: string }>;
}

export interface SlateCalendarAdapter extends SlateAdapterContract {
  id: 'slate-calendar';
  proposeReminder?: (req: {
    title: string;
    isoDate: string;
    notes: string;
    sourceRef: string;
  }) => Promise<{ scheduled: boolean; eventId?: string }>;
}

export interface SlateNotesAdapter extends SlateAdapterContract {
  id: 'slate-notes';
  exportNote?: (req: {
    title: string;
    markdown: string;
    tags: string[];
  }) => Promise<{ saved: boolean; noteId?: string }>;
}

export interface SlateWorkspaceAdapter extends SlateAdapterContract {
  id: 'slate-workspace';
  navigateSurface?: (req: { surfaceId: string; itemId?: string }) => boolean;
}

export interface SlateDataManagerAdapter extends SlateAdapterContract {
  id: 'slate-data-manager';
  readNamespace?: (key: string) => string | null;
  writeNamespace?: (key: string, value: string, authorizationToken: string) => void;
}

export interface SlateRegimenAdapter extends SlateAdapterContract {
  id: 'slate-regimen';
  publishChecklistItems?: (req: {
    groupTitle: string;
    items: Array<{ id: string; label: string; dueHint?: string }>;
  }) => Promise<{ publishedCount: number }>;
}

export interface SlateHostAdapter extends SlateAdapterContract {
  id: 'slate-host';
  hostVersion?: string;
  notify?: (kind: 'info' | 'success' | 'error', message: string) => void;
}

export type AnySlateAdapter =
  | SlateAiAdapter
  | SlateApprovalManagerAdapter
  | SlateAutomationManagerAdapter
  | SlateCalendarAdapter
  | SlateNotesAdapter
  | SlateWorkspaceAdapter
  | SlateDataManagerAdapter
  | SlateRegimenAdapter
  | SlateHostAdapter;

interface SlateAdapterBlueprint {
  id: SlateAdapterId;
  name: string;
  purpose: string;
  requiredPermissions: string[];
  standaloneFallback: string;
}

export const SLATE_ADAPTER_BLUEPRINTS: readonly SlateAdapterBlueprint[] = [
  {
    id: 'slate-ai',
    name: 'Slate AI',
    purpose: 'Routes read-only specialist prompts and summaries through a host-governed AI gateway.',
    requiredPermissions: ['ai:complete-readonly'],
    standaloneFallback: 'Shared local aiCompletion gateway + deterministic fallback',
  },
  {
    id: 'slate-approval-manager',
    name: 'Slate Approval Manager',
    purpose: 'Delegates explicit write approval review tickets to a unified Slate approval inbox (sole approval authority when enabled).',
    requiredPermissions: ['approvals:submit', 'approvals:read-decision'],
    standaloneFallback: 'Career Engine ApprovalStore (default sole authority)',
  },
  {
    id: 'slate-automation-manager',
    name: 'Slate Automation Manager',
    purpose: 'Delegates authorized, bounded write execution to Slate automation runner (sole execution authority when enabled).',
    requiredPermissions: ['automation:execute-authorized'],
    standaloneFallback: 'Career Engine OperationsExecutor (default sole authority)',
  },
  {
    id: 'slate-calendar',
    name: 'Slate Calendar',
    purpose: 'Optionally proposes manual interview prep and application follow-up reminders.',
    requiredPermissions: ['calendar:propose-event'],
    standaloneFallback: 'Local follow-up cadence indicators + copyable templates',
  },
  {
    id: 'slate-notes',
    name: 'Slate Notes',
    purpose: 'Exports daily/weekly career briefings, decision analyses, and prep packages into Slate notes.',
    requiredPermissions: ['notes:write-export'],
    standaloneFallback: 'Local Markdown / JSON clipboard copy & file download',
  },
  {
    id: 'slate-workspace',
    name: 'Slate Workspace',
    purpose: 'Coordinates cross-surface navigation and deep-link routing inside a Slate host container.',
    requiredPermissions: ['workspace:navigate'],
    standaloneFallback: 'Host shell tab bridge + same-origin postMessage deep-links',
  },
  {
    id: 'slate-data-manager',
    name: 'Slate Data Manager',
    purpose: 'Supplies namespaced storage synchronization while keeping the 7 canonical domain schemas intact.',
    requiredPermissions: ['data:read-career-namespace', 'data:write-authorized'],
    standaloneFallback: 'Browser localStorage repositories + JSON backup/restore',
  },
  {
    id: 'slate-regimen',
    name: 'Slate Regimen',
    purpose: 'Publishes recurring job-search follow-up cadences and Career Plan milestone checklists.',
    requiredPermissions: ['regimen:publish-checklist'],
    standaloneFallback: 'Career Plan milestones + manual prep checklists',
  },
  {
    id: 'slate-host',
    name: 'Slate Host',
    purpose: 'Identifies host version, visibility lifecycle events, and toast/notification handoff.',
    requiredPermissions: ['host:lifecycle', 'host:notify'],
    standaloneFallback: 'Standalone Google AI Studio browser frame bridge',
  },
];

function parseMajorVersion(version: string): number | null {
  const m = (version || '').trim().match(/^(\d+)\./);
  return m ? Number(m[1]) : null;
}

export class SlateAdapterRegistry {
  private mode: SlateOperatingMode = 'standalone';
  private registered = new Map<SlateAdapterId, AnySlateAdapter>();
  private allowConcurrentAuthorityOverride = false;

  getOperatingMode(): SlateOperatingMode {
    return this.mode;
  }

  /**
   * Registers an optional Slate adapter descriptor. Never enables Slate mode
   * implicitly; `configure()` or `register({ ..., enabled: true })` in
   * `slate-integrated` mode is required for delegation.
   */
  register(adapter: AnySlateAdapter): { ok: boolean; reason: string } {
    const known = SLATE_ADAPTER_BLUEPRINTS.some((b) => b.id === adapter.id);
    if (!known) {
      return { ok: false, reason: `Unknown Slate adapter id "${String(adapter.id)}".` };
    }
    const major = parseMajorVersion(adapter.contractVersion);
    if (major !== SUPPORTED_SLATE_CONTRACT_MAJOR) {
      this.registered.set(adapter.id, { ...adapter, enabled: false });
      return {
        ok: false,
        reason: `Contract major version mismatch for ${adapter.id} (received ${adapter.contractVersion}, expected ${SUPPORTED_SLATE_CONTRACT_MAJOR}.x). Kept disabled with standalone fallback.`,
      };
    }
    this.registered.set(adapter.id, adapter);
    return { ok: true, reason: `Registered ${adapter.id} v${adapter.contractVersion}.` };
  }

  unregister(id: SlateAdapterId): void {
    this.registered.delete(id);
    if (this.mode === 'slate-integrated' && this.getActiveAdapterIds().length === 0) {
      this.mode = 'standalone';
    }
  }

  setOperatingMode(
    nextMode: SlateOperatingMode,
    options?: { localApprovalActive?: boolean; localExecutionActive?: boolean }
  ): { ok: boolean; mode: SlateOperatingMode; reason: string } {
    if (nextMode === 'standalone') {
      this.mode = 'standalone';
      this.allowConcurrentAuthorityOverride = false;
      return {
        ok: true,
        mode: 'standalone',
        reason: 'Standalone mode active. Career Engine remains sole local authority.',
      };
    }
    const approvalAdapter = this.registered.get('slate-approval-manager');
    const automationAdapter = this.registered.get('slate-automation-manager');
    if (approvalAdapter?.enabled && options?.localApprovalActive) {
      return {
        ok: false,
        mode: this.mode,
        reason:
          'Refused slate-integrated activation: dual approval authority detected (both Career Engine ApprovalStore and Slate Approval Manager marked active).',
      };
    }
    if (automationAdapter?.enabled && options?.localExecutionActive) {
      return {
        ok: false,
        mode: this.mode,
        reason:
          'Refused slate-integrated activation: dual execution authority detected (both Career Engine OperationsExecutor and Slate Automation Manager marked active).',
      };
    }
    const enabledCount = Array.from(this.registered.values()).filter(
      (a) => a.enabled && parseMajorVersion(a.contractVersion) === SUPPORTED_SLATE_CONTRACT_MAJOR
    ).length;
    if (enabledCount === 0) {
      return {
        ok: false,
        mode: 'standalone',
        reason: 'Cannot activate slate-integrated mode without at least one compatible enabled Slate adapter.',
      };
    }
    this.mode = 'slate-integrated';
    return {
      ok: true,
      mode: 'slate-integrated',
      reason: `Slate-integrated mode active with ${enabledCount} enabled adapter(s); remaining capabilities use standalone fallback.`,
    };
  }

  getActiveAdapter<T extends AnySlateAdapter>(id: T['id']): T | null {
    if (this.mode !== 'slate-integrated') return null;
    const adapter = this.registered.get(id);
    if (!adapter || !adapter.enabled) return null;
    if (parseMajorVersion(adapter.contractVersion) !== SUPPORTED_SLATE_CONTRACT_MAJOR) return null;
    if (adapter.probe) {
      try {
        const res = adapter.probe();
        if (!res.ok) return null;
      } catch {
        return null;
      }
    }
    return adapter as T;
  }

  hasCapability(id: SlateAdapterId, capability: string): boolean {
    const adapter = this.getActiveAdapter(id as AnySlateAdapter['id']);
    if (!adapter) return false;
    return Array.isArray(adapter.capabilities) && adapter.capabilities.includes(capability);
  }

  private getActiveAdapterIds(): SlateAdapterId[] {
    return SLATE_ADAPTER_BLUEPRINTS.map((b) => b.id).filter(
      (id) => this.getActiveAdapter(id as AnySlateAdapter['id']) !== null
    );
  }

  getSnapshot(): SlateRegistrySnapshot {
    const adapters: SlateAdapterStatusRow[] = SLATE_ADAPTER_BLUEPRINTS.map((bp) => {
      const reg = this.registered.get(bp.id);
      if (!reg) {
        return {
          id: bp.id,
          name: bp.name,
          purpose: bp.purpose,
          contractVersion: CURRENT_SLATE_CONTRACT_VERSION,
          registeredVersion: null,
          status: 'disabled-standalone',
          hostHookDetected: false,
          enabled: false,
          ownership: 'career-engine-standalone',
          requiredPermissions: [...bp.requiredPermissions],
          declaredCapabilities: [],
          standaloneFallback: bp.standaloneFallback,
          note: 'Disabled by default — standalone service is authoritative.',
        };
      }
      const majorOk = parseMajorVersion(reg.contractVersion) === SUPPORTED_SLATE_CONTRACT_MAJOR;
      if (!majorOk) {
        return {
          id: bp.id,
          name: bp.name,
          purpose: bp.purpose,
          contractVersion: CURRENT_SLATE_CONTRACT_VERSION,
          registeredVersion: reg.contractVersion,
          status: 'incompatible-fallback',
          hostHookDetected: true,
          enabled: false,
          ownership: 'career-engine-standalone',
          requiredPermissions: [...bp.requiredPermissions],
          declaredCapabilities: [...reg.capabilities],
          standaloneFallback: bp.standaloneFallback,
          note: `Incompatible contract v${reg.contractVersion} — safely using standalone fallback.`,
        };
      }
      let probeNote = '';
      let probeOk = true;
      if (this.mode === 'slate-integrated' && reg.enabled && reg.probe) {
        try {
          const p = reg.probe();
          probeOk = p.ok;
          probeNote = p.detail;
        } catch (err) {
          probeOk = false;
          probeNote = err instanceof Error ? err.message : 'Capability probe failed.';
        }
      }
      const active = this.mode === 'slate-integrated' && reg.enabled && probeOk;
      return {
        id: bp.id,
        name: bp.name,
        purpose: bp.purpose,
        contractVersion: CURRENT_SLATE_CONTRACT_VERSION,
        registeredVersion: reg.contractVersion,
        status: active
          ? 'active-slate'
          : reg.enabled && !probeOk
          ? 'incompatible-fallback'
          : 'disabled-standalone',
        hostHookDetected: true,
        enabled: active,
        ownership: active ? 'slate-delegated' : 'career-engine-standalone',
        requiredPermissions: [...bp.requiredPermissions],
        declaredCapabilities: [...reg.capabilities],
        standaloneFallback: bp.standaloneFallback,
        note: active
          ? probeNote || 'Delegated to explicitly enabled Slate adapter.'
          : !probeOk
          ? `Probe failed (${probeNote}) — fell back to standalone service.`
          : 'Registered but disabled — standalone service remains authoritative.',
      };
    });

    const activeApproval = adapters.find((a) => a.id === 'slate-approval-manager')?.enabled ?? false;
    const activeExec = adapters.find((a) => a.id === 'slate-automation-manager')?.enabled ?? false;

    return {
      operatingMode: this.mode,
      supportedContractMajor: SUPPORTED_SLATE_CONTRACT_MAJOR,
      enabledAdapterCount: adapters.filter((a) => a.enabled).length,
      approvalAuthority: activeApproval ? 'slate-approval-manager' : 'career-engine',
      executionAuthority: activeExec ? 'slate-automation-manager' : 'career-engine',
      singleAuthorityValid: !this.allowConcurrentAuthorityOverride,
      singleAuthorityDetail:
        activeApproval || activeExec
          ? `Single-authority delegation active (${activeApproval ? 'Slate Approval' : 'Local Approval'} · ${activeExec ? 'Slate Automation' : 'Local Executor'}).`
          : 'Single local authority verified: Career Engine owns approvals and execution exclusively.',
      adapters,
    };
  }
}
