import type { ContextSnapshot } from "../domain/context";
import {
  mapContextUsage,
  type ContextUsageInput,
} from "../adapters/opencode/context-usage";
import { mapEvent, type EventLike } from "../adapters/opencode/events";
import { asFiniteNonNegative } from "../adapters/opencode/numeric";
import { mapSessionFallback } from "../adapters/opencode/session-fallback";
import {
  createTelemetryStore,
  type TelemetryStore,
} from "./telemetry-store";

/** Structural subset of a session record (no SDK import). */
export interface SessionInfoLike {
  id?: string;
  model?: { id?: string; providerID?: string };
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
}

/** Structural subset of a model record (no SDK import). */
export interface ModelInfoLike {
  limit?: { context?: number };
}

export interface ContextUsagePort {
  contextUsage(input: {
    sessionID: string;
    includeText: false;
  }): Promise<ContextUsageInput>;
}

export interface SessionPort {
  get(input: { sessionID: string }): Promise<SessionInfoLike>;
}

export interface ModelPort {
  default(input?: {
    location?: { directory?: string };
  }): Promise<{ data?: ModelInfoLike | null }>;
}

export interface ContextTelemetryOptions {
  usage?: ContextUsagePort;
  session?: SessionPort;
  model?: ModelPort;
  store?: TelemetryStore;
  now?: () => number;
}

export interface ContextTelemetry {
  refreshUsage(sessionID: string): Promise<ContextSnapshot>;
  refreshFallback(sessionID: string): Promise<ContextSnapshot>;
  ingest(event: unknown): void;
  snapshot(sessionID: string): ContextSnapshot | undefined;
  dispose(): void;
}

function toEventLike(event: unknown): EventLike | undefined {
  return typeof event === "object" && event !== null ? (event as EventLike) : undefined;
}

/**
 * Application use cases over telemetry ports.
 *
 * Every refresh resolves to a ContextSnapshot and never rejects: failures are
 * collapsed to an `unavailable` snapshot, and error details are discarded.
 * An unusable pull never downgrades a usable stored snapshot: when the pull
 * yields no used tokens while the store already has some, the stored snapshot
 * is returned unchanged (including its `throughSeq`).
 *
 * Pull freshness (`throughSeq`) is tracked on the bounded telemetry entry, so
 * it is capped, expires, and is evicted with its session rather than growing
 * an unbounded side table.
 */
export function createContextTelemetry(
  options: ContextTelemetryOptions = {},
): ContextTelemetry {
  const { usage, session, model } = options;
  const now = options.now ?? Date.now;
  const store = options.store ?? createTelemetryStore();

  const unavailable = (sessionID: string, observedAt: number): ContextSnapshot =>
    mapContextUsage({ sessionID, window: {} }, observedAt);

  return {
    async refreshUsage(sessionID) {
      const observedAt = now();
      if (usage === undefined) {
        return unavailable(sessionID, observedAt);
      }

      try {
        // `topItems` is intentionally omitted: it is optional, the host
        // rejects 0 (HTTP 400, requires >= 1), and bucket items are never
        // consumed by the allowlist adapter anyway.
        const input = await usage.contextUsage({
          sessionID,
          includeText: false,
        });
        // The payload's sessionID is untrusted: only the requested ID may
        // reach stored or returned state.
        const pulled: ContextSnapshot = {
          ...mapContextUsage(input, observedAt),
          sessionId: sessionID,
        };

        // An unusable pull never downgrades a usable stored snapshot: keep
        // the stored state (and its throughSeq) untouched.
        const stored = store.snapshot(sessionID);
        if (pulled.usedTokens === undefined && stored?.usedTokens !== undefined) {
          return { ...stored, sessionId: sessionID };
        }

        // Merge every known count so a pull that omits the count cannot
        // regress a higher stored one. The event counter's default zero adds
        // no information and would turn an omitted count into zero.
        const eventCount = store.get(sessionID)?.compactionCount;
        const counts = [
          pulled.compactionCount,
          stored?.compactionCount,
          eventCount === 0 ? undefined : eventCount,
        ].filter((count): count is number => count !== undefined);
        const compactionCount = counts.length === 0 ? undefined : Math.max(...counts);

        const recorded = store.recordSnapshot(
          sessionID,
          { ...pulled, compactionCount },
          asFiniteNonNegative(input.throughSeq),
        );
        const current = recorded ?? store.snapshot(sessionID);
        return current === undefined
          ? unavailable(sessionID, observedAt)
          : { ...current, sessionId: sessionID };
      } catch {
        return unavailable(sessionID, observedAt);
      }
    },

    async refreshFallback(sessionID) {
      const observedAt = now();
      if (session === undefined) {
        return mapSessionFallback({ sessionID }, observedAt);
      }

      try {
        const info = await session.get({ sessionID });
        let contextLimit: number | undefined;
        if (model !== undefined) {
          try {
            const result = await model.default();
            contextLimit = result.data?.limit?.context;
          } catch {
            contextLimit = undefined;
          }
        }
        return mapSessionFallback(
          { sessionID, tokens: info.tokens, contextLimit },
          observedAt,
        );
      } catch {
        return mapSessionFallback({ sessionID }, observedAt);
      }
    },

    ingest(event) {
      const eventLike = toEventLike(event);
      if (eventLike === undefined) {
        return;
      }
      try {
        const normalized = mapEvent(eventLike);
        if (normalized !== undefined) {
          store.apply(normalized);
        }
      } catch {
        // Malformed events are ignored; ingestion must never break the host.
      }
    },

    snapshot(sessionID) {
      return store.snapshot(sessionID);
    },

    dispose() {
      store.clear();
    },
  };
}
