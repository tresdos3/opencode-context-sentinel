import { describe, expect, it } from "vitest";
import { mapContextUsage } from "../../src/adapters/opencode/context-usage";
import { mapTokenUsage } from "../../src/adapters/opencode/token-usage";
import type { HealthAssessment } from "../../src/domain/context";
import { evaluateContext } from "../../src/domain/evaluator";

const OBSERVED_AT = 1_700_000_000_000;
const SESSION_ID = "ses_integration";

function summarize(assessment: HealthAssessment) {
  return {
    level: assessment.level,
    recommendedAction: assessment.recommendedAction,
    reasonCodes: assessment.reasons.map((reason) => reason.code),
    assessedAt: assessment.assessedAt,
  };
}

describe("adapter to evaluator integration", () => {
  it.each([
    { usedTokens: 100_000, contextLimit: 200_000, level: "healthy", action: "continue", reason: "within_normal_range" },
    { usedTokens: 150_000, contextLimit: 200_000, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { usedTokens: 170_000, contextLimit: 200_000, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
  ])(
    "$usedTokens/$contextLimit yields $level through both adapters",
    ({ usedTokens, contextLimit, level, action, reason }) => {
      const viaContext = evaluateContext(
        mapContextUsage(
          { sessionID: SESSION_ID, window: { measured: usedTokens, limit: contextLimit } },
          OBSERVED_AT,
        ),
      );
      const viaTokens = evaluateContext(
        mapTokenUsage(
          { sessionID: SESSION_ID, messages: [{ input: usedTokens }], contextLimit },
          OBSERVED_AT,
        ),
      );

      expect(summarize(viaContext)).toEqual({
        level,
        recommendedAction: action,
        reasonCodes: [reason],
        assessedAt: OBSERVED_AT,
      });
      expect(viaTokens).toEqual(viaContext);
    },
  );

  it("agrees on the same ratio at different token scales", () => {
    const viaContext = evaluateContext(
      mapContextUsage({ sessionID: SESSION_ID, window: { measured: 170_000, limit: 200_000 } }, OBSERVED_AT),
    );
    const viaTokens = evaluateContext(
      mapTokenUsage({ sessionID: SESSION_ID, messages: [{ input: 85_000 }], contextLimit: 100_000 }, OBSERVED_AT),
    );

    expect(viaContext.level).toBe("consider_compaction");
    expect(viaTokens.level).toBe(viaContext.level);
    expect(viaTokens.recommendedAction).toBe(viaContext.recommendedAction);
  });

  it("evaluates an estimated-only context snapshot", () => {
    const assessment = evaluateContext(
      mapContextUsage(
        { sessionID: SESSION_ID, window: { limit: 200_000 }, estimatedTotal: 150_000 },
        OBSERVED_AT,
      ),
    );

    expect(summarize(assessment)).toEqual({
      level: "attention",
      recommendedAction: "inspect",
      reasonCodes: ["elevated_context_utilization"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("evaluates an unavailable token fallback as unknown", () => {
    const assessment = evaluateContext(
      mapTokenUsage({ sessionID: SESSION_ID, messages: [{}], contextLimit: 100_000 }, OBSERVED_AT),
    );

    expect(summarize(assessment)).toEqual({
      level: "unknown",
      recommendedAction: "inspect",
      reasonCodes: ["missing_context_telemetry"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("propagates missing telemetry to unknown", () => {
    const assessment = evaluateContext(
      mapContextUsage({ sessionID: SESSION_ID, window: {} }, OBSERVED_AT),
    );

    expect(summarize(assessment)).toEqual({
      level: "unknown",
      recommendedAction: "inspect",
      reasonCodes: ["missing_context_telemetry"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("is deterministic end to end", () => {
    const run = () =>
      evaluateContext(
        mapContextUsage(
          {
            sessionID: SESSION_ID,
            window: { measured: 120_000, limit: 200_000 },
            estimatedTotal: 130_000,
            compactionCount: 1,
            prompt: { source: "live" },
          },
          OBSERVED_AT,
        ),
      );

    expect(run()).toEqual(run());
  });
});
