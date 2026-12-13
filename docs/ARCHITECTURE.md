# Architecture

## Package parts

- `src/index.ts`: server plugin entry, exported as package root.
- `src/tui.tsx`: TUI plugin entry, exported as `./tui`.

## Layers

- `domain/`: framework-independent context types and deterministic evaluator.
- `application/`: use cases such as handoff generation.
- `adapters/opencode/`: future mapping from OpenCode SDK data to domain snapshots.
- `tui/`: future OpenTUI/SolidJS components.

## Data flow

OpenCode public API -> adapter -> normalized `ContextSnapshot` -> evaluator -> `HealthAssessment` -> TUI.

## Important constraint

The exact context usage fields and event names must be verified against the target OpenCode version. Do not import undocumented internal modules or assume token counts are always available.

## Persistence

No database in the first MVP. Prefer current session data and bounded in-memory observations. Add persistence only after a concrete need is established.
