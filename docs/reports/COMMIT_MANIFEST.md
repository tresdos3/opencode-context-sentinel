# Commit Manifest - Initial Public Publication

- Repository: https://github.com/tresdos3/opencode-context-sentinel (branch `dev`)
- Snapshot date: 2026-12-16
- Reviewed by: dependency-auditor, security-auditor, software-architect, code-reviewer
- **Status: COMMIT MANIFEST READY FOR OWNER APPROVAL** - the execution precondition in section 10 must be met first.

## 1. Git state

- HEAD `4a62216` ("first commit"); 1 commit; 0 remotes; 0 tags.
- Snapshot working tree: 3 staged, 13 unstaged tracked, 150 untracked.
- Counts move while reports are written; recheck with `git status` before executing.

## 2. Classification

| Class | Count | Detail |
|---|---:|---|
| Include | 63 | src 17, tests 19, package metadata/lockfile/config 7, CI 1, scripts 2, docs non-executions 17 |
| Exclude | 48 | .opencode 32, skills 8, templates 7, opencode.jsonc 1 |
| Uncertain | 61 | docs/reports/executions/** |
| **Total** | **172** | |

The 7 root entries are package metadata/lockfile/config plus README/LICENSE (enumerated in section 3).

## 3. Include manifest (63)

- `src/**` - 17 files
- `tests/**` - 19 files
- Root files - 7: `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `README.md`, `LICENSE`
- `.github/workflows/ci.yml` - 1
- `scripts/check-pack.mjs`, `scripts/audit-policy.mjs` - 2
- `docs/*.md` - 7: `docs/API_VALIDATION.md`, `docs/ARCHITECTURE.md`, `docs/CLEANUP_TASKS.md`, `docs/DECISIONS.md`, `docs/PROJECT_SPEC.md`, `docs/PUBLISHING.md`, `docs/ROADMAP.md`
- `docs/reports/*.md` and `docs/reports/*.json` except `executions/**` - 10: `docs/reports/EXC-2026-12-15-TAR.md`, `docs/reports/PHASE_1_COMPLETION.md`, `docs/reports/PHASE_2_COMPLETION.md`, `docs/reports/PHASE_3_COMPLETION.md`, `docs/reports/PHASE_4_GATE_1_ANOMALY_INVESTIGATION.md`, `docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md`, `docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md`, `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md`, `docs/reports/PHASE_4_RELEASE_REMEDIATION_PLAN.md`, `docs/reports/security-exceptions.json`

## 4. Exclude manifest (48)

- `.opencode/**` - 32
- `skills/**` - 8
- `templates/**` - 7
- `opencode.jsonc` - 1

Rationale: local harness/agent configuration with broad permission grants (CLEANUP-4); not needed to build or run the plugin. Keep them in `.git/info/exclude` rather than the public `.gitignore`.

## 5. Uncertain - docs/reports/executions/** (61 files, ~64 KB)

Owner decision. software-architect recommends excluding them from the initial publication (include only if full audit history is an explicit goal). security-auditor found no secrets in them. One record contains a subagent session ID; redaction is optional.

## 6. Security findings

- No material risk for publication.
- No secrets, credentials or home paths found in the candidate files; test fixtures are synthetic.
- The TAR exception is unsigned (`signed: false` in `security-exceptions.json`); its document SHA-256 matches the register.
- Gate records are present but not cryptographically baseline-provable.

## 7. Independent reviewer findings and dispositions

- dependency-auditor - HIGH: index `package.json` is stale relative to the staged lockfile. Stage `package.json` together with `package-lock.json`.
- code-reviewer:
  - H1: do not commit the current index; build the commit from the working tree with explicit pathspecs.
  - M2: decide whether `docs/CLEANUP_TASKS.md` is included.
  - M3: docs describe the pre-commit state.
  - M4: the exclude set is not enforced by `.gitignore`.
  - L1: add `*.tgz` to `.gitignore`.
  - L2: consider `.gitattributes` for a byte-exact hash.
- software-architect: exclude harness and executions; add `SECURITY.md` (and `CONTRIBUTING`/`CHANGELOG`); overall structure is coherent.
- security-auditor: all include paths are publishable.

## 8. Proposed initial repository tree (top level)

```
.github/workflows/ci.yml
.gitignore
LICENSE
README.md
package.json
package-lock.json
tsconfig.json
vitest.config.ts
scripts/
src/{index.ts,tui.tsx,tui-wiring.ts,domain,application,adapters/opencode}
tests/{unit,integration,fixtures}
docs/ (+ docs/reports)
```

## 9. Expected first commit scope

- 65 files (final public manifest: includes `SECURITY.md` and this report).
- ~662 KB (~661,595 bytes) of source and documentation text; `package-lock.json` dominates at 5,685 lines.
- 48 harness files excluded. If executions are included: +61 files (~64 KB).

## 10. Execution precondition (HIGH)

The approved snapshot was staged and verified on 2026-12-16 (65/65 paths, no excluded path). Later pre-commit remediation edits are intentionally unstaged and must be re-staged before executing the commit series: `scripts/audit-policy.mjs` (cwd-independent document resolution, advisory case matching), `docs/reports/security-exceptions.json` (register-relative document path), `README.md`, this manifest, and the new `tests/unit/audit-policy.test.ts` (R1 mandated a test; it is the 66th proposed public path and needs owner approval).

## Execution history: the 13-commit plan

The public scope above is separate from how it is committed. The approved plan (independently reviewed) is:

1. `build(package)` - package metadata, lockfile, `.gitignore`, validation scripts
2. `feat(domain)` - context types, telemetry events, percent formatting, evaluator
3. `feat(adapters)` - OpenCode payload normalizers
4. `test(integration)` - adapters composed with the evaluator
5. `feat(application)` - context status view model
6. `feat(application)` - editable handoff preview state machine
7. `feat(application)` - bounded telemetry store and context telemetry
8. `feat(tui)` - host event wiring, indicator, details panel, handoff dialog
9. `docs(security)` - unsigned TAR exception and register
10. `ci` - GitHub Actions validation (green only after the owner signs the exception)
11. `docs(reports)` - phase completion and gate reports
12. `docs` - public documentation and security policy
13. `docs(reports)` - this manifest

Six of the 65 approved paths are already at target content in HEAD and appear in no commit.

Before executing the series:
- Re-stage every include path from the working tree with explicit pathspecs.
- Confirm `package.json` and `package-lock.json` are staged together.
- Never use `git add -A` or `git add .`: the 48 excluded files are not gitignored.

## 11. Remaining owner decisions

- [ ] Include or exclude `docs/reports/executions/**`.
- [ ] Confirm the harness exclude set.
- [ ] Add `SECURITY.md` (and `CONTRIBUTING`/`CHANGELOG`) before publication.
- [ ] Optional: redact the subagent session ID in the execution record.
- [ ] `.gitignore` additions (`*.tgz`) and optional `.gitattributes`.
- [ ] `docs/CLEANUP_TASKS.md`: include as-is or refresh.
- [ ] Authorize commit, remote, tag and push (not granted).

## Final owner decision (2026-12-16)

The owner approved a single public repository (`github.com/tresdos3/opencode-context-sentinel`) with
no private companion repository, and decided that excluded files stay local and untouched (no
branches, submodules, releases or archives preserve them on GitHub).

- **INCLUDE (final, owner-approved 2026-12-16):** the 63 paths above plus `SECURITY.md` plus `docs/reports/COMMIT_MANIFEST.md` itself plus `tests/unit/audit-policy.test.ts` (R1-mandated policy test) = 66 files.
- **EXCLUDE (final):** the 48 harness paths above **plus `docs/reports/executions/**` (67 execution records at the 2026-12-16 inventory)** = 115 files; the execution-record count grows by one per record written.
  `docs/reports/COMMIT_MANIFEST.md` itself is included as a project report.
- **UNCERTAIN:** none; the execution-records boundary is decided (excluded).

Dependency check: no file under `templates/` is referenced by `src/`, `scripts/`, `.github/` or
`package.json` (grep: no matches), so excluding it cannot break runtime or packaging.

Reference resolution: `docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md:103,106` mention local
execution-record directories. Those are historical Gate records and are not modified; the
referenced records are local-only and are not part of the public repository. Readers should treat
those paths as unavailable in the public tree.

Proposed staging command (explicit pathspecs, never `git add -A`):

```sh
git add -- .gitignore .github/workflows/ci.yml LICENSE README.md SECURITY.md \
  package.json package-lock.json tsconfig.json vitest.config.ts \
  scripts/check-pack.mjs scripts/audit-policy.mjs src tests \
  docs/API_VALIDATION.md docs/ARCHITECTURE.md docs/CLEANUP_TASKS.md docs/DECISIONS.md \
  docs/PROJECT_SPEC.md docs/PUBLISHING.md docs/ROADMAP.md \
  docs/reports/COMMIT_MANIFEST.md docs/reports/EXC-2026-12-15-TAR.md \
  docs/reports/PHASE_1_COMPLETION.md docs/reports/PHASE_2_COMPLETION.md docs/reports/PHASE_3_COMPLETION.md \
  docs/reports/PHASE_4_GATE_1_ANOMALY_INVESTIGATION.md docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md \
  docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md \
  docs/reports/PHASE_4_RELEASE_REMEDIATION_PLAN.md docs/reports/security-exceptions.json
```

This command was executed on 2026-12-16 for the approved snapshot (65/65 verified). Later
pre-commit remediation edits are unstaged and must be re-staged before the commit series; the
command above re-stages the stale index entries from the working tree and excludes every harness
file and execution record.

Local safeguard (owner action): `.git/info/exclude` is empty. Before committing, add
`.opencode/`, `skills/`, `templates/`, `opencode.jsonc` and `docs/reports/executions/` there so a
future `git add` cannot pick them up. This modifies local Git configuration and is therefore not
performed by this task.

## Restaging (2026-12-16, owner-approved 66-path scope)

Sections above record the pre-restaging 65-path state; this section supersedes their counts.

- Fresh inventory: 181 candidate paths = **66 include + 115 exclude** (48 harness + 67 execution records). Untracked 116, unstaged tracked 4. Excluded files remain locally present and untouched.
- The owner approved including `tests/unit/audit-policy.test.ts`; execution records stay excluded.
- Revised commit notes: commit 1 (`build(package)`) also carries `scripts/audit-policy.mjs` and `tests/unit/audit-policy.test.ts`; commit 9 (`docs(security)`) carries the updated register and exception document; CI stays fail-closed while the exception is unsigned.
- Exact staging command (66 explicit pathspecs, no reset):

```sh
git add -- .github/workflows/ci.yml .gitignore docs/API_VALIDATION.md docs/ARCHITECTURE.md docs/CLEANUP_TASKS.md docs/DECISIONS.md docs/PROJECT_SPEC.md docs/PUBLISHING.md docs/reports/COMMIT_MANIFEST.md docs/reports/EXC-2026-12-15-TAR.md docs/reports/PHASE_1_COMPLETION.md docs/reports/PHASE_2_COMPLETION.md docs/reports/PHASE_3_COMPLETION.md docs/reports/PHASE_4_GATE_1_ANOMALY_INVESTIGATION.md docs/reports/PHASE_4_GATE_1_RUNTIME_VALIDATION.md docs/reports/PHASE_4_GATE_2_HANDOFF_PREVIEW.md docs/reports/PHASE_4_GATE_3_RELEASE_READINESS.md docs/reports/PHASE_4_RELEASE_REMEDIATION_PLAN.md docs/reports/security-exceptions.json docs/ROADMAP.md LICENSE package-lock.json package.json README.md scripts/audit-policy.mjs scripts/check-pack.mjs SECURITY.md src/adapters/opencode/context-usage.ts src/adapters/opencode/events.ts src/adapters/opencode/numeric.ts src/adapters/opencode/session-fallback.ts src/adapters/opencode/token-usage.ts src/application/context-status.ts src/application/context-telemetry.ts src/application/handoff-preview.ts src/application/handoff.ts src/application/telemetry-store.ts src/domain/context.ts src/domain/evaluator.ts src/domain/percent.ts src/domain/telemetry.ts src/index.ts src/tui-wiring.ts src/tui.tsx tests/fixtures/clock.ts tests/fixtures/fakes.ts tests/fixtures/rich-telemetry.ts tests/integration/adapters-evaluator.test.ts tests/integration/handoff-preview-flow.test.ts tests/integration/tui-wiring.test.ts tests/unit/audit-policy.test.ts tests/unit/context-fetch.test.ts tests/unit/context-status-hardening.test.ts tests/unit/context-status.test.ts tests/unit/context-usage.test.ts tests/unit/evaluator.test.ts tests/unit/event-reducer.test.ts tests/unit/fixture-redaction.test.ts tests/unit/handoff-preview.test.ts tests/unit/percent.test.ts tests/unit/server-fallback.test.ts tests/unit/session-state.test.ts tests/unit/token-usage.test.ts tests/unit/tui-wiring.test.ts tsconfig.json vitest.config.ts
```

## R2 proposed manifest (2026-12-18) - supersedes the above for the next commit

- Git state: HEAD `340da63` on `main`; `origin` exists; no tags or releases. `.git/info/exclude` now hides the local harness paths and `docs/reports/executions/`.
- Do **not** reuse the 66-path staging command above. The next commit is 21 paths: 12 modified tracked files + 9 new source/test files.
- Excluded from the commit: `.opencode/`, `skills/`, `templates/`, `opencode.jsonc`, `docs/reports/executions/` (local-only), `node_modules/` (ignored), and all gate/temp artifacts. No generated, sensitive, or unrelated file is visible.

Modified tracked (12):
`.github/workflows/ci.yml`, `LICENSE`, `README.md`, `SECURITY.md`, `docs/API_VALIDATION.md`, `docs/DECISIONS.md`, `docs/PUBLISHING.md`, `docs/ROADMAP.md`, `docs/reports/COMMIT_MANIFEST.md`, `package-lock.json`, `package.json`, `src/tui.tsx`.

New (9):
`src/application/context-presentation.ts`, `src/application/handoff-continuation.ts`, `src/application/handoff-presentation.ts`, `src/application/theme-roles.ts`, `tests/integration/handoff-continuation-flow.test.ts`, `tests/unit/context-presentation.test.ts`, `tests/unit/handoff-continuation.test.ts`, `tests/unit/handoff-presentation.test.ts`, `tests/unit/theme-roles.test.ts`.

Rationale: the nine new files plus `src/tui.tsx` and `docs/DECISIONS.md` are the approved continuation work; the remaining modified files are R1 metadata/license/documentation changes. `private: true` blocks npm publication; the tar exception stays unsigned.

Proposed commit message:
`feat: add confirmed handoff continuation and release metadata`

Expected CI: `.github/workflows/ci.yml` on push to `main`; all steps should pass except the consumer-shape audit, which remains red while the tar exception is unsigned.
