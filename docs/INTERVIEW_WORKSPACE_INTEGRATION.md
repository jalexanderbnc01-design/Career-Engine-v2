# Interview Workspace Integration Architecture

## Overview

The **Interview Workspace** rebuilds the single-file `Interview_Command_Center_Workspace.html` reference as a modular React + TypeScript application inside `apps/career-doc/src/interview/` and compiles it into a standalone ES module (`dist/apps/career-engine/interview-workspace/interview-workspace.js`) that mounts directly inside Career Engine's main viewport **without an iframe**.

Style isolation is handled by an open Shadow DOM root (`data-interview-mount="direct-shadow"`) with Tailwind CSS v4 `@property` declarations hoisted once into `document.head` (`#ce-interview-tw-properties`) so utility tokens render identically while leaving Career Engine's outer dark Graphite shell untouched.

## Navigation & Persistent Mount

- **Global Top Bar**: Registered as **Interview Workspace** (`id: "interview"`) immediately after **Main UI** (ahead of **Profile** and **Columbus Jobs**). All 22 prior tabs remain intact.
- **Persistent State**: Once activated, the host container remains mounted in the DOM and switches visibility via `display: block | none`, preserving active canvas zoom/pan coordinates, stopwatch timer state, open windows, and scroll offsets across tab switches.
- **Direct Job Launchers**: Custom same-window event `ce:open-interview-workspace` launches directly into a role-linked interview session (reusing an existing matching session or creating one and updating Target Settings) from:
  - Main UI **Applications** cards (`Prep interview`)
  - Main UI **Opportunities** cards (`Prep interview`)
  - **Columbus Jobs** selected posting actions (`Open Interview Workspace`)
  - The in-workspace **Overview** application quick-switcher
- **Focus Mode**: Collapses both internal interview sidebars and Career Engine's outer **Target Settings** and **Action Desk** rails through the live shell bridge, restoring prior rail states on exit or when navigating to another top tab.

## Visual Identity & Layout Boundaries

- Styled in flat matte **dark Graphite** matching **Profile** and **Settings** (`#141619` canvas, `#1B1E23` surfaces, `#22262C` inputs/controls, `#2B3038` hairline borders, `#ECEFF4` / `#A6AFBC` ink) accented with subtle **XELIME emerald** (`#10B981` / `#34D399`) active indicators and **Cobalt Blue** (`#2563EB`) primary CTAs.
- Uses Career Engine's already-loaded typography (`Plus Jakarta Sans`, `DM Sans`, and `JetBrains Mono` with `tabular-nums`).
- Floating windows, resize handles, maximize mode, section reader dialog, toast notices, and the bottom taskbar are strictly positioned and clamped inside the Interview Workspace main content container using a `ResizeObserver`.

## Module Inventory

### Added Source Modules (`apps/career-doc/`)

- `src/interview/types.ts` — Shared TypeScript interfaces for sessions, questions, structured items, references, canvas nodes/links, versioned knowledge base, 5-window layout, action drafts, and `CareerEngineInterviewBridge`.
- `src/interview/seedKnowledge.ts` — Verbatim seeded `2026 Job Problem.md` Markdown guide (860 lines, 69 indexed `##`–`####` headings).
- `src/interview/constants.ts` — Core 9 interview questions, grouped 10-view navigation, 6 operating modes, 8 weighted alignment criteria, 8 preparation checks, 7 communication frameworks, 7 dark-adapted canvas categories, 4 diagram templates, 8 workspace presets, and 12 Action Desk definitions.
- `src/interview/knowledgeParser.ts` — Heading indexer, private-section classifier, checklist extractor, communication template extractor, and safe `http(s)` URL validator.
- `src/interview/storage.ts` — Multi-session store with non-destructive `icc-v1` migration, layout/collapse persistence, lightweight analytics rollup writer, shared Career Engine data reader, Skills Graph overlap matcher, workspace task writer, private-vs-employer export serializers, and IndexedDB helper (`icc-reference-documents`) for optional private local attachments.
- `src/interview/actionRunner.ts` — Executes the 12 contextual Action Desk actions using Career Engine's saved AI provider config (`career_engine_ai_provider_v1`) when reachable, with automatic deterministic local draft generation when offline.
- `src/interview/components/InterviewCanvas.tsx` — Miro-style visual board with left tool rail, sticky/text/shape/frame nodes, SVG directional connectors, 7 categories, pan/zoom/fit controls, 4 diagram templates, Markdown export, and 8 note-to-record conversions.
- `src/interview/components/WindowContentViews.tsx` — Connected live viewers for `Resume`, `Portfolio`, `Knowledge`, and `Notebook` windows.
- `src/interview/components/WorkspaceViews.tsx` — All 10 internal views, timed Practice mode, custom Q&A creation, Reference directory, 7 Communication frameworks, weighted Career Alignment scorer, Interview Review & task sync, employer-safe Follow-up composer, and versioned Knowledge Base.
- `src/interview/InterviewWorkspaceApp.tsx` — Root workspace shell, unified 5-window manager (float, pointer + keyboard arrow drag, resize, left/right/bottom docking, pin-on-top, minimize, container-bounded maximize), presets menu, and bottom taskbar.
- `src/interview/interview.css` — Shadow-DOM-scoped Tailwind CSS v4 stylesheet and flat Graphite scrollbar rules.
- `src/interview/mount.tsx` — Direct DOM ES-module mount entry (`mountInterviewWorkspace`) with Tailwind v4 `@property` hoisting.
- `vite.interview.config.ts` — Dedicated Vite library build producing `dist/apps/career-engine/interview-workspace/interview-workspace.js`.

### Modified Files

- `apps/career-doc/package.json` — Chains `vite build --config vite.interview.config.ts` into the workspace `build` script.
- `public/apps/career-engine/assets/index-4_vyJXAF.js` — Registers the top bar tab, persistent direct-mount host container, bidirectional Target Settings sync, global `ce:open-interview-workspace` launcher listener, Columbus Jobs / Opportunities / Applications quick-launch buttons, context-sensitive 12-action right Action Desk section, and `interview` tab handlers for Copy, Save Packet, Export MD/TXT, and Send to AI Operations Desk.

## Storage Keys & Data Reuse

No duplicate canonical resume, portfolio, or skills database is introduced.

| Key | Purpose | Access |
| --- | --- | --- |
| `career_engine_canonical_profile_v1` | Master profile identity, experience, skills, case studies | Read |
| `career_engine_workspace_v1` | Career Doc tailored resumes | Read |
| `career_launch_system_db_v2` | Skills Graph nodes & proficiency overlap | Read |
| `xelime-career-workspace-v2` | Main UI projects, resumes, applications, opportunities, synced development tasks | Read / append tasks |
| `career_engine_ai_provider_v1` | Active local/remote AI endpoint & model selection | Read |
| `career_engine_interview_sessions_v1` | Multi-session records, Q&A drafts, canvas boards, versioned knowledge doc, references | Read / Write |
| `career_engine_interview_layout_v1` | 5-window manager placement, geometry, z-order, pins, dock widths | Read / Write |
| `career_engine_interview_ui_v1` | Sidebar, right dock, group, and card collapse state | Read / Write |
| `career_engine_interview_analytics_v1` | Session count, average prep %, average rated fit %, synced tasks rollup | Write |
| `career_engine_interview_tasks_v1` | Synced interview follow-through tasks index | Write |
| `icc-v1` / `icc-workspace-layout-v2` | Legacy single-session prototype storage (imported once if present) | Read-only migration |
| IndexedDB `icc-reference-documents` | Optional private user-attached resume/portfolio preview files | Read / Write |

## Privacy Boundary

Employer-safe exports (`Brief as Markdown`, `Structured JSON`, outer Action Desk `Copy Current Tab Data`, `Export MD`, `Export TXT`, `Save Application Packet`, `Send to AI Operations Desk`, and `Generate interview report`) automatically omit private questions, employment history records/departure risk logs, unverified concerns, qualification gaps, practice self-review, post-interview review, quick private scratchpad text, and `Concern` canvas nodes. Full personal snapshots are explicitly labeled as internal backups.
