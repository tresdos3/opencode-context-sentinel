# Phase 1 Completion Report

- Date: 2026-12-13
- Phase: 1 (telemetry adapter and evaluation foundation)
- Status: COMPLETE, pending owner acceptance
- Authority: Phase 1 execution authorization from the owner

## Implementation summary

- Domain (`src/domain/`): added `TelemetrySource` (`measured | estimated | fallback | unavailable`) and optional `source` / `compactionTrigger` snapshot fields. No SDK types.
- Evaluator: thresholds stay centralized (0.70 attention, 0.85 compact, `>=`, compact first). Non-finite, negative, or zero-limit telemetry now yields `unknown`; a true zero usage with a valid limit stays `healthy`. Explicit `utilization` shadows token ratio. Ratio > 1.0 stays `consider_compaction`.
- Adapters (`src/adapters/opencode/`): pure structural mappings, no SDK imports, injected `observedAt`, no mutation/logging/persistence/network.
  - `context-usage.ts`: consumes only `window.measured`, `window.limit`, `window.compactionTrigger`, `compactionCount`, `estimatedTotal`, `prompt.source`.
  - `token-usage.ts`: fallback sum of `input + output + reasoning + cache.read + cache.write`; messages with no usable field are excluded, so missing data is never a zero.
  - `numeric.ts`: shared finite-number guards.

## Agents used

| Agent | Responsibility |
|---|---|
| api-specialist | Verified the `contextUsage` contract, reachability (TUI only), error and missing-data semantics |
| software-architect | Reviewed the adapter/domain boundary and module layout |
| test-strategist | Defined the scenario matrix, boundary values, fixtures |
| typescript-specialist | Implemented the domain, evaluator and adapters; fixed the review finding |
| unit-tester | Wrote 91 tests across 4 files |
| code-reviewer | Independent review; one required finding, resolved |
| documentation-writer | Updated the five project documents and ADR-007 |

## Files

Created: `src/adapters/opencode/{numeric,context-usage,token-usage}.ts`, `tests/unit/{context-usage,token-usage}.test.ts`, `tests/integration/adapters-evaluator.test.ts`, `docs/CLEANUP_TASKS.md`, execution reports.

Modified: `src/domain/context.ts`, `src/domain/evaluator.ts`, `tests/unit/evaluator.test.ts`, `docs/{API_VALIDATION,ARCHITECTURE,DECISIONS,ROADMAP}.md`, `README.md`.

Not touched: `package.json`, `src/index.ts`, `src/tui.tsx`, `opencode.jsonc`, dependency versions.

## Verified SDK integration

- `client.experimental.session.contextUsage({ sessionID, topItems?, includeText? })` returns the `SessionContextUsage` payload; only the TUI part can reach it (`ctx.client`). The server fallback is per-message `TokenUsage.Info` plus `Model.Info.limit.context`.
- Missing or invalid values are sanitized at the adapter boundary and never coalesced to zero.

## Verification

- `npx tsc --noEmit` - PASS
- `npx vitest run` - PASS (4 files, 91 tests)
- Code review - CHANGES NEEDED, then resolved and re-verified (privacy review clean)

## Review findings and resolutions

1. (Medium, fixed) `messageTotal` coerced messages without usable fields to `0`, producing a false `healthy`. Now excluded; regression test added.
2. (Low, deferred) Cross-message fallback sum overcounts context; documented as an upper bound, revisit with real data.
3. (Low, deferred) Invalid explicit `utilization` suppresses a valid token ratio; current behavior is intentionally conservative.
4. (Low, deferred) `TelemetrySource` mixes numeric provenance with `prompt.source`; refine after observing real payloads.
5. (Low, deferred) Duplicated guards across layers (accepted by the architecture review); `DEFAULT_EVALUATOR_CONFIG` remains mutable.
6. (Low, deferred) Assessment reasons do not record telemetry source; candidate for the Phase 3 UI work.

## Remaining limitations

- No live wiring, event subscription, or captured real-payload fixtures yet.
- The `contextUsage` API is experimental; runtime semantics of `window.measured` and `prompt.source` are unverified.
- The token fallback is an upper-bound estimate.
- Thresholds remain provisional; `@opencode/plugin` is declared as `latest`; the package is untested against a real installation; no TUI is implemented.

## Cleanup task status

`docs/CLEANUP_TASKS.md` records CLEANUP-1..4 (durable storage flag, handoff session ID, unpinned SDK, broad permissions). All are OPEN and none were executed.

## Proposed Phase 2 scope

1. Wire the TUI adapter to `ctx.client.experimental.session.contextUsage` with `includeText: false` and error mapping to `unavailable`.
2. Subscribe to `session.usage.updated`/`recorded`, compaction events, and `session.idle`/`deleted` with bounded in-memory state.
3. Implement the server fallback path via `ctx.session.get` and `ctx.model.default`/`list`.
4. Capture real payload fixtures (redacted) and add integration tests.
5. No UI beyond wiring; no session actions; no persistence.
