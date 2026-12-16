# Phase 4 Gate 2 — Handoff Preview

- Date: 2026-12-15
- Status: **ACCEPTED AS PARTIAL** (owner acceptance 2026-12-15; not an unconditional PASS)
- Scope: user-editable handoff preview (Gate 2). Gate 3 (release readiness) is not authorized.

## Owner acceptance

On 2026-12-15 the owner formally accepted Gate 2 as **PARTIAL**. Accepted: the implementation, the review, and the documented tests. This is **not an unconditional PASS**: acceptance is bounded by the limitations and deferred work below, which remain open and unchanged. Gate 3 is **not authorized**.

## Implemented behavior

- SDK-free `src/application/handoff-preview.ts`:
  - `createHandoffPreview` generates the draft with the existing `createHandoff()` and wraps it in a state machine: `generated`/`current`/`modified`, validation `empty`/`too_large` at `HANDOFF_MAX_CHARS` = 20,000 UTF-16 code units, `reset`, `confirm`, `cancel`, and settled no-ops. Only a valid `confirm` yields content.
  - `buildHandoffProvenance` returns the indicator, the six status rows, and the caveat from `buildContextStatus`/`buildStatusRows`/`statusCaveat`.
  - `reduceHandoffDialog` maps a confirm/cancel/dismiss event to the next state plus the close and toast actions.
- Draft generation deliberately passes **no snapshot** to `createHandoff`, so the Session metadata section is always `- No session metadata supplied`; session ID, timestamp, path, model, error, and cost cannot enter the editable text. Provenance is displayed separately above the editor.
- `src/tui.tsx` registers `context-sentinel.handoff` (palette and `/handoff`, no keybind) and opens an `xlarge` dialog with a focused, uncontrolled textarea (`initialValue` once; state is never fed back), a live `N / 20000 chars (generated|edited) - valid|empty|over limit` line, and the hint `ctrl+o confirm · esc cancel`.
- Confirm validates the draft: valid closes the dialog and shows an info toast; invalid keeps it open with a warning toast. Escape/dismiss cancels without a success toast.
- Confirmed content is **not retained** because no destination (clipboard/export) is authorized.
- No persistence, clipboard, storage, session creation/fork/switch/delete/compaction, background service, or new dependency. `src/application/handoff.ts` is unchanged; CLEANUP-2 is untouched.

## Files

- Added: `src/application/handoff-preview.ts`, `tests/unit/handoff-preview.test.ts`, `tests/integration/handoff-preview-flow.test.ts`
- Changed: `src/tui.tsx`, `src/application/context-status.ts` (review hardening only)
- Docs: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (ADR-011), `docs/API_VALIDATION.md`, `docs/ROADMAP.md`, `README.md`, this report
- Untouched: `src/application/handoff.ts`, `docs/CLEANUP_TASKS.md`

## Agents and contributions

- software-architect: design of the preview state machine, provenance separation, and dialog reducer.
- api-specialist: verification of the dialog, textarea, and clipboard TUI APIs.
- typescript-specialist: implementation (`handoff-preview.ts`, `tui.tsx`), the keyboard fix, and the review fixes.
- integration-tester: unit and integration tests.
- security-auditor: security review.
- code-reviewer: code review.
- test-strategist: test-gap review.
- e2e-tester: TUI interaction validation (PARTIAL: confirmation toast unverified).
- documentation-writer: these docs.

## Validation results

- `npx tsc --noEmit` — PASS
- `npx vitest run` — PASS (16 files, 355 tests)
- Security review: risks to address, low severity (hostile `compactionCount`/`source`, throwing getters, `preventDefault` guard) — all fixed.
- Code review: approve with nits (dead `confirmedHandoff` removed, reducer default no-op, `maxLength > 0`, close-before-toast, comment fixes) — addressed.
- Test-strategist review: canary/boundary gaps — tests added.
- E2E-tester review: TUI interaction PARTIAL (toast unverified).

## Runtime observations

Environment: OpenCode v2.5.1, fully HOME/XDG-isolated TUI, private server, no provider calls.

- `/handoff` appeared in slash completion and opened the dialog.
- The dialog rendered provenance and a 365-character generated draft (valid).
- Typing changed it to 368 characters (edited), still valid.
- Escape closed the dialog (cancel).
- `ctrl+enter` and `meta+enter` did **not** confirm; a newline was inserted.
- After the fix, `ctrl+o` confirmed and closed the dialog.
- The confirmation toast was **not captured: UNVERIFIED**. The confirmed content was not retrievable by design.
- Panel/footer telemetry in the isolated session showed `ctx 0%`, measured.

## Security findings (resolved)

- Hostile `compactionCount`/`source` values could reach the provenance display; sanitized in `buildContextStatus`.
- Throwing snapshot getters could escape the provenance builder; reads are now guarded.
- A malformed key event could surface an error; the `preventDefault`/`stopPropagation` path is guarded.
- All were rated low and are fixed.

## Deferred

- A reset control (`ctrl+r`) for the edited/generated distinction.
- A destination for the confirmed handoff (clipboard via OSC52 or export), pending owner decision.
- Runtime capture of the confirmation toast.
- `ctrl/meta+enter` delivery in real terminals.
- Theme integration.
- Runtime confirmation in a real installation.

## Limitations

- The Solid JSX shell is not executed by the current test suite (no Solid JSX transform; only `.test.ts` is collected), so dialog rendering and keyboard wiring are covered only by the isolated runtime observations above.
- The draft is validated for `empty`/`too_large` only; there is no content check.
- Confirmed content is intentionally discarded because no destination is authorized.
- Toast rendering is unverified at runtime.
- Terminal chord limitations: `ctrl+enter`/`meta+enter` are not reliably delivered; `ctrl+o` was observed to work.
- No UI reset affordance.
- Real-install runtime validation is deferred.
- Theme integration is deferred.

## Gate status

Gate 2 is **ACCEPTED AS PARTIAL** (owner acceptance 2026-12-15), not an unconditional PASS. The limitations and deferred work listed above remain open and unchanged. Gate 3 is **NOT AUTHORIZED** and remains not started. This report makes no release claim.
