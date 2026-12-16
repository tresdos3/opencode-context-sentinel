/**
 * Normalized, SDK-free telemetry events.
 *
 * Only allowlisted aggregates are represented: a session identifier, token
 * counts, a durable sequence number, and the event creation time. Payload
 * text, labels, refs, models, errors, and costs never enter the domain.
 */
export interface TelemetryTokens {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export type TelemetryEvent =
  | {
      kind: "usage";
      sessionId: string;
      tokens: TelemetryTokens;
      createdAt: number;
    }
  | { kind: "compaction_started"; sessionId: string; seq?: number }
  | { kind: "compaction_ended"; sessionId: string; seq?: number }
  | { kind: "compaction_failed"; sessionId: string; seq?: number }
  | { kind: "idle"; sessionId: string }
  | { kind: "deleted"; sessionId: string };
