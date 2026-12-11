import type { TaskQueueStore } from '../operations/taskQueue';
import type { AgentId, CoreTaskStatus, DomainId, TaskRecord } from '../types';
import type { CoreEventBus } from './eventBus';

export class CoreTaskManager {
  private queue: TaskQueueStore;
  private eventBus: CoreEventBus;

  constructor(queue: TaskQueueStore, eventBus: CoreEventBus) {
    this.queue = queue;
    this.eventBus = eventBus;
  }

  createTask(input: {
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
    const task = this.queue.enqueue(input);
    this.eventBus.emit('core:task-updated', {
      source: 'core',
      summary: `Task ${task.status}: ${task.title}`,
      correlationId: task.correlationId,
      affectedDomains: task.domain ? [task.domain] : task.dirtyDomains || [],
    });
    return task;
  }

  transition(
    taskId: string,
    status: CoreTaskStatus,
    summary?: string,
    lastError?: string
  ): TaskRecord | null {
    const updated = this.queue.updateStatus(taskId, status, summary, lastError);
    if (updated) {
      this.eventBus.emit('core:task-updated', {
        source: 'core',
        summary: `Task ${updated.status}: ${updated.title}`,
        correlationId: updated.correlationId,
        affectedDomains: updated.domain ? [updated.domain] : updated.dirtyDomains || [],
      });
    }
    return updated;
  }

  prepareRetry(taskId: string): { ok: true; task: TaskRecord } | { ok: false; reason: string } {
    const res = this.queue.prepareRetry(taskId);
    if (res.ok) {
      this.eventBus.emit('core:task-updated', {
        source: 'core',
        summary: `Task retry ${res.task.attemptCount}/${res.task.maxRetries}: ${res.task.title}`,
        correlationId: res.task.correlationId,
        affectedDomains: res.task.domain ? [res.task.domain] : [],
      });
    }
    return res;
  }

  cancel(taskId: string, reason?: string): { ok: true; task: TaskRecord } | { ok: false; reason: string } {
    const res = this.queue.cancel(taskId, reason);
    if (res.ok) {
      this.eventBus.emit('core:task-updated', {
        source: 'core',
        summary: `Task cancelled: ${res.task.title}`,
        correlationId: res.task.correlationId,
        affectedDomains: res.task.domain ? [res.task.domain] : [],
      });
    }
    return res;
  }

  getById(id: string): TaskRecord | undefined {
    return this.queue.getById(id);
  }

  list(): TaskRecord[] {
    return this.queue.list();
  }

  clearFinished(): void {
    this.queue.clearFinished();
  }
}
