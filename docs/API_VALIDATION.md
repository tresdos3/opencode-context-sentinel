# OpenCode API validation

Facts below were verified locally against the installed SDK type declarations. Items not verified at runtime remain marked as unknown.

## Validated environment

- Date: 2026-12-13
- Runtime: `opencode` v2.5.1
- SDK: `@opencode/plugin` 2.5.1, installed with npm (`package-lock.json`, `node_modules`)
- Dependency declarations: `@opencode/plugin` is a required peer `~2.5.1` with an exact devDependency `2.5.1` (remediated 2026-12-15; the earlier `"latest"` drift is gone); all findings are version-specific
- Toolchain: macOS, Node v26.13.1, npm 11.20.0; bun is not installed
- Checks (2026-12-15 re-run): `npx tsc --noEmit` passes; `npx vitest run` passes (16 files, 355 tests; historical - the current suite is 22 files / 606 tests)

## Supported versions (Gate 3, 2026-12-15; declarations updated 2026-12-15)

- Validated stack: OpenCode v2.5.1, `@opencode/plugin` 2.5.1, `@opentui/core` and `@opentui/solid` 0.9.17, `solid-js` 1.9.21. Node 26.13.1 / npm 11.20.0 are the dev toolchain only (Vitest 5.1.2).
- Declared support: `@opencode/plugin` required peer `~2.5.1` with exact dev pin `2.5.1`; `@opentui/core` and `@opentui/solid` `^0.9.17`; `solid-js` `^1.9.12`; `engines.bun >=1.4.4`; `packageManager npm@11.20.0`. 0.9.18 was accepted by `^0.9.17` and loaded in the packed runtime; all other versions are untested.
- The OpenCode host embeds Bun (host engines: bun >=1.4.0; 1.4.4 validated). The plugin is Bun/OpenCode-host only.
- Node cannot load the package: importing the installed package with Node fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` (Node cannot strip types inside `node_modules` and cannot run TSX). There is no build step; shipping raw TS/TSX matches the official OpenCode plugin docs.
- Installed artifact (observed, not archived as a retained artifact): the `npm pack` tarball (20 files, 23,148 bytes at Gate 3; 24,172 bytes after the metadata remediation) was installed into a clean temp project and OpenCode v2.5.1 loaded it from `<gate>/consumer/node_modules/opencode-context-sentinel`. Both TUI commands registered in the palette: "Context Sentinel: context details" (`ctrl+g`) and "Context Sentinel: handoff preview". A bare package-name entry instead triggered a registry install (404, package unpublished), so registry-based `opencode plugin add` cannot work until publication. (Historical counts: the current pack is **25 files / 45,471 bytes**, verified by `npm run check:pack`.)

## Distribution and CI status (updated 2026-12-18)

GitHub-first distribution is the owner decision (D12). Only the documented OpenCode mechanism is recorded; none of it has been exercised for this package: a remote `origin` exists and `main` was pushed at `340da63`, but no tag exists and no push, tag or publish is authorized in this task.

- Install: `opencode plugin add github:tresdos3/opencode-context-sentinel` (bare repository: stays pinned), `...#main` (branch: auto-updates), or a tag/full commit hash (pinned). Documented spec variants also include HTTPS, SSH and npm's `::path:` subdirectory selector.
- Update: `opencode plugin update [target]`; `opencode plugin check` reports; `opencode plugin remove` uninstalls.
- Rollback: re-add the previous tag or full commit hash. If a new version fails to load, OpenCode keeps the previous version running and installed.
- Local path entries must be directories; the Gate 3 load used that form.
- GitHub install, update and rollback remain **UNEXERCISED** for this package. Registry install is impossible while unpublished.

CI: `.github/workflows/ci.yml` has run once. Run #1 on `main` at `340da63` concluded **failure**, with only the consumer-shape audit step failing while the tar exception is unsigned. Later changes, including this R1 pass, are uncommitted in the working tree; a green run on the committed tree is still required.

## Verified facts

### Packaging

1. `@opencode/plugin` exports `.` (server entry), `./tui`, and many others, including `./effect`, `./host`, `./runtime`, `./gui`, and `./gui/*`. `src/index.ts` and `src/tui.tsx` typecheck against `.` and `./tui`; the rest are not used by this project.

### Server plugin context

2. The server plugin `Context` exposes the domains `agent`, `event`, `model`, `session`, `storage`, `tool`, `rpc`, `worktree`, and others. `ctx.storage.set(...)`, used by `src/index.ts`, is valid.
3. `SessionDomain` (`node_modules/@opencode/plugin/dist/promise/session.d.ts:216`) is `list`, `create`, `get`, `remove`, `switchAgent`, `switchModel`, `prompt`, `generate`, `command`, `compact`, `synthetic`, `interrupt`, `update`, `move`, `context`, `form`, `wait`, `instructions`, plus `hook`.

### Telemetry sources

4. Per-message token counts are public: `TokenUsage.Info = { input, output, reasoning, cache: { read, write } }`, with a `total(tokens)` helper.
5. Per-model context window is public: `Model.Info.limit = { context: int, input?: int, output: int }`.
6. Rich context telemetry exists on the OpenCode client: `client.experimental.session.contextUsage(input)` takes `{ sessionID, topItems?, includeText? }` and returns `SessionContextUsage.Info` (schema: `@opencode/schema/session-context-usage`; generated client type `SessionContextUsageInfo` is structurally equivalent). `Info` includes `sessionID`, `throughSeq`, `compacted`, `compactionCount`, `estimatedTotal`, `window: { measured, limit, compactionTrigger?, reserve?, lastOutput, lastReasoning, model? }`, `cache { last, session, misses }`, `media`, `prompt { source: "live" | "estimated", system[], tools[] }`, `buckets[]` (`codemode`, `files`, `shell`, `agents`, `media`, `compaction`, `notices`, `skills`, `agents_global`, `agents_local`, `mcp`, `cm_catalog`, `baseline`, `reasoning`, `chat`), and `steps[]`.
7. Redaction-relevant field detail: `BucketItem` has `id`, `label`, `tokens`, `chars`, optional `ref`, `inTok`, `outTok`, and no `text` field; `text` exists only on `PromptPart` (`prompt.system[].text`, `prompt.tools[].text`) and `RawPart`. `media.dims[]` carries `{ width, height, mime }`, and `RawInfo.parts[]` carries `wire`, `meta?`, and `text?`.
8. Availability nuance: `contextUsage` is not in the server plugin `SessionDomain` (only `wait` and `instructions` are picked from `ExperimentalSessionApi`). The TUI plugin `Context` does expose the full `OpenCodeClient` as `ctx.client` (`node_modules/@opencode/plugin/dist/tui/context.d.ts`), so the TUI part can call it.

### Events

9. Public session events include `session.created`, `session.deleted`, `session.idle`, `session.moved`, `session.forked`, `session.compaction.started`/`delta`/`ended`/`failed`, `session.execution.started`/`succeeded`/`failed`/`interrupted`, `session.model.selected`, among others. There is no `message.*` event family in v2; message-related activity arrives as `session.text.*`, `session.tool.*`, `session.step.*`, and `session.inbox.*` (`event-manifest.d.ts`; `V2Event` in `@opencode/client/dist/promise/generated/types.d.ts`). Server plugins subscribe via `ctx.event.subscribe()`; TUI plugins via `ctx.data.on(type, handler)`.
10. `session.usage.updated` (ephemeral) carries `{ sessionID, cost, tokens: TokenUsage.Info }` and appears in both the installed `V2Event` union and `EventSubscribeInput.types`; it is the only usage event a plugin can subscribe to. `session.usage.recorded` exists as a durable session event in `@opencode/schema` (it adds `source: "title" | "compaction" | "generate"`), and a generated `SessionUsageRecorded` type exists, but it is absent from the installed `V2Event` union and from `EventSubscribeInput.types`. The schema itself notes that event never reaches clients. It therefore cannot drive plugin telemetry in this release.

### TUI

11. The TUI `Context` also provides `data.session.message.list`/`get`, `data.session.get`/`list`, `storage.store` (durable), `storage.memory` (ephemeral), keymap commands, UI slots (`SlotMap`), and theme.
12. Session action surfaces differ: the server `ctx.session` exposes `compact`, `move`, `create`, `prompt`, `interrupt`, `remove`, and others, but not `fork` as a method (the server has only `hook.fork`); the TUI client exposes `ctx.client.session.fork`. This list is a subset. The plugin is advisory-only and never invokes these actions.
13. Rendering is Solid JSX from `@opentui/solid`: a slot claim's `render` returns `JSX.Element` (`context.d.ts:203-235`), and the intrinsic elements are `box`, `text`, `span`, `input`, `select`, `scrollbox`, `code`, `textarea`, `markdown`, `image`, `video`, `ascii_font`, `tab_select`, plus inline `b`/`strong`/`i`/`em`/`u`/`br`/`a` (`@opentui/solid/jsx-runtime.d.ts`). `tsconfig.json` sets `jsx: preserve` with `jsxImportSource: @opentui/solid`.
14. Slot paths in the installed `SlotMap` are `app`, `home.footer`, `home.footer.status`, `prompt.footer`, `prompt.footer.status`, `prompt.footer.file`, `session.composer.top`, `session.panel`, `sidebar.content`, and `sidebar.footer` (`context.d.ts:165-182`). A claim names one absolute path with `prepend`/`append`/`before`/`after`/`replace`, and `render` receives that slot's input reactively.
15. `ctx.ui.panel` is `open(name, { presentation? })`, `close()`, and `current()`; `open` returns a boolean and opens the `session.panel` slot in the current session (`context.d.ts:432-444`). `PanelInput` carries `name`, `sessionID`, `width`, `presentation`, `focused`, `focus()`, `close()`, and `toggleFullscreen()` (`:143-153`).
16. `ctx.keymap.layer(factory)` accepts a `KeymapLayer` with `mode`, `enabled`, `target`, `priority`, `commands`, and `bindings` (`context.d.ts:370-420`). A `KeymapCommand` supports `id`, `title`, `description`, `group`, `enabled`, `bind` (a key string such as `ctrl+g`), `palette`, `slash: { name, aliases?, arguments? }`, `suggested`, and `run` (`:343-369`). The official plugin documentation shows a command with `bind`, `palette`, `slash`, and `bindings` together. `ctx.ui.toast.show({ message })` and the `ctx.ui.dialog` helpers are also available.
17. `ctx.theme` is typed as `ResolvedTheme` from `@opencode/theme/tui`, but `@opencode/theme` is a peer of `@opencode/plugin` and is not installed in this workspace, so no theme keys were relied on; the plugin renders plain text.
18. Loading a TUI-capable package at runtime (OpenCode v2.5.1, isolated environment): a `tui.json(c)` `plugin` entry alone did not load it in this build, while listing the package in `opencode.json` `plugins` loaded both the server and TUI parts. The TUI entry was proven by the palette command and `/context` completion. See `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`.
19. Runtime rendering observed: the footer indicator (`ctx ?`), the details panel (475 event-derived tokens; the window limit was unknown), `/context`, the palette entry, and `ctrl+g` toggling. `Escape` does not dismiss the panel. **Runtime defect (found in Gate 1, fixed after owner authorization):** `contextUsage` calls returned HTTP 400 in that run with a message that `topItems` must be >= 1, while the plugin sent `topItems: 0`; the installed type declares `topItems` optional, so typechecking and unit fakes could not catch it. The fix omits `topItems` entirely. Re-checked against a fully isolated v2.5.1 server: omission returned HTTP 200. In an empty session `topItems=0` also returned 200, so the exact trigger of the Gate 1 400 is context-dependent and not fully explained. Measured non-zero limits, the estimated state, and compaction states remain unverified because the bundled model hit its free limit. Later gate4 run: a non-zero measured limit was observed (see Runtime observations below). See `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`.

### Runtime observations (Gate 1)

These are runtime facts captured during Gate 1 unless marked as inference.

- Measured telemetry (gate4, one prompt, before compaction): `window.measured` 4,960 and `window.limit` 160,000; the panel showed `ctx 3%` / `Context: 5k / 160k (3%)` / `Source: Measured`, while the host sidebar showed 2%. `prompt.source` live is not proven. After compaction the pull showed measured 0 with the same 160,000 limit and `compactionCount` 1.
- Follow-up pull (one read-only pull, no prompt, no compaction) against an API-created empty session: `steps` 0, `estimatedTotal` 5248, `window.measured` 0, `window.limit` 0, `compactionCount` 0, `throughSeq` 6, `prompt.source` `"live"`.
- **H6 (inference, from installed binary strings, not runtime-verified):** the host sidebar percentage is `round((input + output + reasoning + cache.read + cache.write) / limit.context * 100)`, while `contextUsage` `measured` is the last step's prompt (`input + cache.read + cache.write`) and its `limit` is `min(limit.context, limit.input)` when both exist. This explains 3% vs 2% as different denominators, but neither the formula nor the denominator difference has been confirmed at runtime.
- **H11 (inference, from installed binary strings, not runtime-verified):** `measured` is `lastStep?.prompt ?? 0`, so a zero can be a no-step sentinel rather than an empty context. The follow-up payload (steps 0 with `estimatedTotal` > 0) is consistent with sentinel semantics; the specifically post-compaction instance remains INCONCLUSIVE, because the follow-up session had no compaction and the previously compacted session no longer exists. The follow-up `limit` 0 says nothing about the earlier 160k case.
- No-op compaction (HOME-isolated run, one execution, panel kept open): `session.compact` on an empty session was refused by the host with `"Nothing to compact yet"`. The API returned a compaction message object, but this is NOT a successful compaction and must not be cited as one. The panel was polled every second for 18 s and stayed `Compaction: None`, `Source: Unavailable`, `ctx ?`; `compactionCount` stayed 0 and NO lifecycle event was observed. This is host behavior on an empty session plus a test-setup limitation, not a plugin defect.

### Handoff dialog (Gate 2)

Validated against the installed 2.5.1 types plus an isolated TUI run (HOME/XDG-isolated, private server, no provider calls). The plugin's own behavior is documented in `docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md`.

- `ctx.ui.dialog.show(render, onClose?)` resets the dialog options, so `ctx.ui.dialog.set({ size: "xlarge" })` must be called after `show`, not before.
- The `textarea` intrinsic accepts `initialValue`, `focused`, `minHeight`, `onContentChange`, `onSubmit`, and `onKeyDown`, and its ref exposes `plainText`/`setText`; it has no `value` or `maxLength` prop. The 20,000-character cap is enforced by the plugin's validation, not by the host.
- `focused={true}` on the textarea is the focus mechanism; no ref-based focus call is needed.
- The default submit chord is `meta+return`, and `ctrl+enter` is not reliably delivered (observed). The plugin handles `ctrl/meta+return` and `ctrl+o` in `onKeyDown` with `preventDefault`/`stopPropagation`; `ctrl+o` confirmed and closed the dialog at runtime, while `ctrl/meta+enter` delivery in real terminals remains unverified.
- `Escape` closes the dialog through the host's `onClose` callback (the plugin's cancel/dismiss path); observed.
- No clipboard read is exposed; the renderer has only an OSC52 write path, and the plugin does not use it.
- Observed: `/handoff` appeared in slash completion and opened the dialog; it rendered provenance and a 365-character generated draft (valid); typing produced 368 characters (edited, valid); `Escape` cancelled; `ctrl+o` confirmed and closed. The confirmation toast was not captured (unverified), and the confirmed content was not retrievable by design.
- Checks (2026-12-15): `npx tsc --noEmit` passes; `npx vitest run` passes (16 files, 355 tests; historical - the current suite is 22 files / 606 tests).

## Phase 2 consumption map

| OpenCode surface | Adapter | Consumption |
| --- | --- | --- |
| `ctx.data.on("session.usage.updated")` | `adapters/opencode/events.ts` (`mapUsage`) | Sums the five token fields into an event-derived fallback; last-write-wins by `created`; a non-finite total is unusable. |
| `session.compaction.started` / `.ended` / `.failed` | `events.ts` (`mapEvent`) | Compaction progress and count; a usable durable `seq` is required or the event is dropped. |
| `session.idle` / `session.deleted` | `events.ts` (`mapEvent`) | Drops the bounded entry; no tombstone. The TUI then refreshes the *active* session, not necessarily the idle one. |
| `ctx.client.experimental.session.contextUsage({ sessionID, includeText: false })` (`topItems` optional; when provided must be >= 1) | `adapters/opencode/context-usage.ts` | Measured/estimated context pull; reachable only from the TUI client. The plugin omits `topItems`; omission returned HTTP 200 on an isolated v2.5.1 server after Gate 1 found `topItems: 0` rejected in one session. |
| `ctx.session.get({ sessionID })` + `ctx.model.default()` | `adapters/opencode/session-fallback.ts` | Sums session `tokens` against the default model limit; implemented, not wired. |
| Shared finite-number guards | `adapters/opencode/numeric.ts` | Rejects non-finite and negative token/count values. |

Subscriptions are owned by the SDK-free `src/tui-wiring.ts`; `src/tui.tsx` only supplies the client, `ctx.data.on`, and the active-session accessor. The set is exactly `session.usage.updated`, `session.compaction.started`/`ended`/`failed`, `session.idle`, and `session.deleted`. `session.usage.recorded` remains unsubscribable and unmapped.

### Experimental API limits

- `contextUsage` is available only through the TUI `ctx.client.experimental.session.contextUsage`; the server plugin `Context` exposes no `client` and no active-session accessor.
- The TUI active session comes from `ctx.ui.router.current()` only when `route.type === "session"`. Startup, `session.idle`, and `session.deleted` trigger a pull for the active session; a throwing accessor is treated as "no active session".
- The payload's own `sessionID` is not trusted: snapshots are stored and returned under the requested session ID.
- `ctx.session.get` returns `SessionInfo`, which has no context limit. The server `ctx.model` read surface is `list` and `default` (`default` returns `{ location, data }`); `ctx.model.get` does not exist. The limit must be read from `data.limit.context`, so server-side fallback wiring is deferred until a consumer exists.
- These are `experimental.*` surfaces; behavior was validated against OpenCode v2.5.1 and partially against v2.6.1 (Phase 2/3 TUI validation) and may change.

### Phase 3 UI surface

| UI element | Installed API | Use |
| --- | --- | --- |
| Footer indicator | `ui.slot({ append: "prompt.footer.status" })` (`context.d.ts:170,203-235,481`) | Compact `ctx <n>%` text; `~` marks estimates and `?` marks unavailable telemetry. |
| Details panel | `ui.slot({ append: "session.panel" })` plus `ui.panel.open`/`close`/`current` (`:143-153,175,432-444`) | Read-only rows for context, source, confidence, assessment, recommendation, compaction, reasons, and a caveat. Rendered only when `PanelInput.name` matches the plugin's panel. |
| Command, keyboard, slash | `keymap.layer` with one `KeymapCommand` (`bind: "ctrl+g"`, `palette: true`, `slash: { name: "context" }`) (`:343-420`) | Toggles the panel; shows a toast when no session is open. `mode: "global"` so it is reachable everywhere. |

All displayed strings come from the SDK-free `src/application/context-status.ts` (`buildContextStatus`, `buildStatusRows`, `statusCaveat`, `formatTokens`, `formatPercent`), which composes `evaluateContext` and the shared `resolveUtilization`. `src/tui.tsx` only claims slots, registers the command, and renders JSX. The panel performs no session action: no compaction, fork, creation, deletion, or switching.

## Recommended telemetry strategy

- Primary (TUI): `ctx.client.experimental.session.contextUsage` -> `window.measured` against `window.limit`; `prompt.source` distinguishes live from estimated values.
- Fallback: session `tokens` totals (same sum semantics as per-message `TokenUsage.Info`) against `model.default().data.limit.context`.
- Missing telemetry is reported as `unknown`, never as zero.

### Adapter consumption details

`src/adapters/opencode/context-usage.ts` consumes only `sessionID`, `window.measured`, `window.limit`, `window.compactionTrigger`, `compactionCount`, `estimatedTotal`, and `prompt.source`. `window.measured` is preferred over `estimatedTotal`; a limit is kept only when finite and > 0, and token/count fields only when finite and >= 0. Source is `unavailable` when used tokens or limit is missing, `estimated` when `prompt.source` is `estimated` or only `estimatedTotal` is available, otherwise `measured`. A payload `throughSeq` is consumed by the application for staleness but is not mapped into the snapshot; the payload `sessionID` is likewise not trusted, and the requested ID is written over it.

`src/application/telemetry-store.ts` copies snapshots field-by-field from the declared `ContextSnapshot` shape: unknown fields are dropped, numeric values survive only when finite and non-negative, `source` only when a known literal, and flags only when boolean. A snapshot without a non-empty string `sessionId` of at most 256 characters or a finite non-negative `observedAt` is rejected entirely. Session IDs longer than 256 characters are rejected by `events.ts` and by this copy, so an oversized ID cannot be retained on any path.

`src/adapters/opencode/token-usage.ts` provides the shared `sumTokenUsage` helper (`input + output + reasoning + cache.read + cache.write`) used by the session fallback, plus a per-message `mapTokenUsage` used in tests but not wired to live events. A usage object with no usable field is excluded (missing is not zero); with no contributing message the usage is `unavailable`. The sum is an upper-bound estimate: cache reads are added on top of input, and summing per-message inputs overcounts context across messages. Shared finite-number guards live in `src/adapters/opencode/numeric.ts`.

`src/adapters/opencode/session-fallback.ts` combines session `tokens` with the default model's `limit.context`; the source is `fallback` only when both used tokens and a valid limit exist, otherwise `unavailable`.

## Data handling rules (security review)

- Call `contextUsage` with `includeText: false` and omit `topItems` (or send the smallest valid value, `1`); never request more items than needed, and never request or handle `RawInfo` (its parts carry `wire`, `meta`, and `text`). Runtime fact (v2.5.1): `topItems` is optional, but `topItems: 0` was rejected with HTTP 400.
- Pass `Info` through one allowlist adapter and display aggregates only: `window.measured`/`limit`/`compactionTrigger`/`reserve`, `estimatedTotal`, `compacted`, `compactionCount`, `prompt.source`, cache stats, `media.count`/`bytes`, bucket `id`/`tokens`/`count`, step token counts, and model provider/id.
- Never render: `prompt.system[].text`, `prompt.tools[].text`, bucket item `label`/`id`, `ref.messageID`/`partID`/`name`/`toolName`, or `media.dims[].mime`; omit or truncate `sessionID`.
- Never persist, log, or transmit the payload or its text, labels, refs, or IDs: no `console.*`, no files, no network. Keep telemetry ephemeral and bounded in the plugin process (the current store is one in-process Map; no TUI `storage.store`), with LRU/TTL eviction, cleared on `session.deleted`/`session.idle` and plugin unload. Retained snapshots are allowlisted field-by-field, and session IDs longer than 256 characters are rejected.
- Handoff: user-authored fields plus safe aggregates only; session IDs should be omitted or truncated by default. The current formatter still emits the session ID; this gap is tracked in `docs/CLEANUP_TASKS.md` (CLEANUP-2). The document may contain sensitive project details.
- Permissions: read-only telemetry and TUI slots; never call `compact`, `fork`, `prompt`, or `shell`; no network.

## Remaining unknowns

- Whether `experimental.session.contextUsage` behaves as declared at runtime: in Gate 1 one session returned HTTP 400 for `topItems: 0`; after the fix (omit `topItems`) a fully isolated v2.5.1 server returned HTTP 200 with `window.measured: 0` and `window.limit: 0` on an empty session. A non-zero measured limit was later observed in gate4 (4,960 / 160,000), but `prompt.source` live vs estimated, and the exact trigger of the 400, remain unverified. It is experimental and may change.
- Whether the post-compaction measured zero is a no-step sentinel (H11). Sentinel semantics are confirmed only for the follow-up empty-session payload (steps 0 with `estimatedTotal` > 0); the post-compaction instance is inconclusive because that session no longer exists.
- Whether the host sidebar formula (H6) is really `round(token sum / limit.context * 100)`. It is inferred from installed binary strings, not runtime-verified; the 3% vs 2% discrepancy is therefore explained by hypothesis only.
- Whether a manual compaction can complete with the plugin's lifecycle events observed (Gate 1 criterion 3). The HOME-isolated attempt was a host no-op (`"Nothing to compact yet"`) with no events, so this remains unverified and requires real session content.
- Whether the host calls the plugin's `cleanup` and whether `ctx.ui.router.current()` can throw in practice; the wiring handles both defensively but neither is confirmed at runtime.
- Whether `window.measured` reflects live or post-response state in every situation.
- Actual numeric thresholds (`attentionAt` 0.70, `compactAt` 0.85 are provisional defaults in `src/domain/evaluator.ts`) still need owner approval and real telemetry.
- Whether durable `seq` values are globally comparable across compaction kinds; the store assumes they are and accepts equal sequences across different kinds. A forged `Number.MAX_VALUE` seq or `created` can freeze one session's telemetry until TTL expiry (≤ 300 s); this is a local-source, self-healing condition.
- Whether `session.usage.recorded` becomes subscribable in a later release; as installed, it is not.
- TUI rendering behavior at runtime: the footer indicator, details panel, `/context`, palette entry, and `ctrl+g` toggle were observed in Gate 1 (item 19). Slot layout details, whether `render` inputs update reactively as documented, panel focus/close semantics, and keymap conflict resolution remain unverified beyond that observation.
- Whether the Solid JSX shell can be executed in this project's test setup: vitest has no Solid JSX transform and only collects `.test.ts`, so `src/tui.tsx` is untested by the suite; its logic is kept in the tested SDK-free modules.
- Behavior against other OpenCode versions is unknown; runtime-validated on v2.5.1 and partially on v2.6.1, with a declared SDK peer range of `~2.5.1`.

## Rules

- Use public APIs only; do not import internal modules.
- If the API cannot expose a metric, show it as unavailable rather than reading private runtime internals.

Official documentation:
- https://opencode.ai/docs/build/plugins/
- https://opencode.ai/docs/build/plugins/cli/
