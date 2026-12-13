# Project Specification

## Vision

Context Sentinel is an installable OpenCode plugin that helps developers maintain useful, focused sessions. It observes supported context/session telemetry and recommends whether to continue, inspect, compact, fork, or prepare a handoff to a new session.

## MVP

1. Read reliable context utilization data exposed by supported OpenCode APIs.
2. Show a compact TUI health indicator.
3. Explain each warning using observable evidence.
4. Recommend continue / inspect / compact / handoff.
5. Generate a structured handoff summary.
6. Keep all session-changing actions manual.

## Health levels

- `healthy`
- `attention`
- `consider_compaction`
- `consider_new_session`
- `unknown`

Unknown is a first-class state. Missing telemetry must never be treated as zero.

## Non-goals

- Automatically compact, fork, stop, or replace sessions.
- Claim to measure model reasoning quality or forgetting.
- Send conversation content to external services.
- Build a web dashboard.
- Support other coding agents in the first release.

## Candidate signals

- Context utilization and context limit.
- Context growth over time.
- Recent message/tool activity.
- Compaction history.
- Explicit task-completed or objective-changed markers.

Topic drift and task completion detection need separate validation; the first MVP should not pretend to infer them reliably from text.
