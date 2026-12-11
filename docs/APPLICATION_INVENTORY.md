# Application inventory

| Application | Export path | Classification | Notes |
|---|---|---|---|
| Career Engine shell | `public/apps/career-engine` | Directly portable | Existing production Vite bundle; served at the standalone root. |
| Career Doc | `apps/career-doc` | Requires adaptation | Actual integrated upstream React/Express source; built to `dist/apps/career-engine/doc-studio`. Guest/local persistence works without Firebase credentials. |
| Career File Browser | `public/apps/career-engine/file-browser` | Directly portable | Existing bundled subapplication. |
| Portfolio Site | `public/apps/career-engine/portfolio-site` | Directly portable | Existing static subapplication. |
| Launch system, data matrix, presets, settings, Xelime home | `public/apps/career-engine/*.html` | Directly portable | Embedded HTML applications retained as source assets. |
| Slate window host | `ui/shell/.../CareerEngineWindow.js` | Slate-dependent | Replaced in standalone by `server.mjs`; not copied. |

Excluded: user workspace snapshots, job/application records, Clay and Notion runtime stores, logs, secret stores, OAuth/Firebase configuration, and AI Studio prototype assets pending redistribution review.
