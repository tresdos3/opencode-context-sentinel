import { describe, expect, it } from "vitest";
import {
  mapTokenUsage,
  sumTokenUsage,
  type TokenUsageLike,
} from "../../src/adapters/opencode/token-usage";
import { evaluateContext } from "../../src/domain/evaluator";

const OBSERVED_AT = 1_700_000_000_000;

describe("mapTokenUsage sums", () => {
  it("sums all five token fields across messages", () => {
    const messages: TokenUsageLike[] = [
      { input: 100, output: 20, reasoning: 5, cache: { read: 30, write: 10 } },
      { input: 200, output: 40, reasoning: 15, cache: { read: 50, write: 25 } },
    ];

    const result = mapTokenUsage(
      { sessionID: "ses_tok", messages, contextLimit: 1000 },
      OBSERVED_AT,
    );

    expect(result).toEqual({
      sessionId: "ses_tok",
      observedAt: OBSERVED_AT,
      usedTokens: 495,
      contextLimit: 1000,
      source: "fallback",
    });
  });

  it("keeps a true zero for an all-zero message", () => {
    const result = mapTokenUsage(
      {
        sessionID: "ses_tok",
        messages: [{ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }],
        contextLimit: 1000,
      },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(0);
    expect(result.source).toBe("fallback");
  });

  it("ignores invalid token fields", () => {
    const result = mapTokenUsage(
      {
        sessionID: "ses_tok",
        messages: [
          { input: -5, output: NaN, reasoning: Infinity, cache: { read: -1, write: 10 } },
        ],
        contextLimit: 1000,
      },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBe(10);
    expect(result.source).toBe("fallback");
  });
});

describe("mapTokenUsage missing telemetry", () => {
  it("reports unavailable for an empty message list even with a limit", () => {
    const result = mapTokenUsage(
      { sessionID: "ses_tok", messages: [], contextLimit: 1000 },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBeUndefined();
    expect(result.source).toBe("unavailable");
  });

  it.each([undefined, 0, -1, NaN, Infinity, -Infinity])(
    "drops context limit %s and reports unavailable",
    (contextLimit) => {
      const result = mapTokenUsage(
        { sessionID: "ses_tok", messages: [{ input: 10 }], contextLimit },
        OBSERVED_AT,
      );

      expect(result.contextLimit).toBeUndefined();
      expect(result.source).toBe("unavailable");
    },
  );

  it.each([
    { name: "an empty message object", messages: [{}] as TokenUsageLike[] },
    { name: "a message with no usable token field", messages: [{ input: NaN }] as TokenUsageLike[] },
  ])(
    "treats $name as unavailable, never healthy, while keeping a valid limit",
    ({ messages }) => {
      const snapshot = mapTokenUsage(
        { sessionID: "ses_tok", messages, contextLimit: 1000 },
        OBSERVED_AT,
      );

      expect(snapshot.usedTokens).toBeUndefined();
      expect(snapshot.source).toBe("unavailable");
      expect(snapshot.contextLimit).toBe(1000);

      const assessment = evaluateContext(snapshot);
      expect(assessment.level).toBe("unknown");
      expect(assessment.recommendedAction).toBe("inspect");
      expect(assessment.reasons.map((reason) => reason.code)).toEqual([
        "missing_context_telemetry",
      ]);
      expect(assessment.assessedAt).toBe(OBSERVED_AT);
    },
  );
});

describe("sumTokenUsage overflow", () => {
  it("returns undefined when finite fields overflow the sum", () => {
    const max = Number.MAX_VALUE;

    expect(
      sumTokenUsage({
        input: max,
        output: max,
        reasoning: max,
        cache: { read: max, write: max },
      }),
    ).toBeUndefined();
  });

  it("returns finite sums and a true zero", () => {
    expect(
      sumTokenUsage({
        input: 1,
        output: 2,
        reasoning: 3,
        cache: { read: 4, write: 5 },
      }),
    ).toBe(15);
    expect(sumTokenUsage({ input: 0 })).toBe(0);
  });

  it("returns undefined when no field is usable", () => {
    expect(
      sumTokenUsage({ input: NaN, output: -1, reasoning: Infinity }),
    ).toBeUndefined();
  });

  it("maps a message with an overflowing sum to unavailable, never a number", () => {
    const max = Number.MAX_VALUE;
    const result = mapTokenUsage(
      {
        sessionID: "ses_tok",
        messages: [
          {
            input: max,
            output: max,
            reasoning: max,
            cache: { read: max, write: max },
          },
        ],
        contextLimit: 1_000,
      },
      OBSERVED_AT,
    );

    expect(result.usedTokens).toBeUndefined();
    expect(result.source).toBe("unavailable");
    expect(JSON.stringify(result)).not.toContain("Infinity");
  });

  it("drops a cross-message overflow while keeping the limit and finite totals", () => {
    const max = Number.MAX_VALUE;
    const overflow = mapTokenUsage(
      {
        sessionID: "ses_tok",
        messages: [{ input: max }, { input: max }],
        contextLimit: 1_000,
      },
      OBSERVED_AT,
    );

    expect(overflow.usedTokens).toBeUndefined();
    expect(overflow.contextLimit).toBe(1_000);
    expect(overflow.source).toBe("unavailable");
    expect(JSON.stringify(overflow)).not.toContain("Infinity");

    const finite = mapTokenUsage(
      {
        sessionID: "ses_tok",
        messages: [{ input: 100 }, { input: 25 }],
        contextLimit: 1_000,
      },
      OBSERVED_AT,
    );

    expect(finite.usedTokens).toBe(125);
    expect(finite.contextLimit).toBe(1_000);
    expect(finite.source).toBe("fallback");
  });
});
