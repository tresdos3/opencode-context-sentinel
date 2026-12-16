import { describe, expect, it } from "vitest";
import { createTelemetryStore } from "../../src/application/telemetry-store";
import {
  createTuiWiring,
  type TuiEventType,
} from "../../src/tui-wiring";
import { createUsagePort } from "../fixtures/fakes";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION = "ses_tui";
const OTHER = "ses_tui_other";

const SUBSCRIBED_TYPES = [
  "session.usage.updated",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.idle",
  "session.deleted",
] as const;

type Handler = (event: unknown) => void;

interface FakeSubscription {
  type: TuiEventType;
  handler: Handler;
  unsubscribeCalls: number;
  unsubscribe: () => void;
}

interface EventBus {
  on: (type: TuiEventType, handler: Handler) => () => void;
  subscriptions: FakeSubscription[];
}

/** Structural host bus. Unsubscribes are counted and optionally throw. */
function createEventBus(
  options: { throwAtIndex?: number; failSubscribeAtIndex?: number } = {},
): EventBus {
  const subscriptions: FakeSubscription[] = [];
  let attempts = 0;

  return {
    subscriptions,
    on(type, handler) {
      const index = attempts;
      attempts += 1;
      if (options.failSubscribeAtIndex === index) {
        throw new Error(`subscribe ${index} failed`);
      }
      const subscription: FakeSubscription = {
        type,
        handler,
        unsubscribeCalls: 0,
        unsubscribe: () => {
          subscription.unsubscribeCalls += 1;
          if (options.throwAtIndex === index) {
            throw new Error(`unsubscribe ${index} failed`);
          }
        },
      };
      subscriptions.push(subscription);
      return subscription.unsubscribe;
    },
  };
}

function handlerFor(bus: EventBus, type: TuiEventType): Handler {
  const subscription = bus.subscriptions.find((item) => item.type === type);
  if (subscription === undefined) {
    throw new Error(`missing subscription for ${type}`);
  }
  return subscription.handler;
}

function usageUpdated(sessionID: string, input = 100) {
  return {
    type: "session.usage.updated",
    created: OBSERVED_AT,
    data: {
      sessionID,
      tokens: {
        input,
        output: 0,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
    },
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createHarness(
  options: {
    usage?: ReturnType<typeof createUsagePort>;
    currentSessionID?: () => string | undefined;
    bus?: EventBus;
    store?: ReturnType<typeof createTelemetryStore>;
    onChange?: () => void;
  } = {},
) {
  const bus = options.bus ?? createEventBus();
  const usage =
    options.usage ??
    createUsagePort(async () => ({
      sessionID: SESSION,
      window: { measured: 120_000, limit: 200_000 },
    }));
  const store =
    options.store ?? createTelemetryStore({ now: () => OBSERVED_AT });

  const wiring = createTuiWiring({
    contextUsage: usage.port,
    on: bus.on,
    currentSessionID: options.currentSessionID ?? (() => SESSION),
    onChange: options.onChange,
    now: () => OBSERVED_AT,
    store,
  });

  return { bus, usage, store, wiring };
}

describe("TUI event subscriptions", () => {
  it("subscribes to exactly the six host events and not session.usage.recorded", () => {
    const { bus } = createHarness();
    const subscribedTypes: readonly string[] = bus.subscriptions.map(
      (subscription) => subscription.type,
    );

    expect(subscribedTypes).toStrictEqual([...SUBSCRIBED_TYPES]);
    expect(subscribedTypes).not.toContain("session.usage.recorded");
  });

  it("keeps the other subscriptions when one fails to register", () => {
    const bus = createEventBus({ failSubscribeAtIndex: 2 });
    const { wiring } = createHarness({ bus });

    expect(bus.subscriptions.map((subscription) => subscription.type)).toStrictEqual([
      "session.usage.updated",
      "session.compaction.started",
      "session.compaction.ended",
      "session.compaction.failed",
      "session.idle",
      "session.deleted",
    ].filter((type, index) => index !== 2));

    expect(() => wiring.cleanup()).not.toThrow();
    expect(
      bus.subscriptions.map((subscription) => subscription.unsubscribeCalls),
    ).toStrictEqual([1, 1, 1, 1, 1]);
  });
});

describe("refreshActive", () => {
  it("pulls the active session with exactly the allowlisted input", async () => {
    const { usage, store, wiring } = createHarness();

    wiring.refreshActive();
    await flush();

    expect(usage.calls).toStrictEqual([
      { sessionID: SESSION, includeText: false },
    ]);
    expect(store.snapshot(SESSION)).toStrictEqual({
      sessionId: SESSION,
      observedAt: OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: undefined,
      compactionTrigger: undefined,
    });
  });

  it("does nothing when there is no active session", async () => {
    const { usage, store, wiring } = createHarness({
      currentSessionID: () => undefined,
    });

    wiring.refreshActive();
    await flush();

    expect(usage.calls).toStrictEqual([]);
    expect(store.size()).toBe(0);
  });

  it("treats a throwing currentSessionID as no active session", async () => {
    const { usage, store, wiring } = createHarness({
      currentSessionID: () => {
        throw new Error("router exploded");
      },
    });

    expect(() => wiring.refreshActive()).not.toThrow();
    await flush();

    expect(usage.calls).toStrictEqual([]);
    expect(store.size()).toBe(0);
  });

  it("swallows a rejecting usage port without surfacing error detail", async () => {
    const usage = createUsagePort(() =>
      Promise.reject(new Error("SECRET_TRANSPORT_DETAIL")),
    );
    const { store, wiring } = createHarness({ usage });

    expect(wiring.refreshActive()).toBeUndefined();
    await flush();

    expect(store.size()).toBe(0);
    expect(wiring.telemetry.snapshot(SESSION)).toBeUndefined();
    expect(
      JSON.stringify({
        snapshot: wiring.telemetry.snapshot(SESSION),
        size: store.size(),
      }),
    ).not.toContain("SECRET_TRANSPORT_DETAIL");
  });

  it.each(["session.idle", "session.deleted"] as const)(
    "ingests %s and refreshes the active session",
    async (type) => {
      const { bus, usage, store, wiring } = createHarness();
      wiring.telemetry.ingest(usageUpdated(SESSION));
      expect(store.size()).toBe(1);
      expect(usage.calls).toStrictEqual([]);

      handlerFor(bus, type)({ type, data: { sessionID: SESSION } });
      await flush();

      expect(usage.calls).toStrictEqual([
        { sessionID: SESSION, includeText: false },
      ]);
      expect(store.snapshot(SESSION)).toMatchObject({
        sessionId: SESSION,
        observedAt: OBSERVED_AT,
        usedTokens: 120_000,
        source: "measured",
      });
    },
  );
});

describe("change notifications", () => {
  it("notifies after ingest and after a settled refresh", async () => {
    let changes = 0;
    const { bus, wiring } = createHarness({ onChange: () => (changes += 1) });

    handlerFor(bus, "session.usage.updated")(usageUpdated(SESSION));
    expect(changes).toBe(1);

    wiring.refreshActive();
    await flush();
    expect(changes).toBe(2);
  });

  it("notifies only after the store already reflects the change", () => {
    let observedSize: number | undefined;
    const { bus, store } = createHarness({
      onChange: () => {
        observedSize = store.size();
      },
    });

    handlerFor(bus, "session.usage.updated")(usageUpdated(SESSION));
    expect(observedSize).toBe(1);
  });

  it("notifies after a rejected refresh too", async () => {
    const usage = createUsagePort(() => Promise.reject(new Error("boom")));
    let changes = 0;
    const { wiring } = createHarness({
      usage,
      onChange: () => (changes += 1),
    });

    wiring.refreshActive();
    await flush();
    expect(changes).toBe(1);
  });

  it("does not notify when there is no active session", async () => {
    let changes = 0;
    const { wiring } = createHarness({
      currentSessionID: () => undefined,
      onChange: () => (changes += 1),
    });

    wiring.refreshActive();
    await flush();
    expect(changes).toBe(0);
  });

  it("swallows a throwing onChange so ingestion and refresh still work", async () => {
    const { bus, store, wiring } = createHarness({
      onChange: () => {
        throw new Error("listener exploded");
      },
    });

    expect(() =>
      handlerFor(bus, "session.usage.updated")(usageUpdated(SESSION)),
    ).not.toThrow();
    expect(store.size()).toBe(1);

    wiring.refreshActive();
    await flush();
    expect(store.snapshot(SESSION)?.source).toBe("measured");
  });
});

describe("cleanup", () => {
  it("unsubscribes each listener once, disposes, and allows fresh ingest", () => {
    const { bus, store, wiring } = createHarness();
    wiring.telemetry.ingest(usageUpdated(SESSION));
    expect(store.size()).toBe(1);

    wiring.cleanup();

    expect(bus.subscriptions.map((subscription) => subscription.unsubscribeCalls)).toStrictEqual([
      1, 1, 1, 1, 1, 1,
    ]);
    expect(store.size()).toBe(0);
    expect(wiring.telemetry.snapshot(SESSION)).toBeUndefined();

    // The cleared store still accepts new sessions without resurrecting old
    // state, because dispose only clears the bounded entries.
    wiring.telemetry.ingest(usageUpdated(OTHER, 7));
    expect(store.size()).toBe(1);
    expect(wiring.telemetry.snapshot(OTHER)?.usedTokens).toBe(7);
    expect(wiring.telemetry.snapshot(SESSION)).toBeUndefined();
  });

  it("releases the remaining listeners and disposes when one unsubscribe throws", () => {
    const bus = createEventBus({ throwAtIndex: 2 });
    const { store, wiring } = createHarness({ bus });
    wiring.telemetry.ingest(usageUpdated(SESSION));

    expect(() => wiring.cleanup()).not.toThrow();

    expect(bus.subscriptions.map((subscription) => subscription.unsubscribeCalls)).toStrictEqual([
      1, 1, 1, 1, 1, 1,
    ]);
    expect(store.size()).toBe(0);
  });

  it("does not throw when cleanup runs twice", () => {
    const { store, wiring } = createHarness();
    wiring.telemetry.ingest(usageUpdated(SESSION));

    wiring.cleanup();
    expect(() => wiring.cleanup()).not.toThrow();

    expect(store.size()).toBe(0);
    expect(wiring.telemetry.snapshot(SESSION)).toBeUndefined();
  });
});
