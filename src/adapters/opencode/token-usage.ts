import type { ContextSnapshot, TelemetrySource } from "../../domain/context";
import { asFiniteNonNegative, asFinitePositive } from "./numeric";

export interface TokenUsageLike {
  input?: number;
  output?: number;
  reasoning?: number;
  cache?: { read?: number; write?: number };
}

export interface TokenUsageInput {
  sessionID: string;
  messages: readonly TokenUsageLike[];
  contextLimit?: number;
}

/**
 * Sums the finite non-negative token fields of one usage object
 * (`input + output + reasoning + cache.read + cache.write`).
 * Returns undefined when no field is usable or the sum overflows to a
 * non-finite number, so missing/overflowing data is never coerced to a zero
 * contribution. Explicit zeros count as valid data.
 */
export function sumTokenUsage(tokens: TokenUsageLike): number | undefined {
  let total = 0;
  let hasValidField = false;
  const add = (value: number | undefined): void => {
    const valid = asFiniteNonNegative(value);
    if (valid !== undefined) {
      total += valid;
      hasValidField = true;
    }
  };

  add(tokens.input);
  add(tokens.output);
  add(tokens.reasoning);
  add(tokens.cache?.read);
  add(tokens.cache?.write);

  return hasValidField && Number.isFinite(total) ? total : undefined;
}

/**
 * Fallback adapter based on per-message TokenUsage totals, mirroring the SDK's
 * `total = input + output + reasoning + cache.read + cache.write`.
 *
 * Messages without any usable token field are excluded; with no contributing
 * message the usage is unavailable rather than zero.
 *
 * The sum can overcount cached tokens (cache reads are added on top of input),
 * so treat usedTokens as an upper-bound estimate rather than an exact figure.
 */
export function mapTokenUsage(
  input: TokenUsageInput,
  observedAt: number,
): ContextSnapshot {
  const summed = input.messages.reduce<number | undefined>((sum, message) => {
    const total = sumTokenUsage(message);
    return total === undefined ? sum : (sum ?? 0) + total;
  }, undefined);
  // Each message sum is finite, but the cross-message total can overflow to
  // Infinity; an infinite upper bound is unusable, not a real estimate.
  const usedTokens = summed !== undefined && Number.isFinite(summed) ? summed : undefined;
  const contextLimit = asFinitePositive(input.contextLimit);

  const source: TelemetrySource =
    usedTokens !== undefined && contextLimit !== undefined
      ? "fallback"
      : "unavailable";

  return {
    sessionId: input.sessionID,
    observedAt,
    usedTokens,
    contextLimit,
    source,
  };
}
