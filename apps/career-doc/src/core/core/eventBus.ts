import { createCorrelationId, makeCoreId } from '../shared/safeJson';
import type { CoreEventRecord, DomainId, EventBusDiagnostics } from '../types';

export const BRIDGED_LEGACY_EVENTS: Array<{ eventName: string; domains: DomainId[] }> = [
  { eventName: 'ce:profile-synced', domains: ['identity', 'employment', 'skills'] },
  { eventName: 'ce:compiled-profile-update', domains: ['identity', 'skills'] },
  { eventName: 'ce:propose-profile-update', domains: ['identity'] },
  { eventName: 'ce:settings-synced', domains: ['identity'] },
  { eventName: 'ce:target-settings-sync', domains: ['identity', 'opportunities'] },
  { eventName: 'ce:skills-updated', domains: ['skills'] },
  { eventName: 'ce:saved-jobs-updated', domains: ['opportunities'] },
  { eventName: 'ce:applications-updated', domains: ['applications'] },
  { eventName: 'ce:interview-analytics-updated', domains: ['applications', 'skills'] },
  { eventName: 'ce:career-plan-summary-updated', domains: ['careerPlans'] },
  { eventName: 'ce:open-career-plan', domains: ['careerPlans'] },
  { eventName: 'ce:assign-job-to-career-plan', domains: ['opportunities', 'careerPlans'] },
  { eventName: 'ce:open-interview-workspace', domains: ['applications'] },
  { eventName: 'ce:resume-updated', domains: ['resumes'] },
  { eventName: 'ce:tasks-updated', domains: ['careerPlans', 'applications'] },
];

export const STORAGE_KEY_DOMAIN_MAP: Array<{ match: string; domains: DomainId[] }> = [
  { match: 'canonical_profile', domains: ['identity', 'employment', 'skills', 'resumes'] },
  { match: 'compiled_profile', domains: ['identity'] },
  { match: 'ai_proposals', domains: ['identity'] },
  { match: 'career_engine_workspace_v1', domains: ['identity', 'resumes', 'applications', 'skills'] },
  { match: 'xelime-career-workspace-v2', domains: ['identity', 'employment', 'skills', 'applications'] },
  { match: 'career_engine_standalone_store_v1', domains: ['identity', 'employment', 'applications'] },
  { match: 'career_launch_system_db', domains: ['skills'] },
  { match: 'saved_jobs', domains: ['opportunities'] },
  { match: 'saved-jobs', domains: ['opportunities'] },
  { match: 'interview_sessions', domains: ['applications', 'resumes', 'skills'] },
  { match: 'interview_analytics', domains: ['applications', 'skills'] },
  { match: 'career-progression-workspace', domains: ['careerPlans', 'employment'] },
  { match: 'career_plan', domains: ['careerPlans', 'opportunities'] },
];

export type CoreEventListener = (event: CoreEventRecord, detail?: unknown) => void;

const MAX_EVENT_BUFFER = 120;

export function inferDomainsForStorageKey(key: string | null): DomainId[] {
  if (!key) {
    return ['identity', 'employment', 'skills', 'opportunities', 'applications', 'resumes', 'careerPlans'];
  }
  if (key.startsWith('career_engine_core_')) return [];
  const found = new Set<DomainId>();
  for (const rule of STORAGE_KEY_DOMAIN_MAP) {
    if (key.includes(rule.match)) {
      for (const d of rule.domains) found.add(d);
    }
  }
  return Array.from(found);
}

export class CoreEventBus {
  private listeners = new Map<string, Set<CoreEventListener>>();
  private buffer: CoreEventRecord[] = [];
  private domTeardowns: Array<() => void> = [];
  private bridged = false;
  private totalEmitted = 0;
  private listenerErrorCount = 0;
  private onError?: (source: string, err: unknown, correlationId?: string) => void;

  setErrorReporter(reporter: (source: string, err: unknown, correlationId?: string) => void): void {
    this.onError = reporter;
  }

  on(channel: string, listener: CoreEventListener): () => void {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.listeners.delete(channel);
      }
    };
  }

  emit(
    channel: string,
    options: {
      source?: CoreEventRecord['source'];
      summary: string;
      correlationId?: string;
      affectedDomains?: DomainId[];
      detail?: unknown;
    }
  ): CoreEventRecord {
    const record: CoreEventRecord = {
      id: makeCoreId('evt'),
      channel,
      source: options.source || 'core',
      correlationId: options.correlationId || createCorrelationId(),
      summary: options.summary,
      timestamp: new Date().toISOString(),
      affectedDomains: options.affectedDomains || [],
    };
    this.totalEmitted += 1;
    this.buffer = [record, ...this.buffer].slice(0, MAX_EVENT_BUFFER);

    const targets = [
      ...(this.listeners.get(channel) || []),
      ...(this.listeners.get('*') || []),
    ];
    for (const listener of targets) {
      try {
        listener(record, options.detail);
      } catch (err) {
        this.listenerErrorCount += 1;
        this.onError?.(`eventBus:${channel}`, err, record.correlationId);
      }
    }
    return record;
  }

  dispatchDomEvent(eventName: string, detail?: unknown, affectedDomains: DomainId[] = [], correlationId?: string): void {
    const cid = correlationId || createCorrelationId();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(eventName, {
          detail: detail && typeof detail === 'object' ? { ...(detail as Record<string, unknown>), __ceCoreCid: cid } : detail,
        })
      );
    } else {
      this.emit(eventName, {
        source: 'executor',
        summary: `Dispatched ${eventName}`,
        correlationId: cid,
        affectedDomains,
        detail,
      });
    }
  }

  attachBrowserBridges(): void {
    if (this.bridged || typeof window === 'undefined') return;
    this.bridged = true;

    for (const entry of BRIDGED_LEGACY_EVENTS) {
      const handler = (ev: Event) => {
        const custom = ev as CustomEvent;
        const rawDetail = custom.detail as Record<string, unknown> | undefined;
        const cid = typeof rawDetail?.__ceCoreCid === 'string' ? rawDetail.__ceCoreCid : createCorrelationId();
        const isExecutor = typeof rawDetail?.__ceCoreCid === 'string';
        this.emit(entry.eventName, {
          source: isExecutor ? 'executor' : 'dom-bridge',
          summary: `${isExecutor ? 'Executor broadcast' : 'Observed'} ${entry.eventName}`,
          correlationId: cid,
          affectedDomains: entry.domains,
          detail: custom.detail,
        });
      };
      window.addEventListener(entry.eventName, handler);
      this.domTeardowns.push(() => window.removeEventListener(entry.eventName, handler));
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key && ev.key.startsWith('career_engine_core_')) return;
      const domains = inferDomainsForStorageKey(ev.key);
      if (domains.length === 0) return;
      this.emit('core:storage-changed', {
        source: 'storage',
        summary: `External storage change on ${ev.key || 'localStorage'}`,
        affectedDomains: domains,
        detail: { key: ev.key },
      });
    };
    window.addEventListener('storage', onStorage);
    this.domTeardowns.push(() => window.removeEventListener('storage', onStorage));
  }

  detachBrowserBridges(): void {
    for (const fn of this.domTeardowns) {
      try {
        fn();
      } catch {
        // Ignore teardown errors
      }
    }
    this.domTeardowns = [];
    this.bridged = false;
  }

  getRecentEvents(limit = 60): CoreEventRecord[] {
    return this.buffer.slice(0, limit);
  }

  getDiagnostics(): EventBusDiagnostics {
    const entries = Array.from(this.listeners.entries()).map(([channel, set]) => ({
      channel,
      listeners: set.size,
    }));
    entries.sort((a, b) => b.listeners - a.listeners || a.channel.localeCompare(b.channel));
    return {
      bridged: this.bridged,
      bridgedChannelCount: BRIDGED_LEGACY_EVENTS.length,
      activeChannelCount: entries.length,
      totalListeners: entries.reduce((sum, e) => sum + e.listeners, 0),
      totalEmitted: this.totalEmitted,
      listenerErrorCount: this.listenerErrorCount,
      bufferedEvents: this.buffer.length,
      topChannels: entries.slice(0, 10),
    };
  }
}
