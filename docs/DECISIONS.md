# Decisions

## ADR-001 — npm package distribution
**Status:** Proposed  
Package name: `opencode-context-sentinel`. Package exports server and TUI parts.

## ADR-002 — Advisory-only behavior
**Status:** Accepted for MVP  
The plugin never changes session state automatically.

## ADR-003 — Explainable heuristics
**Status:** Accepted for MVP  
Every assessment includes reasons. Missing telemetry produces `unknown`.

## ADR-004 — No database initially
**Status:** Accepted for MVP  
Avoid persistence until validated requirements justify it.

## ADR-005 — Public OpenCode APIs only
**Status:** Required  
No undocumented internal APIs. Validate the target version before implementation.
