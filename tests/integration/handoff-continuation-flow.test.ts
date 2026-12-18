import { describe, expect, it } from "vitest";
import {
  HANDOFF_CONTINUATION_MAX_ATTEMPTS,
  INITIAL_HANDOFF_CONTINUATION_STATE,
  failSessionCreate,
  failSummaryQueue,
  isHandoffConflict,
  reduceHandoffContinuation,
  settleSessionCreated,
  settleSummaryQueued,
} from "../../src/application/handoff-continuation";
import type {
  HandoffContinuationEffect,
  HandoffContinuationEvent,
  HandoffContinuationOptions,
  HandoffContinuationState,
} from "../../src/application/handoff-continuation";

// Synthetic identifiers only. The approved payload stays ASCII in source but
// carries unicode, trailing spaces and a trailing newline at runtime.
const SOURCE_SESSION_ID = "ses_test_source";
const PINNED_SESSION_ID = "ses_test_continuation";
const PINNED_MESSAGE_ID = "msg_test_summary";
const OTHER_SESSION_ID = "ses_test_other";
const SOURCE_DIRECTORY = "/repo/workspace/context-sentinel";
const APPROVED_SUMMARY =
  "Handoff summary: keep the reducer pure.\n" +
  "Trailing spaces:   \n" +
  "Unicode: caf\u00e9 \u2014 \u2713\n";
const STEP_CAP = 100;

interface CreateSessionInput {
  readonly id: string;
  readonly title: string;
  readonly location: { readonly directory: string };
}

interface QueueSummaryInput {
  readonly sessionID: string;
  readonly id: string;
  readonly text: string;
  readonly delivery: "queue";
  readonly resume: false;
}

interface NavigateInput {
  readonly sessionID: string;
}

interface SessionResponse {
  readonly id: string;
  readonly location?: { readonly directory?: string };
  readonly parentID?: string;
}

interface QueuedPromptItem {
  readonly sessionID: string;
  readonly id: string;
  readonly payload: { readonly text: string };
}

type CreateBehavior = (input: CreateSessionInput) => SessionResponse;
type ReadBehavior = (sessionID: string) => SessionResponse;
type QueueBehavior = (input: QueueSummaryInput) => QueuedPromptItem;
type InboxBehavior = (sessionID: string) => readonly QueuedPromptItem[];
type NavigateBehavior = (sessionID: string) => boolean;

type FakeErrorKind = "timeout" | "conflict" | "notFound" | "invalid" | "generic";

/** Errors shaped so classifyHandoffError maps them like the real host errors. */
function hostError(kind: FakeErrorKind): Error {
  switch (kind) {
    case "timeout": {
      const error = new Error("request timed out");
      error.name = "TimeoutError";
      return error;
    }
    case "conflict":
      return Object.assign(new Error("idempotency conflict"), { status: 409 });
    case "notFound":
      return Object.assign(new Error("not found"), { status: 404 });
    case "invalid":
      return Object.assign(new Error("invalid request"), { status: 400 });
    case "generic":
      return new Error("boom");
  }
}

function createdSession(input: CreateSessionInput): SessionResponse {
  return { id: input.id, location: { directory: input.location.directory } };
}

function queuedItem(input: QueueSummaryInput): QueuedPromptItem {
  return {
    sessionID: input.sessionID,
    id: input.id,
    payload: { text: input.text },
  };
}

interface FakeHostOptions {
  readonly sessions?: readonly SessionResponse[];
  readonly inbox?: readonly QueuedPromptItem[];
  readonly create?: readonly CreateBehavior[];
  readonly read?: readonly ReadBehavior[];
  readonly queue?: readonly QueueBehavior[];
  readonly listInbox?: readonly InboxBehavior[];
  readonly navigate?: readonly NavigateBehavior[];
}

interface FakeHost {
  readonly sessions: Map<string, SessionResponse>;
  readonly inbox: QueuedPromptItem[];
  readonly createCalls: CreateSessionInput[];
  readonly queueCalls: QueueSummaryInput[];
  readonly navigateCalls: NavigateInput[];
  /** Session lookups made to verify a conflicting create. */
  readonly readCalls: string[];
  /** Inbox lookups made to verify a conflicting prompt. */
  readonly inboxCalls: string[];
  /** Cross-port call order, mirroring the glue's effect execution. */
  readonly order: Array<"create" | "read" | "queue" | "inbox" | "navigate">;
  createSession(input: CreateSessionInput): SessionResponse;
  readSession(sessionID: string): SessionResponse;
  queueSummary(input: QueueSummaryInput): QueuedPromptItem;
  listInbox(sessionID: string): readonly QueuedPromptItem[];
  navigate(sessionID: string): boolean;
}

function step<T>(steps: readonly T[], index: number): T {
  return steps[Math.min(index, steps.length - 1)];
}

/**
 * Recording fake of the host ports the continuation adapter touches. Each port
 * consumes one configured behavior per call and repeats the last one, so a
 * single timeout behavior models an endlessly failing transport.
 */
function createFakeHost(options: FakeHostOptions = {}): FakeHost {
  const sessions = new Map<string, SessionResponse>();
  for (const session of options.sessions ?? []) {
    sessions.set(session.id, session);
  }
  const inbox: QueuedPromptItem[] = [...(options.inbox ?? [])];

  const readStored: ReadBehavior = (sessionID) => {
    const found = sessions.get(sessionID);
    if (found === undefined) {
      throw hostError("notFound");
    }
    return found;
  };

  const createSteps = options.create ?? [createdSession];
  const readSteps = options.read ?? [readStored];
  const queueSteps = options.queue ?? [queuedItem];
  const inboxSteps = options.listInbox ?? [() => inbox];
  const navigateSteps = options.navigate ?? [() => true];

  const createCalls: CreateSessionInput[] = [];
  const queueCalls: QueueSummaryInput[] = [];
  const navigateCalls: NavigateInput[] = [];
  const readCalls: string[] = [];
  const inboxCalls: string[] = [];
  const order: Array<"create" | "read" | "queue" | "inbox" | "navigate"> = [];
  let createIndex = 0;
  let readIndex = 0;
  let queueIndex = 0;
  let inboxIndex = 0;
  let navigateIndex = 0;

  return {
    sessions,
    inbox,
    createCalls,
    queueCalls,
    navigateCalls,
    readCalls,
    inboxCalls,
    order,
    createSession(input) {
      createCalls.push(input);
      order.push("create");
      const response = step(createSteps, createIndex++)(input);
      sessions.set(response.id, response);
      return response;
    },
    readSession(sessionID) {
      readCalls.push(sessionID);
      order.push("read");
      return step(readSteps, readIndex++)(sessionID);
    },
    queueSummary(input) {
      queueCalls.push(input);
      order.push("queue");
      return step(queueSteps, queueIndex++)(input);
    },
    listInbox(sessionID) {
      inboxCalls.push(sessionID);
      order.push("inbox");
      return step(inboxSteps, inboxIndex++)(sessionID);
    },
    navigate(sessionID) {
      navigateCalls.push({ sessionID });
      order.push("navigate");
      return step(navigateSteps, navigateIndex++)(sessionID);
    },
  };
}

interface DriverOptions {
  readonly maxAttempts?: number;
  readonly title?: string;
}

interface DriveOptions {
  readonly retry?: boolean;
}

interface ContinuationDriver {
  state(): HandoffContinuationState;
  dispatch(event: HandoffContinuationEvent): void;
  settle(): void;
  drive(
    events: readonly HandoffContinuationEvent[],
    options?: DriveOptions,
  ): HandoffContinuationState;
}

function retryEventFor(
  phase: HandoffContinuationState["phase"],
): HandoffContinuationEvent | undefined {
  switch (phase) {
    case "createUnknown":
      return { type: "retryCreate" };
    case "queueUnknown":
      return { type: "retryPrompt" };
    case "navigateFailed":
      return { type: "retryNavigate" };
    default:
      return undefined;
  }
}

/**
 * Fake-host adapter that mirrors the TUI glue: reduce an event, execute every
 * emitted effect against the recording fakes through the continuation
 * settlement helpers, and feed the settlement back. Effects are queued so
 * `dispatch` alone can model an in-flight request.
 */
function createDriver(
  host: FakeHost,
  options: DriverOptions = {},
): ContinuationDriver {
  let state = INITIAL_HANDOFF_CONTINUATION_STATE;
  const effects: HandoffContinuationEffect[] = [];
  const reductionOptions: HandoffContinuationOptions = {
    maxAttempts: options.maxAttempts,
    title: options.title,
  };

  const dispatch = (event: HandoffContinuationEvent): void => {
    const reduction = reduceHandoffContinuation(state, event, reductionOptions);
    state = reduction.state;
    effects.push(...reduction.effects);
  };

  const execute = (effect: HandoffContinuationEffect): void => {
    switch (effect.type) {
      case "createSession": {
        try {
          const info = host.createSession({
            id: effect.sessionID,
            title: effect.title,
            location: { directory: effect.directory },
          });
          dispatch(settleSessionCreated(info));
        } catch (error) {
          if (isHandoffConflict(error)) {
            try {
              const info = host.readSession(effect.sessionID);
              dispatch(settleSessionCreated(info));
              return;
            } catch (verificationError) {
              dispatch(failSessionCreate(verificationError));
              return;
            }
          }
          dispatch(failSessionCreate(error));
        }
        return;
      }
      case "queueSummary": {
        try {
          const queued = host.queueSummary({
            sessionID: effect.sessionID,
            id: effect.messageID,
            text: effect.text,
            delivery: "queue",
            resume: false,
          });
          dispatch(settleSummaryQueued(queued));
        } catch (error) {
          if (isHandoffConflict(error)) {
            try {
              const settlement = host
                .listInbox(effect.sessionID)
                .map((item) => settleSummaryQueued(item))
                .find(
                  (candidate) =>
                    candidate.type === "promptSucceeded" &&
                    candidate.messageID === effect.messageID,
                );
              if (
                settlement !== undefined &&
                settlement.type === "promptSucceeded"
              ) {
                dispatch(settlement);
                return;
              }
            } catch (verificationError) {
              dispatch(failSummaryQueue(verificationError));
              return;
            }
            // The summary may already be delivered; retrying the same message
            // ID is the documented-safe way to find out.
            dispatch({ type: "promptUnknown" });
            return;
          }
          dispatch(failSummaryQueue(error));
        }
        return;
      }
      case "navigate": {
        dispatch(
          host.navigate(effect.sessionID)
            ? { type: "navigateSucceeded" }
            : { type: "navigateFailed" },
        );
        return;
      }
      case "notice":
      case "close":
        return;
    }
  };

  const settle = (): void => {
    let steps = 0;
    while (effects.length > 0) {
      steps += 1;
      if (steps > STEP_CAP) {
        throw new Error("continuation driver exceeded the step cap");
      }
      const effect = effects.shift();
      if (effect !== undefined) {
        execute(effect);
      }
    }
  };

  const drive = (
    events: readonly HandoffContinuationEvent[],
    driveOptions: DriveOptions = {},
  ): HandoffContinuationState => {
    for (const event of events) {
      dispatch(event);
      settle();
    }
    if (driveOptions.retry === true) {
      let steps = 0;
      while (steps < STEP_CAP) {
        steps += 1;
        const retry = retryEventFor(state.phase);
        if (retry === undefined) {
          break;
        }
        const before = state;
        dispatch(retry);
        settle();
        if (state === before) {
          break; // Retry limit reached: the reducer kept the same state.
        }
      }
    }
    return state;
  };

  return { state: () => state, dispatch, settle, drive };
}

type StartEvent = Extract<HandoffContinuationEvent, { type: "start" }>;

function startEvent(
  overrides: Partial<StartEvent> = {},
): HandoffContinuationEvent {
  return {
    type: "start",
    summary: APPROVED_SUMMARY,
    directory: SOURCE_DIRECTORY,
    sourceSessionID: SOURCE_SESSION_ID,
    sessionID: PINNED_SESSION_ID,
    messageID: PINNED_MESSAGE_ID,
    ...overrides,
  };
}

describe("handoff continuation flow", () => {
  it("drives create, queue and navigate in order on the happy path", () => {
    const host = createFakeHost();
    const driver = createDriver(host);

    const final = driver.drive([startEvent(), { type: "confirm" }]);

    expect(final.phase).toBe("succeeded");
    expect(final.createdSessionID).toBe(PINNED_SESSION_ID);
    expect(host.order).toStrictEqual(["create", "queue", "navigate"]);
    expect(host.createCalls).toHaveLength(1);
    expect(host.queueCalls).toHaveLength(1);
    expect(host.navigateCalls).toHaveLength(1);

    const createInput = host.createCalls[0];
    expect(createInput).toStrictEqual({
      id: PINNED_SESSION_ID,
      title: "Handoff",
      location: { directory: SOURCE_DIRECTORY },
    });
    expect("parentID" in createInput).toBe(false);

    expect(host.queueCalls[0]).toStrictEqual({
      sessionID: PINNED_SESSION_ID,
      id: PINNED_MESSAGE_ID,
      text: APPROVED_SUMMARY,
      delivery: "queue",
      resume: false,
    });

    expect(host.navigateCalls).toStrictEqual([
      { sessionID: PINNED_SESSION_ID },
    ]);
  });

  it("queues the approved summary byte for byte", () => {
    const host = createFakeHost();
    const driver = createDriver(host);

    driver.drive([startEvent(), { type: "confirm" }]);

    const queued = host.queueCalls[0];
    expect(queued.text).toBe(APPROVED_SUMMARY);
    expect(queued.text.endsWith("\n")).toBe(true);
    expect(queued.text).toContain("   \n");
    expect(queued.text).toContain("caf\u00e9 \u2014 \u2713");
    expect(queued.text).not.toBe(APPROVED_SUMMARY.trim());
  });

  it("never navigates when queueing the summary fails", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("invalid");
        },
      ],
    });
    const driver = createDriver(host);

    const final = driver.drive([startEvent(), { type: "confirm" }]);

    expect(final.phase).toBe("failed");
    expect(final.failure?.code).toBe("prompt_failed");
    expect(host.order).toStrictEqual(["create", "queue"]);
    expect(host.navigateCalls).toHaveLength(0);
    expect(final.summary).toBe(APPROVED_SUMMARY);
  });

  it("retries an ambiguous create with the same pinned session ID", () => {
    const host = createFakeHost({
      // The timed-out request committed server-side under the pinned ID.
      sessions: [
        { id: PINNED_SESSION_ID, location: { directory: SOURCE_DIRECTORY } },
      ],
      create: [
        () => {
          throw hostError("timeout");
        },
        createdSession,
      ],
    });
    const driver = createDriver(host);

    const ambiguous = driver.drive([startEvent(), { type: "confirm" }]);
    expect(ambiguous.phase).toBe("createUnknown");
    expect(host.sessions.size).toBe(1);

    const final = driver.drive([{ type: "retryCreate" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.createCalls.map((call) => call.id)).toStrictEqual([
      PINNED_SESSION_ID,
      PINNED_SESSION_ID,
    ]);
    expect(host.sessions.size).toBe(1);
    expect(host.queueCalls).toHaveLength(1);
    expect(host.queueCalls[0].sessionID).toBe(PINNED_SESSION_ID);
  });

  it("retries an ambiguous prompt with the same pinned message ID and text", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("timeout");
        },
        queuedItem,
      ],
    });
    const driver = createDriver(host);

    const ambiguous = driver.drive([startEvent(), { type: "confirm" }]);
    expect(ambiguous.phase).toBe("queueUnknown");

    const final = driver.drive([{ type: "retryPrompt" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.queueCalls).toHaveLength(2);
    expect(host.queueCalls.map((call) => call.id)).toStrictEqual([
      PINNED_MESSAGE_ID,
      PINNED_MESSAGE_ID,
    ]);
    expect(host.queueCalls.map((call) => call.text)).toStrictEqual([
      APPROVED_SUMMARY,
      APPROVED_SUMMARY,
    ]);
    expect(host.createCalls).toHaveLength(1);
  });

  it("verifies an existing session after a create conflict instead of creating again", () => {
    const host = createFakeHost({
      sessions: [
        { id: PINNED_SESSION_ID, location: { directory: SOURCE_DIRECTORY } },
      ],
      create: [
        () => {
          throw hostError("conflict");
        },
      ],
    });
    const driver = createDriver(host);

    const final = driver.drive([startEvent(), { type: "confirm" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.order).toStrictEqual([
      "create",
      "read",
      "queue",
      "navigate",
    ]);
    expect(host.createCalls).toHaveLength(1);
    expect(host.readCalls).toStrictEqual([PINNED_SESSION_ID]);
    expect(host.queueCalls).toHaveLength(1);
    expect(host.queueCalls[0].sessionID).toBe(PINNED_SESSION_ID);
    expect(host.sessions.size).toBe(1);
  });

  it("treats a create conflict whose verification read times out as unknown", () => {
    const host = createFakeHost({
      create: [
        () => {
          throw hostError("conflict");
        },
        createdSession,
      ],
      read: [
        () => {
          throw hostError("timeout");
        },
      ],
    });
    const driver = createDriver(host);

    const unresolved = driver.drive([startEvent(), { type: "confirm" }]);

    expect(unresolved.phase).toBe("createUnknown");
    expect(unresolved.failure).toBeUndefined();
    expect(unresolved.sessionID).toBe(PINNED_SESSION_ID);
    expect(unresolved.createdSessionID).toBeUndefined();
    expect(host.queueCalls).toHaveLength(0);
    expect(host.readCalls).toStrictEqual([PINNED_SESSION_ID]);

    // Not terminal: retrying reuses the pinned ID.
    const final = driver.drive([{ type: "retryCreate" }]);
    expect(final.phase).toBe("succeeded");
    expect(host.createCalls.map((call) => call.id)).toStrictEqual([
      PINNED_SESSION_ID,
      PINNED_SESSION_ID,
    ]);
  });

  it("accepts a conflicting prompt when the inbox already holds the pinned ID", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("conflict");
        },
      ],
      inbox: [
        {
          sessionID: PINNED_SESSION_ID,
          id: PINNED_MESSAGE_ID,
          payload: { text: APPROVED_SUMMARY },
        },
      ],
    });
    const driver = createDriver(host);

    const final = driver.drive([startEvent(), { type: "confirm" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.queueCalls).toHaveLength(1);
    expect(host.inboxCalls).toStrictEqual([PINNED_SESSION_ID]);
    expect(host.navigateCalls).toStrictEqual([
      { sessionID: PINNED_SESSION_ID },
    ]);
  });

  it("treats a conflicting prompt without an inbox match as unknown and retries the same ID", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("conflict");
        },
        queuedItem,
      ],
    });
    const driver = createDriver(host);

    const unresolved = driver.drive([startEvent(), { type: "confirm" }]);

    expect(unresolved.phase).toBe("queueUnknown");
    expect(unresolved.failure).toBeUndefined();
    expect(host.navigateCalls).toHaveLength(0);
    expect(host.inboxCalls).toStrictEqual([PINNED_SESSION_ID]);

    const final = driver.drive([{ type: "retryPrompt" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.queueCalls.map((call) => call.id)).toStrictEqual([
      PINNED_MESSAGE_ID,
      PINNED_MESSAGE_ID,
    ]);
  });

  it("treats a conflicting prompt whose inbox read times out as unknown", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("conflict");
        },
      ],
      listInbox: [
        () => {
          throw hostError("timeout");
        },
      ],
    });
    const driver = createDriver(host);

    const unresolved = driver.drive([startEvent(), { type: "confirm" }]);

    expect(unresolved.phase).toBe("queueUnknown");
    expect(unresolved.failure).toBeUndefined();
    expect(host.navigateCalls).toHaveLength(0);
    expect(host.inboxCalls).toStrictEqual([PINNED_SESSION_ID]);
  });

  it("marks the session missing when the prompt returns 404", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("notFound");
        },
      ],
    });
    const driver = createDriver(host);

    const final = driver.drive([startEvent(), { type: "confirm" }]);

    expect(final.phase).toBe("failed");
    expect(final.failure?.code).toBe("session_missing");
    expect(final.createdSessionID).toBe(PINNED_SESSION_ID);
    expect(host.navigateCalls).toHaveLength(0);
  });

  it("keeps the created session and reuses the message ID after a prompt failure", () => {
    const host = createFakeHost({
      queue: [
        () => {
          throw hostError("timeout");
        },
        queuedItem,
      ],
    });
    const driver = createDriver(host);

    driver.drive([startEvent(), { type: "confirm" }]);
    const afterUnknown = driver.state();
    expect(afterUnknown.phase).toBe("queueUnknown");
    expect(afterUnknown.createdSessionID).toBe(PINNED_SESSION_ID);
    expect(host.createCalls).toHaveLength(1);

    const final = driver.drive([{ type: "retryPrompt" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.createCalls).toHaveLength(1);
    expect(host.queueCalls.map((call) => call.id)).toStrictEqual([
      PINNED_MESSAGE_ID,
      PINNED_MESSAGE_ID,
    ]);
  });

  it("retries navigation alone after a navigate failure", () => {
    const host = createFakeHost({
      navigate: [() => false, () => true],
    });
    const driver = createDriver(host);

    driver.drive([startEvent(), { type: "confirm" }]);
    expect(driver.state().phase).toBe("navigateFailed");
    const createsAfterFailure = host.createCalls.length;
    const queuesAfterFailure = host.queueCalls.length;

    const final = driver.drive([{ type: "retryNavigate" }]);

    expect(final.phase).toBe("succeeded");
    expect(host.createCalls).toHaveLength(createsAfterFailure);
    expect(host.queueCalls).toHaveLength(queuesAfterFailure);
    expect(host.navigateCalls).toStrictEqual([
      { sessionID: PINNED_SESSION_ID },
      { sessionID: PINNED_SESSION_ID },
    ]);
    expect(host.sessions.has(PINNED_SESSION_ID)).toBe(true);
  });

  it("ignores a second confirmation while the first is in flight", () => {
    const host = createFakeHost();
    const driver = createDriver(host);

    driver.dispatch(startEvent());
    driver.dispatch({ type: "confirm" });
    driver.dispatch({ type: "confirm" });
    driver.settle();

    expect(host.createCalls).toHaveLength(1);
    expect(host.queueCalls).toHaveLength(1);
    expect(driver.state().phase).toBe("succeeded");
  });

  it("retains the approved draft on create, prompt, navigate and retry-limit failures", () => {
    const createHost = createFakeHost({
      create: [
        () => {
          throw hostError("invalid");
        },
      ],
    });
    const createState = createDriver(createHost).drive([
      startEvent(),
      { type: "confirm" },
    ]);
    expect(createState.phase).toBe("failed");
    expect(createState.failure?.code).toBe("create_failed");
    expect(createState.summary).toBe(APPROVED_SUMMARY);
    expect(createHost.queueCalls).toHaveLength(0);

    const promptHost = createFakeHost({
      queue: [
        () => {
          throw hostError("invalid");
        },
      ],
    });
    const promptState = createDriver(promptHost).drive([
      startEvent(),
      { type: "confirm" },
    ]);
    expect(promptState.phase).toBe("failed");
    expect(promptState.failure?.code).toBe("prompt_failed");
    expect(promptState.summary).toBe(APPROVED_SUMMARY);
    expect(promptState.createdSessionID).toBe(PINNED_SESSION_ID);

    const navigateHost = createFakeHost({ navigate: [() => false] });
    const navigateState = createDriver(navigateHost).drive([
      startEvent(),
      { type: "confirm" },
    ]);
    expect(navigateState.phase).toBe("navigateFailed");
    expect(navigateState.summary).toBe(APPROVED_SUMMARY);

    const exhaustedHost = createFakeHost({
      create: [
        () => {
          throw hostError("timeout");
        },
      ],
    });
    const exhausted = createDriver(exhaustedHost).drive(
      [startEvent(), { type: "confirm" }],
      { retry: true },
    );
    expect(exhaustedHost.createCalls).toHaveLength(
      HANDOFF_CONTINUATION_MAX_ATTEMPTS,
    );
    expect(exhausted.phase).toBe("createUnknown");
    expect(exhausted.summary).toBe(APPROVED_SUMMARY);
  });

  it("rejects a create response with a different session ID", () => {
    const host = createFakeHost({
      create: [
        () => ({
          id: OTHER_SESSION_ID,
          location: { directory: SOURCE_DIRECTORY },
        }),
      ],
    });

    const final = createDriver(host).drive([
      startEvent(),
      { type: "confirm" },
    ]);

    expect(final.phase).toBe("failed");
    expect(final.failure?.code).toBe("unexpected_session");
    expect(final.createdSessionID).toBeUndefined();
    expect(host.queueCalls).toHaveLength(0);
    expect(host.navigateCalls).toHaveLength(0);
  });

  it("rejects a create response that echoes the source session ID", () => {
    const host = createFakeHost({
      create: [
        () => ({
          id: SOURCE_SESSION_ID,
          location: { directory: SOURCE_DIRECTORY },
        }),
      ],
    });

    const final = createDriver(host).drive([
      startEvent(),
      { type: "confirm" },
    ]);

    expect(final.phase).toBe("failed");
    expect(final.failure?.code).toBe("unexpected_session");
    expect(host.queueCalls).toHaveLength(0);
  });

  it("rejects a create response without the approved directory", () => {
    const missing = createFakeHost({
      create: [() => ({ id: PINNED_SESSION_ID })],
    });
    const missingState = createDriver(missing).drive([
      startEvent(),
      { type: "confirm" },
    ]);
    expect(missingState.phase).toBe("failed");
    expect(missingState.failure?.code).toBe("directory_mismatch");
    expect(missing.queueCalls).toHaveLength(0);

    const different = createFakeHost({
      create: [
        () => ({
          id: PINNED_SESSION_ID,
          location: { directory: "/repo/elsewhere" },
        }),
      ],
    });
    const differentState = createDriver(different).drive([
      startEvent(),
      { type: "confirm" },
    ]);
    expect(differentState.phase).toBe("failed");
    expect(differentState.failure?.code).toBe("directory_mismatch");
    expect(different.queueCalls).toHaveLength(0);
  });

  it("touches the source session only by reading its directory", () => {
    const sourceReads: string[] = [];
    const sourceSession = {
      readDirectory(sessionID: string): string | undefined {
        sourceReads.push(sessionID);
        return SOURCE_DIRECTORY;
      },
    };
    const host = createFakeHost();
    const driver = createDriver(host);

    const directory = sourceSession.readDirectory(SOURCE_SESSION_ID);
    const final = driver.drive([
      startEvent({ directory: directory ?? "" }),
      { type: "confirm" },
    ]);

    expect(final.phase).toBe("succeeded");
    // The source fake exposes no mutation surface at all.
    expect(Object.keys(sourceSession)).toStrictEqual(["readDirectory"]);
    expect(sourceReads).toStrictEqual([SOURCE_SESSION_ID]);
    expect(host.createCalls.every((call) => call.id !== SOURCE_SESSION_ID)).toBe(
      true,
    );
    expect(
      host.queueCalls.every((call) => call.sessionID !== SOURCE_SESSION_ID),
    ).toBe(true);
    expect(
      host.navigateCalls.every((call) => call.sessionID !== SOURCE_SESSION_ID),
    ).toBe(true);
    expect(host.sessions.has(SOURCE_SESSION_ID)).toBe(false);
  });
});
