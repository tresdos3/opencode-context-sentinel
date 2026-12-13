# Roadmap

## Phase 0 — API discovery and scope
- [ ] Validate server and TUI plugin contracts for the target OpenCode version.
- [ ] Identify exact context usage/token fields and lifecycle events.
- [ ] Confirm supported compact/fork/new-session actions.
- [ ] Approve the MVP and thresholds.

## Phase 1 — Domain core
- [x] Define context snapshot and assessment types.
- [x] Implement baseline explainable evaluator.
- [x] Add unit tests for thresholds and missing telemetry.
- [ ] Add tests for growth-rate observations once telemetry is known.

## Phase 2 — OpenCode adapter
- [ ] Read live context/session metadata through public APIs.
- [ ] Normalize missing and partial telemetry.
- [ ] Add fixtures and integration tests.

## Phase 3 — Native TUI
- [ ] Add status indicator.
- [ ] Add details panel and recommendations.
- [ ] Add command/keybinding entry points using documented APIs.

## Phase 4 — Handoff and release
- [x] Add initial handoff formatter.
- [ ] Add user-editable handoff preview.
- [ ] Test installed package in real OpenCode.
- [ ] Publish npm package and document supported versions.
