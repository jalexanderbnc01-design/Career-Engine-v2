# Extraction report

## Source boundary

Extracted on 2026-12-11 from `E:/slate/slate` into this independent repository. Slate was not modified.

Included: existing Career Engine shell, file browser, portfolio, embedded HTML applications, SQL.js vendor assets, and the actual Career Doc source imported from `xelimedesign/Career-Engine-doc` commit `f93f2a4fa159a9205a3b71e11373a29a92afc925`.

Excluded: all Career Engine runtime data, personal documents, workspace snapshots, application/job records, logs, secret stores, OAuth credentials, original Firebase configuration and the detected embedded Google API key.

## Validation record

- Dependency-map, portability and secret scans pass.
- A fresh clone of `codex/career-engine-v2-extraction` installed with standard `npm install` (350 packages, 0 audit vulnerabilities), passed `npm run verify`, and served all retained routes with HTTP 200.
- Standalone workspace persistence completed a synthetic save/reload round trip through `POST` and `GET /api/career/workspace`.
- Rendered browser validation is blocked: the approved Slate Browser cannot initialize because its configured Chromium binary is absent. This has not been substituted with Chrome or Edge.
- No AI inference is performed. Per Slate policy, any future test must explicitly use Ollama with `gpt-oss:20b`; cloud hosting cannot presume local connectivity.
