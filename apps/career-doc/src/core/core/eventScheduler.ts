import type { CoreEventRecord, DomainId, EventSchedulerStats } from '../types';

export interface EventSchedulerOptions {
  debounceMs?: number;
  dedupeWindowMs?: number;
  cooldownMs?: number;
  onTrigger: (trigger: string, dirtyDomains: DomainId[], lastCorrelationId: string) => void;
  onQueued?: (trigger: string, dirtyDomains: DomainId[]) => void;
}

const AUTHORIZED_CHANNELS = new Set([
  'ce:profile-synced',
  'ce:compiled-profile-update',
  'ce:propose-profile-update',
  'ce:settings-synced',
  'ce:target-settings-sync',
  'ce:skills-updated',
  'ce:saved-jobs-updated',
  'ce:applications-updated',
  'ce:interview-analytics-updated',
  'ce:career-plan-summary-updated',
  'ce:assign-job-to-career-plan',
  'ce:resume-updated',
  'ce:tasks-updated',
  'core:storage-changed',
]);

/**
 * P2-02 Event-driven inspection scheduler for Data Steward.
 * Enforces:
 * 1. Authorized workspace event filtering.
 * 2. Executor correlation echo suppression and post-execution cooldown.
 * 3. Signature deduplication across rapid bursts (`dedupeWindowMs`).
 * 4. Domain-scoped coalescing with debounce (`debounceMs`).
 * 5. Re-entrancy guard preventing recursive inspection loops.
 */
export class CoreEventScheduler {
  private readonly debounceMs: number;
  private readonly dedupeWindowMs: number;
  private readonly cooldownMs: number;
  private readonly onTrigger: EventSchedulerOptions['onTrigger'];
  private readonly onQueued?: EventSchedulerOptions['onQueued'];

  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirtyDomains = new Set<DomainId>();
  private lastReason = '';
  private lastCorrelationId = '';
  private recentSignatures = new Map<string, number>();
  private suppressedCorrelations = new Map<string, number>();
  private cooldownUntil = 0;
  private inInspection = false;
  private pausedHidden = false;
  private pausedFlushPending = false;

  private acceptedCount = 0;
  private deduplicatedCount = 0;
  private suppressedLoopCount = 0;
  private scheduledRunsCount = 0;
  private lastScheduledReason: string | null = null;
  private lastScheduledAt: string | null = null;

  constructor(options: EventSchedulerOptions) {
    this.debounceMs = options.debounceMs ?? 450;
    this.dedupeWindowMs = options.dedupeWindowMs ?? 800;
    this.cooldownMs = options.cooldownMs ?? 900;
    this.onTrigger = options.onTrigger;
    this.onQueued = options.onQueued;
  }

  markExecutorCorrelation(correlationId: string, now = Date.now()): void {
    this.suppressedCorrelations.set(correlationId, now + 4000);
    this.cooldownUntil = Math.max(this.cooldownUntil, now + this.cooldownMs);
    this.pruneExpiredMaps(now);
  }

  setInspectionActive(active: boolean, now = Date.now()): void {
    this.inInspection = active;
    if (!active) {
      this.cooldownUntil = Math.max(this.cooldownUntil, now + 250);
    }
  }

  /**
   * Respects browser tab visibility lifecycle (P4-02): avoids firing scheduled
   * inspections while the document is hidden and flushes deferred dirty domains
   * cleanly when the user returns to the active tab.
   */
  setHidden(hidden: boolean): boolean {
    this.pausedHidden = hidden;
    if (hidden) {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
        this.pausedFlushPending = this.dirtyDomains.size > 0;
      }
      return false;
    }
    if (this.pausedFlushPending && this.dirtyDomains.size > 0 && !this.inInspection) {
      this.pausedFlushPending = false;
      return this.flush();
    }
    this.pausedFlushPending = false;
    return false;
  }

  private pruneExpiredMaps(now: number): void {
    for (const [sig, ts] of this.recentSignatures.entries()) {
      if (now - ts > this.dedupeWindowMs * 2) {
        this.recentSignatures.delete(sig);
      }
    }
    for (const [cid, exp] of this.suppressedCorrelations.entries()) {
      if (now > exp) {
        this.suppressedCorrelations.delete(cid);
      }
    }
  }

  ingest(
    event: CoreEventRecord,
    now = Date.now()
  ): 'scheduled' | 'deduplicated' | 'suppressed-loop' | 'ignored' {
    if (event.source !== 'dom-bridge' && event.source !== 'storage') {
      if (event.source === 'executor') {
        this.markExecutorCorrelation(event.correlationId, now);
      }
      return 'ignored';
    }
    if (!AUTHORIZED_CHANNELS.has(event.channel) || event.affectedDomains.length === 0) {
      return 'ignored';
    }

    this.pruneExpiredMaps(now);

    if (
      this.inInspection ||
      now < this.cooldownUntil ||
      this.suppressedCorrelations.has(event.correlationId)
    ) {
      this.suppressedLoopCount += 1;
      return 'suppressed-loop';
    }

    const sortedDomains = [...new Set(event.affectedDomains)].sort().join(',');
    const signature = `${event.channel}|${sortedDomains}|${event.summary}`;
    const lastSeen = this.recentSignatures.get(signature);
    if (lastSeen !== undefined && now - lastSeen < this.dedupeWindowMs) {
      this.deduplicatedCount += 1;
      return 'deduplicated';
    }

    this.recentSignatures.set(signature, now);
    this.acceptedCount += 1;
    for (const d of event.affectedDomains) {
      this.dirtyDomains.add(d);
    }
    this.lastReason = `Event: ${event.channel}`;
    this.lastCorrelationId = event.correlationId;

    const pendingList = Array.from(this.dirtyDomains);
    this.onQueued?.(this.lastReason, pendingList);

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pausedHidden) {
      this.pausedFlushPending = true;
    } else {
      this.timer = setTimeout(() => {
        this.flush();
      }, this.debounceMs);
    }

    return 'scheduled';
  }

  flush(): boolean {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.dirtyDomains.size === 0 || this.inInspection) {
      return false;
    }
    const domains = Array.from(this.dirtyDomains);
    const reason = this.lastReason || 'Scheduled workspace inspection';
    const cid = this.lastCorrelationId;
    this.dirtyDomains.clear();
    this.scheduledRunsCount += 1;
    this.lastScheduledReason = reason;
    this.lastScheduledAt = new Date().toISOString();
    this.onTrigger(reason, domains, cid);
    return true;
  }

  cancelPending(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirtyDomains.clear();
  }

  getStats(): EventSchedulerStats {
    return {
      debounceMs: this.debounceMs,
      dedupeWindowMs: this.dedupeWindowMs,
      cooldownMs: this.cooldownMs,
      acceptedCount: this.acceptedCount,
      deduplicatedCount: this.deduplicatedCount,
      suppressedLoopCount: this.suppressedLoopCount,
      scheduledRunsCount: this.scheduledRunsCount,
      pendingDirtyDomains: Array.from(this.dirtyDomains),
      lastScheduledReason: this.lastScheduledReason,
      lastScheduledAt: this.lastScheduledAt,
      pausedHidden: this.pausedHidden,
      pausedFlushPending: this.pausedFlushPending,
    };
  }
}
