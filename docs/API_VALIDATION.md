# OpenCode API validation

The starter is based on the modular plugin packaging documented by OpenCode:

- Server package export: `.` -> `src/index.ts`
- TUI package export: `./tui` -> `src/tui.tsx`
- Shared SDK dependency: `@opencode/plugin`
- TUI peer dependencies: `@opentui/core`, `@opentui/solid`, `solid-js`

Official documentation:
- https://opencode.ai/docs/build/plugins/
- https://opencode.ai/docs/build/plugins/cli/

Before implementing live context monitoring, verify:

- Which public field contains context-window usage.
- Whether the value is current, estimated, or only available after a response.
- How the context limit is exposed and whether it varies by model.
- Which session events fire for message completion, compaction, and session changes.
- TUI command and panel APIs for the target release.

If the API cannot expose a metric, show it as unavailable and adjust the MVP rather than reading private runtime internals.
