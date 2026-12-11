# Extraction report

## Source boundary

Extracted on 2026-12-11 from `E:/slate/slate` into this independent repository. Slate was not modified.

Included: existing Career Engine shell, file browser, portfolio, embedded HTML applications, SQL.js vendor assets, and the actual Career Doc source imported from `xelimedesign/Career-Engine-doc` commit `f93f2a4fa159a9205a3b71e11373a29a92afc925`.

Excluded: all Career Engine runtime data, personal documents, workspace snapshots, application/job records, logs, secret stores, OAuth credentials, original Firebase configuration and the detected embedded Google API key.

## Validation record

- Dependency-map, portability and secret scans pass before commit.
- Clean clone installation/build/runtime verification is performed after committing this branch and recorded with its result in the commit history/report update.
- No AI inference is performed. Per Slate policy, any future test must explicitly use Ollama with `gpt-oss:20b`; cloud hosting cannot presume local connectivity.
