# Career Engine V2 — Phase 2 External Test Specification

This specification pairs with the standalone Node automated suite at `tests/phase2/core-phase2.test.ts` and can be executed locally or inside Codex / VS Code without modifying application source files.

## Automated Execution Command

```bash
npx --prefix apps/career-doc tsx --test tests/phase2/core-phase2.test.ts
```

Optional full workspace static check & build:

```bash
npm run verify
```

---

## Automated Unit & Integration Test Matrix (`tests/phase2/core-phase2.test.ts`)

| Test ID | Phase 2 Task | Scenario | Key Assertion |
| --- | --- | --- | --- |
| `T-P2-01` | P2-01 | Canonical vs. legacy mirror field diff & selective override execution | Canonical wins by default; overriding `headline` to `keep-legacy` preserves legacy headline while syncing `fullName` and enforcing missing `bullets[]` array repair; post-check passes and rollback restores prior raw JSON byte-for-byte. |
| `T-P2-02` | P2-02 | Event scheduler dedupe, unauthorized filtering, and loop suppression | Unauthorized channel returns `ignored`; rapid identical burst within `800ms` returns `deduplicated`; event carrying executor correlation ID or arriving during `setInspectionActive(true)` / cooldown returns `suppressed-loop`; dirty domains coalesce into one callback on `flush()`. |
| `T-P2-03` | P2-03 | Bounded multi-step AI task planning | `buildTaskPlanFromAllFindings()` caps total steps at `<= 6`, populates all 10 required fields per step, orders dependent steps properly (DAG), and generates valid drafts for both step-by-step and scoped plan approval modes. |
| `T-P2-04` | P2-04 | Specialist agent structured JSON validation & guardrails | Valid JSON passes as `validated-ai`; malformed JSON normalizes cleanly to `fallback-normalized` with deterministic arrays; summary asserting `"I have updated your profile"` is rejected and replaced with grounded deterministic fallback. |
| `T-P2-05` | P2-05 | Persistent finding lifecycle reconciliation & history | Newly detected finding enters `open`; user transition moves to `acknowledged` with note; linked plan/proposal moves state to `planned`/`in-approval`; disappearing on re-inspection transitions to `resolved`; reappearing reopens to `open` preserving chronological `resolutionHistory`. |
| `T-P2-06A` | P2-06 | Proposal revision invalidates stale authorization | Revising a proposal increments `revision` (`1 -> 2`), appends to `revisions[]`, updates diff lines from field selections, and strips prior `authorization` token; executor blocks execution against stale revision token. |
| `T-P2-06B` | P2-06 | Default 7-day proposal expiration & cancellation blocking | Enqueued proposal defaults to `expiresAt ≈ createdAt + 7 days`; past-due proposal transitions to `expired` during `sweepExpiredProposals()` and cannot execute until `refreshAndReopenProposal()`; cancelled proposals record history with `outcome: 'cancelled'` and block execution. |
| `T-P2-06C` | P2-06 | Bounded scoped plan execution & halt-on-first-failure | Single scoped `execute-task-plan` proposal runs multiple authorized domain steps under one `ApprovalScope` (`kind: 'bounded-plan'`), records `stepResults[]`, clears checkpoint on success, and halts immediately while retaining a rollback checkpoint when a step precondition fails. |
| `T-P2-07` | P2-07 | Intelligence Inbox deduplication & read controls | Duplicate `dedupeKey` does not create duplicate items; `unreadCount()` reflects real items; `setRead()`, `markAllRead()`, and `clearRead()` persist accurately. |
| `T-P2-08` | P2-08 | Professional Identity Intelligence (#42) | Flags `missing-start-date`, `reversed-range`, `overlap`, and `gap` (> 4 months); maps skills evidenced inside canonical bullets vs. unreferenced skills; surfaces Career Doc resume versions. |
| `T-P2-09` | P2-09 | Job Intelligence (#26) | Merges saved jobs across overlapping keys with duplicate clusters, extracts explicit skills from saved posting text, refuses to invent requirements for empty descriptions (`hasPostingText: false`, `readinessState: 'missing-posting-text'`), and emits transparent `rankRationale`. |
| `T-P2-10` | P2-10 | Application Prep Intelligence (#04) manual-only enforcement | Draft attaches verbatim canonical bullets and locks `submissionMode: 'manual-only'`; validation and repository both reject tampered non-manual payloads (`submissionMode: 'auto-submit'`). |
| `T-P2-11` | P2-11 | Foreground task queue retry cap, cancellation & reload recovery | Retries increment `attemptCount` up to `maxRetries = 3` and refuse a 4th attempt; cancelling transitions queued/waiting tasks to `cancelled`; unfinished `running` checkpoints transition to `interrupted` on `scanAndMarkInterrupted()`; retrying a failed write task re-opens the proposal in `pending` instead of bypassing approval. |

---

## Manual Browser UI Verification Checklist

These end-to-end checks require an interactive browser session at `http://localhost:3000`:

1. Confirm all 25 global navigation tabs remain accessible and switching into **Data Steward** renders cleanly inside the main frame with zero console errors or horizontal overflow.
2. Confirm the flat matte Graphite sidebar displays all 10 single-line sections (`Overview`, `Inbox`, `Approvals`, `Findings`, `Task Plans`, `Readiness Hub`, `Agents`, `Operations`, `Permissions & Core`, `Architecture Audit`).
3. Verify the right-hand **Action Desk** indicator reflects pending approval count and quietly shows `· N unread` when Intelligence Inbox contains unread entries.
4. In **Readiness Hub → Identity (#42)**, toggle a legacy mirror field override checkbox/select, click **Queue mirror sync**, confirm the **Approvals** revision editor recalculates the diff, click **Save rev 2**, then approve and verify rollback inside **Operations → Execution history**.
5. In **Task Plans**, draft a plan from active findings and test both **Queue step-by-step** and **Queue scoped plan approval** (confirming scoped step list and expiry countdown display).
6. Confirm expired proposals show **Refresh & reopen** and do **not** render an active **Approve & run** button.
7. In **Readiness Hub → Jobs (#26) → Application Prep (#04)**, confirm empty-description postings display `Posting text unavailable`, draft a manual-only package, export Markdown, and verify saving queues through **Approvals**.
8. In **Agents**, test **Run coordinated review** against a live local/remote AI endpoint (Ollama / OpenAI-compatible) if configured, or verify graceful fallback to `deterministic-structured`.
9. Trigger a profile edit in a second browser tab on the same origin and verify cross-tab `storage` event debouncing increments **Event scheduler** counters in **Permissions & Core** without infinite re-inspection loops.
