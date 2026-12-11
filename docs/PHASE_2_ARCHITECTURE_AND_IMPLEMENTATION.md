# Career Engine V2 — Phase 2 Architecture & Implementation Reference

**Version:** 2.1.0 (Phase 2: Intelligence Activation & Native Workflow Preparation)  
**Scope:** Incremental extension of the Phase 1 five-layer Career Engine Core runtime and native Shadow DOM Data Steward workspace (`P2-01` through `P2-12`). All 25 shell tabs, Applications Rail, Career Doc, Interview Workspace, Career Plan, existing data authorities, and the shared AI completion bridge remain preserved.

---

## 1. Layered Runtime Architecture (24 Registered Services)

```text
Career Engine Shell (25 native tabs · Action Desk live summary indicator)
└── Career Engine Core V2.1 (window.__ceCore — apps/career-doc/src/core/)
    ├── CORE (8 services)
    │   ├── core.lifecycle        Boot, DOM/storage bridge, startup recovery, 60s tab-lifetime expiry sweep
    │   ├── core.state            Centralized immutable CoreSnapshot + ce:steward-state-updated broadcast
    │   ├── core.eventBus         Typed pub/sub + 15 legacy ce:* DOM event bridges with correlation IDs
    │   ├── core.eventScheduler   Authorized filter, 800ms dedupe, 450ms debounce, 900ms loop cooldown (P2-02)
    │   ├── core.serviceRegistry  Runtime catalog of all 24 active services
    │   ├── core.taskManager      Task lifecycle with retry cap (max 3) and cancellation (P2-11)
    │   ├── core.permissions      Per-domain read/propose/write matrix + scoped single/plan tokens (P2-06)
    │   └── core.errorHandler     Listener-isolated exception capture + persistent journal
    ├── DATA (1 internal-scoped gateway wrapping 7 canonical domains)
    │   ├── identity & employment + canonicalSync.ts field-level comparison & selective patching (P2-01)
    │   ├── skills & opportunities (retains posting description text & duplicate clusters)
    │   ├── applications, resumes (versionLabel/targetRole/portfolioItems), careerPlans
    │   └── applicationPackages.ts (manual-only saved application prep packages store)
    ├── INTELLIGENCE (5 strictly READ-ONLY / propose-only services — zero write handles)
    │   ├── intelligence.steward         10-stage investigator with P2-01 diffs & P2-05 evidence metadata
    │   ├── intelligence.agents          4 specialist advisors + strict JSON validator & write-claim blocker (P2-04)
    │   ├── intelligence.taskPlanner     Bounded DAG planner (max 6 steps) — step-by-step & scoped drafts (P2-03)
    │   ├── intelligence.identity        Handshake #42 professional identity analyzer (P2-08)
    │   ├── intelligence.jobs            Handshake #26 opportunity normalization & overlap ranker (P2-09)
    │   └── intelligence.applicationPrep Handshake #04 grounded manual-only draft builder (P2-10)
    ├── OPERATIONS (9 services)
    │   ├── operations.findingLifecycle  Persistent finding lifecycle states & resolution history (P2-05)
    │   ├── operations.taskPlans         Persistent bounded multi-step task plans store (P2-03)
    │   ├── operations.inbox             Persistent deduplicated real-event Intelligence Inbox (P2-07)
    │   ├── operations.taskQueue         Bounded persistent foreground task ledger (max 100) (P2-11)
    │   ├── operations.approvals         Proposal revisions, 7-day default expiry, cancellation & scoped plans (P2-06)
    │   ├── operations.history           Audit ledger with rev tracking, per-step results & rollback snapshots
    │   ├── operations.validation        DAG order check, pre-execution validation & selective post-checks
    │   ├── operations.recovery          Multi-key write-ahead checkpoints (resume / rollback / dismiss)
    │   └── operations.executor          Sole authorized mutation gateway
    └── WORKSPACES
        └── Data Steward (Shadow DOM ESM — 10 native views including Inbox, Task Plans & Readiness Hub)
```

---

## 2. Phase 2 Feature Mapping (`P2-01` – `P2-12`)

| ID | Capability | Primary Modules | Key Guarantees |
| --- | --- | --- | --- |
| **P2-01** | Canonical Data Synchronization | `data/canonicalSync.ts`, `intelligence/dataSteward.ts`, `steward/components/ReadinessHubView.tsx`, `steward/components/OverviewAndApprovals.tsx` | Canonical wins by default with per-field overrides (`canonical` \| `keep-legacy` \| `skip`). Legacy role `bullets[]` safety checks cannot be bypassed to prevent render crashes. Selective patching updates only chosen fields on `xelime-career-workspace-v2.profile` and `career_engine_compiled_profile_v1`. |
| **P2-02** | Event-Driven Data Steward | `core/eventScheduler.ts`, `core/lifecycle.ts` | Filters to authorized workspace channels only, suppresses executor correlation echoes for 4s with a 900ms post-write cooldown, deduplicates burst signatures within 800ms, coalesces dirty domains over a 450ms debounce window, and enforces an `inInspection` re-entrancy lock. |
| **P2-03** | AI Task Planning | `intelligence/taskPlanner.ts`, `operations/taskPlans.ts`, `steward/components/InboxAndPlansViews.tsx` | Capped at `MAX_TASK_PLAN_STEPS = 6`. Every step defines all 10 required fields (`id`, `objective`, `originFindingFingerprint`, `assignedAgent`, `requiredDomains`, `dependencies`, `expectedResult`, `riskTier`, `permissionRequirement`, `status`). |
| **P2-04** | Specialist Agent Coordination | `intelligence/agents.ts`, `core/lifecycle.ts`, `steward/components/FindingsAndAgents.tsx` | Reuses `src/core/shared/aiCompletion.ts` (`tryConfiguredAiCompletion`) + local deterministic fallback. `validateStructuredAgentResponse()` strips fences, validates types, rejects forbidden write/submission claims, and tags output as `validated-ai`, `fallback-normalized`, or `deterministic-structured`. |
| **P2-05** | Intelligent Findings | `operations/findingLifecycle.ts`, `intelligence/dataSteward.ts`, `steward/components/FindingsAndAgents.tsx` | Tracks `open`, `acknowledged`, `planned`, `in-approval`, `resolved`, and `dismissed` lifecycles across sessions with `sourceEvidence[]`, `affectedRecords[]`, `relationshipChain`, `recommendedNextActions[]`, linked plan/proposal IDs, and chronological `resolutionHistory[]`. |
| **P2-06** | Approval Improvements | `operations/approvalSystem.ts`, `core/permissionManager.ts`, `operations/executor.ts`, `steward/components/OverviewAndApprovals.tsx` | Adds immutable revision logs (`revision`, `revisions[]`) where any revision clears stale authorization, 7-day default expiry (`DEFAULT_PROPOSAL_TTL_MS = 604_800_000`, adjustable `24h/3d/7d/14d/none`), `cancelled` state, and scoped authorization tokens (`ApprovalScope`) supporting both step-by-step and bounded multi-step plan execution (`execute-task-plan`) that halts on first failure under one multi-key checkpoint. |
| **P2-07** | Intelligence Inbox | `operations/inboxStore.ts`, `core/lifecycle.ts`, `steward/components/InboxAndPlansViews.tsx` | Persists deduplicated real system items (`discovery`, `recommendation`, `question`, `warning`, `approval`, `completed`) with category filter tabs, unread toggle, keyword search, contextual deep links, and Action Desk unread count surfacing. Zero fabricated feed entries. |
| **P2-08** | Professional Identity Intelligence (#42) | `intelligence/identityIntelligence.ts`, `steward/components/ReadinessHubView.tsx` | Pure read-only chronology analysis (`missing-start-date`, `reversed-range`, `overlap`, `gap` > 4 months), qualification-to-evidence mapping, Career Doc resume version awareness (links to Profile/Career Doc; no competing editor), missing-info checklist, and canonical sync table. |
| **P2-09** | Job Intelligence (#26) | `intelligence/jobIntelligence.ts`, `steward/components/ReadinessHubView.tsx` | Pure read-only normalization merging unique saved jobs and tracked applications, duplicate cluster listing, deterministic requirement extraction strictly from saved posting text (explicit `missing-posting-text` when empty), matched vs. missing overlap, and transparent additive ranking. |
| **P2-10** | Application Preparation Intelligence (#04) | `intelligence/applicationPrep.ts`, `data/applicationPackages.ts`, `steward/components/ReadinessHubView.tsx` | Drafts grounded tailoring notes, verbatim experience bullets, verified vs. unverified requirements, pre-submission checklist, and cover-letter preview via `tryConfiguredAiCompletion` + deterministic fallback. Permanently locks `submissionMode: 'manual-only'` and persists only via explicit approval (`save-application-package`). |
| **P2-11** | Resilient Foreground Operations | `operations/taskQueue.ts`, `core/taskManager.ts`, `operations/recovery.ts`, `steward/components/OperationsAndGovernance.tsx` | Persistent retry tracking (`attemptCount`, `maxRetries = 3`), cancellation (`cancelled`), write-ahead checkpoint metadata (`proposalRevision`, `planId`, `scopedSteps`), and safe retry routing (failed write tasks re-open for explicit approval rather than bypassing permissions). |
| **P2-12** | Diagnostics & Upgrade Readiness | `docs/PHASE_2_ARCHITECTURE_AND_IMPLEMENTATION.md`, `docs/CHANGELOG_V2.md`, `tests/phase2/TEST_SPECIFICATION.md`, `tests/phase2/core-phase2.test.ts` | Standalone documentation, changelog, test matrix, and automated `node:test` verification suite for local / Codex / VS Code runs. |

---

## 3. New Operational `localStorage` Keys

All four keys introduced in Phase 2 use the `career_engine_core_*` prefix, so `inferDomainsForStorageKey()` ignores them and prevents self-observation feedback loops:

| Key | Purpose | Bound |
| --- | --- | --- |
| `career_engine_core_findings_v1` | Persistent finding lifecycles, links, and resolution histories | 150 records (20 history entries/finding) |
| `career_engine_core_task_plans_v1` | Bounded multi-step AI task plans (`<= 6` steps) | 60 plans |
| `career_engine_core_inbox_v1` | Real system event notifications and unread state | 200 items |
| `career_engine_core_app_packages_v1` | Approved manual-only application preparation draft packages | 40 packages |

No existing canonical or legacy user data keys were renamed, migrated destructively, or replaced.

---

## 4. Permission & Safety Invariants

- **Default policy unchanged:** `read: 'auto'`, `propose: 'auto'`, `write: 'require-approval'` across all 7 canonical domains.
- **Strict read-only intelligence layer:** No file under `apps/career-doc/src/core/intelligence/` imports domain writers, `canonicalSync.ts`, `OperationsExecutor`, or invokes `localStorage.setItem`.
- **Scoped authorization checks:** Single-action tokens restrict execution to `[domain]`, exact `proposalRevision`, and `expiresAt`. Bounded-plan tokens additionally restrict `kind === 'bounded-plan'`, `planId`, `planRevision`, `stepIds[]`, `maxSteps <= 6`, and every distinct target domain.
- **Manual-only application preparation:** `applicationPackagesRepository.upsert()` and `validatePreconditions('save-application-package')` reject payloads where `submissionMode !== 'manual-only'`. Zero external employer submission or email endpoints exist.
- **Tab-lifetime execution boundary:** Scheduled inspections, the 60-second proposal expiration sweep, and task execution operate **strictly while the Career Engine browser tab remains open**. Persistence is browser-local `localStorage` only; no Service Worker, backend cron, or server database runs when the tab is closed.

---

## 5. Known Limitations & Remaining Integration Work

- **Browser-local persistence:** All operational state remains scoped to the browser origin's ~5 MB `localStorage` quota (no cross-device cloud sync configured).
- **Session-scoped review logs:** `agentReviews` and `coordinationRuns` remain in memory for the current tab session (actionable drafts queued into Approvals, Task Plans, and Inbox questions persist to `localStorage`).
- **Posting text availability:** Saved jobs that omit full job description text cannot have requirement overlap computed and are truthfully labeled `missing-posting-text`.
- **Optional deeper shell hooks:** Adding a full job-description editor inside the pre-built Columbus Jobs view and emitting more granular field-level payloads from legacy shell tabs can further enrich Phase 2 diagnostics in a future pass.
