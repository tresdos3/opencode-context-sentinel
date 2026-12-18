# Context Sentinel

**An advisory context-health plugin for OpenCode.**

Context Sentinel is an advisory context-health plugin for OpenCode. It is being built to help developers decide whether to continue a session, compact its context, fork an exploration, or start a fresh session, using observable signals and explainable recommendations. It does not make session changes automatically.

> **Status:** Phase 3 (native TUI) is implemented and accepted. Gate 1 runtime validation (Phase 4) is PARTIAL; Gate 2 (handoff preview) was accepted as PARTIAL on 2026-12-15; Gate 3 (release readiness) is **ACCEPTED AS PARTIAL** (2026-12-15); release authorization is **NOT GRANTED** (see `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`). The packed package was installed and loaded in OpenCode v2.5.1 on 2026-12-15. `main` is pushed at commit `340da63`; later release-remediation changes are uncommitted in the working tree. CI run #1 failed at the consumer-shape audit because the tar exception is unsigned. Nothing is tagged, released, or published to npm; the package is marked `private`.

## Install

GitHub is the primary distribution channel (owner decision, 2026-12-15). npm publication is optional and has not happened; no version exists on npm, so a registry install by package name cannot work yet.

```bash
# Bare repository: installed once, stays pinned
opencode plugin add github:tresdos3/opencode-context-sentinel

# Branch: follows main and auto-updates
opencode plugin add github:tresdos3/opencode-context-sentinel#main

# Pinned tag or full commit hash (recommended for a reproducible install)
# No tag exists yet; replace TAG_OR_COMMIT after the owner creates one.
opencode plugin add github:tresdos3/opencode-context-sentinel#TAG_OR_COMMIT
```

Update with `opencode plugin update [target]`; remove with `opencode plugin remove`. To roll back, re-add the previous tag or full commit hash. If a new version fails to load, OpenCode keeps the previous version running and installed.

**Not exercised for this package:** the GitHub mechanism is documented by OpenCode, but no GitHub install, update or rollback has been performed here. A remote `origin` exists and `main` was pushed at `340da63`, but no tag exists and no push or tag is authorized in this task. Only a local-path install was validated (see Local development).

After npm publication (optional), the registry command would be:

```bash
opencode plugin add opencode-context-sentinel
```

The current package version is 0.1.0 (`package.json`); nothing is published or released.

## Local development

Requirements: Node.js with npm for the dev toolchain (validated with Node v26.13.1 and npm 11.20.0; `packageManager` is `npm@11.20.0`) and OpenCode (runtime-tested on 2.5.1, partially on 2.6.1; declared SDK peer `~2.5.1`). The `bun` CLI is not installed in this environment; the plugin itself runs only inside OpenCode's embedded Bun runtime (see Supported versions).

```bash
npm install
npm run typecheck
npm test
npm run check:pack
```

For local plugin testing, point the OpenCode plugin configuration at a local package directory (a local path entry must be a directory). Gate 3 validated exactly that: a `npm pack` tarball installed into a temp project and loaded from `node_modules/opencode-context-sentinel` by OpenCode v2.5.1. GitHub and registry installs remain unexercised.

## Supported versions

- **OpenCode:** runtime-tested on 2.5.1 (release gates) and partially on 2.6.1 (Phase 2/3 TUI validation); the declared SDK peer is `~2.5.1`. Other versions are unknown, and the supported range is an owner decision pending R6.
- **Plugin SDK:** `@opencode/plugin` 2.5.1. It is a required peer (`~2.5.1`) and an exact devDependency (`2.5.1`).
- **Host runtime:** OpenCode embeds Bun. The package declares `engines.bun >=1.4.4` (the validated floor); the host itself declares `>=1.4.0`, and 1.4.4 is the validated version. The plugin runs only in that Bun-hosted runtime.
- **Node.js:** not supported for loading the plugin. Importing the installed package with Node fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` (Node cannot strip types inside `node_modules` and cannot run TSX). Node/npm are used only as the development toolchain (Node 26.13.1, npm 11.20.0, Vitest 5.1.2).
- **Peers validated:** `@opentui/core` and `@opentui/solid` 0.9.17 (declared `^0.9.17`; 0.9.18 was accepted by the range and loaded in the packed runtime), `solid-js` 1.9.21 (declared `^1.9.12`).
- There is no build step: the package ships raw TypeScript/TSX, which matches the official OpenCode plugin documentation for Bun-hosted plugins.

## Current behavior

- The SDK-free `src/tui-wiring.ts` owns the six subscriptions (`session.usage.updated`, `session.compaction.started`/`ended`/`failed`, `session.idle`, `session.deleted`); `src/tui.tsx` is glue only.
- It keeps bounded in-memory per-session token and compaction aggregates (default 32 entries, 5-minute TTL). Compaction events require a durable `seq` and are dropped without one; snapshots are sanitized field-by-field and always keyed to the requested session ID.
- For the active TUI session, it pulls `experimental.session.contextUsage` with `includeText: false` (`topItems` omitted); failures resolve to `unavailable`, never zero.
- A compact indicator in the prompt footer shows `ctx 61%` for measured numbers, `ctx ~61%` for estimates, and `ctx ?` when telemetry is unavailable.
- A measured zero after compaction is treated as unverified: the indicator shows `ctx 0%?` (or `ctx ?` when utilization is unresolved), a healthy assessment becomes Unknown/Inspect with one "unverified zero" reason, and the Context row is suffixed ` - unverified`. The numbers and their source stay visible; no estimate is substituted. A true zero without compaction stays Healthy 0%.
- The details panel (`ctrl+g`, command palette, or `/context`) shows context used/limit, the source and confidence, the health assessment, the recommendation, compaction state, and the evaluator's reasons. Estimates are always labelled as estimates.
- The handoff preview (`/handoff` or the command palette) opens an editable draft of a session handoff with read-only context provenance above the editor and a live character count/validity line. The editable text never includes the session ID, timestamp, paths, model, error, or cost. An explicit confirm (`ctrl+o`) is required; `esc` cancels. The default confirm performs no session action and persists nothing. A separate two-step continuation reviews the exact frozen payload and, only after a second explicit confirmation, creates one independent session in the source directory, queues that summary with `resume: false` (no agent start), and opens the new session only after queue acceptance. Ambiguous requests are retried by the user with the same pinned IDs (at most 3 per step, 15-second deadline); the draft and IDs stay in memory and nothing is persisted. Pasted text is normalized by the terminal/editor before review (ANSI and C0/C1 controls are dropped; TAB/LF/CR are kept); the frozen reviewed text is exactly what is queued, and review escapes are display-only.
- Recommendations are informational only: fork or new-session advice is text, never an action.
- The session/model fallback is implemented and tested but not wired.
- No automatic session changes; recommendations remain advisory.

## Commands

- `/context` or `ctrl+g` or the command palette ("Context Sentinel: context details") - toggle the details panel.
- `/handoff` or the command palette ("Context Sentinel: handoff preview") - open the editable handoff preview.

## Planned

- Run CI after committing the R1 changes on the pushed tree and complete R6 revalidation (GitHub install, update and rollback); `main` is pushed at `340da63`, later changes are uncommitted, and no tag exists.
- Resolve the remaining advisory dispositions (the signed tar exception or a block) and obtain release authorization.
- Optional npm publication after those steps.

## Safety and limitations

- No automatic compaction, session switching, forking, or deletion.
- No claim to measure model quality or whether a model is "forgetting".
- Missing telemetry is reported as unavailable, never treated as zero.
- Topic drift detection is not implemented in this starter.
- Exact thresholds will be selected after observing real telemetry from supported OpenCode versions.
- Runtime-validated on OpenCode 2.5.1 and partially on 2.6.1; the declared SDK peer is `~2.5.1`, and the supported range remains an owner decision. The plugin cannot be loaded by Node.js (Bun/OpenCode host only).
- The Solid JSX shell is not executed by the test suite (no Solid JSX transform); its logic lives in tested SDK-free modules.
- Registry and GitHub installation are unexercised; Gate 3 used a local path entry, and the package is unpublished.
- Known dependency advisories: 16 entries in the dev/peer tree (0 critical, 1 high via `@opencode/plugin` -> tar, 15 moderate) after the Vitest 5.1.2 upgrade, versus 19 entries (2 critical) before. `npm audit --omit=dev` reports 0 only because `dependencies` is empty; that is NOT a fix of the tar chain, and consumers still install tar through the auto-installed required peer. The signed time-boxed tar exception remains an owner decision.

## Project structure

```text
src/
  domain/                 # Framework-independent types and rules
    context.ts
    evaluator.ts
    percent.ts
    telemetry.ts
  application/            # Use cases
    context-presentation.ts # Compact sidebar and expanded panel lines (no SDK, no JSX)
    context-status.ts     # Presentation view model (no SDK, no JSX)
    context-telemetry.ts
    handoff-continuation.ts # Confirmed continuation state machine (no SDK, no JSX)
    handoff-presentation.ts # Handoff and review display helpers (no SDK, no JSX)
    handoff-preview.ts    # Editable handoff preview state machine (no SDK, no JSX)
    handoff.ts
    telemetry-store.ts
    theme-roles.ts        # Safe theme role resolution (no SDK, no JSX)
  adapters/opencode/      # Structural mapping from OpenCode payloads
    context-usage.ts
    events.ts
    numeric.ts
    session-fallback.ts
    token-usage.ts
  index.ts                # Server plugin entry
  tui.tsx                 # TUI plugin entry (glue: client, event source, slots, commands, JSX)
  tui-wiring.ts           # SDK-free subscriptions, active-session resolution, cleanup
docs/
  PROJECT_SPEC.md
  ARCHITECTURE.md
  API_VALIDATION.md
  ROADMAP.md
  DECISIONS.md
  CLEANUP_TASKS.md
  PUBLISHING.md
tests/
  fixtures/               # Events, contextUsage payloads, fake ports, clocks
  unit/                   # Evaluator, adapters, store, fetch, events, state, redaction
  integration/            # Adapters -> evaluator, composed TUI wiring
```

## Package layout

This package exports two parts:

- `.` — server plugin entry.
- `./tui` — terminal UI plugin entry.

The modular plugin API and package export structure follow the current OpenCode plugin documentation. Validate compatibility with the exact OpenCode version you target before publishing.

`npm run check:pack` asserts the exact 25-file inventory (the size is printed, not asserted), the exact export keys and every `exports` target, no dev-only or test-like files under `src`, and no install lifecycle scripts. CI (`.github/workflows/ci.yml`) has run once (run #1 on `main`, commit `340da63`) and failed at the consumer-shape audit while the tar exception is unsigned.

## Development status

This is a development starter, not a production release. Phase 2 added an SDK-free telemetry domain, a bounded in-memory store, event and context-usage adapters, a session/model fallback, and SDK-free TUI wiring. Phase 3 added the presentation view model and the TUI surface: a footer indicator, a details panel, and the `ctrl+g`/palette/`/context` details command (plus the Gate 2 `/handoff` preview command), all read-only. `npx tsc --noEmit` passes and the suite passes on Vitest 5.1.2 (22 files, 606 tests). The JSX shell itself is not executed by the suite because the test setup has no Solid JSX transform; its logic lives in tested SDK-free modules. Phase 3 is accepted with three recorded caveats: `ctrl+g` is provisional until runtime keymap testing, rendering is plain text until theme integration is validated, and the footer may not refresh on a session switch until the next event. Gate 1 runtime validation is PARTIAL and remains open (see `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`); Gate 2 (handoff preview) was accepted as PARTIAL on 2026-12-15 (see `docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md`); Gate 3 (release readiness) is ACCEPTED AS PARTIAL (2026-12-15); release authorization is NOT GRANTED (see `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`). Behavior as an installed package was validated at Gate 3 for loading and command registration only (OpenCode v2.5.1, local path entry); the server entry remains a minimal stub. The release state: `main` is pushed at `340da63`; later changes are uncommitted; no tag or release exists and nothing is published.

## License

MIT. See [LICENSE](LICENSE).
