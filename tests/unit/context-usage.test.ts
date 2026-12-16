import { describe, expect, it } from "vitest";
import {
  mapContextUsage,
  type ContextUsageInput,
} from "../../src/adapters/opencode/context-usage";

const OBSERVED_AT = 1_700_000_000_000;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested);
    }
  }
  return value;
}

function usageInput(overrides: Partial<ContextUsageInput> = {}): ContextUsageInput {
  return {
    sessionID: "ses_ctx",
    window: { measured: 120_000, limit: 200_000 },
    ...overrides,
  };
}

describe("mapContextUsage measured usage", () => {
  it("maps live measured tokens against the window limit", () => {
    const result = mapContextUsage(usageInput({ prompt: { source: "live" } }), OBSERVED_AT);

    expect(result).toEqual({
      sessionId: "ses_ctx",
      observedAt: OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: undefined,
      compactionTrigger: undefined,
    });
  });

  it("prefers measured tokens over estimatedTotal", () => {
    const result = mapContextUsage(usageInput({ estimatedTotal: 999_999 }), OBSERVED_AT);

    expect(result.usedTokens).toBe(120_000);
    expect(result.source).toBe("measured");
  });

  it("falls back to estimatedTotal when measured is absent", () => {
    const result = mapContextUsage(
      { sessionID: "ses_ctx", window: { limit: 200_000 }, estimatedTotal: 150_000 },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(150_000);
    expect(result.source).toBe("estimated");
  });

  it("marks an estimated prompt source as estimated while keeping measured tokens", () => {
    const result = mapContextUsage(
      usageInput({ estimatedTotal: 999_999, prompt: { source: "estimated" } }),
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(120_000);
    expect(result.source).toBe("estimated");
  });

  it("falls back to estimatedTotal when measured is invalid", () => {
    const result = mapContextUsage(
      { sessionID: "ses_ctx", window: { measured: NaN, limit: 200_000 }, estimatedTotal: 90_000 },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(90_000);
    expect(result.source).toBe("estimated");
  });

  it("preserves a measured zero as a true zero", () => {
    const result = mapContextUsage(
      { sessionID: "ses_ctx", window: { measured: 0, limit: 200_000 } },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(0);
    expect(result.source).toBe("measured");
  });

  it("preserves an estimated zero instead of reporting unavailable", () => {
    const result = mapContextUsage(
      { sessionID: "ses_ctx", window: { limit: 200_000 }, estimatedTotal: 0 },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(0);
    expect(result.source).toBe("estimated");
  });
});

describe("mapContextUsage invalid numbers", () => {
  it.each([0, -1, NaN, Infinity, -Infinity])(
    "drops context limit %s",
    (limit) => {
      const result = mapContextUsage(
        { sessionID: "ses_ctx", window: { measured: 120_000, limit } },
        OBSERVED_AT,
      );

      expect(result.contextLimit).toBeUndefined();
      expect(result.source).toBe("unavailable");
    },
  );

  it.each([NaN, -1, Infinity, -Infinity])(
    "drops measured value %s",
    (measured) => {
      const result = mapContextUsage(
        { sessionID: "ses_ctx", window: { measured, limit: 200_000 } },
        OBSERVED_AT,
      );

      expect(result.usedTokens).toBeUndefined();
      expect(result.source).toBe("unavailable");
    },
  );

  it.each([NaN, -1, Infinity, -Infinity])(
    "drops estimatedTotal %s",
    (estimatedTotal) => {
      const result = mapContextUsage(
        { sessionID: "ses_ctx", window: { limit: 200_000 }, estimatedTotal },
        OBSERVED_AT,
      );

      expect(result.usedTokens).toBeUndefined();
      expect(result.source).toBe("unavailable");
    },
  );
});

describe("mapContextUsage missing telemetry", () => {
  it("reports unavailable when neither measured nor estimatedTotal is present", () => {
    const result = mapContextUsage({ sessionID: "ses_ctx", window: { limit: 200_000 } }, OBSERVED_AT);

    expect(result.usedTokens).toBeUndefined();
    expect(result.source).toBe("unavailable");
  });

  it("reports unavailable when the window limit is missing", () => {
    const result = mapContextUsage(
      { sessionID: "ses_ctx", window: { measured: 120_000 } },
      OBSERVED_AT,
    );

    expect(result.contextLimit).toBeUndefined();
    expect(result.source).toBe("unavailable");
  });
});

describe("mapContextUsage compaction metadata", () => {
  it("preserves compaction count and trigger", () => {
    const result = mapContextUsage(
      usageInput({
        compactionCount: 2,
        window: { measured: 120_000, limit: 200_000, compactionTrigger: 170_000 },
      }),
      OBSERVED_AT,
    );

    expect(result.compactionCount).toBe(2);
    expect(result.compactionTrigger).toBe(170_000);
  });

  it("preserves a zero compaction trigger", () => {
    const result = mapContextUsage(
      usageInput({ window: { measured: 120_000, limit: 200_000, compactionTrigger: 0 } }),
      OBSERVED_AT,
    );

    expect(result.compactionTrigger).toBe(0);
  });

  it.each([-1, NaN, Infinity, -Infinity])(
    "drops invalid compaction metadata %s",
    (value) => {
      const result = mapContextUsage(
        usageInput({
          compactionCount: value,
          window: { measured: 120_000, limit: 200_000, compactionTrigger: value },
        }),
        OBSERVED_AT,
      );

      expect(result.compactionCount).toBeUndefined();
      expect(result.compactionTrigger).toBeUndefined();
    },
  );
});

describe("mapContextUsage allowlist and immutability", () => {
  const RICH_INPUT = deepFreeze({
    sessionID: "ses_ctx",
    window: { measured: 120_000, limit: 200_000 },
    prompt: {
      source: "live",
      system: [{ text: "SECRET-SYSTEM-PROMPT" }],
      tools: [{ name: "SECRET-TOOL", text: "SECRET-TOOL-TEXT" }],
    },
    buckets: [
      {
        id: "files",
        items: [
          {
            label: "SECRET-LABEL",
            tokens: 42,
            ref: { messageID: "msg_secret", partID: "prt_secret" },
          },
        ],
      },
    ],
    media: { count: 2, bytes: 2048, dims: [{ width: 1, height: 1, mime: "SECRET-MIME" }] },
    throughSeq: 99,
    cache: { last: 1, session: 2, misses: 3 },
    steps: [{ tokens: 7 }],
  }) as unknown as ContextUsageInput;

  it("maps only allowlisted aggregates and never leaks prompt text, buckets, refs or media", () => {
    const result = mapContextUsage(RICH_INPUT, OBSERVED_AT);

    expect(result).toEqual({
      sessionId: "ses_ctx",
      observedAt: OBSERVED_AT,
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      compactionCount: undefined,
      compactionTrigger: undefined,
    });
    expect(Object.keys(result).sort()).toEqual([
      "compactionCount",
      "compactionTrigger",
      "contextLimit",
      "observedAt",
      "sessionId",
      "source",
      "usedTokens",
    ]);

    const serialized = JSON.stringify(result);
    for (const secret of [
      "SECRET-SYSTEM-PROMPT",
      "SECRET-TOOL",
      "SECRET-LABEL",
      "msg_secret",
      "prt_secret",
      "SECRET-MIME",
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("does not mutate a deep-frozen input", () => {
    expect(() => mapContextUsage(RICH_INPUT, OBSERVED_AT)).not.toThrow();
  });
});
