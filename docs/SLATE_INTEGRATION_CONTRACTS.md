# Career Engine V2 — Slate Integration Contracts (v1.0.0)

**Target Runtime:** Career Engine V2 (`v2.3.0`)
**Source Module:** `apps/career-doc/src/core/slate/slateAdapters.ts`
**Contract Constant:** `SUPPORTED_SLATE_CONTRACT_MAJOR = 1`, `CURRENT_SLATE_CONTRACT_VERSION = '1.0.0'`
**Read-Only Status UI:** Data Steward → `Permissions & Core` → `Slate Integration` (`SlateIntegrationSubView`)

---

## 1. Design Principles

1. **Standalone by default:** `SlateAdapterRegistry` boots with `operatingMode = 'standalone'` and all 9 adapters disabled (`status: 'disabled-standalone'`, `ownership: 'career-engine-standalone'`). Career Engine V2 runs completely independently inside Google AI Studio without any Slate runtime present.
2. **Explicit opt-in registration:** No adapter is discovered via speculative globals or network probes. An external Slate host must explicitly invoke `register(adapter)` and transition `setOperatingMode('slate-integrated', { localApprovalActive, localExecutionActive })` with at least one compatible, enabled adapter.
3. **Zero direct mutations to Slate:** Contracts define narrow, typed, optional interface hooks only.
4. **Major-version compatibility guard:** Only adapters whose `contractVersion` begins with major version `1.` (`SUPPORTED_SLATE_CONTRACT_MAJOR = 1`) may activate. Registration of an incompatible version (for example `2.0.0`) returns `{ ok: false, reason }`, stores the adapter forcibly disabled (`enabled: false`), and reports `status: 'incompatible-fallback'`.
5. **Safe capability probe fallback:** When `getActiveAdapter(id)` (or `getSnapshot()`) evaluates an enabled adapter in `slate-integrated` mode and that adapter implements `probe()`, any `{ ok: false }` return value or thrown exception safely returns `null` so Career Engine immediately falls back to its standalone service.
6. **Single-authority enforcement:** `setOperatingMode('slate-integrated', options)` rejects activation whenever:
   - `slate-approval-manager` is enabled **and** `options.localApprovalActive` is `true` (prevents duplicate approval inboxes).
   - `slate-automation-manager` is enabled **and** `options.localExecutionActive` is `true` (prevents concurrent write executors).
   - Zero compatible enabled adapters are registered (remains in `standalone`).
7. **Auto-revert on unregister:** Calling `unregister(id)` while in `slate-integrated` mode automatically reverts `operatingMode` to `standalone` when no active adapters remain.

---

## 2. Operating Modes & Status Lifecycle

- **Operating Modes (`SlateOperatingMode`):**
  - `'standalone'` (default) — Career Engine owns approvals (`career-engine`) and write execution (`career-engine`).
  - `'slate-integrated'` — Active only after explicit host registration, version validation, single-authority check, and `>= 1` enabled compatible adapter. Any adapter not enabled keeps its standalone fallback.
- **Adapter Status Values (`SlateAdapterStatusRow.status`):**
  - `'disabled-standalone'` — Not registered, registered while disabled, or runtime is in `standalone` mode.
  - `'active-slate'` — Runtime is `slate-integrated`, adapter is registered with `enabled: true`, major version is `1.x`, and `probe()` (if supplied) succeeded.
  - `'incompatible-fallback'` — Major version does not match `1.x`, or `probe()` returned `{ ok: false }` / threw. Standalone service remains authoritative.
  - `'blocked-dual-authority'` — Reserved status styling for single-authority rejection reporting.

---

## 3. Typed Adapter Contracts (9 Surfaces)

Every adapter extends `SlateAdapterContract` (`id`, `contractVersion`, `enabled`, `capabilities`, optional `probe?: () => { ok: boolean; detail: string }`).

| # | Adapter ID | Interface | Optional Method Signatures | Required Permissions | Standalone Fallback |
| --- | --- | --- | --- | --- | --- |
| 1 | `slate-ai` | `SlateAiAdapter` | `complete({ systemPrompt, userPrompt, timeoutMs, roleLabel?, signal? }) => Promise<{ text, providerLabel, latencyMs } \| null>` | `ai:complete-readonly` | Shared local `aiCompletion` gateway + deterministic fallback |
| 2 | `slate-approval-manager` | `SlateApprovalManagerAdapter` | `submitForApproval({ proposalId, title, domain, riskTier, summary }) => Promise<{ accepted, externalTicketId? }>` | `approvals:submit`, `approvals:read-decision` | Career Engine `ApprovalSystemStore` (default sole authority) |
| 3 | `slate-automation-manager` | `SlateAutomationManagerAdapter` | `dispatchAuthorizedAction({ proposalId, actionType, authorizationToken, targetKeys }) => Promise<{ ok, detail }>` | `automation:execute-authorized` | Career Engine `OperationsExecutor` (default sole authority) |
| 4 | `slate-calendar` | `SlateCalendarAdapter` | `proposeReminder({ title, isoDate, notes, sourceRef }) => Promise<{ scheduled, eventId? }>` | `calendar:propose-event` | Local follow-up cadence indicators + copyable templates |
| 5 | `slate-notes` | `SlateNotesAdapter` | `exportNote({ title, markdown, tags }) => Promise<{ saved, noteId? }>` | `notes:write-export` | Local Markdown / JSON clipboard copy & file download |
| 6 | `slate-workspace` | `SlateWorkspaceAdapter` | `navigateSurface({ surfaceId, itemId? }) => boolean` | `workspace:navigate` | Host shell tab bridge + same-origin `postMessage` deep-links |
| 7 | `slate-data-manager` | `SlateDataManagerAdapter` | `readNamespace(key) => string \| null`; `writeNamespace(key, value, authorizationToken) => void` | `data:read-career-namespace`, `data:write-authorized` | Browser `localStorage` repositories + JSON backup/restore |
| 8 | `slate-regimen` | `SlateRegimenAdapter` | `publishChecklistItems({ groupTitle, items }) => Promise<{ publishedCount }>` | `regimen:publish-checklist` | Career Plan milestones + manual prep checklists |
| 9 | `slate-host` | `SlateHostAdapter` | `hostVersion?: string`; `notify(kind, message) => void` | `host:lifecycle`, `host:notify` | Standalone Google AI Studio browser frame bridge |

---

## 4. Runtime Registry Methods

Exposed on `CareerEngineCoreRuntime` (`apps/career-doc/src/core/core/lifecycle.ts`) and backed by `this.slateRegistry`:

- `getSlateRegistry(): SlateAdapterRegistry`
- `registerSlateAdapter(adapter: AnySlateAdapter): { ok: boolean; reason: string }`
- `setSlateOperatingMode(nextMode: SlateOperatingMode, options?: { localApprovalActive?: boolean; localExecutionActive?: boolean }): { ok: boolean; mode: SlateOperatingMode; reason: string }`
- Registry helpers: `getOperatingMode()`, `unregister(id)`, `getActiveAdapter(id)`, `hasCapability(id, capability)`, `getSnapshot()`.

Inside the Data Steward UI, `SlateIntegrationSubView` renders `snapshot.slateRegistry` strictly **read-only** so users in standalone mode cannot accidentally enable unbacked external bridges or bypass local approval governance.
