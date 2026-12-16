import type { ContextSnapshot, HealthAssessment } from "./context";
import { formatPercent } from "./percent";

export interface EvaluatorConfig {
  attentionAt: number;
  compactAt: number;
}

export const DEFAULT_EVALUATOR_CONFIG: EvaluatorConfig = {
  attentionAt: 0.70,
  compactAt: 0.85,
};

function isUsableUtilization(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0;
}

function isUsableTokenCount(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0;
}

function isUsableContextLimit(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

/**
 * Effective context utilization: an explicit value shadows the token ratio,
 * and unusable inputs yield undefined. Shared by the evaluator and the UI so
 * both always display the same number.
 */
export function resolveUtilization(snapshot: ContextSnapshot): number | undefined {
  const explicitUtilization = snapshot.utilization;
  if (explicitUtilization !== undefined) {
    return isUsableUtilization(explicitUtilization) ? explicitUtilization : undefined;
  }
  if (!isUsableTokenCount(snapshot.usedTokens) || !isUsableContextLimit(snapshot.contextLimit)) {
    return undefined;
  }
  const ratio = snapshot.usedTokens / snapshot.contextLimit;
  // A ratio whose percentage is not finite cannot be displayed or explained.
  return isUsableUtilization(ratio) && Number.isFinite(ratio * 100) ? ratio : undefined;
}

/**
 * Deterministic, explainable baseline rules.
 * This deliberately does not infer topic drift from raw text.
 */
export function evaluateContext(
  snapshot: ContextSnapshot,
  config: EvaluatorConfig = DEFAULT_EVALUATOR_CONFIG,
): HealthAssessment {
  const reasons: HealthAssessment["reasons"] = [];
  const utilization = resolveUtilization(snapshot);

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

  if (utilization === undefined) {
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
      detail: `Context utilization is ${formatPercent(utilization)}. Consider compacting before continuing.`,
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
      detail: `Context utilization is ${formatPercent(utilization)}. Keep an eye on further growth.`,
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
      detail: `Context utilization is ${formatPercent(utilization)}, below the attention threshold.`,
      evidence: { utilization },
    }],
    assessedAt: snapshot.observedAt,
  };
}
