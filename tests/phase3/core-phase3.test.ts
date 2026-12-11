import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

import { CareerEngineCoreRuntime } from '../../apps/career-doc/src/core/core/lifecycle';
import { buildReadOnlyCareerGraph, phase3Readers } from '../../apps/career-doc/src/core/data';
import { applicationPackagesRepository, CORE_APP_PACKAGES_KEY } from '../../apps/career-doc/src/core/data/applicationPackages';
import { KEYS } from '../../apps/career-doc/src/core/data/storageKeys';
import { generateApplicationPrepPackage } from '../../apps/career-doc/src/core/intelligence/applicationPrep';
import { investigateCareerGraph } from '../../apps/career-doc/src/core/intelligence/dataSteward';
import { analyzeProfessionalIdentity } from '../../apps/career-doc/src/core/intelligence/identityIntelligence';
import {
  analyzeResumeQuality,
  buildResumeContentFromGraph,
  diffResumeVersions,
  renderInteractiveProfileHtml,
  renderResumeVersionMarkdown,
} from '../../apps/career-doc/src/core/intelligence/identityVersioning';
import {
  analyzeApplicationStatusIntelligence,
  buildManualJobImportRow,
  parseJsonJobImport,
  parsePastedJobPosting,
  splitRequiredAndPreferredSignals,
} from '../../apps/career-doc/src/core/intelligence/jobCommandCenter';
import { analyzeJobOpportunities } from '../../apps/career-doc/src/core/intelligence/jobIntelligence';
import { resolveWorkspaceLineage } from '../../apps/career-doc/src/core/intelligence/recordGraph';
import {
  buildSelectableCanonicalBullets,
  buildTailoredResumeContent,
  diffCoverLetterRevisions,
  generateTailoredSummaryDraft,
  renderApplicationPackageJson,
  renderCoverLetterMarkdown,
} from '../../apps/career-doc/src/core/intelligence/tailoringAndLetters';
import { validatePreconditions } from '../../apps/career-doc/src/core/operations/validation';
import {
  mapCoverLetterDraftToDocument,
  mapResumeContentToResumeDocument,
} from '../../apps/career-doc/src/core/shared/documentExportAdapter';
import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  DEFAULT_JOB_RANKING_WEIGHTS,
  type ApplicationPrepPackage,
  type CoverLetterRevision,
  type NormalizedApplicationRecord,
  type ProposalRecord,
} from '../../apps/career-doc/src/core/types';

function seedCanonicalFixture() {
  storage.setItem(
    KEYS.canonicalProfile,
    JSON.stringify({
      identity: {
        fullName: 'Jordan Ellis',
        headline: 'Operations & CAD Systems Specialist',
        location: 'Columbus, OH',
        email: 'jordan@example.com',
        phone: '614-555-0148',
        bio: 'Coordinate CAD production and process automation across multi-site facilities.',
      },
      skills: ['AutoCAD', 'SQL', 'Excel', 'Project Management'],
      workExperience: [
        {
          id: 'role-1',
          company: 'Buckeye Fabrication',
          title: 'CAD Coordinator',
          startDate: '2022-01',
          endDate: 'Present',
          bullets: [
            'Reduced drawing revision cycle time by 28% across 14 active projects using AutoCAD templates.',
            'Built SQL reporting queries to track 120 weekly fabrication orders in Excel.',
            'Responsible for filing weekly shop floor logs.',
          ],
        },
      ],
      updatedAt: '2026-10-01T12:00:00.000Z',
    })
  );

  storage.setItem(
    KEYS.careerDocWorkspace,
    JSON.stringify({
      activeResumeId: 'res-master',
      resumes: [
        {
          id: 'res-master',
          name: 'Master Resume',
          version: 1,
          isMaster: true,
          personal: {
            fullName: 'Jordan Ellis',
            title: 'Operations & CAD Systems Specialist',
            email: 'jordan@example.com',
            phone: '614-555-0148',
            location: 'Columbus, OH',
          },
          summary: { headline: 'Operations & CAD Systems Specialist', summary: 'Existing summary' },
          workExperience: [],
          skills: { technical: ['AutoCAD', 'SQL'], software: [], professional: [], industry: [] },
        },
      ],
      portfolio: [
        {
          id: 'port-1',
          title: 'Automated Sheet Index Utility',
          url: 'https://example.com/sheet-index',
          summary: 'Template library built for multi-site AutoCAD packages.',
        },
      ],
    })
  );

  storage.setItem(
    KEYS.careerPlanState,
    JSON.stringify({
      activeRouteId: 'route-ops',
      routes: [
        { id: 'route-ops', name: 'Operations Systems Track' },
        { id: 'route-bim', name: 'BIM / VDC Lead Track' },
      ],
    })
  );
}

beforeEach(() => {
  storage.clear();
  listeners.clear();
});

describe('Career Engine V2 — Phase 3 Native Workflows & Phase 2 Gap Closure', () => {
  it('T-P3-01: approval-gated canonical identity update verifies and rolls back cleanly', () => {
    seedCanonicalFixture();
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const queued = rt.queueUpdateCanonicalIdentity({
        headline: 'Senior Operations Systems Analyst',
        location: 'Dublin, OH',
      });
      assert.equal(queued.ok, true);
      assert.ok(queued.proposal);
      assert.equal(queued.proposal.status, 'pending');

      // Nothing mutated prior to explicit approval
      const beforeCanonical = JSON.parse(storage.getItem(KEYS.canonicalProfile)!);
      assert.equal(beforeCanonical.identity.headline, 'Operations & CAD Systems Specialist');

      const execRes = rt.approveAndExecuteProposal(queued.proposal.id, 'Approved identity update');
      assert.equal(execRes.ok, true);

      const afterCanonical = JSON.parse(storage.getItem(KEYS.canonicalProfile)!);
      assert.equal(afterCanonical.identity.headline, 'Senior Operations Systems Analyst');
      assert.equal(afterCanonical.identity.location, 'Dublin, OH');

      const historyEntry = rt
        .getSnapshot()
        .history.find((h) => h.proposalId === queued.proposal!.id && h.outcome === 'executed');
      assert.ok(historyEntry);
      assert.equal(historyEntry.verificationStatus, 'verified');

      const rb = rt.rollbackExecution(historyEntry.id);
      assert.equal(rb.ok, true);
      const restored = JSON.parse(storage.getItem(KEYS.canonicalProfile)!);
      assert.equal(restored.identity.headline, 'Operations & CAD Systems Specialist');
      assert.equal(restored.identity.location, 'Columbus, OH');
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-02: resume version history enforces approved immutability, diffs accurately, and restores non-destructively', () => {
    seedCanonicalFixture();
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const graph = buildReadOnlyCareerGraph('corr-v1');
      const baseContent = buildResumeContentFromGraph(graph);

      const q1 = rt.queueSaveResumeVersion({
        label: 'Baseline Ops Resume',
        sourceResumeId: 'res-master',
        sourceWorkspace: 'readiness-hub',
        targetRole: 'Operations Analyst',
        content: baseContent,
      });
      assert.equal(q1.ok, true);
      assert.equal(rt.approveAndExecuteProposal(q1.proposal!.id).ok, true);

      const v1 = phase3Readers.resumeVersions()[0];
      assert.ok(v1);
      assert.equal(v1.versionNumber, 1);
      assert.equal(v1.status, 'draft');
      assert.match(v1.checksum, /^fnv1a_[0-9a-f]{8}$/);

      // Approve & lock v1
      const qLock = rt.queueUpdateResumeVersionStatus(v1.id, 'approved');
      assert.equal(qLock.ok, true);
      assert.equal(rt.approveAndExecuteProposal(qLock.proposal!.id).ok, true);
      const locked = phase3Readers.resumeVersions().find((v) => v.id === v1.id)!;
      assert.equal(locked.status, 'approved');
      assert.ok(locked.approvedAt);

      // Block revert approved -> draft
      const revertAttempt = rt.queueUpdateResumeVersionStatus(v1.id, 'draft');
      assert.equal(revertAttempt.ok, false);

      // Block in-place overwrite of approved snapshot ID inside precondition validation
      const overwriteProposal = {
        id: 'prop-overwrite',
        actionType: 'save-resume-version',
        domain: 'resumes',
        payload: {
          versionInput: {
            id: v1.id,
            label: 'Tampered',
            targetRole: 'Tampered',
            content: baseContent,
          },
        },
        targetKeys: ['career_engine_core_resume_versions_v1'],
      } as unknown as ProposalRecord;
      const precheck = validatePreconditions(overwriteProposal, graph);
      assert.equal(precheck.ok, false);

      // Restore as new draft v2 with changed headline & skill + Career Doc draft copy
      const v2Content = {
        ...baseContent,
        headline: 'Lead CAD Operations Specialist',
        skills: [...baseContent.skills.filter((s) => s !== 'Project Management'), 'Power BI'],
      };
      const q2 = rt.queueSaveResumeVersion({
        label: 'Restored CAD Lead Draft',
        sourceResumeId: v1.id,
        sourceWorkspace: 'readiness-hub',
        targetRole: 'CAD Operations Lead',
        parentVersionId: v1.id,
        content: v2Content,
        alsoCreateCareerDocDraft: true,
      });
      assert.equal(q2.ok, true);
      assert.equal(rt.approveAndExecuteProposal(q2.proposal!.id).ok, true);

      const allVersions = phase3Readers.resumeVersions();
      assert.equal(allVersions.length, 2);
      const v1After = allVersions.find((v) => v.id === v1.id)!;
      const v2 = allVersions.find((v) => v.parentVersionId === v1.id)!;
      assert.equal(v1After.checksum, v1.checksum);
      assert.equal(v2.versionNumber, 2);
      assert.equal(v2.status, 'draft');

      const ws = JSON.parse(storage.getItem(KEYS.careerDocWorkspace)!);
      assert.equal(ws.resumes.length, 2);
      assert.match(ws.resumes[0].name, /Restored CAD Lead Draft \(Draft Copy\)/);

      const diff = diffResumeVersions(v1After, v2);
      assert.ok(diff.changedCount >= 1);
      assert.ok(diff.addedCount >= 1);
      assert.ok(diff.removedCount >= 1);

      // Markdown & printable HTML export helpers
      assert.match(renderResumeVersionMarkdown(v1After), /# Jordan Ellis/);
      assert.match(renderInteractiveProfileHtml(v1After.content, []), /<!doctype html>/i);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-03: evidence links upsert, fold into qualification mapping, and delete cleanly', () => {
    seedCanonicalFixture();
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const qSave = rt.queueSaveEvidenceLink({
        fromKind: 'skill',
        fromId: 'skill-pm',
        fromLabel: 'Project Management',
        toKind: 'portfolio',
        toId: 'port-1',
        toLabel: 'Automated Sheet Index Utility',
        toRef: 'https://example.com/sheet-index',
        note: 'Led rollout across 14 projects',
      });
      assert.equal(qSave.ok, true);
      assert.equal(rt.approveAndExecuteProposal(qSave.proposal!.id).ok, true);

      const links = phase3Readers.evidenceLinks();
      assert.equal(links.length, 1);

      const graph = buildReadOnlyCareerGraph('corr-ev');
      const report = analyzeProfessionalIdentity(graph, { evidenceLinks: links, snapshotCount: 1 });
      const pmRow = report.qualificationMapping.find((q) => q.skillName === 'Project Management');
      assert.ok(pmRow);
      assert.equal(pmRow.evidencedInResumeOrPortfolio, true);
      assert.ok(pmRow.evidenceMatches.length >= 1);
      assert.equal(report.evidenceLinkCount, 1);
      assert.equal(report.snapshotCount, 1);

      const qRemove = rt.queueRemoveEvidenceLink(links[0].id);
      assert.equal(qRemove.ok, true);
      assert.equal(rt.approveAndExecuteProposal(qRemove.proposal!.id).ok, true);
      assert.equal(phase3Readers.evidenceLinks().length, 0);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-04: resume quality analysis counts action verbs, metrics, evidence, and target keywords', () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([
        {
          id: 'job-q1',
          title: 'Operations Analyst',
          company: 'Midwest Logistics',
          location: 'Columbus, OH',
          description:
            'Seeking an Operations Analyst skilled in SQL, Excel, Python, and Tableau to coordinate daily reporting.',
        },
      ])
    );
    const graph = buildReadOnlyCareerGraph('corr-rq');
    const jobReport = analyzeJobOpportunities(graph);
    const target = jobReport.rankedOpportunities[0];
    const quality = analyzeResumeQuality(graph, [], [], 3, target);

    assert.equal(quality.totalBullets, 3);
    assert.equal(quality.actionVerbBullets, 2); // Reduced, Built (Responsible for is passive)
    assert.equal(quality.quantifiedBullets, 2); // 28% / 14 active projects; 120 weekly
    assert.equal(quality.evidencedSkills, 3);
    assert.equal(quality.totalChecks, 7);
    assert.ok(quality.issues.some((i) => i.category === 'action-verbs'));
    assert.ok(quality.targetOpportunityLabel?.includes('Operations Analyst'));
  });

  it('T-P3-05: job import validates manual/pasted/JSON rows, preserves unknown fields, enforces 50-row cap, and imports via approval', () => {
    seedCanonicalFixture();
    const badManual = buildManualJobImportRow({ title: 'Analyst', company: '' });
    assert.ok(badManual.error);
    const badUrl = buildManualJobImportRow({
      title: 'Analyst',
      company: 'Acme',
      url: 'javascript:alert(1)',
    });
    assert.ok(badUrl.error);
    const okManual = buildManualJobImportRow({ title: 'Systems Coordinator', company: 'Scioto Group' });
    assert.ok(okManual.row);
    assert.equal(okManual.row.location, 'Unknown');
    assert.ok(okManual.row.unknownFields.includes('Posting text'));

    const pasted = parsePastedJobPosting(
      [
        'Title: Operations Systems Analyst',
        'Company: Heartland Energy',
        'Location: Columbus, OH (Hybrid)',
        'Compensation: $78,000 - $92,000/yr',
        'Apply URL: https://example.com/jobs/42',
        'Required: Strong SQL and Excel reporting experience with project management coordination.',
      ].join('\n')
    );
    assert.equal(pasted.title, 'Operations Systems Analyst');
    assert.equal(pasted.company, 'Heartland Energy');
    assert.equal(pasted.workMode, 'hybrid');
    assert.equal(pasted.salaryText, '$78,000 - $92,000/yr');

    const jsonRes = parseJsonJobImport(
      JSON.stringify([
        { title: 'CAD Specialist', company: 'Northstar', location: 'Remote' },
        { title: 'Missing Company Row' },
      ])
    );
    assert.equal(jsonRes.validRows.length, 1);
    assert.equal(jsonRes.validRows[0].workMode, 'remote');
    assert.equal(jsonRes.errors.length, 1);

    // >50 rows rejected in parser AND in precondition validator
    const oversized = Array.from({ length: 51 }, (_, i) => ({
      title: `Role ${i}`,
      company: `Company ${i}`,
    }));
    const oversizedJson = parseJsonJobImport(JSON.stringify(oversized));
    assert.equal(oversizedJson.validRows.length, 0);
    assert.ok(oversizedJson.errors[0].includes('50'));

    const graph = buildReadOnlyCareerGraph('corr-imp');
    const preOversized = validatePreconditions(
      {
        id: 'prop-big',
        actionType: 'import-job-opportunities',
        domain: 'opportunities',
        payload: { rows: oversized },
        targetKeys: [KEYS.primarySavedJobs],
      } as unknown as ProposalRecord,
      graph
    );
    assert.equal(preOversized.ok, false);

    // Approval-gated import persists to primary saved jobs store
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const q = rt.queueImportJobs([pasted, okManual.row]);
      assert.equal(q.ok, true);
      assert.equal(storage.getItem(KEYS.primarySavedJobs), null);
      assert.equal(rt.approveAndExecuteProposal(q.proposal!.id).ok, true);
      const saved = JSON.parse(storage.getItem(KEYS.primarySavedJobs)!);
      assert.equal(saved.length, 2);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-06: blank postings remain unavailable-no-posting-text with 0 skill points, and ranking weights re-score deterministically', () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([
        {
          id: 'job-blank',
          title: 'Mystery Coordinator',
          company: 'Blank Corp',
          location: 'Columbus, OH',
          description: '',
        },
        {
          id: 'job-rich',
          title: 'CAD & SQL Analyst',
          company: 'Metro Engineering',
          location: 'Denver, CO',
          description:
            'Required qualifications: AutoCAD, SQL, and Excel automation. Preferred qualifications: Python scripting and Tableau dashboards.',
        },
      ])
    );

    const graph = buildReadOnlyCareerGraph('corr-rank');
    const defaultReport = analyzeJobOpportunities(graph);
    const blank = defaultReport.rankedOpportunities.find((o) => o.id === 'job-blank')!;
    const rich = defaultReport.rankedOpportunities.find((o) => o.id === 'job-rich')!;

    assert.equal(blank.compatibilityStatus, 'unavailable-no-posting-text');
    assert.equal(blank.compatibilityBreakdown.find((f) => f.key === 'skillOverlap')?.earned, 0);
    assert.equal(blank.extractedRequirements.length, 0);

    assert.equal(rich.compatibilityStatus, 'scored');
    assert.ok((rich.compatibilityBreakdown.find((f) => f.key === 'skillOverlap')?.earned ?? 0) > 0);

    const split = splitRequiredAndPreferredSignals(
      'Required qualifications: AutoCAD and SQL. Preferred qualifications: Python and Tableau.',
      ['AutoCAD', 'SQL', 'Python', 'Tableau']
    );
    assert.deepEqual(split.requiredSignals, ['AutoCAD', 'SQL']);
    assert.deepEqual(split.preferredSignals, ['Python', 'Tableau']);

    // Re-weight heavily toward location match vs skill overlap
    const locationHeavyReport = analyzeJobOpportunities(graph, [], {
      schemaVersion: 1,
      weights: {
        ...DEFAULT_JOB_RANKING_WEIGHTS,
        skillOverlap: 5,
        evidenceDepth: 0,
        locationMatch: 90,
        careerRoute: 5,
        interviewActivity: 0,
        packageProgress: 0,
      },
      thresholds: DEFAULT_FOLLOW_UP_THRESHOLDS,
      updatedAt: '2026-10-15T00:00:00.000Z',
    });
    const blankLocHeavy = locationHeavyReport.rankedOpportunities.find((o) => o.id === 'job-blank')!;
    const richLocHeavy = locationHeavyReport.rankedOpportunities.find((o) => o.id === 'job-rich')!;
    assert.ok(blankLocHeavy.rankScore > richLocHeavy.rankScore);
  });

  it('T-P3-07: application status intelligence classifies buckets accurately without fabricating unknown dates', () => {
    const now = Date.parse('2026-10-20T12:00:00.000Z');
    const apps: NormalizedApplicationRecord[] = [
      {
        id: 'app-overdue',
        company: 'Alpha',
        role: 'Analyst',
        status: 'Applied',
        source: 'applications-rail',
        appliedAt: '2026-10-01T12:00:00.000Z', // 19d
        updatedAt: null,
        hasInterviewSession: false,
      },
      {
        id: 'app-due',
        company: 'Beta',
        role: 'Coordinator',
        status: 'Applied',
        source: 'applications-rail',
        appliedAt: '2026-10-11T12:00:00.000Z', // 9d
        updatedAt: null,
        hasInterviewSession: false,
      },
      {
        id: 'app-interview',
        company: 'Gamma',
        role: 'Lead',
        status: 'Interviewing',
        source: 'applications-rail',
        appliedAt: '2026-10-05T12:00:00.000Z',
        updatedAt: '2026-10-16T12:00:00.000Z',
        interviewAt: '2026-10-16T12:00:00.000Z', // 4d >= 3d post-interview
        hasInterviewSession: true,
      },
      {
        id: 'app-nodate',
        company: 'Delta',
        role: 'Specialist',
        status: 'Applied',
        source: 'applications-rail',
        appliedAt: null,
        updatedAt: null,
        hasInterviewSession: false,
      },
      {
        id: 'app-active',
        company: 'Epsilon',
        role: 'Planner',
        status: 'Applied',
        source: 'applications-rail',
        appliedAt: '2026-10-18T12:00:00.000Z', // 2d
        updatedAt: null,
        hasInterviewSession: false,
      },
      {
        id: 'app-closed',
        company: 'Zeta',
        role: 'Manager',
        status: 'Rejected',
        source: 'applications-rail',
        appliedAt: '2026-09-01T12:00:00.000Z',
        updatedAt: null,
        hasInterviewSession: false,
      },
    ];

    const res = analyzeApplicationStatusIntelligence(apps, null, [], now);
    assert.equal(res.overdueCount, 1);
    assert.equal(res.dueSoonCount, 2); // Beta (9d) + Gamma (4d post-interview)
    assert.equal(res.dateUnknownCount, 1);
    assert.equal(res.activeCount, 1);
    assert.equal(res.closedCount, 1);
    const noDateItem = res.items.find((i) => i.applicationId === 'app-nodate')!;
    assert.equal(noDateItem.referenceDate, null);
    assert.equal(noDateItem.daysSinceActivity, null);
    const interviewItem = res.items.find((i) => i.applicationId === 'app-interview')!;
    assert.match(interviewItem.manualDraftTemplate, /interview/i);

    // Custom threshold shifts Beta (9d) to active when initialFollowUpDays = 12
    const custom = analyzeApplicationStatusIntelligence(
      apps,
      {
        schemaVersion: 1,
        weights: DEFAULT_JOB_RANKING_WEIGHTS,
        thresholds: { initialFollowUpDays: 12, overdueFollowUpDays: 25, postInterviewDays: 5 },
        updatedAt: '2026-10-20T00:00:00.000Z',
      },
      [],
      now
    );
    assert.equal(custom.items.find((i) => i.applicationId === 'app-due')!.bucket, 'active');
    assert.equal(custom.items.find((i) => i.applicationId === 'app-overdue')!.bucket, 'due-soon');
  });

  it('T-P3-08: approval-gated opportunity enrichment validates min length and career route assignment persists', () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([{ id: 'job-e1', title: 'BIM Analyst', company: 'Civic Build', description: '' }])
    );
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const tooShort = rt.queueEnrichOpportunity({
        opportunityId: 'job-e1',
        title: 'BIM Analyst',
        company: 'Civic Build',
        description: 'Too short',
      });
      assert.equal(tooShort.ok, false);

      const qEnrich = rt.queueEnrichOpportunity({
        opportunityId: 'job-e1',
        title: 'BIM Analyst',
        company: 'Civic Build',
        description: 'Full posting text: AutoCAD coordination, SQL metrics, Hybrid in Columbus, OH. $80,000/yr.',
      });
      assert.equal(qEnrich.ok, true);
      assert.equal(rt.approveAndExecuteProposal(qEnrich.proposal!.id).ok, true);
      const saved = JSON.parse(storage.getItem(KEYS.primarySavedJobs)!);
      assert.ok(saved[0].description.includes('AutoCAD coordination'));

      const qRoute = rt.queueAssignCareerRoute({
        jobId: 'job-e1',
        title: 'BIM Analyst',
        company: 'Civic Build',
        routeId: 'route-bim',
        routeName: 'BIM / VDC Lead Track',
      });
      assert.equal(qRoute.ok, true);
      assert.equal(rt.approveAndExecuteProposal(qRoute.proposal!.id).ok, true);
      const routeMap = JSON.parse(storage.getItem(KEYS.careerPlanJobRoutes)!);
      assert.deepEqual(routeMap['job-e1'].routeIds, ['route-bim']);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-09: tailored resume preserves checked bullets verbatim, strips unverified skills, and drafts deterministic summary fallback', async () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([
        {
          id: 'job-t1',
          title: 'Data Operations Analyst',
          company: 'Cardinal Health',
          description: 'Required: SQL, Excel, AutoCAD, and Kubernetes production experience.',
        },
      ])
    );
    const graph = buildReadOnlyCareerGraph('corr-tailor');
    const opp = analyzeJobOpportunities(graph).rankedOpportunities[0];
    const bullets = buildSelectableCanonicalBullets(graph, opp);
    assert.equal(bullets.length, 3);
    const chosen = [bullets[0].bulletId, bullets[1].bulletId];

    const tailored = buildTailoredResumeContent({
      graph,
      selectedBulletIds: chosen,
      selectedSkills: ['SQL', 'Excel', 'Kubernetes', 'FabricatedCertXYZ'],
      tailoredHeadline: 'Data Operations Specialist',
      tailoredSummary: 'Focused verified summary.',
    });

    assert.deepEqual(tailored.skills, ['SQL', 'Excel']);
    assert.equal(tailored.roles.length, 1);
    assert.deepEqual(tailored.roles[0].bullets, [bullets[0].bullet, bullets[1].bullet]);

    const summaryDraft = await generateTailoredSummaryDraft({
      graph,
      opportunity: opp,
      selectedBullets: bullets.slice(0, 2),
      selectedSkills: tailored.skills,
    });
    assert.equal(summaryDraft.source, 'local-deterministic');
    assert.ok(summaryDraft.summary.includes('Cardinal Health'));
    assert.equal(summaryDraft.summary.includes('Kubernetes'), false);
  });

  it('T-P3-10: cover letters append immutable revisions and diff section changes', () => {
    seedCanonicalFixture();
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const rev1: Omit<CoverLetterRevision, 'revision' | 'createdAt'> = {
        tone: 'direct',
        greeting: 'Dear Hiring Team at Acme,',
        opening: 'Original direct opening paragraph.',
        bodyParagraphs: ['Reduced drawing revision cycle time by 28%.'],
        closing: 'Thank you for your time.',
        signOff: 'Sincerely,',
        signatureName: 'Jordan Ellis',
        rationale: 'Initial revision',
        citedBulletIds: ['blt-1'],
        source: 'local-deterministic',
        providerLabel: 'Deterministic local template',
      };
      const q1 = rt.queueSaveCoverLetter({
        title: 'Acme Cover Letter',
        company: 'Acme',
        roleTitle: 'CAD Coordinator',
        revision: rev1,
      });
      assert.equal(rt.approveAndExecuteProposal(q1.proposal!.id).ok, true);
      const saved1 = phase3Readers.coverLetters()[0];
      assert.equal(saved1.revisions.length, 1);
      assert.equal(saved1.activeRevision, 1);

      const q2 = rt.queueSaveCoverLetter({
        id: saved1.id,
        title: 'Acme Cover Letter',
        company: 'Acme',
        roleTitle: 'CAD Coordinator',
        status: 'reviewed',
        revision: {
          ...rev1,
          tone: 'analytical',
          opening: 'Updated analytical opening paragraph citing SQL throughput.',
        },
      });
      assert.equal(rt.approveAndExecuteProposal(q2.proposal!.id).ok, true);
      const saved2 = phase3Readers.coverLetters().find((c) => c.id === saved1.id)!;
      assert.equal(saved2.revisions.length, 2);
      assert.equal(saved2.activeRevision, 2);

      const r1 = saved2.revisions.find((r) => r.revision === 1)!;
      const r2 = saved2.revisions.find((r) => r.revision === 2)!;
      assert.equal(r1.opening, 'Original direct opening paragraph.');

      const diff = diffCoverLetterRevisions(r1, r2);
      assert.ok(diff.entries.some((e) => e.section === 'Tone'));
      assert.ok(diff.entries.some((e) => e.section === 'Opening'));
      assert.match(renderCoverLetterMarkdown(saved2, r2), /Manual-only/);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-11: manual-only v2 application packages enforce manual-only lock, serialize JSON, and map export adapters', async () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([
        {
          id: 'job-1',
          title: 'Systems Coordinator',
          company: 'OhioHealth',
          location: 'Columbus, OH',
          description: 'Required: SQL, Excel, and HL7 integration experience.',
        },
      ])
    );
    const graph = buildReadOnlyCareerGraph('corr-pkg');
    const opp = analyzeJobOpportunities(graph).rankedOpportunities[0];
    const basePkg = await generateApplicationPrepPackage({ opportunity: opp, graph });
    const pkg: ApplicationPrepPackage = {
      ...basePkg,
      schemaVersion: 2,
      submissionMode: 'manual-only',
      status: 'ready-to-submit',
      exportHistory: [{ format: 'pdf', exportedAt: '2026-10-15T12:10:00.000Z', label: 'Package PDF' }],
      manualSubmittedAt: null,
    };

    // Defense-in-depth lock blocks non-manual-only in both repository & precondition validator
    const badPkg = { ...pkg, submissionMode: 'auto-submit' } as unknown as ApplicationPrepPackage;
    assert.throws(() => applicationPackagesRepository.upsert(badPkg), /manual-only/i);
    const badCheck = validatePreconditions(
      {
        id: 'prop-bad-pkg',
        actionType: 'save-application-package',
        domain: 'applications',
        payload: { package: badPkg },
        targetKeys: [CORE_APP_PACKAGES_KEY],
      } as unknown as ProposalRecord,
      graph
    );
    assert.equal(badCheck.ok, false);

    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const q = rt.queueSaveApplicationPackage(pkg);
      assert.equal(q.ok, true);
      assert.equal(rt.approveAndExecuteProposal(q.proposal!.id).ok, true);
      const stored = applicationPackagesRepository.list().find((p) => p.id === pkg.id)!;
      assert.equal(stored.schemaVersion, 2);
      assert.equal(stored.submissionMode, 'manual-only');
      assert.equal(stored.status, 'ready-to-submit');
      assert.equal(stored.exportHistory?.length, 1);

      const parsedJson = JSON.parse(renderApplicationPackageJson({ pkg: stored }));
      assert.equal(parsedJson.schemaVersion, 2);
      assert.equal(parsedJson.submissionMode, 'manual-only');

      const resumeDoc = mapResumeContentToResumeDocument(buildResumeContentFromGraph(graph), {
        name: 'Adapter Resume',
      });
      assert.equal(resumeDoc.personal.fullName, 'Jordan Ellis');
      assert.equal(resumeDoc.workExperience.length, 1);

      const letterDoc = mapCoverLetterDraftToDocument({
        company: 'OhioHealth',
        roleTitle: 'Systems Coordinator',
        applicant: { fullName: 'Jordan Ellis', email: 'jordan@example.com', phone: '614-555-0148', location: 'Columbus, OH' },
        revision: {
          revision: 1,
          createdAt: '2026-10-15T12:00:00.000Z',
          tone: 'direct',
          greeting: 'Dear Hiring Team,',
          opening: 'Opening line.',
          bodyParagraphs: ['Body line.'],
          closing: 'Closing line.',
          signOff: 'Sincerely,',
          signatureName: 'Jordan Ellis',
          rationale: 'Test',
          citedBulletIds: [],
          source: 'local-deterministic',
          providerLabel: 'Local',
        },
      });
      assert.equal(letterDoc.employer.companyName, 'OhioHealth');
      assert.equal(letterDoc.content.paragraphs.length, 3);
    } finally {
      rt.shutdown();
    }
  });

  it('T-P3-12: 8-node workspace lineage, read-only Phase 3 findings, and host shell itemId patch', () => {
    seedCanonicalFixture();
    storage.setItem(
      KEYS.primarySavedJobs,
      JSON.stringify([
        { id: 'job-L1', title: 'Systems Analyst', company: 'Nationwide', location: 'Columbus, OH', description: '' },
      ])
    );
    storage.setItem(
      KEYS.interviewSessions,
      JSON.stringify({
        sessions: [{ id: 'int-1', company: 'Nationwide', position: 'Systems Analyst', updatedAt: '2026-10-15T00:00:00.000Z' }],
      })
    );
    storage.setItem(
      KEYS.mainUiWorkspace,
      JSON.stringify({
        applications: [
          {
            id: 'app-L1',
            company: 'Nationwide',
            role: 'Systems Analyst',
            status: 'Applied',
            appliedDate: '2026-09-15',
          },
        ],
      })
    );

    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const qLink = rt.queueSaveRecordLink({
        fromType: 'opportunity',
        fromId: 'job-L1',
        fromLabel: 'Systems Analyst @ Nationwide',
        toType: 'career-route',
        toId: 'route-ops',
        toLabel: 'Operations Systems Track',
      });
      assert.equal(rt.approveAndExecuteProposal(qLink.proposal!.id).ok, true);
      const links = phase3Readers.recordLinks();
      assert.equal(links.length, 1);

      const graph = buildReadOnlyCareerGraph('corr-lin');
      const routes = phase3Readers.careerRoutes();
      const jobReport = analyzeJobOpportunities(graph, [], phase3Readers.jobSearchPrefs(), routes);
      const chain = resolveWorkspaceLineage(
        { type: 'opportunity', id: 'job-L1' },
        {
          opportunities: jobReport.rankedOpportunities,
          applications: graph.applications.items,
          resumeVersions: [],
          coverLetters: [],
          packages: [],
          interviews: phase3Readers.interviewSessions(),
          routes,
          links,
        }
      );
      assert.equal(chain.totalSlots, 8);
      assert.equal(chain.slots.find((s) => s.entityType === 'career-route')!.origin, 'user-approved');
      assert.equal(chain.slots.find((s) => s.entityType === 'interview')!.origin, 'detected-match');

      // Remove explicit link
      const qUnlink = rt.queueRemoveRecordLink(links[0].id);
      assert.equal(rt.approveAndExecuteProposal(qUnlink.proposal!.id).ok, true);
      assert.equal(phase3Readers.recordLinks().length, 0);

      // Phase 3 Data Steward findings emitted read-only
      const readyPkg: ApplicationPrepPackage = {
        schemaVersion: 2,
        id: 'pkg-r1',
        opportunityId: 'job-L1',
        company: 'Nationwide',
        roleTitle: 'Systems Analyst',
        location: 'Columbus, OH',
        submissionMode: 'manual-only',
        status: 'ready-to-submit',
        createdAt: '2026-10-15T00:00:00.000Z',
        updatedAt: '2026-10-15T00:00:00.000Z',
        sourceResumeId: 'res-master',
        sourceResumeName: 'Master',
        matchedRequirements: [],
        missingRequirements: [],
        resumeHighlights: [],
        tailoringSuggestions: [],
        coverLetterDraft: '',
        checklist: [],
        providerSource: 'local-deterministic',
        providerLabel: 'Local',
      };
      const findings = investigateCareerGraph(graph, {
        jobReport,
        resumeVersions: [],
        savedPackages: [readyPkg],
      });
      const titles = findings.map((f) => `${f.fingerprint} ${f.title}`).join(' | ');
      assert.match(titles, /follow-up|overdue/i);
      assert.match(titles, /posting text|missing/i);
      assert.match(titles, /ready-to-submit|manual/i);
      assert.match(titles, /baseline|snapshot/i);

      // Verify pre-bundled shell deep-link forwarding anchors exist
      const shellBundle = readFileSync(
        resolve(process.cwd(), 'public/apps/career-engine/assets/index-4_vyJXAF.js'),
        'utf8'
      );
      assert.ok(shellBundle.includes('ceOpenDataSteward=(view,itemId)=>'));
      assert.ok(shellBundle.includes('ce:open-data-steward'));
      assert.ok(shellBundle.includes('e.origin!==window.location.origin'));
      assert.ok(shellBundle.includes('removeEventListener("message",onMsg)'));
    } finally {
      rt.shutdown();
    }
  });

  it('T-P2-06C: bounded multi-step scoped task plan halts mid-plan on failing precondition and retains rollback checkpoint', () => {
    seedCanonicalFixture();
    // Introduce legacy drift so step 1 precondition passes
    storage.setItem(
      KEYS.mainUiWorkspace,
      JSON.stringify({
        profile: { fullName: 'Old Name', title: 'Old Title', workExperience: [] },
      })
    );
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      const plan = rt.submitProposalDraft({
        fingerprint: 'test-scoped-halt',
        title: 'Two-step scoped plan with failing second step',
        rationale: 'Verifies fail-closed mid-plan halting and checkpoint retention.',
        originAgent: 'career-strategist',
        domain: 'identity',
        actionType: 'execute-task-plan',
        riskTier: 'medium',
        reversible: true,
        targetKeys: [KEYS.compiledProfile, 'career_engine_core_resume_versions_v1'],
        diff: [{ field: 'Steps', before: 'Pending', after: '2 bounded steps' }],
        payload: {},
        scopedSteps: [
          {
            stepId: 's1',
            title: 'Refresh compiled profile',
            actionType: 'refresh-compiled-profile',
            domain: 'identity',
            targetKeys: [KEYS.compiledProfile],
            payload: {},
          },
          {
            stepId: 's2',
            title: 'Invalid empty posting enrichment',
            actionType: 'enrich-opportunity-posting',
            domain: 'opportunities',
            targetKeys: [KEYS.primarySavedJobs],
            payload: { enrichment: { opportunityId: 'x', title: 'X', company: 'Y', description: 'short' } },
          },
        ],
      });
      assert.equal(plan.ok, true);
      assert.ok(plan.proposal);

      const res = rt.approveAndExecuteProposal(plan.proposal.id, 'Run bounded test');
      assert.equal(res.ok, false);

      const historyEntry = rt.getSnapshot().history.find((h) => h.proposalId === plan.proposal!.id);
      assert.ok(historyEntry);
      assert.equal(historyEntry.outcome, 'failed');
      assert.ok(historyEntry.stepResults && historyEntry.stepResults.length === 2);
      assert.equal(historyEntry.stepResults[0].ok, true);
      assert.equal(historyEntry.stepResults[1].ok, false);
      assert.ok(historyEntry.rollbackSnapshot);
      assert.ok(
        rt
          .getSnapshot()
          .checkpoints.some((c) => c.proposalId === plan.proposal!.id && c.status === 'interrupted')
      );
    } finally {
      rt.shutdown();
    }
  });

  it('T-P2-11: retryTask on a failed write task reopens its linked proposal as pending rev+1 without bypassing approval', () => {
    seedCanonicalFixture();
    const rt = new CareerEngineCoreRuntime();
    rt.boot();
    try {
      // Queue a proposal whose precondition will fail (enrichment < 20 chars submitted directly as draft)
      const q = rt.submitProposalDraft({
        fingerprint: 'test-retry-write-task',
        title: 'Enrich posting with invalid short text',
        rationale: 'Triggers failed write task to confirm retry reopens approval gate.',
        originAgent: 'opportunity-agent',
        domain: 'opportunities',
        actionType: 'enrich-opportunity-posting',
        riskTier: 'low',
        reversible: true,
        targetKeys: [KEYS.primarySavedJobs],
        diff: [{ field: 'Posting', before: 'Empty', after: 'short' }],
        payload: { enrichment: { opportunityId: 'x', title: 'X', company: 'Y', description: 'short' } },
      });
      assert.equal(q.ok, true);
      const propId = q.proposal!.id;
      const execRes = rt.approveAndExecuteProposal(propId);
      assert.equal(execRes.ok, false);

      const failedTask = rt
        .getSnapshot()
        .tasks.find((t) => t.proposalId === propId && t.status === 'failed');
      assert.ok(failedTask);

      const retryRes = rt.retryTask(failedTask.id);
      assert.equal(retryRes.ok, true);

      const reopenedProp = rt.getSnapshot().proposals.find((p) => p.id === propId)!;
      assert.equal(reopenedProp.status, 'pending');
      assert.equal(reopenedProp.revision, 2);

      const retriedTask = rt.getSnapshot().tasks.find((t) => t.id === failedTask.id)!;
      assert.equal(retriedTask.status, 'waiting-approval');
    } finally {
      rt.shutdown();
    }
  });
});
