import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type {
  ApprovalAuthorization,
  ProposalDraft,
  ProposalRecord,
  ProposalStatus,
} from '../types';

export const CORE_APPROVALS_KEY = 'career_engine_core_approvals_v1';
const MAX_PROPOSALS = 120;

export class ApprovalSystemStore {
  private proposals: ProposalRecord[] = [];
  private onChange?: () => void;

  constructor() {
    this.proposals = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): ProposalRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<ProposalRecord[]>(window.localStorage.getItem(CORE_APPROVALS_KEY));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PROPOSALS) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_APPROVALS_KEY,
        JSON.stringify(this.proposals.slice(0, MAX_PROPOSALS))
      );
    } catch {
      // Ignore storage quota overflow
    }
  }

  list(): ProposalRecord[] {
    return this.proposals.slice();
  }

  getById(id: string): ProposalRecord | undefined {
    return this.proposals.find((p) => p.id === id);
  }

  findActiveByFingerprint(fingerprint: string): ProposalRecord | undefined {
    return this.proposals.find(
      (p) =>
        p.fingerprint === fingerprint &&
        (p.status === 'pending' || p.status === 'approved' || p.status === 'deferred')
    );
  }

  enqueueProposal(
    draft: ProposalDraft,
    correlationId: string,
    initialStatus: ProposalStatus = 'pending',
    decisionNote?: string
  ): { record: ProposalRecord; created: boolean } {
    const existing = this.findActiveByFingerprint(draft.fingerprint);
    if (existing && initialStatus === 'pending') {
      const updated: ProposalRecord = {
        ...existing,
        title: draft.title,
        rationale: draft.rationale,
        diff: draft.diff,
        payload: draft.payload,
        targetKeys: draft.targetKeys,
        updatedAt: new Date().toISOString(),
      };
      this.replace(updated);
      return { record: updated, created: false };
    }
    const now = new Date().toISOString();
    const record: ProposalRecord = {
      ...draft,
      id: makeCoreId('prp'),
      status: initialStatus,
      createdAt: now,
      updatedAt: now,
      correlationId,
      decisionNote,
    };
    this.proposals = [record, ...this.proposals].slice(0, MAX_PROPOSALS);
    this.persist();
    this.onChange?.();
    return { record, created: true };
  }

  private replace(updated: ProposalRecord): void {
    const idx = this.proposals.findIndex((p) => p.id === updated.id);
    if (idx === -1) return;
    this.proposals = [...this.proposals.slice(0, idx), updated, ...this.proposals.slice(idx + 1)];
    this.persist();
    this.onChange?.();
  }

  attachAuthorization(id: string, authorization: ApprovalAuthorization): ProposalRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;
    const updated: ProposalRecord = {
      ...existing,
      status: 'approved',
      authorization,
      decisionNote: authorization.note || existing.decisionNote,
      updatedAt: new Date().toISOString(),
      lastError: undefined,
    };
    this.replace(updated);
    return updated;
  }

  setStatus(
    id: string,
    status: ProposalStatus,
    extra?: { decisionNote?: string; executionHistoryId?: string; lastError?: string }
  ): ProposalRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;
    const updated: ProposalRecord = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
      ...(extra?.decisionNote !== undefined ? { decisionNote: extra.decisionNote } : {}),
      ...(extra?.executionHistoryId !== undefined
        ? { executionHistoryId: extra.executionHistoryId }
        : {}),
      ...(extra?.lastError !== undefined ? { lastError: extra.lastError } : {}),
    };
    this.replace(updated);
    return updated;
  }

  pendingCount(): number {
    return this.proposals.filter((p) => p.status === 'pending').length;
  }
}
