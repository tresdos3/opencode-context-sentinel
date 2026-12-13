import { Plugin } from "@opencode/plugin/tui";

/**
 * TUI entry point placeholder.
 *
 * The panel and status contribution will be implemented after verifying the
 * current TUI SDK's command/panel contracts and context telemetry. Keeping
 * this entry separate allows the package to load its TUI part when ready.
 */
export default Plugin.define({
  id: "opencode-context-sentinel-tui",
  setup() {
    // Intentionally no UI contribution in the starter.
  },
});
