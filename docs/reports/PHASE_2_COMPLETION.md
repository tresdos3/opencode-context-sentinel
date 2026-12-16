# Phase 2 Completion Report

- Date: 2026-12-13
- Phase: 2 (OpenCode integration)
- Status: COMPLETE, pending owner acceptance
- Authority: Phase 2 execution authorization from the owner

## Implementation summary

- Domain (`src/domain/telemetry.ts`): SDK-free `TelemetryEvent` union (usage, compaction started/ended/failed, idle, deleted). Scalars only.
- Application: `createTelemetryStore` (single insertion-ordered Map, `maxEntries` 32, `ttlMs` 300 s, LRU on access, lazy sweep, no timers) and `createContextTelemetry` (structural ports; never rejects; error details discarded).
- Adapters (`src/adapters/opencode/`): `events.ts` allowlist normalizer (compaction events require a durable `seq`), `session-fallback.ts`, finite-sum guards in `token-usage.ts`, optional `throughSeq` in `context-usage.ts`.
- TUI: `src/tui-wiring.ts` (SDK-free) owns the six subscriptions, active-session resolution and exception-safe cleanup; `src/tui.tsx` is glue only. `session.usage.recorded` is not subscribed.
- Server: `src/index.ts` unchanged. The fallback path is implemented and tested at module level; server wiring is deferred until a consumer exists.

## Agents used

| Agent | Responsibility |
|---|---|
| api-specialist | Verified the installed declarations: `V2Event` union, TUI session source, `contextUsage`/`model.default` shapes and error semantics |
| typescript-specialist | Implemented all Phase 2 modules and three review-driven fix rounds |
| integration-tester | Two rounds; 143 new tests including fixture redaction and TUI-wiring coverage |
| security-auditor | Hostile-payload harness against the real adapters/store; one Medium, six Low findings |
| code-reviewer | Independent review of the working-tree diff; approve-with-nits, four fixed |
| documentation-writer | Two passes over `API_VALIDATION`, `ARCHITECTURE`, ADR-008, `ROADMAP`, `README` |

## Files

Created: `src/domain/telemetry.ts`, `src/application/{telemetry-store,context-telemetry}.ts`, `src/tui-wiring.ts`, `src/adapters/opencode/{events,session-fallback}.ts`, `tests/fixtures/{clock,fakes,rich-telemetry}.ts`, `tests/unit/{session-state,event-reducer,context-fetch,server-fallback,fixture-redaction,tui-wiring}.test.ts`, `tests/integration/tui-wiring.test.ts`.

Modified: `src/tui.tsx`, `src/adapters/opencode/{context-usage,token-usage}.ts`, `docs/{API_VALIDATION,ARCHITECTURE,DECISIONS,ROADMAP}.md`, `README.md`.

Not touched: `src/index.ts`, `package.json`, dependency versions, `opencode.jsonc`, `docs/CLEANUP_TASKS.md`, `src/domain/evaluator.ts`.

## Verified SDK integration

- `contextUsage` is reachable only from the TUI client and is called with exactly `{ sessionID, includeText: false, topItems: 0 }`.
- `session.usage.updated` drives event telemetry; `session.usage.recorded` exists in `@opencode/schema` but is absent from the installed `V2Event` union, so it cannot be subscribed to. The Phase 0 claim was corrected.
- The server context has no client, no active session and no `model.get`; `model.default` returns `{ location, data }` and `SessionInfo` carries no context limit.
- The active TUI session comes from `ctx.ui.router.current()` when `route.type === "session"`.

## Verification

- `npx tsc --noEmit` - PASS
- `npx vitest run` - PASS (11 files, 234 tests)
- Security review - risks to address, all addressed; accepted risks recorded below
- Code review - APPROVE WITH NITS; every actionable nit fixed
- Cleanup status - CLEANUP-1..4 remain OPEN and untouched

## Review findings and resolutions

1. (Medium, privacy, fixed) A payload-supplied `sessionID` was stored verbatim. Snapshots are now keyed to the requested ID; IDs are length-capped (256) and whitespace-only IDs rejected.
2. (Low, fixed) The store copied snapshots by spread. It now copies declared fields only and rejects snapshots without a valid ID or finite timestamp.
3. (Low, fixed) Finite token fields could overflow to `Infinity` per message, per event, and across messages. All three paths now treat a non-finite total as unusable.
4. (Low, fixed) Cleanup was not exception-isolated and TUI handlers could escape into the host. Wiring is extracted, guarded, and disposes in a `finally`.
5. (Minor, fixed) Pull-to-pull compaction counts could regress 5 to 0. The merge now takes the max of pulled, stored-snapshot and event counts.
6. (Minor, fixed) Event-derived compaction counts were invisible through the read API; they are now surfaced without adding domain fields.
7. (Minor, fixed) Seq-less compaction events were re-counted on replay; the adapter now drops them.
8. (Minor, fixed) The TUI shell had no runtime test; the SDK-free wiring module now covers subscriptions, cleanup and error isolation.
9. (Minor, accepted) `session.idle` refreshes the active session rather than the idle one; intended active-only behavior, documented.
10. (Low, accepted) A forged `MAX_VALUE` sequence or timestamp can freeze one session's telemetry until TTL expiry (<= 300 s). Local-source only and self-healing; documented.

## Remaining limitations

- Runtime host behavior is unverified: whether OpenCode calls cleanup, whether `router.current()` can throw, and the real payload/`seq` shapes. The API is experimental.
- The guards assume globally comparable durable sequences. An equal-seq cross-kind replay (`ended(5)` then a never-seen `started(5)`) can reopen "in progress" until the next ended.
- Unusable stored data is gated on `usedTokens`, so an event-derived fallback counts as usable.
- The token fallback is an upper-bound estimate; thresholds remain provisional.
- No live installation test; no UI beyond wiring; `@opencode/plugin` is still declared as `latest`.

## Proposed Phase 3 scope

Per `docs/ROADMAP.md`: status indicator, details panel with recommendations, and command/keybinding entry points using documented APIs. Server fallback wiring and a real-install smoke test remain prerequisites for release work, not for the status surface.

## Approval requested

Phase 2 is implemented, independently reviewed and green. No commit, push, publish or deployment was performed. Requesting explicit owner approval to begin Phase 3.
