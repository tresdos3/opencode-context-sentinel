import type { ContextSnapshot, TelemetrySource } from "../domain/context";
import type { TelemetryEvent } from "../domain/telemetry";

/** Allowlisted view of one session's telemetry aggregates. */
export interface TelemetryView {
  snapshot: ContextSnapshot;
  compactionCount: number;
  compactionInProgress: boolean;
}

export interface TelemetryStoreOptions {
  maxEntries?: number;
  ttlMs?: number;
  now?: () => number;
}

export interface TelemetryStore {
  get(sessionID: string): TelemetryView | undefined;
  apply(event: TelemetryEvent): void;
  snapshot(sessionID: string): ContextSnapshot | undefined;
  /**
   * Records a snapshot pulled from a richer source (e.g. contextUsage).
   *
   * When `throughSeq` is provided and the entry already holds a higher one,
   * the pull is stale and nothing is written: the call returns undefined so
   * the caller can fall back to the current state. Otherwise the snapshot (and
   * the sequence, when provided) are stored and the recorded snapshot is
   * returned. The sequence lives on the bounded entry, so it expires and
   * evicts with the entry.
   */
  recordSnapshot(
    sessionID: string,
    snapshot: ContextSnapshot,
    throughSeq?: number,
  ): ContextSnapshot | undefined;
  size(): number;
  clear(): void;
}

interface TelemetryEntry {
  snapshot: ContextSnapshot;
  eventUsedTokens?: number;
  eventObservedAt?: number;
  compactionCount: number;
  compactionInProgress: boolean;
  lastSeq?: number;
  lastStartedSeq?: number;
  lastEndedSeq?: number;
  lastFailedSeq?: number;
  lastCreated?: number;
  throughSeq?: number;
  updatedAt: number;
}

type CompactionEvent = Extract<
  TelemetryEvent,
  { kind: "compaction_started" | "compaction_ended" | "compaction_failed" }
>;

type CompactionKind = CompactionEvent["kind"];

function lastSeqForKind(
  entry: TelemetryEntry | undefined,
  kind: CompactionKind,
): number | undefined {
  if (entry === undefined) {
    return undefined;
  }
  switch (kind) {
    case "compaction_started":
      return entry.lastStartedSeq;
    case "compaction_ended":
      return entry.lastEndedSeq;
    case "compaction_failed":
      return entry.lastFailedSeq;
  }
}

function recordSeqForKind(
  entry: TelemetryEntry,
  kind: CompactionKind,
  seq: number,
): void {
  switch (kind) {
    case "compaction_started":
      entry.lastStartedSeq = seq;
      break;
    case "compaction_ended":
      entry.lastEndedSeq = seq;
      break;
    case "compaction_failed":
      entry.lastFailedSeq = seq;
      break;
  }
}

/** Mirrors the adapter cap so no path can retain an oversized session ID. */
const MAX_SESSION_ID_LENGTH = 256;

function copyNonNegative(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function copySource(value: TelemetrySource | undefined): TelemetrySource | undefined {
  switch (value) {
    case "measured":
    case "estimated":
    case "fallback":
    case "unavailable":
      return value;
    default:
      return undefined;
  }
}

/**
 * Explicit field-by-field copy of exactly the ContextSnapshot allowlist.
 *
 * The store must not depend on callers having built a clean object: unknown
 * keys are dropped, numeric values survive only when finite and non-negative,
 * the source only when it is a known TelemetrySource literal, and the flags
 * only when boolean. A declared optional key is kept when the caller supplied
 * it, so snapshots round-trip their shape while no hostile value is ever
 * stored. Returns undefined when the required fields are not usable, so no
 * partial entry is ever stored.
 */
function copySnapshot(value: ContextSnapshot): ContextSnapshot | undefined {
  const candidate = value as ContextSnapshot | null | undefined;
  if (candidate === null || candidate === undefined) {
    return undefined;
  }
  if (
    typeof candidate.sessionId !== "string" ||
    candidate.sessionId.length === 0 ||
    candidate.sessionId.length > MAX_SESSION_ID_LENGTH ||
    typeof candidate.observedAt !== "number"
  ) {
    return undefined;
  }
  const observedAt = copyNonNegative(candidate.observedAt);
  if (observedAt === undefined) {
    return undefined;
  }

  const copy: ContextSnapshot = {
    sessionId: candidate.sessionId,
    observedAt,
  };

  if ("usedTokens" in candidate) copy.usedTokens = copyNonNegative(candidate.usedTokens);
  if ("contextLimit" in candidate) copy.contextLimit = copyNonNegative(candidate.contextLimit);
  if ("utilization" in candidate) copy.utilization = copyNonNegative(candidate.utilization);
  if ("recentMessageCount" in candidate) {
    copy.recentMessageCount = copyNonNegative(candidate.recentMessageCount);
  }
  if ("recentToolCallCount" in candidate) {
    copy.recentToolCallCount = copyNonNegative(candidate.recentToolCallCount);
  }
  if ("compactionCount" in candidate) {
    copy.compactionCount = copyNonNegative(candidate.compactionCount);
  }
  if ("compactionTrigger" in candidate) {
    copy.compactionTrigger = copyNonNegative(candidate.compactionTrigger);
  }
  if ("source" in candidate) copy.source = copySource(candidate.source);
  if ("objectiveChanged" in candidate) {
    copy.objectiveChanged =
      typeof candidate.objectiveChanged === "boolean" ? candidate.objectiveChanged : undefined;
  }
  if ("taskCompleted" in candidate) {
    copy.taskCompleted =
      typeof candidate.taskCompleted === "boolean" ? candidate.taskCompleted : undefined;
  }

  return copy;
}

const DEFAULT_MAX_ENTRIES = 32;
const DEFAULT_TTL_MS = 300_000;

/**
 * Bounded in-memory telemetry aggregates.
 *
 * Insertion-ordered Map with LRU refresh on access, lazy TTL expiry on every
 * operation, and oldest-first eviction above the entry cap. No timers, no
 * persistence: an idle or deleted session drops its entry entirely.
 *
 * Durable events face two guards. A global strict-order guard rejects a
 * sequence that is lower than the last accepted one. A per-kind guard rejects
 * a sequence that is not greater than the last accepted sequence for that
 * kind. Equal sequences across different kinds are accepted because the
 * runtime may number events individually or per snapshot.
 */
export function createTelemetryStore(
  options: TelemetryStoreOptions = {},
): TelemetryStore {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = options.now ?? Date.now;
  const entries = new Map<string, TelemetryEntry>();

  const sweep = (at: number): void => {
    for (const [sessionID, entry] of entries) {
      if (at - entry.updatedAt >= ttlMs) {
        entries.delete(sessionID);
      }
    }
  };

  const evict = (): void => {
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next();
      if (oldest.done === true) {
        return;
      }
      entries.delete(oldest.value);
    }
  };

  const touch = (sessionID: string, entry: TelemetryEntry, at: number): void => {
    entries.delete(sessionID);
    entries.set(sessionID, entry);
    entry.updatedAt = at;
  };

  const acquire = (sessionID: string, at: number): TelemetryEntry => {
    const existing = entries.get(sessionID);
    if (existing !== undefined) {
      touch(sessionID, existing, at);
      return existing;
    }
    const entry: TelemetryEntry = {
      snapshot: { sessionId: sessionID, observedAt: at },
      compactionCount: 0,
      compactionInProgress: false,
      updatedAt: at,
    };
    entries.set(sessionID, entry);
    return entry;
  };

  return {
    get(sessionID) {
      const at = now();
      sweep(at);
      const entry = entries.get(sessionID);
      if (entry === undefined) {
        return undefined;
      }
      touch(sessionID, entry, at);
      return {
        snapshot: { ...entry.snapshot },
        compactionCount: entry.compactionCount,
        compactionInProgress: entry.compactionInProgress,
      };
    },

    apply(event) {
      const at = now();
      sweep(at);

      if (event.kind === "idle" || event.kind === "deleted") {
        entries.delete(event.sessionId);
        return;
      }

      const existing = entries.get(event.sessionId);

      if (event.kind === "usage") {
        if (
          existing?.lastCreated !== undefined &&
          event.createdAt < existing.lastCreated
        ) {
          return;
        }
        const entry = acquire(event.sessionId, at);
        entry.lastCreated = event.createdAt;
        const eventTotal =
          event.tokens.input +
          event.tokens.output +
          event.tokens.reasoning +
          event.tokens.cacheRead +
          event.tokens.cacheWrite;
        entry.eventUsedTokens = Number.isFinite(eventTotal) ? eventTotal : undefined;
        entry.eventObservedAt = event.createdAt;
        evict();
        return;
      }

      if (event.seq !== undefined) {
        // Global strict order: a lower sequence is stale.
        if (existing?.lastSeq !== undefined && event.seq < existing.lastSeq) {
          return;
        }
        // Per-kind duplicate guard: each kind accepts only a higher sequence.
        const kindSeq = lastSeqForKind(existing, event.kind);
        if (kindSeq !== undefined && event.seq <= kindSeq) {
          return;
        }
      }

      const entry = acquire(event.sessionId, at);
      if (event.seq !== undefined) {
        entry.lastSeq = event.seq;
        recordSeqForKind(entry, event.kind, event.seq);
      }

      switch (event.kind) {
        case "compaction_started":
          entry.compactionInProgress = true;
          break;
        case "compaction_failed":
          entry.compactionInProgress = false;
          break;
        case "compaction_ended":
          entry.compactionInProgress = false;
          entry.compactionCount += 1;
          break;
      }
      evict();
    },

    snapshot(sessionID) {
      const at = now();
      sweep(at);
      const entry = entries.get(sessionID);
      if (entry === undefined) {
        return undefined;
      }
      touch(sessionID, entry, at);

      const base = entry.snapshot;
      const merged: ContextSnapshot =
        base.usedTokens !== undefined || entry.eventUsedTokens === undefined
          ? { ...base }
          : {
              ...base,
              usedTokens: entry.eventUsedTokens,
              observedAt: entry.eventObservedAt ?? base.observedAt,
              source: "fallback",
            };

      // Event counts are visible through the read API when the stored pull
      // snapshot has no count of its own.
      if (merged.compactionCount === undefined && entry.compactionCount > 0) {
        merged.compactionCount = entry.compactionCount;
      }

      return copySnapshot(merged);
    },

    recordSnapshot(sessionID, snapshot, throughSeq) {
      const at = now();
      sweep(at);
      const sanitized = copySnapshot(snapshot);
      if (sanitized === undefined) {
        return undefined;
      }
      const existing = entries.get(sessionID);
      if (
        existing?.throughSeq !== undefined &&
        throughSeq !== undefined &&
        throughSeq < existing.throughSeq
      ) {
        return undefined;
      }
      const entry = acquire(sessionID, at);
      entry.snapshot = sanitized;
      if (throughSeq !== undefined) {
        entry.throughSeq = throughSeq;
      }
      evict();
      return { ...entry.snapshot };
    },

    size() {
      sweep(now());
      return entries.size;
    },

    clear() {
      entries.clear();
    },
  };
}
