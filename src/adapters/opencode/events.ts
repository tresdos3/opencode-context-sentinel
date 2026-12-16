import type { TelemetryEvent } from "../../domain/telemetry";
import { asFiniteNonNegative } from "./numeric";

/**
 * Minimal structural view of an OpenCode event.
 *
 * Only the fields this adapter may read are declared. The real event object
 * carries much more (text, models, refs, errors, costs); those fields are
 * unreachable through this type and are never copied.
 */
export interface EventLike {
  type?: string;
  created?: number;
  durable?: { seq?: number };
  data?: {
    sessionID?: string;
    tokens?: {
      input?: number;
      output?: number;
      reasoning?: number;
      cache?: { read?: number; write?: number };
    };
  };
}

/** Upper bound for a session identifier; longer values are treated as hostile. */
const MAX_SESSION_ID_LENGTH = 256;

function sessionIdOf(event: EventLike): string | undefined {
  const sessionId = event.data?.sessionID;
  if (typeof sessionId !== "string" || sessionId.length > MAX_SESSION_ID_LENGTH) {
    return undefined;
  }
  // A whitespace-only value is not an identifier. Accepted IDs are returned
  // exactly as the host sent them (untrimmed) so store keys stay byte-identical;
  // the length cap applies to the original string.
  return sessionId.trim().length > 0 ? sessionId : undefined;
}

function seqOf(event: EventLike): number | undefined {
  return asFiniteNonNegative(event.durable?.seq);
}

function mapUsage(event: EventLike): TelemetryEvent | undefined {
  const sessionId = sessionIdOf(event);
  const createdAt = asFiniteNonNegative(event.created);
  const tokens = event.data?.tokens;
  if (sessionId === undefined || createdAt === undefined || tokens === undefined) {
    return undefined;
  }

  const input = asFiniteNonNegative(tokens.input);
  const output = asFiniteNonNegative(tokens.output);
  const reasoning = asFiniteNonNegative(tokens.reasoning);
  const cacheRead = asFiniteNonNegative(tokens.cache?.read);
  const cacheWrite = asFiniteNonNegative(tokens.cache?.write);
  if (
    input === undefined ||
    output === undefined ||
    reasoning === undefined ||
    cacheRead === undefined ||
    cacheWrite === undefined
  ) {
    return undefined;
  }

  return {
    kind: "usage",
    sessionId,
    tokens: { input, output, reasoning, cacheRead, cacheWrite },
    createdAt,
  };
}

function mapCompaction(
  event: EventLike,
  kind: "compaction_started" | "compaction_ended" | "compaction_failed",
): TelemetryEvent | undefined {
  const sessionId = sessionIdOf(event);
  const seq = seqOf(event);
  if (sessionId === undefined || seq === undefined) {
    return undefined;
  }
  return { kind, sessionId, seq };
}

/**
 * Maps an OpenCode event to the normalized telemetry union.
 *
 * Unknown types and malformed payloads return undefined. Compaction events
 * without a durable seq are dropped, since the store cannot deduplicate them;
 * usage events are ordered by their created time instead. Field picking is
 * explicit: no input object is spread and no non-allowlisted field is read.
 */
export function mapEvent(event: EventLike): TelemetryEvent | undefined {
  switch (event.type) {
    case "session.usage.updated":
      return mapUsage(event);

    case "session.compaction.started":
      return mapCompaction(event, "compaction_started");

    case "session.compaction.ended":
      return mapCompaction(event, "compaction_ended");

    case "session.compaction.failed":
      return mapCompaction(event, "compaction_failed");

    case "session.idle": {
      const sessionId = sessionIdOf(event);
      return sessionId === undefined ? undefined : { kind: "idle", sessionId };
    }

    case "session.deleted": {
      const sessionId = sessionIdOf(event);
      return sessionId === undefined ? undefined : { kind: "deleted", sessionId };
    }

    default:
      return undefined;
  }
}
