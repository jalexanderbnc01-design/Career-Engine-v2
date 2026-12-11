import type { StewardViewId } from '../types';

/**
 * Navigates to a Data Steward section and optional focused record identifier
 * both when executing inside the host window and when embedded inside a
 * same-origin Career Doc iframe.
 */
export function openDataStewardFromAnyFrame(view: StewardViewId, itemId?: string): void {
  if (typeof window === 'undefined') return;
  const detail = itemId ? { view, itemId } : { view };
  window.dispatchEvent(new CustomEvent('ce:open-data-steward', { detail }));
  try {
    if (window.parent && window.parent !== window) {
      window.parent.dispatchEvent(new CustomEvent('ce:open-data-steward', { detail }));
      window.parent.postMessage(
        { type: 'ce:open-data-steward', view, ...(itemId ? { itemId } : {}) },
        window.location.origin
      );
    }
  } catch {
    // Ignore cross-origin isolation errors gracefully
  }
}
