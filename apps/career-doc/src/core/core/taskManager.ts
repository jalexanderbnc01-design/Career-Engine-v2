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
    proposalId?: string;
    status?: CoreTaskStatus;
    summary: string;
  }): TaskRecord {
    const task = this.queue.enqueue(input);
    this.eventBus.emit('core:task-updated', {
      source: 'core',
      summary: `Task ${task.status}: ${task.title}`,
      correlationId: task.correlationId,
      affectedDomains: task.domain ? [task.domain] : [],
    });
    return task;
  }

  transition(
    taskId: string,
    status: CoreTaskStatus,
    summary?: string
  ): TaskRecord | null {
    const updated = this.queue.updateStatus(taskId, status, summary);
    if (updated) {
      this.eventBus.emit('core:task-updated', {
        source: 'core',
        summary: `Task ${updated.status}: ${updated.title}`,
        correlationId: updated.correlationId,
        affectedDomains: updated.domain ? [updated.domain] : [],
      });
    }
    return updated;
  }

  list(): TaskRecord[] {
    return this.queue.list();
  }

  clearFinished(): void {
    this.queue.clearFinished();
  }
}
