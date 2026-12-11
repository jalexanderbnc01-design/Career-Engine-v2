import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { AgentId, CoreTaskStatus, DomainId, TaskRecord } from '../types';

export const CORE_TASK_QUEUE_KEY = 'career_engine_core_task_queue_v1';
const MAX_TASKS = 100;
const DEFAULT_MAX_RETRIES = 3;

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
    let mutated = false;
    const normalized = parsed.slice(0, MAX_TASKS).map((t) => {
      const base: TaskRecord = {
        ...t,
        attemptCount: typeof t.attemptCount === 'number' && t.attemptCount >= 1 ? t.attemptCount : 1,
        maxRetries: typeof t.maxRetries === 'number' && t.maxRetries >= 1 ? t.maxRetries : DEFAULT_MAX_RETRIES,
      };
      if (base.status === 'running') {
        mutated = true;
        return {
          ...base,
          status: 'interrupted' as CoreTaskStatus,
          summary: `${base.summary} (interrupted when browser tab closed)`,
        };
      }
      return base;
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
    dirtyDomains?: DomainId[];
    proposalId?: string;
    planId?: string;
    stepId?: string;
    maxRetries?: number;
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
      dirtyDomains: input.dirtyDomains,
      correlationId: input.correlationId,
      proposalId: input.proposalId,
      planId: input.planId,
      stepId: input.stepId,
      attemptCount: 1,
      maxRetries: input.maxRetries ?? DEFAULT_MAX_RETRIES,
      createdAt: now,
      startedAt: status === 'running' ? now : undefined,
      summary: input.summary,
    };
    this.tasks = [record, ...this.tasks].slice(0, MAX_TASKS);
    this.persist();
    this.onChange?.();
    return record;
  }

  getById(id: string): TaskRecord | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  updateStatus(
    taskId: string,
    status: CoreTaskStatus,
    summary?: string,
    lastError?: string
  ): TaskRecord | null {
    const idx = this.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return null;
    const prev = this.tasks[idx];
    const now = new Date().toISOString();
    const startedAt = prev.startedAt || (status === 'running' ? now : prev.createdAt);
    const terminal =
      status === 'completed' ||
      status === 'failed' ||
      status === 'interrupted' ||
      status === 'cancelled';
    const durationMs = terminal
      ? Math.max(0, Date.parse(now) - Date.parse(startedAt))
      : prev.durationMs;
    const next: TaskRecord = {
      ...prev,
      status,
      startedAt,
      finishedAt: terminal ? now : prev.finishedAt,
      durationMs,
      summary: summary !== undefined ? summary : prev.summary,
      ...(lastError !== undefined ? { lastError } : {}),
    };
    this.tasks = [...this.tasks.slice(0, idx), next, ...this.tasks.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return next;
  }

  prepareRetry(taskId: string): { ok: true; task: TaskRecord } | { ok: false; reason: string } {
    const idx = this.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return { ok: false, reason: 'Task not found.' };
    const prev = this.tasks[idx];
    if (prev.status !== 'failed' && prev.status !== 'interrupted') {
      return { ok: false, reason: `Only failed or interrupted tasks can be retried (current: ${prev.status}).` };
    }
    if (prev.attemptCount >= prev.maxRetries) {
      return { ok: false, reason: `Retry limit reached (${prev.attemptCount}/${prev.maxRetries} attempts).` };
    }
    const now = new Date().toISOString();
    const next: TaskRecord = {
      ...prev,
      status: 'queued',
      attemptCount: prev.attemptCount + 1,
      startedAt: now,
      finishedAt: undefined,
      durationMs: undefined,
      lastError: undefined,
      summary: `Retry attempt ${prev.attemptCount + 1} of ${prev.maxRetries} queued.`,
    };
    this.tasks = [...this.tasks.slice(0, idx), next, ...this.tasks.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return { ok: true, task: next };
  }

  cancel(taskId: string, reason = 'Cancelled by user'): { ok: true; task: TaskRecord } | { ok: false; reason: string } {
    const prev = this.getById(taskId);
    if (!prev) return { ok: false, reason: 'Task not found.' };
    if (prev.status === 'completed' || prev.status === 'cancelled') {
      return { ok: false, reason: `Task is already ${prev.status}.` };
    }
    const updated = this.updateStatus(taskId, 'cancelled', reason);
    return updated ? { ok: true, task: updated } : { ok: false, reason: 'Unable to cancel task.' };
  }

  list(): TaskRecord[] {
    return this.tasks.slice();
  }

  clearFinished(): void {
    this.tasks = this.tasks.filter(
      (t) =>
        t.status === 'queued' ||
        t.status === 'running' ||
        t.status === 'waiting-approval' ||
        t.status === 'interrupted'
    );
    this.persist();
    this.onChange?.();
  }
}
