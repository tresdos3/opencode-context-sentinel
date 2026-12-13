import type { ContextSnapshot, HealthAssessment } from "./context";

export interface EvaluatorConfig {
  attentionAt: number;
  compactAt: number;
}

export const DEFAULT_EVALUATOR_CONFIG: EvaluatorConfig = {
  attentionAt: 0.70,
  compactAt: 0.85,
};

/**
 * Deterministic, explainable baseline rules.
 * This deliberately does not infer topic drift from raw text.
 */
export function evaluateContext(
  snapshot: ContextSnapshot,
  config: EvaluatorConfig = DEFAULT_EVALUATOR_CONFIG,
): HealthAssessment {
  const reasons: HealthAssessment["reasons"] = [];
  const utilization =
    snapshot.utilization ??
    (snapshot.usedTokens !== undefined &&
    snapshot.contextLimit !== undefined &&
    snapshot.contextLimit > 0
      ? snapshot.usedTokens / snapshot.contextLimit
      : undefined);

  if (snapshot.taskCompleted) {
    reasons.push({
      code: "task_completed",
      title: "Task marked complete",
      detail: "The current task is marked complete. A fresh session may be useful for a separate objective.",
    });
    return {
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasons,
      assessedAt: snapshot.observedAt,
    };
  }

  if (snapshot.objectiveChanged) {
    reasons.push({
      code: "objective_changed",
      title: "Objective changed",
      detail: "The session objective was marked as changed. Consider separating unrelated work.",
    });
    return {
      level: "consider_new_session",
      recommendedAction: "prepare_handoff",
      reasons,
      assessedAt: snapshot.observedAt,
    };
  }

  if (utilization === undefined || !Number.isFinite(utilization)) {
    return {
      level: "unknown",
      recommendedAction: "inspect",
      reasons: [{
        code: "missing_context_telemetry",
        title: "Context usage unavailable",
        detail: "OpenCode did not provide enough context-window telemetry to assess utilization.",
      }],
      assessedAt: snapshot.observedAt,
    };
  }

  if (utilization >= config.compactAt) {
    reasons.push({
      code: "high_context_utilization",
      title: "High context utilization",
      detail: `Context utilization is ${(utilization * 100).toFixed(0)}%. Consider compacting before continuing.`,
      evidence: { utilization },
    });
    return {
      level: "consider_compaction",
      recommendedAction: "compact",
      reasons,
      assessedAt: snapshot.observedAt,
    };
  }

  if (utilization >= config.attentionAt) {
    reasons.push({
      code: "elevated_context_utilization",
      title: "Elevated context utilization",
      detail: `Context utilization is ${(utilization * 100).toFixed(0)}%. Keep an eye on further growth.`,
      evidence: { utilization },
    });
    return {
      level: "attention",
      recommendedAction: "inspect",
      reasons,
      assessedAt: snapshot.observedAt,
    };
  }

  return {
    level: "healthy",
    recommendedAction: "continue",
    reasons: [{
      code: "within_normal_range",
      title: "No context warning",
      detail: `Context utilization is ${(utilization * 100).toFixed(0)}%, below the attention threshold.`,
      evidence: { utilization },
    }],
    assessedAt: snapshot.observedAt,
  };
}
