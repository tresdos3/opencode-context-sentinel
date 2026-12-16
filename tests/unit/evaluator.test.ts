import { describe, expect, it } from "vitest";
import type { ContextSnapshot, HealthAssessment } from "../../src/domain/context";
import {
  DEFAULT_EVALUATOR_CONFIG,
  evaluateContext,
} from "../../src/domain/evaluator";

const OBSERVED_AT = 1_700_000_000_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return { sessionId: "ses_unit", observedAt: OBSERVED_AT, ...overrides };
}

function summarize(assessment: HealthAssessment) {
  return {
    level: assessment.level,
    recommendedAction: assessment.recommendedAction,
    reasonCodes: assessment.reasons.map((reason) => reason.code),
    assessedAt: assessment.assessedAt,
  };
}

describe("DEFAULT_EVALUATOR_CONFIG", () => {
  it("centralizes the default attention and compaction thresholds", () => {
    expect(DEFAULT_EVALUATOR_CONFIG).toEqual({ attentionAt: 0.7, compactAt: 0.85 });
  });
});

describe("evaluateContext thresholds", () => {
  const cases: Array<{
    utilization: number;
    level: HealthAssessment["level"];
    action: HealthAssessment["recommendedAction"];
    reason: string;
  }> = [
    { utilization: 0.6999, level: "healthy", action: "continue", reason: "within_normal_range" },
    { utilization: 0.7, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { utilization: 0.75, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { utilization: 0.8499, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { utilization: 0.85, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
    { utilization: 0.8501, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
    { utilization: 1, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
    { utilization: 1.2, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
  ];

  it.each(cases)(
    "utilization $utilization maps to $level ($reason)",
    ({ utilization, level, action, reason }) => {
      const assessment = evaluateContext(snapshot({ utilization }));

      expect(summarize(assessment)).toEqual({
        level,
        recommendedAction: action,
        reasonCodes: [reason],
        assessedAt: OBSERVED_AT,
      });
      expect(assessment.reasons[0]?.evidence).toEqual({ utilization });
    },
  );

  it.each([
    { utilization: 0.7, usedTokens: 140_000, contextLimit: 200_000 },
    { utilization: 0.85, usedTokens: 170_000, contextLimit: 200_000 },
  ])(
    "$usedTokens/$contextLimit is equivalent to utilization $utilization",
    ({ utilization, usedTokens, contextLimit }) => {
      const fromRatio = evaluateContext(snapshot({ usedTokens, contextLimit }));
      const fromUtilization = evaluateContext(snapshot({ utilization }));

      expect(fromRatio).toEqual(fromUtilization);
    },
  );
});

describe("evaluateContext missing telemetry", () => {
  it("returns unknown when no utilization inputs are present", () => {
    const assessment = evaluateContext(snapshot());

    expect(summarize(assessment)).toEqual({
      level: "unknown",
      recommendedAction: "inspect",
      reasonCodes: ["missing_context_telemetry"],
      assessedAt: OBSERVED_AT,
    });
    expect(assessment.reasons[0]?.evidence).toBeUndefined();
  });

  it.each([NaN, Infinity, -Infinity, -0.5, -1])(
    "treats utilization %s as unknown",
    (utilization) => {
      expect(summarize(evaluateContext(snapshot({ utilization })))).toEqual({
        level: "unknown",
        recommendedAction: "inspect",
        reasonCodes: ["missing_context_telemetry"],
        assessedAt: OBSERVED_AT,
      });
    },
  );

  it.each([0, -1, NaN, Infinity, -Infinity])(
    "treats contextLimit %s as unknown",
    (contextLimit) => {
      expect(evaluateContext(snapshot({ usedTokens: 100, contextLimit })).level).toBe("unknown");
    },
  );

  it.each([NaN, -1, Infinity, -Infinity])(
    "treats usedTokens %s as unknown",
    (usedTokens) => {
      expect(evaluateContext(snapshot({ usedTokens, contextLimit: 1000 })).level).toBe("unknown");
    },
  );
});

describe("evaluateContext true zero", () => {
  it("treats usedTokens 0 with a valid limit as healthy, not missing", () => {
    const assessment = evaluateContext(snapshot({ usedTokens: 0, contextLimit: 200_000 }));

    expect(summarize(assessment)).toEqual({
      level: "healthy",
      recommendedAction: "continue",
      reasonCodes: ["within_normal_range"],
      assessedAt: OBSERVED_AT,
    });
    expect(assessment.reasons[0]?.evidence).toEqual({ utilization: 0 });
  });
});

describe("evaluateContext explicit utilization precedence", () => {
  it("shadows a low usedTokens/contextLimit ratio", () => {
    const assessment = evaluateContext(
      snapshot({ utilization: 0.9, usedTokens: 1, contextLimit: 1000 }),
    );

    expect(assessment.level).toBe("consider_compaction");
    expect(assessment.reasons[0]?.evidence).toEqual({ utilization: 0.9 });
  });

  it("shadows a high usedTokens/contextLimit ratio with an explicit zero", () => {
    expect(
      evaluateContext(snapshot({ utilization: 0, usedTokens: 900, contextLimit: 1000 })).level,
    ).toBe("healthy");
  });

  it("does not fall back to the token ratio when explicit utilization is invalid", () => {
    expect(
      evaluateContext(snapshot({ utilization: NaN, usedTokens: 900, contextLimit: 1000 })).level,
    ).toBe("unknown");
  });
});

describe("evaluateContext explicit session signals", () => {
  it("prioritizes taskCompleted over utilization", () => {
    const assessment = evaluateContext(snapshot({ utilization: 0.99, taskCompleted: true }));

    expect(summarize(assessment)).toEqual({
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasonCodes: ["task_completed"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("prioritizes objectiveChanged over utilization", () => {
    const assessment = evaluateContext(snapshot({ utilization: 0.99, objectiveChanged: true }));

    expect(summarize(assessment)).toEqual({
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasonCodes: ["objective_changed"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("prioritizes taskCompleted over objectiveChanged", () => {
    const assessment = evaluateContext(
      snapshot({ taskCompleted: true, objectiveChanged: true }),
    );

    expect(summarize(assessment)).toEqual({
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasonCodes: ["task_completed"],
      assessedAt: OBSERVED_AT,
    });
  });

  it("recommends a handoff for taskCompleted even without utilization telemetry", () => {
    const assessment = evaluateContext(snapshot({ taskCompleted: true }));

    expect(summarize(assessment)).toEqual({
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasonCodes: ["task_completed"],
      assessedAt: OBSERVED_AT,
    });
  });
});

describe("evaluateContext custom config", () => {
  const config = { attentionAt: 0.5, compactAt: 0.6 };

  it.each([
    { utilization: 0.4999, level: "healthy", action: "continue", reason: "within_normal_range" },
    { utilization: 0.5, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { utilization: 0.5999, level: "attention", action: "inspect", reason: "elevated_context_utilization" },
    { utilization: 0.6, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
    { utilization: 0.7, level: "consider_compaction", action: "compact", reason: "high_context_utilization" },
  ])("utilization $utilization moves to $level", ({ utilization, level, action, reason }) => {
    expect(summarize(evaluateContext(snapshot({ utilization }), config))).toEqual({
      level,
      recommendedAction: action,
      reasonCodes: [reason],
      assessedAt: OBSERVED_AT,
    });
  });
});

describe("evaluateContext determinism", () => {
  it("returns deep-equal assessments for identical inputs", () => {
    const input = snapshot({ usedTokens: 170_000, contextLimit: 200_000 });

    expect(evaluateContext(input)).toEqual(evaluateContext(input));
  });

  it("stamps assessedAt from observedAt instead of wall-clock time", () => {
    const ancientObservedAt = 1_234_567_890;

    expect(
      evaluateContext({ sessionId: "ses_unit", observedAt: ancientObservedAt, utilization: 0.5 })
        .assessedAt,
    ).toBe(ancientObservedAt);
  });
});

describe("evaluateContext reason details", () => {
  it("uses the truncating formatter below the attention threshold", () => {
    const assessment = evaluateContext(snapshot({ utilization: 0.6999 }));

    expect(assessment.level).toBe("healthy");
    expect(assessment.reasons[0]?.code).toBe("within_normal_range");
    expect(assessment.reasons[0]?.detail).toContain("69%");
    expect(assessment.reasons[0]?.detail).not.toContain("70%");
  });

  it("uses the truncating formatter at the attention threshold", () => {
    const assessment = evaluateContext(snapshot({ utilization: 0.7 }));

    expect(assessment.level).toBe("attention");
    expect(assessment.reasons[0]?.detail).toContain("70%");
  });

  it("uses the truncating formatter at the compaction threshold", () => {
    const assessment = evaluateContext(snapshot({ utilization: 0.85 }));

    expect(assessment.level).toBe("consider_compaction");
    expect(assessment.reasons[0]?.detail).toContain("85%");
  });
});
