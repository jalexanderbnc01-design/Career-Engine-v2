import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { ExecutionHistoryRecord } from '../types';

export const CORE_HISTORY_KEY = 'career_engine_core_history_v1';
const MAX_HISTORY = 150;
const MAX_ROLLBACK_SNAPSHOT_CHARS = 180_000;

export class ExecutionHistoryStore {
  private records: ExecutionHistoryRecord[] = [];
  private onChange?: () => void;

  constructor() {
    this.records = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): ExecutionHistoryRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<ExecutionHistoryRecord[]>(
      window.localStorage.getItem(CORE_HISTORY_KEY)
    );
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_HISTORY_KEY,
        JSON.stringify(this.records.slice(0, MAX_HISTORY))
      );
    } catch {
      // Strip oldest rollback snapshots to fit within browser storage limits
      const trimmed = this.records.slice(0, 80).map((r, idx) =>
        idx > 5 ? { ...r, rollbackSnapshot: undefined } : r
      );
      this.records = trimmed;
      try {
        window.localStorage.setItem(CORE_HISTORY_KEY, JSON.stringify(trimmed));
      } catch {
        // Ignore if storage is entirely exhausted
      }
    }
  }

  append(entry: Omit<ExecutionHistoryRecord, 'id'>): ExecutionHistoryRecord {
    let safeSnapshot = entry.rollbackSnapshot;
    if (safeSnapshot) {
      try {
        const size = JSON.stringify(safeSnapshot).length;
        if (size > MAX_ROLLBACK_SNAPSHOT_CHARS) {
          safeSnapshot = undefined;
        }
      } catch {
        safeSnapshot = undefined;
      }
    }
    const record: ExecutionHistoryRecord = {
      ...entry,
      id: makeCoreId('hst'),
      rollbackSnapshot: safeSnapshot,
    };
    // Retain inline rollback snapshots on the 8 most recent entries to stay quota-friendly
    const aged = this.records.map((r, idx) =>
      idx >= 7 && r.rollbackSnapshot ? { ...r, rollbackSnapshot: undefined } : r
    );
    this.records = [record, ...aged].slice(0, MAX_HISTORY);
    this.persist();
    this.onChange?.();
    return record;
  }

  getById(id: string): ExecutionHistoryRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  markRolledBack(id: string): void {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const prev = this.records[idx];
    const updated: ExecutionHistoryRecord = {
      ...prev,
      rolledBackAt: new Date().toISOString(),
      rollbackSnapshot: undefined,
    };
    this.records = [...this.records.slice(0, idx), updated, ...this.records.slice(idx + 1)];
    this.persist();
    this.onChange?.();
  }

  list(): ExecutionHistoryRecord[] {
    return this.records.slice();
  }

  completedCount(): number {
    return this.records.filter((r) => r.outcome === 'executed' || r.outcome === 'rolled-back').length;
  }
}
