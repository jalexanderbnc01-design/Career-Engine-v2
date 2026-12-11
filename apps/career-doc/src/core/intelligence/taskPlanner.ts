/**
 * P2-03 — Structured Multi-Step AI Task Planner (Strictly Read-Only).
 *
 * Synthesizes bounded DAG task plans (capped at MAX_TASK_PLAN_STEPS = 6) with
 * all 10 required fields per step: id, objective, originFindingFingerprint,
 * assignedAgent, requiredDomains, dependencies, expectedResult, riskTier,
 * permissionRequirement, and status.
 *
 * Converts plans into either individual step-by-step approval drafts or a
 * single bounded `execute-task-plan` scoped approval draft. Never writes data.
 */
import { makeCoreId } from '../shared/safeJson';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  MAX_TASK_PLAN_STEPS,
  type AgentId,
  type AgentReviewRecord,
  type CoordinationRunRecord,
  type DiffLine,
  type DomainId,
  type Finding,
  type ProposalActionType,
  type ProposalDraft,
  type ReadOnlyCareerGraph,
  type ScopedPlanStepSnapshot,
  type TaskPlanRecord,
  type TaskPlanStep,
} from '../types';
import { buildCanonicalSyncProposalDraft, buildProposalDraftFromFinding } from './dataSteward';

function isSingleStepAction(
  action: ProposalActionType
): action is Exclude<ProposalActionType, 'execute-task-plan'> {
  return action !== 'execute-task-plan';
}

function collectUniqueDomains(steps: TaskPlanStep[]): DomainId[] {
  const set = new Set<DomainId>();
  for (const step of steps) {
    for (const d of step.requiredDomains) set.add(d);
    if (step.targetDomain) set.add(step.targetDomain);
  }
  return Array.from(set);
}

function buildWriteStepFromDraft(
  draft: ProposalDraft,
  stepIndex: number,
  dependencies: string[],
  originFindingFingerprint?: string
): TaskPlanStep | null {
  if (!isSingleStepAction(draft.actionType)) return null;
  return {
    id: `step_${stepIndex}`,
    objective: draft.title,
    originFindingFingerprint: originFindingFingerprint || draft.findingFingerprint || draft.fingerprint,
    assignedAgent: draft.originAgent,
    requiredDomains: [draft.domain],
    dependencies,
    expectedResult:
      draft.diff[0]?.after || `Apply ${draft.actionType} and verify resulting storage state.`,
    riskTier: draft.riskTier,
    permissionRequirement: 'write-requires-approval',
    status: 'draft',
    actionType: draft.actionType,
    targetDomain: draft.domain,
    targetKeys: [...draft.targetKeys],
    payload: { ...draft.payload },
    diff: draft.diff.map((d) => ({ ...d })),
  };
}

function maybeFollowUpDraft(
  primaryAction: ProposalActionType,
  graph: Readonly<ReadOnlyCareerGraph>
): ProposalDraft | null {
  if (
    (primaryAction === 'sync-skills-graph-to-canonical' ||
      primaryAction === 'apply-legacy-profile-proposal') &&
    graph.identity.hasCanonical
  ) {
    return buildCanonicalSyncProposalDraft('compiled-profile', graph);
  }
  if (
    primaryAction === 'sync-legacy-profile-mirror' &&
    graph.identity.hasCanonical &&
    (graph.identity.compiledStale || graph.syncComparison.compiledDriftCount > 0)
  ) {
    return buildCanonicalSyncProposalDraft('compiled-profile', graph);
  }
  if (
    (primaryAction === 'sync-interview-gaps-to-plan' ||
      primaryAction === 'link-evidence-to-career-plan') &&
    graph.careerPlans.exists
  ) {
    return {
      fingerprint: 'refresh-career-plan-summary',
      findingFingerprint: 'refresh-career-plan-summary',
      title: 'Refresh Main UI Career Plan summary snapshot',
      rationale: 'Ensures the Main UI Career Plan summary reflects the updated progression state.',
      originAgent: 'career-strategist',
      domain: 'careerPlans',
      actionType: 'refresh-career-plan-summary',
      riskTier: 'low',
      reversible: true,
      targetKeys: ['career_engine_career_plan_summary_v1'],
      diff: [
        {
          field: 'Main UI summary cache',
          before: graph.careerPlans.summaryExists ? 'Prior cached summary' : 'Missing',
          after: `${graph.careerPlans.activeRouteName} · ${graph.careerPlans.currentStageTitle} (${graph.careerPlans.progressPct}%)`,
        },
      ],
      payload: {},
      ttlMs: DEFAULT_PROPOSAL_TTL_MS,
    };
  }
  return null;
}

export function buildTaskPlanFromFinding(
  finding: Finding,
  graph: Readonly<ReadOnlyCareerGraph>,
  correlationId: string
): TaskPlanRecord {
  const now = new Date().toISOString();
  const steps: TaskPlanStep[] = [];
  const relatedDomains = Array.from(new Set<DomainId>([finding.domain, ...finding.relatedDomains]));

  // Step 1: Read-only baseline inspection step
  steps.push({
    id: 'step_1',
    objective: `Verify live source evidence for: ${finding.title}`,
    originFindingFingerprint: finding.fingerprint,
    assignedAgent: finding.recommendedAgent,
    requiredDomains: relatedDomains,
    dependencies: [],
    expectedResult: `Confirmed current state across ${finding.affectedKeys.length} storage key(s) with zero unapproved writes.`,
    riskTier: 'low',
    permissionRequirement: 'read-only',
    status: 'completed',
    lastResult: `Grounded on snapshot ${graph.capturedAt.slice(0, 19).replace('T', ' ')}Z`,
  });

  const primaryDraft = buildProposalDraftFromFinding(finding, graph);
  if (primaryDraft) {
    const primaryStep = buildWriteStepFromDraft(primaryDraft, 2, ['step_1'], finding.fingerprint);
    if (primaryStep) {
      steps.push(primaryStep);
    }

    const followUp = maybeFollowUpDraft(primaryDraft.actionType, graph);
    if (followUp && followUp.actionType !== primaryDraft.actionType && steps.length < MAX_TASK_PLAN_STEPS - 1) {
      const followStep = buildWriteStepFromDraft(
        followUp,
        steps.length + 1,
        [steps[steps.length - 1].id],
        finding.fingerprint
      );
      if (followStep) {
        steps.push(followStep);
      }
    }

    // Final read-only post-verification step
    if (steps.length < MAX_TASK_PLAN_STEPS) {
      steps.push({
        id: `step_${steps.length + 1}`,
        objective: 'Re-inspect affected domains and confirm finding resolution',
        originFindingFingerprint: finding.fingerprint,
        assignedAgent: 'data-steward',
        requiredDomains: relatedDomains,
        dependencies: [steps[steps.length - 1].id],
        expectedResult:
          'Post-write verification confirms schema integrity and updates finding lifecycle history.',
        riskTier: 'low',
        permissionRequirement: 'read-only',
        status: 'draft',
      });
    }
  } else {
    // Advisory-only manual finding (e.g., missing employment dates or storage quota pressure)
    steps.push({
      id: 'step_2',
      objective:
        finding.recommendedNextActions[0] ||
        'Complete manual record verification in the authoritative workspace tab',
      originFindingFingerprint: finding.fingerprint,
      assignedAgent: finding.recommendedAgent,
      requiredDomains: [finding.domain],
      dependencies: ['step_1'],
      expectedResult:
        'User-entered authoritative values saved directly without automated fabrication.',
      riskTier: 'low',
      permissionRequirement: 'read-only',
      status: 'ready',
    });
  }

  const bounded = steps.slice(0, MAX_TASK_PLAN_STEPS);
  return {
    id: makeCoreId('plan'),
    title: `Plan: ${finding.title}`,
    objective: finding.summary,
    originFindingFingerprint: finding.fingerprint,
    originFindingTitle: finding.title,
    createdBy: 'data-steward',
    approvalMode: 'unassigned',
    revision: 1,
    status: 'draft',
    correlationId,
    createdAt: now,
    updatedAt: now,
    requiredDomains: collectUniqueDomains(bounded),
    maxSteps: MAX_TASK_PLAN_STEPS,
    steps: bounded,
  };
}

export function buildTaskPlanFromAllFindings(
  findings: readonly Finding[],
  graph: Readonly<ReadOnlyCareerGraph>,
  correlationId: string
): TaskPlanRecord | null {
  const actionable = findings.filter(
    (f) =>
      f.suggestedActionType &&
      f.lifecycleStatus !== 'resolved' &&
      f.lifecycleStatus !== 'dismissed'
  );
  if (actionable.length === 0) return null;

  const now = new Date().toISOString();
  const steps: TaskPlanStep[] = [];
  const seenActions = new Set<string>();

  // Priority ordering ensures canonical imports run before legacy mirror & compiled refresh
  const actionOrder: Record<string, number> = {
    'sync-skills-graph-to-canonical': 1,
    'apply-legacy-profile-proposal': 2,
    'sync-legacy-profile-mirror': 3,
    'refresh-compiled-profile': 4,
    'consolidate-saved-jobs': 5,
    'prune-orphaned-job-routes': 6,
    'sync-interview-gaps-to-plan': 7,
    'link-evidence-to-career-plan': 8,
    'sync-plan-milestones-to-tasks': 9,
    'refresh-career-plan-summary': 10,
  };

  const ordered = [...actionable].sort((a, b) => {
    const oa = actionOrder[a.suggestedActionType || ''] ?? 50;
    const ob = actionOrder[b.suggestedActionType || ''] ?? 50;
    return oa - ob;
  });

  // Reserve room for up to 5 write steps + 1 post-check step (<= MAX_TASK_PLAN_STEPS = 6)
  const maxWriteSteps = Math.max(1, MAX_TASK_PLAN_STEPS - 1);
  let lastCanonicalStepId: string | null = null;
  let lastCareerPlanStepId: string | null = null;
  let lastSavedJobsStepId: string | null = null;

  for (const finding of ordered) {
    if (steps.length >= maxWriteSteps) break;
    const draft = buildProposalDraftFromFinding(finding, graph);
    if (!draft || seenActions.has(draft.fingerprint)) continue;
    seenActions.add(draft.fingerprint);

    const deps: string[] = [];
    if (
      (draft.actionType === 'sync-legacy-profile-mirror' ||
        draft.actionType === 'refresh-compiled-profile') &&
      lastCanonicalStepId
    ) {
      deps.push(lastCanonicalStepId);
    }
    if (draft.actionType === 'prune-orphaned-job-routes' && lastSavedJobsStepId) {
      deps.push(lastSavedJobsStepId);
    }
    if (draft.actionType === 'refresh-career-plan-summary' && lastCareerPlanStepId) {
      deps.push(lastCareerPlanStepId);
    }

    const step = buildWriteStepFromDraft(draft, steps.length + 1, deps, finding.fingerprint);
    if (!step) continue;
    steps.push(step);

    if (
      draft.actionType === 'sync-skills-graph-to-canonical' ||
      draft.actionType === 'apply-legacy-profile-proposal'
    ) {
      lastCanonicalStepId = step.id;
    } else if (draft.actionType === 'consolidate-saved-jobs') {
      lastSavedJobsStepId = step.id;
    } else if (
      draft.actionType === 'sync-interview-gaps-to-plan' ||
      draft.actionType === 'link-evidence-to-career-plan'
    ) {
      lastCareerPlanStepId = step.id;
    }
  }

  if (steps.length === 0) return null;

  steps.push({
    id: `step_${steps.length + 1}`,
    objective: 'Run post-execution read-only verification pass across touched domains',
    assignedAgent: 'data-steward',
    requiredDomains: collectUniqueDomains(steps),
    dependencies: steps.map((s) => s.id),
    expectedResult: 'All updated domains verify cleanly and resolved findings update automatically.',
    riskTier: 'low',
    permissionRequirement: 'read-only',
    status: 'draft',
  });

  const writeCount = steps.filter((s) => s.permissionRequirement === 'write-requires-approval').length;
  return {
    id: makeCoreId('plan'),
    title: `Remediation plan (${writeCount} governed write step${writeCount === 1 ? '' : 's'})`,
    objective: `Dependency-ordered remediation covering top ${writeCount} actionable finding(s) capped at ${MAX_TASK_PLAN_STEPS} total steps.`,
    createdBy: 'data-steward',
    approvalMode: 'unassigned',
    revision: 1,
    status: 'draft',
    correlationId,
    createdAt: now,
    updatedAt: now,
    requiredDomains: collectUniqueDomains(steps),
    maxSteps: MAX_TASK_PLAN_STEPS,
    steps: steps.slice(0, MAX_TASK_PLAN_STEPS),
  };
}

export function buildTaskPlanFromCoordination(
  run: CoordinationRunRecord,
  reviews: readonly AgentReviewRecord[],
  correlationId: string
): TaskPlanRecord | null {
  const allDrafts = reviews.flatMap((r) => r.draftProposals);
  const uniqueDrafts = Array.from(new Map(allDrafts.map((d) => [d.fingerprint, d])).values());
  const now = new Date().toISOString();
  const steps: TaskPlanStep[] = [];

  for (const draft of uniqueDrafts.slice(0, MAX_TASK_PLAN_STEPS - 1)) {
    const deps = steps.length > 0 && draft.actionType === 'refresh-compiled-profile'
      ? [steps[0].id]
      : [];
    const step = buildWriteStepFromDraft(draft, steps.length + 1, deps, draft.findingFingerprint);
    if (step) steps.push(step);
  }

  if (steps.length === 0) {
    // Capture read-only follow-up recommendation items when no write drafts were needed
    for (const review of reviews.slice(0, MAX_TASK_PLAN_STEPS)) {
      const action = review.recommendedActions[0];
      if (!action) continue;
      steps.push({
        id: `step_${steps.length + 1}`,
        objective: action,
        assignedAgent: review.agentId,
        requiredDomains: ['identity'],
        dependencies: [],
        expectedResult: review.evidenceBasis,
        riskTier: 'low',
        permissionRequirement: 'read-only',
        status: 'ready',
      });
    }
  } else {
    steps.push({
      id: `step_${steps.length + 1}`,
      objective: 'Verify coordinated remediation outputs across touched domains',
      assignedAgent: 'data-steward',
      requiredDomains: collectUniqueDomains(steps),
      dependencies: steps.map((s) => s.id),
      expectedResult: 'Re-inspection reflects completed coordinated updates with full history trail.',
      riskTier: 'low',
      permissionRequirement: 'read-only',
      status: 'draft',
    });
  }

  if (steps.length === 0) return null;
  const leadAgent: AgentId = run.agents[0] || 'data-steward';
  return {
    id: makeCoreId('plan'),
    title: `Coordinated plan: ${run.brief.slice(0, 56)}${run.brief.length > 56 ? '…' : ''}`,
    objective: `Synthesized from ${reviews.length} validated read-only agent review(s) (${run.agents.join(', ')}).`,
    createdBy: leadAgent,
    approvalMode: 'unassigned',
    revision: 1,
    status: 'draft',
    correlationId,
    createdAt: now,
    updatedAt: now,
    requiredDomains: collectUniqueDomains(steps),
    maxSteps: MAX_TASK_PLAN_STEPS,
    steps: steps.slice(0, MAX_TASK_PLAN_STEPS),
  };
}

export function buildStepProposalDraft(
  plan: TaskPlanRecord,
  step: TaskPlanStep,
  ttlMs: number | null = DEFAULT_PROPOSAL_TTL_MS
): ProposalDraft | null {
  if (step.permissionRequirement !== 'write-requires-approval' || !step.actionType) {
    return null;
  }
  const targetDomain = step.targetDomain || step.requiredDomains[0] || 'identity';
  return {
    fingerprint: `plan:${plan.id}:rev${plan.revision}:${step.id}:${step.actionType}`,
    findingFingerprint: step.originFindingFingerprint || plan.originFindingFingerprint,
    planId: plan.id,
    planRevision: plan.revision,
    stepId: step.id,
    title: `[${plan.id.slice(-4)} · ${step.id}] ${step.objective}`,
    rationale: `Step-by-step approval from task plan "${plan.title}". Expected outcome: ${step.expectedResult}`,
    originAgent: step.assignedAgent,
    domain: targetDomain,
    actionType: step.actionType,
    riskTier: step.riskTier,
    reversible: true,
    targetKeys: step.targetKeys ? [...step.targetKeys] : [],
    diff: step.diff?.length
      ? step.diff.map((d) => ({ ...d }))
      : [{ field: step.id, before: 'Pending step approval', after: step.expectedResult }],
    payload: { ...(step.payload || {}) },
    ttlMs,
  };
}

export function buildScopedProposalDraftFromPlan(
  plan: TaskPlanRecord,
  ttlMs: number | null = DEFAULT_PROPOSAL_TTL_MS
): ProposalDraft | null {
  const writeSteps = plan.steps.filter(
    (s) =>
      s.permissionRequirement === 'write-requires-approval' &&
      s.actionType &&
      s.status !== 'completed' &&
      s.status !== 'cancelled' &&
      s.status !== 'skipped'
  );
  if (writeSteps.length === 0) return null;

  const bounded = writeSteps.slice(0, MAX_TASK_PLAN_STEPS);
  const includedIds = new Set(bounded.map((s) => s.id));

  const scopedSteps: ScopedPlanStepSnapshot[] = bounded.map((step) => ({
    stepId: step.id,
    objective: step.objective,
    actionType: step.actionType!,
    domain: step.targetDomain || step.requiredDomains[0] || 'identity',
    targetKeys: step.targetKeys ? [...step.targetKeys] : [],
    payload: { ...(step.payload || {}) },
    diff: step.diff ? step.diff.map((d) => ({ ...d })) : [],
    dependencies: step.dependencies.filter((d) => includedIds.has(d)),
  }));

  const targetKeys = Array.from(new Set(scopedSteps.flatMap((s) => s.targetKeys)));
  const combinedDiff: DiffLine[] = scopedSteps.map((s) => ({
    field: `${s.stepId} (${s.domain})`,
    before: s.diff[0]?.before || `Action: ${s.actionType}`,
    after: s.diff[0]?.after || s.objective,
  }));
  const hasMediumRisk = bounded.some((s) => s.riskTier === 'medium');
  const leadDomain = scopedSteps[0].domain;
  const distinctDomains = Array.from(new Set(scopedSteps.map((s) => s.domain)));

  return {
    fingerprint: `scoped-plan:${plan.id}:rev${plan.revision}`,
    findingFingerprint: plan.originFindingFingerprint,
    planId: plan.id,
    planRevision: plan.revision,
    title: `Scoped plan: ${plan.title} (${scopedSteps.length} step${scopedSteps.length === 1 ? '' : 's'})`,
    rationale: `Single scoped authorization for ${scopedSteps.length} bounded write step(s) across domain(s): ${distinctDomains.join(', ')}. Steps execute sequentially under one multi-key rollback checkpoint and halt immediately on first failure.`,
    originAgent: 'data-steward',
    domain: leadDomain,
    actionType: 'execute-task-plan',
    riskTier: hasMediumRisk ? 'medium' : 'low',
    reversible: true,
    targetKeys,
    diff: combinedDiff,
    payload: {
      planId: plan.id,
      planRevision: plan.revision,
      stepIds: scopedSteps.map((s) => s.stepId),
    },
    scopedSteps,
    ttlMs,
  };
}
