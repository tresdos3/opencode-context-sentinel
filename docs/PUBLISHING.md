# Publishing and distribution

This package is **not published** and no release is authorized. Gate 3 (2026-12-15) validated the packed artifact but returned **PARTIAL**; release authorization is **NOT GRANTED**. See `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`.

## Channels: GitHub-first, npm optional

Owner decision (D12, 2026-12-15): GitHub is the primary distribution channel, and installing by tag from GitHub is the release. npm publication is optional and is never a prerequisite.

| Channel | Form | Status |
| --- | --- | --- |
| GitHub (primary) | `opencode plugin add github:tresdos3/opencode-context-sentinel` (bare repository: stays pinned), `#main` (branch: auto-updates), or a tag/full commit hash (pinned) | Documented by OpenCode; **NOT exercised for this package** |
| npm (optional) | `opencode plugin add opencode-context-sentinel` after publication | Not published; never tested |

Update with `opencode plugin update [target]`. Rollback: re-add the previous tag or full commit hash. If a new version fails to load, OpenCode keeps the previous version running and installed.

These commands are OpenCode-documented, not verified here: there is no git remote, and no push, tag or publish is authorized. A local path entry (which must be a directory) is the only install form validated so far (Gate 3).

## Toolchain: npm canonical

npm is canonical: `package-lock.json` is the single lockfile (tracked in the approved snapshot; committed by the owner), `packageManager` is `npm@11.20.0`, and the validated dev toolchain is Node 26.13.1 / npm 11.20.0 / Vitest 5.1.2. Bun is the OpenCode host runtime only; the package declares `engines.bun >=1.4.4`. Earlier Bun-oriented install notes were historical and inconsistent with the repository evidence.

## Current state (2026-12-15)

- Metadata is remediated in the working tree: repository https://github.com/tresdos3/opencode-context-sentinel, author Luis Juarez (tresdos3); `@opencode/plugin` is a required peer `~2.5.1` with an exact devDependency `2.5.1`; peers `@opentui/core`/`@opentui/solid` `^0.9.17` and `solid-js` `^1.9.12`; `engines.bun >=1.4.4`; `packageManager npm@11.20.0`; exports only `.` and `./tui`; no `dependencies` block.
- Audit after the Vitest 5.1.2 upgrade: 16 entries (0 critical, 1 high tar, 15 moderate), versus 19 entries (2 critical) before. `tinypool` is gone. `npm audit --omit=dev` reports 0 only because `dependencies` is empty - it is NOT a fix of the tar chain, and consumers still install tar through the auto-installed required peer.
- `scripts/check-pack.mjs` asserts the exact 20-file inventory (the size is printed, not asserted), the exact export keys and every `exports` target, no dev-only files, no test-like files under `src`, and no install lifecycle scripts.
- `.github/workflows/ci.yml` is authored, **NOT executed** - CI status **UNKNOWN**. It is SHA-pinned with `permissions: contents: read`, and runs `npm ci`, typecheck, tests, pack check, production audit (`--audit-level=high`), full-tree audit (`--audit-level=critical`), pack, and 14-day artifact retention.
- The lockfile, workflow and `scripts/check-pack.mjs` are prepared in the working tree; committing them is an owner action.

## Blockers

1. No git remote exists, and no push, tag or publish is authorized. The repository URL is owner-supplied and unverified.
2. No signed tar exception artifact exists yet (D8 requires a signed, time-boxed exception with a review date).
3. CI is unexecuted; it cannot run until the public snapshot is committed and a remote exists.
4. The remediation is uncommitted in the working tree, and the Gate 3 follow-up acceptance is pending.
5. GitHub install, update and rollback have not been exercised; R6 revalidation is pending.

## Release checklist (D12)

Version, tag and release are owner-only: Luis Juarez (tresdos3) owns the version line, the release commit, the tag and any publication. The orchestrator prepares each step and stops at each checkpoint.

1. Owner checkpoint 1 - plan approval (before implementation).
2. Owner checkpoint 2 - remediation implementation approval (before the remediation commit); then commit the remediation and get a green CI run.
3. R6 revalidation: the packed artifact loads in OpenCode 2.5.1 from the installed path (SDK absent and present matrix); archive redacted evidence.
4. Resolve advisories per D7: signed tar exception (max 90 days) or block the release.
5. Owner checkpoint 3 - release-candidate approval (after R6, before tagging).
6. Create the signed annotated `v<version>` tag on the clean, matching R6-validated commit.
7. Owner checkpoint 4 - release authorization (after the tag, before the tag is pushed; before `npm publish` if npm publication is approved).
8. Push the tag and validate `opencode plugin add github:tresdos3/opencode-context-sentinel#v<version>` in a clean environment; document update and rollback.
9. Owner checkpoint 5 - post-release verification (after the tag-based GitHub install check).
10. Only if npm publication is approved: publish the tagged artifact under `next`, verify a registry install, then promote to `latest` (checkpoint 4 precedes publish; checkpoint 5 also follows the registry install check before `latest` promotion).

Do not advertise the package as production-ready until the tag-based GitHub install check passes and the owner accepts the Gate 3 follow-up.

## Version line

Stay 0.x; the current version is 0.1.0 (`package.json`), and nothing is tagged, released or published.
