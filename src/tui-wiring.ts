import {
  createContextTelemetry,
  type ContextTelemetry,
  type ContextUsagePort,
} from "./application/context-telemetry";
import { type TelemetryStore } from "./application/telemetry-store";

/** The fixed set of host events this plugin consumes. */
export const TUI_EVENT_TYPES = [
  "session.usage.updated",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.idle",
  "session.deleted",
] as const;

export type TuiEventType = (typeof TUI_EVENT_TYPES)[number];

export interface TuiWiringOptions {
  contextUsage: ContextUsagePort;
  on: (type: TuiEventType, handler: (event: unknown) => void) => () => void;
  currentSessionID: () => string | undefined;
  /** Notified after every ingest and every settled refresh, for reactive views. */
  onChange?: () => void;
  now?: () => number;
  store?: TelemetryStore;
}

export interface TuiWiring {
  telemetry: ContextTelemetry;
  /** Refreshes the active session, if any; never throws and never rejects. */
  refreshActive(): void;
  /** Unsubscribes every listener and disposes telemetry; safe on failure. */
  cleanup(): void;
}

/**
 * SDK-free TUI wiring.
 *
 * Feeds the six allowlisted host events into the bounded telemetry store and
 * refreshes the active session on setup and after idle/deleted events. All
 * state lives on the bounded store entry or in the fixed subscription array;
 * there are no timers, loops, or side tables.
 */
export function createTuiWiring(options: TuiWiringOptions): TuiWiring {
  const telemetry = createContextTelemetry({
    usage: options.contextUsage,
    store: options.store,
    now: options.now,
  });

  const notify = (): void => {
    if (options.onChange === undefined) {
      return;
    }
    try {
      options.onChange();
    } catch {
      // A host listener must not break event ingestion.
    }
  };

  const refreshActive = (): void => {
    let sessionID: string | undefined;
    try {
      sessionID = options.currentSessionID();
    } catch {
      // A throwing router means "no active session".
      return;
    }
    if (sessionID === undefined) {
      return;
    }
    void telemetry.refreshUsage(sessionID).then(notify, notify);
  };

  const unsubscribes: Array<() => void> = [];
  for (const type of TUI_EVENT_TYPES) {
    const handler = (event: unknown): void => {
      telemetry.ingest(event);
      notify();
      if (type === "session.idle" || type === "session.deleted") {
        refreshActive();
      }
    };
    try {
      unsubscribes.push(options.on(type, handler));
    } catch {
      // One failing subscription must not prevent the others.
    }
  }

  const cleanup = (): void => {
    try {
      for (const unsubscribe of unsubscribes) {
        try {
          unsubscribe();
        } catch {
          // Keep releasing the remaining subscriptions.
        }
      }
    } finally {
      telemetry.dispose();
    }
  };

  return { telemetry, refreshActive, cleanup };
}
