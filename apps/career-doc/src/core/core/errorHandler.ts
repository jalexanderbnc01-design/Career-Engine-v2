import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { CoreErrorRecord } from '../types';
import type { CoreEventBus } from './eventBus';

export const CORE_ERRORS_KEY = 'career_engine_core_errors_v1';
const MAX_ERRORS = 80;

export class CoreErrorHandler {
  private errors: CoreErrorRecord[] = [];
  private eventBus: CoreEventBus;
  private onChange?: () => void;

  constructor(eventBus: CoreEventBus) {
    this.eventBus = eventBus;
    this.errors = this.load();
    this.eventBus.setErrorReporter((source, err, correlationId) => {
      this.capture(source, err, 'error', correlationId);
    });
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): CoreErrorRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<CoreErrorRecord[]>(window.localStorage.getItem(CORE_ERRORS_KEY));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ERRORS) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CORE_ERRORS_KEY, JSON.stringify(this.errors.slice(0, MAX_ERRORS)));
    } catch {
      // Avoid cascading storage errors
    }
  }

  capture(
    source: string,
    err: unknown,
    severity: 'error' | 'warning' = 'error',
    correlationId?: string
  ): CoreErrorRecord {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'string'
        ? err
        : 'Unexpected Core runtime error.';
    const record: CoreErrorRecord = {
      id: makeCoreId('err'),
      severity,
      source,
      message: message.slice(0, 500),
      correlationId,
      timestamp: new Date().toISOString(),
    };
    this.errors = [record, ...this.errors].slice(0, MAX_ERRORS);
    this.persist();
    if (!source.startsWith('eventBus:core:error')) {
      this.eventBus.emit('core:error', {
        source: 'core',
        summary: `${severity === 'error' ? 'Error' : 'Warning'} in ${source}: ${record.message}`,
        correlationId,
      });
    }
    this.onChange?.();
    return record;
  }

  list(): CoreErrorRecord[] {
    return this.errors.slice();
  }

  clear(): void {
    this.errors = [];
    this.persist();
    this.onChange?.();
  }
}
