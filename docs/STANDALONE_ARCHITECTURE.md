# Standalone architecture

`server.mjs` is the only runtime host. It serves the extracted shell and subapps, writes standalone workspace data to ignored `data/career-workspace.json`, and exposes provider state without embedding secrets.

Runtime modes:

- `standalone` (default): local JSON workspace persistence and no mandatory Slate, Electron, Firebase or AI provider.
- `slate`: reserved adapter mode; it fails closed for writes until a configured approved Slate adapter is supplied.

The build copies `public/` to `dist/` then compiles the actual Career Doc source into the original internal route.
