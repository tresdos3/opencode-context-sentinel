# Roadmap

## Phase 0 — API discovery and scope
- [x] Validate server and TUI plugin contracts against OpenCode v2.5.1.
- [x] Identify exact context usage/token fields and lifecycle events.
- [x] Confirm supported compact/fork/new-session actions (server and TUI surfaces differ; see `docs/API_VALIDATION.md`).
- [x] Approve the MVP and thresholds (approved 2026-12-13; thresholds provisional pending real telemetry).

## Phase 1 — Domain core
- [x] Define context snapshot and assessment types.
- [x] Implement baseline explainable evaluator.
- [x] Add unit tests for thresholds and missing telemetry.
- [ ] Add tests for growth-rate observations once telemetry is known.

## Phase 2 — OpenCode integration
- [x] Read live context/session metadata through public APIs.
- [x] Normalize missing and partial telemetry.
- [x] Add fixtures and integration tests.
- [x] Owner acceptance (accepted 2026-12-13).

Implemented in the TUI plugin: the SDK-free `src/tui-wiring.ts` owns the six session-event subscriptions and lifecycle, feeding a bounded in-memory store, and the active session's `contextUsage` is pulled on demand. Pulled snapshots are sanitized and keyed to the requested session ID, compaction events require a durable `seq`, and cleanup is exception-safe. The server fallback is implemented but not wired. Phase 2 is accepted but not released.

## Phase 3 — Native TUI
- [x] Add status indicator (`prompt.footer.status`, compact and unobtrusive).
- [x] Add details panel and recommendations (`session.panel`, read-only, with source and confidence).
- [x] Add command/keybinding entry points using documented APIs (`ctrl+g`, command palette, `/context`).
- [x] Owner acceptance (accepted 2026-12-13; `ctrl+g` provisional, plain text retained, refresh gap accepted).

Implemented: the SDK-free `src/application/context-status.ts` builds every displayed string from the evaluator; `src/tui.tsx` only claims slots, registers the command, and renders JSX. No session actions, no persistence, no new telemetry collection. Phase 3 is accepted but not released.

## Phase 4 — Handoff and release
- [x] Add initial handoff formatter.
- [ ] Add user-editable handoff preview (implemented in Gate 2; accepted as PARTIAL 2026-12-15).
- [ ] Test installed package in real OpenCode.
- [ ] Publish npm package and document supported versions.

## Phase 4 — Testing and hardening
- [ ] Gate 1: real runtime validation — **ACCEPTED AS PARTIAL** (2026-12-14); Phase 4 is not complete. Gate 3 awaits explicit owner authorization.
  Observed in OpenCode v2.5.1: loading via `opencode.json`, footer `ctx ?`, panel (one state), `/context`, palette, `ctrl+g`, `Escape` does not dismiss, clean host unload; the session-switch refresh gap was reconfirmed. In the post-reset gate4 run (one prompt): measured 4,960 / 160,000 with `Source: Measured` and footer `ctx 3%`, then exactly one manual `session.compact` call (the compaction is itself a model call; host-completed, plugin event delivery not observed). Criterion verdicts: 1 PASS; 2 PASS for measured-source labelling only (host 2% vs panel 3% unexplained); 3 UNVERIFIED; 4 and 5 PARTIAL/UNVERIFIED.
  **Runtime defect FIXED (owner-authorized):** `topItems: 0` was rejected in Gate 1; the plugin now omits `topItems` (optional per the installed type). Omission returned HTTP 200 on a fully isolated v2.5.1 server; a regression test was added.
  **Product remediation (owner-approved, implemented and tested):** one truncating percent formatter (`src/domain/percent.ts`) shared by evaluator reason details and the TUI indicator/rows, plus an unverified-zero display policy: a measured zero after compaction shows `ctx 0%?` / Unknown / ` - unverified` instead of Healthy 0%, without substituting an estimate. `npx tsc --noEmit` passes; `npx vitest run` passes (14 files, 305 tests).
  **Follow-up pull (read-only, no prompt, no compaction):** on an API-created empty session: steps 0, estimatedTotal 5248, measured 0, limit 0, compactionCount 0, throughSeq 6, prompt.source "live". It confirms no-step sentinel semantics (H11) only for this payload; the post-compaction instance remains inconclusive because that session no longer exists.
  **HOME-isolated run (one execution, panel kept open):** `session.compact` on an empty session was refused by the host ("Nothing to compact yet"); the panel stayed `Compaction: None` / `Source: Unavailable` / `ctx ?` for 18 s and no lifecycle event was observed. Criterion 3 remains UNVERIFIED; this is host behavior plus a test-setup limitation, not a plugin defect.
  Remaining unverified under the PARTIAL acceptance: a successful manual compaction with observed plugin event delivery, correct post-compaction state, and no stuck state (needs real session content, sub-second capture or redacted host logs). Gate 3 awaits explicit owner authorization.
  **Scoped PARTIAL acceptance (ACCEPTED AS PARTIAL, 2026-12-14):** the owner accepted the reduced criterion 3 scope, verbatim: "Compaction started-event delivery is verified; host-side completion is verified; compaction ended-event delivery remains unverified." Ended-event delivery remains unverified. Gate 3 awaits explicit owner authorization.
  See `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`.
- [ ] Gate 2: user-editable handoff preview — **ACCEPTED AS PARTIAL** (2026-12-15), not PASS; limitations and deferred work remain open. Gate 3 awaits explicit owner authorization. See `docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md`.
- [ ] Gate 3: release readiness — **ACCEPTED AS PARTIAL** (2026-12-15), not PASS. Phase 4 remains INCOMPLETE. Artifact, clean install and installed load in OpenCode v2.5.1 validated; metadata, dependency pinning, peer ranges, engines, advisories and prepack checks remain outstanding. Release remediation requires separate owner authorization; no release was made and none is authorized. See `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`.

## Deferred follow-ups (owner-accepted, not scheduled)

- Session-switch refresh: the footer may stay empty after switching sessions until the next usage or idle event. Do not add event subscriptions without verifying their availability in the installed SDK.
- Theme integration: the TUI renders plain text until runtime validation confirms layout; theme keys were never validated (`@opencode/theme` is not installed here).
- Keymap conflict testing: `ctrl+g` is provisional until tested against the host's bindings at runtime; the command palette and `/context` remain alternatives.
- Runtime validation in a real OpenCode installation (also blocks Phase 4 release work).

Historical note: the `14 files, 305 tests` figure above is from 2026-12; the current suite is 22 files / 606 tests.
