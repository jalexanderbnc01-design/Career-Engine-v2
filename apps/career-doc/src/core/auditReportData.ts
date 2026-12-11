export type AuditDisposition = 'preserve' | 'repair' | 'reorganize' | 'extend';

export type AuditCategory =
  | 'Components & Services'
  | 'Duplicate Functionality'
  | 'Hard-Coded Data'
  | 'State Management'
  | 'Missing Interfaces'
  | 'Data Ownership'
  | 'Unused Code & Assets'
  | 'Regression Hotspots';

export type AuditStatus = 'Documented' | 'Resolved in V2' | 'Wrapped by V2 Core' | 'Monitored';

export interface AuditItem {
  id: string;
  category: AuditCategory;
  title: string;
  disposition: AuditDisposition;
  status: AuditStatus;
  severity: 'high' | 'medium' | 'low';
  location: string;
  evidence: string;
  risk: string;
  recommendation: string;
}

export const AUDIT_METADATA = {
  version: '2.0.0-baseline',
  inspectedDate: '2026-12-11',
  storageKeyCount: 31,
  legacyEventChannelCount: 19,
  coreOperationalStoreCount: 6,
  canonicalDomainCount: 7,
  careerDocSourceFiles: 78,
  activeTopTabsBeforeV2: 24,
  summary:
    'Non-destructive architectural baseline of Career Engine covering active runtimes, verified duplicates, hard-coded seeds, browser storage fragmentation, missing inter-system contracts, split ownership, unused dependencies/assets, and fragility hotspots.',
};

export const ARCHITECTURE_AUDIT_ITEMS: AuditItem[] = [
  // 1. Existing components and services
  {
    id: 'AUD-01',
    category: 'Components & Services',
    title: 'Active standalone Express server and API proxy surface',
    disposition: 'preserve',
    status: 'Documented',
    severity: 'low',
    location: 'server.mjs (557 lines)',
    evidence:
      'Serves dist/apps/career-engine on port 3000 with standalone/slate mode selection and exposes /api/health, /api/career/workspace, /api/ai/selection, /api/ce/job-sources, /api/ce/search-jobs (5-min cache), /api/ce/ats-jobs, /api/ce/maps-config, and /api/ce/maps/geocode.',
    risk: 'Modifying route signatures breaks live Columbus Jobs search, ATS feeds, geocoding, and workspace health probes.',
    recommendation:
      'Preserve as the single primary HTTP runtime. Introduce any future Core server sync strictly as additive versioned routes.',
  },
  {
    id: 'AUD-02',
    category: 'Components & Services',
    title: 'Native Shadow DOM workspaces (Interview Workspace & Career Plan)',
    disposition: 'preserve',
    status: 'Wrapped by V2 Core',
    severity: 'low',
    location: 'apps/career-doc/src/interview/ and apps/career-doc/src/career-plan/',
    evidence:
      'Compiled independently as ES module bundles with Tailwind v4 Shadow DOM isolation (734 KB and 682 KB), wired directly inside Career Engine main canvas with bridge hooks and Action Desk controls.',
    risk: 'Rewriting either mount breaks zero-iframe layout sizing, persistent tab state, and cross-workspace dispatch.',
    recommendation:
      'Preserve architecture pattern; V2 Data Steward follows this identical direct Shadow DOM ES module pattern.',
  },
  {
    id: 'AUD-03',
    category: 'Components & Services',
    title: 'Career Doc subapp and studio compilation target',
    disposition: 'preserve',
    status: 'Wrapped by V2 Core',
    severity: 'low',
    location: 'apps/career-doc/ -> dist/apps/career-engine/doc-studio/',
    evidence:
      'React + TypeScript resume/document studio backed by CareerContext (117 KB) and profileStore (85 KB), hosting canonical profile editing, DOCX/PDF export, and optional Firebase persistence.',
    risk: 'Removing or restructuring Career Doc splits canonical profile editing from resume output.',
    recommendation:
      'Preserve build output and register Career Doc in the V2 Workspace Adapter Registry.',
  },
  {
    id: 'AUD-04',
    category: 'Components & Services',
    title: 'Secondary Express server inside apps/career-doc',
    disposition: 'reorganize',
    status: 'Documented',
    severity: 'medium',
    location: 'apps/career-doc/server.ts and apps/career-doc/server/{companionService,researchService,reviewService}.ts',
    evidence:
      'A second Express entry point exists for standalone Career Doc studio dev mode while root server.mjs handles all deployed port 3000 traffic.',
    risk: 'Engineers can add endpoints to apps/career-doc/server.ts assuming they are live under root npm start, causing 404 mismatches.',
    recommendation:
      'Keep intact during V2 transition (no blind deletion); explicitly document ownership and gradually merge any active studio routes into root server.mjs.',
  },

  // 2. Duplicate functionality
  {
    id: 'AUD-05',
    category: 'Duplicate Functionality',
    title: 'Identical tryConfiguredAiCompletion wrapper in two workspaces',
    disposition: 'repair',
    status: 'Resolved in V2',
    severity: 'medium',
    location: 'apps/career-doc/src/interview/actionRunner.ts & src/career-plan/actionRunner.ts',
    evidence:
      'Verbatim 72-line fetch wrapper handling Ollama and OpenAI-compatible completions with a 7s abort timeout was duplicated across both workspaces, alongside separate clients in aiService.ts, ollamaClient.ts, and ollamaInference.ts.',
    risk: 'Provider config fixes, timeout changes, or response parsing updates drift between Interview Workspace, Career Plan, and new agents.',
    recommendation:
      'Consolidated in V2 into apps/career-doc/src/core/shared/aiCompletion.ts and imported by Interview Workspace, Career Plan, and Data Steward specialist agents.',
  },
  {
    id: 'AUD-06',
    category: 'Duplicate Functionality',
    title: 'Duplicated safeJsonParse utility in workspace storage modules',
    disposition: 'repair',
    status: 'Resolved in V2',
    severity: 'low',
    location: 'apps/career-doc/src/interview/storage.ts & src/career-plan/storage.ts',
    evidence:
      'Identical local safeJsonParse<T> definitions were maintained separately inside both storage files.',
    risk: 'Minor boilerplate drift and inconsistent malformed-storage fallback behavior.',
    recommendation:
      'Consolidated in V2 into apps/career-doc/src/core/shared/safeJson.ts alongside deepFreeze, correlation ID generation, and storage usage accounting.',
  },
  {
    id: 'AUD-07',
    category: 'Duplicate Functionality',
    title: 'Duplicated readMainUiWorkspace envelope resolver',
    disposition: 'repair',
    status: 'Resolved in V2',
    severity: 'medium',
    location: 'apps/career-doc/src/interview/storage.ts & src/career-plan/storage.ts',
    evidence:
      'Both modules separately queried bridge storage -> career_engine_standalone_store_v1 envelope -> direct xelime-career-workspace-v2 key.',
    risk: 'If the standalone envelope resolution order changes, one workspace silently reads stale legacy profile or learning tasks.',
    recommendation:
      'Consolidated in V2 into apps/career-doc/src/core/shared/mainUiStorage.ts and reused across both workspaces and Core repositories.',
  },
  {
    id: 'AUD-08',
    category: 'Duplicate Functionality',
    title: 'Duplicated Tailwind v4 Shadow DOM @property style hoister',
    disposition: 'repair',
    status: 'Resolved in V2',
    severity: 'low',
    location: 'apps/career-doc/src/interview/mount.tsx & src/career-plan/mount.tsx',
    evidence:
      'Identical regex extractor copying @property custom-property blocks into document.head existed in both workspace mount modules.',
    risk: 'Inconsistent Shadow DOM style isolation when onboarding additional native workspaces.',
    recommendation:
      'Consolidated in V2 into apps/career-doc/src/core/shared/shadowDom.ts and reused by Interview Workspace, Career Plan, and Data Steward.',
  },
  {
    id: 'AUD-09',
    category: 'Duplicate Functionality',
    title: 'Split URL safety sanitizers and workspace task-sync logs',
    disposition: 'reorganize',
    status: 'Documented',
    severity: 'low',
    location: 'server.mjs, src/utils/urlSafety.ts, src/career-plan/storage.ts; interview_tasks_v1 & career_plan_tasks_v1',
    evidence:
      'URL protocol validation exists independently in server.mjs (Node ESM) and two client modules. Two independent task-sync logs push items into xelime-career-workspace-v2.learning without a central task coordinator.',
    risk: 'Duplicate learning checklist items across workspaces and diverging URL sanitization edge cases.',
    recommendation:
      'Keep runtime compatibility for existing sync arrays; route future unified tasks through V2 Task Manager and merge client safeHttpUrl calls into src/utils/urlSafety.ts.',
  },

  // 3. Hard-coded application data
  {
    id: 'AUD-10',
    category: 'Hard-Coded Data',
    title: 'Embedded job-search knowledge document and candidate fallbacks',
    disposition: 'reorganize',
    status: 'Documented',
    severity: 'medium',
    location: 'apps/career-doc/src/interview/seedKnowledge.ts (38 KB) & src/interview/storage.ts',
    evidence:
      'A 38 KB Markdown job-search document is compiled inline and shared by Interview Workspace and Career Plan. Fallback candidate identity strings (name, headline, Columbus, OH) reside in interview/storage.ts.',
    risk: 'Updating personal positioning requires a code rebuild when browser records are empty and inflates bundle sizes.',
    recommendation:
      'Move user-editable knowledge baselines into indexed document storage linked from Professional Identity while keeping only minimal generic fallback copy in code.',
  },
  {
    id: 'AUD-11',
    category: 'Hard-Coded Data',
    title: 'Progression taxonomy constants and seeded prior-employment routes',
    disposition: 'preserve',
    status: 'Documented',
    severity: 'low',
    location: 'apps/career-doc/src/career-plan/constants.ts & src/data/{defaultData,stickyNotesData}.ts',
    evidence:
      'Defines 13 progression grade bands (L00–L12), 12 assessment definitions, 12 development codes, 3 initial progression routes, and seeded prior role entries (EMH&T, Team Fishel, Architecture education).',
    risk: 'Structural taxonomy belongs in versioned constants, whereas personal seeded roles can diverge from edited canonical Employment Records.',
    recommendation:
      'Preserve the L00–L12 taxonomy definitions as schema metadata; let Data Steward flag employment mismatches against the canonical profile.',
  },
  {
    id: 'AUD-12',
    category: 'Hard-Coded Data',
    title: 'Heuristic job-scoring regexes and baked-in shell overview fallback',
    disposition: 'extend',
    status: 'Documented',
    severity: 'low',
    location: 'server.mjs (estimateScores, JOB_SOURCES) & public/apps/career-engine/assets/index-4_vyJXAF.js',
    evidence:
      'Remote feed URLs and regex-based job relevance scoring run server-side without reading the user’s live canonical skills. The Main UI Career Plan card embeds static fallback copy prior to the first summary write.',
    risk: 'Job relevance hints lag behind active skill updates or new career lanes.',
    recommendation:
      'Allow optional parameterized skill keywords from the canonical Skills repository when calling /api/ce/search-jobs, and keep the Main UI overview synced via V2 approved summary refreshes.',
  },

  // 4. Inconsistent state management
  {
    id: 'AUD-13',
    category: 'State Management',
    title: '31 fragmented browser storage keys across 6 persistence styles',
    disposition: 'extend',
    status: 'Wrapped by V2 Core',
    severity: 'high',
    location: 'localStorage (31 keys), IndexedDB (icc-reference-documents), /api/career/workspace, optional Firebase',
    evidence:
      'State mixes React Context/reducer (CareerContext.tsx), a custom class store (profileStore.ts), component-local localStorage modules, a serialized JSON envelope (career_engine_standalone_store_v1), IndexedDB document blobs, optional Firebase config, and a flat-file JSON endpoint (data/career-workspace.json) that is not uniformly synced.',
    risk: 'No single layer can answer what changed across workspaces, validate invariants after writes, or recover mid-flight partial syncs.',
    recommendation:
      'Wrap all active storage locations behind the 7 read/write V2 Data repositories without breaking existing keys; plan optional unified server snapshot sync as a follow-up phase.',
  },
  {
    id: 'AUD-14',
    category: 'State Management',
    title: '19 ad-hoc window.CustomEvent channels with no central contract',
    disposition: 'extend',
    status: 'Wrapped by V2 Core',
    severity: 'medium',
    location: 'window ce:* events across index-4_vyJXAF.js, profileStore.ts, interview/, and career-plan/',
    evidence:
      'Workspaces dispatch untyped CustomEvents (ce:profile-synced, ce:compiled-profile-update, ce:propose-profile-update, ce:settings-synced, ce:skills-updated, ce:interview-analytics-updated, ce:career-plan-summary-updated, etc.) with no registry, correlation IDs, subscriber error isolation, or bounded event trace.',
    risk: 'Silent handler failures and difficult cross-workspace race debugging when chained updates trigger cascading re-renders.',
    recommendation:
      'Bridge all existing ce:* browser events into the V2 Event Bus with correlation IDs, try/catch listener isolation, and an inspectable in-memory ring buffer.',
  },

  // 5. Missing interfaces between systems
  {
    id: 'AUD-15',
    category: 'Missing Interfaces',
    title: 'Absence of permission boundary between AI outputs and storage writes',
    disposition: 'extend',
    status: 'Resolved in V2',
    severity: 'high',
    location: 'Cross-cutting AI & storage layer (prior to src/core/)',
    evidence:
      'Only profileStore.ts implemented an ad-hoc AI proposal queue (career_engine_ai_proposals_v1); other modules lacked a shared proposal schema, diff preview, permission policy matrix, or approval token verification before writing records.',
    risk: 'Expanding autonomous AI agents without a central gate exposes trusted career records to silent unintended overwrites.',
    recommendation:
      'Enforced in V2: agents receive deep-frozen read-only snapshots and draft proposals only; the Operations Executor performs mutations exclusively after Permission Manager authorization and validation.',
  },
  {
    id: 'AUD-16',
    category: 'Missing Interfaces',
    title: 'Missing execution audit log, post-write verifier, and recovery journal',
    disposition: 'extend',
    status: 'Resolved in V2',
    severity: 'high',
    location: 'Cross-cutting operations layer (prior to src/core/operations/)',
    evidence:
      'Cross-store mirror mutations neither persisted before/after snapshots for rollback nor recorded write-ahead checkpoints to detect browser interruptions midway through multi-key updates.',
    risk: 'Partial cross-workspace writes leave hidden drift with no reliable trail explaining what triggered the edit.',
    recommendation:
      'Added in V2: persistent Execution History (with snapshot rollback), pre/post Validation checks, persistent Task Queue, and write-ahead Recovery Checkpoints scanned automatically at boot.',
  },
  {
    id: 'AUD-17',
    category: 'Missing Interfaces',
    title: 'No unified Workspace Adapter descriptor for mounted and legacy tabs',
    disposition: 'extend',
    status: 'Resolved in V2',
    severity: 'medium',
    location: 'public/apps/career-engine/ standalone HTML modules & core workspace registry',
    evidence:
      'Main UI, Applications Rail, Career Doc, Interview Workspace, Career Plan, and legacy HTML tools (data-matrix.html, slate-home-xelime.html, preset-panel.html) lacked a standard contract listing mount type, owned domains, emitted events, and navigation triggers.',
    risk: 'Adding new global tabs requires reverse-engineering shell globals and storage assumptions.',
    recommendation:
      'Implemented in V2 Workspace Registry documenting live adapters for the five primary workspaces plus Data Steward, and transparent read-only descriptors for legacy standalone tools.',
  },

  // 6. Data ownership problems
  {
    id: 'AUD-18',
    category: 'Data Ownership',
    title: 'Profile and Employment Records split across four overlapping stores',
    disposition: 'repair',
    status: 'Monitored',
    severity: 'high',
    location: 'career_engine_canonical_profile_v1, career_engine_compiled_profile_v1, career_engine_workspace_v1, xelime-career-workspace-v2',
    evidence:
      'Identity and work experience are mirrored across canonical, compiled, doc-studio, and legacy shell stores. Earlier schema drift (highlights vs. required bullets array on mirrored roles) caused a fatal UI crash in XELIME System.',
    risk: 'Missing arrays, stale headlines, or divergent role dates reappear whenever one surface writes without updating sibling mirrors.',
    recommendation:
      'Designate career_engine_canonical_profile_v1 as single source of truth; use Data Steward to detect mirror drift or missing bullets arrays and queue reversible sync repairs for approval.',
  },
  {
    id: 'AUD-19',
    category: 'Data Ownership',
    title: 'Saved jobs, opportunities, and route assignments split across six keys',
    disposition: 'repair',
    status: 'Monitored',
    severity: 'high',
    location: 'career_engine_saved_jobs_v1, career_engine_columbus_saved_jobs_v1, columbus_jobs_saved_v1, xelime-saved-jobs-v1, career_engine_career_plan_job_routes_v1, xelime-career-workspace-v2',
    evidence:
      'Multiple overlapping saved-job storage keys accumulated across successive job-feed iterations alongside separate job tracker lists and route link maps.',
    risk: 'Users bookmark a role in one tab and cannot see it in another, or accumulate duplicate bookmarks and orphaned Career Plan route links.',
    recommendation:
      'Keep reading all legacy keys via the V2 Job Opportunities repository; use Data Steward’s approval-gated consolidation and orphan-cleanup proposals to normalize records safely.',
  },
  {
    id: 'AUD-20',
    category: 'Data Ownership',
    title: 'Skills duplicated across four records without unified taxonomy mapping',
    disposition: 'reorganize',
    status: 'Monitored',
    severity: 'medium',
    location: 'career_launch_system_db_v2, career_engine_canonical_profile_v1, career_engine_workspace_v1, xelime-career-workspace-v2',
    evidence:
      'Skills Graph proficiency ranks coexist with flat profile skill arrays, Career Doc resume keywords, and legacy shell skills/software lists.',
    risk: 'Case or label mismatches (e.g., Revit vs. Autodesk Revit) inflate false gap alerts during interview analysis.',
    recommendation:
      'Normalize comparisons in the V2 Skills & Qualifications repository and converge on career_launch_system_db_v2 synced into the canonical profile.',
  },
  {
    id: 'AUD-21',
    category: 'Data Ownership',
    title: 'Standalone legacy AI profile proposal queue outside central governance',
    disposition: 'reorganize',
    status: 'Wrapped by V2 Core',
    severity: 'medium',
    location: 'career_engine_ai_proposals_v1 & ce:propose-profile-update in profileStore.ts',
    evidence:
      'profileStore.ts writes incoming profile-update suggestions to its own key isolated from cross-workspace approvals and execution history.',
    risk: 'Users have to check two unrelated approval queues to catch pending profile mutations.',
    recommendation:
      'Read and bridge pending legacy profile proposals directly into Data Steward’s unified Approval Queue with attribution preserved.',
  },

  // 7. Unused code, dependencies, and large assets
  {
    id: 'AUD-22',
    category: 'Unused Code & Assets',
    title: 'Unused animation package and misplaced @types entries in package.json',
    disposition: 'reorganize',
    status: 'Documented',
    severity: 'low',
    location: 'apps/career-doc/package.json (motion, @types/multer, @types/pdf-parse)',
    evidence:
      'Static import audit shows 0 imports of "motion" across apps/career-doc/src/. Both @types/multer and @types/pdf-parse are listed in runtime dependencies instead of devDependencies. Server-only packages (express, multer, pdf-parse, dotenv) exist solely for the secondary apps/career-doc/server.ts.',
    risk: 'Unnecessary dependency install footprint and blurred runtime-vs-dev separation (not removed automatically here to avoid lockfile churn during Core rollout).',
    recommendation:
      'Remove "motion" and move @types/* entries to devDependencies in a dedicated dependency maintenance pass after verifying no external script imports them.',
  },
  {
    id: 'AUD-23',
    category: 'Unused Code & Assets',
    title: 'Archived source HTML uploads and multi-megabyte static portfolio asset',
    disposition: 'reorganize',
    status: 'Documented',
    severity: 'medium',
    location: 'public/apps/career-engine/portfolio-site/index.html (9.2 MB) & public/apps/career-engine/assets/aistudio/',
    evidence:
      'Every npm run build runs recursive cpSync from public/ to dist/, copying a 9.2 MB monolithic portfolio HTML file, 986 KB data-matrix.html, 535 KB viewer.html, and archived standalone HTML uploads (including prototypes already integrated natively).',
    risk: 'Slower builds, larger deployment bundles, and confusion over whether archived HTML uploads are still live code.',
    recommendation:
      'Preserve live static links for now; archive obsolete uploads outside public/ and split embedded data/media out of portfolio-site/index.html once verified unused by host tabs.',
  },

  // 8. Areas where new features could break existing functionality
  {
    id: 'AUD-24',
    category: 'Regression Hotspots',
    title: 'Direct surgical patching of the pre-bundled 1.95 MB outer shell',
    disposition: 'preserve',
    status: 'Monitored',
    severity: 'high',
    location: 'public/apps/career-engine/assets/index-4_vyJXAF.js (1.95 MB) & index-D22LCDC9.css (182 KB)',
    evidence:
      'The outer shell exists only as a minified compiled React bundle in this repository. Native workspaces attach via targeted anchors for tab navigation, host mounting, and Action Desk wiring.',
    risk: 'A single identifier collision, unclosed JSX brace, or missing fallback property disables all 25 tabs simultaneously.',
    recommendation:
      'Keep all new feature logic inside TypeScript modules under apps/career-doc/src/, restrict shell edits to thin mount hooks, and always verify syntax with node --check after editing.',
  },
  {
    id: 'AUD-25',
    category: 'Regression Hotspots',
    title: 'Browser localStorage ~5 MB quota pressure from duplicated snapshots',
    disposition: 'repair',
    status: 'Monitored',
    severity: 'medium',
    location: 'career_engine_interview_sessions_v1, career-progression-workspace-v1, career_engine_standalone_store_v1',
    evidence:
      'With 31 existing keys, embedded 38 KB knowledge text cloned into session version histories, and double-serialization inside career_engine_standalone_store_v1, total storage can silently hit QuotaExceededError.',
    risk: 'Quota exhaustion silently drops new session edits, task updates, or approval records.',
    recommendation:
      'Cap all six V2 operational stores tightly (history <= 150, tasks <= 100, errors <= 80, approvals <= 120), measure live UTF-16 byte usage in Data Steward, and warn honestly whenever usage exceeds 65% of the ~5 MB ceiling.',
  },
  {
    id: 'AUD-26',
    category: 'Regression Hotspots',
    title: 'Dual root (/) and subpath (/apps/career-engine/) bundle loading',
    disposition: 'preserve',
    status: 'Monitored',
    severity: 'low',
    location: 'Dynamic ES module imports inside index-4_vyJXAF.js',
    evidence:
      'Standalone hosting mounts the bundle at / while Slate compatibility hosting serves from /apps/career-engine/. Hard-coded root-relative paths fail in subpath deployments.',
    risk: 'Blank workspace mount screens when switching between standalone and Slate modes.',
    recommendation:
      'Resolve every workspace module strictly via new URL("../<workspace>/<bundle>.js", import.meta.url).href and verify HTTP 200 on both URL prefixes.',
  },
];

export function summarizeAuditDispositions(): Record<AuditDisposition, number> {
  const counts: Record<AuditDisposition, number> = {
    preserve: 0,
    repair: 0,
    reorganize: 0,
    extend: 0,
  };
  for (const item of ARCHITECTURE_AUDIT_ITEMS) {
    counts[item.disposition] += 1;
  }
  return counts;
}

export function renderArchitectureAuditMarkdown(): string {
  const counts = summarizeAuditDispositions();
  const lines: string[] = [
    '# Career Engine — Architecture Inspection & Audit Report',
    '',
    `- **Baseline Version**: ${AUDIT_METADATA.version}`,
    `- **Inspection Date**: ${AUDIT_METADATA.inspectedDate}`,
    `- **Dispositions**: Preserve (${counts.preserve}) · Repair (${counts.repair}) · Reorganize (${counts.reorganize}) · Extend (${counts.extend}) — Total ${ARCHITECTURE_AUDIT_ITEMS.length} items`,
    `- **Observed Storage Keys**: ${AUDIT_METADATA.storageKeyCount} existing browser keys (+ ${AUDIT_METADATA.coreOperationalStoreCount} bounded V2 operational stores)`,
    `- **Observed Legacy Custom Events**: ${AUDIT_METADATA.legacyEventChannelCount} \`ce:*\` channels bridged into V2 Event Bus`,
    '',
    '## Executive Summary',
    '',
    AUDIT_METADATA.summary,
    '',
    'This inspection deliberately avoided rewriting Career Engine. Verified duplicate helpers were consolidated under `apps/career-doc/src/core/shared/`, while existing workspaces, routes, and storage schemas remain intact and are wrapped by the Career Engine V2 Core strangler layer.',
    '',
    '## Disposition Matrix',
    '',
    '| ID | Category | Finding | Disposition | Status | Severity |',
    '| --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of ARCHITECTURE_AUDIT_ITEMS) {
    lines.push(
      `| ${item.id} | ${item.category} | ${item.title} | ${item.disposition.toUpperCase()} | ${item.status} | ${item.severity} |`
    );
  }

  const categories = Array.from(new Set(ARCHITECTURE_AUDIT_ITEMS.map((i) => i.category)));
  for (const cat of categories) {
    lines.push('', `## ${cat}`, '');
    for (const item of ARCHITECTURE_AUDIT_ITEMS.filter((i) => i.category === cat)) {
      lines.push(
        `### ${item.id} — ${item.title}`,
        `- **Disposition**: ${item.disposition.toUpperCase()} · **Status**: ${item.status} · **Severity**: ${item.severity}`,
        `- **Location**: \`${item.location}\``,
        `- **Evidence**: ${item.evidence}`,
        `- **Risk**: ${item.risk}`,
        `- **Recommendation**: ${item.recommendation}`,
        ''
      );
    }
  }

  return lines.join('\n');
}
