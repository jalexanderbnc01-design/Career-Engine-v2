import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { AgentId, DomainId, ProposalActionType, RecoveryCheckpoint } from '../types';

export const CORE_CHECKPOINTS_KEY = 'career_engine_core_checkpoints_v1';
const MAX_CHECKPOINTS = 30;

export class RecoveryJournalStore {
  private checkpoints: RecoveryCheckpoint[] = [];
  private onChange?: () => void;

  constructor() {
    this.checkpoints = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): RecoveryCheckpoint[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<RecoveryCheckpoint[]>(
      window.localStorage.getItem(CORE_CHECKPOINTS_KEY)
    );
    return Array.isArray(parsed) ? parsed.slice(0, MAX_CHECKPOINTS) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_CHECKPOINTS_KEY,
        JSON.stringify(this.checkpoints.slice(0, MAX_CHECKPOINTS))
      );
    } catch {
      // Ignore storage quota issues
    }
  }

  /**
   * Scans persisted write-ahead checkpoints at application boot. Any record
   * still marked `running` indicates execution terminated before post-write
   * verification finished, so it is promoted to `interrupted`.
   */
  scanAndMarkInterrupted(): RecoveryCheckpoint[] {
    const now = new Date().toISOString();
    let changed = false;
    this.checkpoints = this.checkpoints.map((cp) => {
      if (cp.status === 'running') {
        changed = true;
        return {
          ...cp,
          status: 'interrupted',
          detectedInterruptedAt: now,
          note: cp.note || 'Detected unfinished write-ahead checkpoint on startup.',
        };
      }
      return cp;
    });
    if (changed) {
      this.persist();
      this.onChange?.();
    }
    return this.checkpoints.filter((c) => c.status === 'interrupted');
  }

  beginCheckpoint(input: {
    proposalId: string;
    proposalRevision?: number;
    planId?: string;
    actionType: ProposalActionType;
    title: string;
    domain: DomainId;
    correlationId: string;
    targetKeys: string[];
    beforeRawValues: Record<string, string | null>;
    payload: Record<string, unknown>;
    scopedSteps?: RecoveryCheckpoint['scopedSteps'];
    originAgent: AgentId;
  }): RecoveryCheckpoint {
    const checkpoint: RecoveryCheckpoint = {
      id: makeCoreId('chk'),
      proposalId: input.proposalId,
      proposalRevision: input.proposalRevision,
      planId: input.planId,
      actionType: input.actionType,
      title: input.title,
      domain: input.domain,
      correlationId: input.correlationId,
      status: 'running',
      startedAt: new Date().toISOString(),
      targetKeys: [...input.targetKeys],
      beforeRawValues: { ...input.beforeRawValues },
      payload: { ...input.payload },
      scopedSteps: input.scopedSteps ? [...input.scopedSteps] : undefined,
      originAgent: input.originAgent,
    };
    this.checkpoints = [checkpoint, ...this.checkpoints].slice(0, MAX_CHECKPOINTS);
    this.persist();
    this.onChange?.();
    return checkpoint;
  }

  markInterrupted(id: string, note: string): void {
    const idx = this.checkpoints.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const prev = this.checkpoints[idx];
    this.checkpoints = [
      ...this.checkpoints.slice(0, idx),
      {
        ...prev,
        status: 'interrupted',
        detectedInterruptedAt: new Date().toISOString(),
        note,
      },
      ...this.checkpoints.slice(idx + 1),
    ];
    this.persist();
    this.onChange?.();
  }

  remove(id: string): RecoveryCheckpoint | null {
    const existing = this.checkpoints.find((c) => c.id === id) || null;
    if (!existing) return null;
    this.checkpoints = this.checkpoints.filter((c) => c.id !== id);
    this.persist();
    this.onChange?.();
    return existing;
  }

  getById(id: string): RecoveryCheckpoint | undefined {
    return this.checkpoints.find((c) => c.id === id);
  }

  list(): RecoveryCheckpoint[] {
    return this.checkpoints.slice();
  }

  interruptedCount(): number {
    return this.checkpoints.filter((c) => c.status === 'interrupted').length;
  }
}
