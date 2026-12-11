# Career Engine V2 — Phase 4 Implementation Reference (`v2.3.0`)

## 1. New Source Modules

| Path | Requirement | Purpose |
| --- | --- | --- |
| `apps/career-doc/src/core/data/phase4Stores.ts` | P4-02 / P4-03 / P4-04 / P4-05 | Bounded repositories for career decisions, stamped briefing cache, coordination traces, and per-day recommendation dismissals; `RECOGNIZED_BACKUP_KEYS` allowlist; FNV-1a checksum helpers; `exportWorkspaceBackupEnvelope()`; executor-only `restoreWorkspaceBackupEntries()`. |
| `apps/career-doc/src/core/slate/slateAdapters.ts` | P4-06 | Typed v1.0.0 interfaces for all 9 Slate adapters, `SLATE_ADAPTER_BLUEPRINTS`, `SUPPORTED_SLATE_CONTRACT_MAJOR = 1`, `CURRENT_SLATE_CONTRACT_VERSION = '1.0.0'`, and `SlateAdapterRegistry`. |
| `apps/career-doc/src/core/intelligence/careerAnalytics.ts` | P4-01 | Read-only `computeCareerAnalytics()` computing 8 record-backed analytics areas with literal ratios, distributions, and insufficient-data guards. |
| `apps/career-doc/src/core/intelligence/proactiveAssistant.ts` | P4-02 | Read-only `getLocalDayKey()`, `getIsoWeekKey()`, `computeProactiveRecommendations()` (all 9 trigger categories), `generateCareerBriefing()`, and `renderBriefingMarkdown()`. |
| `apps/career-doc/src/core/intelligence/decisionIntelligence.ts` | P4-04 | Read-only `DECISION_CATEGORIES` (6), `scoreDecisionMatrix()`, `createBlankDecisionDraft()`, real-record option builders (opportunity, career route, skill/gap, resume version), approval-gated `ProposalDraft` builders, and Markdown/JSON exporters. |
| `apps/career-doc/src/core/operations/diagnostics.ts` | P4-05 | Read-only `buildRuntimeDiagnosticsReport()` (storage usage, 6 consistency checks, bus/scheduler/task/approval/recovery/AI/performance audits, persisted errors slice), `validateWorkspaceBackupJson()`, and `buildRestoreBackupProposal()`. |
| `apps/career-doc/src/steward/components/AnalyticsAndBriefingsViews.tsx` | P4-01 / P4-02 | `CareerAnalyticsSection` and `BriefingsAndAssistantSection` rendered inside Overview. |
| `apps/career-doc/src/steward/components/DecisionIntelligenceView.tsx` | P4-04 | Split-pane 10-section decision comparison studio with collapsible local-record importer, 1–5 / `Unknown` weighted matrix, approval-gated save/archive, and `.md`/`.json` download. |
| `apps/career-doc/src/steward/components/DiagnosticsAndSlateViews.tsx` | P4-05 / P4-06 | `DiagnosticsSubView` (with manual AI connection probe, backup export/preview/queue-restore, and filterable errors log with inline two-step clear) and read-only `SlateIntegrationSubView`. |
| `tests/phase4/core-phase4.test.ts` | Verification | Automated Node `node:test` suite (`T-P4-01` through `T-P4-06`). |

## 2. Modified Source Files

- `apps/career-doc/src/core/types.ts` — Extended `EventSchedulerStats`, `ProposalActionType` (`+3` actions), `CoordinationRunRecord`, `StewardViewId` (`+'decisions'`), `CoreSnapshot`, and `counts`; appended Phase 4 types and `DEFAULT_AI_BUDGET_CONFIG`.
- `apps/career-doc/src/core/shared/aiCompletion.ts` — Added session AI budget enforcement (default 12 calls, clamped `1..50`), timeout guardrail (default `8000 ms`, clamped `1000..30000`), `AbortSignal` support, diagnostics telemetry counters, `getAiBudgetConfig()`, `setAiBudgetConfig()`, `resetAiSessionUsage()`, `getAiDiagnosticsStats()`, and manual `probeConfiguredAiConnection()`.
- `apps/career-doc/src/core/data/index.ts` — Exported `phase4Readers` and `phase4CacheWriters`; registered `saveCareerDecision`, `archiveCareerDecision`, and `restoreWorkspaceBackup` exclusively inside `internalDomainWriters`.
- `apps/career-doc/src/core/core/eventBus.ts` — Added `totalEmitted`, `listenerErrorCount`, and `getDiagnostics()`.
- `apps/career-doc/src/core/core/eventScheduler.ts` — Added `pausedHidden`, `pausedFlushPending`, and `setHidden(hidden)`.
- `apps/career-doc/src/core/core/stateManager.ts` — Added `notificationCount`, `lastNotifiedAt`, and `getMetrics()`.
- `apps/career-doc/src/core/intelligence/agents.ts` — Added `signal`, `timeoutMs`, and `sharedContextSummary` handling to `runReadOnlyAgentReview()`; exported `COORDINATION_TEMPLATES`, `buildCoordinationTaskGraph()`, `detectAgentConflicts()`, and `executeCoordinatedAgentPlan()`.
- `apps/career-doc/src/core/operations/validation.ts` — Added preconditions and post-write verification rules for `save-career-decision`, `archive-career-decision`, and `restore-workspace-backup`.
- `apps/career-doc/src/core/operations/executor.ts` — Added refresh event mappings and dispatch handlers for the 3 new actions.
- `apps/career-doc/src/core/core/lifecycle.ts` — Upgraded `RUNTIME_VERSION` to `'2.3.0'`, registered 5 new services (30 total), wired `slateRegistry`, `visibilitychange` scheduler pause/resume, coordination `AbortController` registry, inspection duration timing, snapshot hydration, and Phase 4 runtime methods.
- `apps/career-doc/src/steward/components/OverviewAndApprovals.tsx` — Added Overview internal sub-tabs (`Status & Priorities`, `Career Analytics`, `Briefings & Assistant`) plus a compact daily briefing and top-3 priority strip.
- `apps/career-doc/src/steward/components/FindingsAndAgents.tsx` — Extended `AgentsView` with budget/timeout controls, wave templates, live cancel control, and expandable execution traces with conflict notes and node table.
- `apps/career-doc/src/steward/components/OperationsAndGovernance.tsx` — Added `Diagnostics & Backup` sub-tab to `OperationsView` and `Slate Integration` sub-tab to `GovernanceView`.
- `apps/career-doc/src/steward/DataStewardApp.tsx` — Added `Decisions` sidebar entry (11 total items), updated runtime footer to `Core V2.3 runtime` + operating mode badge, triggered `ensureCurrentBriefings('on-open', false)` when mounted/opened, and wired all Phase 4 callbacks.
- `package.json` — Ordered root `build` script to run `npm run build --workspace=react-example` before `node scripts/build-standalone.mjs`.

## 3. Storage Keys & Bounds Added in Phase 4

| Key | Authority | Bound / Retention |
| --- | --- | --- |
| `career_engine_core_decisions_v1` | Authoritative (approval-gated writes only) | Max 60 `CareerDecisionRecord` entries (`schemaVersion: 1`) |
| `career_engine_core_briefings_v1` | Derived operational cache | Max 14 daily (`YYYY-MM-DD`) + max 8 weekly (`YYYY-Www`) briefings |
| `career_engine_core_coord_traces_v1` | Derived operational cache | Max 20 `CoordinationRunRecord` traces |
| `career_engine_core_dismissed_recs_v1` | Derived UI preference cache | Scoped to active local `dayKey`, max 100 fingerprints |

Backup export (`exportWorkspaceBackupEnvelope`) serializes only present keys matching `RECOGNIZED_BACKUP_KEYS` alongside `schemaVersion: 1`, `appVersion`, `exportedAt`, `keyCount`, `totalBytes`, and sorted-pair FNV-1a checksum (`fnv1a_xxxxxxxx`). Restore validation verifies syntax, `schemaVersion`, JSON validity of every recognized string entry, total payload limit (`4,500,000` bytes), and checksum match across input string entries, strips unrecognized keys with explicit warnings, and never writes until the queued `restore-workspace-backup` proposal is explicitly approved.

## 4. Consistency Checks (`P4-05`)

1. `json-integrity` — Attempts `JSON.parse` on every present key in `RECOGNIZED_BACKUP_KEYS`.
2. `manual-only-lock` — Confirms every saved application package enforces `submissionMode: 'manual-only'`.
3. `legacy-role-bullets` — Flags legacy mirror roles missing a `bullets[]` array.
4. `orphaned-job-routes` — Flags Career Plan job-route links pointing to removed routes or saved jobs.
5. `record-links-integrity` — Validates endpoint identifiers on `career_engine_core_record_links_v1`.
6. `resume-version-checksums` — Recomputes and verifies `fnv1a_` checksums across `career_engine_core_resume_versions_v1`.
