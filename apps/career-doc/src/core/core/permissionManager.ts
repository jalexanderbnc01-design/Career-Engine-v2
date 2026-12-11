import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import {
  ALL_DOMAIN_IDS,
  ApprovalAuthorization,
  DomainId,
  PermissionMatrix,
  PermissionMode,
  PermissionScope,
} from '../types';
import type { CoreEventBus } from './eventBus';

export const CORE_PERMISSIONS_KEY = 'career_engine_core_permissions_v1';

/**
 * Default Career Engine V2 safety posture:
 * Auto-observe, diagnose, and draft proposals; explicitly approve every write.
 */
export function createDefaultPermissionMatrix(): PermissionMatrix {
  const matrix = {} as PermissionMatrix;
  for (const domain of ALL_DOMAIN_IDS) {
    matrix[domain] = {
      read: 'auto',
      propose: 'auto',
      write: 'require-approval',
    };
  }
  return matrix;
}

function isValidMode(v: unknown): v is PermissionMode {
  return v === 'auto' || v === 'require-approval' || v === 'deny';
}

export class CorePermissionManager {
  private matrix: PermissionMatrix;
  private eventBus: CoreEventBus;
  private onChange?: () => void;

  constructor(eventBus: CoreEventBus) {
    this.eventBus = eventBus;
    this.matrix = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): PermissionMatrix {
    const defaults = createDefaultPermissionMatrix();
    if (typeof window === 'undefined') return defaults;
    const raw = safeJsonParse<Partial<PermissionMatrix>>(
      window.localStorage.getItem(CORE_PERMISSIONS_KEY)
    );
    if (!raw || typeof raw !== 'object') return defaults;
    for (const domain of ALL_DOMAIN_IDS) {
      const row = raw[domain];
      if (!row || typeof row !== 'object') continue;
      defaults[domain] = {
        read: isValidMode(row.read) ? row.read : 'auto',
        propose: isValidMode(row.propose) ? row.propose : 'auto',
        write: isValidMode(row.write) ? row.write : 'require-approval',
      };
    }
    return defaults;
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(CORE_PERMISSIONS_KEY, JSON.stringify(this.matrix));
    } catch {
      // Ignore storage quota issues
    }
  }

  getMatrix(): PermissionMatrix {
    const clone = {} as PermissionMatrix;
    for (const domain of ALL_DOMAIN_IDS) {
      clone[domain] = { ...this.matrix[domain] };
    }
    return clone;
  }

  evaluate(domain: DomainId, scope: PermissionScope): PermissionMode {
    return this.matrix[domain]?.[scope] || (scope === 'write' ? 'require-approval' : 'auto');
  }

  setRule(domain: DomainId, scope: PermissionScope, mode: PermissionMode): PermissionMatrix {
    const previous = this.matrix[domain][scope];
    if (previous === mode) return this.getMatrix();
    this.matrix[domain] = {
      ...this.matrix[domain],
      [scope]: mode,
    };
    this.persist();
    this.eventBus.emit('core:permission-updated', {
      source: 'core',
      summary: `Policy updated for ${domain}.${scope}: ${previous} -> ${mode}`,
      affectedDomains: [domain],
    });
    this.onChange?.();
    return this.getMatrix();
  }

  resetDefaults(): PermissionMatrix {
    this.matrix = createDefaultPermissionMatrix();
    this.persist();
    this.eventBus.emit('core:permission-updated', {
      source: 'core',
      summary: 'Permissions reset to safe defaults (auto read/propose, approve all writes).',
      affectedDomains: [...ALL_DOMAIN_IDS],
    });
    this.onChange?.();
    return this.getMatrix();
  }

  mintApprovalAuthorization(approvedBy: 'user' | 'policy-auto', note = ''): ApprovalAuthorization {
    return {
      token: makeCoreId('apr'),
      approvedBy,
      approvedAt: new Date().toISOString(),
      note: note.trim().slice(0, 400),
    };
  }

  authorizeExecution(
    domain: DomainId,
    authorization?: ApprovalAuthorization
  ): { allowed: true; approvedBy: 'user' | 'policy-auto' } | { allowed: false; reason: string } {
    const mode = this.evaluate(domain, 'write');
    if (mode === 'deny') {
      return {
        allowed: false,
        reason: `Write access to ${domain} is currently denied by Permission Manager.`,
      };
    }
    if (mode === 'require-approval') {
      if (!authorization || authorization.approvedBy !== 'user' || !authorization.token.startsWith('apr-')) {
        return {
          allowed: false,
          reason: `Explicit user approval token is required before writing to ${domain}.`,
        };
      }
      return { allowed: true, approvedBy: 'user' };
    }
    return {
      allowed: true,
      approvedBy: authorization?.approvedBy || 'policy-auto',
    };
  }
}
