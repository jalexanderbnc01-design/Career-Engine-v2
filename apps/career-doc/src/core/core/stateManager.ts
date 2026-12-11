import type { CoreSnapshot } from '../types';

export type CoreStateListener = (snapshot: CoreSnapshot) => void;

export class CoreStateManager {
  private state: CoreSnapshot;
  private listeners = new Set<CoreStateListener>();

  constructor(initialState: CoreSnapshot) {
    this.state = initialState;
  }

  getState(): CoreSnapshot {
    return this.state;
  }

  setState(updater: CoreSnapshot | ((prev: CoreSnapshot) => CoreSnapshot)): void {
    const next = typeof updater === 'function' ? updater(this.state) : updater;
    this.state = next;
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
}
