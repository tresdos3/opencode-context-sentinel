import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapEvent } from "../../src/adapters/opencode/events";
import { createContextTelemetry } from "../../src/application/context-telemetry";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import type { ContextSnapshot } from "../../src/domain/context";
import { createFakeClock } from "../fixtures/clock";
import { createUsagePort } from "../fixtures/fakes";
import {
  CANARY,
  CANARY_MARKERS,
  RICH_OBSERVED_AT,
  RICH_SESSION_ID,
  richCompactionEvent,
  richContextUsagePayload,
  richUsageEvent,
} from "../fixtures/rich-telemetry";

const FORBIDDEN_KEYS = new Set([
  "text",
  "label",
  "ref",
  "messageID",
  "partID",
  "toolName",
  "name",
  "mime",
  "dims",
  "system",
  "tools",
  "buckets",
  "steps",
  "prompt",
  "media",
  "error",
  "inputID",
  "native",
  "model",
  "cost",
]);

function sortedKeys(value: object): string[] {
  return Object.keys(value).sort();
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested);
    }
  }
  return value;
}

function assertNoForbiddenKeys(value: unknown, path = "$"): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertNoForbiddenKeys(entry, `${path}[${index}]`),
    );
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      expect(
        FORBIDDEN_KEYS.has(key),
        `forbidden key ${key} at ${path}`,
      ).toBe(false);
      assertNoForbiddenKeys(nested, `${path}.${key}`);
    }
  }
}

function assertNoCanary(value: unknown, label: string): void {
  const serialized = JSON.stringify(value);
  for (const marker of CANARY_MARKERS) {
    expect(serialized, `${label} leaked a canary`).not.toContain(marker);
  }
}

function inspectState(value: unknown, label: string): void {
  assertNoForbiddenKeys(value, label);
  assertNoCanary(value, label);
}

describe("fixture redaction", () => {
  // Rich input fixtures necessarily contain the forbidden input keys; the
  // security boundary is derived/stored state. The source check at the end
  // ensures committed fixture files contain no literal canary values.
  it("stores only allowlisted aggregates from a rich contextUsage payload", async () => {
    const clock = createFakeClock(RICH_OBSERVED_AT);
    const payload = deepFreeze(richContextUsagePayload());
    const usage = createUsagePort(async () => payload);
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({
      usage: usage.port,
      store,
      now: clock.now,
    });

    const snapshot = await telemetry.refreshUsage(RICH_SESSION_ID);

    const expected: ContextSnapshot = {
      sessionId: RICH_SESSION_ID,
      observedAt: RICH_OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: 2,
      compactionTrigger: 170_000,
    };

    expect(snapshot).toStrictEqual(expected);
    expect(sortedKeys(snapshot)).toStrictEqual([
      "compactionCount",
      "compactionTrigger",
      "contextLimit",
      "observedAt",
      "sessionId",
      "source",
      "usedTokens",
    ]);

    const view = store.get(RICH_SESSION_ID);
    expect(view).toStrictEqual({
      snapshot: expected,
      compactionCount: 0,
      compactionInProgress: false,
    });
    expect(sortedKeys(view as object)).toStrictEqual([
      "compactionCount",
      "compactionInProgress",
      "snapshot",
    ]);

    expect(store.snapshot(RICH_SESSION_ID)).toStrictEqual(expected);
    inspectState(snapshot, "snapshot");
    inspectState(view, "view");
    inspectState(store.snapshot(RICH_SESSION_ID), "stored snapshot");
  });

  it("stores only allowlisted aggregates from a rich usage event", () => {
    const mapped = mapEvent(richUsageEvent());

    expect(mapped).toStrictEqual({
      kind: "usage",
      sessionId: RICH_SESSION_ID,
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cacheRead: 30,
        cacheWrite: 10,
      },
      createdAt: RICH_OBSERVED_AT,
    });
    expect(sortedKeys(mapped as object)).toStrictEqual([
      "createdAt",
      "kind",
      "sessionId",
      "tokens",
    ]);
    inspectState(mapped, "mapped event");

    const clock = createFakeClock(RICH_OBSERVED_AT);
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({ store, now: clock.now });

    telemetry.ingest(richUsageEvent());

    const stored = store.snapshot(RICH_SESSION_ID);
    expect(stored).toStrictEqual({
      sessionId: RICH_SESSION_ID,
      observedAt: RICH_OBSERVED_AT,
      usedTokens: 165,
      source: "fallback",
    });
    expect(sortedKeys(stored as object)).toStrictEqual([
      "observedAt",
      "sessionId",
      "source",
      "usedTokens",
    ]);
    inspectState(stored, "stored usage");
    inspectState(store.get(RICH_SESSION_ID), "usage view");

    const serialized = JSON.stringify({
      mapped,
      stored,
      view: store.get(RICH_SESSION_ID),
    });
    expect(serialized).not.toContain(String(CANARY.cost));
    for (const marker of CANARY_MARKERS) {
      expect(serialized).not.toContain(marker);
    }
  });

  it("keeps rich compaction payloads out of compaction state", () => {
    const clock = createFakeClock(RICH_OBSERVED_AT);
    const store = createTelemetryStore({ now: clock.now });
    const telemetry = createContextTelemetry({ store, now: clock.now });

    const events = [
      richCompactionEvent("session.compaction.started", 1),
      richCompactionEvent("session.compaction.ended", 2),
      richCompactionEvent("session.compaction.failed", 3),
    ];
    const expected = [
      { kind: "compaction_started", sessionId: RICH_SESSION_ID, seq: 1 },
      { kind: "compaction_ended", sessionId: RICH_SESSION_ID, seq: 2 },
      { kind: "compaction_failed", sessionId: RICH_SESSION_ID, seq: 3 },
    ];

    events.forEach((event, index) => {
      const mapped = mapEvent(event);
      expect(mapped).toStrictEqual(expected[index]);
      inspectState(mapped, `mapped compaction ${index}`);
      telemetry.ingest(event);
    });

    const view = store.get(RICH_SESSION_ID);
    expect(view).toStrictEqual({
      snapshot: {
        sessionId: RICH_SESSION_ID,
        observedAt: RICH_OBSERVED_AT,
      },
      compactionCount: 1,
      compactionInProgress: false,
    });
    expect(sortedKeys(view as object)).toStrictEqual([
      "compactionCount",
      "compactionInProgress",
      "snapshot",
    ]);
    inspectState(view, "compaction view");
    inspectState(store.snapshot(RICH_SESSION_ID), "compaction snapshot");
  });

  it("committed fixture sources contain no literal canary fragments", () => {
    const fixtureDir = new URL("../fixtures/", import.meta.url);
    const fixtureFiles = readdirSync(fixtureDir).filter((name) =>
      name.endsWith(".ts"),
    );

    expect(fixtureFiles.length).toBeGreaterThan(0);

    for (const file of fixtureFiles) {
      const source = readFileSync(new URL(file, fixtureDir), "utf8");
      for (const marker of CANARY_MARKERS) {
        expect(source, `${file} contains a literal canary`).not.toContain(
          marker,
        );
      }
    }
  });
});
