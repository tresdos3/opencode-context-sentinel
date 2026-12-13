import { describe, expect, it } from "vitest";
import { evaluateContext } from "../../src/domain/evaluator";

describe("evaluateContext", () => {
  it("returns unknown when utilization is unavailable", () => {
    const result = evaluateContext({ sessionId: "s1", observedAt: 1 });
    expect(result.level).toBe("unknown");
  });

  it("returns healthy below the attention threshold", () => {
    const result = evaluateContext({
      sessionId: "s1", observedAt: 1, utilization: 0.4,
    });
    expect(result.level).toBe("healthy");
    expect(result.recommendedAction).toBe("continue");
  });

  it("recommends inspection at the attention threshold", () => {
    const result = evaluateContext({
      sessionId: "s1", observedAt: 1, utilization: 0.75,
    });
    expect(result.level).toBe("attention");
  });

  it("recommends compaction at the compact threshold", () => {
    const result = evaluateContext({
      sessionId: "s1", observedAt: 1, utilization: 0.9,
    });
    expect(result.level).toBe("consider_compaction");
    expect(result.recommendedAction).toBe("compact");
  });

  it("recommends a handoff when the task is complete", () => {
    const result = evaluateContext({
      sessionId: "s1", observedAt: 1, taskCompleted: true,
    });
    expect(result.level).toBe("consider_new_session");
    expect(result.recommendedAction).toBe("prepare_handoff");
  });
});
