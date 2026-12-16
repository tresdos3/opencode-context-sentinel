import type { ContextSnapshot, TelemetrySource } from "../../domain/context";
import { asFiniteNonNegative, asFinitePositive } from "./numeric";

export interface ContextUsageInput {
  sessionID: string;
  window: {
    measured?: number;
    limit?: number;
    compactionTrigger?: number;
  };
  compactionCount?: number;
  estimatedTotal?: number;
  prompt?: { source?: "live" | "estimated" };
  /** Monotonic sequence of the durable state the payload reflects (not mapped). */
  throughSeq?: number;
}

/**
 * Maps the allowlisted subset of OpenCode's contextUsage payload to a
 * ContextSnapshot. Only numeric aggregates and the prompt source are consumed;
 * prompt text, bucket items, and media details never enter the domain model
 * (ADR-006).
 */
export function mapContextUsage(
  input: ContextUsageInput,
  observedAt: number,
): ContextSnapshot {
  const contextLimit = asFinitePositive(input.window.limit);
  const measured = asFiniteNonNegative(input.window.measured);
  const estimated = asFiniteNonNegative(input.estimatedTotal);
  const usedTokens = measured ?? estimated;

  const source: TelemetrySource =
    usedTokens === undefined || contextLimit === undefined
      ? "unavailable"
      : input.prompt?.source === "estimated" || measured === undefined
        ? "estimated"
        : "measured";

  return {
    sessionId: input.sessionID,
    observedAt,
    usedTokens,
    contextLimit,
    source,
    compactionCount: asFiniteNonNegative(input.compactionCount),
    compactionTrigger: asFiniteNonNegative(input.window.compactionTrigger),
  };
}
