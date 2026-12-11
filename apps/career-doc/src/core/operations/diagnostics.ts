/**
 * P4-05 — System Optimization, Runtime Diagnostics & Backup Validation.
 *
 * Strictly read-only diagnostic reporting and backup envelope validation.
 * Restoring a validated backup creates a `ProposalDraft` routed through the
 * Approval Center and Operations Executor (with raw pre-write rollback snapshots).
 */
import { phase3Readers } from '../data';
import { CORE_APP_PACKAGES_KEY } from '../data/applicationPackages';
import {
  computeBackupEntriesChecksum,
  computeFnvChecksum,
  RECOGNIZED_BACKUP_KEYS,
} from '../data/phase4Stores';
import { getAiDiagnosticsStats } from '../shared/aiCompletion';
import { estimateLocalStorageUsage } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type BackupValidationPreview,
  type ConsistencyCheckItem,
  type CoreErrorRecord,
  type CoreTaskStatus,
  type EventBusDiagnostics,
  type EventSchedulerStats,
  type ExecutionHistoryRecord,
  type ProposalDraft,
  type ProposalRecord,
  type ReadOnlyCareerGraph,
  type RecoveryCheckpoint,
  type RuntimeDiagnosticsReport,
  type TaskRecord,
  type WorkspaceBackupEnvelope,
} from '../types';

const RECOGNIZED_SET = new Set(RECOGNIZED_BACKUP_KEYS);
const MAX_BACKUP_TOTAL_BYTES = 4_500_000;

export interface DiagnosticsContext {
  runtimeVersion: string;
  graph: Readonly<ReadOnlyCareerGraph> | null;
  eventBus: EventBusDiagnostics;
  scheduler: EventSchedulerStats;
  tasks: readonly TaskRecord[];
  proposals: readonly ProposalRecord[];
  history: readonly ExecutionHistoryRecord[];
  checkpoints: readonly RecoveryCheckpoint[];
  errors: readonly CoreErrorRecord[];
  lastInspectionDurationMs: number | null;
  stateNotificationCount: number;
  lastStateNotificationAt: string | null;
  activeSubscriberCount: number;
}

function utf8Bytes(str: string): number {
  return str.length * 2;
}

function runConsistencyChecks(graph: Readonly<ReadOnlyCareerGraph> | null): ConsistencyCheckItem[] {
  const checks: ConsistencyCheckItem[] = [];

  // 1. JSON parse check across present recognized keys
  const malformedKeys: string[] = [];
  let presentRecognized = 0;
  if (typeof window !== 'undefined') {
    for (const key of RECOGNIZED_BACKUP_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw === null) continue;
      presentRecognized += 1;
      try {
        JSON.parse(raw);
      } catch {
        malformedKeys.push(key);
      }
    }
  }
  checks.push({
    id: 'json-integrity',
    label: 'Recognized localStorage JSON integrity',
    status: malformedKeys.length > 0 ? 'fail' : 'pass',
    detail:
      malformedKeys.length > 0
        ? `${malformedKeys.length} key(s) failed JSON.parse: ${malformedKeys.join(', ')}.`
        : `All ${presentRecognized} present recognized storage key(s) parse cleanly as valid JSON.`,
    stewardView: 'operations',
  });

  // 2. Permanent manual-only application package enforcement (inspect raw JSON before normalizer)
  let rawPackages: unknown[] = [];
  if (typeof window !== 'undefined') {
    const rawPkgText = window.localStorage.getItem(CORE_APP_PACKAGES_KEY);
    if (rawPkgText) {
      try {
        const parsed = JSON.parse(rawPkgText);
        if (Array.isArray(parsed)) rawPackages = parsed;
      } catch {
        // Already surfaced by json-integrity check above
      }
    }
  }
  const nonManual = rawPackages.filter(
    (p) => !p || typeof p !== 'object' || (p as { submissionMode?: unknown }).submissionMode !== 'manual-only'
  );
  checks.push({
    id: 'manual-only-lock',
    label: 'Manual-only application submission lock',
    status: nonManual.length > 0 ? 'fail' : 'pass',
    detail:
      nonManual.length > 0
        ? `${nonManual.length} saved package(s) do not declare submissionMode: "manual-only".`
        : rawPackages.length > 0
          ? `All ${rawPackages.length} saved application package(s) enforce submissionMode: "manual-only".`
          : 'No saved application packages yet; manual-only invariant enforced at write & verification gates.',
    stewardView: 'readiness',
  });

  // 3. Canonical/legacy employment schema safety
  const missingBullets = graph?.employment.legacyMissingBulletsCount || 0;
  checks.push({
    id: 'legacy-role-bullets',
    label: 'Legacy profile workHistory bullets[] compatibility',
    status: missingBullets > 0 ? 'warning' : 'pass',
    detail:
      missingBullets > 0
        ? `${missingBullets} legacy role(s) are missing a valid bullets[] array.`
        : 'All detected legacy role records preserve safe bullets[] array schemas.',
    stewardView: 'findings',
  });

  // 4. Orphaned Career Plan job-route links
  const orphanedRoutes = graph?.careerPlans.orphanedJobRouteIds.length || 0;
  checks.push({
    id: 'orphaned-job-routes',
    label: 'Career Plan job-route reference integrity',
    status: orphanedRoutes > 0 ? 'warning' : 'pass',
    detail:
      orphanedRoutes > 0
        ? `${orphanedRoutes} job-route link(s) reference a Career Plan route that no longer exists.`
        : 'All saved job-route assignments point to existing Career Plan routes.',
    stewardView: 'findings',
  });

  // 5. Cross-workspace record links sanity
  const recordLinks = phase3Readers.recordLinks();
  const invalidRecordLinks = recordLinks.filter(
    (l) => !l.fromType || !l.fromId || !l.toType || !l.toId
  );
  checks.push({
    id: 'record-links-integrity',
    label: 'Cross-workspace record lineage links',
    status: invalidRecordLinks.length > 0 ? 'warning' : 'pass',
    detail:
      invalidRecordLinks.length > 0
        ? `${invalidRecordLinks.length} record link(s) have incomplete endpoints.`
        : `${recordLinks.length} record lineage link(s) hold valid endpoint identifiers.`,
    stewardView: 'readiness',
  });

  // 6. Resume version snapshot checksum presence & match
  const resumeVersions = phase3Readers.resumeVersions();
  const badChecksums = resumeVersions.filter((v) => {
    if (!v.checksum) return true;
    const expected = computeFnvChecksum(JSON.stringify(v.content));
    return v.checksum.startsWith('fnv1a_') && v.checksum !== expected;
  });
  checks.push({
    id: 'resume-version-checksums',
    label: 'Resume snapshot checksum integrity',
    status: badChecksums.length > 0 ? 'warning' : 'pass',
    detail:
      badChecksums.length > 0
        ? `${badChecksums.length} resume snapshot(s) have missing or mismatched checksums.`
        : `${resumeVersions.length} resume snapshot(s) carry intact checksum metadata.`,
    stewardView: 'readiness',
  });

  return checks;
}

export function buildRuntimeDiagnosticsReport(ctx: DiagnosticsContext): RuntimeDiagnosticsReport {
  const usage = estimateLocalStorageUsage();
  const ratioPct =
    usage.estimatedQuotaBytes > 0
      ? Math.round((usage.totalBytes / usage.estimatedQuotaBytes) * 1000) / 10
      : 0;
  const storageStatus: RuntimeDiagnosticsReport['storage']['status'] =
    ratioPct >= 85 ? 'critical' : ratioPct >= 70 ? 'warning' : 'healthy';

  let recognizedKeyCount = 0;
  if (typeof window !== 'undefined') {
    for (const key of RECOGNIZED_BACKUP_KEYS) {
      if (window.localStorage.getItem(key) !== null) recognizedKeyCount += 1;
    }
  }

  const topKeys = (usage.topKeys || []).slice(0, 12).map((entry) => ({
    key: entry.key,
    bytes: entry.bytes,
    sharePct:
      usage.totalBytes > 0 ? Math.round((entry.bytes / usage.totalBytes) * 1000) / 10 : 0,
  }));

  const byStatus: Record<CoreTaskStatus, number> = {
    queued: 0,
    running: 0,
    'waiting-approval': 0,
    completed: 0,
    failed: 0,
    interrupted: 0,
    cancelled: 0,
  };
  let retriedCount = 0;
  let exhaustedRetryCount = 0;
  for (const t of ctx.tasks) {
    byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    if (t.attemptCount > 1) retriedCount += 1;
    if (t.status === 'failed' && t.attemptCount >= t.maxRetries) exhaustedRetryCount += 1;
  }

  let pending = 0;
  let expired = 0;
  let blocked = 0;
  let invalidScopeCount = 0;
  for (const p of ctx.proposals) {
    if (p.status === 'pending') pending += 1;
    if (p.status === 'expired') expired += 1;
    if (p.status === 'blocked') blocked += 1;
    if (p.authorization && p.authorization.scope.proposalRevision !== p.revision) {
      invalidScopeCount += 1;
    }
  }

  const activeCheckpoints = ctx.checkpoints.filter((c) => c.status === 'running').length;
  const interruptedCheckpoints = ctx.checkpoints.filter((c) => c.status === 'interrupted').length;
  const rollbackReadyHistoryCount = ctx.history.filter(
    (h) =>
      h.outcome === 'executed' &&
      !h.rolledBackAt &&
      h.rollbackSnapshot &&
      Object.keys(h.rollbackSnapshot).length > 0
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    runtimeVersion: ctx.runtimeVersion,
    storage: {
      totalBytes: usage.totalBytes,
      estimatedQuotaBytes: usage.estimatedQuotaBytes,
      ratioPct,
      status: storageStatus,
      keyCount: usage.keyCount,
      recognizedKeyCount,
      topKeys,
    },
    consistencyChecks: runConsistencyChecks(ctx.graph),
    eventBus: ctx.eventBus,
    scheduler: ctx.scheduler,
    taskQueue: {
      total: ctx.tasks.length,
      byStatus,
      retriedCount,
      exhaustedRetryCount,
    },
    approvalsAudit: {
      total: ctx.proposals.length,
      pending,
      expired,
      blocked,
      invalidScopeCount,
    },
    recoveryAudit: {
      activeCheckpoints,
      interruptedCheckpoints,
      rollbackReadyHistoryCount,
    },
    ai: getAiDiagnosticsStats(),
    performance: {
      lastInspectionDurationMs: ctx.lastInspectionDurationMs,
      stateNotificationCount: ctx.stateNotificationCount,
      lastStateNotificationAt: ctx.lastStateNotificationAt,
      activeSubscriberCount: ctx.activeSubscriberCount,
    },
    errorsCount: ctx.errors.length,
    recentErrors: ctx.errors.slice(0, 30),
    lifecycleDisclosure:
      'All analytics, proactive recommendations, event inspection, and diagnostics run strictly inside this active browser tab using localStorage. Inspection flushes pause automatically while the tab is hidden; there are no invisible cloud daemons or background workers.',
  };
}

export function validateWorkspaceBackupJson(rawJson: string): BackupValidationPreview {
  const empty = (errors: string[]): BackupValidationPreview => ({
    valid: false,
    checksumMatch: false,
    appVersion: 'unknown',
    exportedAt: 'unknown',
    errors,
    warnings: [],
    recognizedKeys: [],
    rejectedKeys: [],
  });

  if (!rawJson || !rawJson.trim()) {
    return empty(['Paste or load a Career Engine V2 JSON backup envelope first.']);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return empty([
      `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse input.'}`,
    ]);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return empty(['Backup root must be a JSON object matching WorkspaceBackupEnvelope.']);
  }

  const obj = parsed as Partial<WorkspaceBackupEnvelope>;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (obj.schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion "${String(obj.schemaVersion)}" (expected 1).`);
  }
  if (!obj.entries || typeof obj.entries !== 'object' || Array.isArray(obj.entries)) {
    errors.push('Backup object is missing an "entries" key-value map.');
    return empty(errors);
  }

  const rawEntries = obj.entries as Record<string, unknown>;
  const allStringEntries: Record<string, string> = {};
  const allowedEntries: Record<string, string> = {};
  const rejectedKeys: string[] = [];
  let totalBytes = 0;

  for (const [key, value] of Object.entries(rawEntries)) {
    if (typeof value !== 'string') {
      errors.push(`Entry "${key}" must be a JSON-encoded string.`);
      continue;
    }
    allStringEntries[key] = value;
    if (!RECOGNIZED_SET.has(key)) {
      rejectedKeys.push(key);
      continue;
    }
    try {
      JSON.parse(value);
    } catch {
      errors.push(`Recognized entry "${key}" does not contain valid JSON text.`);
      continue;
    }
    allowedEntries[key] = value;
    totalBytes += utf8Bytes(key) + utf8Bytes(value);
  }

  if (rejectedKeys.length > 0) {
    warnings.push(
      `${rejectedKeys.length} unrecognized key(s) are outside the Career Engine allowlist and will be ignored: ${rejectedKeys.join(', ')}.`
    );
  }

  if (totalBytes > MAX_BACKUP_TOTAL_BYTES) {
    errors.push(
      `Backup payload (${Math.round(totalBytes / 1024)} KB) exceeds the ${Math.round(MAX_BACKUP_TOTAL_BYTES / 1024)} KB local restore limit.`
    );
  }

  const expectedChecksum = computeBackupEntriesChecksum(allStringEntries);
  const checksumMatch = typeof obj.checksum === 'string' && obj.checksum === expectedChecksum;
  if (!checksumMatch) {
    errors.push(
      `Checksum mismatch (expected ${expectedChecksum}, found ${String(obj.checksum || 'none')}). File may be truncated or altered.`
    );
  }

  const recognizedKeys: BackupValidationPreview['recognizedKeys'] = Object.keys(allowedEntries)
    .sort()
    .map((key) => {
      const backupVal = allowedEntries[key];
      const currentVal = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
      const change: 'add' | 'update' | 'unchanged' =
        currentVal === null ? 'add' : currentVal === backupVal ? 'unchanged' : 'update';
      return {
        key,
        change,
        currentBytes: currentVal ? utf8Bytes(currentVal) : 0,
        backupBytes: utf8Bytes(backupVal),
      };
    });

  if (recognizedKeys.length === 0) {
    errors.push('Backup contains zero recognized Career Engine storage keys.');
  }

  const allowedChecksum = computeBackupEntriesChecksum(allowedEntries);
  const sanitizedEnvelope: WorkspaceBackupEnvelope | undefined =
    errors.length === 0
      ? {
          schemaVersion: 1,
          appName: 'Career Engine V2',
          appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : 'unknown',
          exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : 'unknown',
          keyCount: Object.keys(allowedEntries).length,
          totalBytes,
          checksum: allowedChecksum,
          entries: allowedEntries,
        }
      : undefined;

  return {
    valid: errors.length === 0,
    checksumMatch,
    appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : 'unknown',
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : 'unknown',
    errors,
    warnings,
    recognizedKeys,
    rejectedKeys,
    envelope: sanitizedEnvelope,
  };
}

export function buildRestoreBackupProposal(
  preview: BackupValidationPreview
): ProposalDraft | null {
  if (!preview.valid || !preview.envelope) return null;
  const targetKeys = Object.keys(preview.envelope.entries).sort();
  if (targetKeys.length === 0) return null;

  const added = preview.recognizedKeys.filter((k) => k.change === 'add').length;
  const updated = preview.recognizedKeys.filter((k) => k.change === 'update').length;
  const unchanged = preview.recognizedKeys.filter((k) => k.change === 'unchanged').length;

  return {
    fingerprint: `restore-backup::${preview.envelope.checksum}::${targetKeys.length}`,
    title: `Restore validated workspace backup (${targetKeys.length} key${targetKeys.length === 1 ? '' : 's'})`,
    rationale: `Apply checksummed backup exported ${preview.exportedAt} (${preview.appVersion}): ${added} added, ${updated} updated, ${unchanged} unchanged. Pre-restore values are captured for one-click rollback.`,
    originAgent: 'data-steward',
    domain: 'identity',
    actionType: 'restore-workspace-backup',
    riskTier: 'medium',
    reversible: true,
    targetKeys,
    diff: preview.recognizedKeys.slice(0, 12).map((row) => ({
      field: row.key,
      before: row.change === 'add' ? '(absent)' : `${Math.round(row.currentBytes / 1024 * 10) / 10} KB`,
      after: `${row.change.toUpperCase()} — ${Math.round(row.backupBytes / 1024 * 10) / 10} KB`,
    })),
    payload: {
      entries: preview.envelope.entries,
      checksum: preview.envelope.checksum,
      exportedAt: preview.envelope.exportedAt,
      appVersion: preview.envelope.appVersion,
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}
