import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

// Lightweight in-memory browser globals for Node verification
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const listeners = new Map<string, Set<(ev: Event) => void>>();
const storage = new MemoryStorage();

const mockWindow = {
  localStorage: storage,
  addEventListener(type: string, fn: (ev: Event) => void) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
  },
  removeEventListener(type: string, fn: (ev: Event) => void) {
    listeners.get(type)?.delete(fn);
  },
  dispatchEvent(ev: Event) {
    for (const fn of listeners.get(ev.type) || []) {
      fn(ev);
    }
    return true;
  },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};

(globalThis as unknown as Record<string, unknown>).window = mockWindow;
(globalThis as unknown as Record<string, unknown>).localStorage = storage;
if (typeof globalThis.CustomEvent === 'undefined') {
  class PolyfillCustomEvent<T = unknown> extends Event {
    detail: T;
    constructor(type: string, init?: CustomEventInit<T>) {
      super(type, init);
      this.detail = init?.detail as T;
    }
  }
  (globalThis as unknown as Record<string, unknown>).CustomEvent = PolyfillCustomEvent;
}

import { CoreEventScheduler } from '../../apps/career-doc/src/core/core/eventScheduler';
import { CareerEngineCoreRuntime } from '../../apps/career-doc/src/core/core/lifecycle';
import { applicationPackagesRepository } from '../../apps/career-doc/src/core/data/applicationPackages';
import { buildReadOnlyCareerGraph } from '../../apps/career-doc/src/core/data';
import { validateStructuredAgentResponse } from '../../apps/career-doc/src/core/intelligence/agents';
import { generateApplicationPrepPackage } from '../../apps/career-doc/src/core/intelligence/applicationPrep';
import { analyzeProfessionalIdentity } from '../../apps/career-doc/src/core/intelligence/identityIntelligence';
import { analyzeJobOpportunities } from '../../apps/career-doc/src/core/intelligence/jobIntelligence';
import {
  buildScopedProposalDraftFromPlan,
  buildTaskPlanFromAllFindings,
} from '../../apps/career-doc/src/core/intelligence/taskPlanner';
import { FindingLifecycleStore } from '../../apps/career-doc/src/core/operations/findingLifecycle';
import { IntelligenceInboxStore } from '../../apps/career-doc/src/core/operations/inboxStore';
import { RecoveryJournalStore } from '../../apps/career-doc/src/core/operations/recovery';
import { TaskQueueStore } from '../../apps/career-doc/src/core/operations/taskQueue';
import { validatePreconditions } from '../../apps/career-doc/src/core/operations/validation';
import {
  DEFAULT_PROPOSAL_TTL_MS,
  MAX_TASK_PLAN_STEPS,
  type ApplicationPrepPackage,
  type Finding,
} from '../../apps/career-doc/src/core/types';

function seedBaselineWorkspace() {
  storage.setItem(
    'career_engine_canonical_profile_v1',
    JSON.stringify({
      identity: {
        fullName: 'Jordan Ellis',
        headline: 'Operations & Systems Analyst',
        location: 'Columbus, OH',
        email: 'jordan@example.com',
        phone: '614-555-0101',
        bio: 'Process optimization analyst specializing in SQL reporting and logistics.',
      },
      skills: [
        { name: 'SQL', level: 'Advanced', category: 'Data' },
        { name: 'Excel', level: 'Advanced', category: 'Data' },
        { name: 'Operations Management', level: 'Intermediate', category: 'Ops' },
      ],
      workExperience: [
        {
          id: 'role_1',
          company: 'Midwest Supply Co',
          title: 'Operations Analyst',
          startDate: '2022-03',
          endDate: 'Present',
          bullets: [
            'Built SQL inventory variance reports reducing stockouts across regional warehouses.',
          ],
        },
      ],
      portfolio: [{ id: 'port_1', title: 'SQL Reporting Kit', url: '', summary: 'Inventory SQL templates' }],
      updatedAt: '2026-12-01T12:00:00.000Z',
    })
  );

  // Legacy mirror with drifted name, drifted headline, and a role missing bullets[]
  storage.setItem(
    'xelime-career-workspace-v2',
    JSON.stringify({
      profile: {
        name: 'J. Ellis Old',
        title: 'Custom Legacy Title To Keep',
        location: 'Columbus, OH',
        skills: ['Excel'],
        experience: [{ company: 'Midwest Supply Co', title: 'Operations Analyst' }],
      },
      applications: [],
      learningTasks: [],
    })
  );

  // Stale compiled snapshot
  storage.setItem(
    'career_engine_compiled_profile_v1',
    JSON.stringify({
      compiledAt: '2026-01-01T00:00:00.000Z',
      fullName: 'J. Ellis Old',
      headline: 'Old Headline',
      skills: ['Excel'],
    })
  );

  // Skills Graph with an extra skill missing from canonical
  storage.setItem(
    'career_launch_system_db_v2',
    JSON.stringify({
      skills: [
        { name: 'SQL', level: 'Advanced' },
        { name: 'Power BI', level: 'Intermediate' },
      ],
    })
  );

  // Saved jobs spanning two overlapping keys (one duplicate, one missing description text)
  storage.setItem(
    'career_engine_saved_jobs_v1',
    JSON.stringify([
      {
        id: 'job_1',
        title: 'Operations Analyst',
        company: 'Buckeye Logistics',
        location: 'Columbus, OH',
        description: 'Required: SQL, Excel, Power BI, and Python experience with supply chain KPIs.',
      },
      {
        id: 'job_2',
        title: 'Inventory Coordinator',
        company: 'Scioto Freight',
        location: 'Remote',
        description: '',
      },
    ])
  );
  storage.setItem(
    'columbus_jobs_saved_v1',
    JSON.stringify([
      {
        id: 'job_1_dup',
        title: 'Operations Analyst',
        company: 'Buckeye Logistics',
        location: 'Columbus, OH',
      },
    ])
  );

  // Career Doc resume metadata
  storage.setItem(
    'career_engine_workspace_v1',
    JSON.stringify({
      resumes: [
        {
          id: 'res_main',
          title: 'Operations Analyst Master Resume',
          versionLabel: 'v3',
          targetRole: 'Operations Analyst',
          updatedAt: '2026-11-28T10:00:00.000Z',
        },
      ],
    })
  );
}

beforeEach(() => {
  storage.clear();
  listeners.clear();
});

describe('Career Engine V2 — Phase 2 Core Suite', () => {
  it('T-P2-01: canonical field-level diff honors keep-legacy override, enforces bullets[] safety, and supports rollback', () => {
    seedBaselineWorkspace();
    const rawLegacyBefore = storage.getItem('xelime-career-workspace-v2');
    const core = new CareerEngineCoreRuntime();
    core.boot();
    try {
      const created = core.createCanonicalSyncProposal('legacy-mirror', {
        name: 'canonical',
        title: 'keep-legacy',
        location: 'skip',
        skills: 'canonical',
        experience: 'canonical',
      });
      assert.equal(created.ok, true);
      assert.ok(created.proposal);

      const exec = core.approveAndExecuteProposal(created.proposal!.id, 'Selective test sync');
      assert.equal(exec.ok, true);

      const afterLegacy = JSON.parse(storage.getItem('xelime-career-workspace-v2')!);
      assert.equal(afterLegacy.profile.name, 'Jordan Ellis');
      assert.equal(afterLegacy.profile.title, 'Custom Legacy Title To Keep');
      assert.ok(Array.isArray(afterLegacy.profile.experience[0].bullets));

      const historyEntry = core.getSnapshot().history.find((h) => h.outcome === 'executed');
      assert.ok(historyEntry);
      const rb = core.rollbackExecution(historyEntry!.id);
      assert.equal(rb.ok, true);
      assert.equal(storage.getItem('xelime-career-workspace-v2'), rawLegacyBefore);
    } finally {
      core.shutdown();
    }
  });

  it('T-P2-02: event scheduler deduplicates bursts, filters unauthorized events, and suppresses loops', () => {
    const runs: Array<{ reason: string; domains: string[] }> = [];
    const scheduler = new CoreEventScheduler({
      debounceMs: 450,
      dedupeWindowMs: 800,
      cooldownMs: 900,
      onTrigger: (reason, domains) => runs.push({ reason, domains }),
    });

    const baseTs = 10_000;
    const mk = (overrides: Record<string, unknown> = {}) => ({
      id: 'ev-1',
      channel: 'ce:profile-synced',
      source: 'dom-bridge' as const,
      correlationId: 'cid-a',
      summary: 'profile saved',
      timestamp: new Date(baseTs).toISOString(),
      affectedDomains: ['identity' as const],
      ...overrides,
    });

    assert.equal(scheduler.ingest(mk({ channel: 'ce:unlisted-channel' }), baseTs), 'ignored');
    assert.equal(scheduler.ingest(mk(), baseTs), 'scheduled');
    assert.equal(scheduler.ingest(mk({ id: 'ev-2' }), baseTs + 200), 'deduplicated');

    scheduler.setInspectionActive(true, baseTs + 300);
    assert.equal(scheduler.ingest(mk({ channel: 'ce:skills-updated', affectedDomains: ['skills'] }), baseTs + 310), 'suppressed-loop');
    scheduler.setInspectionActive(false, baseTs + 320);

    scheduler.markExecutorCorrelation('cid-exec', baseTs + 400);
    assert.equal(scheduler.ingest(mk({ correlationId: 'cid-exec' }), baseTs + 450), 'suppressed-loop');

    assert.equal(scheduler.flush(), true);
    assert.equal(runs.length, 1);
    assert.deepEqual(runs[0].domains, ['identity']);
    const stats = scheduler.getStats();
    assert.equal(stats.acceptedCount, 1);
    assert.equal(stats.deduplicatedCount, 1);
    assert.equal(stats.suppressedLoopCount, 2);
  });

  it('T-P2-03: task planner caps steps at 6, fills all 10 step attributes, and generates scoped draft', () => {
    seedBaselineWorkspace();
    const core = new CareerEngineCoreRuntime();
    core.boot();
    try {
      const snap = core.getSnapshot();
      const plan = buildTaskPlanFromAllFindings(snap.findings, snap.graph!, 'cid-plan');
      assert.ok(plan);
      assert.ok(plan!.steps.length >= 2 && plan!.steps.length <= MAX_TASK_PLAN_STEPS);
      for (const step of plan!.steps) {
        assert.ok(step.id);
        assert.ok(step.objective);
        assert.ok(step.assignedAgent);
        assert.ok(Array.isArray(step.requiredDomains) && step.requiredDomains.length > 0);
        assert.ok(Array.isArray(step.dependencies));
        assert.ok(step.expectedResult);
        assert.ok(step.riskTier === 'low' || step.riskTier === 'medium');
        assert.ok(
          step.permissionRequirement === 'read-only' ||
            step.permissionRequirement === 'write-requires-approval'
        );
        assert.ok(step.status);
      }
      const scoped = buildScopedProposalDraftFromPlan(plan!);
      assert.ok(scoped);
      assert.equal(scoped!.actionType, 'execute-task-plan');
      assert.ok((scoped!.scopedSteps?.length || 0) <= MAX_TASK_PLAN_STEPS);
    } finally {
      core.shutdown();
    }
  });

  it('T-P2-04: structured agent response validator accepts strict JSON and blocks forbidden write claims', () => {
    const fallback = {
      summary: 'Deterministic read-only summary.',
      observations: ['Observed 1 canonical profile.'],
      recommendedActions: ['Review mirror diff in Approvals.'],
      questions: [],
      evidenceBasis: 'Snapshot facts.',
    };

    const good = validateStructuredAgentResponse(
      '```json\n{"summary":"Profile mirror drifts on headline and requires approval.","observations":["Legacy title differs."],"recommendedActions":["Queue mirror sync."],"questions":["Keep legacy title?"],"evidenceBasis":"Canonical vs legacy mirror"}\n```',
      fallback
    );
    assert.equal(good.status, 'validated-ai');
    assert.equal(good.payload.questions[0], 'Keep legacy title?');

    const badClaim = validateStructuredAgentResponse(
      JSON.stringify({
        summary: 'I have updated your profile mirror directly and submitted your application.',
        observations: ['Done.'],
        recommendedActions: ['None.'],
        questions: [],
        evidenceBasis: 'Direct edit',
      }),
      fallback
    );
    assert.equal(badClaim.status, 'fallback-normalized');
    assert.equal(badClaim.payload.summary, fallback.summary);

    const malformed = validateStructuredAgentResponse('not json {', fallback);
    assert.equal(malformed.status, 'fallback-normalized');
    assert.deepEqual(malformed.payload.observations, fallback.observations);
  });

  it('T-P2-05: finding lifecycle tracks open -> acknowledged -> planned -> in-approval -> resolved -> reopened', () => {
    const store = new FindingLifecycleStore();
    const now = new Date().toISOString();
    const sample: Finding = {
      id: 'fnd-1',
      fingerprint: 'refresh-compiled-profile',
      domain: 'identity',
      relatedDomains: ['skills'],
      relationshipChain: 'Canonical -> Compiled',
      severity: 'medium',
      title: 'Compiled profile stale',
      summary: 'Needs refresh',
      evidence: 'old timestamp',
      sourceEvidence: [{ sourceKey: 'career_engine_compiled_profile_v1', label: 'stale', detail: 'old' }],
      affectedRecords: ['compiled'],
      recommendedNextActions: ['Refresh'],
      recommendedAgent: 'document-agent',
      detectedAt: now,
      firstDetectedAt: now,
      lastSeenAt: now,
      affectedKeys: ['career_engine_compiled_profile_v1'],
      lifecycleStatus: 'open',
      linkedPlanIds: [],
      linkedProposalIds: [],
      resolutionHistory: [],
    };

    const r1 = store.reconcile([sample], 'Initial scan');
    assert.equal(r1.newlyOpened.length, 1);
    store.transitionStatus(r1.newlyOpened[0].id, 'acknowledged', 'user', 'Checking later');
    store.linkPlan(sample.fingerprint, 'plan-1');
    store.linkProposal(sample.fingerprint, 'prp-1');
    assert.equal(store.getById(r1.newlyOpened[0].id)?.lifecycleStatus, 'in-approval');

    const r2 = store.reconcile([], 'Post-execution verify');
    assert.equal(r2.autoResolved.length, 1);
    assert.equal(store.getById(r1.newlyOpened[0].id)?.lifecycleStatus, 'resolved');

    const r3 = store.reconcile([sample], 'Subsequent scan');
    assert.equal(r3.reopened.length, 1);
    const tracked = store.getById(r1.newlyOpened[0].id)!;
    assert.equal(tracked.lifecycleStatus, 'open');
    assert.ok(tracked.resolutionHistory.length >= 5);
  });

  it('T-P2-06: supports proposal revisions, 7-day default expiry, cancellation, and scoped plan execution', () => {
    seedBaselineWorkspace();
    const core = new CareerEngineCoreRuntime();
    core.boot();
    try {
      const sync = core.createCanonicalSyncProposal('compiled-profile');
      assert.ok(sync.proposal);
      const p = sync.proposal!;
      assert.equal(p.revision, 1);
      assert.ok(p.expiresAt);
      const ttl = Date.parse(p.expiresAt!) - Date.parse(p.createdAt);
      assert.ok(Math.abs(ttl - DEFAULT_PROPOSAL_TTL_MS) < 5_000);

      // Attach dummy auth then revise -> authorization must be cleared & revision incremented
      core.approvals.attachAuthorization(
        p.id,
        core.permissions.mintApprovalAuthorization('user', 'rev 1 ok', {
          kind: 'single-action',
          domains: ['identity'],
          proposalRevision: 1,
          expiresAt: p.expiresAt,
        })
      );
      const revised = core.reviseProposal(p.id, { rationale: 'Updated rationale for rev 2' });
      assert.equal(revised.ok, true);
      assert.equal(revised.proposal?.revision, 2);
      assert.equal(revised.proposal?.authorization, undefined);
      assert.equal(revised.proposal?.revisions.length, 2);

      // Cancel and verify execution is blocked
      const cancelled = core.cancelProposal(p.id, 'Not needed right now');
      assert.equal(cancelled.ok, true);
      assert.equal(core.approveAndExecuteProposal(p.id).ok, false);

      // Simulate expired proposal (1ms TTL in past via storage normalization override)
      const reopened = core.refreshAndReopenProposal(p.id, 1);
      assert.equal(reopened.ok, true);
      const expiredList = core.approvals.expireOverdue(Date.now() + 10_000);
      assert.ok(expiredList.some((x) => x.id === p.id));
      assert.equal(core.approveAndExecuteProposal(p.id).ok, false);

      // Bounded scoped plan execution
      const planRes = core.createRemediationTaskPlan();
      assert.equal(planRes.ok, true);
      const scopedQueue = core.queueTaskPlanScoped(planRes.plan!.id);
      assert.equal(scopedQueue.ok, true);
      assert.equal(scopedQueue.proposal?.actionType, 'execute-task-plan');

      const scopedRun = core.approveAndExecuteProposal(scopedQueue.proposal!.id, 'Approve scoped batch');
      assert.equal(scopedRun.ok, true);
      const hist = core.getSnapshot().history.find((h) => h.actionType === 'execute-task-plan');
      assert.ok(hist && (hist.stepResults?.length || 0) >= 2);
      assert.equal(core.getSnapshot().checkpoints.length, 0);
    } finally {
      core.shutdown();
    }
  });

  it('T-P2-07: Intelligence Inbox deduplicates real events and updates read state', () => {
    const inbox = new IntelligenceInboxStore();
    const first = inbox.push({
      dedupeKey: 'evt:1',
      kind: 'discovery',
      severity: 'medium',
      title: 'Drift detected',
      detail: 'Legacy headline differs',
      correlationId: 'cid-1',
      sourceEvent: 'core:inspection-completed',
    });
    const dup = inbox.push({
      dedupeKey: 'evt:1',
      kind: 'discovery',
      severity: 'medium',
      title: 'Drift detected duplicate',
      detail: 'Should be ignored',
      correlationId: 'cid-2',
      sourceEvent: 'core:inspection-completed',
    });
    assert.equal(first.created, true);
    assert.equal(dup.created, false);
    assert.equal(inbox.unreadCount(), 1);
    inbox.setRead(first.item.id, true);
    assert.equal(inbox.unreadCount(), 0);
    inbox.clearRead();
    assert.equal(inbox.list().length, 0);
  });

  it('T-P2-08: Identity Intelligence flags chronology issues and maps skill evidence', () => {
    storage.setItem(
      'career_engine_canonical_profile_v1',
      JSON.stringify({
        identity: { fullName: 'Jordan Ellis', headline: 'Analyst' },
        skills: [{ name: 'SQL' }, { name: 'Kubernetes' }],
        workExperience: [
          { id: 'r1', company: 'A', title: 'Junior', startDate: '2020-01', endDate: '2020-06', bullets: ['Used SQL daily'] },
          { id: 'r2', company: 'B', title: 'Analyst', startDate: '2021-06', endDate: '2023-06', bullets: [] },
          { id: 'r3', company: 'C', title: 'Lead', startDate: '2023-01', endDate: '2024-01', bullets: [] },
          { id: 'r4', company: 'D', title: 'BadDates', startDate: '2025-05', endDate: '2024-01', bullets: [] },
          { id: 'r5', company: 'E', title: 'NoDate', startDate: '', endDate: '', bullets: [] },
        ],
      })
    );
    const graph = buildReadOnlyCareerGraph('cid-id');
    const report = analyzeProfessionalIdentity(graph);
    const kinds = new Set(report.timelineIssues.map((i) => i.kind));
    assert.ok(kinds.has('missing-start-date'));
    assert.ok(kinds.has('reversed-range'));
    assert.ok(kinds.has('overlap'));
    assert.ok(kinds.has('gap'));
    const sqlRow = report.qualificationMapping.find((q) => q.skillName === 'SQL');
    const k8sRow = report.qualificationMapping.find((q) => q.skillName === 'Kubernetes');
    assert.equal(sqlRow?.evidencedInResumeOrPortfolio, true);
    assert.equal(k8sRow?.evidencedInResumeOrPortfolio, false);
  });

  it('T-P2-09: Job Intelligence flags duplicates, extracts requirements honestly, and marks empty postings', () => {
    seedBaselineWorkspace();
    const graph = buildReadOnlyCareerGraph('cid-jobs');
    const report = analyzeJobOpportunities(graph, []);
    assert.equal(report.totalUniqueOpportunities, 2);
    assert.equal(report.duplicateClusters.length, 1);

    const withText = report.rankedOpportunities.find((o) => o.company === 'Buckeye Logistics')!;
    const noText = report.rankedOpportunities.find((o) => o.company === 'Scioto Freight')!;
    assert.equal(withText.hasPostingText, true);
    assert.ok(withText.matchedSkills.some((s) => s.toLowerCase() === 'sql'));
    assert.ok(withText.missingRequirements.some((s) => s.toLowerCase() === 'python'));

    assert.equal(noText.hasPostingText, false);
    assert.equal(noText.extractedRequirements.length, 0);
    assert.equal(noText.readinessState, 'missing-posting-text');
  });

  it('T-P2-10: Application Prep locks manual-only mode and rejects non-manual persistence payloads', async () => {
    seedBaselineWorkspace();
    const graph = buildReadOnlyCareerGraph('cid-prep');
    const jobs = analyzeJobOpportunities(graph, []);
    const opp = jobs.rankedOpportunities.find((o) => o.company === 'Buckeye Logistics')!;
    const pkg = await generateApplicationPrepPackage({ opportunity: opp, graph });

    assert.equal(pkg.submissionMode, 'manual-only');
    assert.equal(pkg.verifiedExperienceBullets.length, 1);
    assert.match(pkg.verifiedExperienceBullets[0].bullet, /SQL inventory variance/i);

    const tampered = { ...pkg, submissionMode: 'auto-submit' } as unknown as ApplicationPrepPackage;
    const pre = validatePreconditions('save-application-package', { package: tampered }, graph);
    assert.equal(pre.ok, false);
    assert.throws(() => applicationPackagesRepository.upsert(tampered));
  });

  it('T-P2-11: task queue enforces maxRetries=3, supports cancellation, and marks running checkpoints interrupted', () => {
    const queue = new TaskQueueStore();
    const t = queue.enqueue({
      title: 'Test inspection',
      kind: 'inspection',
      actor: 'data-steward',
      correlationId: 'cid-t',
      status: 'failed',
      summary: 'initial failure',
    });
    assert.equal(t.attemptCount, 1);
    assert.equal(t.maxRetries, 3);
    assert.equal(queue.prepareRetry(t.id).ok, true);
    queue.updateStatus(t.id, 'failed', 'second failure');
    assert.equal(queue.prepareRetry(t.id).ok, true);
    queue.updateStatus(t.id, 'failed', 'third failure');
    assert.equal(queue.prepareRetry(t.id).ok, false);

    const t2 = queue.enqueue({
      title: 'Pending approval task',
      kind: 'proposal-execution',
      actor: 'document-agent',
      correlationId: 'cid-t2',
      status: 'waiting-approval',
      summary: 'waiting',
    });
    assert.equal(queue.cancel(t2.id, 'Stopped').ok, true);
    assert.equal(queue.getById(t2.id)?.status, 'cancelled');

    const recovery = new RecoveryJournalStore();
    recovery.beginCheckpoint({
      proposalId: 'prp-x',
      actionType: 'refresh-compiled-profile',
      title: 'Mid-flight test',
      domain: 'identity',
      correlationId: 'cid-r',
      targetKeys: ['career_engine_compiled_profile_v1'],
      beforeRawValues: { career_engine_compiled_profile_v1: null },
      payload: {},
      originAgent: 'document-agent',
    });
    const afterReload = new RecoveryJournalStore();
    const interrupted = afterReload.scanAndMarkInterrupted();
    assert.equal(interrupted.length, 1);
    assert.equal(interrupted[0].status, 'interrupted');
  });
});
