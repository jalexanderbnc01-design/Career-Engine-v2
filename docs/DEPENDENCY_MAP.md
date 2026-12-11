# Dependency map

## Directly portable

- `apps/career-engine` static shell, file-browser, portfolio, vendor SQL.js and embedded HTML applications.
- Career Doc source, UI assets, document import/export and non-AI parsing dependencies.

## Requires adaptation

- `server/services/career-engine-ai-routes.js` uses Slate path authority and provider router. `server.mjs` supplies compatible health, workspace and provider-selection endpoints for standalone mode.
- Career Doc Firebase auth/Firestore configuration is intentionally blank in the export. The existing guest/local-storage workflow remains usable; cloud sync is opt-in future work.

## Slate-dependent / not copied

- `CareerEngineWindow.js`, `SlateWindowRegistry.js`, Slate File Browser/Workspace/Evidence authorities, approval pipeline, tool registry and secret store.
- Career Engine bridge services (`ce-misc`, `ce-clay`, `ce-notion`, `knowledge-localfs`) because they persist through Slate data authorities.

## External or optional

- Gemini, Ollama, LM Studio and OpenAI-compatible endpoints are configuration options. Cloud deployments must not presume access to local Ollama or LM Studio.
- Google Drive, Firebase, Clay, Notion, job-provider/network integrations require explicit credentials and future adapters.
