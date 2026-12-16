# Phase 4 Gate 3 — Release Readiness

- Date: 2026-12-15
- Status: **ACCEPTED AS PARTIAL** (owner acceptance 2026-12-15; release authorization **NOT GRANTED**) — validation complete, release **NOT** ready. This is **not** PASS.
- Scope: packed-artifact audit, clean installation, installed-artifact load in OpenCode, dependency/security audit, release documentation.

## Owner acceptance

On 2026-12-15 the owner formally accepted Gate 3 as **PARTIAL**. This is **not** PASS and the package is **not release-ready**. Release authorization was **NOT GRANTED**: no publish, deploy, tag or release step is authorized, and any release step requires separate owner authorization. Acceptance is bounded by every finding, blocker, caveat and limitation in this report; they remain open and unchanged.

## Environment

- OpenCode v2.5.1 (the host embeds Bun v1.4.4)
- `@opencode/plugin` 2.5.1
- `@opentui/core` and `@opentui/solid` 0.9.17
- `solid-js` 1.9.21
- Node 26.13.1 and npm 11.20.0 (dev toolchain)
- The `bun` CLI is not installed in this environment.

## Artifact

`npm pack` produced `opencode-context-sentinel-0.1.0.tgz`:

- 20 files, 23,148 bytes.
- sha512 integrity prefix: `sha512-f/42sf+mpau…` (from `npm pack --json`; the value was recomputed during this documentation pass and the size and file count match the Gate 3 artifact).
- Contents: `package.json`, `README.md`, `LICENSE`, and exactly the 17 files under `src/`.
- Not included: tests, fixtures, `docs/reports`, `.opencode`, `templates`, `skills`, `opencode.jsonc`, `tsconfig.json`, `vitest.config.ts`, or the lockfile.
- The installed tree is byte-identical to the tarball.

## Clean installation

Installed the tarball into a fresh temp project with `npm install --ignore-scripts --no-audit --no-fund`:

- 308 packages installed, including auto-installed peers.
- No symlink: `node_modules/opencode-context-sentinel` is a real directory.
- Both exports resolve: `.` -> `src/index.ts` and `./tui` -> `src/tui.tsx`.
- Caveats: OpenCode used a path to the installed package (not a registry install), and the npm cache was the real `~/.npm` (a warm cache is possible).

## OpenCode runtime evidence

- OpenCode v2.5.1 loaded the installed artifact from `<gate>/consumer/node_modules/opencode-context-sentinel`.
- The server log references that installed path on 3 lines (6 occurrences) and the working-tree path 0 times.
- Both TUI commands registered in the palette: "Context Sentinel: context details" (`ctrl+g`) and "Context Sentinel: handoff preview".
- **Caveat:** this was observed live but was **not archived as a retained artifact**.
- A bare package-name entry instead made the host attempt an npm registry install (404 Not Found, because the package is unpublished), so registry-based `opencode plugin add` cannot work until publication.

## Node compatibility

Importing the installed package with Node fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`: Node cannot strip types inside `node_modules` and cannot run TSX. The package is Bun/OpenCode-host only. No build step exists; shipping raw TS/TSX matches the official OpenCode plugin documentation.

## Criterion status

| # | Criterion | Status |
| --- | --- | --- |
| 1 | Package audit | **PARTIAL** — the artifact is exact; metadata and release blockers remain (see below). |
| 2 | Build and artifact validation | **PASS** — no build step; exact tarball; exports resolve; installed load. |
| 3 | Clean package installation | **PASS with caveats** — path entry, warm npm cache possible, peers auto-installed. |
| 4 | OpenCode compatibility with the installed artifact | **PASS** for loading and command registration (observed, not archived); provider-dependent telemetry inherits Gate 1's PARTIAL. |
| 5 | Security and dependency audit | **PARTIAL** — the artifact is clean; dependency advisories and the unpinned SDK are owner decisions. |
| 6 | Documentation | Updated by this pass. |
| 7 | Final report | This file. |

**Overall Gate 3: ACCEPTED AS PARTIAL** (2026-12-15) — validation is complete but the release is NOT ready; release authorization was NOT granted. Gate 3 is not PASS.

## Dependency and security findings

- `@opencode/plugin` is a runtime dependency (`"latest"`): it pulls 223 production packages and 16 production advisory findings. Moving it to a peer dependency is recommended.
- Peer ranges are too wide: `solid-js >=1.9.0` vs `@opentui/solid`'s `^1.9.12`; `@opentui/core`/`@opentui/solid` `>=0.8.0` vs validated 0.9.17.
- `package-lock.json` is untracked; there is no `engines` field.
- `npm audit` totals 19: 2 critical (dev-only, via vitest/tinypool), 1 high (prod, via `@opencode/plugin` -> tar), 16 moderate.
- No upgrades were performed. The security auditor found no material risk in the shipped artifact: no secrets, local paths, debug artifacts, binaries, or install scripts; the advisories are not artifact-borne.

## Agent contributions

- software-architect: packaging strategy review (raw TS/TSX is the documented strategy; no build required for a Bun-hosted plugin).
- dependency-auditor: dependency, peer-range, lockfile and advisory audit.
- api-specialist: exports, peer dependencies, host/runtime engine facts.
- test-strategist: criterion matrix; warned against accepting Gate 3 on working-tree evidence or resolution alone.
- security-auditor: artifact security review.
- code-reviewer: release review verdict (CHANGES_REQUIRED for release).
- documentation-writer: these documentation updates.

## Release blockers (ranked)

Owner decisions:

1. Placeholder `repository` URL in `package.json`, and no `homepage`/`bugs` metadata.
2. Unpinned `@opencode/plugin: "latest"` (pin it; the auditor recommends a peer dependency).
3. Dependency advisories (19) and whether to upgrade or accept them.
4. Peer ranges wider than validated versions, and the missing `engines` field.
5. npm vs Bun as the release package manager, and whether to track `package-lock.json`.
6. Release timing: the release state is uncommitted and there is no release tag.

Implementation fixes:

7. Shipped README contradictions (not tested as installed, installed-package testing planned, nothing committed, Gate 2 pending, `@1.0.0` install example) — corrected in this pass; the tarball must be re-packed for the fix to ship.
8. Stale test count in `docs/API_VALIDATION.md` (14 files / 305 tests) — corrected to 16 files / 355 tests in this pass.
9. No prepack tarball-content check and no CI.

## Files changed by this documentation pass

- Modified: `README.md`, `docs/PUBLISHING.md`, `docs/API_VALIDATION.md`, `docs/ROADMAP.md`
- Added: `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`, plus the execution report under `docs/reports/executions/2026/12/phase-4-gate-3-docs/`
- **`package.json` was NOT modified**; all metadata changes are owner decisions.
- Untouched: `src/`, `tests/`, configs, `docs/CLEANUP_TASKS.md`, and the Gate 1/Gate 2 reports.
- Acceptance pass (2026-12-15): `docs/ROADMAP.md` and this report updated; execution record added under `docs/reports/executions/2026/12/phase-4-gate-3-acceptance/`. No source, test, metadata, lockfile or config file was touched.

## Known limitations

- Gate 1 is PARTIAL: compaction ended-event delivery remains unverified; measured/estimated edge states and the post-compaction zero are not fully explained.
- Gate 2 is PARTIAL: the confirmation toast is unverified and `ctrl/meta+enter` delivery in real terminals is unverified.
- The Solid JSX shell is not executed by the test suite (no Solid JSX transform).
- No registry install has been tested (the package is unpublished); the installed load used a local path entry and was not archived.
- Theme integration is deferred; `ctrl+g` is provisional; the footer may not refresh on session switch until the next event.
- Only OpenCode 2.5.1 has been validated.

## Checks

- `npx tsc --noEmit` — PASS
- `npx vitest run` — PASS (16 files, 355 tests)

## Conclusion

No publish, deploy, or commit was performed. Gate 3 is **ACCEPTED AS PARTIAL** (owner acceptance 2026-12-15), not PASS. Release authorization was **NOT GRANTED**; no release step may proceed without separate owner authorization.
