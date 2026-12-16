import { describe, expect, it } from "vitest";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import type { ContextSnapshot } from "../../src/domain/context";
import type { TelemetryEvent, TelemetryTokens } from "../../src/domain/telemetry";
import { createFakeClock } from "../fixtures/clock";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_state";
const OTHER = "ses_other";

const DEFAULT_TOKENS: TelemetryTokens = {
  input: 10,
  output: 1,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
};

type CompactionKind =
  | "compaction_started"
  | "compaction_ended"
  | "compaction_failed";

function usageEvent(
  sessionId: string,
  createdAt: number = OBSERVED_AT,
  tokens: Partial<TelemetryTokens> = {},
): TelemetryEvent {
  return {
    kind: "usage",
    sessionId,
    tokens: { ...DEFAULT_TOKENS, ...tokens },
    createdAt,
  };
}

function compactionEvent(
  kind: CompactionKind,
  seq?: number,
  sessionId: string = SESSION,
): TelemetryEvent {
  return seq === undefined ? { kind, sessionId } : { kind, sessionId, seq };
}

function seededSnapshot(usedTokens = 500): ContextSnapshot {
  return {
    sessionId: SESSION,
    observedAt: 1,
    usedTokens,
    contextLimit: 1_000,
    source: "measured",
  };
}

function createStore(options: {
  maxEntries?: number;
  ttlMs?: number;
  now?: () => number;
} = {}) {
  return createTelemetryStore({ now: () => OBSERVED_AT, ...options });
}

describe("compaction lifecycle", () => {
  it("marks a started compaction in progress without counting it", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 1));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 0,
      compactionInProgress: true,
    });
  });

  it("clears the in-progress flag and increments on a new durable ended seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 1));
    store.apply(compactionEvent("compaction_ended", 2));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("clears the in-progress flag without counting on failure", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 1));
    store.apply(compactionEvent("compaction_failed", 2));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 0,
      compactionInProgress: false,
    });
  });

  it("counts an ended event that never saw a started event", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 1));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("does not double-count a duplicate ended event at the same seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 5));
    store.apply(compactionEvent("compaction_ended", 5));

    expect(store.get(SESSION)?.compactionCount).toBe(1);
  });

  it("ignores an ended event at a lower durable seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 5));
    store.apply(compactionEvent("compaction_ended", 4));

    expect(store.get(SESSION)?.compactionCount).toBe(1);
  });

  it("applies started and ended events that share the same durable seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 5));
    store.apply(compactionEvent("compaction_ended", 5));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("ignores duplicate started events at the same seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 5));
    store.apply(compactionEvent("compaction_started", 5));
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 0,
      compactionInProgress: true,
    });

    store.apply(compactionEvent("compaction_ended", 5));
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });

    // A started event at the already-seen seq is rejected, so the accepted
    // ended event must not be flipped back into progress.
    store.apply(compactionEvent("compaction_started", 5));
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("rejects a started event below the global last seq", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 6));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_started", 5));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("ignores duplicate failed events and still accepts a later ended", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 5));
    store.apply(compactionEvent("compaction_failed", 5));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 0,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_failed", 5));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 0,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_ended", 6));
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("keeps same-seq lifecycle state isolated between sessions", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 5, SESSION));
    store.apply(compactionEvent("compaction_ended", 5, SESSION));
    store.apply(compactionEvent("compaction_started", 5, OTHER));
    store.apply(compactionEvent("compaction_failed", 5, OTHER));
    store.apply(compactionEvent("compaction_failed", 5, OTHER));
    store.apply(compactionEvent("compaction_ended", 5, OTHER));

    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });
    expect(store.get(OTHER)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    // A duplicate started for one session does not disturb the other.
    store.apply(compactionEvent("compaction_started", 5, SESSION));

    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });
    expect(store.get(OTHER)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });
  });
});

describe("idle and deletion", () => {
  it("removes the entry on session.idle", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_started", 1));
    store.apply(compactionEvent("compaction_ended", 2));
    store.apply({ kind: "idle", sessionId: SESSION });

    expect(store.get(SESSION)).toBeUndefined();
    expect(store.snapshot(SESSION)).toBeUndefined();
    expect(store.size()).toBe(0);
  });

  it("is a no-op for an unknown session", () => {
    const store = createStore();

    store.apply({ kind: "idle", sessionId: "ses_unknown" });

    expect(store.size()).toBe(0);
    expect(store.get("ses_unknown")).toBeUndefined();
  });

  it("creates a fresh entry after idle with no stale count or progress", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 9));
    store.apply(compactionEvent("compaction_started", 10));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: true,
    });

    store.apply({ kind: "idle", sessionId: SESSION });
    store.apply(usageEvent(SESSION));

    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 0,
      compactionInProgress: false,
    });
    expect(store.snapshot(SESSION)).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: 11,
      source: "fallback",
    });

    store.apply(compactionEvent("compaction_started", 1));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 0,
      compactionInProgress: true,
    });
  });

  it("starts a fresh compaction count after idle", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 1));
    expect(store.get(SESSION)?.compactionCount).toBe(1);

    store.apply({ kind: "idle", sessionId: SESSION });
    store.apply(compactionEvent("compaction_ended", 1));

    expect(store.get(SESSION)?.compactionCount).toBe(1);
  });

  it("removes the entry on session.deleted", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 1));
    store.apply({ kind: "deleted", sessionId: SESSION });

    expect(store.get(SESSION)).toBeUndefined();
    expect(store.size()).toBe(0);
  });
});

describe("durable event ordering", () => {
  it("ignores lower seqs and applies each newer seq once", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 5));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_started", 4));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_ended", 5));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    store.apply(compactionEvent("compaction_started", 6));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: true,
    });

    store.apply(compactionEvent("compaction_ended", 7));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 2,
      compactionInProgress: false,
    });
  });

  it("keeps compaction state isolated between sessions", () => {
    const store = createStore();

    store.apply(compactionEvent("compaction_ended", 5, SESSION));
    store.apply(compactionEvent("compaction_started", 5, OTHER));

    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });
    expect(store.get(OTHER)).toMatchObject({
      compactionCount: 0,
      compactionInProgress: true,
    });

    store.apply({ kind: "idle", sessionId: SESSION });

    expect(store.get(SESSION)).toBeUndefined();
    expect(store.get(OTHER)).toMatchObject({
      compactionCount: 0,
      compactionInProgress: true,
    });
  });

  it("keeps usage snapshots isolated between sessions", () => {
    const store = createStore();

    store.apply(usageEvent(SESSION));
    store.apply(usageEvent(OTHER, OBSERVED_AT, { input: 20 }));

    expect(store.snapshot(SESSION)?.usedTokens).toBe(11);
    expect(store.snapshot(OTHER)?.usedTokens).toBe(21);

    store.apply({ kind: "idle", sessionId: SESSION });

    expect(store.snapshot(SESSION)).toBeUndefined();
    expect(store.snapshot(OTHER)?.usedTokens).toBe(21);
  });
});

describe("recordSnapshot sequencing", () => {
  it("stores a copy and returns the recorded snapshot", () => {
    const store = createStore();
    const input = seededSnapshot(500);

    const recorded = store.recordSnapshot(SESSION, input, 10);

    expect(recorded).toStrictEqual(input);
    expect(recorded).not.toBe(input);
    expect(store.snapshot(SESSION)).toStrictEqual(input);
    expect(store.get(SESSION)?.snapshot).toStrictEqual(input);
  });

  it("rejects a stale throughSeq and keeps the newer snapshot", () => {
    const store = createStore();
    const newer = seededSnapshot(500);
    const stale = seededSnapshot(999);

    store.recordSnapshot(SESSION, newer, 10);

    expect(store.recordSnapshot(SESSION, stale, 9)).toBeUndefined();
    expect(store.snapshot(SESSION)).toStrictEqual(newer);
    expect(store.size()).toBe(1);
  });

  it("accepts an equal throughSeq and a higher throughSeq", () => {
    const store = createStore();

    store.recordSnapshot(SESSION, seededSnapshot(500), 10);
    expect(store.recordSnapshot(SESSION, seededSnapshot(600), 10)).toStrictEqual(
      seededSnapshot(600),
    );
    expect(store.recordSnapshot(SESSION, seededSnapshot(700), 11)).toStrictEqual(
      seededSnapshot(700),
    );
    expect(store.snapshot(SESSION)?.usedTokens).toBe(700);
  });

  it("expires the throughSeq together with the bounded entry", () => {
    const clock = createFakeClock(0);
    const store = createTelemetryStore({ ttlMs: 1_000, now: clock.now });

    store.recordSnapshot(SESSION, seededSnapshot(500), 10);
    clock.advance(1_000);

    const recorded = store.recordSnapshot(SESSION, seededSnapshot(777), 5);

    expect(recorded).toStrictEqual(seededSnapshot(777));
    expect(store.snapshot(SESSION)?.usedTokens).toBe(777);
  });
});

describe("bounded in-memory state", () => {
  it("evicts the oldest entry above maxEntries", () => {
    const store = createStore({ maxEntries: 2 });

    store.apply(usageEvent("ses_a"));
    store.apply(usageEvent("ses_b"));
    store.apply(usageEvent("ses_c"));

    expect(store.size()).toBe(2);
    expect(store.get("ses_a")).toBeUndefined();
    expect(store.get("ses_b")).toBeDefined();
    expect(store.get("ses_c")).toBeDefined();
  });

  it("refreshes LRU order on access", () => {
    const store = createStore({ maxEntries: 2 });

    store.apply(usageEvent("ses_a"));
    store.apply(usageEvent("ses_b"));
    store.get("ses_a");
    store.apply(usageEvent("ses_c"));

    expect(store.get("ses_a")).toBeDefined();
    expect(store.get("ses_b")).toBeUndefined();
    expect(store.get("ses_c")).toBeDefined();
  });

  it("keeps an entry fresh at ttlMs - 1 and expires it at exactly ttlMs", () => {
    const clock = createFakeClock(0);
    const store = createTelemetryStore({ ttlMs: 1_000, now: clock.now });

    store.apply(usageEvent(SESSION, 0));
    clock.advance(999);
    expect(store.size()).toBe(1);

    clock.advance(1);
    expect(store.size()).toBe(0);
    expect(store.get(SESSION)).toBeUndefined();
  });

  it("keeps 1000 events within maxEntries", () => {
    const store = createStore({ maxEntries: 5 });

    for (let index = 0; index < 1_000; index += 1) {
      store.apply(
        usageEvent(`ses_${index}`, OBSERVED_AT + index, { input: index }),
      );
    }

    expect(store.size()).toBe(5);
    expect(store.snapshot("ses_999")).toBeDefined();
    expect(store.get("ses_0")).toBeUndefined();
  });

  it("applies the cap to both apply and recordSnapshot", () => {
    const store = createStore({ maxEntries: 2 });

    store.recordSnapshot("ses_a", {
      sessionId: "ses_a",
      observedAt: OBSERVED_AT,
      usedTokens: 1,
      contextLimit: 10,
      source: "measured",
    });
    store.recordSnapshot("ses_b", {
      sessionId: "ses_b",
      observedAt: OBSERVED_AT,
      usedTokens: 2,
      contextLimit: 10,
      source: "measured",
    });
    store.apply(usageEvent("ses_c"));

    expect(store.size()).toBe(2);
    expect(store.get("ses_a")).toBeUndefined();
    expect(store.get("ses_b")).toBeDefined();
    expect(store.get("ses_c")).toBeDefined();
  });

  it("empties all state on clear", () => {
    const store = createStore();

    store.apply(usageEvent("ses_a"));
    store.apply(usageEvent("ses_b"));
    expect(store.size()).toBe(2);

    store.clear();

    expect(store.size()).toBe(0);
    expect(store.get("ses_a")).toBeUndefined();
    expect(store.snapshot("ses_b")).toBeUndefined();
  });
});
