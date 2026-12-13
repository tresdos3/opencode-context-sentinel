import { Plugin } from "@opencode/plugin";

/**
 * Server-side entry point.
 *
 * This initial package registers a small, non-invasive plugin identity.
 * Context telemetry integration is deliberately deferred until the exact
 * public API fields/events are verified for the target OpenCode release.
 */
export default Plugin.define({
  id: "opencode-context-sentinel",
  async setup(ctx) {
    await ctx.storage.set("context-sentinel:loaded", true);
  },
});
