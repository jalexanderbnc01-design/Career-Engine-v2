# Career Engine — Architecture Inspection & Audit Report

- **Deliverable**: Assignment 1 — Architecture Inspection and Targeted Cleanup
- **Baseline Version**: `2.0.0-baseline`
- **Inspection Date**: `2026-12-11`
- **Disposition Summary**: **Preserve (6)** · **Repair (7)** · **Reorganize (7)** · **Extend (6)** — **26 verified findings**
- **Measured Footprint**: 78 TypeScript/TSX source files under `apps/career-doc/src/` (~2,025 KB), 1.95 MB pre-bundled shell (`public/apps/career-engine/assets/index-4_vyJXAF.js`), 31 distinct browser storage keys, 19 ad-hoc `ce:*` custom browser events, 24 pre-V2 global tabs (25 with native **Data Steward**).

---

## 1. Executive Summary

Career Engine operates cleanly today as a standalone portable Express application (`server.mjs`, port 3000) wrapping a compiled React shell, a built **Career Doc** subapp, two native Shadow DOM ES module workspaces (**Interview Workspace** and **Career Plan**), and several legacy standalone static HTML tools.

Rather than rewriting the application (which would risk breaking 24 active navigation views and existing user data), Career Engine V2 adopts a **non-destructive strangler architecture**:

1. **Immediate low-risk cleanup (completed in V2)**: Extracted four verified verbatim duplicate helper functions from `interview/` and `career-plan/` into `apps/career-doc/src/core/shared/`.
2. **Non-destructive Core runtime (`apps/career-doc/src/core/`)**: Wraps existing browser storage keys behind seven canonical domain repositories, bridges all `ce:*` events onto a typed Event Bus, and adds explicit Lifecycle, State Manager, Service Registry, Task Manager, Permission Manager, and Error Handler layers.
3. **Approval-gated Operations & Data Steward**: Enforces the structural invariant **“AI agents propose actions. The execution system performs them under explicit permissions.”** with write-ahead recovery checkpoints, persistent execution history, post-write verification, and reversible snapshot rollback.

---

## 2. Disposition Overview Matrix

| ID | Category | Finding | Disposition | Status | Severity |
| --- | --- | --- | --- | --- | --- |
| AUD-01 | Components & Services | Active standalone Express server and API proxy surface | **PRESERVE** | Documented | Low |
| AUD-02 | Components & Services | Native Shadow DOM workspaces (Interview Workspace & Career Plan) | **PRESERVE** | Wrapped by V2 Core | Low |
| AUD-03 | Components & Services | Career Doc subapp and studio compilation target | **PRESERVE** | Wrapped by V2 Core | Low |
| AUD-04 | Components & Services | Secondary Express server inside `apps/career-doc` | **REORGANIZE** | Documented | Medium |
| AUD-05 | Duplicate Functionality | Identical `tryConfiguredAiCompletion` wrapper in two workspaces | **REPAIR** | **Resolved in V2** | Medium |
| AUD-06 | Duplicate Functionality | Duplicated `safeJsonParse` utility in workspace storage modules | **REPAIR** | **Resolved in V2** | Low |
| AUD-07 | Duplicate Functionality | Duplicated `readMainUiWorkspace` envelope resolver | **REPAIR** | **Resolved in V2** | Medium |
| AUD-08 | Duplicate Functionality | Duplicated Tailwind v4 Shadow DOM `@property` style hoister | **REPAIR** | **Resolved in V2** | Low |
| AUD-09 | Duplicate Functionality | Split URL safety sanitizers and workspace task-sync logs | **REORGANIZE** | Documented | Low |
| AUD-10 | Hard-Coded Data | Embedded 38 KB job-search knowledge document & candidate fallbacks | **REORGANIZE** | Documented | Medium |
| AUD-11 | Hard-Coded Data | Progression taxonomy (`L00–L12`) & seeded prior-employment routes | **PRESERVE** | Documented | Low |
| AUD-12 | Hard-Coded Data | Heuristic job-scoring regexes & baked-in shell overview fallback | **EXTEND** | Documented | Low |
| AUD-13 | State Management | 31 fragmented browser storage keys across 6 persistence styles | **EXTEND** | Wrapped by V2 Core | High |
| AUD-14 | State Management | 19 ad-hoc `window.CustomEvent` `ce:*` channels with no contract | **EXTEND** | Wrapped by V2 Core | Medium |
| AUD-15 | Missing Interfaces | Absence of permission boundary between AI outputs & storage writes | **EXTEND** | **Resolved in V2** | High |
| AUD-16 | Missing Interfaces | Missing execution audit log, post-write verifier, & recovery journal | **EXTEND** | **Resolved in V2** | High |
| AUD-17 | Missing Interfaces | No unified Workspace Adapter descriptor for mounted & legacy tabs | **EXTEND** | **Resolved in V2** | Medium |
| AUD-18 | Data Ownership | Profile & Employment Records split across four overlapping stores | **REPAIR** | Monitored | High |
| AUD-19 | Data Ownership | Saved jobs, opportunities, & route links split across six keys | **REPAIR** | Monitored | High |
| AUD-20 | Data Ownership | Skills duplicated across four records without unified mapping | **REORGANIZE** | Monitored | Medium |
| AUD-21 | Data Ownership | Standalone legacy AI profile proposal queue outside governance | **REORGANIZE** | Wrapped by V2 Core | Medium |
| AUD-22 | Unused Code & Assets | Unused `motion` package & misplaced `@types/*` in `dependencies` | **REORGANIZE** | Documented | Low |
| AUD-23 | Unused Code & Assets | Archived source HTML uploads & 9.2 MB static portfolio file | **REORGANIZE** | Documented | Medium |
| AUD-24 | Regression Hotspots | Direct surgical patching of pre-bundled 1.95 MB outer shell | **PRESERVE** | Monitored | High |
| AUD-25 | Regression Hotspots | Browser `localStorage` ~5 MB quota pressure from duplicated snapshots | **REPAIR** | Monitored | Medium |
| AUD-26 | Regression Hotspots | Dual root (`/`) and subpath (`/apps/career-engine/`) bundle loading | **PRESERVE** | Monitored | Low |

---

## 3. Detailed Findings

### 3.1 Existing Components & Services
- **Root runtime (`server.mjs`, 557 lines) — PRESERVE**: Serves `dist/apps/career-engine` on port 3000 (`CAREER_ENGINE_MODE=standalone|slate`) with endpoints `/api/health`, `/api/career/workspace` (GET/POST flat JSON `data/career-workspace.json`), `/api/ai/selection`, `/api/ce/job-sources`, `/api/ce/search-jobs` (Remotive, Jobicy, Himalayas, Arbeitnow with 5-min in-memory cache), `/api/ce/ats-jobs` (Greenhouse, Lever, Ashby), `/api/ce/maps-config`, and `/api/ce/maps/geocode`.
- **Outer shell (`public/apps/career-engine/assets/index-4_vyJXAF.js`, 1.95 MB) — PRESERVE**: Pre-bundled React shell hosting the global tab belt, Target Settings left drawer, main workspace area, and contextual right Action Desk.
- **Native Shadow DOM workspaces — PRESERVE**: `Interview Workspace` (`apps/career-doc/src/interview/`, 734 KB ES module) and `Career Plan` (`apps/career-doc/src/career-plan/`, 682 KB ES module). Extended in V2 with `Data Steward` (`apps/career-doc/src/steward/`) using the exact same direct Shadow DOM pattern.
- **Career Doc subapp — PRESERVE**: `apps/career-doc/` built into `dist/apps/career-engine/doc-studio/` (2.15 MB main bundle), including `CareerContext.tsx` (117 KB) and `profileStore.ts` (85 KB).
- **Secondary dev server (`apps/career-doc/server.ts` + `server/{companionService,researchService,reviewService}.ts`) — REORGANIZE**: Retained intact for standalone Career Doc studio dev sessions, but not executed by root `npm start`. Consolidate any needed routes behind root `server.mjs` in a future iteration.
- **Standalone legacy HTML modules — PRESERVE (read-only registry status)**: `portfolio-site/index.html` (9.2 MB), `data-matrix.html` (986 KB), `portfolio-site/viewer.html` (535 KB), `preset-panel.html` (142 KB), `slate-home-xelime.html` (122 KB), `settings-prototype.html` (98 KB), `portfolio-site/portfolio.html` (94 KB), `career-launch-system.html` (73 KB), and `file-browser/`.

### 3.2 Duplicate Functionality (4 Resolved Immediately in V2)
1. `tryConfiguredAiCompletion` — Previously duplicated verbatim across `src/interview/actionRunner.ts` and `src/career-plan/actionRunner.ts`. **Consolidated** into `apps/career-doc/src/core/shared/aiCompletion.ts` (and reused by V2 specialist agents). Separate studio clients (`aiService.ts`, `ollamaClient.ts`, `ollamaInference.ts`) remain preserved for Career Doc compatibility.
2. `safeJsonParse` — Previously duplicated across `src/interview/storage.ts` and `src/career-plan/storage.ts`. **Consolidated** into `apps/career-doc/src/core/shared/safeJson.ts`.
3. `readMainUiWorkspace` — Previously duplicated across `src/interview/storage.ts` and `src/career-plan/storage.ts`. **Consolidated** into `apps/career-doc/src/core/shared/mainUiStorage.ts`.
4. `hoistCssAtProperties` — Previously duplicated across `src/interview/mount.tsx` and `src/career-plan/mount.tsx`. **Consolidated** into `apps/career-doc/src/core/shared/shadowDom.ts`.
5. `safeHttpUrl` and dual workspace task-sync logs (`career_engine_interview_tasks_v1`, `career_engine_career_plan_tasks_v1`) — **REORGANIZE**: Documented for follow-up unification without interrupting active workspace task records.

### 3.3 Hard-Coded Application Data
- `apps/career-doc/src/interview/seedKnowledge.ts` (38 KB inline `2026 Job Problem.md`) and fallback candidate identity values in `src/interview/storage.ts` (**REORGANIZE** toward user-editable storage documents).
- `apps/career-doc/src/career-plan/constants.ts` (`L00–L12` grade bands, 12 assessment codes, 12 development codes, 3 seeded progression routes, prior-employment seeds) and `src/data/{defaultData,stickyNotesData}.ts` (**PRESERVE** taxonomy; monitor personal seed divergence via Data Steward).
- `server.mjs` heuristic regex scoring (`estimateScores`, `JOB_SOURCES`) and baked-in overview card defaults inside `index-4_vyJXAF.js` (**EXTEND**).

### 3.4 Inconsistent State Management & Event Channels
- **31 browser storage keys** spanning React Context/reducer (`CareerContext.tsx`), custom store (`profileStore.ts`), direct `localStorage` modules, envelope serialization (`career_engine_standalone_store_v1`), IndexedDB (`icc-reference-documents`), optional Firebase config (`firebase.ts`), and flat-file JSON endpoint (`/api/career/workspace`).
- **19 ad-hoc `ce:*` `window.CustomEvent` notifications** (`ce:profile-synced`, `ce:compiled-profile-update`, `ce:propose-profile-update`, `ce:settings-synced`, `ce:skills-updated`, `ce:interview-analytics-updated`, `ce:career-plan-summary-updated`, etc.) bridged into the centralized V2 **Event Bus** with correlation IDs and isolated listeners.

### 3.5 Missing Interfaces Between Systems (Addressed in V2)
- Added `PermissionManager` + structural capability boundary separating read-only AI agents from the authorized `OperationsExecutor`.
- Added `ApprovalSystem`, `Validation` (pre- and post-execution checks), persistent `TaskQueue`, persistent `ExecutionHistory` (with snapshot rollback), and write-ahead `Recovery` checkpoints.
- Added unified `WorkspaceRegistry` descriptors covering **Main UI**, **Applications Rail**, **Career Doc**, **Interview Workspace**, **Career Plan**, **Data Steward**, and legacy standalone HTML entries.

### 3.6 Data Ownership Conflicts
- **Identity & Employment Records (4 stores)**: `career_engine_canonical_profile_v1` (designated canonical authority), `career_engine_compiled_profile_v1`, `career_engine_workspace_v1`, and `xelime-career-workspace-v2` legacy mirror. Data Steward monitors drift and missing `bullets` arrays (preventing repeat crashes such as the earlier XELIME System `map` TypeError).
- **Job Opportunities & Route Assignments (6 stores)**: `career_engine_saved_jobs_v1`, `career_engine_columbus_saved_jobs_v1`, `columbus_jobs_saved_v1`, `xelime-saved-jobs-v1`, `career_engine_career_plan_job_routes_v1`, and `xelime-career-workspace-v2`. Read unified via `opportunitiesRepo.ts` and repairable via approval-gated consolidation and orphan cleanup.
- **Skills (4 stores)**: `career_launch_system_db_v2`, `career_engine_canonical_profile_v1`, `career_engine_workspace_v1`, and `xelime-career-workspace-v2`.
- **Legacy AI Profile Proposals**: `career_engine_ai_proposals_v1` (`profileStore.ts`) is bridged into the unified Data Steward Approval Queue.

### 3.7 Unused Code, Dependencies & Large Static Assets
- `apps/career-doc/package.json`: `motion` has **0** imports under `apps/career-doc/src/`. `@types/multer` and `@types/pdf-parse` belong in `devDependencies` rather than `dependencies`. Left untouched during this rollout to avoid unnecessary lockfile churn; schedule removal in a dedicated package-hygiene PR.
- `public/apps/career-engine/`: `portfolio-site/index.html` (9.2 MB) and archived HTML uploads under `assets/aistudio/` are copied recursively into `dist/` on every build by `scripts/build-standalone.mjs`. Documented for archiving outside `public/` once host links are verified unused.

### 3.8 Regression & Fragility Hotspots
1. **Minified pre-bundled shell (`index-4_vyJXAF.js`)**: No uncompiled shell source resides in the workspace. Every edit is kept strictly surgical and syntax-checked via `node --check`.
2. **Cross-schema mirror divergence**: Mirrored legacy objects must always preserve expected array properties (`bullets`, `highlights`, `skills`, `software`).
3. **`localStorage` ~5 MB browser quota**: Double serialization plus embedded 38 KB documents cloned across session versions can approach browser limits. All V2 operational stores are bounded (`approvals <= 120`, `tasks <= 100`, `history <= 150`, `errors <= 80`, `checkpoints <= 30`) and live byte consumption is reported honestly inside Data Steward.
4. **Shadow DOM Tailwind v4 `@property` declarations**: Always hoisted once via `src/core/shared/shadowDom.ts`.
5. **Dual root vs. subpath URL hosting**: All dynamic workspace ES module imports resolve relative to `import.meta.url` and are verified on both `/` and `/apps/career-engine/`.

---

## 4. Cleanup Executed in V2

| Change | Files Updated | Behavior Change |
| --- | --- | --- |
| Extracted `safeJsonParse`, `makeCoreId`, `createCorrelationId`, `deepFreeze`, `estimateLocalStorageUsage` | `src/core/shared/safeJson.ts`, `src/interview/storage.ts`, `src/career-plan/storage.ts` | None (pure deduplication) |
| Extracted `hoistCssAtProperties` | `src/core/shared/shadowDom.ts`, `src/interview/mount.tsx`, `src/career-plan/mount.tsx` | None (pure deduplication) |
| Extracted `tryConfiguredAiCompletion` + `getConfiguredAiStatus` | `src/core/shared/aiCompletion.ts`, `src/interview/actionRunner.ts`, `src/career-plan/actionRunner.ts` | None (pure deduplication) |
| Extracted `readMainUiWorkspace` + `writeMainUiWorkspace` | `src/core/shared/mainUiStorage.ts`, `src/interview/storage.ts`, `src/career-plan/storage.ts` | None (pure deduplication) |
