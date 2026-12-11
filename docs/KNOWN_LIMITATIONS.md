# Known limitations

- Main Career Engine source was not present in Slate; the exported shell is its existing production bundle. Changes to it require recovery of the upstream source.
- Slate-only bridge routes, approval/execution system, Workspace, Evidence, File Browser authority, Clay and Notion are not reproduced.
- Firebase authentication/cloud sync and Drive export are disabled until the operator supplies a separately managed configuration.
- AI generation requires an explicitly configured server-side provider. No inference test has been run.
- Rendered browser validation is currently blocked because the approved Slate Browser is configured for a Chromium binary that is absent. HTTP route validation passed; no visual parity claim is made.
