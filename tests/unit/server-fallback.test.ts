import { describe, expect, it } from "vitest";
import { createContextTelemetry } from "../../src/application/context-telemetry";
import type { ContextSnapshot } from "../../src/domain/context";
import { evaluateContext } from "../../src/domain/evaluator";
import { createModelPort, createSessionPort } from "../fixtures/fakes";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_fallback";

const SESSION_INFO = {
  id: SESSION,
  model: { id: "model-x", providerID: "provider-y" },
  tokens: {
    input: 80_000,
    output: 10_000,
    reasoning: 0,
    cache: { read: 5_000, write: 0 },
  },
};

function fallbackSnapshot(
  usedTokens: number | undefined,
  contextLimit: number | undefined,
  source: ContextSnapshot["source"],
): ContextSnapshot {
  return {
    sessionId: SESSION,
    observedAt: OBSERVED_AT,
    usedTokens,
    contextLimit,
    source,
  };
}

describe("server fallback", () => {
  it("sums session tokens against the default model limit", async () => {
    const session = createSessionPort(async () => SESSION_INFO);
    const model = createModelPort(async () => ({
      data: { limit: { context: 200_000 } },
    }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, 200_000, "fallback"),
    );
    expect(Object.keys(snapshot).sort()).toStrictEqual([
      "contextLimit",
      "observedAt",
      "sessionId",
      "source",
      "usedTokens",
    ]);
    expect(session.calls).toStrictEqual([{ sessionID: SESSION }]);
    expect(model.calls).toStrictEqual([undefined]);
    expect(evaluateContext(snapshot).level).toBe("healthy");
  });

  it.each([
    ["null data", null],
    ["undefined data", undefined],
  ])("is unavailable when model.default returns %s", async (_name, data) => {
    const session = createSessionPort(async () => SESSION_INFO);
    const model = createModelPort(async () => ({ data }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, undefined, "unavailable"),
    );
  });

  it("is unavailable without a context limit in the model record", async () => {
    const session = createSessionPort(async () => SESSION_INFO);
    const model = createModelPort(async () => ({ data: { limit: {} } }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, undefined, "unavailable"),
    );
  });

  it("is unavailable without a model port", async () => {
    const session = createSessionPort(async () => SESSION_INFO);
    const telemetry = createContextTelemetry({
      session: session.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, undefined, "unavailable"),
    );
  });

  it("never rejects and returns unavailable when session.get throws", async () => {
    const session = createSessionPort(() =>
      Promise.reject(new Error("session unavailable")),
    );
    const model = createModelPort(async () => ({
      data: { limit: { context: 200_000 } },
    }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(undefined, undefined, "unavailable"),
    );
    expect(model.calls).toStrictEqual([]);
  });

  it("never rejects and returns unavailable when session.get rejects with a non-Error", async () => {
    const session = createSessionPort(() => Promise.reject({ name: "Offline" }));
    const telemetry = createContextTelemetry({
      session: session.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(undefined, undefined, "unavailable"),
    );
  });

  it("keeps the token fallback when model.default throws", async () => {
    const session = createSessionPort(async () => SESSION_INFO);
    const model = createModelPort(() =>
      Promise.reject(new Error("model unavailable")),
    );
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, undefined, "unavailable"),
    );
  });

  it("is unavailable without a session port", async () => {
    const telemetry = createContextTelemetry({ now: () => OBSERVED_AT });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(undefined, undefined, "unavailable"),
    );
  });

  it("is unavailable when the session has no usable tokens", async () => {
    const session = createSessionPort(async () => ({ id: SESSION }));
    const model = createModelPort(async () => ({
      data: { limit: { context: 200_000 } },
    }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(undefined, 200_000, "unavailable"),
    );
  });

  it("keeps a true zero token total as fallback", async () => {
    const session = createSessionPort(async () => ({
      id: SESSION,
      tokens: {
        input: 0,
        output: 0,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
    }));
    const model = createModelPort(async () => ({
      data: { limit: { context: 200_000 } },
    }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(fallbackSnapshot(0, 200_000, "fallback"));
    expect(evaluateContext(snapshot).level).toBe("healthy");
  });

  it("drops a non-positive context limit", async () => {
    const session = createSessionPort(async () => SESSION_INFO);
    const model = createModelPort(async () => ({
      data: { limit: { context: 0 } },
    }));
    const telemetry = createContextTelemetry({
      session: session.port,
      model: model.port,
      now: () => OBSERVED_AT,
    });

    const snapshot = await telemetry.refreshFallback(SESSION);

    expect(snapshot).toStrictEqual(
      fallbackSnapshot(95_000, undefined, "unavailable"),
    );
  });
});
