import type { ContextUsageInput } from "../../src/adapters/opencode/context-usage";

/**
 * Synthetic rich telemetry fixtures.
 *
 * The canary values are composed at runtime so this committed fixture file does
 * not contain any forbidden key/value fragment literally. The point is to prove
 * that the allowlist adapters discard them once they enter memory.
 */
export const RICH_SESSION_ID = "ses_rich_fixture";
export const RICH_OBSERVED_AT = 1_700_000_000_000;

function join(...parts: string[]): string {
  return parts.join("");
}

export const CANARY = {
  systemText: join("SE", "CRET-SYSTEM-PROMPT"),
  toolText: join("SE", "CRET-TOOL-TEXT"),
  toolName: join("SE", "CRET-TOOL-NAME"),
  bucketId: join("SE", "CRET-BUCKET-ID"),
  bucketLabel: join("SE", "CRET-BUCKET-LABEL"),
  refName: join("SE", "CRET-REF-NAME"),
  messageId: join("m", "sg_", "rich"),
  partId: join("p", "rt_", "rich"),
  mime: join("im", "age/", "x-rich"),
  stepLabel: join("SE", "CRET-STEP-LABEL"),
  promptText: join("SE", "CRET-PROMPT-TEXT"),
  compactionText: join("SE", "CRET-COMPACTION-TEXT"),
  compactionNative: join("SE", "CRET-COMPACTION-NATIVE"),
  compactionError: join("SE", "CRET-COMPACTION-ERROR"),
  inputId: join("SE", "CRET-INPUT-ID"),
  model: join("SE", "CRET-MODEL"),
  eventText: join("SE", "CRET-EVENT-TEXT"),
  eventError: join("SE", "CRET-EVENT-ERROR"),
  cost: 4242.42,
} as const;

/** Runtime fragments that must never appear in stored state. */
export const CANARY_MARKERS: readonly string[] = [
  join("SE", "CRET"),
  join("m", "sg_"),
  join("p", "rt_"),
  join("im", "age/"),
];

/** Rich contextUsage payload: valid aggregates surrounded by private fields. */
export function richContextUsagePayload(
  sessionID: string = RICH_SESSION_ID,
): ContextUsageInput {
  const payload = {
    sessionID,
    throughSeq: 77,
    compactionCount: 2,
    estimatedTotal: 999_999,
    compacted: { count: 2, text: CANARY.compactionText },
    window: {
      measured: 120_000,
      limit: 200_000,
      compactionTrigger: 170_000,
      reserve: 4_096,
      lastOutput: 123,
      lastReasoning: 45,
      model: { providerID: CANARY.model, id: CANARY.model },
    },
    cache: { last: 1, session: 2, misses: 3 },
    media: {
      count: 2,
      bytes: 2_048,
      dims: [{ width: 1, height: 1, mime: CANARY.mime }],
    },
    prompt: {
      source: "live",
      system: [{ text: CANARY.systemText }],
      tools: [{ name: CANARY.toolName, text: CANARY.toolText }],
    },
    buckets: [
      {
        id: CANARY.bucketId,
        items: [
          {
            id: CANARY.bucketId,
            label: CANARY.bucketLabel,
            tokens: 42,
            chars: 100,
            ref: {
              messageID: CANARY.messageId,
              partID: CANARY.partId,
              name: CANARY.refName,
              toolName: CANARY.toolName,
            },
            inTok: 1,
            outTok: 2,
          },
        ],
      },
    ],
    steps: [{ label: CANARY.stepLabel, tokens: 7 }],
    text: CANARY.promptText,
  };
  return payload as unknown as ContextUsageInput;
}

/** Rich session.usage.updated event with cost and private payload fields. */
export function richUsageEvent(sessionID: string = RICH_SESSION_ID) {
  return {
    type: "session.usage.updated",
    created: RICH_OBSERVED_AT,
    durable: { seq: 12, text: CANARY.eventText },
    data: {
      sessionID,
      cost: CANARY.cost,
      tokens: {
        input: 100,
        output: 20,
        reasoning: 5,
        cache: { read: 30, write: 10 },
      },
      text: CANARY.eventText,
      model: CANARY.model,
      error: { message: CANARY.eventError, inputID: CANARY.inputId },
    },
    prompt: { system: [{ text: CANARY.systemText }] },
    media: { dims: [{ mime: CANARY.mime }] },
  };
}

export type RichCompactionType =
  | "session.compaction.started"
  | "session.compaction.ended"
  | "session.compaction.failed";

/** Rich compaction event with text, native, error, inputID, model, and cost. */
export function richCompactionEvent(
  type: RichCompactionType,
  seq: number,
  sessionID: string = RICH_SESSION_ID,
) {
  return {
    type,
    created: RICH_OBSERVED_AT,
    durable: { seq },
    data: {
      sessionID,
      text: CANARY.compactionText,
      native: { transcript: CANARY.compactionNative },
      error: { message: CANARY.compactionError, stack: CANARY.compactionError },
      inputID: CANARY.inputId,
      model: CANARY.model,
      cost: CANARY.cost,
    },
  };
}
