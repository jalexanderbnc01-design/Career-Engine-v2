import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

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
const docListeners = new Map<string, Set<(ev: Event) => void>>();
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

const mockDocument = {
  hidden: false,
  addEventListener(type: string, fn: (ev: Event) => void) {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type)!.add(fn);
  },
  removeEventListener(type: string, fn: (ev: Event) => void) {
    docListeners.get(type)?.delete(fn);
  },
  dispatchEvent(ev: Event) {
    for (const fn of docListeners.get(ev.type) || []) {
      fn(ev);
    }
    return true;
  },
};

(globalThis as unknown as Record<string, unknown>).window = mockWindow;
(globalThis as unknown as Record<string, unknown>).document = mockDocument;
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

import { CoreEventBus } from '../../apps/career-doc/src/core/core/eventBus';
import { CoreEventScheduler } from '../../apps/career-doc/src/core/core/eventScheduler';
import { CareerEngineCoreRuntime } from '../../apps/career-doc/src/core/core/lifecycle';
import { CoreStateManager } from '../../apps/career-doc/src/core/core/stateManager';
import { buildReadOnlyCareerGraph, phase3Readers, phase4Readers } from '../../apps/career-doc/src/core/data';
import { CORE_APP_PACKAGES_KEY } from '../../apps/career-doc/src/core/data/applicationPackages';
import {
  computeBackupEntriesChecksum,
  CORE_DECISIONS_KEY,
  exportWorkspaceBackupEnvelope,
} from '../../apps/career-doc/src/core/data/phase4Stores';
import { KEYS } from '../../apps/career-doc/src/core/data/storageKeys';
import {
  buildCoordinationTaskGraph,
  COORDINATION_TEMPLATES,
  detectAgentConflicts,
  executeCoordinatedAgentPlan,
} from '../../apps/career-doc/src/core/intelligence/agents';
import { computeCareerAnalytics } from '../../apps/career-doc/src/core/intelligence/careerAnalytics';
import { investigateCareerGraph } from '../../apps/career-doc/src/core/intelligence/dataSteward';
import {
  buildOptionFromOpportunity,
  createBlankDecisionDraft,
  DECISION_CATEGORIES,
  renderDecisionJson,
  renderDecisionMarkdown,
  scoreDecisionMatrix,
} from '../../apps/career-doc/src/core/intelligence/decisionIntelligence';
import { analyzeProfessionalIdentity } from '../../apps/career-doc/src/core/intelligence/identityIntelligence';
import { analyzeJobOpportunities } from '../../apps/career-doc/src/core/intelligence/jobIntelligence';
import {
  computeProactiveRecommendations,
  generateCareerBriefing,
  getIsoWeekKey,
  getLocalDayKey,
  renderBriefingMarkdown,
} from '../../apps/career-doc/src/core/intelligence/proactiveAssistant';
import {
  buildRuntimeDiagnosticsReport,
  validateWorkspaceBackupJson,
} from '../../apps/career-doc/src/core/operations/diagnostics';
import {
  getAiBudgetConfig,
  getAiDiagnosticsStats,
  resetAiSessionUsage,
  setAiBudgetConfig,
} from '../../apps/career-doc/src/core/shared/aiCompletion';
import {
  CURRENT_SLATE_CONTRACT_VERSION,
  SLATE_ADAPTER_BLUEPRINTS,
  SlateAdapterRegistry,
  SUPPORTED_SLATE_CONTRACT_MAJOR,
} from '../../apps/career-doc/src/core/slate/slateAdapters';
import {
  DEFAULT_AI_BUDGET_CONFIG,
  type AgentReviewRecord,
  type AnalyzedOpportunity,
  type ApplicationPrepPackage,
  type CoreSnapshot,
  type Finding,
  type ProposalRecord,
} from '../../apps/career-doc/src/core/types';
import { AI_PROVIDER_STORAGE_KEY } from '../../apps/career-doc/src/services/aiProviderConfig';

const originalFetch = globalThis.fetch;

function seedRichWorkspace() {
  const daysAgoIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

  storage.setItem(
    KEYS.canonicalProfile,
    JSON.stringify({
      identity: {
        fullName: 'Jordan Vance',
        headline: 'Operations & Analytics Specialist',
        location: 'Columbus, OH',
        email: 'jordan.vance@example.com',
        phone: '614-555-0142',
        bio: 'Analyzes operational pipelines with SQL, Excel, and workflow automation.',
      },
      skills: ['SQL', 'Excel', 'Python'],
      workExperience: [
        {
          id: 'role-1',
          company: 'Midwest Logistics Co',
          title: 'Operations Analyst',
          startDate: '2022-01',
          endDate: 'Present',
          bullets: [
            'Reduced daily order reconciliation latency by 28% using automated SQL queries.',
            'Coordinated weekly KPI dashboards across 4 regional hubs in Excel.',
          ],
        },
        {
          id: 'role-2',
          company: 'Buckeye Retail Group',
          title: 'Coordinator',
          startDate: '',
          endDate: '2021-12',
          bullets: [],
        },
      ],
      portfolio: [{ id: 'port-1', title: 'SQL Ops KPI Pack', description: 'Built automated reporting views.' }],
      updatedAt: '2026-12-01T12:00:00.000Z',
    })
  );

  // Legacy shell mirror intentionally drifted + missing bullets on one role + tracked applications
  storage.setItem(
    KEYS.mainUiWorkspace,
    JSON.stringify({
      profile: {
        fullName: 'J. Vance Old',
        headline: 'Old Headline',
        location: 'Columbus, OH',
        workHistory: [
          {
            id: 'role-1',
            company: 'Midwest Logistics Co',
            title: 'Operations Analyst',
            // intentionally missing bullets[] array to flag schema safety
          },
        ],
      },
      applications: [
        {
          id: 'app-1',
          role: 'Senior Data Analyst',
          company: 'OhioHealth',
          status: 'Applied',
          appliedDate: daysAgoIso(18),
          updatedAt: daysAgoIso(18),
        },
        {
          id: 'app-2',
          role: 'BI Analyst',
          company: 'Nationwide',
          status: 'Interviewing',
          appliedDate: daysAgoIso(10),
          updatedAt: daysAgoIso(4),
        },
        {
          id: 'app-3',
          role: 'Analytics Lead',
          company: 'Root Insurance',
          status: 'Offer',
          appliedDate: daysAgoIso(25),
          updatedAt: daysAgoIso(2),
        },
        {
          id: 'app-4',
          role: 'Ops Specialist',
          company: 'Cardinal Health',
          status: 'Applied',
          // intentionally no dates -> date-unknown
        },
      ],
      learningTasks: [],
    })
  );

  // Stale compiled profile context
  storage.setItem(
    KEYS.compiledProfile,
    JSON.stringify({
      fullName: 'J. Vance Old',
      compiledAt: '2025-01-01T00:00:00.000Z',
    })
  );

  // Saved jobs across two keys (creating duplicate cluster) + one missing posting text
  const primaryJobs = [
    {
      id: 'job-1',
      title: 'Senior Data Analyst',
      company: 'OhioHealth',
      location: 'Columbus, OH (Hybrid)',
      description:
        'Seeking a hybrid Senior Data Analyst skilled in SQL, Python, Tableau, and Power BI for hospital operations reporting.',
    },
    {
      id: 'job-2',
      title: 'BI Analyst',
      company: 'Nationwide',
      location: 'Remote',
      description:
        'Remote Business Intelligence Analyst role requiring SQL, Tableau, Snowflake, and stakeholder communication.',
    },
    {
      id: 'job-3',
      title: 'Ops Coordinator',
      company: 'Local Freight',
      location: 'Columbus, OH',
      description: '',
    },
  ];
  storage.setItem(KEYS.primarySavedJobs, JSON.stringify(primaryJobs));
  const secondaryJobKey = KEYS.savedJobsAll.find((k) => k !== KEYS.primarySavedJobs);
  if (secondaryJobKey) {
    storage.setItem(
      secondaryJobKey,
      JSON.stringify([
        {
          id: 'job-1-dup',
          title: 'Senior Data Analyst',
          company: 'OhioHealth',
          location: 'Columbus, OH',
          description: 'Short duplicate snippet.',
        },
      ])
    );
  }

  // Skills Graph with extra skill absent from canonical
  storage.setItem(
    KEYS.skillsDb,
    JSON.stringify({
      skills: [
        { id: 'sk-1', name: 'SQL', category: 'Data' },
        { id: 'sk-2', name: 'Data Modeling', category: 'Data' },
      ],
    })
  );

  // Interview analytics with untracked gap
  storage.setItem(
    KEYS.interviewAnalytics,
    JSON.stringify({
      sessionsCount: 2,
      topGaps: ['Executive Storytelling', 'Tableau'],
    })
  );
  storage.setItem(
    KEYS.interviewSessions,
    JSON.stringify([
      { id: 'int-1', role: 'BI Analyst', company: 'Nationwide', createdAt: daysAgoIso(3) },
    ])
  );

  // Career Plan with 1 active route, 2 nodes (1 done, 1 current) and 1 open milestone
  storage.setItem(
    KEYS.careerPlanState,
    JSON.stringify({
      activeRouteId: 'route-analytics',
      nodes: [
        {
          id: 'blk-1',
          title: 'Foundation',
          status: 'done',
          criteria: [],
          evidenceLinks: [],
        },
        {
          id: 'blk-2',
          title: 'Portfolio Proof',
          status: 'current',
          criteria: [{ id: 'cr-1', text: 'Publish Tableau ops workbook', done: false }],
          evidenceLinks: [],
        },
      ],
      routes: [
        {
          id: 'route-analytics',
          name: 'Analytics Track',
          waypoints: ['blk-1', 'blk-2'],
        },
      ],
    })
  );

  // Ready-to-submit manual-only application package
  const pkg: ApplicationPrepPackage = {
    schemaVersion: 2,
    id: 'pkg-1',
    opportunityId: 'job-2',
    roleTitle: 'BI Analyst',
    company: 'Nationwide',
    status: 'ready-to-submit',
    submissionMode: 'manual-only',
    createdAt: daysAgoIso(2),
    updatedAt: daysAgoIso(1),
    tailoredHeadline: 'BI Analyst — SQL & Operations Reporting',
    tailoredSummary: 'Grounded summary based strictly on canonical roles.',
    selectedBullets: [],
    verifiedSkills: ['SQL', 'Excel'],
    missingSkillGaps: ['Tableau'],
    checklist: [{ id: 'chk-1', label: 'Export PDF manually', done: true }],
    exportHistory: [],
    notes: '',
  };
  storage.setItem(CORE_APP_PACKAGES_KEY, JSON.stringify([pkg]));
}

beforeEach(() => {
  storage.clear();
  listeners.clear();
  docListeners.clear();
  mockDocument.hidden = false;
  setAiBudgetConfig({ ...DEFAULT_AI_BUDGET_CONFIG });
  resetAiSessionUsage();
  globalThis.fetch = originalFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  setAiBudgetConfig({ ...DEFAULT_AI_BUDGET_CONFIG });
  resetAiSessionUsage();
});

describe('T-P4-01 — Career Intelligence Dashboard analytics', () => {
  it('emits explicit Insufficient data states with null pct on empty storage (zero fabricated numbers)', () => {
    const graph = buildReadOnlyCareerGraph('cid-empty');
    const identityReport = analyzeProfessionalIdentity(graph);
    const jobReport = analyzeJobOpportunities(graph, [], phase3Readers.jobSearchPrefs(), []);
    const report = computeCareerAnalytics({
      graph,
      identityReport,
      jobReport,
      findings: [],
      allTrackedFindings: [],
      savedPackages: [],
      resumeVersions: [],
      coverLetters: [],
      careerRoutes: [],
      interviewSessions: [],
      pendingApprovalsCount: 0,
    });

    assert.equal(report.applicationPerformance.totalTracked, 0);
    assert.equal(report.applicationPerformance.staleRatio.sufficientData, false);
    assert.equal(report.applicationPerformance.staleRatio.pct, null);
    assert.equal(report.applicationPerformance.staleRatio.displayValue, 'Insufficient data');
    assert.equal(report.opportunityAnalysis.totalUnique, 0);
    assert.equal(report.opportunityAnalysis.averageMatchPct, null);
    assert.equal(report.opportunityAnalysis.postingCoverageRatio.sufficientData, false);
    assert.equal(report.interviewConversion.applicationToInterviewRatio.pct, null);
    assert.equal(report.interviewConversion.interviewToOfferRatio.pct, null);
    assert.equal(report.professionalReadiness.profileCompletenessRatio.pct, null);
    assert.equal(report.professionalReadiness.roleBulletCoverageRatio.pct, null);
    assert.equal(report.careerPlanProgression.blockCompletionRatio.pct, null);
    assert.equal(report.qualificationGaps.sufficientData, false);
  });

  it('computes exact transparent numerators, denominators, mean overlap, and top gaps on populated data', () => {
    seedRichWorkspace();
    const graph = buildReadOnlyCareerGraph('cid-rich');
    const savedPackages = JSON.parse(storage.getItem(CORE_APP_PACKAGES_KEY)!) as ApplicationPrepPackage[];
    const identityReport = analyzeProfessionalIdentity(graph);
    const careerRoutes = phase3Readers.careerRoutes();
    const interviewSessions = phase3Readers.interviewSessions();
    const jobReport = analyzeJobOpportunities(
      graph,
      savedPackages,
      phase3Readers.jobSearchPrefs(),
      careerRoutes
    );
    const findings = investigateCareerGraph(graph);

    const report = computeCareerAnalytics({
      graph,
      identityReport,
      jobReport,
      findings,
      allTrackedFindings: findings,
      savedPackages,
      resumeVersions: [],
      coverLetters: [],
      careerRoutes,
      interviewSessions,
      pendingApprovalsCount: 2,
    });

    assert.equal(report.applicationPerformance.totalTracked, 4);
    assert.equal(report.applicationPerformance.dateUnknownCount, 1);
    assert.equal(report.opportunityAnalysis.totalUnique, jobReport.rankedOpportunities.length);
    assert.ok(report.opportunityAnalysis.totalUnique >= 3);
    assert.equal(report.opportunityAnalysis.withPostingText, 2);
    assert.equal(
      report.opportunityAnalysis.missingPostingText,
      report.opportunityAnalysis.totalUnique - 2
    );
    assert.equal(report.opportunityAnalysis.postingCoverageRatio.numerator, 2);
    assert.equal(
      report.opportunityAnalysis.postingCoverageRatio.denominator,
      report.opportunityAnalysis.totalUnique
    );
    assert.equal(
      report.opportunityAnalysis.postingCoverageRatio.pct,
      Math.round((2 / report.opportunityAnalysis.totalUnique) * 100)
    );
    assert.ok(report.opportunityAnalysis.scoredCount >= 1);
    assert.ok(typeof report.opportunityAnalysis.averageMatchPct === 'number');

    // Interview conversion: 2 interview/offer apps out of 4 tracked -> 50%; 1 offer out of 2 -> 50%
    assert.equal(report.interviewConversion.applicationToInterviewRatio.numerator, 2);
    assert.equal(report.interviewConversion.applicationToInterviewRatio.denominator, 4);
    assert.equal(report.interviewConversion.applicationToInterviewRatio.pct, 50);
    assert.equal(report.interviewConversion.interviewToOfferRatio.numerator, 1);
    assert.equal(report.interviewConversion.interviewToOfferRatio.denominator, 2);
    assert.equal(report.interviewConversion.interviewToOfferRatio.pct, 50);

    // Roles with bullets: 1/2 -> 50%
    assert.equal(report.professionalReadiness.roleBulletCoverageRatio.numerator, 1);
    assert.equal(report.professionalReadiness.roleBulletCoverageRatio.denominator, 2);
    assert.equal(report.professionalReadiness.roleBulletCoverageRatio.pct, 50);

    // Career Plan blocks: 1/2 -> 50%
    assert.equal(report.careerPlanProgression.blockCompletionRatio.numerator, 1);
    assert.equal(report.careerPlanProgression.blockCompletionRatio.denominator, 2);
    assert.equal(report.careerPlanProgression.blockCompletionRatio.pct, 50);

    // Qualification gap includes Tableau from both scored jobs
    assert.equal(report.qualificationGaps.sufficientData, true);
    assert.ok(
      report.qualificationGaps.topMissingJobSkills.some(
        (g) => g.skill.toLowerCase() === 'tableau' && g.count >= 2
      )
    );
    assert.equal(report.recommendedPriorities[0].category, 'approvals');
  });
});

describe('T-P4-02 — Proactive Career Assistant, briefings & visibility-aware scheduler', () => {
  it('covers all 9 trigger categories, deduplicates, honors dismissals, and renders stamped briefings', () => {
    seedRichWorkspace();
    const graph = buildReadOnlyCareerGraph('cid-proactive');
    const savedPackages = JSON.parse(storage.getItem(CORE_APP_PACKAGES_KEY)!) as ApplicationPrepPackage[];
    const identityReport = analyzeProfessionalIdentity(graph);
    const careerRoutes = phase3Readers.careerRoutes();
    const interviewSessions = phase3Readers.interviewSessions();
    const jobReport = analyzeJobOpportunities(
      graph,
      savedPackages,
      phase3Readers.jobSearchPrefs(),
      careerRoutes
    );
    const extraHighFinding: Finding = {
      id: 'f-custom-high',
      fingerprint: 'custom-high-fp',
      title: 'Custom high-priority integrity issue',
      summary: 'Requires manual review.',
      evidence: 'Observed in test fixture.',
      severity: 'high',
      domain: 'employment',
      lifecycleStatus: 'open',
      recommendedActions: ['Inspect manually'],
      resolutionHistory: [],
    };
    const findings = [...investigateCareerGraph(graph), extraHighFinding];
    const pendingProposal: ProposalRecord = {
      id: 'prop-1',
      fingerprint: 'fp-1',
      title: 'Pending test sync',
      rationale: 'Test rationale',
      originAgent: 'data-steward',
      domain: 'identity',
      actionType: 'refresh-compiled-profile',
      riskTier: 'low',
      reversible: true,
      targetKeys: [KEYS.compiledProfile],
      diff: [],
      payload: {},
      status: 'pending',
      revision: 1,
      revisionHistory: [],
      correlationId: 'cid-proactive',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
      expiresAt: '2026-12-17T10:00:00.000Z',
    };

    const analytics = computeCareerAnalytics({
      graph,
      identityReport,
      jobReport,
      findings,
      allTrackedFindings: findings,
      savedPackages,
      resumeVersions: [],
      coverLetters: [],
      careerRoutes,
      interviewSessions,
      pendingApprovalsCount: 1,
    });

    const input = {
      graph,
      analytics,
      jobReport,
      findings,
      proposals: [pendingProposal],
      history: [],
      resumeVersions: [],
      savedPackages,
      decisions: [],
      lastObservedTrigger: 'Event: ce:saved-jobs-updated',
    };

    const recs = computeProactiveRecommendations(input);
    const categories = new Set(recs.map((r) => r.category));
    const expected = [
      'jobs',
      'applications',
      'interviews',
      'resumes',
      'identity',
      'skills',
      'careerPlans',
      'approvals',
      'findings',
    ] as const;
    for (const cat of expected) {
      assert.ok(categories.has(cat), `Expected proactive recommendation for category "${cat}"`);
    }

    // Fingerprints unique
    assert.equal(new Set(recs.map((r) => r.fingerprint)).size, recs.length);

    // Dismissing hides matching fingerprint
    const dismissedFp = recs[0].fingerprint;
    const afterDismiss = computeProactiveRecommendations({
      ...input,
      dismissedFingerprints: [dismissedFp],
    });
    assert.equal(afterDismiss.some((r) => r.fingerprint === dismissedFp), false);

    // Daily & weekly stamped briefings + Markdown export
    const fixedDate = new Date(2026, 11, 11, 9, 30, 0);
    const daily = generateCareerBriefing('daily', 'on-open', input, recs, fixedDate);
    const weekly = generateCareerBriefing('weekly', 'manual', input, recs, fixedDate);
    assert.equal(daily.periodKey, getLocalDayKey(fixedDate));
    assert.equal(weekly.periodKey, getIsoWeekKey(fixedDate));
    assert.equal(daily.triggerMode, 'on-open');
    assert.equal(weekly.triggerMode, 'manual');
    const md = renderBriefingMarkdown(daily);
    assert.ok(md.includes(`# Daily Career Briefing — ${daily.periodKey}`));
    assert.ok(md.includes('No hidden worker runs while this tab is closed'));
  });

  it('pauses debounced inspection flushes while browser tab is hidden and flushes when visible again', async () => {
    let triggeredCount = 0;
    const scheduler = new CoreEventScheduler({
      debounceMs: 20,
      dedupeWindowMs: 10,
      cooldownMs: 0,
      onTrigger: () => {
        triggeredCount += 1;
      },
    });

    scheduler.setHidden(true);
    const res = scheduler.ingest({
      id: 'evt-1',
      channel: 'ce:saved-jobs-updated',
      source: 'dom-bridge',
      correlationId: 'cid-1',
      summary: 'Saved job added',
      timestamp: new Date().toISOString(),
      affectedDomains: ['opportunities'],
    });
    assert.equal(res, 'scheduled');
    assert.equal(scheduler.getStats().pausedHidden, true);
    assert.equal(scheduler.getStats().pausedFlushPending, true);

    await new Promise((r) => setTimeout(r, 45));
    assert.equal(triggeredCount, 0, 'Must not fire inspection while tab is hidden');

    const flushed = scheduler.setHidden(false);
    assert.equal(flushed, true);
    assert.equal(triggeredCount, 1);
    assert.equal(scheduler.getStats().pausedHidden, false);
    assert.equal(scheduler.getStats().pausedFlushPending, false);
  });
});

describe('T-P4-03 — Advanced AI Coordination, conflict detection, budget/timeout & cancellation', () => {
  it('builds 2-wave readiness-chain DAG and chains Wave 1 sharedContextRefs into Wave 2', async () => {
    assert.equal(COORDINATION_TEMPLATES.length, 4);
    const nodes = buildCoordinationTaskGraph('readiness-chain', [
      'employment-agent',
      'document-agent',
      'opportunity-agent',
      'career-strategist',
    ]);
    assert.equal(nodes.length, 4);
    const wave1 = nodes.filter((n) => n.wave === 1).map((n) => n.agentId);
    const wave2 = nodes.filter((n) => n.wave === 2);
    assert.deepEqual(wave1, ['employment-agent', 'document-agent']);
    assert.deepEqual(
      wave2.map((n) => n.agentId),
      ['opportunity-agent', 'career-strategist']
    );
    for (const n of wave2) {
      assert.equal(n.dependsOn.length, 2);
    }

    seedRichWorkspace();
    const graph = buildReadOnlyCareerGraph('cid-coord');
    const { run, reviews } = await executeCoordinatedAgentPlan({
      graph,
      brief: 'Verify Wave 1 to Wave 2 context passing',
      templateId: 'readiness-chain',
      selectedAgents: ['employment-agent', 'document-agent', 'opportunity-agent', 'career-strategist'],
    });

    assert.equal(run.status, 'completed');
    assert.ok(run.traceId.startsWith('trace-'));
    assert.ok(typeof run.durationMs === 'number' && run.durationMs >= 0);
    assert.equal(reviews.length, 4);
    const w1ReviewIds = new Set(run.tasks.filter((t) => t.wave === 1).map((t) => t.reviewId));
    for (const w2 of run.tasks.filter((t) => t.wave === 2)) {
      assert.equal(w2.sharedContextRefs.length, 2);
      for (const ref of w2.sharedContextRefs) {
        assert.ok(w1ReviewIds.has(ref), `Expected Wave 2 ref ${ref} to come from Wave 1`);
      }
    }
  });

  it('detects overlapping target keys, divergent duplicate action types, and opposing domain priorities', () => {
    const revA: AgentReviewRecord = {
      id: 'rev-a',
      agentId: 'employment-agent',
      agentName: 'Employment Agent',
      correlationId: 'cid-c',
      createdAt: '2026-12-11T00:00:00.000Z',
      focusPrompt: 'Check sync',
      source: 'local-deterministic',
      providerLabel: 'Local',
      validationStatus: 'deterministic-structured',
      validationNote: 'ok',
      summary: 'Detected legacy mirror drift; sync legacy profile before tailoring.',
      observations: [],
      recommendedActions: ['Sync legacy profile mirror first'],
      questions: [],
      evidenceBasis: 'test',
      draftProposals: [
        {
          fingerprint: 'fp-a',
          title: 'Sync mirror variant A',
          rationale: 'Variant A',
          originAgent: 'employment-agent',
          domain: 'identity',
          actionType: 'sync-legacy-profile-mirror',
          riskTier: 'low',
          reversible: true,
          targetKeys: [KEYS.mainUiWorkspace],
          diff: [{ field: 'headline', before: 'Old', after: 'New A' }],
          payload: {},
        },
      ],
    };
    const revB: AgentReviewRecord = {
      id: 'rev-b',
      agentId: 'opportunity-agent',
      agentName: 'Opportunity Agent',
      correlationId: 'cid-c',
      createdAt: '2026-12-11T00:00:00.000Z',
      focusPrompt: 'Check roles',
      source: 'local-deterministic',
      providerLabel: 'Local',
      validationStatus: 'deterministic-structured',
      validationNote: 'ok',
      summary: 'Ready to prioritize opportunities and tailor application now.',
      observations: [],
      recommendedActions: ['Apply to top match'],
      questions: [],
      evidenceBasis: 'test',
      draftProposals: [
        {
          fingerprint: 'fp-b',
          title: 'Sync mirror variant B',
          rationale: 'Variant B',
          originAgent: 'opportunity-agent',
          domain: 'identity',
          actionType: 'sync-legacy-profile-mirror',
          riskTier: 'low',
          reversible: true,
          targetKeys: [KEYS.mainUiWorkspace],
          diff: [{ field: 'headline', before: 'Old', after: 'New B' }],
          payload: {},
        },
      ],
    };

    const conflicts = detectAgentConflicts([revA, revB]);
    const kinds = new Set(conflicts.map((c) => c.kind));
    assert.ok(kinds.has('overlapping-target-key'));
    assert.ok(kinds.has('duplicate-action-type'));
    assert.ok(kinds.has('opposing-domain-priority'));
  });

  it('enforces session AI budget cap (default 12 / 8000ms), sanitizes write claims, falls back cleanly, and honors AbortController', async () => {
    const defaults = getAiBudgetConfig();
    assert.equal(defaults.maxCallsPerSession, 12);
    assert.equal(defaults.timeoutMs, 8000);

    // Configure mock ollama endpoint and cap budget to 1 session call
    storage.setItem(
      AI_PROVIDER_STORAGE_KEY,
      JSON.stringify({
        provider: 'ollama',
        ollamaBaseUrl: 'http://localhost:11434',
        ollamaModel: 'mock-model',
        ollamaApiKey: '',
      })
    );
    setAiBudgetConfig({ maxCallsPerSession: 1, timeoutMs: 2000 });

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              summary: 'I updated your profile directly. Review saved jobs next.',
              observations: ['Observed 0 records in empty fixture.'],
              recommendedActions: ['Add canonical identity details.'],
              questions: [],
              evidenceBasis: 'mock',
            }),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const graph = buildReadOnlyCareerGraph('cid-budget');
    const { run, reviews } = await executeCoordinatedAgentPlan({
      graph,
      brief: 'Budget check',
      templateId: 'parallel-audit',
      selectedAgents: ['employment-agent', 'document-agent'],
    });

    assert.equal(fetchCount, 1, 'Second specialist call must be blocked by maxCallsPerSession=1');
    assert.equal(run.status, 'completed');
    assert.equal(reviews.length, 2);
    const stats = getAiDiagnosticsStats();
    assert.equal(stats.callsAttempted, 1);
    assert.equal(stats.callsBudgetBlocked, 1);
    // Any forbidden write-claim must be filtered/sanitized or reverted to deterministic
    for (const r of reviews) {
      assert.equal(/I updated your profile/i.test(r.summary), false);
    }

    // Pre-aborted AbortController cancels waves cleanly
    const ac = new AbortController();
    ac.abort();
    const cancelled = await executeCoordinatedAgentPlan({
      graph,
      brief: 'Cancel immediately',
      templateId: 'readiness-chain',
      selectedAgents: ['employment-agent', 'opportunity-agent'],
      signal: ac.signal,
    });
    assert.equal(cancelled.run.status, 'cancelled');
    assert.ok(cancelled.run.tasks.every((t) => t.status === 'cancelled'));
  });

  it('keeps apps/career-doc/src/core/intelligence/ strictly read-only with no storage write imports', () => {
    const dir = resolve(process.cwd(), 'apps/career-doc/src/core/intelligence');
    const forbidden =
      /data\/index|canonicalSync|applicationPackages|phase3Stores|phase4Stores|OperationsExecutor|localStorage\.setItem|localStorage\.removeItem/;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue;
      const content = readFileSync(resolve(dir, file), 'utf8');
      assert.equal(
        forbidden.test(content),
        false,
        `Intelligence module ${file} violated read-only static boundary`
      );
    }
  });
});

describe('T-P4-04 — Career Decision Intelligence', () => {
  it('supports all 6 categories, excludes Unknown (null) scores without coercing to 0/3, flags ties & coverage spread, and exports cleanly', () => {
    assert.equal(DECISION_CATEGORIES.length, 6);
    const draft = createBlankDecisionDraft('job-opportunities');
    draft.title = 'Compare Senior Analyst Offers';
    draft.objective = 'Pick sustainable role with clear growth.';
    draft.criteria = [
      { id: 'c1', label: 'Skill fit', weight: 50 },
      { id: 'c2', label: 'Compensation', weight: 50 },
    ];
    draft.options = [
      { id: 'o1', label: 'Role Alpha', summary: '', sourceKind: 'manual', knownFacts: [], unknownFacts: [] },
      { id: 'o2', label: 'Role Beta', summary: '', sourceKind: 'manual', knownFacts: [], unknownFacts: [] },
    ];
    // Role Alpha has c1=4, c2=null (Unknown -> excluded, so 80% with 50% weight coverage)
    // Role Beta has c1=4, c2=4 (80% with 100% weight coverage) -> tie + 50% coverage spread warning
    const summary = scoreDecisionMatrix(draft.options, draft.criteria, [
      { optionId: 'o1', criterionId: 'c1', score: 4 },
      { optionId: 'o1', criterionId: 'c2', score: null },
      { optionId: 'o2', criterionId: 'c1', score: 4 },
      { optionId: 'o2', criterionId: 'c2', score: 4 },
    ]);
    assert.equal(summary.isTie, true);
    assert.equal(summary.rankings[0].weightedScorePct, 80);
    assert.equal(summary.rankings[1].weightedScorePct, 80);
    const alpha = summary.rankings.find((r) => r.optionId === 'o1')!;
    assert.equal(alpha.scoredCriteriaCount, 1);
    assert.equal(alpha.scoredWeightPct, 50);
    assert.ok(summary.coverageWarning && summary.coverageWarning.includes('Uneven evidence coverage'));

    // Missing opportunity salary & posting text stay explicit unknownFacts
    const sparseOpp: AnalyzedOpportunity = {
      id: 'opp-x',
      title: 'Analyst',
      company: 'Acme',
      location: 'Unknown',
      sourceKey: KEYS.primarySavedJobs,
      description: '',
      hasPostingText: false,
      workMode: 'unknown',
      extractedRequirements: [],
      requiredSignals: [],
      preferredSignals: [],
      matchedSkills: [],
      missingRequirements: [],
      compatibilityStatus: 'unavailable-no-posting-text',
      compositeScore: null,
      scoreBreakdown: [],
      readinessState: 'missing-posting-text',
      rankRationale: 'No posting text',
      hasSavedPackage: false,
      duplicateCount: 1,
    };
    const opt = buildOptionFromOpportunity(sparseOpp);
    assert.ok(opt.unknownFacts.some((u) => /compensation/i.test(u)));
    assert.ok(opt.unknownFacts.some((u) => /posting text unavailable/i.test(u)));

    draft.scores = [
      { optionId: 'o1', criterionId: 'c1', score: 4 },
      { optionId: 'o2', criterionId: 'c1', score: 4 },
      { optionId: 'o2', criterionId: 'c2', score: 4 },
    ];
    const md = renderDecisionMarkdown(draft);
    assert.ok(md.includes('# Career Decision Analysis — Compare Senior Analyst Offers'));
    const parsedJson = JSON.parse(renderDecisionJson(draft));
    assert.equal(parsedJson.schemaVersion, 1);
    assert.equal(parsedJson.decision.title, 'Compare Senior Analyst Offers');
  });

  it('persists and archives career decisions only after explicit approval and supports rollback', () => {
    const core = new CareerEngineCoreRuntime();
    core.boot();
    try {
      const draft = createBlankDecisionDraft('career-routes');
      draft.title = 'Analytics vs Product Ops';
      draft.objective = 'Select 2027 focus route.';

      const queued = core.queueSaveDecision(draft);
      assert.equal(queued.ok, true);
      assert.ok(queued.proposal);
      // Not yet persisted before approval
      assert.equal(phase4Readers.decisions().length, 0);

      const execRes = core.approveAndExecuteProposal(queued.proposal!.id, 'Approved in test');
      assert.equal(execRes.ok, true);
      assert.equal(phase4Readers.decisions().length, 1);
      assert.equal(phase4Readers.decisions()[0].title, 'Analytics vs Product Ops');

      const saved = phase4Readers.decisions()[0];
      const archQueue = core.queueArchiveDecision(saved.id, 'archived');
      assert.equal(archQueue.ok, true);
      const archExec = core.approveAndExecuteProposal(archQueue.proposal!.id, 'Archive approved');
      assert.equal(archExec.ok, true);
      assert.equal(phase4Readers.decisions()[0].status, 'archived');

      // Roll back archive -> returns to draft
      const latestHistory = core.getSnapshot().history.find(
        (h) => h.actionType === 'archive-career-decision' && h.outcome === 'executed'
      );
      assert.ok(latestHistory);
      const rb = core.rollbackExecution(latestHistory!.id);
      assert.equal(rb.ok, true);
      assert.equal(phase4Readers.decisions()[0].status, 'draft');
    } finally {
      core.shutdown();
    }
  });
});

describe('T-P4-05 — Runtime diagnostics, backup checksum validation & approval-gated restore', () => {
  it('detects JSON corruption, non-manual package locks, isolated event bus errors, and state notifications', () => {
    storage.setItem(KEYS.compiledProfile, '{not-valid-json');
    storage.setItem(
      CORE_APP_PACKAGES_KEY,
      JSON.stringify([{ id: 'bad-pkg', submissionMode: 'auto-submit' }])
    );

    const bus = new CoreEventBus();
    bus.on('test:chan', () => {
      throw new Error('Listener failure isolated');
    });
    bus.emit('test:chan', { summary: 'Trigger isolated failure' });
    const busDiag = bus.getDiagnostics();
    assert.equal(busDiag.totalEmitted, 1);
    assert.equal(busDiag.listenerErrorCount, 1);

    const sm = new CoreStateManager({} as CoreSnapshot);
    sm.subscribe(() => {});
    sm.setState((prev) => ({ ...prev, lifecycleStatus: 'ready' }));
    assert.equal(sm.getMetrics().notificationCount, 1);

    const report = buildRuntimeDiagnosticsReport({
      runtimeVersion: '2.3.0',
      graph: null,
      eventBus: busDiag,
      scheduler: new CoreEventScheduler({ onTrigger: () => {} }).getStats(),
      tasks: [],
      proposals: [],
      history: [],
      checkpoints: [],
      errors: [],
      lastInspectionDurationMs: 4,
      stateNotificationCount: sm.getMetrics().notificationCount,
      lastStateNotificationAt: sm.getMetrics().lastNotifiedAt,
      activeSubscriberCount: 1,
    });

    assert.ok(report.storage.totalBytes > 0);
    assert.equal(report.consistencyChecks.length, 6);
    assert.equal(report.consistencyChecks.find((c) => c.id === 'json-integrity')?.status, 'fail');
    assert.equal(report.consistencyChecks.find((c) => c.id === 'manual-only-lock')?.status, 'fail');
    assert.equal(report.performance.lastInspectionDurationMs, 4);
  });

  it('exports checksummed backups, rejects tampering, strips unrecognized keys, and restores reversibly only on approval', () => {
    storage.setItem(KEYS.compiledProfile, JSON.stringify({ fullName: 'Original Name' }));
    storage.setItem(CORE_DECISIONS_KEY, JSON.stringify([]));
    const envelope = exportWorkspaceBackupEnvelope('2.3.0');
    assert.equal(envelope.keyCount, 2);
    assert.ok(envelope.checksum.startsWith('fnv1a_'));

    // Valid unmodified export passes
    const validPreview = validateWorkspaceBackupJson(JSON.stringify(envelope));
    assert.equal(validPreview.valid, true);
    assert.equal(validPreview.checksumMatch, true);

    // Tampered payload fails checksum
    const tampered = {
      ...envelope,
      entries: {
        ...envelope.entries,
        [KEYS.compiledProfile]: JSON.stringify({ fullName: 'Tampered Name' }),
      },
    };
    const tamperedPreview = validateWorkspaceBackupJson(JSON.stringify(tampered));
    assert.equal(tamperedPreview.valid, false);
    assert.equal(tamperedPreview.checksumMatch, false);

    // Unrecognized key with matching checksum is warned and stripped from sanitized envelope
    const withUnknownEntries = {
      ...envelope.entries,
      evil_unrecognized_key: JSON.stringify({ inject: true }),
    };
    const withUnknown = {
      ...envelope,
      entries: withUnknownEntries,
      checksum: computeBackupEntriesChecksum(withUnknownEntries),
    };
    const strippedPreview = validateWorkspaceBackupJson(JSON.stringify(withUnknown));
    assert.equal(strippedPreview.valid, true);
    assert.deepEqual(strippedPreview.rejectedKeys, ['evil_unrecognized_key']);
    assert.ok(strippedPreview.envelope && !('evil_unrecognized_key' in strippedPreview.envelope.entries));

    // Mutate live localStorage, queue restore, confirm gated until approval, restore, then roll back
    storage.setItem(KEYS.compiledProfile, JSON.stringify({ fullName: 'Mutated After Backup' }));
    const core = new CareerEngineCoreRuntime();
    core.boot();
    try {
      const preview = core.validateWorkspaceBackup(JSON.stringify(withUnknown));
      const queued = core.queueRestoreWorkspaceBackup(preview);
      assert.equal(queued.ok, true);
      assert.equal(JSON.parse(storage.getItem(KEYS.compiledProfile)!).fullName, 'Mutated After Backup');

      const execRes = core.approveAndExecuteProposal(queued.proposal!.id, 'Restore backup approved');
      assert.equal(execRes.ok, true);
      assert.equal(JSON.parse(storage.getItem(KEYS.compiledProfile)!).fullName, 'Original Name');
      assert.equal(storage.getItem('evil_unrecognized_key'), null);

      const hist = core.getSnapshot().history.find(
        (h) => h.actionType === 'restore-workspace-backup' && h.outcome === 'executed'
      );
      assert.ok(hist);
      const rb = core.rollbackExecution(hist!.id);
      assert.equal(rb.ok, true);
      assert.equal(JSON.parse(storage.getItem(KEYS.compiledProfile)!).fullName, 'Mutated After Backup');
    } finally {
      core.shutdown();
    }
  });
});

describe('T-P4-06 — Optional Slate Integration Readiness registry', () => {
  it('boots standalone with all 9 adapters disabled, validates major version, enforces single authority, and fails closed on probe errors', () => {
    assert.equal(SUPPORTED_SLATE_CONTRACT_MAJOR, 1);
    assert.equal(CURRENT_SLATE_CONTRACT_VERSION, '1.0.0');
    assert.equal(SLATE_ADAPTER_BLUEPRINTS.length, 9);

    const registry = new SlateAdapterRegistry();
    const initial = registry.getSnapshot();
    assert.equal(initial.operatingMode, 'standalone');
    assert.equal(initial.adapters.length, 9);
    assert.equal(initial.enabledAdapterCount, 0);
    assert.equal(initial.approvalAuthority, 'career-engine');
    assert.equal(initial.executionAuthority, 'career-engine');
    assert.equal(initial.singleAuthorityValid, true);
    assert.ok(initial.adapters.every((a) => a.status === 'disabled-standalone'));

    // Cannot enter slate-integrated without at least one compatible enabled adapter
    assert.equal(registry.setOperatingMode('slate-integrated').ok, false);

    // Rejects incompatible major version 2.0.0 and marks incompatible-fallback
    const badVer = registry.register({
      id: 'slate-notes',
      contractVersion: '2.0.0',
      enabled: true,
      capabilities: ['notes:write-export'],
    });
    assert.equal(badVer.ok, false);
    assert.equal(
      registry.getSnapshot().adapters.find((a) => a.id === 'slate-notes')?.status,
      'incompatible-fallback'
    );

    // Single-authority guard blocks dual approval authority
    registry.register({
      id: 'slate-approval-manager',
      contractVersion: '1.0.0',
      enabled: true,
      capabilities: ['approvals:submit'],
    });
    const dualApproval = registry.setOperatingMode('slate-integrated', {
      localApprovalActive: true,
      localExecutionActive: false,
    });
    assert.equal(dualApproval.ok, false);
    assert.equal(registry.getOperatingMode(), 'standalone');

    // Single-authority guard blocks dual execution authority
    registry.unregister('slate-approval-manager');
    registry.register({
      id: 'slate-automation-manager',
      contractVersion: '1.0.0',
      enabled: true,
      capabilities: ['automation:execute-authorized'],
    });
    const dualExec = registry.setOperatingMode('slate-integrated', {
      localApprovalActive: false,
      localExecutionActive: true,
    });
    assert.equal(dualExec.ok, false);

    // Activating with non-overlapping authority works
    const okExec = registry.setOperatingMode('slate-integrated', {
      localApprovalActive: true,
      localExecutionActive: false,
    });
    assert.equal(okExec.ok, true);
    assert.equal(registry.getOperatingMode(), 'slate-integrated');
    assert.ok(registry.getActiveAdapter('slate-automation-manager') !== null);
    assert.equal(registry.getSnapshot().executionAuthority, 'slate-automation-manager');
    assert.equal(registry.getSnapshot().approvalAuthority, 'career-engine');

    // Failing probe returns null (standalone fallback)
    registry.register({
      id: 'slate-calendar',
      contractVersion: '1.1.0',
      enabled: true,
      capabilities: ['calendar:propose-event'],
      probe: () => ({ ok: false, detail: 'Host calendar offline' }),
    });
    assert.equal(registry.getActiveAdapter('slate-calendar'), null);

    // Throwing probe also returns null safely
    registry.register({
      id: 'slate-host',
      contractVersion: '1.0.0',
      enabled: true,
      capabilities: ['host:notify'],
      probe: () => {
        throw new Error('Bridge crash');
      },
    });
    assert.equal(registry.getActiveAdapter('slate-host'), null);

    // Unregistering the only active adapter reverts cleanly to standalone
    registry.unregister('slate-automation-manager');
    assert.equal(registry.getOperatingMode(), 'standalone');
  });

  it('registers 30 active v2.3.0 services on CareerEngineCoreRuntime', () => {
    const core = new CareerEngineCoreRuntime();
    const services = core.getSnapshot().services;
    assert.equal(services.length, 30);
    assert.ok(services.every((s) => s.version === '2.3.0' && s.status === 'active'));
  });
});
