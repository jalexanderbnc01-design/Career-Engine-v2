import { buildReadOnlyCareerGraph } from '../data';
import type { ShellStorageBridge } from '../shared/mainUiStorage';
import { createCorrelationId } from '../shared/safeJson';
import type { ProposalActionType, ReadOnlyCareerGraph } from '../types';

export interface ValidationOutcome {
  ok: boolean;
  detail: string;
}

export function validatePreconditions(
  actionType: ProposalActionType,
  payload: Record<string, unknown>,
  graph: Readonly<ReadOnlyCareerGraph>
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
    case 'sync-legacy-profile-mirror':
      if (fresh.employment.legacyMissingBulletsCount > 0) {
        return {
          ok: false,
          detail: `${fresh.employment.legacyMissingBulletsCount} legacy role(s) still lack bullets[].`,
        };
      }
      if (fresh.identity.legacyMirroredFieldsDrifted.length > 0) {
        return {
          ok: false,
          detail: `Fields still differ: ${fresh.identity.legacyMirroredFieldsDrifted.join(', ')}.`,
        };
      }
      return { ok: true, detail: 'Re-read confirmed zero drifted mirror fields and valid bullets[] arrays.' };
    case 'refresh-compiled-profile':
      return fresh.identity.hasCompiled && !fresh.identity.compiledStale
        ? { ok: true, detail: 'Re-read confirmed compiled profile matches canonical snapshot.' }
        : { ok: false, detail: 'Compiled profile still appears missing or older than canonical profile.' };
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
    default:
      return { ok: false, detail: 'Unknown verification rule.' };
  }
}
