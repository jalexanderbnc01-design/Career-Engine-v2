# Synchronization guide

Run `npm run check:dependencies`, `npm run check:portability`, and `npm run scan:secrets` before proposing a transfer.

- `scripts/export-from-slate.mjs` is intentionally report-only. Review source ownership and copy through a reviewed extraction change.
- `scripts/import-to-slate.mjs` is approval-gated and never modifies Slate automatically.
- Every import proposal must include changed files, provider/storage effect, data migration, test evidence, rollback and explicit operator approval.
