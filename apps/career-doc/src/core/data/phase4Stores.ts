/**
 * Phase 4 bounded, schema-versioned localStorage repositories (V2.3.0).
 *
 * - Authoritative career decisions (`career_engine_core_decisions_v1`) and
 *   workspace backup restores are exposed ONLY through `internalDomainWriters`
 *   for approval-gated execution by the Operations Executor.
 * - Derived briefing cache, coordination trace log, and per-day dismissed
 *   recommendation fingerprints are non-authoritative operational caches.
 */
import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type {
  CareerBriefingRecord,
  CareerDecisionRecord,
  CoordinationRunRecord,
  DecisionStatus,
  WorkspaceBackupEnvelope,
} from '../types';
import { CORE_APP_PACKAGES_KEY } from './applicationPackages';
import {
  CORE_COVER_LETTERS_KEY,
  CORE_EVIDENCE_LINKS_KEY,
  CORE_JOB_PREFS_KEY,
  CORE_RECORD_LINKS_KEY,
  CORE_RESUME_VERSIONS_KEY,
} from './phase3Stores';
import { KEYS } from './storageKeys';

export const CORE_DECISIONS_KEY = 'career_engine_core_decisions_v1';
export const CORE_BRIEFINGS_KEY = 'career_engine_core_briefings_v1';
export const CORE_COORD_TRACES_KEY = 'career_engine_core_coord_traces_v1';
export const CORE_DISMISSED_RECS_KEY = 'career_engine_core_dismissed_recs_v1';

const MAX_DECISIONS = 60;
const MAX_DAILY_BRIEFINGS = 14;
const MAX_WEEKLY_BRIEFINGS = 8;
const MAX_COORD_TRACES = 20;
const MAX_BACKUP_TOTAL_BYTES = 4_500_000;

export const RECOGNIZED_BACKUP_KEYS: readonly string[] = Array.from(
  new Set([
    KEYS.canonicalProfile,
    KEYS.compiledProfile,
    KEYS.legacyAiProposals,
    KEYS.careerDocWorkspace,
    KEYS.mainUiWorkspace,
    KEYS.standaloneEnvelope,
    KEYS.skillsDb,
    ...KEYS.savedJobsAll,
    KEYS.interviewSessions,
    KEYS.interviewAnalytics,
    KEYS.interviewTasks,
    KEYS.careerPlanState,
    KEYS.careerPlanSummary,
    KEYS.careerPlanJobRoutes,
    KEYS.careerPlanTasks,
    CORE_APP_PACKAGES_KEY,
    CORE_RESUME_VERSIONS_KEY,
    CORE_EVIDENCE_LINKS_KEY,
    CORE_COVER_LETTERS_KEY,
    CORE_JOB_PREFS_KEY,
    CORE_RECORD_LINKS_KEY,
    CORE_DECISIONS_KEY,
    'career_engine_core_permissions_v1',
    'career_engine_core_proposals_v1',
    'career_engine_core_history_v1',
    'career_engine_core_tasks_v1',
    'career_engine_core_task_plans_v1',
    'career_engine_core_inbox_v1',
    'career_engine_core_findings_v1',
  ])
);

const RECOGNIZED_BACKUP_KEY_SET = new Set(RECOGNIZED_BACKUP_KEYS);

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function computeFnvChecksum(raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeBackupEntriesChecksum(entries: Record<string, string>): string {
  const canonicalPairs = Object.keys(entries)
    .sort()
    .map((k) => [k, entries[k]]);
  return computeFnvChecksum(JSON.stringify(canonicalPairs));
}

export const careerDecisionsRepository = {
  list(): CareerDecisionRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<CareerDecisionRecord[]>(
      window.localStorage.getItem(CORE_DECISIONS_KEY)
    );
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((d) => d && typeof d.id === 'string' && typeof d.title === 'string')
      .slice(0, MAX_DECISIONS);
  },

  upsert(record: CareerDecisionRecord): { before: string; after: string; record: CareerDecisionRecord } {
    const current = this.list();
    const existing = current.find((d) => d.id === record.id);
    const now = new Date().toISOString();
    const clean: CareerDecisionRecord = {
      ...record,
      schemaVersion: 1,
      id: record.id || makeCoreId('dec'),
      title: record.title.trim() || 'Untitled Career Decision',
      objective: record.objective.trim(),
      createdAt: existing ? existing.createdAt : record.createdAt || now,
      updatedAt: now,
    };
    const next = existing
      ? [clean, ...current.filter((d) => d.id !== existing.id)]
      : [clean, ...current];
    writeJson(CORE_DECISIONS_KEY, next.slice(0, MAX_DECISIONS));
    return {
      before: existing
        ? `Decision "${existing.title}" (${existing.status}, ${existing.options.length} option(s))`
        : `${current.length} saved decision record(s)`,
      after: `Saved decision "${clean.title}" (${clean.status}, ${clean.options.length} option(s), ${clean.criteria.length} criteria)`,
      record: clean,
    };
  },

  setStatus(
    decisionId: string,
    status: DecisionStatus
  ): { before: string; after: string; record: CareerDecisionRecord } {
    const current = this.list();
    const existing = current.find((d) => d.id === decisionId);
    if (!existing) {
      throw new Error(`Career decision ${decisionId} was not found.`);
    }
    const updated: CareerDecisionRecord = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    const next = [updated, ...current.filter((d) => d.id !== decisionId)];
    writeJson(CORE_DECISIONS_KEY, next.slice(0, MAX_DECISIONS));
    return {
      before: `Decision "${existing.title}" (${existing.status})`,
      after: `Decision "${updated.title}" marked ${status}`,
      record: updated,
    };
  },
};

export const briefingsCacheRepository = {
  list(): CareerBriefingRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<CareerBriefingRecord[]>(
      window.localStorage.getItem(CORE_BRIEFINGS_KEY)
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b) => b && typeof b.periodKey === 'string' && (b.period === 'daily' || b.period === 'weekly'));
  },

  getByPeriodKey(period: 'daily' | 'weekly', periodKey: string): CareerBriefingRecord | undefined {
    return this.list().find((b) => b.period === period && b.periodKey === periodKey);
  },

  save(record: CareerBriefingRecord): CareerBriefingRecord {
    const existing = this.list().filter(
      (b) => !(b.period === record.period && b.periodKey === record.periodKey)
    );
    const merged = [record, ...existing];
    const dailies = merged.filter((b) => b.period === 'daily').slice(0, MAX_DAILY_BRIEFINGS);
    const weeklies = merged.filter((b) => b.period === 'weekly').slice(0, MAX_WEEKLY_BRIEFINGS);
    try {
      writeJson(CORE_BRIEFINGS_KEY, [...dailies, ...weeklies]);
    } catch {
      // Ignore quota errors on non-authoritative briefing cache
    }
    return record;
  },
};

export const coordinationTracesRepository = {
  list(): CoordinationRunRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<CoordinationRunRecord[]>(
      window.localStorage.getItem(CORE_COORD_TRACES_KEY)
    );
    return Array.isArray(parsed) ? parsed.slice(0, MAX_COORD_TRACES) : [];
  },

  saveAll(runs: CoordinationRunRecord[]): void {
    try {
      writeJson(CORE_COORD_TRACES_KEY, runs.slice(0, MAX_COORD_TRACES));
    } catch {
      // Ignore quota errors on non-authoritative trace cache
    }
  },
};

interface DismissedRecStore {
  dayKey: string;
  fingerprints: string[];
}

export const dismissedRecommendationsRepository = {
  listForDay(dayKey: string): string[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<DismissedRecStore>(
      window.localStorage.getItem(CORE_DISMISSED_RECS_KEY)
    );
    if (!parsed || parsed.dayKey !== dayKey || !Array.isArray(parsed.fingerprints)) {
      return [];
    }
    return parsed.fingerprints.filter((f): f is string => typeof f === 'string').slice(0, 100);
  },

  dismiss(dayKey: string, fingerprint: string): string[] {
    const next = Array.from(new Set([...this.listForDay(dayKey), fingerprint])).slice(0, 100);
    try {
      writeJson(CORE_DISMISSED_RECS_KEY, { dayKey, fingerprints: next });
    } catch {
      // Ignore quota errors
    }
    return next;
  },

  clear(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(CORE_DISMISSED_RECS_KEY);
    } catch {
      // Ignore
    }
  },
};

export function exportWorkspaceBackupEnvelope(appVersion = '2.3.0'): WorkspaceBackupEnvelope {
  const entries: Record<string, string> = {};
  let totalBytes = 0;
  if (typeof window !== 'undefined') {
    for (const key of RECOGNIZED_BACKUP_KEYS) {
      const val = window.localStorage.getItem(key);
      if (typeof val === 'string') {
        entries[key] = val;
        totalBytes += val.length * 2;
      }
    }
  }
  return {
    schemaVersion: 1,
    appName: 'Career Engine V2',
    appVersion,
    exportedAt: new Date().toISOString(),
    keyCount: Object.keys(entries).length,
    totalBytes,
    checksum: computeBackupEntriesChecksum(entries),
    entries,
  };
}

/**
 * Executor-only restore handler applying validated backup entries exclusively
 * for allowlisted Career Engine storage keys.
 */
export function restoreWorkspaceBackupEntries(entries: Record<string, string>): {
  before: string;
  after: string;
  restoredKeys: string[];
} {
  if (typeof window === 'undefined') {
    return { before: 'No browser storage available', after: 'Skipped', restoredKeys: [] };
  }
  const safeKeys = Object.keys(entries).filter(
    (k) => RECOGNIZED_BACKUP_KEY_SET.has(k) && typeof entries[k] === 'string'
  );
  if (safeKeys.length === 0) {
    throw new Error('Backup restore contains zero recognized Career Engine storage keys.');
  }
  let totalBytes = 0;
  for (const k of safeKeys) {
    totalBytes += entries[k].length * 2;
  }
  if (totalBytes > MAX_BACKUP_TOTAL_BYTES) {
    throw new Error(`Backup payload exceeds safe restore cap (${MAX_BACKUP_TOTAL_BYTES} bytes).`);
  }
  const existingPresent = safeKeys.filter((k) => window.localStorage.getItem(k) !== null).length;
  for (const k of safeKeys) {
    window.localStorage.setItem(k, entries[k]);
  }
  return {
    before: `${existingPresent} of ${safeKeys.length} target key(s) held existing local data`,
    after: `Restored ${safeKeys.length} validated Career Engine storage key(s)`,
    restoredKeys: safeKeys,
  };
}
