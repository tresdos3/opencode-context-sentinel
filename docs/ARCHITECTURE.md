# Architecture

## Package parts

- `src/index.ts`: server plugin entry, exported as package root. Minimal server stub; telemetry wiring is deferred.
- `src/tui.tsx`: TUI plugin entry, exported as `./tui`. Glue only: builds the client ports, supplies `ctx.data.on` and the active-session accessor, claims two slots, registers two commands (`/context`, `/handoff`), and renders the Solid JSX views.
- `src/tui-wiring.ts`: SDK-free TUI orchestration. Owns the fixed six-event subscriptions, active-session resolution, refresh calls, change notification, and exception-safe cleanup.
- No OpenCode SDK import exists outside `src/tui.tsx` and `src/index.ts`.

## Layers

- `domain/`: SDK-free types, deterministic evaluator, and the shared percentage formatter (`context.ts`, `telemetry.ts`, `evaluator.ts`, `percent.ts`).
- `application/`: use cases over structural ports (`context-telemetry.ts`), bounded telemetry state (`telemetry-store.ts`), the handoff formatter (`handoff.ts`), and the editable handoff preview (`handoff-preview.ts`).
- `adapters/opencode/`: pure structural normalizers for OpenCode payloads (`events.ts`, `context-usage.ts`, `session-fallback.ts`, `token-usage.ts`, `numeric.ts`).
- `src/tui-wiring.ts`: SDK-free host wiring above `application/`; owns subscriptions and lifecycle with no SDK import.
- `src/tui.tsx`: the only JSX file. Claims the footer-status and session-panel slots, registers the keymap commands, and renders plain text from the view model. No business logic.

## Module responsibilities

- `domain/context.ts`: `ContextSnapshot`, `TelemetrySource`, and assessment types.
- `domain/telemetry.ts`: normalized `TelemetryEvent` union for usage, compaction started/ended/failed, idle, and deleted. Carries only session id, token aggregates, `createdAt`, and an optional durable `seq`; the adapter only emits compaction events that have one.
- `application/telemetry-store.ts`: one insertion-ordered `Map` of per-session aggregates, applying events with ordering guards and storing pulled snapshots. It copies snapshots field-by-field from the declared `ContextSnapshot` allowlist, dropping unknown keys and non-finite values, and rejects a snapshot without a string `sessionId` or finite `observedAt`.
- `application/context-telemetry.ts`: `createContextTelemetry` exposes `refreshUsage`, `refreshFallback`, `ingest`, `snapshot`, and `dispose` over structural usage/session/model ports. Refreshes never reject; failures and unusable payloads resolve to `unavailable` and error details are discarded. The pulled payload's own `sessionID` is never trusted: stored and returned snapshots always use the requested ID.
- `adapters/opencode/events.ts`: maps only allowlisted event fields; unknown types and malformed payloads yield `undefined`. Compaction events without a usable durable `seq` are dropped, and session IDs longer than 256 characters are rejected.
- `adapters/opencode/context-usage.ts`: maps the allowlisted `contextUsage` subset; `window.measured` is preferred over `estimatedTotal`.
- `adapters/opencode/session-fallback.ts`: sums session `tokens` against the default model's context limit.
- `adapters/opencode/token-usage.ts`: shared token-sum helper and an unwired per-message mapping.
- `adapters/opencode/numeric.ts`: shared finite-number guards.
- `application/context-status.ts`: the presentation view model. `buildContextStatus` composes `evaluateContext` with the snapshot's source and `resolveUtilization`, and labels confidence (`measured`, `estimated`, `unavailable`). It also applies the unverified-zero display policy: a measured snapshot with `usedTokens` 0 (or a resolved utilization of 0) and `compactionCount > 0` is flagged `zeroUnverified`; when the assessment is healthy it displays level `unknown` and action `inspect`, with exactly one `unverified_zero_after_compaction` reason and a ` - unverified` suffix on the Context row. It never substitutes `estimatedTotal`, never mutates the snapshot, and keeps the source/used/compaction provenance. A true zero without compaction stays Healthy 0%, and task-completed/objective-changed assessments keep their own level and reasons. `buildStatusRows` renders the details rows, `statusCaveat` explains estimates and missing data, and `formatTokens`/`formatPercent` format aggregates (the latter re-exported from `domain/percent.ts`). No SDK import, no JSX.
- `application/handoff-preview.ts`: SDK-free editable handoff preview. `createHandoffPreview` generates the draft with `createHandoff` **without a snapshot** (so the Session metadata section is always `- No session metadata supplied`), and exposes a small state machine: `generated`/`current`/`modified`, validation (`empty`/`too_large` at `HANDOFF_MAX_CHARS` = 20,000 UTF-16 code units), `reset`, `confirm`, `cancel`, and settled no-ops. Only `confirm` on a valid draft yields content. `buildHandoffProvenance` returns the indicator, the six status rows, and the caveat for display above the editor, and `reduceHandoffDialog` maps a confirm/cancel/dismiss event to the next state plus the close and toast actions. It renders nothing, persists nothing, and performs no session action; hostile input (non-string edits, throwing snapshot getters, invalid `maxLength`) is tolerated.
- `domain/percent.ts`: `percentOf`/`formatPercent`, the one truncating percent formatter shared by the evaluator's reason details and the TUI indicator/rows. It adds a `1e-9` epsilon in percent space before flooring to correct binary float error (0.29 -> 29%, 0.6999 -> 69%, 0.70 -> 70%, 0.85 -> 85%), and returns `?`/`undefined` for negative or non-finite input.
- `domain/evaluator.ts`: besides `evaluateContext`, exports `resolveUtilization` so the UI and the assessment always derive the same percentage from a snapshot; reason details use the shared `formatPercent`.
- `src/tui-wiring.ts`: subscribes to exactly `session.usage.updated`, `session.compaction.started`/`ended`/`failed`, `session.idle`, and `session.deleted`; ingests each event, notifies `onChange`, and refreshes the active session on startup and after idle/deleted. A throwing session accessor is treated as "no active session", and `cleanup` attempts every unsubscribe and disposes the store in a `finally`.
- `src/tui.tsx`: builds the `contextUsage` port from `ctx.client.experimental.session.contextUsage`, supplies `ctx.data.on` and `ctx.ui.router.current()`, calls `refreshActive()` once, and returns cleanup. It appends a compact indicator to `prompt.footer.status`, appends a details view to `session.panel` (rendered only when the open panel is `context-sentinel`), and registers two commands: `context-sentinel.details` (`ctrl+g`, palette, `/context`) toggles the panel or shows a toast when no session is open, and `context-sentinel.handoff` (palette, `/handoff`, no keybind) opens the handoff preview dialog.

## TUI surface

- Reactivity: `src/tui-wiring.ts` calls `onChange` after every ingest and settled refresh; `src/tui.tsx` maps that to one Solid signal, and every rendered string is read inside JSX so slot inputs and the signal stay tracked.
- The indicator is compact: `ctx 61%` for measured numbers, `ctx ~61%` for estimates, `ctx ?` when unavailable, with `!` at attention or higher. An unverified zero after compaction shows `ctx 0%?` (or `ctx ?` when utilization cannot be resolved) instead of a healthy-looking `0%`.
- Unverified-zero display policy: only the display is overridden (healthy -> Unknown/Inspect); the numbers, source, and compaction count stay as measured, and the Context row ends in ` - unverified`. It is not applied to estimated sources, to a true zero without compaction, or to stronger assessments (task completed, objective changed).
- The details panel shows context used/limit, source, confidence, assessment, recommendation, compaction state, the evaluator's reasons, and a one-line caveat. Estimated or unavailable telemetry is always labelled as such.
- The handoff dialog (`/handoff` or the palette) is an `xlarge` dialog with read-only provenance above the editor: the indicator, the six status rows, and the caveat from `buildHandoffProvenance`. The editor is a focused, uncontrolled textarea that receives the generated draft once via `initialValue` and is never fed state back, so typing cannot reset the cursor. A live line reads `N / 20000 chars (generated|edited) - valid|empty|over limit`, with the hint `ctrl+o confirm · esc cancel`. Confirm validates the draft: a valid one closes the dialog and shows an info toast, an invalid one keeps it open with a warning toast; Escape or dismiss cancels without a success toast. It is read-only with respect to sessions (no creation, fork, switch, deletion, or compaction), has no persistence, clipboard, or storage, and the confirmed content is not retained after the dialog closes because no destination is authorized.
- Percentages in the indicator, rows, and evaluator reason details come from the same truncating formatter (`domain/percent.ts`), so a value below a threshold never displays the threshold except within the documented ~1e-11 epsilon band.
- No theme keys are used: `@opencode/theme` is not installed in this workspace, so the views render plain text with real `box`/`text` options only.
- No UI surface performs a session action. Fork and new-session advice is informational text from the evaluator; the handoff dialog only previews and validates text.
- Opening the details panel refreshes the active session first. A session switch with no event still leaves the footer empty until the next usage/idle event; the Phase 2 refresh triggers (startup, idle, deleted) are unchanged.

## State bounds

Telemetry lives in a single insertion-ordered `Map` with defaults of `maxEntries: 32` and `ttlMs: 300000`. Access refreshes LRU order; every operation sweeps expired entries lazily. There are no timers and no persistence. Above the entry cap the oldest entry is evicted. `session.idle` and `session.deleted` delete the entry immediately with no tombstone; cleanup calls `clear()`. Session IDs longer than 256 characters are rejected by the adapter and by the store's snapshot copy, so an oversized ID can never be retained. Cleanup is exception-safe: every unsubscribe is attempted even if one throws, and the store is disposed in a `finally`.

## Data flow

- Event path: `ctx.data.on(type, handler)` (owned by `tui-wiring.ts`) -> `telemetry.ingest(event)` -> `mapEvent` -> `store.apply` -> `snapshot`.
- Pull path: `refreshUsage(sessionID)` -> `contextUsage({ sessionID, includeText: false })` -> `mapContextUsage` -> `recordSnapshot(..., throughSeq)`. The payload's `sessionID` is ignored in favor of the requested ID. `topItems` is omitted: it is optional, and the host rejected `0` in one Gate 1 session.
- Fallback path: `refreshFallback(sessionID)` -> `session.get` + `model.default` -> `mapSessionFallback`. This path is implemented and tested but not wired.
- Refresh triggers: startup, plus `session.idle`/`session.deleted` re-resolve and refresh the *active* session.
- Evaluation: `evaluateContext(snapshot)` feeds the TUI view model (`application/context-status.ts`); the handoff preview reuses that view model for provenance but generates its draft without a snapshot. The TUI never acts on an assessment.

## Ordering and freshness

- Compaction events require a usable durable `seq`: the adapter drops `started`/`ended`/`failed` events without one, so a replay cannot double-count them. Usage events have no seq and are ordered by `created`.
- Durable events are accepted when their `seq` is not lower than the global last `seq` and is strictly greater than the last `seq` for their compaction kind; equal sequences across different kinds are therefore accepted.
- `compaction_ended` sets progress false and increments the count even when no `started` event was seen; duplicates at the same seq are idempotent.
- Usage events are last-write-wins by `createdAt`; equal timestamps are accepted. A non-finite five-field token total is treated as unusable rather than stored, so no `Infinity` aggregate enters the store.
- Compaction count merges take the maximum of the pulled count, the stored snapshot count, and the event counter. `telemetry.snapshot()` surfaces an event-derived compaction count when the stored snapshot has none. `compactionInProgress` exists only on the store view (`TelemetryView`), never in `ContextSnapshot`.
- Pulls carry `throughSeq` on the bounded entry. A lower sequence is rejected; equal or higher is stored. A pull that yields no `usedTokens` leaves a usable stored snapshot and its `throughSeq` untouched.
- Residual risks: a forged `Number.MAX_VALUE` durable seq or `created` value can freeze one session's telemetry until TTL expiry (≤ 300 s); this is a local-source, self-healing condition. An equal-seq cross-kind replay (`ended(5)` then a never-seen `started(5)`) can reopen compaction progress until the next `ended`; the guards assume durable sequences are globally comparable; "usable stored data" is gated on `usedTokens`, so an event-derived fallback counts as usable. Idle/deleted refresh the active session, which is not necessarily the idle session.

## Privacy

Only the session id, numeric token aggregates, timestamps, compaction counters, and source labels are retained. Prompt or tool text, labels, refs, message/part ids, models, errors, and costs never enter the domain. The store copies only declared `ContextSnapshot` fields; unknown keys are dropped and invalid required fields reject the whole snapshot. The store does not log, persist, or transmit data.

## Persistence

The telemetry subsystem has no database and no persistence; observations are bounded in-memory state only. Add persistence only after a concrete need is established (ADR-004).

## Important constraint

APIs and events are validated against OpenCode v2.5.1. Re-validate on upgrade. `session.usage.recorded` exists in the schema but is not subscribable in the installed `V2Event` union; see `docs/API_VALIDATION.md`.
