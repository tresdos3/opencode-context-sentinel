import type { ContextSnapshot, TelemetrySource } from "../../domain/context";
import { asFinitePositive } from "./numeric";
import { sumTokenUsage, type TokenUsageLike } from "./token-usage";

export interface SessionFallbackInput {
  sessionID: string;
  tokens?: TokenUsageLike;
  contextLimit?: number;
}

/**
 * Fallback estimate from a session's aggregate token usage against the
 * default model's context window.
 *
 * Reuses the per-message sum semantics: finite non-negative token fields are
 * added, and a usage object with no usable field is unavailable rather than
 * zero. The source is `fallback` only when both used tokens and a valid
 * context limit exist; otherwise `unavailable`.
 */
export function mapSessionFallback(
  input: SessionFallbackInput,
  observedAt: number,
): ContextSnapshot {
  const usedTokens = input.tokens === undefined ? undefined : sumTokenUsage(input.tokens);
  const contextLimit = asFinitePositive(input.contextLimit);

  const source: TelemetrySource =
    usedTokens !== undefined && contextLimit !== undefined ? "fallback" : "unavailable";

  return {
    sessionId: input.sessionID,
    observedAt,
    usedTokens,
    contextLimit,
    source,
  };
}
