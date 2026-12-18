import { describe, expect, it } from "vitest";
import {
  HANDOFF_CONTINUATION_MAX_ATTEMPTS,
  HANDOFF_CONTINUATION_MESSAGES,
  HANDOFF_NEW_SESSION_TITLE,
  INITIAL_HANDOFF_CONTINUATION_STATE,
  classifyHandoffError,
  createHandoffContinuation,
  failSessionCreate,
  failSummaryQueue,
  isAmbiguousHandoffError,
  isHandoffConflict,
  reduceHandoffContinuation,
  settleSessionCreated,
  settleSummaryQueued,
  type HandoffContinuationEffect,
  type HandoffContinuationEvent,
  type HandoffContinuationOptions,
  type HandoffContinuationPhase,
  type HandoffContinuationState,
} from "../../src/application/handoff-continuation";

const INITIAL = INITIAL_HANDOFF_CONTINUATION_STATE;
const DIRECTORY = "/work/project";
const SOURCE_SESSION = "ses_source";
const NEW_SESSION = "ses_new";
const SUMMARY_MESSAGE = "msg_summary";

// Deliberately keeps leading/trailing whitespace and multi-byte characters.
// Escapes keep this file ASCII while the runtime value is not.
const SUMMARY =
  "  Objective: continue the handoff.\n\nUnicode: caf\u00e9 \u4e16\u754c \ud83d\ude80\nTrailing spaces:   \n";

const EMPTY_CREATE_EVENT: HandoffContinuationEvent = {
  type: "createSucceeded",
  sessionID: "",
  directory: undefined,
  parentID: undefined,
};

const EMPTY_PROMPT_EVENT: HandoffContinuationEvent = {
  type: "promptSucceeded",
  sessionID: "",
  messageID: "",
  text: "",
};

type StartEvent = Extract<HandoffContinuationEvent, { type: "start" }>;
type StartOverrides = Omit<Partial<StartEvent>, "type">;
type PromptSucceeded = Extract<
  HandoffContinuationEvent,
  { type: "promptSucceeded" }
>;
type PromptOverrides = Omit<Partial<PromptSucceeded>, "type">;

function start(overrides: StartOverrides = {}): HandoffContinuationEvent {
  return {
    type: "start",
    summary: SUMMARY,
    directory: DIRECTORY,
    sourceSessionID: SOURCE_SESSION,
    sessionID: NEW_SESSION,
    messageID: SUMMARY_MESSAGE,
    ...overrides,
  };
}

function reduce(
  state: HandoffContinuationState,
  event: HandoffContinuationEvent,
  options?: HandoffContinuationOptions,
) {
  return reduceHandoffContinuation(state, event, options);
}

function reviewed(): HandoffContinuationState {
  return reduce(INITIAL, start()).state;
}

function creating(): HandoffContinuationState {
  return reduce(reviewed(), { type: "confirm" }).state;
}

function queuing(): HandoffContinuationState {
  return reduce(creating(), {
    type: "createSucceeded",
    sessionID: NEW_SESSION,
    directory: DIRECTORY,
  }).state;
}

function navigating(): HandoffContinuationState {
  return reduce(queuing(), {
    type: "promptSucceeded",
    sessionID: NEW_SESSION,
    messageID: SUMMARY_MESSAGE,
    text: SUMMARY,
  }).state;
}

function namedError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

describe("start", () => {
  it("emits nothing before the start event", () => {
    expect(reduce(INITIAL, { type: "confirm" })).toStrictEqual({
      state: INITIAL,
      effects: [],
    });
    expect(
      reduce(INITIAL, {
        type: "promptSucceeded",
        sessionID: NEW_SESSION,
        messageID: SUMMARY_MESSAGE,
        text: SUMMARY,
      }),
    ).toStrictEqual({ state: INITIAL, effects: [] });
  });

  it("stores the exact summary and pins the ids", () => {
    const result = reduce(INITIAL, start());

    expect(result.effects).toStrictEqual([]);
    expect(result.state.phase).toBe("review");
    expect(result.state.summary).toBe(SUMMARY);
    expect(result.state.directory).toBe(DIRECTORY);
    expect(result.state.sourceSessionID).toBe(SOURCE_SESSION);
    expect(result.state.sessionID).toBe(NEW_SESSION);
    expect(result.state.messageID).toBe(SUMMARY_MESSAGE);
  });

  it("trims the directory and ids but never the summary", () => {
    const result = reduce(
      INITIAL,
      start({
        directory: `  ${DIRECTORY}  `,
        sourceSessionID: `  ${SOURCE_SESSION}  `,
        sessionID: `  ${NEW_SESSION}  `,
        messageID: `  ${SUMMARY_MESSAGE}  `,
      }),
    );

    expect(result.state.phase).toBe("review");
    expect(result.state.directory).toBe(DIRECTORY);
    expect(result.state.sourceSessionID).toBe(SOURCE_SESSION);
    expect(result.state.sessionID).toBe(NEW_SESSION);
    expect(result.state.messageID).toBe(SUMMARY_MESSAGE);
    expect(result.state.summary).toBe(SUMMARY);
  });

  it.each(["", "   ", "\n\t "])("rejects the blank summary %j", (summary) => {
    const result = reduce(INITIAL, start({ summary }));

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("invalid_summary");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.invalidSummary,
      },
    ]);
  });

  it("enforces maxChars on the untrimmed summary", () => {
    const exactly = "x".repeat(10);

    expect(
      reduce(INITIAL, start({ summary: exactly }), { maxChars: 10 }).state.phase,
    ).toBe("review");

    const over = reduce(INITIAL, start({ summary: `${exactly}x` }), {
      maxChars: 10,
    });
    expect(over.state.phase).toBe("failed");
    expect(over.state.failure?.code).toBe("invalid_summary");
  });

  const missingCases: Array<[string, StartOverrides]> = [
    ["directory", { directory: "   " }],
    ["source session id", { sourceSessionID: "" }],
    ["blank source session id", { sourceSessionID: "   " }],
    ["session id", { sessionID: "" }],
    ["message id", { messageID: "" }],
  ];

  it.each(missingCases)("fails when the %s is missing", (_label, overrides) => {
    const result = reduce(INITIAL, start(overrides));

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("directory_unavailable");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.directoryUnavailable,
      },
    ]);
  });

  it.each([
    ["the source session id", { sessionID: SOURCE_SESSION }],
    ["a padded source session id", { sessionID: `  ${SOURCE_SESSION}  ` }],
  ])("fails unexpected_session for %s", (_label, overrides) => {
    const result = reduce(INITIAL, start(overrides));

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("unexpected_session");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.unexpectedSession,
      },
    ]);
  });

  it("is ignored outside idle", () => {
    const state = reviewed();

    expect(reduce(state, start({ summary: "other" }))).toStrictEqual({
      state,
      effects: [],
    });
  });
});

describe("back", () => {
  it("returns from review to the initial state", () => {
    expect(reduce(reviewed(), { type: "back" })).toStrictEqual({
      state: INITIAL,
      effects: [],
    });
  });

  it("is ignored outside review", () => {
    expect(reduce(INITIAL, { type: "back" })).toStrictEqual({
      state: INITIAL,
      effects: [],
    });

    for (const state of [creating(), queuing(), navigating()]) {
      expect(reduce(state, { type: "back" })).toStrictEqual({
        state,
        effects: [],
      });
    }
  });
});

describe("confirm", () => {
  it("emits exactly one create with the pinned ids", () => {
    const result = reduce(reviewed(), { type: "confirm" });

    expect(result.effects).toStrictEqual([
      {
        type: "createSession",
        sessionID: NEW_SESSION,
        title: HANDOFF_NEW_SESSION_TITLE,
        directory: DIRECTORY,
      },
    ]);
    expect(result.state.phase).toBe("creating");
    expect(result.state.createAttempts).toBe(1);
    expect(result.state.createRequested).toBe(true);
  });

  it("ignores a second confirm while creating", () => {
    const state = creating();

    expect(reduce(state, { type: "confirm" })).toStrictEqual({
      state,
      effects: [],
    });
  });

  it("uses the configured title and falls back for a blank one", () => {
    const custom = reduce(reviewed(), { type: "confirm" }, { title: "  Custom  " });
    expect(custom.effects[0]).toMatchObject({
      type: "createSession",
      title: "Custom",
    });

    const blank = reduce(reviewed(), { type: "confirm" }, { title: "   " });
    expect(blank.effects[0]).toMatchObject({
      type: "createSession",
      title: HANDOFF_NEW_SESSION_TITLE,
    });
  });

  it("is ignored in idle", () => {
    expect(reduce(INITIAL, { type: "confirm" })).toStrictEqual({
      state: INITIAL,
      effects: [],
    });
  });
});

describe("create settlement", () => {
  it("queues the frozen summary with the pinned message id", () => {
    const result = reduce(creating(), {
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory: DIRECTORY,
    });

    expect(result.effects).toStrictEqual([
      {
        type: "queueSummary",
        sessionID: NEW_SESSION,
        messageID: SUMMARY_MESSAGE,
        text: SUMMARY,
      },
    ]);
    expect(result.state.phase).toBe("queuing");
    expect(result.state.createdSessionID).toBe(NEW_SESSION);
    expect(result.state.promptAttempts).toBe(1);
    expect(result.state.promptRequested).toBe(true);
  });

  it("accepts parentID null and still queues", () => {
    const event = {
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory: DIRECTORY,
      parentID: null,
    } as unknown as HandoffContinuationEvent;

    const result = reduce(creating(), event);

    expect(result.state.phase).toBe("queuing");
    expect(result.effects).toStrictEqual([
      {
        type: "queueSummary",
        sessionID: NEW_SESSION,
        messageID: SUMMARY_MESSAGE,
        text: SUMMARY,
      },
    ]);
  });

  it("fails unexpected_parent for a defined parent and queues nothing", () => {
    const result = reduce(creating(), {
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory: DIRECTORY,
      parentID: "ses_parent",
    });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("unexpected_parent");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.unexpectedParent,
      },
    ]);
    expect(result.effects.some((effect) => effect.type === "queueSummary")).toBe(
      false,
    );
  });

  it.each([
    ["a different session", "ses_other"],
    ["the source session", SOURCE_SESSION],
    ["an empty session id", ""],
  ])("fails unexpected_session for %s and queues nothing", (_label, sessionID) => {
    const result = reduce(creating(), {
      type: "createSucceeded",
      sessionID,
      directory: DIRECTORY,
    });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("unexpected_session");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.unexpectedSession,
      },
    ]);
    expect(result.effects.some((effect) => effect.type === "queueSummary")).toBe(
      false,
    );
  });

  it.each([
    ["an omitted directory", undefined],
    ["a non-string directory", 42],
    ["a different directory", "/other/project"],
  ])("fails directory_mismatch for %s and queues nothing", (_label, directory) => {
    const event = {
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory,
    } as unknown as HandoffContinuationEvent;

    const result = reduce(creating(), event);

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("directory_mismatch");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.directoryMismatch,
      },
    ]);
    expect(result.effects.some((effect) => effect.type === "queueSummary")).toBe(
      false,
    );
  });

  it("fails create_failed on createFailed and keeps the detail", () => {
    const result = reduce(creating(), { type: "createFailed", detail: "boom" });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure).toStrictEqual({
      code: "create_failed",
      detail: "boom",
    });
  });

  it("ignores create settlement outside creating", () => {
    const state = reviewed();

    expect(
      reduce(state, {
        type: "createSucceeded",
        sessionID: NEW_SESSION,
        directory: DIRECTORY,
      }),
    ).toStrictEqual({ state, effects: [] });
  });
});

describe("prompt settlement", () => {
  const accepted: PromptSucceeded = {
    type: "promptSucceeded",
    sessionID: NEW_SESSION,
    messageID: SUMMARY_MESSAGE,
    text: SUMMARY,
  };

  it("navigates to the created session when the payload matches", () => {
    const result = reduce(queuing(), accepted);

    expect(result.state.phase).toBe("navigating");
    expect(result.state.navigateAttempts).toBe(1);
    expect(result.effects).toStrictEqual([
      { type: "navigate", sessionID: NEW_SESSION },
    ]);
  });

  const mismatches: Array<[string, PromptOverrides]> = [
    ["session", { sessionID: "ses_other" }],
    ["message", { messageID: "msg_other" }],
    ["text", { text: `${SUMMARY} ` }],
  ];

  it.each(mismatches)("fails payload_mismatch on a %s mismatch", (_label, overrides) => {
    const result = reduce(queuing(), { ...accepted, ...overrides });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure?.code).toBe("payload_mismatch");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.payloadMismatch,
      },
    ]);
  });

  it("fails session_missing when the created session disappeared", () => {
    const result = reduce(queuing(), {
      type: "promptFailed",
      sessionMissing: true,
      detail: "gone",
    });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure).toStrictEqual({
      code: "session_missing",
      detail: "gone",
    });
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.sessionMissing,
      },
    ]);
  });

  it("fails prompt_failed for an ordinary prompt failure", () => {
    const result = reduce(queuing(), {
      type: "promptFailed",
      detail: "boom",
    });

    expect(result.state.phase).toBe("failed");
    expect(result.state.failure).toStrictEqual({
      code: "prompt_failed",
      detail: "boom",
    });
  });

  it("ignores prompt settlement outside queuing", () => {
    const state = navigating();

    expect(reduce(state, accepted)).toStrictEqual({ state, effects: [] });
  });
});

describe("create retry", () => {
  it("retries with the same pinned session id and counts attempts", () => {
    const unknown = reduce(creating(), { type: "createUnknown" });

    expect(unknown.state.phase).toBe("createUnknown");
    expect(unknown.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.createUnknown,
      },
    ]);

    const retried = reduce(unknown.state, { type: "retryCreate" });

    expect(retried.state.phase).toBe("creating");
    expect(retried.state.createAttempts).toBe(2);
    expect(retried.state.sessionID).toBe(NEW_SESSION);
    expect(retried.effects).toStrictEqual([
      {
        type: "createSession",
        sessionID: NEW_SESSION,
        title: HANDOFF_NEW_SESSION_TITLE,
        directory: DIRECTORY,
      },
    ]);
  });

  it("refuses to retry at the cap and stays in createUnknown", () => {
    let state = creating();
    for (
      let attempt = 1;
      attempt < HANDOFF_CONTINUATION_MAX_ATTEMPTS;
      attempt += 1
    ) {
      state = reduce(state, { type: "createUnknown" }).state;
      state = reduce(state, { type: "retryCreate" }).state;
    }
    state = reduce(state, { type: "createUnknown" }).state;
    expect(state.createAttempts).toBe(HANDOFF_CONTINUATION_MAX_ATTEMPTS);

    const refused = reduce(state, { type: "retryCreate" });

    expect(refused.state).toStrictEqual(state);
    expect(refused.state.phase).toBe("createUnknown");
    expect(refused.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.retryLimit,
      },
    ]);
    expect(refused.effects.some((effect) => effect.type === "createSession")).toBe(
      false,
    );
  });

  it("honors a custom maxAttempts", () => {
    const unknown = reduce(creating(), { type: "createUnknown" }).state;

    const refused = reduce(unknown, { type: "retryCreate" }, { maxAttempts: 1 });

    expect(refused.state.phase).toBe("createUnknown");
    expect(refused.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.retryLimit,
      },
    ]);
  });

  it("can be abandoned", () => {
    const unknown = reduce(creating(), { type: "createUnknown" }).state;

    const abandoned = reduce(unknown, { type: "abandon" });

    expect(abandoned.state.phase).toBe("abandoned");
    expect(abandoned.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.abandoned,
      },
    ]);
  });
});

describe("queue retry", () => {
  it("retries with the same message id and exact text", () => {
    const unknown = reduce(queuing(), { type: "promptUnknown" });
    expect(unknown.state.phase).toBe("queueUnknown");

    const retried = reduce(unknown.state, { type: "retryPrompt" });

    expect(retried.state.phase).toBe("queuing");
    expect(retried.state.promptAttempts).toBe(2);
    expect(retried.effects).toStrictEqual([
      {
        type: "queueSummary",
        sessionID: NEW_SESSION,
        messageID: SUMMARY_MESSAGE,
        text: SUMMARY,
      },
    ]);
  });

  it("refuses to retry at the cap", () => {
    // promptAttempts starts at 1 after the accepted create; two retries reach 3.
    let state = queuing();
    for (
      let attempt = 1;
      attempt < HANDOFF_CONTINUATION_MAX_ATTEMPTS;
      attempt += 1
    ) {
      state = reduce(state, { type: "promptUnknown" }).state;
      state = reduce(state, { type: "retryPrompt" }).state;
    }
    state = reduce(state, { type: "promptUnknown" }).state;

    const refused = reduce(state, { type: "retryPrompt" });

    expect(refused.state.phase).toBe("queueUnknown");
    expect(refused.state.promptAttempts).toBe(HANDOFF_CONTINUATION_MAX_ATTEMPTS);
    expect(refused.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.retryLimit,
      },
    ]);
  });
});

describe("navigate", () => {
  it("retries with only a navigate effect", () => {
    const failed = reduce(navigating(), { type: "navigateFailed" });

    expect(failed.state.phase).toBe("navigateFailed");
    expect(failed.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.navigateFailed,
      },
    ]);

    const retried = reduce(failed.state, { type: "retryNavigate" });

    expect(retried.state.phase).toBe("navigating");
    expect(retried.state.navigateAttempts).toBe(2);
    expect(retried.effects).toStrictEqual([
      { type: "navigate", sessionID: NEW_SESSION },
    ]);
  });

  it("refuses to retry at the cap", () => {
    let state = navigating();
    for (
      let attempt = 1;
      attempt < HANDOFF_CONTINUATION_MAX_ATTEMPTS;
      attempt += 1
    ) {
      state = reduce(state, { type: "navigateFailed" }).state;
      state = reduce(state, { type: "retryNavigate" }).state;
    }
    state = reduce(state, { type: "navigateFailed" }).state;

    const refused = reduce(state, { type: "retryNavigate" });

    expect(refused.state.phase).toBe("navigateFailed");
    expect(refused.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.retryLimit,
      },
    ]);
  });

  it("succeeds with a notice and a close", () => {
    const result = reduce(navigating(), { type: "navigateSucceeded" });

    expect(result.state.phase).toBe("succeeded");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "success",
        message: HANDOFF_CONTINUATION_MESSAGES.success,
      },
      { type: "close" },
    ]);
  });

  it("absorbs every event in a terminal phase", () => {
    const terminals = [
      reduce(navigating(), { type: "navigateSucceeded" }).state,
      reduce(creating(), { type: "createFailed" }).state,
      reduce(reviewed(), { type: "abandon" }).state,
    ];
    const events: HandoffContinuationEvent[] = [
      {
        type: "start",
        summary: "x",
        directory: DIRECTORY,
        sourceSessionID: SOURCE_SESSION,
        sessionID: "s",
        messageID: "m",
      },
      { type: "confirm" },
      { type: "retryCreate" },
      { type: "retryPrompt" },
      { type: "retryNavigate" },
      { type: "navigateFailed" },
      { type: "abandon" },
    ];

    for (const terminal of terminals) {
      for (const event of events) {
        expect(reduce(terminal, event)).toStrictEqual({
          state: terminal,
          effects: [],
        });
      }
    }
  });

  it("ignores unknown events", () => {
    const state = reviewed();

    expect(
      reduce(state, { type: "mystery" } as unknown as HandoffContinuationEvent),
    ).toStrictEqual({ state, effects: [] });
  });
});

describe("abandon", () => {
  const inFlight: Array<[HandoffContinuationPhase, HandoffContinuationState]> = [
    ["creating", creating()],
    ["queuing", queuing()],
    ["navigating", navigating()],
  ];

  it.each(inFlight)("is refused while %s", (phase, state) => {
    const result = reduce(state, { type: "abandon" });

    expect(result.state).toStrictEqual(state);
    expect(result.state.phase).toBe(phase);
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.blocked,
      },
    ]);
  });

  const retryable: Array<[HandoffContinuationPhase, HandoffContinuationState]> = [
    ["review", reviewed()],
    ["createUnknown", reduce(creating(), { type: "createUnknown" }).state],
    ["queueUnknown", reduce(queuing(), { type: "promptUnknown" }).state],
    ["navigateFailed", reduce(navigating(), { type: "navigateFailed" }).state],
  ];

  it.each(retryable)("abandons from %s", (_phase, state) => {
    const result = reduce(state, { type: "abandon" });

    expect(result.state.phase).toBe("abandoned");
    expect(result.effects).toStrictEqual([
      {
        type: "notice",
        tone: "warning",
        message: HANDOFF_CONTINUATION_MESSAGES.abandoned,
      },
    ]);
  });

  it("does nothing in idle", () => {
    expect(reduce(INITIAL, { type: "abandon" })).toStrictEqual({
      state: INITIAL,
      effects: [],
    });
  });
});

describe("classifyHandoffError", () => {
  const statusCases: Array<[number, string]> = [
    [408, "ambiguous"],
    [429, "ambiguous"],
    [500, "ambiguous"],
    [503, "ambiguous"],
    [409, "conflict"],
    [404, "not_found"],
    [400, "invalid"],
    [422, "invalid"],
    [401, "unauthorized"],
    [403, "unauthorized"],
  ];

  it.each(statusCases)("classifies status %i as %s", (status, kind) => {
    const result = classifyHandoffError({ status });

    expect(result.kind).toBe(kind);
    expect(result.status).toBe(status);
  });

  it("prefers a numeric statusCode over a non-numeric status", () => {
    const result = classifyHandoffError({ status: "oops", statusCode: 503 });

    expect(result.kind).toBe("ambiguous");
    expect(result.status).toBe(503);
  });

  it("reads statusCode and ignores a non-numeric status", () => {
    expect(classifyHandoffError({ statusCode: 503 }).kind).toBe("ambiguous");
    expect(classifyHandoffError({ statusCode: 404 }).kind).toBe("not_found");
    expect(classifyHandoffError({ status: "503" }).kind).toBe("unknown");
  });

  it.each([
    ["TimeoutError", namedError("TimeoutError")],
    ["AbortError", namedError("AbortError")],
    ["ECONNRESET", { code: "ECONNRESET" }],
  ])("treats %s as ambiguous", (_label, error) => {
    expect(classifyHandoffError(error).kind).toBe("ambiguous");
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "boom"],
    ["a number", 42],
    ["a plain object", {}],
    ["an unrecognized Error", new Error("boom")],
  ])("returns unknown for %s", (_label, error) => {
    expect(classifyHandoffError(error).kind).toBe("unknown");
  });

  it("never throws on a throwing getter", () => {
    const hostile = {
      get status(): number {
        throw new Error("hostile status");
      },
      get code(): string {
        throw new Error("hostile code");
      },
    };

    expect(() => classifyHandoffError(hostile)).not.toThrow();
    expect(classifyHandoffError(hostile).kind).toBe("unknown");
  });

  it("never throws on a revoked proxy", () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();

    expect(() => classifyHandoffError(proxy)).not.toThrow();
    expect(classifyHandoffError(proxy).kind).toBe("unknown");
  });

  it("marks only ambiguous and unknown errors as retryable", () => {
    expect(isAmbiguousHandoffError({ status: 503 })).toBe(true);
    expect(isAmbiguousHandoffError({})).toBe(true);
    expect(isAmbiguousHandoffError({ status: 409 })).toBe(false);
    expect(isAmbiguousHandoffError({ status: 404 })).toBe(false);
    expect(isAmbiguousHandoffError({ status: 401 })).toBe(false);
  });
});

describe("settleSessionCreated", () => {
  it("maps a well-formed create response", () => {
    expect(
      settleSessionCreated({
        id: NEW_SESSION,
        location: { directory: DIRECTORY },
        parentID: "ses_parent",
      }),
    ).toStrictEqual({
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory: DIRECTORY,
      parentID: "ses_parent",
    });
  });

  it("returns empty fields for missing ids and locations", () => {
    expect(settleSessionCreated({})).toStrictEqual(EMPTY_CREATE_EVENT);
    expect(settleSessionCreated(null)).toStrictEqual(EMPTY_CREATE_EVENT);
    expect(
      settleSessionCreated({ id: "", location: { directory: "" } }),
    ).toStrictEqual(EMPTY_CREATE_EVENT);
  });

  it("never throws on throwing getters", () => {
    const hostile = {
      get id(): string {
        throw new Error("hostile id");
      },
      get location(): { directory: string } {
        throw new Error("hostile location");
      },
      get parentID(): string {
        throw new Error("hostile parent");
      },
    };

    expect(() => settleSessionCreated(hostile)).not.toThrow();
    expect(settleSessionCreated(hostile)).toStrictEqual(EMPTY_CREATE_EVENT);
  });

  it("never throws on a nested throwing getter", () => {
    const hostile = {
      location: {
        get directory(): string {
          throw new Error("hostile directory");
        },
      },
    };

    expect(() => settleSessionCreated(hostile)).not.toThrow();
    expect(settleSessionCreated(hostile)).toStrictEqual(EMPTY_CREATE_EVENT);
  });

  it("never throws on a revoked proxy", () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();

    expect(() => settleSessionCreated(proxy)).not.toThrow();
    expect(settleSessionCreated(proxy)).toStrictEqual(EMPTY_CREATE_EVENT);
  });
});

describe("settleSummaryQueued", () => {
  it("maps a well-formed prompt response", () => {
    expect(
      settleSummaryQueued({
        sessionID: NEW_SESSION,
        id: SUMMARY_MESSAGE,
        payload: { text: SUMMARY },
      }),
    ).toStrictEqual({
      type: "promptSucceeded",
      sessionID: NEW_SESSION,
      messageID: SUMMARY_MESSAGE,
      text: SUMMARY,
    });
  });

  it("returns empty fields for a missing payload or text", () => {
    expect(settleSummaryQueued({})).toStrictEqual(EMPTY_PROMPT_EVENT);
    expect(
      settleSummaryQueued({ sessionID: NEW_SESSION, id: SUMMARY_MESSAGE }),
    ).toStrictEqual({
      type: "promptSucceeded",
      sessionID: NEW_SESSION,
      messageID: SUMMARY_MESSAGE,
      text: "",
    });
    expect(
      settleSummaryQueued({
        sessionID: "",
        id: "",
        payload: { text: "" },
      }),
    ).toStrictEqual(EMPTY_PROMPT_EVENT);
  });

  it("never throws on hostile getters", () => {
    const hostile = {
      get sessionID(): string {
        throw new Error("hostile session");
      },
      get id(): string {
        throw new Error("hostile id");
      },
      get payload(): { text: string } {
        throw new Error("hostile payload");
      },
    };
    const nested = {
      payload: {
        get text(): string {
          throw new Error("hostile text");
        },
      },
    };

    expect(() => settleSummaryQueued(hostile)).not.toThrow();
    expect(settleSummaryQueued(hostile)).toStrictEqual(EMPTY_PROMPT_EVENT);
    expect(() => settleSummaryQueued(nested)).not.toThrow();
    expect(settleSummaryQueued(nested)).toStrictEqual(EMPTY_PROMPT_EVENT);
  });

  it("never throws on a revoked proxy", () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();

    expect(() => settleSummaryQueued(proxy)).not.toThrow();
    expect(settleSummaryQueued(proxy)).toStrictEqual(EMPTY_PROMPT_EVENT);
  });
});

describe("failSessionCreate", () => {
  it("maps ambiguous errors to createUnknown", () => {
    expect(failSessionCreate({ status: 408 })).toStrictEqual({
      type: "createUnknown",
    });
    expect(failSessionCreate(namedError("TimeoutError"))).toStrictEqual({
      type: "createUnknown",
    });
  });

  it("maps definitive errors to createFailed", () => {
    expect(failSessionCreate({ status: 409 })).toStrictEqual({
      type: "createFailed",
    });
    expect(failSessionCreate({ status: 400 })).toStrictEqual({
      type: "createFailed",
    });
    expect(failSessionCreate({ status: 404 })).toStrictEqual({
      type: "createFailed",
    });
  });
});

describe("failSummaryQueue", () => {
  it("maps ambiguous errors to promptUnknown", () => {
    expect(failSummaryQueue({ status: 408 })).toStrictEqual({
      type: "promptUnknown",
    });
    expect(failSummaryQueue(namedError("AbortError"))).toStrictEqual({
      type: "promptUnknown",
    });
  });

  it("maps not_found to a missing-session prompt failure", () => {
    expect(failSummaryQueue({ status: 404 })).toStrictEqual({
      type: "promptFailed",
      sessionMissing: true,
    });
    expect(failSummaryQueue({ code: "NotFound" })).toStrictEqual({
      type: "promptFailed",
      sessionMissing: true,
    });
  });

  it("maps definitive errors to a plain prompt failure", () => {
    expect(failSummaryQueue({ status: 400 })).toStrictEqual({
      type: "promptFailed",
    });
    expect(failSummaryQueue({ status: 409 })).toStrictEqual({
      type: "promptFailed",
    });
  });

  it("honors the explicit sessionMissing flag", () => {
    expect(failSummaryQueue({ status: 500 }, true)).toStrictEqual({
      type: "promptFailed",
      sessionMissing: true,
    });
  });
});

describe("isHandoffConflict", () => {
  it("is true only for conflict errors", () => {
    expect(isHandoffConflict({ status: 409 })).toBe(true);
    expect(isHandoffConflict({ code: "already_exists" })).toBe(true);
    expect(isHandoffConflict({ status: 408 })).toBe(false);
    expect(isHandoffConflict(namedError("TimeoutError"))).toBe(false);
    expect(isHandoffConflict({})).toBe(false);
  });

  it("is false and never throws for hostile input", () => {
    const hostile = {
      get status(): number {
        throw new Error("hostile status");
      },
    };

    expect(() => isHandoffConflict(hostile)).not.toThrow();
    expect(isHandoffConflict(hostile)).toBe(false);
  });
});

describe("createHandoffContinuation", () => {
  it("notifies state and forwards each effect once in order", () => {
    const states: HandoffContinuationPhase[] = [];
    const effects: HandoffContinuationEffect[] = [];
    const continuation = createHandoffContinuation({
      onState: (state) => states.push(state.phase),
      onEffect: (effect) => effects.push(effect),
    });

    continuation.dispatch(start());
    expect(states).toStrictEqual(["review"]);
    expect(effects).toStrictEqual([]);

    continuation.dispatch({ type: "confirm" });
    continuation.dispatch({
      type: "createSucceeded",
      sessionID: NEW_SESSION,
      directory: DIRECTORY,
    });
    continuation.dispatch({
      type: "promptSucceeded",
      sessionID: NEW_SESSION,
      messageID: SUMMARY_MESSAGE,
      text: SUMMARY,
    });
    continuation.dispatch({ type: "navigateSucceeded" });

    expect(effects.map((effect) => effect.type)).toStrictEqual([
      "createSession",
      "queueSummary",
      "navigate",
      "notice",
      "close",
    ]);
    expect(states).toStrictEqual([
      "review",
      "creating",
      "queuing",
      "navigating",
      "succeeded",
    ]);
    expect(continuation.state().phase).toBe("succeeded");
  });

  it("hands the latest state to onState and state()", () => {
    const seen: HandoffContinuationState[] = [];
    const continuation = createHandoffContinuation({
      onState: (state) => seen.push(state),
    });

    continuation.dispatch(start());

    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(continuation.state());
  });

  it("forwards its options to the reducer", () => {
    const effects: HandoffContinuationEffect[] = [];
    const continuation = createHandoffContinuation({
      title: "Custom title",
      maxChars: 5,
      onEffect: (effect) => effects.push(effect),
    });

    continuation.dispatch(start({ summary: "123456" }));
    expect(continuation.state().phase).toBe("failed");
    expect(effects[0]).toMatchObject({ type: "notice", tone: "warning" });

    const titled = createHandoffContinuation({
      title: "Custom title",
      onEffect: (effect) => effects.push(effect),
    });
    titled.dispatch(start());
    titled.dispatch({ type: "confirm" });

    expect(effects.at(-1)).toStrictEqual({
      type: "createSession",
      sessionID: NEW_SESSION,
      title: "Custom title",
      directory: DIRECTORY,
    });
  });
});
