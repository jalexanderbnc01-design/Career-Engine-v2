import type { CoreSnapshot } from '../types';

export type CoreStateListener = (snapshot: CoreSnapshot) => void;

export class CoreStateManager {
  private state: CoreSnapshot;
  private listeners = new Set<CoreStateListener>();
  private notificationCount = 0;
  private lastNotifiedAt: string | null = null;

  constructor(initialState: CoreSnapshot) {
    this.state = initialState;
  }

  getState(): CoreSnapshot {
    return this.state;
  }

  setState(updater: CoreSnapshot | ((prev: CoreSnapshot) => CoreSnapshot)): void {
    const next = typeof updater === 'function' ? updater(this.state) : updater;
    this.state = next;
    this.notificationCount += 1;
    this.lastNotifiedAt = new Date().toISOString();
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch {
        // Isolate subscriber exceptions so one view never blocks core updates
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ce:steward-state-updated', {
          detail: {
            counts: this.state.counts,
            lifecycleStatus: this.state.lifecycleStatus,
            lastInspectionAt: this.state.lastInspectionAt,
            booted: this.state.booted,
          },
        })
      );
    }
  }

  subscribe(listener: CoreStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getMetrics(): {
    notificationCount: number;
    lastNotifiedAt: string | null;
    activeSubscriberCount: number;
  } {
    return {
      notificationCount: this.notificationCount,
      lastNotifiedAt: this.lastNotifiedAt,
      activeSubscriberCount: this.listeners.size,
    };
  }
}
