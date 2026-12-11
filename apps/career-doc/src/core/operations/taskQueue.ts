import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { AgentId, CoreTaskStatus, DomainId, TaskRecord } from '../types';

export const CORE_TASK_QUEUE_KEY = 'career_engine_core_task_queue_v1';
const MAX_TASKS = 100;

export class TaskQueueStore {
  private tasks: TaskRecord[] = [];
  private onChange?: () => void;

  constructor() {
    this.tasks = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): TaskRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<TaskRecord[]>(window.localStorage.getItem(CORE_TASK_QUEUE_KEY));
    if (!Array.isArray(parsed)) return [];
    // Mark any leftover in-flight tasks from a previous crashed tab session as interrupted
    let mutated = false;
    const normalized = parsed.slice(0, MAX_TASKS).map((t) => {
      if (t.status === 'running') {
        mutated = true;
        return {
          ...t,
          status: 'interrupted' as CoreTaskStatus,
          summary: `${t.summary} (interrupted before completion)`,
        };
      }
      return t;
    });
    if (mutated) {
      this.tasks = normalized;
      this.persist();
    }
    return normalized;
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_TASK_QUEUE_KEY,
        JSON.stringify(this.tasks.slice(0, MAX_TASKS))
      );
    } catch {
      // Avoid quota crash
    }
  }

  enqueue(input: {
    title: string;
    kind: TaskRecord['kind'];
    actor: AgentId | 'user' | 'core-lifecycle';
    correlationId: string;
    domain?: DomainId;
    proposalId?: string;
    status?: CoreTaskStatus;
    summary: string;
  }): TaskRecord {
    const now = new Date().toISOString();
    const status = input.status || 'queued';
    const record: TaskRecord = {
      id: makeCoreId('tsk'),
      title: input.title,
      kind: input.kind,
      status,
      actor: input.actor,
      domain: input.domain,
      correlationId: input.correlationId,
      proposalId: input.proposalId,
      createdAt: now,
      startedAt: status === 'running' ? now : undefined,
      summary: input.summary,
    };
    this.tasks = [record, ...this.tasks].slice(0, MAX_TASKS);
    this.persist();
    this.onChange?.();
    return record;
  }

  updateStatus(taskId: string, status: CoreTaskStatus, summary?: string): TaskRecord | null {
    const idx = this.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return null;
    const prev = this.tasks[idx];
    const now = new Date().toISOString();
    const startedAt = prev.startedAt || (status === 'running' ? now : prev.createdAt);
    const terminal = status === 'completed' || status === 'failed' || status === 'interrupted';
    const durationMs = terminal ? Math.max(0, Date.parse(now) - Date.parse(startedAt)) : prev.durationMs;
    const next: TaskRecord = {
      ...prev,
      status,
      startedAt,
      finishedAt: terminal ? now : prev.finishedAt,
      durationMs,
      summary: summary !== undefined ? summary : prev.summary,
    };
    this.tasks = [...this.tasks.slice(0, idx), next, ...this.tasks.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return next;
  }

  list(): TaskRecord[] {
    return this.tasks.slice();
  }

  clearFinished(): void {
    this.tasks = this.tasks.filter(
      (t) => t.status === 'queued' || t.status === 'running' || t.status === 'waiting-approval' || t.status === 'interrupted'
    );
    this.persist();
    this.onChange?.();
  }
}
