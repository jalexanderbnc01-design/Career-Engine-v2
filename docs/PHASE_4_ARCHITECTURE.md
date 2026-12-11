# Career Engine V2 — Phase 4 Architecture (`v2.3.0`)

**Phase:** 4 — Advanced Intelligence, System Optimization & Slate Integration Readiness
**Runtime Version:** `2.3.0` (`apps/career-doc/src/core/core/lifecycle.ts`)
**Preserved Baseline:** Phases 1–3 (`v2.0.0`, `v2.1.0`, `v2.2.0`), five-layer Core architecture, 7 canonical domains, 4 read-only specialist agents, 25 outer host-shell tabs, Applications Rail layout/behavior/persistence, default `write: 'require-approval'` policy, and permanent `submissionMode: 'manual-only'` application packages.

---

## 1. Five-Layer Runtime Map (30 Active Services)

Phase 4 registers **5 new services** alongside the 25 services carried forward from `v2.2.0` (total: **30 registered services** in `CoreServiceRegistry` at version `2.3.0`):

| Layer | Existing Services (V2.2.0) | Added in V2.3.0 | Write Authority |
| --- | --- | --- | --- |
| **Core** (`9`) | `core.lifecycle`, `core.state`, `core.eventBus`, `core.eventScheduler`, `core.serviceRegistry`, `core.taskManager`, `core.permissions`, `core.errorHandler` | `core.slateRegistry` | Orchestration & governance only |
| **Data** (`1`) | `data.repositories` (7 canonical domain wrappers + Phase 3 stores) | Phase 4 bounded stores (`phase4Stores.ts`) exposed as read/cache exports + executor-only writers | `internalDomainWriters` scoped strictly to `OperationsExecutor` |
| **Intelligence** (`9`) | `intelligence.steward`, `intelligence.taskPlanner`, `intelligence.identity`, `intelligence.jobs`, `intelligence.applicationPrep`, `intelligence.recordGraph` | `intelligence.careerAnalytics`, `intelligence.proactiveAssistant`, `intelligence.decisionIntelligence` | **Strictly read-only / propose-only** |
| **Operations** (`10`) | `operations.findingLifecycle`, `operations.taskPlans`, `operations.inbox`, `operations.taskQueue`, `operations.approvals`, `operations.history`, `operations.validation`, `operations.recovery`, `operations.executor` | `operations.diagnostics` | `operations.executor` is the sole authorized write gateway (**27 actions**) |
| **Workspaces** (`1`) | `workspaces.registry` | Reused unchanged (11 Data Steward views; zero new outer shell windows) | UI dispatches callbacks to `CareerEngineCoreRuntime` |

---

## 2. Strict Architectural Boundaries

1. **Read-Only Intelligence Boundary:** All files inside `apps/career-doc/src/core/intelligence/` — including the new `careerAnalytics.ts`, `proactiveAssistant.ts`, and `decisionIntelligence.ts`, plus the upgraded `agents.ts` — accept plain immutable snapshots (`ReadOnlyCareerGraph` and slice arrays) and return derived read-only reports or `ProposalDraft` objects. They never import `data/index`, `canonicalSync`, `applicationPackages`, `phase3Stores`, `phase4Stores`, or `OperationsExecutor`, and never call `localStorage.setItem` or `localStorage.removeItem`.
2. **Approval-Gated Write Gate (27 Actions):** Phase 4 adds exactly 3 authoritative mutation actions to `ProposalActionType`, `validation.ts` (preconditions + postconditions), and `executor.ts`:
   - `save-career-decision` (`riskTier: 'low'`, reversible, target `career_engine_core_decisions_v1`)
   - `archive-career-decision` (`riskTier: 'low'`, reversible, target `career_engine_core_decisions_v1`)
   - `restore-workspace-backup` (`riskTier: 'medium'`, reversible, targets only validated keys from `RECOGNIZED_BACKUP_KEYS`)
   Pre-write raw `localStorage` snapshots remain captured automatically for rollback via `OperationsExecutor.rollbackHistoryEntry()`.
3. **Zero Fabricated Metrics or Listings:**
   - Every ratio in `computeCareerAnalytics()` emits `{ numerator, denominator, pct, displayValue, formula, sufficientData, insufficientReason }`. When `denominator === 0`, `pct` is `null` and `displayValue` is `'Insufficient data'`.
   - `scoreDecisionMatrix()` treats unrated (`null`) cells as `Unknown`, excluding them from both numerator and active weight denominator rather than coercing them to `0` or a midpoint. Options with `< 50%` weight coverage carry explicit cautions, and comparisons with `>= 30%` weight-coverage spread surface a `coverageWarning`.
   - Imported opportunity options preserve absent location, work mode, compensation, or posting text under `unknownFacts[]`.
4. **Browser-Lifecycle Honesty:** Everything executes solely inside the active browser tab against `localStorage`. On `boot()`, `CareerEngineCoreRuntime` subscribes to `document` `visibilitychange` and forwards `document.hidden` to `CoreEventScheduler.setHidden(hidden)`, pausing debounced inspection flushes while hidden and flushing any coalesced pending event once visible again. `shutdown()` detaches listeners and aborts all in-flight multi-agent coordination `AbortController` instances. Daily/weekly briefings refresh only on Data Steward open (once per local calendar day / ISO week stamp) or explicit manual refresh.
5. **Single-Provider AI Budget & Fallback Guardrail:** Upgraded multi-agent coordination reuses the single existing configured AI completion gateway (`apps/career-doc/src/core/shared/aiCompletion.ts`) with a configurable session call budget (default **12 calls**, clamped **1–50**), per-call timeout (default **8,000 ms**, clamped **1,000–30,000 ms**), and `AbortSignal` cancellation. Missing configuration, cap exhaustion, timeout, malformed JSON, or forbidden write claims degrade cleanly to deterministic rule-based structured output. Diagnostics connection checks run only when the user clicks **Test connection**.
6. **Optional Standalone-First Slate Readiness:** `SlateAdapterRegistry` defaults to `operatingMode: 'standalone'` with all 9 optional Slate adapters disabled. Future Slate hosts may opt in with v1.x adapters, guarded by major-version verification, fail-closed `probe()` checks, and a single-authority invariant blocking simultaneous local + Slate approval or execution authority.

---

## 3. Data Steward UI Surface Architecture

No new outer Career Engine application window was introduced. Inside the existing flat matte Graphite Shadow DOM Data Steward workspace (`DataStewardApp.tsx`, now **11** sidebar items):

- **Overview** → sub-tabs: `Status & Priorities` (compact daily briefing + top 3 priorities strip appended) | `Career Analytics` (`P4-01`) | `Briefings & Assistant` (`P4-02`)
- **Agents** → upgraded `AgentsView` (`P4-03`) with session AI budget/timeout controls, 4 wave templates, live cancel button, expandable execution traces, wave task table, and conflict callouts
- **Decisions** *(new sidebar item)* → split-pane 10-section `DecisionIntelligenceView` (`P4-04`)
- **Operations** → 4th sub-tab: `Diagnostics & Backup` (`P4-05`)
- **Permissions & Core** → 2nd sub-tab: `Slate Integration` (`P4-06`, strictly read-only)
