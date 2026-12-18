# Security Policy

## Supported versions

Context Sentinel has been runtime-validated on **OpenCode 2.5.1** (release gates) and partially on
**2.6.1** (Phase 2/3 TUI validation); the declared SDK peer range is `~2.5.1`, so other versions
remain unsupported and unknown. The host runs Bun and the package declares `engines.bun >=1.4.4`.
Node.js cannot load the plugin. The package is **unreleased** (0.1.0): no
released version is currently supported, and no release is authorized, tagged or published, so
security fixes can only land in the repository for now.

## Reporting a vulnerability

Report privately through GitHub Security Advisories ("Report a vulnerability") on
<https://github.com/tresdos3/opencode-context-sentinel>. Private vulnerability reporting must be
enabled in the repository settings for that form to exist. If it is unavailable, open a minimal
public issue asking for a private channel and do **not** include vulnerability details. Please
include the plugin and OpenCode versions, a reproduction, and the impact you observed.

## Scope

Context Sentinel is advisory. It never compacts, forks, switches away from, or deletes sessions, and it
never acts automatically. After an explicit, two-step user confirmation it can create one
independent session in the source session's directory, queue the approved handoff summary there
with `resume: false` (without starting the agent), and open that new session only after the queue
is accepted.
It keeps bounded in-memory aggregates only (default 32 sessions, 5-minute TTL, cleared on
dispose): session IDs and numeric context/compaction totals are held in memory and never
persisted. The server entry stores only a boolean "loaded" flag in host storage. The plugin makes
no network access of its own; it reads context through host plugin APIs, including the
**experimental** `experimental.session.contextUsage` endpoint requested with `includeText: false`
and without `topItems`. Prompt or tool text, message/part IDs, file paths, model references,
errors and costs are never persisted. Handoff drafts and continuation run state (pinned IDs,
frozen summary) are held in memory only while the dialog is open and are discarded when it
closes; nothing is written to disk, the clipboard, or another destination. Host event payloads
are treated as untrusted and sanitized field by field.

## Known advisories

- The required peer `@opencode/plugin` transitively installs `tar` 7.5.24, which carries upstream
  advisories with no compatible in-range fix (22 advisories aggregated under the npm "high" entry:
  21 high, 1 moderate). Consumers inherit the same `tar` chain because `@opencode/plugin` is a
  required, auto-installed peer, so each consumer environment must assess its own exposure.
  `EXC-2026-12-15-TAR` is an **UNSIGNED draft and is not approved**; see
  `docs/reports/EXC-2026-12-15-TAR.md`.

## Not in scope

- The local agent harness (`.opencode/`, `skills/`, `templates/`, `opencode.jsonc`) is not part of
  the public repository or the package.
- Execution records under `docs/reports/executions/` are kept locally and are not published.

## Disclosure

Reports are acknowledged on a best-effort basis, and disclosure is coordinated after a fix is
available. No bounty program is offered.
