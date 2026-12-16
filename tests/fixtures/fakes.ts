import type { ContextUsageInput } from "../../src/adapters/opencode/context-usage";
import type {
  ContextUsagePort,
  ModelInfoLike,
  ModelPort,
  SessionInfoLike,
  SessionPort,
} from "../../src/application/context-telemetry";

export type ContextUsageCall = Parameters<ContextUsagePort["contextUsage"]>[0];
export type SessionGetCall = Parameters<SessionPort["get"]>[0];
export type ModelDefaultCall = Parameters<ModelPort["default"]>[0];

export interface UsagePortHarness {
  port: ContextUsagePort;
  calls: ContextUsageCall[];
}

/** Structural usage fake. Records the exact input objects the application passes. */
export function createUsagePort(
  resolve: (input: ContextUsageCall) => Promise<ContextUsageInput>,
): UsagePortHarness {
  const calls: ContextUsageCall[] = [];
  return {
    calls,
    port: {
      contextUsage(input) {
        calls.push({ ...input });
        return resolve(input);
      },
    },
  };
}

export interface SessionPortHarness {
  port: SessionPort;
  calls: SessionGetCall[];
}

export function createSessionPort(
  resolve: (input: SessionGetCall) => Promise<SessionInfoLike>,
): SessionPortHarness {
  const calls: SessionGetCall[] = [];
  return {
    calls,
    port: {
      get(input) {
        calls.push({ ...input });
        return resolve(input);
      },
    },
  };
}

export interface ModelPortHarness {
  port: ModelPort;
  calls: ModelDefaultCall[];
}

export function createModelPort(
  resolve: (input: ModelDefaultCall) => Promise<{ data?: ModelInfoLike | null }>,
): ModelPortHarness {
  const calls: ModelDefaultCall[] = [];
  return {
    calls,
    port: {
      default(input) {
        calls.push(input);
        return resolve(input);
      },
    },
  };
}
