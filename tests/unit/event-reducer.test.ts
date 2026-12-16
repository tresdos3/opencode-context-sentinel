import { describe, expect, it } from "vitest";
import { mapEvent, type EventLike } from "../../src/adapters/opencode/events";
import { createContextTelemetry } from "../../src/application/context-telemetry";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import { createUsagePort } from "../fixtures/fakes";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_events";

const FULL_TOKENS = {
  input: 100,
  output: 20,
  reasoning: 5,
  cache: { read: 30, write: 10 },
};

interface TokenOverrides {
  input?: number;
  output?: number;
  reasoning?: number;
  cache?: { read?: number; write?: number };
}

function tokenPayload(overrides: TokenOverrides = {}) {
  return {
    input: overrides.input ?? 0,
    output: overrides.output ?? 0,
    reasoning: overrides.reasoning ?? 0,
    cache: {
      read: overrides.cache?.read ?? 0,
      write: overrides.cache?.write ?? 0,
    },
  };
}

function sessionUsageEvent(
  createdAt: number,
  overrides: TokenOverrides = {},
  cost?: number,
) {
  return {
    type: "session.usage.updated",
    created: createdAt,
    data: {
      sessionID: SESSION,
      cost,
      tokens: tokenPayload(overrides),
    },
  };
}

function createStack() {
  const store = createTelemetryStore({ now: () => OBSERVED_AT });
  const telemetry = createContextTelemetry({ store, now: () => OBSERVED_AT });
  return { store, telemetry };
}

describe("mapEvent usage", () => {
  it("maps only the allowlisted usage aggregates", () => {
    const event = {
      type: "session.usage.updated",
      created: OBSERVED_AT,
      data: {
        sessionID: SESSION,
        cost: 9.99,
        tokens: FULL_TOKENS,
      },
    };
    const mapped = mapEvent(event);

    expect(mapped).toStrictEqual({
      kind: "usage",
      sessionId: SESSION,
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cacheRead: 30,
        cacheWrite: 10,
      },
      createdAt: OBSERVED_AT,
    });
    expect(Object.keys(mapped as object).sort()).toStrictEqual([
      "createdAt",
      "kind",
      "sessionId",
      "tokens",
    ]);
    expect(
      Object.keys((mapped as { tokens: object }).tokens).sort(),
    ).toStrictEqual(["cacheRead", "cacheWrite", "input", "output", "reasoning"]);
  });

  it("maps an all-zero usage payload and a created timestamp of zero", () => {
    expect(
      mapEvent({
        type: "session.usage.updated",
        created: 0,
        data: {
          sessionID: SESSION,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        },
      }),
    ).toStrictEqual({
      kind: "usage",
      sessionId: SESSION,
      tokens: {
        input: 0,
        output: 0,
        reasoning: 0,
        cacheRead: 0,
        cacheWrite: 0,
      },
      createdAt: 0,
    });
  });

  it.each([
    ["sessionID", { type: "session.usage.updated", created: OBSERVED_AT, data: { tokens: FULL_TOKENS } }],
    ["empty sessionID", { type: "session.usage.updated", created: OBSERVED_AT, data: { sessionID: "", tokens: FULL_TOKENS } }],
    ["created", { type: "session.usage.updated", data: { sessionID: SESSION, tokens: FULL_TOKENS } }],
    ["invalid created", { type: "session.usage.updated", created: -1, data: { sessionID: SESSION, tokens: FULL_TOKENS } }],
    ["tokens", { type: "session.usage.updated", created: OBSERVED_AT, data: { sessionID: SESSION } }],
  ])("returns undefined when %s is missing or invalid", (_name, event) => {
    expect(mapEvent(event as EventLike)).toBeUndefined();
  });

  it.each(["input", "output", "reasoning"] as const)(
    "requires a usable %s token",
    (field) => {
      const tokens = { ...FULL_TOKENS, [field]: undefined };

      expect(
        mapEvent({
          type: "session.usage.updated",
          created: OBSERVED_AT,
          data: { sessionID: SESSION, tokens },
        }),
      ).toBeUndefined();
    },
  );

  it.each(["read", "write"] as const)(
    "requires a usable cache.%s token",
    (field) => {
      const tokens = {
        ...FULL_TOKENS,
        cache: { ...FULL_TOKENS.cache, [field]: undefined },
      };

      expect(
        mapEvent({
          type: "session.usage.updated",
          created: OBSERVED_AT,
          data: { sessionID: SESSION, tokens },
        }),
      ).toBeUndefined();
    },
  );

  it.each([NaN, -1, Infinity, -Infinity])(
    "drops the whole usage event when a token field is %s",
    (invalid) => {
      expect(
        mapEvent({
          type: "session.usage.updated",
          created: OBSERVED_AT,
          data: {
            sessionID: SESSION,
            tokens: { ...FULL_TOKENS, input: invalid },
          },
        }),
      ).toBeUndefined();
    },
  );

  it("ignores unknown event types", () => {
    expect(
      mapEvent({ type: "session.usage.recorded", data: { sessionID: SESSION } }),
    ).toBeUndefined();
    expect(mapEvent({ type: "message.updated", data: { sessionID: SESSION } })).toBeUndefined();
    expect(mapEvent({ data: { sessionID: SESSION } })).toBeUndefined();
  });
});

describe("mapEvent lifecycle", () => {
  it.each([
    ["session.compaction.started", "compaction_started"],
    ["session.compaction.ended", "compaction_ended"],
    ["session.compaction.failed", "compaction_failed"],
  ])("maps %s to %s with its durable seq", (type, kind) => {
    expect(
      mapEvent({ type, durable: { seq: 7 }, data: { sessionID: SESSION } }),
    ).toStrictEqual({ kind, sessionId: SESSION, seq: 7 });
  });

  it.each([
    "session.compaction.started",
    "session.compaction.ended",
    "session.compaction.failed",
  ])("drops %s when its durable seq is missing or unusable", (type) => {
    const unusableSeqs: unknown[] = [
      undefined,
      NaN,
      -1,
      Infinity,
      -Infinity,
      "7",
      null,
    ];

    for (const seq of unusableSeqs) {
      expect(
        mapEvent({ type, durable: { seq }, data: { sessionID: SESSION } } as EventLike),
      ).toBeUndefined();
    }
    expect(mapEvent({ type, data: { sessionID: SESSION } })).toBeUndefined();
    expect(mapEvent({ type, durable: {}, data: { sessionID: SESSION } })).toBeUndefined();
  });

  it.each([
    ["session.compaction.started", "compaction_started"],
    ["session.compaction.ended", "compaction_ended"],
    ["session.compaction.failed", "compaction_failed"],
  ])("keeps a durable seq of zero for %s", (type, kind) => {
    expect(
      mapEvent({ type, durable: { seq: 0 }, data: { sessionID: SESSION } }),
    ).toStrictEqual({ kind, sessionId: SESSION, seq: 0 });
  });

  it("maps idle and deleted events without a seq field", () => {
    expect(mapEvent({ type: "session.idle", data: { sessionID: SESSION } })).toStrictEqual({
      kind: "idle",
      sessionId: SESSION,
    });
    expect(
      mapEvent({ type: "session.deleted", data: { sessionID: SESSION } }),
    ).toStrictEqual({ kind: "deleted", sessionId: SESSION });
  });

  it.each([
    "session.compaction.started",
    "session.compaction.ended",
    "session.compaction.failed",
    "session.idle",
    "session.deleted",
  ])("returns undefined for %s without a sessionID", (type) => {
    expect(mapEvent({ type, data: {} })).toBeUndefined();
  });
});

describe("mapEvent identifier bounds", () => {
  const ID_256 = "a".repeat(256);
  const ID_257 = `${"a".repeat(256)}b`;

  it("accepts a 256-character session ID and drops a 257-character one", () => {
    expect(
      mapEvent({ type: "session.idle", data: { sessionID: ID_256 } }),
    ).toStrictEqual({ kind: "idle", sessionId: ID_256 });
    expect(
      mapEvent({ type: "session.deleted", data: { sessionID: ID_256 } }),
    ).toStrictEqual({ kind: "deleted", sessionId: ID_256 });
    expect(
      mapEvent({
        type: "session.usage.updated",
        created: OBSERVED_AT,
        data: { sessionID: ID_256, tokens: FULL_TOKENS },
      }),
    ).toStrictEqual({
      kind: "usage",
      sessionId: ID_256,
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cacheRead: 30,
        cacheWrite: 10,
      },
      createdAt: OBSERVED_AT,
    });

    expect(mapEvent({ type: "session.idle", data: { sessionID: ID_257 } })).toBeUndefined();
    expect(
      mapEvent({
        type: "session.usage.updated",
        created: OBSERVED_AT,
        data: { sessionID: ID_257, tokens: FULL_TOKENS },
      }),
    ).toBeUndefined();
    expect(
      mapEvent({
        type: "session.compaction.ended",
        durable: { seq: 1 },
        data: { sessionID: ID_257 },
      }),
    ).toBeUndefined();
  });

  it.each([
    "session.usage.updated",
    "session.compaction.started",
    "session.compaction.ended",
    "session.compaction.failed",
    "session.idle",
    "session.deleted",
  ])("drops %s when the session ID is empty", (type) => {
    expect(
      mapEvent({
        type,
        created: OBSERVED_AT,
        durable: { seq: 1 },
        data: { sessionID: "", tokens: FULL_TOKENS },
      }),
    ).toBeUndefined();
  });

  it.each([
    ["spaces", "   "],
    ["a tab", "\t"],
    ["a newline", "\n"],
  ])("rejects a whitespace-only session ID (%s)", (_name, sessionID) => {
    expect(mapEvent({ type: "session.idle", data: { sessionID } })).toBeUndefined();
    expect(mapEvent({ type: "session.deleted", data: { sessionID } })).toBeUndefined();
    expect(
      mapEvent({
        type: "session.usage.updated",
        created: OBSERVED_AT,
        data: { sessionID, tokens: FULL_TOKENS },
      }),
    ).toBeUndefined();
  });

  it("preserves an accepted session ID with surrounding whitespace untrimmed", () => {
    const sessionID = " ses_keep ";

    expect(
      mapEvent({ type: "session.idle", data: { sessionID } }),
    ).toStrictEqual({ kind: "idle", sessionId: sessionID });
    expect(
      mapEvent({
        type: "session.usage.updated",
        created: OBSERVED_AT,
        data: { sessionID, tokens: FULL_TOKENS },
      }),
    ).toStrictEqual({
      kind: "usage",
      sessionId: " ses_keep ",
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cacheRead: 30,
        cacheWrite: 10,
      },
      createdAt: OBSERVED_AT,
    });

    // The 256-character cap applies to the original string: a 257-character
    // value whose trimmed length is 256 is still rejected.
    const overlongWithLeadingSpace = ` ${"a".repeat(256)}`;
    expect(overlongWithLeadingSpace.length).toBe(257);
    expect(overlongWithLeadingSpace.trim().length).toBe(256);
    expect(
      mapEvent({
        type: "session.idle",
        data: { sessionID: overlongWithLeadingSpace },
      }),
    ).toBeUndefined();
  });
});

describe("ingest usage updates", () => {
  it("merges event tokens as fallback and never stores cost", () => {
    const { store, telemetry } = createStack();
    const createdAt = OBSERVED_AT - 50;

    telemetry.ingest({
      type: "session.usage.updated",
      created: createdAt,
      data: {
        sessionID: SESSION,
        cost: 42.42,
        tokens: {
          input: 100,
          output: 20,
          reasoning: 5,
          cache: { read: 30, write: 10 },
        },
      },
    });

    expect(store.snapshot(SESSION)).toStrictEqual({
      sessionId: SESSION,
      observedAt: createdAt,
      usedTokens: 165,
      source: "fallback",
    });
    expect(store.get(SESSION)?.snapshot).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
    });

    const serialized = JSON.stringify({
      view: store.get(SESSION),
      snapshot: store.snapshot(SESSION),
    });
    expect(serialized).not.toContain("42.42");
    expect(serialized).not.toContain("cost");
  });

  it("lets a later measured pull win over ingested fallback tokens", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      prompt: { source: "live" },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    telemetry.ingest(sessionUsageEvent(OBSERVED_AT - 100, { input: 100 }, 9.99));
    expect(store.snapshot(SESSION)?.source).toBe("fallback");

    const pulled = await telemetry.refreshUsage(SESSION);

    expect(pulled).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: undefined,
      compactionTrigger: undefined,
    });
    expect(store.snapshot(SESSION)).toStrictEqual(pulled);
    expect(store.snapshot(SESSION)?.source).toBe("measured");
  });

  it("applies usage events last-write-wins by created time", () => {
    const { store, telemetry } = createStack();

    telemetry.ingest(sessionUsageEvent(200, { input: 100 }));
    expect(store.snapshot(SESSION)).toMatchObject({
      observedAt: 200,
      usedTokens: 100,
      source: "fallback",
    });

    telemetry.ingest(sessionUsageEvent(100, { input: 999 }));
    expect(store.snapshot(SESSION)).toMatchObject({
      observedAt: 200,
      usedTokens: 100,
    });

    telemetry.ingest(sessionUsageEvent(200, { input: 50 }));
    expect(store.snapshot(SESSION)).toMatchObject({
      observedAt: 200,
      usedTokens: 50,
    });
  });

  it("never stores a non-finite usedTokens when finite token fields overflow", () => {
    const { store, telemetry } = createStack();
    const max = Number.MAX_VALUE;

    telemetry.ingest({
      type: "session.usage.updated",
      created: OBSERVED_AT - 1,
      data: {
        sessionID: SESSION,
        tokens: {
          input: max,
          output: max,
          reasoning: max,
          cache: { read: max, write: max },
        },
      },
    });

    expect(store.snapshot(SESSION)).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
    });
    expect(store.snapshot(SESSION)?.usedTokens).toBeUndefined();
    expect(store.get(SESSION)?.snapshot).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
    });
    expect(
      JSON.stringify({ view: store.get(SESSION), snapshot: store.snapshot(SESSION) }),
    ).not.toContain("Infinity");
  });

  it("ignores malformed or unknown events without throwing or creating state", () => {
    const { store, telemetry } = createStack();
    const events: unknown[] = [
      null,
      undefined,
      "boom",
      42,
      [],
      {},
      { type: "session.usage.updated" },
      { type: "session.usage.updated", created: 1, data: { sessionID: SESSION } },
      {
        type: "session.usage.updated",
        created: 1,
        data: { sessionID: SESSION, tokens: { input: 1 } },
      },
      {
        type: "session.usage.updated",
        created: NaN,
        data: { sessionID: SESSION, tokens: FULL_TOKENS },
      },
      { type: "session.unknown", data: { sessionID: SESSION } },
    ];

    for (const event of events) {
      expect(() => telemetry.ingest(event)).not.toThrow();
    }

    expect(store.size()).toBe(0);
  });
});

describe("ingest compaction ordering", () => {
  it("applies durable compaction events through ingest with ordering guards", () => {
    const { store, telemetry } = createStack();
    const event = (type: string, seq: number) => ({
      type,
      created: OBSERVED_AT,
      durable: { seq },
      data: { sessionID: SESSION },
    });

    telemetry.ingest(event("session.compaction.ended", 5));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    telemetry.ingest(event("session.compaction.started", 4));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    telemetry.ingest(event("session.compaction.ended", 5));
    expect(store.get(SESSION)?.compactionCount).toBe(1);

    telemetry.ingest(event("session.compaction.started", 6));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: true,
    });

    telemetry.ingest(event("session.compaction.ended", 7));
    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 2,
      compactionInProgress: false,
    });
  });
});

describe("event compaction counts through the read API", () => {
  const endedEvent = {
    type: "session.compaction.ended",
    durable: { seq: 2 },
    data: { sessionID: SESSION },
  };

  it("does not fabricate a zero count on a first started-only entry", () => {
    const { store, telemetry } = createStack();

    telemetry.ingest({
      type: "session.compaction.started",
      durable: { seq: 1 },
      data: { sessionID: SESSION },
    });

    const snapshot = telemetry.snapshot(SESSION);
    expect(snapshot).toStrictEqual({ sessionId: SESSION, observedAt: OBSERVED_AT });
    expect(
      Object.prototype.hasOwnProperty.call(snapshot as object, "compactionCount"),
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(snapshot as object, "compactionInProgress"),
    ).toBe(false);
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 0,
      compactionInProgress: true,
    });
  });

  it("exposes an event-derived ended count through snapshot without progress", () => {
    const { store, telemetry } = createStack();

    telemetry.ingest(endedEvent);

    const snapshot = telemetry.snapshot(SESSION);
    expect(snapshot).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      compactionCount: 1,
    });
    expect(
      Object.prototype.hasOwnProperty.call(snapshot as object, "compactionInProgress"),
    ).toBe(false);
    expect(store.get(SESSION)).toStrictEqual({
      snapshot: { sessionId: SESSION, observedAt: OBSERVED_AT },
      compactionCount: 1,
      compactionInProgress: false,
    });
  });

  it("reports the stored pull count after a pull supplies one", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      compactionCount: 7,
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    telemetry.ingest(endedEvent);
    const pulled = await telemetry.refreshUsage(SESSION);

    expect(pulled.compactionCount).toBe(7);
    expect(telemetry.snapshot(SESSION)?.compactionCount).toBe(7);
    expect(store.get(SESSION)?.compactionInProgress).toBe(false);
  });
});
