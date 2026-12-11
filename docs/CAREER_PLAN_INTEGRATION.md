# Career Plan Workspace Integration

Native, zero-iframe integration of `Career_Progression_Connected_Workspace.html` into **Career Engine** as the **Career Plan** top-level tab directly following **Interview Workspace** (`Main UI | Interview Workspace | Career Plan | Profile | Columbus Jobs | Skills | XELIME System | Apps | Tasks | ...`).

## Architecture

- **Direct Shadow DOM ES Module Mount (`data-career-plan-mount="direct-shadow"`):** Matches the established Interview Workspace integration. Built via `apps/career-doc/vite.career-plan.config.ts` into `dist/apps/career-engine/career-plan/career-plan.js` with inline Tailwind CSS v4 utilities and one-time hoisting of `@property` registrations into `document.head` (`#ce-career-plan-tw-properties`).
- **Base-Path-Safe Lazy Loading:** Loaded inside `public/apps/career-engine/assets/index-4_vyJXAF.js` using `new URL('../career-plan/career-plan.js', import.meta.url).href`, resolving cleanly from both `/` and `/apps/career-engine/`.
- **Persistent Session State:** Once opened, the host container toggles visibility (`display: block` / `none`) instead of unmounting so matrix zoom/pan, active route selection, popovers, filters, and inspector state survive switches across global tabs.
- **Independent Focus Mode:** The `Focus` button inside Career Plan temporarily collapses Career Engine's left (Target Settings) and right (Action Desk) outer rails, saving the prior state in a ref and restoring it on exit or when navigating to another global tab without sharing layout locks with Interview Workspace.
- **Flat Dark Graphite Theme + Light-Sheet Printing:** Styled to match Interview Workspace and Profile (`#141619` canvas, `#121417` dotted board, `#1B1E23` surfaces, `#22262C` elevated inputs/controls, `#2B3038` hairline borders, `#ECEFF4` / `#A6AFBC` ink, `#10B981` emerald accents, `#2563EB` Cobalt primary actions). Triggering **Print / PDF** injects a sanitized, white-background SVG matrix solely for `@media print` and cleans it up on `afterprint` (no `window.open`).

## Created & Modified Files

### Created
- `apps/career-doc/src/career-plan/types.ts` — Schema contracts matching `career-progression-workspace-v1` plus companion Career Engine bridge, summary, and job-route assignment types.
- `apps/career-doc/src/career-plan/constants.ts` — Full 13-grade progression seed (`L00`–`L12`, 13 positions, 36 assessments across 12 codes, 26 training & development blocks across 12 codes), 13 internal tabs, 11 note types, 7 link types, 8 comparison criteria, `SOURCE_MAP`, path tracks, and link styles.
- `apps/career-doc/src/career-plan/storage.ts` — Default generator (fresh default tab: `Route overview`), strict JSON import validation/normalization, BFS `resolveRoute` dependency resolver, `routeStats`, live evidence/skills/interview context reader, task sync helper, job-route assignment map, summary publisher, employer-safe vs. internal export formatters, and sanitized light-sheet `printProgressionMatrix`.
- `apps/career-doc/src/career-plan/actionRunner.ts` — AI-first runner reusing `apps/career-doc/src/services/aiProviderConfig.ts` (7-second timeout) with grounded deterministic local drafts for analytical Action Desk tools.
- `apps/career-doc/src/career-plan/components/ProgressionMatrixCanvas.tsx` — Interactive 13-grade orthogonal engineering board, drag positioning when unlocked, `Select` / `Pan` / `Connect` tools, `Zoom` / `Fit`, collapsible left `Connected planning notes` gutter in `Route planner`, draggable/resizable/collapsible sticky note panels, staggered color-coded orthogonal route lanes, typed manual note links, waypoint bounding frames, and in-workspace **Add block** modal.
- `apps/career-doc/src/career-plan/components/InspectorPanel.tsx` — Drag-resizable, collapsible right inspector switching across Block Inspector (including live Profile / Resume / Portfolio evidence picker and criterion task sync), Route Inspector (color picker, waypoint reordering, duplicate/branch, lock, layer toggle), and Planning Note Inspector (auto-link toggle, typed links, mini checklist sync, position/height controls), with inline two-step delete confirmations.
- `apps/career-doc/src/career-plan/components/SecondaryViews.tsx` — Remaining 10 internal views (`Route overview`, `Route comparison`, `Career paths`, `Assessments`, `Development`, `Milestones`, `History`, `Business`, `Financial`, `Knowledge`) plus synchronized **Connected planning notes** beneath every non-matrix view.
- `apps/career-doc/src/career-plan/CareerPlanApp.tsx` — Root workspace layout, Global Active Route bar, 13 single-line internal tabs, matrix toolbar, route planner ribbon, Action Desk draft banner (`Sync tasks` / `Save as note` / `Copy` / `AI Chat` / `Dismiss`), inline JSON import confirmation, and status bar.
- `apps/career-doc/src/career-plan/career-plan.css` — Shadow-DOM-scoped Tailwind CSS v4 styling and matrix node state rules.
- `apps/career-doc/src/career-plan/mount.tsx` — Exports `mountCareerPlanWorkspace` and attaches `window.__ceCareerPlanWorkspace`.
- `apps/career-doc/vite.career-plan.config.ts` — Library Vite build producing `dist/apps/career-engine/career-plan/career-plan.js`.
- `docs/CAREER_PLAN_INTEGRATION.md` — This integration note.

### Modified
- `apps/career-doc/package.json` — Chained `vite build --config vite.career-plan.config.ts` onto the `build` script.
- `public/apps/career-engine/assets/index-4_vyJXAF.js` — Added the **Career Plan** global tab, persistent Shadow DOM host container, `ce:open-career-plan` and `ce:assign-job-route` listeners, employer-safe global Action Desk relays (`St`, `bt`, `ds`, `nn`, `Rn`), all 15 contextual Action Desk buttons, the live **Active career phase** card (`CeCareerPlanOverviewCard`) in Main UI Overview (`yK`), and compact **Assign to route** dropdowns (`CeRouteAssignSelect`) in Columbus Jobs (`Cq`), Main UI Applications (`wK`), and Main UI Opportunities (`EK`).

## Storage & Event Contract

| Key / Event | Role |
| --- | --- |
| `career-progression-workspace-v1` | Canonical Career Plan store (100% top-level schema compatible with standalone JSON backups). |
| `career_engine_career_plan_job_routes_v1` | Non-destructive sidecar mapping Columbus Jobs, Opportunities, and Applications to one or more route IDs. |
| `career_engine_career_plan_summary_v1` | Published compact phase snapshot driving the Main UI Overview card and route-assignment dropdown labels. |
| `career_engine_career_plan_tasks_v1` | Synced Career Plan milestone/note task log (also appended idempotently to `xelime-career-workspace-v2.learning`). |
| `ce:open-career-plan` | Switches to the Career Plan tab and optionally focuses a route ID and internal tab. |
| `ce:assign-job-route` | Assigns or toggles a job/opportunity/application against a Career Plan route (works even before Career Plan is first opened). |
| `ce:career-plan-summary-updated` | Emitted whenever persisted Career Plan state updates the active phase summary. |
| `ce:career-plan-job-routes-updated` | Emitted whenever job-to-route mappings change. |
| `ce:career-plan-task-synced` | Emitted whenever a milestone or note task syncs to the workspace task queue. |

## Reused Modules (Zero Duplication)

- `apps/career-doc/src/interview/seedKnowledge.ts` — Reuses the verbatim embedded `2026 Job Problem.md` knowledge base directly without duplicating the 38 KB document.
- `apps/career-doc/src/interview/storage.ts` — Reuses `readSharedCareerSnapshot`, `computeSkillMatch`, `triggerTextDownload`, `INTERVIEW_STORE_KEY`, `INTERVIEW_ANALYTICS_KEY`, and `makeId`.
- `apps/career-doc/src/services/aiProviderConfig.ts` — Reuses active AI provider/model configuration without creating any API key UI or secrets.

## Privacy & Security Boundaries

- **Employer-Safe Default Relays:** Global Action Desk relay controls (`Save Application Packet`, `Copy Current Tab Data`, `Export TXT`, `Export MD`, `Send to AI Operations Desk`) and the **Generate career progression report** tool emit employer-safe output that excludes private block planning notes, `Reflection`/`Risk`/`Financial` route notes, route risks, financial calculator inputs, and the internal `L03 Employment recovery` stage heading.
- **Full Internal Exports:** Dedicated **Export JSON** and **Export routes MD** actions inside Career Plan and the contextual Action Desk produce full personal backups compatible with re-import.
- **Safe Handling:** Zero `window.alert`, `window.confirm`, `window.open`, or `dangerouslySetInnerHTML`. Imported JSON backups undergo strict structural validation with inline confirmation. Route colors are allowlisted to `#rrggbb` hex strings, and optional linked URLs require `http:` or `https:`.

## Honest Integration Scope Notes

- **Live Integrated Modules:** Canonical Master Profile (`career_engine_canonical_profile_v1`), Career Doc resumes (`career_engine_workspace_v1`), Main UI Overview / Opportunities / Applications / Portfolio / Learning (`xelime-career-workspace-v2`), Skills Graph (`career_launch_system_db_v2`), Interview Workspace (`career_engine_interview_sessions_v1` and `career_engine_interview_analytics_v1`), Columbus Jobs detail panel, Action Desk, AI Chat handoff (`career_engine_pending_ai_prompt_v1`), and Target Settings.
- **Loosely Coupled Embedded Modules:** Isolated legacy sub-views (**Match Score Matrix**, **Data Matrix**, **Notes**, and sandboxed **XELIME System** modules) maintain their own internal local containers without a shared reactive backend table. Career Plan does not fabricate mock sync layers or mutate their private storage; instead it emits structured workspace summary/task events and provides direct navigation shortcuts inside the workspace.
- **Pre-Initialization Default Summary:** Before the user visits **Career Plan** for the first time on a clean browser profile, `CeCareerPlanOverviewCard` renders the seeded `R01 · Employment recovery` (`L03`) baseline label. Once Career Plan is opened or a route is assigned, all metrics and dropdown IDs reflect the persisted `career-progression-workspace-v1` store immediately.
