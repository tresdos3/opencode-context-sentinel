import { describe, expect, it } from "vitest";
import { createContextTelemetry } from "../../src/application/context-telemetry";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import { evaluateContext } from "../../src/domain/evaluator";
import { createFakeClock } from "../fixtures/clock";
import {
  createModelPort,
  createSessionPort,
  createUsagePort,
} from "../fixtures/fakes";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_wiring";
const OTHER = "ses_wiring_other";

const DEFAULT_TOKENS = {
  input: 100,
  output: 20,
  reasoning: 5,
  cache: { read: 30, write: 10 },
};

function usageUpdated(sessionID: string, created: number, input = 100) {
  return {
    type: "session.usage.updated",
    created,
    data: {
      sessionID,
      cost: 1.5,
      tokens: { ...DEFAULT_TOKENS, input },
    },
  };
}

describe("composed TUI wiring", () => {
  it("drives event telemetry, measured pulls, compaction, and idle through one stack", async () => {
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

    telemetry.ingest(usageUpdated(SESSION, OBSERVED_AT - 100));

    const fallback = telemetry.snapshot(SESSION);
    expect(fallback).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT - 100,
      usedTokens: 165,
      source: "fallback",
    });
    expect(evaluateContext(fallback!).level).toBe("unknown");

    const pulled = await telemetry.refreshUsage(SESSION);
    expect(pulled).toMatchObject({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
    });
    expect(evaluateContext(pulled).level).toBe("healthy");

    telemetry.ingest(usageUpdated(SESSION, OBSERVED_AT - 200, 999));
    expect(telemetry.snapshot(SESSION)?.usedTokens).toBe(120_000);

    telemetry.ingest({
      type: "session.compaction.started",
      created: OBSERVED_AT,
      durable: { seq: 1 },
      data: { sessionID: SESSION },
    });
    telemetry.ingest({
      type: "session.compaction.ended",
      created: OBSERVED_AT,
      durable: { seq: 2 },
      data: { sessionID: SESSION },
    });

    expect(store.get(SESSION)).toMatchObject({
      compactionCount: 1,
      compactionInProgress: false,
    });

    clock.advance(1_000);
    const refreshed = await telemetry.refreshUsage(SESSION);

    expect(refreshed).toMatchObject({
      observedAt: OBSERVED_AT + 1_000,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: 1,
    });
    expect(evaluateContext(refreshed).level).toBe("healthy");

    telemetry.ingest({ type: "session.idle", data: { sessionID: SESSION } });

    expect(store.get(SESSION)).toBeUndefined();
    expect(telemetry.snapshot(SESSION)).toBeUndefined();
  });

  it("falls back to session and model data when contextUsage rejects", async () => {
    const clock = createFakeClock(OBSERVED_AT);
    const usage = createUsagePort(() =>
      Promise.reject(new Error("transport unavailable")),
    );
    const session = createSessionPort(async () => ({
      id: SESSION,
      tokens: {
        input: 80_000,
        output: 10_000,
        reasoning: 0,
        cache: { read: 5_000, write: 0 },
      },
    }));
    const model = createModelPort(async () => ({
      data: { limit: { context: 200_000 } },
    }));
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      session: session.port,
      model: model.port,
      store,
      now: clock.now,
    });

    const requested = await telemetry.refreshUsage(SESSION);
    expect(requested).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: undefined,
      contextLimit: undefined,
      source: "unavailable",
      compactionCount: undefined,
      compactionTrigger: undefined,
    });

    const fallback = await telemetry.refreshFallback(SESSION);

    expect(fallback).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: 95_000,
      contextLimit: 200_000,
      source: "fallback",
    });
    expect(session.calls).toStrictEqual([{ sessionID: SESSION }]);
    expect(model.calls).toStrictEqual([undefined]);
    expect(evaluateContext(fallback).level).toBe("healthy");
  });

  it("isolates sessions and clears all bounded state on dispose", () => {
    const clock = createFakeClock(OBSERVED_AT);
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({ store, now: clock.now });

    telemetry.ingest(usageUpdated(SESSION, OBSERVED_AT, 10));
    telemetry.ingest(usageUpdated(OTHER, OBSERVED_AT, 20));

    expect(store.size()).toBe(2);
    expect(telemetry.snapshot(SESSION)?.usedTokens).toBe(75);
    expect(telemetry.snapshot(OTHER)?.usedTokens).toBe(85);

    telemetry.dispose();

    expect(store.size()).toBe(0);
    expect(telemetry.snapshot(SESSION)).toBeUndefined();
    expect(telemetry.snapshot(OTHER)).toBeUndefined();

    telemetry.dispose();
    expect(store.size()).toBe(0);
  });
});
