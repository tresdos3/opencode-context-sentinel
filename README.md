# Context Sentinel

**An advisory context-health plugin for OpenCode.**

Context Sentinel helps developers decide whether to continue a session, compact its context, fork an exploration, or start a fresh session. It surfaces observable signals and explains its recommendations. It does not make session changes automatically.

> **Status:** Early starter / API validation required. This package is structured as an OpenCode plugin, but it has not yet been tested against a real OpenCode installation or published to npm.

## Install (after publishing)

```bash
opencode plugin add opencode-context-sentinel
```

Pin an exact release:

```bash
opencode plugin add opencode-context-sentinel@1.0.0
```

OpenCode installs npm package plugins from its plugin manager. The package name is reserved here as the intended distribution name; it is not published by this starter.

## Local development

Requirements: Bun and a recent OpenCode version with the modular `@opencode/plugin` API.

```bash
bun install
bun run typecheck
bun test
```

For local plugin testing, use a local package directory in the OpenCode plugin configuration according to the current OpenCode documentation. Do not assume the npm install command will work until the package is published.

## What is planned

- Context utilization display when OpenCode exposes reliable metrics.
- Session activity indicators.
- Explainable health levels: healthy, attention, consider compacting, consider new session, unknown.
- Advisory recommendations only.
- Handoff summary for starting a new session.
- Native OpenCode TUI presentation.

## Safety and limitations

- No automatic compaction, session switching, forking, or deletion.
- No claim to measure model quality or whether a model is "forgetting".
- Missing telemetry is shown as unavailable, never treated as zero.
- Topic drift detection is not implemented in this starter.
- Exact thresholds will be selected after observing real telemetry from supported OpenCode versions.

## Project structure

```text
src/
  domain/                 # Framework-independent types and rules
  application/            # Use cases
  adapters/opencode/      # OpenCode API integration
  tui/                    # Native TUI part
  index.ts                # Server plugin entry
  tui.tsx                 # TUI plugin entry
docs/
  PROJECT_SPEC.md
  ARCHITECTURE.md
  ROADMAP.md
  DECISIONS.md
tests/
  unit/
```

## Package layout

This package exports two parts:

- `.` — server plugin entry.
- `./tui` — terminal UI plugin entry.

The modular plugin API and package export structure follow the current OpenCode plugin documentation. Validate compatibility with the exact OpenCode version you target before publishing.

## Development status

This ZIP is a plugin-ready project scaffold with a minimal server entry and domain evaluator. The TUI entry is intentionally conservative pending validation of the current TUI SDK types and available context telemetry. It should be treated as a development starter, not a production release.

## License

MIT. See [LICENSE](LICENSE).
