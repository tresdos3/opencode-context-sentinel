# Phase 3 Completion Report

- Date: 2026-12-13
- Phase: 3 (native TUI)
- Status: COMPLETE, accepted by the owner 2026-12-13 (decisions A, B, C below)
- Authority: Phase 3 execution authorization from the owner

## Owner acceptance (2026-12-13)

Phase 3 is formally accepted. Decisions recorded:

- **A. Session-switch refresh gap:** accepted as a known limitation and kept as a follow-up hardening item. No additional event subscriptions without verifying their availability in the installed SDK.
- **B. Theme integration:** plain-text rendering stays until runtime validation confirms layout; theme integration is a separate follow-up, not part of this implementation.
- **C. Keyboard shortcut:** `ctrl+g` stays provisional. The command palette and `/context` remain alternatives. Runtime keymap-conflict testing is required before it is treated as final, and it must not be silently replaced with another unverified shortcut.

The limitations below remain documented. Phase 4 is not authorized.

## Implementation summary

- View model (`src/application/context-status.ts`): SDK-free presentation of one session's context health. `buildContextStatus` composes `evaluateContext` with the snapshot source, confidence, and `resolveUtilization`; `buildStatusRows` produces the details rows; `statusCaveat` explains estimates and missing data; `formatTokens`/`formatPercent` format aggregates only.
- Evaluator (`src/domain/evaluator.ts`): extracted and exported `resolveUtilization` so the displayed percentage and the assessment can never diverge. The extraction preserves the working-tree logic; the only added rule rejects a ratio whose percentage would not be finite.
- Wiring (`src/tui-wiring.ts`): optional `onChange` notification after every ingest and settled refresh; each subscription is registered defensively so one host failure cannot drop the others.
- Shell (`src/tui.tsx`): Solid JSX glue only. Appends a compact indicator to `prompt.footer.status`, appends a read-only details view to `session.panel` (rendered only when the open panel is `context-sentinel`), and registers one keymap command (`ctrl+g`, command palette, `/context`) that toggles the panel, refreshes the active session first, or toasts when no session is open.
- No new telemetry, no persistence, no background service, no session action.

## Verified TUI surface (installed v2.5.1)

- JSX is Solid from `@opentui/solid`; intrinsics `box`, `text`, `span`, etc. (`jsx-runtime.d.ts`). `tsconfig.json` already sets `jsx: preserve` and `jsxImportSource: @opentui/solid`.
- `ui.slot(claim)` takes exactly one placement key; `render` receives the slot input reactively (`context.d.ts:203-235,481`). Slot paths and inputs: `SlotMap` at `:165-182`.
- `ui.panel.open(name, { presentation? })`, `close()`, `current()`; `PanelInput` carries `name`, `sessionID`, `width`, `presentation`, `focused`, `focus()`, `close()`, `toggleFullscreen()` (`:143-153,432-444`).
- `keymap.layer(factory)` with `KeymapLayer` (`mode`, `priority`, `commands`, `bindings`, ...) and `KeymapCommand` (`id`, `title`, `group`, `bind`, `palette`, `slash`, `run`, ...) (`:343-420`). The official plugin documentation shows the same `bind`/`palette`/`slash`/`bindings` pattern.
- `ctx.ui.toast.show({ message })` and the `ctx.ui.dialog` helpers exist.
- Theme keys were not used: `@opencode/theme` is a peer of `@opencode/plugin` and is not installed here, so the views render plain text with verified `box`/`text` options only.

## Files

Created: `src/application/context-status.ts`, `tests/unit/context-status.test.ts`, `docs/reports/PHASE_3_COMPLETION.md`.

Modified: `src/domain/evaluator.ts`, `src/application/telemetry-store.ts`, `src/tui-wiring.ts`, `src/tui.tsx`, `tests/unit/tui-wiring.test.ts`, `docs/{ARCHITECTURE,DECISIONS,API_VALIDATION,ROADMAP}.md`, `README.md`.

Not touched: `src/index.ts`, `package.json`, dependency versions, `opencode.jsonc`, `docs/CLEANUP_TASKS.md`.

## Verification

- `npx tsc --noEmit` - PASS
- `npx vitest run` - PASS (12 files, 260 tests; Phase 2 closed at 11 files, 234 tests)
- Code review (independent) - APPROVE WITH NITS; every actionable item fixed or documented
- Security review (independent) - no material risk; six Low items fixed or documented
- SDK boundary - `@opencode/*` imported only by `src/tui.tsx` and `src/index.ts`
- No `console`, timers, network, fs, env, durable storage, or session-mutating call in `src/`

## Review findings and resolutions

1. (Minor, not applicable) Claimed `resolveUtilization` changed evaluator behavior versus HEAD. The comparison was against the single starter commit, not the uncommitted Phase 1/2 working tree; the extraction keeps the same guards, and all 41 pre-existing evaluator tests pass unchanged. The one deliberate addition (rejecting a non-finite percentage) is documented.
2. (Minor, fixed) Indicator could look measured when confidence was not. Any non-measured source now renders `~`.
3. (Minor, fixed) A missing snapshot reported source `unknown`. It now reports `unavailable` with the no-telemetry caveat.
4. (Minor, fixed) Setup failures could leak subscriptions or slot claims. Each subscription and claim is now guarded, and cleanup remains exception-safe.
5. (Minor, partly addressed) No refresh on session switch. Opening the panel now refreshes first; the footer still updates on the next event, which is documented as a Phase 2 refresh-trigger limit.
6-9. (Nits, fixed) `999_999` now formats as `1M`; the Context row is derived from the same resolved fields as the indicator; `!` is limited to attention/compaction pressure; percentages are truncated so a sub-threshold value can never display a threshold value.
10. (Nit, fixed) One active-session accessor is shared by the wiring and the panel command.
11. (Nit, fixed) Added tests for notification ordering, the rejected-refresh notification, unknown-source indicator/caveat, format boundaries, and `resolveUtilization` directly.
12. (Nit, fixed) Roadmap no longer says Phase 2 is unapproved after marking acceptance.
Security LOW-1..LOW-6 were fixed by the same changes (bounded percentage, non-negative store copy, 256-character cap in the store, guarded panel/toast calls, partial-telemetry caveat, approximate marker). Informational notes: the store remains exception-contained by its callers; `objectiveChanged`/`taskCompleted` are retained because the evaluator consumes them and they are never displayed; CLEANUP-1/2/3/4 were not executed.

## Remaining limitations

- Runtime rendering, slot layout, reactivity as documented, panel focus/close, and keymap conflict resolution for `ctrl+g` or `/context` are verified only at the type level against v2.5.1.
- The Solid JSX shell is not executed by the suite (no Solid JSX transform in this test setup, which collects only `.test.ts`); its logic lives in tested SDK-free modules.
- Session switching without an event does not refresh the footer until the next event.
- `contextUsage` is experimental; real payload shapes and `window.measured` semantics are unverified.
- Theme integration and escape-key handling inside the panel are deferred.
- The package has not been tested in a real OpenCode installation and is not published.

## Proposed Phase 4 scope

Per `docs/ROADMAP.md`: user-editable handoff preview, testing the installed package in a real OpenCode version, and publishing to npm with supported-version documentation. Not started.

## Approval

Phase 3 is implemented, independently reviewed, and green, and the owner accepted it on 2026-12-13 with decisions A, B, and C. No commit, push, publish, or deployment was performed. Phase 4 awaits explicit authorization and has not been started.
