# Phase 4 Release Remediation Plan

**STATUS: PROPOSED PLAN - REMEDIATION PARTIALLY IMPLEMENTED, NOT COMPLETE**; all owner decisions (D1a-D13) are recorded as of 2026-12-15 and none is marked complete, and nothing was tagged or published. See "Implementation status (2026-12-15)" below; the canonical register rows are unchanged.

## Implementation status (2026-12-15)

- R1 (metadata: repository, author, engines, packageManager, exports) and the D10 Vitest 5.1.2 upgrade are implemented in the working tree; the full suite is green (16 files / 355 tests) with no test edits.
- R3 is authored but not executed: npm is documented as canonical in `docs/PUBLISHING.md`, but no clean-checkout `npm ci` has been run.
- The R5 artifacts (`package-lock.json`, `.github/workflows/ci.yml`, `scripts/check-pack.mjs`) are staged in the git index, not committed. CI is authored, not executed - status unknown.
- R4 is blocked: the tar high has no signed exception artifact yet, and GitHub-distribution validation is blocked because no remote, push or tag is authorized.
- No register row is marked complete or implemented.

- Date: 2026-12-15. Basis: Gate 3 release-readiness report (ACCEPTED AS PARTIAL; release authorization NOT GRANTED) and reconciled findings from five specialists (software-architect, dependency-auditor, api-specialist, test-strategist, security-auditor).
- Scope: planning only. This file changes no source, test, metadata, lockfile, config, README, ROADMAP or Gate 1/2/3 record.
- Rule: the canonical decisions below are recorded, not implemented. The canonical owner register follows; section 3 keeps the superseded draft IDs for historical reference; this document performs no implementation, tag or publication.

## Owner decision register (canonical)

Owner-recorded decisions. This register is canonical and renumbers the earlier draft list. The owner wrote both D1 entries as "D1"; they are disambiguated here as **D1a (repository)** and **D1b (author)**. With D7-D12 (approved) and D13 (packageManager), there are 14 canonical rows: D1a, D1b and D2-D13. All are recorded; none is implemented.

| ID | Decision | Status |
| --- | --- | --- |
| D1a (repository) | Repository: https://github.com/tresdos3/opencode-context-sentinel (owner-supplied and unverified: no git remote exists locally, and the local git email does not corroborate the tresdos3 handle) | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D1b (author) | Author: Luis Juarez (tresdos3) | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D2 | `@opencode/plugin` as a required peer dependency, with an exact development pin. This is an availability/declaration choice, **not exposure reduction**; required peers are auto-installed by npm. Prefer `~2.5.1` unless cross-minor support is intended (`^2.5.1` is the recorded alternative; see D9) | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D3 | npm is the canonical package manager | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D4 | Track `package-lock.json` | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D5 | Bun minimum engine `>=1.4.4`. Rationale: the host declares `>=1.4.0`, but only 1.4.4 was validated, and the owner chose the validated floor | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D6 | Do not expose `"./package.json"` as a public export (current state complies; no change required) | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D7 | Advisory policy: risk-based with floors; signed exceptions use the register template | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D8 | tar advisory: signed time-boxed exception (see D8 record) | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D9 | Peer ranges: plugin `~2.5.1` preferred (`^2.5.1` alternative) with exact dev pin 2.5.1; `@opentui/*` `^0.9.17`; `solid-js` `^1.9.12`; required peers first | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D10 | Vitest 5 upgrade in R4 behind the green-suite gate; signed dev-only exception on failure | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D11 | CI: GitHub Actions minimum workflow | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D12 | Version/tag/release ownership: owner-only; GitHub-first: the signed tag identifies the distributed source and installing by tag is the release; npm `next` -> verify -> `latest` only if npm publication is approved | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |
| D13 | npm is the canonical package manager; `packageManager` pinned to `npm@11.20.0`. Clarification: this concerns the development/package-management workflow (`npm ci`, lockfile), NOT the distribution channel; distribution is GitHub | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |

**Mapping (owner ID -> draft ID):**

| Owner ID | Draft ID |
| --- | --- |
| D1a (repository) | D1 |
| D1b (author) | D2 |
| D2 | D3 |
| D3 | D4 |
| D4 | D5 |
| D5 | D6 |
| D6 | D7 |
| D7 | D8 (policy) |
| D8 | D8 (tar) |
| D9 | D10 (peer floors) |
| D10 | D9 (vitest) |
| D11 | D11 |
| D12 | D12 |
| D13 | packageManager (previously open sub-decision) |

Where they differ, the owner register is canonical. Body references use the canonical ID with a qualifier; only the historical table in section 3 uses draft IDs.

**ACCEPTED means recorded only:** all 14 rows (D1a, D1b, D2-D13) are recorded; `package.json`, the lockfile and code are unchanged. No entry in this register is implemented. D6 is a negative decision: the current state already complies (the exports are only `.` and `./tui`), so no change is required. D13 closes the earlier open `packageManager` sub-decision: npm is canonical and `packageManager` is pinned to `npm@11.20.0`.

## Decision records D7-D12 (accepted 2026-12-15; not implemented)

Every record below is accepted as of 2026-12-15 and none is implemented. The owner and signer for all six is **Luis Juarez (tresdos3)**.

### D7 - Dependency advisory policy

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15)
- **Accepted conditions:** Risk-based with floors; every exception uses the template: advisory IDs, package/version, dependency path, reachability analysis, compensating controls, named owner/signer, expiry (maximum 90 days) and review date with a re-review trigger.
- **Context:** Gate 3 recorded advisory findings across the dependency tree (section 2, R4); counts and the prod/dev split must be re-confirmed by a fresh audit. A written policy is needed for production runtime and development-only advisories.
- **Options:**

  | Option | Effect |
  | --- | --- |
  | Risk-based with floors (recommended) | Severity decides; bounded signed exceptions allowed |
  | Zero tolerance | No exceptions, even for criticals; blocks indefinitely on unfixable upstream advisories |
  | Block on any advisory | Same as zero tolerance, and also blocks on every high/moderate/low; strictest |

- **Recommendation:** Risk-based with floors. Production runtime: critical blocks release (no exception); high blocks unless a signed time-boxed exception exists with reachability evidence, owner and expiry <=90 days; moderate gets a registered disposition and review date; low registered. Development-only: critical is cleared by a verified upgrade or a signed exception; others recorded. "Register" is not "accept". Every exception uses this template: advisory IDs, package/version, dependency path, reachability analysis, compensating controls, named signer, expiry (maximum 90 days) and review date with a re-review trigger.
- **Consequences:** A production critical always blocks release; a production high may proceed only under a signed exception bounded to 90 days; every other advisory needs a recorded disposition. Zero tolerance would keep the release blocked while an upstream advisory stays unfixed.
- **Evidence:** Gate 3 advisory findings (section 2, R4); no audit was re-run for this plan.
- **Revisit triggers:** New advisory, upstream fix, exception expiry or a dependency-tree change.
- **Owner:** Luis Juarez (tresdos3).

### D8 - tar advisory exception

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15)
- **Accepted conditions:** A signed, time-boxed exception (maximum 90 days, named signer, review date) covering the tar chain, including the `pacote -> @npmcli/run-script -> node-gyp -> tar` path; static unreachability is NOT proof of runtime safety, and the host's install flow may still exercise the path.
- **Context:** Installed tar 7.5.24 via `@opencode/plugin` 2.5.1 -> `@opencode/util` 2.5.1 -> `@npmcli/arborist` 9.4.0 / `pacote` 21.5.1 -> `tar ^7.4.3`; a second ancestor path is `pacote` -> `@npmcli/run-script` -> `node-gyp` -> `tar`. No supported in-range fix exists; `tar >=8.0.2` fixes the advisories but is semver-major against the parent ranges. Advisory IDs are to be attached on a fresh audit. Static reachability: the plugin entry graph imports only the `@opencode/plugin` root and `./tui`; the `@opencode/util` npm/glob consumers that pull arborist/pacote/tar are dynamically imported and not in the entry graph. **EXPLICIT CAVEAT: static unreachability is NOT proof of runtime safety.** Residual risk: the host's own install flow may exercise this path.
- **Options:**

  | Option | Assessment |
  | --- | --- |
  | (a) Documented signed temporary exception | Recommended |
  | (b) Block release until upstream updates | Safe, but indefinite |
  | (c) Force tar 8 | Rejected: unsupported, breakage-prone |

- **Recommendation:** (a) a documented, signed, time-boxed exception using D7's template: maximum 90 days, named signer Luis Juarez (tresdos3) and a review date. The exception covers this repository's release; consumer installs inherit the chain.
- **Consequences:** With (a) the release may proceed while the upstream chain is unfixed; without it the release stays blocked. (c) risks breakage in the parent dependency chain.
- **Evidence:** Lockfile dependency paths above; static entry-graph analysis by the dependency auditor. Advisory counts and IDs must be re-confirmed by a fresh audit.
- **Revisit triggers:** Upstream range update in `@opencode/plugin`, `@opencode/util` or `pacote`; a new tar advisory; exception expiry; a change in the peer strategy (D2/D9).
- **Owner:** Luis Juarez (tresdos3).

### D9 - Peer dependency ranges

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15)
- **Accepted conditions:** Ranges: `@opencode/plugin` `~2.5.1` preferred (`^2.5.1` alternative) with exact dev pin 2.5.1; `@opentui/core` and `@opentui/solid` `^0.9.17`; `solid-js` `^1.9.12`. Keep all peers required in the first change; optional peers only after the R6 SDK-absent host-load validation passes.
- **Context:** The current peer ranges are wider than what has been validated; narrowing them is a support statement, not proof of breakage outside them. Validated only: OpenCode 2.5.1, plugin 2.5.1, OpenTUI 0.9.17, solid-js 1.9.21, host Bun 1.4.4. All other versions are untested.
- **Options:**
  - `@opencode/plugin`: `~2.5.1` preferred unless cross-minor support is intended (`^2.5.1` alternative); exact development pin 2.5.1 either way.
  - `@opentui/core`: `^0.9.17`; `@opentui/solid`: `^0.9.17`. Keep required in the first change (no change); optional only after the R6 SDK-absent case.
  - `solid-js`: `^1.9.12` (the floor required by `@opentui/solid`; recommended) or `^1.9.21`. Keep required in the first change (no change); optional only after the R6 SDK-absent case.
  - Required vs optional peers (`peerDependenciesMeta`): required peers are auto-installed by npm 7+ when compatible; may ERESOLVE or duplicate. Optional peers are host-owned but can be silently absent under strict installers. Narrow ranges avoid silent unsupported claims; broad ranges avoid install warnings.
- **Recommendation:** Declare the ranges above, with `@opencode/plugin` required (prefer `~2.5.1` unless cross-minor support is intended) and pinned exactly to 2.5.1 for development. Keep `@opentui/core`, `@opentui/solid` and `solid-js` required in the first change.
- **Consequences:** Narrow ranges may warn older consumers but state support explicitly; an optional peer leaves silent absence possible under strict installers until the R6 SDK-absent case passes.
- **Evidence:** `@opentui/solid` 0.9.17 declares `solid-js ^1.9.12`; the validated matrix above (section 2). Gate 3's load is the only observed clean-install evidence.
- **Revisit triggers:** Widen or relax only after the R6 host-load matrix.
- **Owner:** Luis Juarez (tresdos3).

### D10 - Vitest 5 migration

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15)
- **Accepted conditions:** Upgrade gate: `npm ci && npm run typecheck && npm test` stays green with no test edits; on failure, roll back `package.json` and the lockfile and take the signed dev-only exception.
- **Context:** Vitest 5 is the proposed clear for the 2 dev-only criticals via tinypool plus the moderate `@vitest/mocker` (attribution to be confirmed by a fresh audit, not Gate 3). Compatibility: Node 26 development toolchain, minimal config, 16 files / 355 tests. Migration effort is unknown until tried.
- **Options:**

  | Option | Assessment |
  | --- | --- |
  | Upgrade now in R4 | Clears the dev-only criticals if it works |
  | Defer with a signed dev-only exception | No production effect; needs owner sign-off |

- **Recommendation:** Upgrade now in R4, before the final lockfile regeneration, gated on `npm ci && npm run typecheck && npm test` staying green with no test edits. If it fails, revert and take the signed exception.
- **Consequences:** Success removes the dev-only criticals; failure falls back to the signed exception. Rollback: revert `package.json` and the lockfile; tests are unchanged.
- **Evidence:** Gate 3 recorded the 2 dev-only criticals via tinypool; the moderate `@vitest/mocker` must be attributed by a fresh audit. The current suite is 16 files / 355 tests.
- **Revisit triggers:** A vitest 5 compatibility change, a new vitest advisory or exception expiry.
- **Owner:** Luis Juarez (tresdos3).

### D11 - CI provider

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15)
- **Accepted conditions:** GitHub Actions with every action pinned by commit SHA, least-privilege `permissions:`, a blocking `npm audit` step per D7 (owner is the manual exception gate), and secret scanning enabled; dependency review is optional.
- **Context:** There is no CI today; minimum CI is needed for install, typecheck, tests and pack validation.
- **Options:**

  | Provider | Notes |
  | --- | --- |
  | GitHub Actions (recommended) | Matches the recorded GitHub repository (D1a) |
  | GitLab CI | Not the recorded repository host |
  | CircleCI | External service; no recorded need |
  | Buildkite | External service; no recorded need |
  | Local-only | No shared, repeatable signal |

- **Recommendation:** GitHub Actions. One workflow on `ubuntu-latest` pinned to Node 26.13.1 (the validated toolchain): `npm ci` (consider `npm ci --ignore-scripts`; no install scripts are expected) -> typecheck -> test -> pack inventory check -> upload the tarball artifact with retention (14 days). No deploy job. Runtime OpenCode smoke stays manual. Required audit step: `npm audit` output is always reported and blocks on a production critical, and on a production high without a signed exception (D7). Manual release gate: Luis Juarez (tresdos3) reviews the audit output before publish authorization. Pin every GitHub Action by commit SHA; set least-privilege `permissions:`; enable secret scanning; dependency review is optional.
- **Consequences:** Install, typecheck, tests and the pack inventory become automated and the tarball is retained; runtime smoke stays manual. The audit is blocking per D7, with the owner as the manual gate for exceptions.
- **Evidence:** No CI exists; `typecheck`, `test` and `prepublishOnly` scripts are already defined (section 2, R5); the Gate 3 tarball had no install scripts.
- **Revisit triggers:** Repository host change, or a need for a release/deploy pipeline (none proposed).
- **Owner:** Luis Juarez (tresdos3).

### D12 - Version, tag and release ownership

- **Status:** ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED (owner approval 2026-12-15; reframed GitHub-first by the owner decision of 2026-12-15)
- **Accepted conditions:** Owner-only release by Luis Juarez (tresdos3). **GitHub-first:** the signed annotated `v<version>` tag of the R6-validated commit identifies the distributed source, and installing by tag from GitHub is the release. Signed tags and owner approval remain required. **npm publication is optional and never a prerequisite.** If npm publication is approved: npm 2FA (auth-and-writes), trusted publishing with provenance, sha512 verification of the tarball against the R6 artifact, and the `next` -> verify -> promote `latest` flow.
- **Context:** Version/tag strategy and release authorization are open; release authorization is NOT GRANTED. The owner owns the release state and has chosen GitHub-first distribution with npm optional (see "GitHub-first distribution").
- **Options:**
  - Version line: stay 0.x; first release 0.1.0.
  - Release order, GitHub-first (resolves the tag/publish circle): tag the R6-validated commit FIRST with an annotated signed `v<version>` tag, only on a clean tree whose `package.json` matches; the tag identifies the distributed source and a tag-based GitHub install is the release (optionally alongside a GitHub release).
  - Release order, if npm publication is approved (optional channel): publish that tagged artifact under the `next` dist-tag; verify a registry install; then promote to `latest`.
  - CHANGELOG: `CHANGELOG.md` in Keep a Changelog form, written by the orchestrator and approved by the owner.
  - Checkpoints: five written owner checkpoints, each a dated written approval (issue comment or email) from Luis Juarez (tresdos3): (1) plan approval, before implementation; (2) remediation implementation approval, before the remediation commit; (3) release-candidate approval, after R6 passes and before tagging; (4) release authorization, after the tag and before the tag is pushed (before `npm publish` if npm publication is approved); (5) post-release verification, after the tag-based GitHub install check (if npm publication is approved: after the registry install check and before `latest` promotion).
  - Ownership: the owner owns version, release commit, tag and publication; the orchestrator prepares and stops.
- **Recommendation:** Adopt the GitHub-first flow: R6-validated commit -> signed tag -> tag-based GitHub install verified. If npm publication is approved: publish under `next` -> registry install verified -> promote `latest` (optional GitHub release).
- **Consequences:** Never automatic: version-bump commits, tags, pushes, GitHub releases, deploys; `npm publish` only under the optional npm channel. GitHub-first requirements: a signed annotated tag on a clean matching tree and a verified tag-based install. If npm publication is approved: npm 2FA (auth-and-writes), trusted publishing with provenance, a signed tag, and sha512 verification of the tarball against the R6 artifact. Risks: dirty/mismatched tree at tag time, version drift across docs, releasing with unresolved advisories, releasing or publishing the wrong artifact. Mitigations: tag only a clean matching tree, grep all version references, R4 gate; install only the tagged ref, and if npm publication is approved, publish only the R6 artifact from the tagged commit and verify its sha512.
- **Evidence:** Release authorization is NOT GRANTED. A GitHub install is testable without publication; registry install is impossible until publication, so it is a post-publish criterion checked while the release sits on `next` (section 2, R6; section 9).
- **Revisit triggers:** GitHub install and runtime validation results, registry install results if the npm channel is approved, or any change to the version line.
- **Owner:** Luis Juarez (tresdos3).

## GitHub-first distribution (owner decision, 2026-12-15)

**Owner decision (recorded, not implemented):** GitHub is the primary distribution channel. npm publication is optional and must never be a prerequisite for initial distribution. Status remains PROPOSED PLAN - NOT IMPLEMENTED: nothing has been installed, tagged or published.

### Verified mechanism

Sources: the official OpenCode Plugins documentation (opencode.ai/docs/plugins) and the prompt-history repository's documented approach. Only the documented forms are quoted; nothing beyond them is claimed.

| Mechanism | Documented form or behavior | Source |
| --- | --- | --- |
| Install from GitHub | `opencode plugin add github:<owner>/<repo>` | OpenCode Plugins docs |
| Spec variants | branch (`#main`), tag, full commit hash, HTTPS (`git+https://...`), SSH (`git+ssh://...`), and npm's `::path:` subdirectory selector | OpenCode Plugins docs |
| Auto-update | branches and version ranges auto-update (checked on startup and every 24h); a bare repository, a tag, an exact version or a full commit hash stays pinned | OpenCode Plugins docs |
| Explicit commands | `opencode plugin update [target]` updates; `opencode plugin check` reports; `opencode plugin remove` uninstalls | OpenCode Plugins docs |
| Failed-load safety | if a new version fails to load, the previous version keeps running and stays installed (built-in rollback) | OpenCode Plugins docs |
| TUI-only plugins | configured in `cli.json` | OpenCode Plugins docs |
| This package (server + TUI parts) | goes in `opencode.json` `plugins` (or via `opencode plugin add`); the TUI part loads from the server's plugin list | OpenCode Plugins docs |
| Local path entries | must be directories | OpenCode Plugins docs |

**prompt-history comparison (actual repo evidence):** the prompt-history repository documents `opencode plugin add github:tresdos3/prompt-history#main`, updating with `opencode plugin update opencode-prompt-archive`, a local-checkout install (`opencode plugin add <local prompt-history checkout>`), and project-level config by package name. Its package name is `opencode-prompt-archive` and it exports only `"."` (server-only). Context Sentinel differs: it exports both `"."` and `"./tui"`, ships OpenTUI/solid peers, and needs a tag-pinned install for reproducible states.

### Recommended install forms

| Goal | Form |
| --- | --- |
| Reproducible install (recommended for releases) | `opencode plugin add github:tresdos3/opencode-context-sentinel#v0.1.0` (pinned tag) |
| Auto-update intended | `github:tresdos3/opencode-context-sentinel#main` (branch; auto-updates) |
| Exact rollback | full commit hash (`github:tresdos3/opencode-context-sentinel#<full-commit-hash>`) |

### Install, update and rollback validation requirements

- Clean isolated environment installs from GitHub by the verified mechanism.
- The installed plugin loads under OpenCode v2.5.1 (installed path in logs, both commands registered).
- Dependencies and peers resolve correctly.
- Signed annotated version tags identify reproducible source states.
- Update procedure documented and tested (branch auto-update or explicit `opencode plugin update`).
- Rollback procedure documented and tested (re-add a previous tag or commit hash; note the failed-load rollback behavior: the previous version keeps running and stays installed).
- GitHub Actions validates the distributable artifact (D11).
- No npm publication is required.

### npm (separate optional future channel)

npm is a separate, optional future channel and requires explicit owner approval. The existing npm safeguards apply only if that channel is chosen: publish under the `next` dist-tag, verify, then promote to `latest`; npm 2FA (auth-and-writes); trusted publishing with provenance; sha512 verification of the tarball against the release artifact.

### Acceptance criteria

- [ ] A clean environment can install Context Sentinel from GitHub using a verified OpenCode-supported mechanism.
- [ ] The installed plugin loads under OpenCode v2.5.1.
- [ ] Required dependencies and peer dependencies resolve correctly.
- [ ] Version tags identify reproducible source states.
- [ ] Update and rollback procedures are documented.
- [ ] GitHub Actions validates the distributable artifact.
- [ ] No npm publication is required.

## 1. Blocker inventory and proposed resolution

| ID | Blocker | Proposed resolution | Type |
| --- | --- | --- | --- |
| B1 | Placeholder `repository` URL; no `homepage`/`bugs` metadata | R1: real repository URL recorded as D1a (owner-supplied, unverified), then `homepage`/`bugs` or explicit omission | Owner decision (values) + implementation |
| B2 | Unpinned `@opencode/plugin: "latest"` (CLEANUP-3, not executed) | R2: required peer `^2.5.1` (prefer `~2.5.1` unless cross-minor support is intended) + exact devDependency `2.5.1`; fallback exact runtime dependency | Owner decision + implementation |
| B3 | Untracked `package-lock.json`; npm (README, lockfile) vs Bun (PUBLISHING evidence) conflict | R3: npm canonical, track exactly one lockfile (`package-lock.json`), reconcile PUBLISHING.md; Bun stays host runtime only | Owner ratifies + implementation |
| B4 | Peer ranges too wide (`@opentui/* >=0.8.0`, `solid-js >=1.9.0`); no `engines` field | R1: `engines.bun >=1.4.4` (the validated floor; never `engines.node`); R2: `@opentui/core`/`@opentui/solid` `^0.9.17`, `solid-js` `^1.9.12` | Implementation after owner confirms floors |
| B5 | Advisories as Gate 3 recorded: 19 total (2 critical dev-only, 1 high production, 16 moderate = 15 production + 1 dev-only; re-confirm on re-run) | R4: policy (zero production critical; dev criticals via verified vitest 5 or signed exception) + register; only approved upgrades | Owner decision + implementation |
| B6 | No prepack artifact validation and no CI | R5: `scripts/check-pack.mjs`, script wiring, minimum CI | Implementation |
| B7 | Metadata/doc limitations: the Gate 3 blockers are the placeholder URL/missing homepage/bugs and engines (B1/B4). **Derived findings, not Gate 3 blockers:** no `"./package.json"` export (D6), no `author`, no `packageManager`, README/PUBLISHING consistency (stale lines README.md:7, README.md:124, docs/PUBLISHING.md:3), docs/ROADMAP.md stale lines (38, 44, 45, 47 "Gate 3 awaits authorization"; 41 "14 files, 305 tests"), version/tag strategy. `@types/bun: "latest"` is explicitly **out of scope** here (dev-only types). | R1 metadata decisions; R5 docs/CI; D12 (release ownership) | Owner decision + implementation |

No blocker is closed by this plan; each needs the owner decision and/or implementation in sections 3-6.

## 2. Evidence per recommendation

- **R1 (metadata):** `package.json` has the `YOUR_USERNAME` placeholder, only `.`/`./tui` exports, and no `author`, `engines` or `packageManager`. Gate 3 lists the placeholder and missing metadata as blockers 1 and 4. `@opentui/solid` 0.9.17 declares `solid-js: ^1.9.12` (`node_modules/@opentui/solid/package.json`), while this project declares `>=1.9.0`. The host embeds Bun (`bun >=1.4.0` in its engines, per `docs/API_VALIDATION.md`), but only Bun 1.4.4 was validated, so D5 uses `>=1.4.4`; Node cannot load the package at all (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, Gate 3 "Node compatibility"). `npm@11.20.0` is the installed npm.
- **R2 (SDK declaration):** `package-lock.json` pins `@opencode/plugin` 2.5.1. Gate 3 records that the runtime dependency pulls 223 production packages and 16 production advisory findings and recommends a peer dependency. `@opencode/plugin` 2.5.1 declares seven peers, all optional via `peerDependenciesMeta` (`@opencode/theme`, `@opentui/core`, `@opentui/solid`, `electron`, `solid-js`, `vite`, `vite-plugin-solid`); the relevant peers here are `@opentui/core >=0.8.0`, `@opentui/solid >=0.8.0` and `solid-js >=1.9.0` (installed declaration), so narrow ranges are a support statement, not proof of breakage outside them. Gate 3 loaded the installed artifact with a local copy of the SDK present. npm 7+ auto-installs required peers when compatible, but may ERESOLVE or duplicate them: **no advisory or package-count reduction is claimed** until re-measured.
- **R3 (toolchain):** `package-lock.json` exists and is untracked (`git status`); README and scripts use npm; `npm audit` works; the `bun` CLI is absent (`which bun` -> not found), verified in this pass. Node 26.13.1 / npm 11.20.0 is the validated dev toolchain. Bun's peer-resolution and audit behavior is unverified here.
- **R4 (advisories):** Gate 3 records 19 (2 critical dev-only via vitest/tinypool; 1 high production via `@opencode/plugin` -> `@opencode/util` -> tar; 16 moderate total = 15 production + 1 dev-only) and reports nothing fixable in range; the `@vitest/mocker` attribution (the 1 dev-only moderate) and the prod/dev split are **to confirm on a fresh audit, not from Gate 3**. The only current criticals are dev-only (vitest/tinypool); vitest 5 is the **proposed** clear, not a verified one. Policy: zero critical advisories in the production tree is mandatory; dev-only critical advisories must be cleared by a verified vitest 5 upgrade or covered by a recorded time-boxed exception with owner sign-off and review date. The lockfile shows the tar chain concretely: `@opencode/util` 2.5.1 -> `pacote` 21.5.1 -> `tar ^7.4.3` (resolved 7.5.24). No audit was re-run for this plan.
- **R5 (validation/CI):** The scripts define `typecheck`, `test`, `test:watch` and `prepublishOnly`; the only lifecycle hook is `prepublishOnly` (`typecheck` + `test`), and there is no prepack check and no CI. Gate 3's tarball was the exact expected set (20 files: `package.json`, `README.md`, `LICENSE`, 17 `src/` files) with no install scripts. The check asserts the exact expected file set, no unexpected files, exports resolve and no install scripts; size (23,148 bytes) is informational only.
- **R6 (revalidation):** Gate 3 loaded the tarball in OpenCode v2.5.1 from `<gate>/consumer/node_modules/opencode-context-sentinel`, with the installed path in 6 log occurrences and 0 working-tree references, but did not archive the evidence. Registry-based entry is impossible while unpublished (404). R6 must run a matrix with the SDK **absent** from the consumer tree (proves host provisioning) and **present**; the absent case must pass before D9 (peer ranges) may choose an optional peer. Provider-call absence is evidenced by log/network assertion; tar reachability by signed static dependency-path analysis.

### Unverified or owner-supplied premises

- Host runtime-map interception of the `@opencode/plugin` specifier is a **premise/unverified**: `node_modules/@opencode/plugin/dist/runtime-modules.js` lists `@opencode/plugin` (and `effect`) as runtime packages, but no runtime test exists. The claim that the host rejects local copies of the SDK is likewise a premise, not measured here. One reviewer notes Gate 3 loaded successfully with a local copy present, so "host rejects local copies" is a premise to test, not a settled fact.
- Bun peer/audit behavior (no Bun CLI here); npm auto-install of required peers (not measured in this pass); tar static unreachability (auditor's analysis; no runtime reachability test exists); advisory counts (cited from Gate 3, not re-run); repository URL, author and all owner values (owner-supplied and unverified - no git remote exists locally, and the local git email does not corroborate the tresdos3 handle).

## 3. Required owner decisions

### Draft IDs (superseded; for historical reference only)

The table has 13 rows: the 12 draft IDs, with draft D8 split into D7 (policy) and D8 (tar). Canonical IDs are in the register at the top.

| Draft ID | Canonical ID | Decision | Recommended default | State |
| --- | --- | --- | --- | --- |
| D1 | D1a | Real repository URL; `homepage`/`bugs` values | Owner must provide the URL; no value can be invented. Omit `homepage`/`bugs` rather than guess | ACCEPTED in D1a (recorded, not implemented) |
| D2 | D1b | `author` identity | Owner provides; omit only if anonymity is intentional | ACCEPTED in D1b |
| D3 | D2 | `@opencode/plugin` declaration | Required peer + exact dev `2.5.1`; prefer `~2.5.1` unless cross-minor support is intended (`^2.5.1` alternative); exact runtime dependency as fallback; optional peer only after the R6 SDK-absent case, then with `peerDependenciesMeta.optional` | ACCEPTED in D2 (required peer + exact dev pin); peer range recorded in D9 |
| D4 | D3 | Package manager | npm canonical; Bun host runtime only | ACCEPTED in D3 |
| D5 | D4 | Lockfile | Track `package-lock.json`; one lockfile only | ACCEPTED in D4 |
| D6 (engines) | D5 | `engines` | `engines.bun >=1.4.4` (validated floor); never `engines.node` | ACCEPTED in D5 |
| D7 | D6 | `"./package.json"` export | Do not add it | ACCEPTED in D6 (current state complies) |
| D8 (policy) | D7 | Advisory policy | Risk-based with floors (D7) | ACCEPTED in D7 (recorded, not implemented) |
| D8 (tar) | D8 | tar high | Signed time-boxed exception per D7 (max 90 days), or block release | ACCEPTED in D8 (recorded, not implemented) |
| D9 | D10 | vitest 5 timing | Reviewers disagree (do now vs schedule). It is the proposed (not verified) clear for the dev-only criticals; if deferred, a signed exception is required. Default: do it in R4 before the final lockfile regeneration | ACCEPTED in D10 (recorded, not implemented) |
| D10 | D9 | Peer-range floors | `@opentui/* ^0.9.17`, `solid-js ^1.9.12`; plugin `~2.5.1` preferred; owner confirms narrowing means "supported", not "known broken outside" | ACCEPTED in D9 (recorded, not implemented) |
| D11 | D11 | CI provider and jobs | GitHub Actions; minimum CI first; audit blocking per D7 | ACCEPTED in D11 (recorded, not implemented) |
| D12 | D12 | Version/tag/release | Tag the R6 commit first, publish under `next`, verify registry install, promote `latest`; release authorization remains NOT GRANTED | ACCEPTED in D12 (recorded, not implemented); release authorization remains NOT GRANTED |

**Former open sub-decision (closed by D13):**

| ID | Decision | Resolution | State |
| --- | --- | --- | --- |
| D13 (`packageManager`) | `packageManager` field | `packageManager: npm@11.20.0` (matches the validated toolchain); npm is canonical for the development/package-management workflow; distribution is GitHub | ACCEPTED — DECISION RECORDED, NOT IMPLEMENTED |

## 4. Dependencies between workstreams

Ordering constraint: **R3 -> R4 policy/upgrades -> R2 -> final lockfile regeneration -> R5 -> R6**; **R1 runs in parallel**. If R4 upgrades land after R2, a second lockfile regeneration and R2 re-validation are mandatory.

- R3 applies the recorded npm decision (D3/D13) before R4 and R2, because `npm ci`, the lockfile and audit evidence all depend on it.
- R4 applies the recorded advisory policy (D7) and the approved vitest 5 upgrade (D10) before R2, so R2 regenerates the lockfile once against the final dev tree; R4 also defines what the CI audit job blocks on (D7).
- R2 changes dependency declarations; the lockfile is regenerated with the chosen package manager afterwards (the final regeneration).
- R5 consumes the final declarations and scripts; its pack check must run on the final artifact.
- R6 revalidates only after R5 produces the artifact; any package change invalidates prior evidence.
- R1 is independent of the dependency graph but must land before the final pack (metadata is part of the tarball).
- Release order (D12), GitHub-first: tag the R6-validated commit first; a tag-based GitHub install is the release. If npm publication is approved: publish that tagged artifact under `next`, verify a registry install, then promote `latest` (optional GitHub release).

## 5. Proposed implementation order

1. All 14 canonical rows (D1a, D1b, D2-D13) are recorded as of 2026-12-15; none is implemented, so implementation starts here only after implementation authorization.
2. R1 metadata changes (parallel with step 3).
3. R3: apply the recorded npm decision, track the lockfile, reconcile `docs/PUBLISHING.md`.
4. R4: record the advisory policy and dispositions; apply only approved upgrades (vitest 5 per D10).
5. R2: dependency declaration + peer ranges; regenerate `package-lock.json` (final regeneration); confirm `npm ls`.
6. R5: add `scripts/check-pack.mjs`, wire `prepack`/`prepublishOnly`, add minimum CI.
7. Run all scriptable checks, then R6 runtime revalidation; archive redacted evidence.
8. Gate 3 follow-up acceptance (PASS or a new written PARTIAL); release authorization remains separate and follows D12's order, GitHub-first (tag -> tag-based GitHub install verified); if npm publication is approved: publish `next` -> registry install -> promote `latest`.

## 6. Files expected to change during implementation (not now)

- `package.json` (metadata, dependencies/peers, engines, scripts, `packageManager` pinned to `npm@11.20.0` per D13).
- `package-lock.json` (tracked and regenerated).
- `README.md` (including the stale Gate 3 lines at 7 and 124) and `docs/PUBLISHING.md` (including line 3) for toolchain, supported versions, acceptance status and release process.
- `docs/API_VALIDATION.md` only if validated versions change.
- `docs/DECISIONS.md` (new ADR recording the dependency/metadata policy) and `docs/CLEANUP_TASKS.md` (close CLEANUP-3 only if the owner approves).
- `docs/ROADMAP.md` (remediation entry; correct the stale lines 38, 41, 44, 45, 47 or declare historical Gate entries frozen).
- `scripts/check-pack.mjs` (new) and a CI workflow (e.g. `.github/workflows/ci.yml` if GitHub Actions).
- New completion record and execution reports under `docs/reports/`.
- **Not changed:** `src/`, `tests/`, `vitest.config.ts`, `tsconfig.json`, and the Gate 1/2/3 reports. Any need to touch those is a separate owner-approved change.

## 7. Risks and rollback strategy

| Change | Risk | Rollback |
| --- | --- | --- |
| SDK to peer (R2) | Host may not provision it in some install mode | Keep the exact runtime dependency fallback; restore the previous dependency block and lockfile from git |
| Track lockfile (R3) | Large first diff; merge conflicts | Untrack it again (revert the lockfile commit); no runtime impact |
| Narrow peer ranges (R2) | Peer warnings for older consumers | Restore the wider ranges; ranges are declarative only |
| vitest 5 (R4) | Changed test behavior or snapshot churn | Revert the devDependency and lockfile; re-run the suite |
| Prepublish/CI hooks (R5) | False failures block local pack | Scripts are additive; remove the hook or relax the assertion only with owner approval |
| Metadata edits (R1) | None at runtime | Revert `package.json` fields |
| Release order (D12) | Tag/publish circularity; wrong artifact distributed | Tag the R6-validated commit first; verify the tag-based GitHub install. If npm publication is approved: publish under `next`; verify sha512 and a registry install; promote `latest` only after |

All changes are reversible in the working tree before the remediation commit. The remediation commit is made by the implementation owner under project-owner authorization; the eventual release commit is created only by a separate, owner-authorized release step. No publish happens until after R6 and a signed tag of the R6-validated commit.

## 8. Workstream acceptance criteria (R1-R6)

- **R1:** repository URL is the real one; `homepage`/`bugs` correct or intentionally absent; author present or explicitly waived; `engines.bun` is `>=1.4.4` (the validated floor) with rationale recorded and no `engines.node`; `packageManager` and `"./package.json"` recorded as decided; `@types/bun` remains explicitly out of scope.
- **R2:** `package.json` declares the chosen strategy; devDependency is exactly 2.5.1; peer ranges are the owner-approved floors; lockfile pins 2.5.1; `npm ls` is clean; no advisory reduction claimed without re-measurement; if an optional peer is chosen, `peerDependenciesMeta.optional` is present and the R6 SDK-absent case has passed.
- **R3:** exactly one lockfile tracked; `npm ci` succeeds from a clean checkout; PUBLISHING.md states npm canonical and Bun host-runtime-only; no Bun command documented as validated.
- **R4:** written policy; zero critical in the production tree; dev-only criticals cleared by a verified vitest 5 or covered by a recorded time-boxed exception with owner sign-off and review date; every high/moderate has a recorded disposition (16 moderate = 15 production + 1 dev-only); the tar high has a signed time-boxed exception (max 90 days) with signed static dependency-path reachability evidence and a review date, or release is blocked; no tar override.
- **R5:** `check-pack` asserts the exact expected file set, no unexpected files, exports resolve and no install scripts (size informational), passes on the current artifact and fails on an injected extra/missing file or missing export target (negative test); `prepack` and `prepublishOnly` wired; CI runs `npm ci`, typecheck, tests, pack smoke, retains the artifact (14 days), pins Actions by commit SHA with least-privilege permissions, enables secret scanning, and runs the D7-blocking audit with the owner as the manual gate; runtime smoke documented as manual.
- **R6:** re-packed artifact; scriptable checks green; isolated OpenCode v2.5.1 matrix with the SDK absent and present, using a path entry to the installed tarball (registry entry impossible while unpublished); installed path asserted in logs and zero working-tree references; palette/slash/panel/footer/handoff observations recorded; no provider calls (evidenced by log/network assertion); redacted evidence archived.

## 9. Final stage acceptance criteria

- B1-B7 each closed or explicitly accepted in writing by the owner.
- Zero critical in the production tree; dev-only criticals cleared by verified vitest 5 or covered by a recorded time-boxed exception with owner sign-off and review date; every production high fixed or covered by a signed R4 exception.
- `npm ci`, typecheck, tests and pack check green in CI on the remediation commit.
- Installed tarball loads in OpenCode 2.5.1 from the installed path, with archived evidence.
- Tag-based GitHub install is the primary distribution criterion and must load. If npm publication is approved, registry install remains a **post-publish** criterion: after the tagged artifact is published under `next`, a registry install must pass before `latest` is promoted.
- Gate 3 follow-up is PASS or a new PARTIAL accepted in writing; release authorization is granted separately. The release then follows D12, GitHub-first: signed tag of the R6-validated commit -> tag-based GitHub install verified. If npm publication is approved: publish under `next` -> registry install verified -> promote `latest` (optional GitHub release). No publish or tag is performed as part of remediation.

## 10. Comparison tables

### npm vs Bun

| Criterion | npm | Bun | Recommendation |
| --- | --- | --- | --- |
| Validated toolchain | Node 26.13.1 / npm 11.20.0 | CLI absent; not validated | npm |
| Lockfile | `package-lock.json` exists | `bun.lock` absent | npm |
| Audit evidence | `npm audit` works | Unverified | npm |
| Host relevance | Dev toolchain only | OpenCode's runtime | Bun stays the host runtime |

Recommendation: npm for install/CI/publish tooling; Bun only as the host runtime. Revisit only with a validated Bun toolchain.

### Runtime dependency vs peer

| Aspect | Exact runtime dependency | Required peer + exact dev | Optional peer |
| --- | --- | --- | --- |
| Install behavior | npm installs it | npm 7+ auto-installs required peers when compatible; may ERESOLVE or duplicate (Gate 3 load is the only observed evidence) | Host must provide |
| Version control | Exact pin | Peer `~2.5.1` preferred (or `^2.5.1`), dev 2.5.1 | Host-defined |
| Production footprint | 223 packages / 16 findings (Gate 3) | No reduction claimed without measurement | Unknown |
| Host compatibility | Local copy present in the Gate 3 load | Host runtime-map interception is a premise/unverified (declared in `node_modules/@opencode/plugin/dist/runtime-modules.js`) | Test in R6 |

Recommendation: required peer with the exact dev 2.5.1 pin (`~2.5.1` preferred unless cross-minor support is intended); exact runtime dependency as fallback; optional peer only after the R6 SDK-absent case passes. Disagreement preserved: one reviewer notes Gate 3 loaded with a local copy present, so "host rejects local copies" is a premise to test, not a settled fact.

### Safe upgrades vs deferred

| Item | Do now | Defer | Recommendation |
| --- | --- | --- | --- |
| vitest 5 | Proposed clear of the 2 dev criticals (not verified) | No production effect; needs a signed exception if deferred | Owner decides; reviewers disagree |
| tar 8 override | Nothing recommended | No supported fix | REJECT overrides; exception or block |
| 16 moderate (15 prod + 1 dev) | Register with review date | Wait for upstream | Register |
| Peer ranges | Narrow now | - | Narrow now |

Recommendation: apply only in-range or owner-approved upgrades; dev criticals are cleared by verified vitest 5 or a signed time-boxed exception; no advisory is declared fixed without a re-run.

### Minimum CI vs optional enhancements

| Job | Minimum | Optional | Recommendation |
| --- | --- | --- | --- |
| `npm ci` | Yes | - | Minimum |
| Typecheck | Yes | - | Minimum |
| Tests | Yes | - | Minimum |
| Pack smoke + artifact retention (14 days) | Yes | - | Minimum |
| Audit report (blocks per D7) | Yes | - | Required; owner is the manual gate for exceptions |
| Installed-tree identity | - | Yes | Add after the minimum is green |
| Dependency review | - | Yes | Add if the host supports it |
| OpenCode runtime smoke | - | Manual | Not portable in CI |

Recommendation: ship the minimum first, then add optional jobs with owner approval.

## 11. Complexity and validation effort

| Workstream | Complexity | Validation effort |
| --- | --- | --- |
| R1 metadata | S | `package.json` lint/pack; no runtime change |
| R2 SDK/peers | M | Lockfile regen, `npm ls`, host load |
| R3 toolchain/docs | S-M | `npm ci` from clean checkout |
| R4 advisories | M | Audit re-run, exception evidence |
| R5 validation/CI | M | Positive and negative pack tests, CI run |
| R6 revalidation | L | Full installed-artifact runtime run + archived evidence; R6 is the release gate and R2/R4 carry the most decision risk |

Owner decisions are recorded (2026-12-15); implementation authorization is still required before any implementation.
