import { safeJsonParse } from '../shared/safeJson';
import type { Finding, FindingLifecycleStatus } from '../types';

export const CORE_FINDINGS_KEY = 'career_engine_core_findings_v1';
const MAX_FINDINGS = 150;
const MAX_HISTORY_PER_FINDING = 20;

export interface ReconcileFindingsResult {
  newlyOpened: Finding[];
  reopened: Finding[];
  autoResolved: Finding[];
  activeFindings: Finding[];
  allFindings: Finding[];
}

const SEVERITY_ORDER = { high: 0, medium: 1, info: 2 };

export class FindingLifecycleStore {
  private records: Finding[] = [];
  private onChange?: () => void;

  constructor() {
    this.records = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): Finding[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<Finding[]>(window.localStorage.getItem(CORE_FINDINGS_KEY));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_FINDINGS) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_FINDINGS_KEY,
        JSON.stringify(this.records.slice(0, MAX_FINDINGS))
      );
    } catch {
      // Avoid quota crash
    }
  }

  reconcile(liveDetections: Finding[], trigger: string): ReconcileFindingsResult {
    const now = new Date().toISOString();
    const prevByFp = new Map(this.records.map((r) => [r.fingerprint, r]));
    const liveFps = new Set<string>();
    const newlyOpened: Finding[] = [];
    const reopened: Finding[] = [];
    const autoResolved: Finding[] = [];
    const nextList: Finding[] = [];

    for (const live of liveDetections) {
      liveFps.add(live.fingerprint);
      const prev = prevByFp.get(live.fingerprint);
      if (!prev) {
        const created: Finding = {
          ...live,
          firstDetectedAt: live.firstDetectedAt || now,
          lastSeenAt: now,
          lifecycleStatus: 'open',
          linkedPlanIds: live.linkedPlanIds || [],
          linkedProposalIds: live.linkedProposalIds || [],
          resolutionHistory: [
            {
              timestamp: now,
              from: 'new',
              to: 'open',
              actor: 'data-steward',
              note: `Detected during ${trigger}.`,
            },
          ],
        };
        newlyOpened.push(created);
        nextList.push(created);
        continue;
      }

      if (prev.lifecycleStatus === 'resolved') {
        const restored: Finding = {
          ...live,
          id: prev.id,
          firstDetectedAt: prev.firstDetectedAt || prev.detectedAt,
          lastSeenAt: now,
          lifecycleStatus: 'open',
          linkedPlanIds: [...prev.linkedPlanIds],
          linkedProposalIds: [...prev.linkedProposalIds],
          userNote: prev.userNote,
          resolutionHistory: [
            {
              timestamp: now,
              from: 'resolved' as const,
              to: 'open' as const,
              actor: 'data-steward' as const,
              note: `Reopened after re-detection during ${trigger}.`,
            },
            ...prev.resolutionHistory,
          ].slice(0, MAX_HISTORY_PER_FINDING),
        };
        reopened.push(restored);
        nextList.push(restored);
        continue;
      }

      nextList.push({
        ...live,
        id: prev.id,
        firstDetectedAt: prev.firstDetectedAt || prev.detectedAt,
        lastSeenAt: now,
        lifecycleStatus: prev.lifecycleStatus,
        linkedPlanIds: [...prev.linkedPlanIds],
        linkedProposalIds: [...prev.linkedProposalIds],
        userNote: prev.userNote,
        resolutionHistory: prev.resolutionHistory.slice(0, MAX_HISTORY_PER_FINDING),
      });
    }

    for (const prev of this.records) {
      if (liveFps.has(prev.fingerprint)) continue;
      if (
        prev.lifecycleStatus !== 'resolved' &&
        prev.lifecycleStatus !== 'dismissed'
      ) {
        const resolved: Finding = {
          ...prev,
          lifecycleStatus: 'resolved',
          resolutionHistory: [
            {
              timestamp: now,
              from: prev.lifecycleStatus,
              to: 'resolved' as const,
              actor: (trigger.startsWith('Post-execution') ? 'executor' : 'data-steward') as 'executor' | 'data-steward',
              note: `Condition no longer present during ${trigger}.`,
            },
            ...prev.resolutionHistory,
          ].slice(0, MAX_HISTORY_PER_FINDING),
        };
        autoResolved.push(resolved);
        nextList.push(resolved);
      } else {
        nextList.push(prev);
      }
    }

    nextList.sort((a, b) => {
      const aClosed = a.lifecycleStatus === 'resolved' || a.lifecycleStatus === 'dismissed' ? 1 : 0;
      const bClosed = b.lifecycleStatus === 'resolved' || b.lifecycleStatus === 'dismissed' ? 1 : 0;
      if (aClosed !== bClosed) return aClosed - bClosed;
      if (SEVERITY_ORDER[a.severity] !== SEVERITY_ORDER[b.severity]) {
        return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      }
      return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
    });

    this.records = nextList.slice(0, MAX_FINDINGS);
    this.persist();
    this.onChange?.();

    return {
      newlyOpened,
      reopened,
      autoResolved,
      activeFindings: this.listActive(),
      allFindings: this.listAll(),
    };
  }

  transitionStatus(
    idOrFingerprint: string,
    to: FindingLifecycleStatus,
    actor: 'data-steward' | 'user' | 'executor',
    note: string
  ): Finding | null {
    const idx = this.records.findIndex(
      (r) => r.id === idOrFingerprint || r.fingerprint === idOrFingerprint
    );
    if (idx === -1) return null;
    const prev = this.records[idx];
    if (prev.lifecycleStatus === to && !note) return prev;
    const now = new Date().toISOString();
    const updated: Finding = {
      ...prev,
      lifecycleStatus: to,
      userNote: actor === 'user' && note.trim() ? note.trim() : prev.userNote,
      resolutionHistory: [
        {
          timestamp: now,
          from: prev.lifecycleStatus,
          to,
          actor,
          note: note.trim() || `Status changed to ${to}.`,
        },
        ...prev.resolutionHistory,
      ].slice(0, MAX_HISTORY_PER_FINDING),
    };
    this.records = [...this.records.slice(0, idx), updated, ...this.records.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return updated;
  }

  linkProposal(fingerprint: string, proposalId: string): void {
    const idx = this.records.findIndex((r) => r.fingerprint === fingerprint);
    if (idx === -1) return;
    const prev = this.records[idx];
    const linkedProposalIds = prev.linkedProposalIds.includes(proposalId)
      ? prev.linkedProposalIds
      : [proposalId, ...prev.linkedProposalIds];
    const nextStatus: FindingLifecycleStatus =
      prev.lifecycleStatus === 'open' ||
      prev.lifecycleStatus === 'acknowledged' ||
      prev.lifecycleStatus === 'planned'
        ? 'in-approval'
        : prev.lifecycleStatus;
    const now = new Date().toISOString();
    const resolutionHistory =
      nextStatus !== prev.lifecycleStatus
        ? [
            {
              timestamp: now,
              from: prev.lifecycleStatus,
              to: nextStatus,
              actor: 'data-steward' as const,
              note: `Linked proposal ${proposalId}.`,
            },
            ...prev.resolutionHistory,
          ].slice(0, MAX_HISTORY_PER_FINDING)
        : prev.resolutionHistory;
    this.records = [
      ...this.records.slice(0, idx),
      { ...prev, linkedProposalIds, lifecycleStatus: nextStatus, resolutionHistory },
      ...this.records.slice(idx + 1),
    ];
    this.persist();
    this.onChange?.();
  }

  linkPlan(fingerprint: string, planId: string): void {
    const idx = this.records.findIndex((r) => r.fingerprint === fingerprint);
    if (idx === -1) return;
    const prev = this.records[idx];
    const linkedPlanIds = prev.linkedPlanIds.includes(planId)
      ? prev.linkedPlanIds
      : [planId, ...prev.linkedPlanIds];
    const nextStatus: FindingLifecycleStatus =
      prev.lifecycleStatus === 'open' || prev.lifecycleStatus === 'acknowledged'
        ? 'planned'
        : prev.lifecycleStatus;
    const now = new Date().toISOString();
    const resolutionHistory =
      nextStatus !== prev.lifecycleStatus
        ? [
            {
              timestamp: now,
              from: prev.lifecycleStatus,
              to: nextStatus,
              actor: 'data-steward' as const,
              note: `Linked multi-step task plan ${planId}.`,
            },
            ...prev.resolutionHistory,
          ].slice(0, MAX_HISTORY_PER_FINDING)
        : prev.resolutionHistory;
    this.records = [
      ...this.records.slice(0, idx),
      { ...prev, linkedPlanIds, lifecycleStatus: nextStatus, resolutionHistory },
      ...this.records.slice(idx + 1),
    ];
    this.persist();
    this.onChange?.();
  }

  listActive(): Finding[] {
    return this.records.filter(
      (r) => r.lifecycleStatus !== 'resolved' && r.lifecycleStatus !== 'dismissed'
    );
  }

  listAll(): Finding[] {
    return this.records.slice();
  }

  getById(id: string): Finding | undefined {
    return this.records.find((r) => r.id === id);
  }
}
