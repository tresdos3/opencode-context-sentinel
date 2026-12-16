import { describe, expect, it } from "vitest";
import type { ContextUsageInput } from "../../src/adapters/opencode/context-usage";
import { buildContextStatus } from "../../src/application/context-status";
import { createContextTelemetry } from "../../src/application/context-telemetry";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import type { ContextSnapshot } from "../../src/domain/context";
import { evaluateContext } from "../../src/domain/evaluator";
import { createFakeClock } from "../fixtures/clock";
import { createUsagePort } from "../fixtures/fakes";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_context";

const MEASURED_KEYS = [
  "compactionCount",
  "compactionTrigger",
  "contextLimit",
  "observedAt",
  "sessionId",
  "source",
  "usedTokens",
];

function measuredSnapshot(observedAt: number = OBSERVED_AT): ContextSnapshot {
  return {
    sessionId: SESSION,
    observedAt,
    usedTokens: 120_000,
    contextLimit: 200_000,
    source: "measured",
    compactionCount: undefined,
    compactionTrigger: undefined,
  };
}

function unavailableSnapshot(
  observedAt: number = OBSERVED_AT,
  contextLimit?: number,
): ContextSnapshot {
  return {
    sessionId: SESSION,
    observedAt,
    usedTokens: undefined,
    contextLimit,
    source: "unavailable",
    compactionCount: undefined,
    compactionTrigger: undefined,
  };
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

describe("successful context telemetry", () => {
  it("calls contextUsage with the exact allowlisted input and stores measured telemetry", async () => {
    const clock = createFakeClock(OBSERVED_AT);
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      prompt: { source: "live" },
    }));
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: clock.now,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(usage.calls).toStrictEqual([
      { sessionID: SESSION, includeText: false },
    ]);
    expect(snapshot).toStrictEqual(measuredSnapshot());
    expect(Object.keys(snapshot).sort()).toStrictEqual(MEASURED_KEYS);
    expect(store.snapshot(SESSION)).toStrictEqual(measuredSnapshot());
    expect(store.size()).toBe(1);

    const assessment = evaluateContext(snapshot);
    expect(assessment.level).toBe("healthy");
    expect(assessment.recommendedAction).toBe("continue");
    expect(assessment.reasons.map((reason) => reason.code)).toStrictEqual([
      "within_normal_range",
    ]);
    expect(assessment.assessedAt).toBe(OBSERVED_AT);
  });

  it("omits topItems entirely (the host rejects 0 with HTTP 400)", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 1, limit: 2 },
    }));
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store: createTelemetryStore({ now: () => OBSERVED_AT }),
      now: () => OBSERVED_AT,
    });

    await telemetry.refreshUsage(SESSION);

    expect(usage.calls).toHaveLength(1);
    expect(Object.keys(usage.calls[0]).sort()).toStrictEqual([
      "includeText",
      "sessionID",
    ]);
  });
});

describe("missing context telemetry", () => {
  it("maps an empty window to unavailable, never zero, and evaluates as unknown", async () => {
    const usage = createUsagePort(async () => ({ sessionID: SESSION, window: {} }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot).toStrictEqual(unavailableSnapshot());
    expect(snapshot.usedTokens).toBeUndefined();
    expect(snapshot.usedTokens).not.toBe(0);
    expect(store.snapshot(SESSION)).toStrictEqual(unavailableSnapshot());

    const assessment = evaluateContext(snapshot);
    expect(assessment.level).toBe("unknown");
    expect(assessment.recommendedAction).toBe("inspect");
    expect(assessment.reasons.map((reason) => reason.code)).toStrictEqual([
      "missing_context_telemetry",
    ]);
    expect(assessment.assessedAt).toBe(OBSERVED_AT);
  });

  it("resolves unavailable without a usage port", async () => {
    const telemetry = createContextTelemetry({ now: () => OBSERVED_AT });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot).toStrictEqual(unavailableSnapshot());
    expect(snapshot.usedTokens).not.toBe(0);
    expect(evaluateContext(snapshot).level).toBe("unknown");
  });
});

describe("contextUsage failures", () => {
  const REJECTIONS: Array<{ name: string; reason: unknown; markers: string[] }> = [
    {
      name: "a ClientError-like object",
      reason: { name: "ClientError", reason: "Transport" },
      markers: ["ClientError", "Transport"],
    },
    {
      name: "a plain SessionNotFoundError",
      reason: Object.assign(new Error("missing session"), {
        name: "SessionNotFoundError",
      }),
      markers: ["SessionNotFoundError", "missing session"],
    },
    {
      name: "a non-Error string",
      reason: "boom",
      markers: ["boom"],
    },
    {
      name: "undefined",
      reason: undefined,
      markers: [],
    },
  ];

  it.each(REJECTIONS)(
    "resolves to unavailable on $name without storing error detail",
    async ({ reason, markers }) => {
      const usage = createUsagePort(() => Promise.reject(reason));
      const store = createTelemetryStore({ now: () => OBSERVED_AT });
      const telemetry = createContextTelemetry({
        usage: usage.port,
        store,
        now: () => OBSERVED_AT,
      });

      const snapshot = await telemetry.refreshUsage(SESSION);

      expect(snapshot).toStrictEqual(unavailableSnapshot());
      expect(snapshot.usedTokens).toBeUndefined();
      expect(snapshot.usedTokens).not.toBe(0);
      expect(store.size()).toBe(0);

      const serialized = JSON.stringify({
        view: store.get(SESSION),
        snapshot: store.snapshot(SESSION),
        returned: snapshot,
      });
      for (const marker of markers) {
        expect(serialized).not.toContain(marker);
      }
    },
  );

  it.each(REJECTIONS)(
    "does not overwrite an existing snapshot after $name",
    async ({ reason }) => {
      const usage = createUsagePort(() => Promise.reject(reason));
      const store = createTelemetryStore({ now: () => OBSERVED_AT });
      const seeded = seededSnapshot(123);
      store.recordSnapshot(SESSION, seeded, 3);
      const before = store.get(SESSION);
      const telemetry = createContextTelemetry({
        usage: usage.port,
        store,
        now: () => OBSERVED_AT,
      });

      const snapshot = await telemetry.refreshUsage(SESSION);

      expect(snapshot.source).toBe("unavailable");
      expect(store.get(SESSION)).toStrictEqual(before);
      expect(store.snapshot(SESSION)).toStrictEqual(seeded);
    },
  );

  const MALFORMED: Array<{
    name: string;
    payload: unknown;
    contextLimit: number | undefined;
    writes: boolean;
  }> = [
    {
      name: "a null window",
      payload: { sessionID: SESSION, window: null },
      contextLimit: undefined,
      writes: false,
    },
    {
      name: "a NaN measured value with a valid limit",
      payload: { sessionID: SESSION, window: { measured: NaN, limit: 200_000 } },
      contextLimit: 200_000,
      writes: true,
    },
    {
      name: "a string measured value with a valid limit",
      payload: {
        sessionID: SESSION,
        window: { measured: "120000", limit: 200_000 },
      },
      contextLimit: 200_000,
      writes: true,
    },
    {
      name: "a NaN measured value without a limit",
      payload: { sessionID: SESSION, window: { measured: NaN } },
      contextLimit: undefined,
      writes: true,
    },
  ];

  it.each(MALFORMED)(
    "resolves to unavailable for $name without a used-token number or a throw",
    async ({ payload, contextLimit, writes }) => {
      const usage = createUsagePort(
        async () => payload as ContextUsageInput,
      );
      const store = createTelemetryStore({ now: () => OBSERVED_AT });
      const telemetry = createContextTelemetry({
        usage: usage.port,
        store,
        now: () => OBSERVED_AT,
      });

      const snapshot = await telemetry.refreshUsage(SESSION);
      const expected = unavailableSnapshot(OBSERVED_AT, contextLimit);

      expect(snapshot).toStrictEqual(expected);
      expect(snapshot.usedTokens).toBeUndefined();
      expect(snapshot.usedTokens).not.toBe(0);
      expect(store.size()).toBe(writes ? 1 : 0);
      if (writes) {
        expect(store.snapshot(SESSION)).toStrictEqual(expected);
      }
      expect(JSON.stringify(snapshot)).not.toContain("NaN");
    },
  );

  it("does not overwrite an existing snapshot when mapping a null window throws", async () => {
    const usage = createUsagePort(
      async () =>
        ({ sessionID: SESSION, window: null }) as unknown as ContextUsageInput,
    );
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const seeded = seededSnapshot(123);
    store.recordSnapshot(SESSION, seeded, 3);
    const before = store.get(SESSION);
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot.source).toBe("unavailable");
    expect(store.get(SESSION)).toStrictEqual(before);
    expect(store.snapshot(SESSION)).toStrictEqual(seeded);
  });

  const NO_USED_TOKEN_PULLS: Array<{
    name: string;
    window: ContextUsageInput["window"];
  }> = [
    {
      name: "a malformed measured value",
      window: { measured: NaN, limit: 200_000 },
    },
    { name: "an empty window", window: {} },
  ];

  it.each(NO_USED_TOKEN_PULLS)(
    "returns the stored snapshot unchanged when a pull with $name yields no used tokens",
    async ({ window }) => {
      const usage = createUsagePort(async () => ({
        sessionID: SESSION,
        throughSeq: 99,
        window,
      }));
      const store = createTelemetryStore({ now: () => OBSERVED_AT });
      const seeded = seededSnapshot(123);
      store.recordSnapshot(SESSION, seeded, 10);
      const before = store.get(SESSION);
      const telemetry = createContextTelemetry({
        usage: usage.port,
        store,
        now: () => OBSERVED_AT,
      });

      const snapshot = await telemetry.refreshUsage(SESSION);

      // Return value and full stored state keep the usable pull.
      expect(snapshot).toStrictEqual(seeded);
      expect(store.snapshot(SESSION)).toStrictEqual(seeded);
      expect(store.get(SESSION)).toStrictEqual(before);
      expect(store.size()).toBe(1);

      // throughSeq is still 10, not the ignored pull's 99: a lower sequence
      // is rejected, an equal one is accepted, and 50 is accepted even though
      // the ignored pull carried 99.
      expect(store.recordSnapshot(SESSION, seededSnapshot(999), 9)).toBeUndefined();
      expect(
        store.recordSnapshot(SESSION, seededSnapshot(111), 10),
      ).toStrictEqual(seededSnapshot(111));
      expect(
        store.recordSnapshot(SESSION, seededSnapshot(222), 50),
      ).toStrictEqual(seededSnapshot(222));
    },
  );

  it("stores the unavailable snapshot when a malformed pull has no usable stored data", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: NaN, limit: 200_000 },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);
    const expected = unavailableSnapshot(OBSERVED_AT, 200_000);

    expect(snapshot).toStrictEqual(expected);
    expect(store.snapshot(SESSION)).toStrictEqual(expected);
    expect(store.size()).toBe(1);
  });
});

describe("untrusted pulled identifiers", () => {
  const REQUESTED = "ses_requested";
  const HOSTILE_IDS: Array<{ name: string; sessionID: unknown; marker: string }> = [
    {
      name: "an object",
      sessionID: { nested: "OBJ_ID_MARKER" },
      marker: "OBJ_ID_MARKER",
    },
    {
      name: "an array",
      sessionID: ["ARR_ID_MARKER"],
      marker: "ARR_ID_MARKER",
    },
    {
      name: "a number",
      sessionID: 987654321,
      marker: "987654321",
    },
    {
      name: "an oversized string",
      sessionID: `${"X".repeat(300)}BIG_ID_MARKER`,
      marker: "BIG_ID_MARKER",
    },
  ];

  it.each(HOSTILE_IDS)(
    "keys the pull under the requested ID when the payload ID is $name",
    async ({ sessionID, marker }) => {
      const usage = createUsagePort(
        async () =>
          ({
            sessionID,
            window: { measured: 120_000, limit: 200_000 },
          }) as unknown as ContextUsageInput,
      );
      const store = createTelemetryStore({ now: () => OBSERVED_AT });
      const telemetry = createContextTelemetry({
        usage: usage.port,
        store,
        now: () => OBSERVED_AT,
      });
      const expected: ContextSnapshot = {
        sessionId: REQUESTED,
        observedAt: OBSERVED_AT,
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
        compactionCount: undefined,
        compactionTrigger: undefined,
      };

      const snapshot = await telemetry.refreshUsage(REQUESTED);

      expect(usage.calls).toStrictEqual([
        { sessionID: REQUESTED, includeText: false },
      ]);
      expect(snapshot).toStrictEqual(expected);
      expect(store.snapshot(REQUESTED)).toStrictEqual(expected);
      expect(store.get(REQUESTED)?.snapshot).toStrictEqual(expected);
      expect(store.size()).toBe(1);

      // The payload-supplied identifier never reaches stored state, even as
      // an unrecognized extra key or serialized text.
      const serialized = JSON.stringify({
        view: store.get(REQUESTED),
        stored: store.snapshot(REQUESTED),
        returned: snapshot,
      });
      expect(serialized).not.toContain(marker);
    },
  );
});

describe("pull freshness and compaction merging", () => {
  it("keeps the stored snapshot when a pull reports an older throughSeq", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      throughSeq: 5,
      window: { measured: 700, limit: 1_000 },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const seeded = seededSnapshot(500);
    store.recordSnapshot(SESSION, seeded, 10);
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot).toStrictEqual(seeded);
    expect(store.snapshot(SESSION)).toStrictEqual(seeded);
    expect(usage.calls).toStrictEqual([
      { sessionID: SESSION, includeText: false },
    ]);
  });

  it("preserves a stored compaction count that the pull omits", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      prompt: { source: "live" },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    store.apply({ kind: "compaction_ended", sessionId: SESSION, seq: 1 });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot.compactionCount).toBe(1);
    expect(store.snapshot(SESSION)?.compactionCount).toBe(1);
  });

  it("takes the higher of the pulled and stored compaction counts", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      compactionCount: 3,
      prompt: { source: "live" },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    store.apply({ kind: "compaction_ended", sessionId: SESSION, seq: 1 });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot.compactionCount).toBe(3);
  });

  it("does not let a lower pulled compaction count overwrite a stored one", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
      compactionCount: 0,
      prompt: { source: "live" },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    store.apply({ kind: "compaction_ended", sessionId: SESSION, seq: 1 });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot.compactionCount).toBe(1);
  });

  it("keeps a pull-supplied count across lower, omitted, and higher pulls", async () => {
    let compactionCount: number | undefined = 5;
    let throughSeq = 10;
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      throughSeq,
      compactionCount,
      window: { measured: 120_000, limit: 200_000 },
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const first = await telemetry.refreshUsage(SESSION);
    expect(first.compactionCount).toBe(5);
    expect(store.snapshot(SESSION)?.compactionCount).toBe(5);

    compactionCount = 0;
    throughSeq = 11;
    const lower = await telemetry.refreshUsage(SESSION);
    expect(lower.compactionCount).toBe(5);
    expect(store.snapshot(SESSION)?.compactionCount).toBe(5);

    compactionCount = undefined;
    throughSeq = 12;
    const omitted = await telemetry.refreshUsage(SESSION);
    expect(omitted.compactionCount).toBe(5);
    expect(store.snapshot(SESSION)?.compactionCount).toBe(5);

    compactionCount = 7;
    throughSeq = 13;
    const higher = await telemetry.refreshUsage(SESSION);
    expect(higher.compactionCount).toBe(7);
    expect(store.snapshot(SESSION)?.compactionCount).toBe(7);
  });
});

describe("zero measurement after compaction", () => {
  it("records a measured zero with the compaction count and flags it unverified", async () => {
    const usage = createUsagePort(async () => ({
      sessionID: SESSION,
      throughSeq: 11,
      window: { measured: 0, limit: 160_000 },
      compactionCount: 1,
    }));
    const store = createTelemetryStore({ now: () => OBSERVED_AT });
    store.recordSnapshot(SESSION, seededSnapshot(500), 10);
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshUsage(SESSION);

    expect(snapshot.usedTokens).toBe(0);
    expect(snapshot.source).toBe("measured");
    expect(snapshot.compactionCount).toBe(1);
    expect(snapshot.contextLimit).toBe(160_000);
    expect(store.snapshot(SESSION)).toStrictEqual(snapshot);
    expect(store.get(SESSION)?.snapshot.compactionCount).toBe(1);

    const status = buildContextStatus({ snapshot });
    expect(status.zeroUnverified).toBe(true);
    expect(status.level).toBe("unknown");
    expect(status.recommendedAction).toBe("inspect");

    // The pull advanced throughSeq to 11, so a lower sequence is rejected.
    expect(store.recordSnapshot(SESSION, seededSnapshot(999), 10)).toBeUndefined();
    expect(store.snapshot(SESSION)?.usedTokens).toBe(0);
  });
});
