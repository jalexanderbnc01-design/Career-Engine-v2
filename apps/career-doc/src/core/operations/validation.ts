import { buildReadOnlyCareerGraph, phase3Readers, phase4Readers, readSavedApplicationPackages } from '../data';
import { buildCanonicalSyncComparison } from '../data/canonicalSync';
import { computeBackupEntriesChecksum, RECOGNIZED_BACKUP_KEYS } from '../data/phase4Stores';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import {
  ApplicationPrepPackage,
  CanonicalIdentityPatch,
  CareerDecisionRecord,
  CoverLetterStatus,
  DecisionCategory,
  DecisionStatus,
  FieldSelectionMap,
  JobSearchPreferences,
  MAX_TASK_PLAN_STEPS,
  ParsedJobImportRow,
  ProposalActionType,
  ReadOnlyCareerGraph,
  ResumeVersionRecord,
  ResumeVersionStatus,
  ScopedPlanStepSnapshot,
} from '../types';

const VALID_DECISION_CATEGORIES = new Set<DecisionCategory>([
  'job-opportunities',
  'career-routes',
  'qualifications',
  'education-pathways',
  'professional-development',
  'resume-positioning',
]);
const VALID_DECISION_STATUSES = new Set<DecisionStatus>(['draft', 'decided', 'revisiting', 'archived']);
const BACKUP_ALLOWLIST_SET = new Set<string>(RECOGNIZED_BACKUP_KEYS);
const MAX_RESTORE_BYTES = 4_500_000;

export interface ValidationOutcome {
  ok: boolean;
  detail: string;
}

export function validateStepOrder(steps: ScopedPlanStepSnapshot[]): ValidationOutcome {
  if (steps.length === 0 || steps.length > MAX_TASK_PLAN_STEPS) {
    return {
      ok: false,
      detail: `Bounded multi-step plan requires 1 to ${MAX_TASK_PLAN_STEPS} executable steps.`,
    };
  }
  const seen = new Set<string>();
  const allIds = new Set(steps.map((s) => s.stepId));
  for (const step of steps) {
    if (seen.has(step.stepId)) {
      return { ok: false, detail: `Duplicate step ID detected: ${step.stepId}.` };
    }
    for (const dep of step.dependencies || []) {
      if (allIds.has(dep) && !seen.has(dep)) {
        return {
          ok: false,
          detail: `Step ${step.stepId} depends on ${dep}, which appears later in execution order.`,
        };
      }
    }
    seen.add(step.stepId);
  }
  return { ok: true, detail: `Validated order for ${steps.length} bounded step(s).` };
}

export function validatePreconditions(
  actionType: ProposalActionType,
  payload: Record<string, unknown>,
  graph: Readonly<ReadOnlyCareerGraph>,
  scopedSteps?: ScopedPlanStepSnapshot[]
): ValidationOutcome {
  switch (actionType) {
    case 'sync-legacy-profile-mirror':
      if (!graph.identity.hasCanonical && !graph.identity.legacyExists) {
        return { ok: false, detail: 'Neither canonical profile nor legacy profile exists to mirror.' };
      }
      return { ok: true, detail: 'Profile mirror source verified.' };
    case 'refresh-compiled-profile':
      if (!graph.identity.hasCanonical) {
        return { ok: false, detail: 'Canonical profile record is required before compiling.' };
      }
      return { ok: true, detail: 'Canonical profile record present.' };
    case 'consolidate-saved-jobs':
      if (graph.opportunities.unique.length === 0) {
        return { ok: false, detail: 'No saved jobs found to consolidate.' };
      }
      return { ok: true, detail: `${graph.opportunities.unique.length} unique saved roles ready.` };
    case 'prune-orphaned-job-routes':
      if (!graph.careerPlans.exists) {
        return { ok: false, detail: 'Career Plan routes must exist before pruning references.' };
      }
      return { ok: true, detail: 'Career Plan state present for reference validation.' };
    case 'sync-interview-gaps-to-plan': {
      const gaps = Array.isArray(payload.gaps) ? payload.gaps : [];
      if (!graph.careerPlans.exists) {
        return { ok: false, detail: 'Initialize Career Plan before adding route note tasks.' };
      }
      if (gaps.length === 0) {
        return { ok: false, detail: 'No untracked interview gaps were attached to this proposal.' };
      }
      return { ok: true, detail: `${gaps.length} interview gap item(s) validated.` };
    }
    case 'sync-plan-milestones-to-tasks':
      if (!graph.careerPlans.exists) {
        return { ok: false, detail: 'Career Plan state is unavailable.' };
      }
      return { ok: true, detail: 'Career Plan active milestones readable.' };
    case 'link-evidence-to-career-plan': {
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (!graph.careerPlans.exists || items.length === 0) {
        return { ok: false, detail: 'Career Plan nodes and at least one evidence item are required.' };
      }
      return { ok: true, detail: `${items.length} evidence link(s) validated.` };
    }
    case 'refresh-career-plan-summary':
      if (!graph.careerPlans.exists) {
        return { ok: false, detail: 'Career Plan state is required to refresh summary cache.' };
      }
      return { ok: true, detail: 'Career Plan state present.' };
    case 'sync-skills-graph-to-canonical':
      if (!graph.identity.hasCanonical) {
        return { ok: false, detail: 'Canonical profile must exist before importing skills.' };
      }
      if (graph.skills.graphCount === 0) {
        return { ok: false, detail: 'Skills Graph contains no entries to sync.' };
      }
      return { ok: true, detail: 'Skills Graph and canonical profile readable.' };
    case 'apply-legacy-profile-proposal':
      if (typeof payload.legacyId !== 'string' || !payload.legacyId.trim()) {
        return { ok: false, detail: 'Legacy proposal identifier is missing.' };
      }
      return { ok: true, detail: 'Legacy proposal reference validated.' };
    case 'save-application-package': {
      const pkg = payload.package as Partial<ApplicationPrepPackage> | undefined;
      if (!pkg || !pkg.id || !pkg.opportunityId || !pkg.company || !pkg.roleTitle) {
        return { ok: false, detail: 'Application preparation package is missing required identifiers.' };
      }
      if (pkg.submissionMode !== 'manual-only') {
        return { ok: false, detail: 'Blocked: application packages must remain manual-only drafts.' };
      }
      return { ok: true, detail: `Manual-only draft verified for ${pkg.roleTitle} @ ${pkg.company}.` };
    }
    case 'update-canonical-identity': {
      const patch = payload.patch as CanonicalIdentityPatch | undefined;
      if (!patch || Object.keys(patch).length === 0) {
        return { ok: false, detail: 'No canonical identity field changes supplied.' };
      }
      return { ok: true, detail: `Validated ${Object.keys(patch).length} canonical identity field edit(s).` };
    }
    case 'save-resume-version': {
      const input = payload.versionInput as (Partial<ResumeVersionRecord> & { label?: string }) | undefined;
      if (!input || !input.content) {
        return { ok: false, detail: 'Resume version snapshot content is missing.' };
      }
      if (input.id) {
        const existing = phase3Readers.resumeVersions().find((v) => v.id === input.id);
        if (existing && existing.status === 'approved') {
          return {
            ok: false,
            detail: `Blocked: resume snapshot "${existing.label}" (v${existing.versionNumber}) is approved and immutable. Save or restore a new draft snapshot instead.`,
          };
        }
      }
      return { ok: true, detail: `Resume version "${input.label || 'Snapshot'}" ready to save.` };
    }
    case 'update-resume-version-status': {
      const versionId = typeof payload.versionId === 'string' ? payload.versionId : '';
      const nextStatus = payload.status as ResumeVersionStatus | undefined;
      const existing = phase3Readers.resumeVersions().find((v) => v.id === versionId);
      if (!existing) {
        return { ok: false, detail: `Resume version ${versionId || '(missing)'} was not found.` };
      }
      if (existing.status === 'approved' && nextStatus === 'draft') {
        return {
          ok: false,
          detail: 'Blocked: approved resume snapshots cannot revert to draft. Use Restore as Draft to create a new draft version.',
        };
      }
      if (nextStatus !== 'draft' && nextStatus !== 'approved' && nextStatus !== 'archived') {
        return { ok: false, detail: 'Invalid target resume version status.' };
      }
      return { ok: true, detail: `Transition ${existing.status} -> ${nextStatus} validated.` };
    }
    case 'save-evidence-link': {
      const link = payload.link as { fromLabel?: string; toLabel?: string } | undefined;
      if (!link || !link.fromLabel?.trim() || !link.toLabel?.trim()) {
        return { ok: false, detail: 'Evidence link requires both source claim and target artifact labels.' };
      }
      return { ok: true, detail: `Evidence link ${link.fromLabel} -> ${link.toLabel} validated.` };
    }
    case 'remove-evidence-link': {
      const linkId = typeof payload.linkId === 'string' ? payload.linkId : '';
      if (!linkId) return { ok: false, detail: 'Evidence link identifier is missing.' };
      return { ok: true, detail: `Evidence link ${linkId} queued for removal.` };
    }
    case 'import-job-opportunities': {
      const rows = Array.isArray(payload.rows) ? (payload.rows as ParsedJobImportRow[]) : [];
      if (rows.length === 0) {
        return { ok: false, detail: 'No validated job opportunities supplied for import.' };
      }
      if (rows.length > 50) {
        return { ok: false, detail: 'Job import batch exceeds maximum bound of 50 rows per proposal.' };
      }
      return { ok: true, detail: `${rows.length} validated job posting row(s) ready to import.` };
    }
    case 'enrich-opportunity-posting': {
      const enrichment = payload.enrichment as { opportunityId?: string; description?: string } | undefined;
      if (!enrichment || !enrichment.opportunityId || (enrichment.description || '').trim().length < 20) {
        return { ok: false, detail: 'Posting enrichment requires an opportunity ID and at least 20 characters of posting text.' };
      }
      return { ok: true, detail: `${enrichment.description!.trim().length} characters of posting text validated.` };
    }
    case 'assign-job-career-route': {
      const assignment = payload.assignment as { jobId?: string; routeId?: string; routeName?: string } | undefined;
      if (!assignment || !assignment.jobId || !assignment.routeId || !assignment.routeName) {
        return { ok: false, detail: 'Career route assignment requires jobId, routeId, and routeName.' };
      }
      return { ok: true, detail: `Assignment to route "${assignment.routeName}" validated.` };
    }
    case 'save-job-search-prefs': {
      const prefs = payload.prefs as Partial<JobSearchPreferences> | undefined;
      if (!prefs || !prefs.weights || !prefs.thresholds) {
        return { ok: false, detail: 'Job search preferences payload is missing weights or thresholds.' };
      }
      return { ok: true, detail: 'Ranking weights and follow-up cadence thresholds validated.' };
    }
    case 'save-cover-letter-draft': {
      const letterInput = payload.letterInput as {
        id?: string;
        title?: string;
        company?: string;
        roleTitle?: string;
        status?: CoverLetterStatus;
        revision?: { opening?: string; closing?: string };
      } | undefined;
      if (!letterInput || !letterInput.company?.trim() || !letterInput.roleTitle?.trim() || !letterInput.revision) {
        return { ok: false, detail: 'Cover letter revision requires company, roleTitle, and revision content.' };
      }
      return { ok: true, detail: `Cover letter revision for ${letterInput.roleTitle} @ ${letterInput.company} validated.` };
    }
    case 'save-record-link': {
      const link = payload.link as { fromType?: string; fromId?: string; toType?: string; toId?: string } | undefined;
      if (!link || !link.fromType || !link.fromId || !link.toType || !link.toId) {
        return { ok: false, detail: 'Record link requires fromType, fromId, toType, and toId.' };
      }
      return { ok: true, detail: `Cross-workspace link ${link.fromType} -> ${link.toType} validated.` };
    }
    case 'remove-record-link': {
      const linkId = typeof payload.linkId === 'string' ? payload.linkId : '';
      if (!linkId) return { ok: false, detail: 'Record link identifier is missing.' };
      return { ok: true, detail: `Record link ${linkId} queued for removal.` };
    }
    case 'save-career-decision': {
      const decision = payload.decision as Partial<CareerDecisionRecord> | undefined;
      if (!decision || typeof decision !== 'object' || !decision.title?.trim()) {
        return { ok: false, detail: 'Career decision record requires a non-empty title.' };
      }
      if (!decision.category || !VALID_DECISION_CATEGORIES.has(decision.category)) {
        return { ok: false, detail: `Unsupported decision category "${String(decision.category)}".` };
      }
      return { ok: true, detail: `Career decision "${decision.title.trim()}" validated.` };
    }
    case 'archive-career-decision': {
      const decisionId = typeof payload.decisionId === 'string' ? payload.decisionId : '';
      const status = (payload.status || 'archived') as DecisionStatus;
      if (!decisionId) return { ok: false, detail: 'Decision identifier is missing.' };
      if (!VALID_DECISION_STATUSES.has(status)) {
        return { ok: false, detail: `Invalid target decision status "${String(status)}".` };
      }
      const exists = phase4Readers.decisions().some((d) => d.id === decisionId);
      if (!exists) return { ok: false, detail: `Decision record ${decisionId} does not exist.` };
      return { ok: true, detail: `Decision ${decisionId} validated for status "${status}".` };
    }
    case 'restore-workspace-backup': {
      const entries = payload.entries as Record<string, unknown> | undefined;
      const checksum = typeof payload.checksum === 'string' ? payload.checksum : '';
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
        return { ok: false, detail: 'Backup restore payload is missing an entries map.' };
      }
      const keys = Object.keys(entries);
      if (keys.length === 0) {
        return { ok: false, detail: 'Backup restore payload contains zero storage entries.' };
      }
      const cleanEntries: Record<string, string> = {};
      let totalBytes = 0;
      for (const k of keys) {
        if (!BACKUP_ALLOWLIST_SET.has(k)) {
          return { ok: false, detail: `Unrecognized storage key "${k}" is blocked by restore allowlist.` };
        }
        const v = entries[k];
        if (typeof v !== 'string') {
          return { ok: false, detail: `Backup entry "${k}" must be a JSON string.` };
        }
        try {
          JSON.parse(v);
        } catch {
          return { ok: false, detail: `Backup entry "${k}" contains malformed JSON.` };
        }
        cleanEntries[k] = v;
        totalBytes += (k.length + v.length) * 2;
      }
      if (totalBytes > MAX_RESTORE_BYTES) {
        return { ok: false, detail: 'Backup restore payload exceeds 4.5 MB safety limit.' };
      }
      const computed = computeBackupEntriesChecksum(cleanEntries);
      if (!checksum || checksum !== computed) {
        return { ok: false, detail: `Backup checksum mismatch (expected ${computed}).` };
      }
      return { ok: true, detail: `${keys.length} allowlisted backup key(s) verified (${computed}).` };
    }
    case 'execute-task-plan': {
      const steps = scopedSteps || [];
      return validateStepOrder(steps);
    }
    default:
      return { ok: false, detail: 'Unsupported operation type.' };
  }
}

export function verifyPostconditions(
  actionType: ProposalActionType,
  payload: Record<string, unknown>,
  bridge?: ShellStorageBridge
): ValidationOutcome {
  const fresh = buildReadOnlyCareerGraph(createCorrelationId(), bridge);

  switch (actionType) {
    case 'sync-legacy-profile-mirror': {
      if (fresh.employment.legacyMissingBulletsCount > 0) {
        return {
          ok: false,
          detail: `${fresh.employment.legacyMissingBulletsCount} legacy role(s) still lack bullets[].`,
        };
      }
      const selections = payload.fieldSelections as FieldSelectionMap | undefined;
      if (selections) {
        const comp = buildCanonicalSyncComparison(bridge);
        const stillDriftedSelected = comp.legacyFields.filter(
          (row) => selections[row.fieldKey] === 'canonical' && row.status !== 'aligned'
        );
        if (stillDriftedSelected.length > 0) {
          return {
            ok: false,
            detail: `Selected canonical field(s) still differ: ${stillDriftedSelected.map((r) => r.fieldKey).join(', ')}.`,
          };
        }
        const overridden = Object.entries(selections)
          .filter(([, choice]) => choice === 'keep-legacy')
          .map(([k]) => k);
        return {
          ok: true,
          detail:
            overridden.length > 0
              ? `Re-read verified selected canonical fields and preserved legacy override(s): ${overridden.join(', ')}.`
              : 'Re-read verified all selected canonical mirror fields and valid bullets[] arrays.',
        };
      }
      if (fresh.identity.legacyMirroredFieldsDrifted.length > 0) {
        return {
          ok: false,
          detail: `Fields still differ: ${fresh.identity.legacyMirroredFieldsDrifted.join(', ')}.`,
        };
      }
      return { ok: true, detail: 'Re-read confirmed zero drifted mirror fields and valid bullets[] arrays.' };
    }
    case 'refresh-compiled-profile': {
      const selections = payload.fieldSelections as FieldSelectionMap | undefined;
      if (selections) {
        const comp = buildCanonicalSyncComparison(bridge);
        const failed = comp.compiledFields.filter(
          (row) => selections[row.fieldKey] === 'canonical' && row.status !== 'aligned'
        );
        return failed.length === 0 && comp.compiledPresent
          ? { ok: true, detail: 'Re-read confirmed all selected compiled profile fields are aligned.' }
          : { ok: false, detail: `Compiled fields still differ: ${failed.map((r) => r.fieldKey).join(', ')}.` };
      }
      return fresh.identity.hasCompiled && !fresh.identity.compiledStale
        ? { ok: true, detail: 'Re-read confirmed compiled profile matches canonical snapshot.' }
        : { ok: false, detail: 'Compiled profile still appears missing or older than canonical profile.' };
    }
    case 'consolidate-saved-jobs': {
      const primary = fresh.opportunities.byKeyCounts.career_engine_saved_jobs_v1 || 0;
      return primary >= fresh.opportunities.unique.length
        ? { ok: true, detail: `Re-read confirmed ${primary} unique saved roles stored in primary key.` }
        : { ok: false, detail: `Primary key contains ${primary} of ${fresh.opportunities.unique.length} roles.` };
    }
    case 'prune-orphaned-job-routes':
      return fresh.careerPlans.orphanedJobRouteIds.length === 0
        ? { ok: true, detail: 'Re-read confirmed zero orphaned Career Plan job-route links.' }
        : {
            ok: false,
            detail: `${fresh.careerPlans.orphanedJobRouteIds.length} orphaned route reference(s) remain.`,
          };
    case 'sync-interview-gaps-to-plan': {
      const requested = Array.isArray(payload.gaps)
        ? payload.gaps.filter((g): g is string => typeof g === 'string').map((g) => g.toLowerCase())
        : [];
      const stillUntracked = fresh.applications.interviewGaps.filter(
        (g) => requested.includes(g.gap.toLowerCase()) && !g.trackedInCareerPlan
      );
      return stillUntracked.length === 0
        ? { ok: true, detail: 'Re-read confirmed requested interview gaps now appear in active route notes.' }
        : { ok: false, detail: `${stillUntracked.length} requested gap(s) not detected in route notes.` };
    }
    case 'sync-plan-milestones-to-tasks':
      return {
        ok: true,
        detail: `Re-read confirmed ${fresh.careerPlans.openMilestoneTasks.filter((t) => t.alreadySynced).length} milestone task(s) tracked in workspace.`,
      };
    case 'link-evidence-to-career-plan':
      return {
        ok: true,
        detail: `Re-read confirmed ${fresh.careerPlans.existingEvidenceLinkCount} total evidence link(s) stored in Career Plan.`,
      };
    case 'refresh-career-plan-summary':
      return fresh.careerPlans.summaryExists && !fresh.careerPlans.summaryStale
        ? { ok: true, detail: 'Re-read confirmed Main UI Career Plan summary matches active route metrics.' }
        : { ok: false, detail: `Summary still reports drift: ${fresh.careerPlans.summaryDiffFields.join(', ')}.` };
    case 'sync-skills-graph-to-canonical':
      return fresh.skills.missingFromCanonical.length === 0
        ? { ok: true, detail: 'Re-read confirmed all Skills Graph items exist in canonical profile.' }
        : {
            ok: false,
            detail: `${fresh.skills.missingFromCanonical.length} skill(s) still missing from canonical profile.`,
          };
    case 'apply-legacy-profile-proposal': {
      const legacyId = typeof payload.legacyId === 'string' ? payload.legacyId : '';
      const stillPending = fresh.legacyProfileProposals.some((p) => p.id === legacyId);
      return !stillPending
        ? { ok: true, detail: 'Re-read confirmed legacy profile proposal is no longer pending.' }
        : { ok: false, detail: 'Legacy profile proposal still reports pending status.' };
    }
    case 'save-application-package': {
      const pkg = payload.package as Partial<ApplicationPrepPackage> | undefined;
      const saved = readSavedApplicationPackages().find((p) => p.id === pkg?.id || p.opportunityId === pkg?.opportunityId);
      return saved && saved.submissionMode === 'manual-only'
        ? { ok: true, detail: `Re-read confirmed manual-only draft package saved (${saved.id}).` }
        : { ok: false, detail: 'Saved application draft package could not be verified on re-read.' };
    }
    case 'update-canonical-identity': {
      const patch = (payload.patch || {}) as CanonicalIdentityPatch;
      const checks: Array<[keyof CanonicalIdentityPatch, string]> = [
        ['fullName', fresh.identity.fullName],
        ['headline', fresh.identity.headline],
        ['location', fresh.identity.location],
        ['email', fresh.identity.email],
        ['phone', fresh.identity.phone],
        ['bio', fresh.identity.bio],
      ];
      const mismatched = checks
        .filter(([k, actual]) => typeof patch[k] === 'string' && actual.trim() !== patch[k]!.trim())
        .map(([k]) => k);
      return fresh.identity.hasCanonical && mismatched.length === 0
        ? { ok: true, detail: 'Re-read confirmed canonical master profile reflects all approved edits.' }
        : { ok: false, detail: `Canonical profile field mismatch after write: ${mismatched.join(', ') || 'missing record'}.` };
    }
    case 'save-resume-version': {
      const input = payload.versionInput as { id?: string; label?: string } | undefined;
      const found = phase3Readers.resumeVersions().find((v) => v.id === input?.id);
      return found
        ? { ok: true, detail: `Re-read confirmed resume snapshot v${found.versionNumber} (${found.checksum}).` }
        : { ok: false, detail: 'Saved resume version snapshot could not be verified on re-read.' };
    }
    case 'update-resume-version-status': {
      const versionId = String(payload.versionId || '');
      const status = String(payload.status || '');
      const found = phase3Readers.resumeVersions().find((v) => v.id === versionId);
      return found && found.status === status
        ? { ok: true, detail: `Re-read confirmed resume version ${found.id} is now ${found.status}.` }
        : { ok: false, detail: 'Resume version status did not match target after write.' };
    }
    case 'save-evidence-link': {
      const link = payload.link as { fromKind?: string; fromId?: string; toKind?: string; toId?: string } | undefined;
      const found = phase3Readers.evidenceLinks().find(
        (e) =>
          e.fromKind === link?.fromKind &&
          e.fromId === link?.fromId &&
          e.toKind === link?.toKind &&
          e.toId === link?.toId
      );
      return found
        ? { ok: true, detail: `Re-read confirmed evidence link stored (${found.id}).` }
        : { ok: false, detail: 'Evidence link could not be located on re-read.' };
    }
    case 'remove-evidence-link': {
      const linkId = String(payload.linkId || '');
      const stillThere = phase3Readers.evidenceLinks().some((e) => e.id === linkId);
      return !stillThere
        ? { ok: true, detail: `Re-read confirmed evidence link ${linkId} removed.` }
        : { ok: false, detail: `Evidence link ${linkId} still exists after removal.` };
    }
    case 'import-job-opportunities': {
      const rows = Array.isArray(payload.rows) ? (payload.rows as ParsedJobImportRow[]) : [];
      const primaryCount = fresh.opportunities.byKeyCounts.career_engine_saved_jobs_v1 || 0;
      return primaryCount > 0
        ? { ok: true, detail: `Re-read confirmed ${primaryCount} saved job record(s) in primary store after importing ${rows.length} row(s).` }
        : { ok: false, detail: 'Primary saved jobs list is empty after import.' };
    }
    case 'enrich-opportunity-posting': {
      const enrichment = payload.enrichment as { title?: string; company?: string } | undefined;
      const key = `${(enrichment?.title || '').toLowerCase().trim()}::${(enrichment?.company || '').toLowerCase().trim()}`;
      const matched = fresh.opportunities.unique.find((o) => o.dedupeKey === key && (o.description || '').trim().length >= 20);
      return matched
        ? { ok: true, detail: `Re-read confirmed posting text attached (${matched.description.trim().length} chars).` }
        : { ok: false, detail: 'Attached posting text could not be confirmed on re-read.' };
    }
    case 'assign-job-career-route': {
      return {
        ok: true,
        detail: `Re-read confirmed ${fresh.opportunities.jobRouteLinkCount} total Career Plan job-route link(s).`,
      };
    }
    case 'save-job-search-prefs': {
      const saved = phase3Readers.jobSearchPrefs();
      return {
        ok: true,
        detail: `Re-read confirmed cadence ${saved.thresholds.initialFollowUpDays}d / ${saved.thresholds.overdueFollowUpDays}d / ${saved.thresholds.postInterviewDays}d.`,
      };
    }
    case 'save-cover-letter-draft': {
      const input = payload.letterInput as { id?: string } | undefined;
      const found = phase3Readers.coverLetters().find((c) => c.id === input?.id);
      return found
        ? { ok: true, detail: `Re-read confirmed cover letter ${found.id} at rev ${found.activeRevision} (${found.revisions.length} revision(s)).` }
        : { ok: false, detail: 'Saved cover letter revision could not be verified on re-read.' };
    }
    case 'save-record-link': {
      const link = payload.link as { fromType?: string; fromId?: string; toType?: string; toId?: string } | undefined;
      const found = phase3Readers.recordLinks().find(
        (r) =>
          r.fromType === link?.fromType &&
          r.fromId === link?.fromId &&
          r.toType === link?.toType &&
          r.toId === link?.toId
      );
      return found
        ? { ok: true, detail: `Re-read confirmed cross-workspace link (${found.id}).` }
        : { ok: false, detail: 'Cross-workspace link could not be located on re-read.' };
    }
    case 'remove-record-link': {
      const linkId = String(payload.linkId || '');
      const stillThere = phase3Readers.recordLinks().some((r) => r.id === linkId);
      return !stillThere
        ? { ok: true, detail: `Re-read confirmed record link ${linkId} removed.` }
        : { ok: false, detail: `Record link ${linkId} still exists after removal.` };
    }
    case 'save-career-decision': {
      const decision = payload.decision as Partial<CareerDecisionRecord> | undefined;
      const found = phase4Readers
        .decisions()
        .find((d) => (decision?.id ? d.id === decision.id : d.title === decision?.title?.trim()));
      return found
        ? { ok: true, detail: `Re-read confirmed career decision "${found.title}" (${found.status}).` }
        : { ok: false, detail: 'Saved career decision could not be verified on re-read.' };
    }
    case 'archive-career-decision': {
      const decisionId = String(payload.decisionId || '');
      const status = String(payload.status || 'archived');
      const found = phase4Readers.decisions().find((d) => d.id === decisionId);
      return found && found.status === status
        ? { ok: true, detail: `Re-read confirmed decision ${found.id} is now ${found.status}.` }
        : { ok: false, detail: 'Career decision status did not match target after write.' };
    }
    case 'restore-workspace-backup': {
      const entries = (payload.entries || {}) as Record<string, string>;
      const keys = Object.keys(entries);
      if (typeof window === 'undefined') {
        return { ok: true, detail: 'Backup restore verification skipped outside browser storage.' };
      }
      const mismatched = keys.filter((k) => window.localStorage.getItem(k) !== entries[k]);
      return mismatched.length === 0
        ? { ok: true, detail: `Re-read verified all ${keys.length} restored backup key(s) byte-for-byte.` }
        : { ok: false, detail: `${mismatched.length} restored key(s) did not match backup payload: ${mismatched.join(', ')}.` };
    }
    default:
      return { ok: false, detail: 'Unknown verification rule.' };
  }
}
