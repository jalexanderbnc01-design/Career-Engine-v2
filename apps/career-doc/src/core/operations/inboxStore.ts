import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { CoreSeverity, DomainId, InboxItem, InboxItemKind, InboxTargetLink } from '../types';

export const CORE_INBOX_KEY = 'career_engine_core_inbox_v1';
const MAX_INBOX = 200;

export class IntelligenceInboxStore {
  private items: InboxItem[] = [];
  private onChange?: () => void;

  constructor() {
    this.items = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): InboxItem[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<InboxItem[]>(window.localStorage.getItem(CORE_INBOX_KEY));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_INBOX) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_INBOX_KEY,
        JSON.stringify(this.items.slice(0, MAX_INBOX))
      );
    } catch {
      // Avoid quota crash
    }
  }

  push(input: {
    dedupeKey: string;
    kind: InboxItemKind;
    severity: CoreSeverity;
    title: string;
    detail: string;
    domain?: DomainId;
    correlationId: string;
    sourceEvent: string;
    target?: InboxTargetLink;
  }): { item: InboxItem; created: boolean } {
    const existing = this.items.find((i) => i.dedupeKey === input.dedupeKey);
    if (existing) {
      return { item: existing, created: false };
    }
    const item: InboxItem = {
      id: makeCoreId('inb'),
      dedupeKey: input.dedupeKey,
      kind: input.kind,
      severity: input.severity,
      title: input.title,
      detail: input.detail,
      domain: input.domain,
      correlationId: input.correlationId,
      sourceEvent: input.sourceEvent,
      createdAt: new Date().toISOString(),
      read: false,
      target: input.target,
    };
    this.items = [item, ...this.items].slice(0, MAX_INBOX);
    this.persist();
    this.onChange?.();
    return { item, created: true };
  }

  setRead(id: string, read: boolean): void {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1 || this.items[idx].read === read) return;
    const updated = { ...this.items[idx], read };
    this.items = [...this.items.slice(0, idx), updated, ...this.items.slice(idx + 1)];
    this.persist();
    this.onChange?.();
  }

  markAllRead(): void {
    if (this.items.every((i) => i.read)) return;
    this.items = this.items.map((i) => ({ ...i, read: true }));
    this.persist();
    this.onChange?.();
  }

  clearRead(): void {
    this.items = this.items.filter((i) => !i.read);
    this.persist();
    this.onChange?.();
  }

  list(): InboxItem[] {
    return this.items.slice();
  }

  unreadCount(): number {
    return this.items.filter((i) => !i.read).length;
  }
}
