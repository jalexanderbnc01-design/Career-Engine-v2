# Career Engine V2.2 — Phase 3 Architecture

## Purpose & Continuity

Phase 3 completes three native Handshake challenge workflows strictly on top of the existing five-layer **Career Engine Core V2** architecture delivered in Phase 1 (`v2.0.0`) and activated in Phase 2 (`v2.1.0`):

- **Challenge #42 — Bring Your Resume to Life** (`P3-01`–`P3-04`)
- **Challenge #26 — Set Up a Job Search Command Center** (`P3-05`–`P3-08`)
- **Challenge #04 — Tailor and Prep for Every Application** (`P3-09`–`P3-11`)
- **Cross-Workspace Progression Graph & Host Deep-Link Forwarding** (`P3-12`)

No competing profile database, standalone job board, competing resume editor, or auto-submission mechanism was introduced. All 25 host shell navigation tabs and the Applications Rail layout, drag-and-drop groups, status controls, comments, and persistence remain untouched.

## Layer Responsibilities in V2.2

```
CAREER ENGINE V2.2
├── CORE
│   └── CareerEngineCoreRuntime (lifecycle.ts, v2.2.0, 25 registered services)
│       • Hydrates 7 Phase 3 read slices + extended snapshot counts
│       • Exposes 12 approval-gated proposal helpers (all routed to submitProposalDraft)
│       • Exposes 2 async read-only draft helpers (configured AI + deterministic fallback)
│       • Feeds Phase 3 context into Data Steward investigations & daily overdue Inbox alerts
│
├── DATA
│   ├── applicationPackages.ts (transparently migrated to schemaVersion: 2; submissionMode locked 'manual-only')
│   ├── skillsAndOpportunities.ts (preserves merged description during consolidateIntoPrimary)
│   ├── applicationsResumesPlans.ts (preserves nullable activity dates/metadata; skips isNoteOnly Career Doc rows)
│   ├── phase3Stores.ts (new bounded operational stores & executor-only mutation helpers)
│   └── index.ts (exports phase3Readers separately from internalDomainWriters)
│
├── INTELLIGENCE (STRICTLY READ-ONLY — zero storage writes or executor imports)
│   ├── identityVersioning.ts (#42 snapshot extraction, FNV-1a checksum, diff, quality rules, exports, ProposalDrafts)
│   ├── identityIntelligence.ts (extended to include approved evidenceLinks & qualityReport)
│   ├── jobCommandCenter.ts (#26 manual/paste/JSON import parsing, workMode/salary cues, req/pref split, follow-up cadence)
│   ├── jobIntelligence.ts (extended with normalized configurable weights & CompatibilityFactor breakdown)
│   ├── tailoringAndLetters.ts (#04 verbatim canonical bullet selector, grounded summary & cover letter revisions, diff, JSON/MD)
│   ├── recordGraph.ts (8-node typed progression resolver + link/unlink ProposalDraft builders)
│   └── dataSteward.ts (extended with optional Phase3InvestigationContext read-only findings)
│
├── OPERATIONS (SINGLE AUTHORIZED WRITE GATEWAY)
│   ├── validation.ts (precondition + post-execution verification for all 24 action types)
│   └── executor.ts (ACTION_REFRESH_EVENTS + runSingleHandler for all 24 action types, write-ahead checkpoints, rollback)
│
├── SHARED ADAPTERS
│   ├── documentExportAdapter.ts (reuses existing services/resumeExport.ts & services/coverLetterExport.ts for DOCX/PDF)
│   └── stewardDeepLink.ts (dispatches CustomEvent + same-origin postMessage with optional itemId)
│
└── WORKSPACES
    ├── Data Steward Readiness Hub (Shadow DOM, matte Graphite UI)
    │   ├── IdentityChallengeView (#42)
    │   ├── JobsCommandCenterView (#26)
    │   ├── ApplicationPrepStudioView (#04)
    │   └── LineageStrip (8-node progression strip)
    ├── Career Doc native SPA (doc-studio iframe)
    │   └── CareerEngineV2Panel mounted in ResumeBuilderModule & CoverLetterModule
    └── Host Shell (public/apps/career-engine/assets/index-4_vyJXAF.js)
        └── Surgical (view, itemId) forwarding + same-origin postMessage listener
```

## Authority Boundaries & Storage Ownership

| Key | Authority | Owner / Behavior | Cap |
| --- | --- | --- | --- |
| `career_engine_canonical_profile_v1` | Authoritative master profile | Patched selectively via `update-canonical-identity` (never duplicated) | 1 record |
| `career_engine_saved_jobs_v1` | Primary saved opportunities | Populated/merged via `import-job-opportunities` & `enrich-opportunity-posting` | Existing schema |
| `career_plan_job_routes_v1` | Career Plan route linkage | Appended via `assign-job-career-route` | Existing schema |
| `career_engine_workspace_v1` | Career Doc workspace | Untouched unless user opts into `alsoCreateCareerDocDraft` during non-destructive restore | Existing schema |
| `career_engine_core_resume_versions_v1` | Immutable resume snapshots | `save-resume-version` & `update-resume-version-status`; approved versions locked | 60 snapshots |
| `career_engine_core_evidence_links_v1` | Claim-to-artifact evidence links | `save-evidence-link` & `remove-evidence-link` | 250 links |
| `career_engine_core_cover_letters_v1` | Versioned cover letters | `save-cover-letter-draft`; appends immutable `revisions[]` (cap 25/letter) | 80 letters |
| `career_engine_core_job_prefs_v1` | Job ranking weights & cadence | `save-job-search-prefs`; defaults 45/15/15/10/10/5 and 7/14/3 days | 1 record |
| `career_engine_core_record_links_v1` | Cross-workspace typed edges | `save-record-link` & `remove-record-link` | 400 links |
| `career_engine_core_app_packages_v1` | Application prep packages | Upgraded transparently to `schemaVersion: 2`; `submissionMode: 'manual-only'` enforced | 40 packages |

All new operational keys carry the `career_engine_core_` prefix so `inferDomainsForStorageKey()` ignores internal bookkeeping writes and avoids recursive inspection loops.

## Safety Invariants

1. **Agents propose; executor writes:** Every module under `apps/career-doc/src/core/intelligence/` remains strictly read-only. All 12 new mutations travel through `submitProposalDraft()` -> `ApprovalSystemStore` -> explicit user authorization (default `write: 'require-approval'`) -> `OperationsExecutor` with write-ahead checkpoints and rollback snapshots.
2. **Approved resume & revision immutability:** `validatePreconditions()` and `resumeVersionsRepository` reject in-place overwrite of any snapshot whose `status === 'approved'` and reject reverting `approved -> draft`. Restoring always produces a brand-new `draft` snapshot (`parentVersionId` preserved) and optionally a new Career Doc draft copy. Cover letter saves always append immutable entries to `revisions[]`.
3. **No fabrication or hidden scoring:** Missing job attributes remain explicitly `Unknown` / `null`. Opportunities lacking at least 20 characters of saved posting text report `compatibilityStatus: 'unavailable-no-posting-text'` with `0` skill-overlap points and empty extracted requirements. Applications without recorded dates map to `date-unknown`. Resume tailoring strips any skill absent from the verified canonical/base skill set and preserves checked canonical bullets verbatim.
4. **Manual-only submission lock:** `save-application-package` enforces `submissionMode === 'manual-only'` in `lifecycle.ts`, `validation.ts`, and `applicationPackages.ts`. Follow-up templates and cover letters are strictly copy/export only with zero outbound messaging.
5. **No duplicate runtime inside Career Doc iframe:** `CareerEngineV2Panel` reads shared `localStorage` via `phase3Readers` and delegates proposal queueing to the same-origin parent `window.parent.__ceDataStewardWorkspace.getCore()` when available (falling back to the non-booted local singleton when opened standalone).
