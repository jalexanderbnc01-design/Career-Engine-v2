import { buildDiffLinesFromFieldSelections } from '../data/canonicalSync';
import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import {
  ApprovalAuthorization,
  DEFAULT_PROPOSAL_TTL_MS,
  DiffLine,
  FieldSelectionMap,
  ProposalDraft,
  ProposalRecord,
  ProposalStatus,
  SyncFieldComparison,
} from '../types';

export const CORE_APPROVALS_KEY = 'career_engine_core_approvals_v1';
const MAX_PROPOSALS = 120;

function computeExpiresAt(createdMs: number, ttlMs?: number | null): string | null {
  if (ttlMs === null) return null;
  const duration = typeof ttlMs === 'number' && ttlMs > 0 ? ttlMs : DEFAULT_PROPOSAL_TTL_MS;
  return new Date(createdMs + duration).toISOString();
}

export class ApprovalSystemStore {
  private proposals: ProposalRecord[] = [];
  private onChange?: () => void;

  constructor() {
    this.proposals = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private normalize(raw: ProposalRecord): ProposalRecord {
    const createdMs = Date.parse(raw.createdAt) || Date.now();
    const revision = typeof raw.revision === 'number' && raw.revision >= 1 ? raw.revision : 1;
    const expiresAt =
      'expiresAt' in raw
        ? raw.expiresAt
        : new Date(createdMs + DEFAULT_PROPOSAL_TTL_MS).toISOString();
    const revisions =
      Array.isArray(raw.revisions) && raw.revisions.length > 0
        ? raw.revisions
        : [
            {
              revision: 1,
              editedAt: raw.createdAt || new Date(createdMs).toISOString(),
              summary: 'Initial proposal created.',
              expiresAt,
              fieldSelections: raw.fieldSelections,
            },
          ];
    return {
      ...raw,
      revision,
      revisions,
      expiresAt,
    };
  }

  private load(): ProposalRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<ProposalRecord[]>(window.localStorage.getItem(CORE_APPROVALS_KEY));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PROPOSALS).map((p) => this.normalize(p)) : [];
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

  /**
   * Transitions overdue pending, approved-but-unrun, or deferred proposals to `expired`.
   */
  expireOverdue(nowMs = Date.now()): ProposalRecord[] {
    const expired: ProposalRecord[] = [];
    const next = this.proposals.map((p) => {
      if (
        (p.status === 'pending' || p.status === 'approved' || p.status === 'deferred') &&
        p.expiresAt &&
        Number.isFinite(Date.parse(p.expiresAt)) &&
        nowMs > Date.parse(p.expiresAt)
      ) {
        const updated: ProposalRecord = {
          ...p,
          status: 'expired',
          authorization: undefined,
          updatedAt: new Date(nowMs).toISOString(),
          lastError: 'Expired before approval/execution (7-day default validity window).',
        };
        expired.push(updated);
        return updated;
      }
      return p;
    });
    if (expired.length > 0) {
      this.proposals = next;
      this.persist();
      this.onChange?.();
    }
    return expired;
  }

  enqueueProposal(
    draft: ProposalDraft,
    correlationId: string,
    initialStatus: ProposalStatus = 'pending',
    decisionNote?: string
  ): { record: ProposalRecord; created: boolean } {
    this.expireOverdue();
    const existing = this.findActiveByFingerprint(draft.fingerprint);
    if (existing && initialStatus === 'pending') {
      // Preserve explicit user field overrides if the user already revised this pending proposal
      const keepUserSelections = existing.revision > 1 && existing.fieldSelections;
      const mergedSelections = keepUserSelections ? existing.fieldSelections : draft.fieldSelections;
      const mergedDiff =
        keepUserSelections && draft.fieldComparisons
          ? buildDiffLinesFromFieldSelections(draft.fieldComparisons, mergedSelections)
          : draft.diff;
      const updated: ProposalRecord = {
        ...existing,
        title: draft.title,
        rationale: draft.rationale,
        diff: mergedDiff,
        fieldComparisons: draft.fieldComparisons ?? existing.fieldComparisons,
        fieldSelections: mergedSelections,
        payload: mergedSelections ? { ...draft.payload, fieldSelections: mergedSelections } : draft.payload,
        targetKeys: draft.targetKeys,
        scopedSteps: draft.scopedSteps ?? existing.scopedSteps,
        planId: draft.planId ?? existing.planId,
        stepId: draft.stepId ?? existing.stepId,
        findingFingerprint: draft.findingFingerprint ?? existing.findingFingerprint,
        updatedAt: new Date().toISOString(),
      };
      this.replace(updated);
      return { record: updated, created: false };
    }
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = computeExpiresAt(nowMs, draft.ttlMs);
    const payload = draft.fieldSelections
      ? { ...draft.payload, fieldSelections: draft.fieldSelections }
      : { ...draft.payload };
    const record: ProposalRecord = {
      ...draft,
      payload,
      id: makeCoreId('prp'),
      status: initialStatus,
      revision: 1,
      revisions: [
        {
          revision: 1,
          editedAt: now,
          summary: draft.scopedSteps
            ? `Created bounded ${draft.scopedSteps.length}-step plan proposal.`
            : 'Initial proposal drafted.',
          note: decisionNote,
          expiresAt,
          fieldSelections: draft.fieldSelections ? { ...draft.fieldSelections } : undefined,
        },
      ],
      expiresAt,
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

  /**
   * P2-06 proposal revision: increments revision counter, records immutable
   * revision history entry, updates optional field overrides / rationale / TTL,
   * and clears any previously minted authorization so edits require re-approval.
   */
  reviseProposal(
    id: string,
    patch: {
      summary?: string;
      rationale?: string;
      decisionNote?: string;
      fieldSelections?: FieldSelectionMap;
      fieldComparisons?: SyncFieldComparison[];
      diff?: DiffLine[];
      ttlMs?: number | null;
      reopenAsPending?: boolean;
    }
  ): ProposalRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;
    if (existing.status === 'executed') return null;

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const nextRevision = existing.revision + 1;
    const nextComparisons = patch.fieldComparisons ?? existing.fieldComparisons;
    const nextSelections = patch.fieldSelections
      ? { ...patch.fieldSelections }
      : existing.fieldSelections;
    const nextDiff =
      patch.diff ||
      (nextComparisons && nextSelections
        ? buildDiffLinesFromFieldSelections(nextComparisons, nextSelections)
        : existing.diff);
    const nextExpiresAt =
      'ttlMs' in patch ? computeExpiresAt(nowMs, patch.ttlMs) : existing.expiresAt;
    const nextPayload = nextSelections
      ? { ...existing.payload, fieldSelections: nextSelections }
      : existing.payload;
    const summaryParts: string[] = [];
    if (patch.summary?.trim()) summaryParts.push(patch.summary.trim());
    if (patch.fieldSelections) {
      const counts = { canonical: 0, keep: 0, skip: 0 };
      for (const v of Object.values(patch.fieldSelections)) {
        if (v === 'canonical') counts.canonical += 1;
        else if (v === 'keep-legacy') counts.keep += 1;
        else counts.skip += 1;
      }
      summaryParts.push(
        `Field overrides (${counts.canonical} canonical, ${counts.keep} keep-legacy, ${counts.skip} skip)`
      );
    }
    if ('ttlMs' in patch) {
      summaryParts.push(nextExpiresAt ? `Validity updated` : 'Expiration removed');
    }
    if (patch.reopenAsPending) {
      summaryParts.push('Refreshed and returned to Pending');
    }

    const updated: ProposalRecord = {
      ...existing,
      status: patch.reopenAsPending ? 'pending' : existing.status,
      revision: nextRevision,
      rationale: patch.rationale !== undefined ? patch.rationale.trim() || existing.rationale : existing.rationale,
      decisionNote: patch.decisionNote !== undefined ? patch.decisionNote : existing.decisionNote,
      fieldComparisons: nextComparisons,
      fieldSelections: nextSelections,
      diff: nextDiff,
      payload: nextPayload,
      expiresAt: nextExpiresAt,
      authorization: undefined,
      lastError: patch.reopenAsPending ? undefined : existing.lastError,
      updatedAt: now,
      revisions: [
        {
          revision: nextRevision,
          editedAt: now,
          summary: summaryParts.join(' · ') || 'Revised proposal parameters.',
          note: patch.decisionNote,
          expiresAt: nextExpiresAt,
          fieldSelections: nextSelections ? { ...nextSelections } : undefined,
        },
        ...existing.revisions,
      ].slice(0, 20),
    };
    this.replace(updated);
    return updated;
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
    if (existing.status === 'expired' || existing.status === 'cancelled') return null;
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
    const clearAuth =
      status === 'cancelled' || status === 'rejected' || status === 'expired' || status === 'pending';
    const updated: ProposalRecord = {
      ...existing,
      status,
      ...(clearAuth ? { authorization: undefined } : {}),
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

  expiredCount(): number {
    return this.proposals.filter((p) => p.status === 'expired').length;
  }
}
