import { safeJsonParse } from '../shared/safeJson';
import {
  MAX_TASK_PLAN_STEPS,
  TaskPlanRecord,
  TaskPlanStatus,
  TaskPlanStepStatus,
} from '../types';

export const CORE_TASK_PLANS_KEY = 'career_engine_core_task_plans_v1';
const MAX_PLANS = 60;

function derivePlanStatus(plan: TaskPlanRecord): TaskPlanStatus {
  if (plan.status === 'cancelled') return 'cancelled';
  const statuses = plan.steps.map((s) => s.status);
  if (statuses.length === 0) return 'draft';
  if (statuses.every((s) => s === 'completed' || s === 'skipped')) return 'completed';
  if (statuses.every((s) => s === 'cancelled')) return 'cancelled';
  if (statuses.some((s) => s === 'failed')) return 'partial-failed';
  if (statuses.some((s) => s === 'running')) return 'in-progress';
  if (statuses.some((s) => s === 'waiting-approval')) return 'awaiting-approval';
  if (statuses.some((s) => s === 'completed')) return 'in-progress';
  return 'draft';
}

export class TaskPlansStore {
  private plans: TaskPlanRecord[] = [];
  private onChange?: () => void;

  constructor() {
    this.plans = this.load();
  }

  setChangeListener(cb: () => void): void {
    this.onChange = cb;
  }

  private load(): TaskPlanRecord[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<TaskPlanRecord[]>(
      window.localStorage.getItem(CORE_TASK_PLANS_KEY)
    );
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PLANS) : [];
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        CORE_TASK_PLANS_KEY,
        JSON.stringify(this.plans.slice(0, MAX_PLANS))
      );
    } catch {
      // Avoid quota overflow
    }
  }

  saveNew(plan: TaskPlanRecord): TaskPlanRecord {
    const bounded: TaskPlanRecord = {
      ...plan,
      maxSteps: MAX_TASK_PLAN_STEPS,
      steps: plan.steps.slice(0, MAX_TASK_PLAN_STEPS),
    };
    bounded.status = derivePlanStatus(bounded);
    this.plans = [bounded, ...this.plans].slice(0, MAX_PLANS);
    this.persist();
    this.onChange?.();
    return bounded;
  }

  getById(id: string): TaskPlanRecord | undefined {
    return this.plans.find((p) => p.id === id);
  }

  private replace(updated: TaskPlanRecord): TaskPlanRecord {
    const idx = this.plans.findIndex((p) => p.id === updated.id);
    if (idx === -1) return updated;
    const withStatus: TaskPlanRecord = {
      ...updated,
      status: derivePlanStatus(updated),
      updatedAt: new Date().toISOString(),
    };
    this.plans = [...this.plans.slice(0, idx), withStatus, ...this.plans.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return withStatus;
  }

  setApprovalMode(
    planId: string,
    mode: TaskPlanRecord['approvalMode'],
    scopedProposalId?: string
  ): TaskPlanRecord | null {
    const plan = this.getById(planId);
    if (!plan) return null;
    return this.replace({
      ...plan,
      approvalMode: mode,
      ...(scopedProposalId ? { scopedProposalId } : {}),
    });
  }

  updateStep(
    planId: string,
    stepId: string,
    patch: { status?: TaskPlanStepStatus; linkedProposalId?: string; lastResult?: string }
  ): TaskPlanRecord | null {
    const plan = this.getById(planId);
    if (!plan) return null;
    const steps = plan.steps.map((s) =>
      s.id === stepId
        ? {
            ...s,
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.linkedProposalId !== undefined
              ? { linkedProposalId: patch.linkedProposalId }
              : {}),
            ...(patch.lastResult !== undefined ? { lastResult: patch.lastResult } : {}),
          }
        : s
    );
    return this.replace({ ...plan, steps });
  }

  cancelPlan(planId: string, reason = 'Cancelled by user'): TaskPlanRecord | null {
    const plan = this.getById(planId);
    if (!plan) return null;
    const steps = plan.steps.map((s) =>
      s.status === 'completed' || s.status === 'skipped'
        ? s
        : { ...s, status: 'cancelled' as TaskPlanStepStatus, lastResult: reason }
    );
    const idx = this.plans.findIndex((p) => p.id === planId);
    if (idx === -1) return null;
    const cancelled: TaskPlanRecord = {
      ...plan,
      status: 'cancelled',
      steps,
      updatedAt: new Date().toISOString(),
    };
    this.plans = [...this.plans.slice(0, idx), cancelled, ...this.plans.slice(idx + 1)];
    this.persist();
    this.onChange?.();
    return cancelled;
  }

  list(): TaskPlanRecord[] {
    return this.plans.slice();
  }

  activeCount(): number {
    return this.plans.filter(
      (p) => p.status === 'draft' || p.status === 'awaiting-approval' || p.status === 'in-progress'
    ).length;
  }
}
