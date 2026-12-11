import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import {
  ALL_DOMAIN_IDS,
  ApprovalAuthorization,
  ApprovalScope,
  DEFAULT_PROPOSAL_TTL_MS,
  DomainId,
  MAX_TASK_PLAN_STEPS,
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

  mintApprovalAuthorization(
    approvedBy: 'user' | 'policy-auto',
    note = '',
    scope?: Partial<ApprovalScope>
  ): ApprovalAuthorization {
    const now = Date.now();
    const fullScope: ApprovalScope = {
      kind: scope?.kind || 'single-action',
      planId: scope?.planId,
      planRevision: scope?.planRevision,
      domains: scope?.domains && scope.domains.length ? Array.from(new Set(scope.domains)) : [...ALL_DOMAIN_IDS],
      stepIds: scope?.stepIds ? [...scope.stepIds].slice(0, MAX_TASK_PLAN_STEPS) : undefined,
      maxSteps: Math.min(MAX_TASK_PLAN_STEPS, scope?.maxSteps || 1),
      proposalRevision: scope?.proposalRevision ?? 1,
      expiresAt:
        scope && 'expiresAt' in scope
          ? scope.expiresAt ?? null
          : new Date(now + DEFAULT_PROPOSAL_TTL_MS).toISOString(),
    };
    return {
      token: makeCoreId('apr'),
      approvedBy,
      approvedAt: new Date(now).toISOString(),
      note: note.trim().slice(0, 400),
      scope: fullScope,
    };
  }

  authorizeExecution(
    domain: DomainId,
    authorization?: ApprovalAuthorization,
    expectedProposalRevision?: number,
    nowMs = Date.now()
  ): { allowed: true; approvedBy: 'user' | 'policy-auto' } | { allowed: false; reason: string } {
    const mode = this.evaluate(domain, 'write');
    if (mode === 'deny') {
      return {
        allowed: false,
        reason: `Write access to ${domain} is currently denied by Permission Manager.`,
      };
    }

    if (authorization?.scope) {
      if (
        authorization.scope.expiresAt &&
        Number.isFinite(Date.parse(authorization.scope.expiresAt)) &&
        nowMs > Date.parse(authorization.scope.expiresAt)
      ) {
        return {
          allowed: false,
          reason: 'Approval authorization has expired. Refresh and re-approve this proposal.',
        };
      }
      if (
        expectedProposalRevision !== undefined &&
        authorization.scope.proposalRevision !== expectedProposalRevision
      ) {
        return {
          allowed: false,
          reason: `Authorization matches revision ${authorization.scope.proposalRevision}, not current revision ${expectedProposalRevision}.`,
        };
      }
      if (!authorization.scope.domains.includes(domain)) {
        return {
          allowed: false,
          reason: `Authorization scope does not grant write access to domain ${domain}.`,
        };
      }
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

  authorizeScopedPlan(input: {
    planId: string;
    planRevision: number;
    stepIds: string[];
    domains: DomainId[];
    proposalRevision: number;
    authorization?: ApprovalAuthorization;
    nowMs?: number;
  }): { allowed: true; approvedBy: 'user' | 'policy-auto' } | { allowed: false; reason: string } {
    if (input.stepIds.length === 0 || input.stepIds.length > MAX_TASK_PLAN_STEPS) {
      return {
        allowed: false,
        reason: `Scoped plan execution must contain between 1 and ${MAX_TASK_PLAN_STEPS} steps.`,
      };
    }
    const auth = input.authorization;
    const nowMs = input.nowMs ?? Date.now();
    for (const domain of input.domains) {
      const check = this.authorizeExecution(domain, auth, input.proposalRevision, nowMs);
      if (!check.allowed) return check;
    }
    if (auth?.scope) {
      if (auth.scope.kind !== 'bounded-plan') {
        return { allowed: false, reason: 'Authorization token is not scoped for multi-step plan execution.' };
      }
      if (auth.scope.planId && auth.scope.planId !== input.planId) {
        return { allowed: false, reason: 'Authorization scope plan ID does not match target plan.' };
      }
      if (auth.scope.planRevision !== undefined && auth.scope.planRevision !== input.planRevision) {
        return { allowed: false, reason: 'Task plan revision changed after approval was minted.' };
      }
      const allowedSteps = new Set(auth.scope.stepIds || []);
      for (const sid of input.stepIds) {
        if (!allowedSteps.has(sid)) {
          return { allowed: false, reason: `Step ${sid} is outside the approved authorization scope.` };
        }
      }
    }
    return { allowed: true, approvedBy: auth?.approvedBy || 'user' };
  }
}
