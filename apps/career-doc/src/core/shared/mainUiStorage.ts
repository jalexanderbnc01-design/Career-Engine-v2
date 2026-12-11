import { safeJsonParse } from './safeJson';

export const MAIN_UI_WORKSPACE_KEY = 'xelime-career-workspace-v2';
export const STANDALONE_STORE_KEY = 'career_engine_standalone_store_v1';

export interface ShellStorageBridge {
  getShellStorageItem?: (key: string) => string | null;
  setShellStorageItem?: (key: string, value: string) => void;
}

/**
 * Reads Career Engine's primary legacy shell workspace payload transparently
 * whether accessed through a workspace bridge, the standalone JSON envelope,
 * or direct `localStorage`.
 */
export function readMainUiWorkspace(
  bridge?: ShellStorageBridge
): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  try {
    const viaBridge = bridge?.getShellStorageItem?.(MAIN_UI_WORKSPACE_KEY);
    if (viaBridge) {
      const parsed = safeJsonParse<Record<string, unknown>>(viaBridge);
      if (parsed) return parsed;
    }
    const envelope = safeJsonParse<Record<string, string>>(
      window.localStorage.getItem(STANDALONE_STORE_KEY)
    );
    if (envelope && typeof envelope[MAIN_UI_WORKSPACE_KEY] === 'string') {
      return safeJsonParse<Record<string, unknown>>(envelope[MAIN_UI_WORKSPACE_KEY]);
    }
    return safeJsonParse<Record<string, unknown>>(
      window.localStorage.getItem(MAIN_UI_WORKSPACE_KEY)
    );
  } catch {
    return null;
  }
}

/**
 * Writes the primary legacy shell workspace JSON to direct storage and mirrors
 * inside the standalone envelope when that envelope already exists.
 * Must only be called by existing workspace sync paths or the authorized
 * Career Engine Core Operations Executor.
 */
export function writeMainUiWorkspace(
  workspace: Record<string, unknown>,
  bridge?: ShellStorageBridge
): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(workspace);
  if (bridge?.setShellStorageItem) {
    bridge.setShellStorageItem(MAIN_UI_WORKSPACE_KEY, serialized);
  }
  window.localStorage.setItem(MAIN_UI_WORKSPACE_KEY, serialized);
  const envelopeRaw = window.localStorage.getItem(STANDALONE_STORE_KEY);
  const envelope = safeJsonParse<Record<string, string>>(envelopeRaw);
  if (envelope && typeof envelope === 'object') {
    envelope[MAIN_UI_WORKSPACE_KEY] = serialized;
    window.localStorage.setItem(STANDALONE_STORE_KEY, JSON.stringify(envelope));
  }
}
