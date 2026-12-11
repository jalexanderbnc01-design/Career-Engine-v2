/**
 * Shared JSON, ID, immutability, and browser storage footprint utilities used
 * across Career Engine Core, Interview Workspace, Career Plan, and Data Steward.
 */

export function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function makeCoreId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createCorrelationId(): string {
  return makeCoreId('cor');
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (!value || typeof value !== 'object') {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  const seen = new WeakSet<object>();
  const walk = (target: unknown): void => {
    if (!target || typeof target !== 'object') return;
    const obj = target as Record<string, unknown>;
    if (seen.has(obj) || Object.isFrozen(obj)) return;
    seen.add(obj);
    Object.freeze(obj);
    if (Array.isArray(obj)) {
      for (const item of obj) walk(item);
    } else {
      for (const key of Object.keys(obj)) {
        walk(obj[key]);
      }
    }
  };
  walk(value);
  return value;
}

export function estimateLocalStorageUsage(): {
  totalBytes: number;
  keyCount: number;
  topKeys: Array<{ key: string; bytes: number }>;
  estimatedQuotaBytes: number;
} {
  const estimatedQuotaBytes = 5 * 1024 * 1024;
  if (typeof window === 'undefined' || !window.localStorage) {
    return { totalBytes: 0, keyCount: 0, topKeys: [], estimatedQuotaBytes };
  }
  const entries: Array<{ key: string; bytes: number }> = [];
  let totalBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const value = window.localStorage.getItem(key) || '';
      const bytes = (key.length + value.length) * 2;
      totalBytes += bytes;
      entries.push({ key, bytes });
    }
  } catch {
    return { totalBytes: 0, keyCount: 0, topKeys: [], estimatedQuotaBytes };
  }
  entries.sort((a, b) => b.bytes - a.bytes);
  return {
    totalBytes,
    keyCount: entries.length,
    topKeys: entries.slice(0, 8),
    estimatedQuotaBytes,
  };
}
