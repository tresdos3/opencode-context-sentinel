# Cleanup Tasks

Separate task record for four low-severity Phase 0 findings. **Not part of Phase 1 and not executed.** No item may be started without owner approval.

## CLEANUP-1 — Durable storage contradicts ADR-004
- **Evidence:** `src/index.ts:13` calls `ctx.storage.set("context-sentinel:loaded", true)`; `docs/DECISIONS.md:15-17` (ADR-004) accepts no persistence initially.
- **Why it matters:** The plugin writes durable state before any validated persistence requirement exists.
- **Proposed action:** Remove the write, or amend ADR-004 with the justification for storing a load flag.
- **Risk/notes:** Low; check nothing depends on the flag before removing it.
- **Status:** OPEN - requires separate owner approval

## CLEANUP-2 — Handoff emits session ID
- **Evidence:** `src/application/handoff.ts:44` includes `input.snapshot.sessionId`; `docs/DECISIONS.md:25` (ADR-006) says handoff session IDs are omitted or truncated by default.
- **Why it matters:** Handoff output may leak session identifiers against the privacy decision.
- **Proposed action:** Omit or truncate by default; include the full ID only opt-in "if approved by the user".
- **Risk/notes:** Low; reduces handoff traceability.
- **Status:** OPEN - requires separate owner approval

## CLEANUP-3 — Unpinned @opencode/plugin dependency
- **Evidence:** `package.json:35` declares `"@opencode/plugin": "latest"`; `package-lock.json:1770-1771` pins 2.5.1.
- **Why it matters:** Installs can resolve a different version than the verified one, breaking API compatibility (ADR-005).
- **Proposed action:** Pin a semver range or exact version matching the validated release.
- **Risk/notes:** Low; requires re-validating the plugin API against the chosen version.
- **Status:** OPEN - requires separate owner approval

## CLEANUP-4 — Broad permission grants in opencode.jsonc
- **Evidence:** `opencode.jsonc:3-8` grants action `*` on resource `*` with effect `ask`; `opencode.jsonc:9-13` allows all reads.
- **Why it matters:** Wider than ADR-006's least-privilege intent (read-only telemetry, no session actions).
- **Proposed action:** Narrow to the specific actions and resources the plugin actually needs.
- **Risk/notes:** Low; over-restricting may break local workflows.
- **Status:** OPEN - requires separate owner approval
