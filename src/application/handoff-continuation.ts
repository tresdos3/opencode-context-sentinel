/**
 * Owner-confirmed continuation of a handoff draft into a new session.
 *
 * Pure state machine only: no SDK, no JSX, no timers, no automatic retries.
 * The TUI glue executes the emitted effects and feeds settlement events back.
 * Every mutation uses pinned client IDs so an ambiguous timeout can be retried
 * without creating a second session or a second summary.
 */

export const HANDOFF_CONTINUATION_MAX_ATTEMPTS = 3;
export const HANDOFF_NEW_SESSION_TITLE = "Handoff";

export type HandoffContinuationPhase =
  | "idle"
  | "review"
  | "creating"
  | "createUnknown"
  | "queuing"
  | "queueUnknown"
  | "navigating"
  | "navigateFailed"
  | "succeeded"
  | "failed"
  | "abandoned";

export type HandoffContinuationFailureCode =
  | "invalid_summary"
  | "directory_unavailable"
  | "directory_mismatch"
  | "unexpected_parent"
  | "unexpected_session"
  | "create_failed"
  | "payload_mismatch"
  | "session_missing"
  | "prompt_failed"
  | "navigate_failed";

export interface HandoffContinuationFailure {
  readonly code: HandoffContinuationFailureCode;
  readonly detail?: string;
}

export interface HandoffContinuationState {
  readonly phase: HandoffContinuationPhase;
  /** Frozen approved payload; never edited after review starts. */
  readonly summary?: string;
  readonly directory?: string;
  readonly sourceSessionID?: string;
  /** Pinned idempotency keys, generated once per run. */
  readonly sessionID?: string;
  readonly messageID?: string;
  readonly createdSessionID?: string;
  readonly createAttempts: number;
  readonly promptAttempts: number;
  readonly navigateAttempts: number;
  readonly createRequested: boolean;
  readonly promptRequested: boolean;
  readonly failure?: HandoffContinuationFailure;
}

export const INITIAL_HANDOFF_CONTINUATION_STATE: HandoffContinuationState = {
  phase: "idle",
  createAttempts: 0,
  promptAttempts: 0,
  navigateAttempts: 0,
  createRequested: false,
  promptRequested: false,
};

export type HandoffContinuationEvent =
  | {
      readonly type: "start";
      readonly summary: string;
      readonly directory: string;
      readonly sourceSessionID: string;
      readonly sessionID: string;
      readonly messageID: string;
    }
  | { readonly type: "back" }
  | { readonly type: "confirm" }
  | {
      readonly type: "createSucceeded";
      readonly sessionID: string;
      readonly directory?: string;
      readonly parentID?: string;
    }
  | { readonly type: "createUnknown"; readonly detail?: string }
  | { readonly type: "createFailed"; readonly detail?: string }
  | { readonly type: "retryCreate" }
  | {
      readonly type: "promptSucceeded";
      readonly sessionID: string;
      readonly messageID: string;
      readonly text: string;
    }
  | { readonly type: "promptUnknown"; readonly detail?: string }
  | {
      readonly type: "promptFailed";
      readonly detail?: string;
      readonly sessionMissing?: boolean;
    }
  | { readonly type: "retryPrompt" }
  | { readonly type: "navigateSucceeded" }
  | { readonly type: "navigateFailed" }
  | { readonly type: "retryNavigate" }
  | { readonly type: "abandon" };

export type HandoffContinuationEffect =
  | {
      readonly type: "createSession";
      readonly sessionID: string;
      readonly title: string;
      readonly directory: string;
    }
  | {
      readonly type: "queueSummary";
      readonly sessionID: string;
      readonly messageID: string;
      readonly text: string;
    }
  | { readonly type: "navigate"; readonly sessionID: string }
  | {
      readonly type: "notice";
      readonly tone: "info" | "success" | "warning" | "error";
      readonly message: string;
    }
  | { readonly type: "close" };

export interface HandoffContinuationReduction {
  readonly state: HandoffContinuationState;
  readonly effects: readonly HandoffContinuationEffect[];
}

export interface HandoffContinuationOptions {
  readonly title?: string;
  readonly maxChars?: number;
  readonly maxAttempts?: number;
}

export const HANDOFF_CONTINUATION_MESSAGES = {
  editHint: "ctrl+n continue in new session",
  reviewHint: "ctrl+o create session & queue summary · esc back",
  pendingCreate: "Creating the new session...",
  pendingQueue: "Queueing the approved summary...",
  pendingNavigate: "Opening the new session...",
  blocked: "A request is in progress; wait for it to settle.",
  createUnknown:
    "The session request may have succeeded. Retry with the same ID, or abandon; closing loses the pinned IDs.",
  queueUnknown:
    "The summary request may have succeeded. Retry with the same ID, or abandon; closing loses the pinned IDs.",
  retryHint: "ctrl+r retry · esc abandon",
  navigateFailed:
    "Context Sentinel: the summary is queued, but the new session could not be opened. Retry opening or find it in the session list.",
  navigateRetryHint: "ctrl+r retry opening · esc abandon",
  directoryUnavailable:
    "Context Sentinel: the source session directory is unavailable; continuation is disabled.",
  directoryMismatch:
    "Context Sentinel: the new session reported a different directory; nothing was queued.",
  unexpectedParent:
    "Context Sentinel: the new session reported an unexpected parent; nothing was queued.",
  unexpectedSession:
    "Context Sentinel: the host returned a session that was not the pinned new session; nothing was queued.",
  payloadMismatch:
    "Context Sentinel: the accepted summary did not match the approved payload; the session was kept but not opened.",
  sessionMissing:
    "Context Sentinel: the new session no longer exists; the approved summary was not queued.",
  success:
    "Context Sentinel: summary queued in the new session. It runs on the next session run.",
  abandoned:
    "Context Sentinel: continuation abandoned; the handoff draft is retained in memory.",
  confirmAbandon:
    "Press escape again to abandon the continuation. The draft and pinned IDs stay in memory.",
  retryLimit:
    "Context Sentinel: the retry limit for this step was reached. Abandon or keep the draft.",
  invalidSummary:
    "Context Sentinel: the handoff draft is empty or over the limit; continuation is disabled.",
} as const;

function asPositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function limitOf(options: HandoffContinuationOptions): number {
  return asPositiveInteger(
    options.maxAttempts,
    HANDOFF_CONTINUATION_MAX_ATTEMPTS,
  );
}

function charLimitOf(options: HandoffContinuationOptions): number {
  return asPositiveInteger(options.maxChars, 20_000);
}

function titleOf(options: HandoffContinuationOptions): string {
  const title =
    typeof options.title === "string" ? options.title.trim() : "";
  return title === "" ? HANDOFF_NEW_SESSION_TITLE : title;
}

function isTerminal(phase: HandoffContinuationPhase): boolean {
  return phase === "succeeded" || phase === "failed" || phase === "abandoned";
}

function isInFlight(phase: HandoffContinuationPhase): boolean {
  return phase === "creating" || phase === "queuing" || phase === "navigating";
}

function isRetryable(phase: HandoffContinuationPhase): boolean {
  return (
    phase === "createUnknown" ||
    phase === "queueUnknown" ||
    phase === "navigateFailed"
  );
}

function unchanged(
  state: HandoffContinuationState,
): HandoffContinuationReduction {
  return { state, effects: [] };
}

function withFailure(
  state: HandoffContinuationState,
  code: HandoffContinuationFailureCode,
  detail?: string,
): HandoffContinuationState {
  return {
    ...state,
    phase: "failed",
    failure: detail === undefined ? { code } : { code, detail },
  };
}

function notice(
  tone: "info" | "success" | "warning" | "error",
  message: string,
): HandoffContinuationEffect {
  return { type: "notice", tone, message };
}

/**
 * One pure transition. Unknown events and events in the wrong phase are
 * no-ops, terminal phases absorb everything, and in-flight phases cannot be
 * abandoned. No effect is emitted twice because each accepted event moves the
 * phase forward.
 */
export function reduceHandoffContinuation(
  state: HandoffContinuationState,
  event: HandoffContinuationEvent,
  options: HandoffContinuationOptions = {},
): HandoffContinuationReduction {
  if (isTerminal(state.phase)) {
    return unchanged(state);
  }
  const maxAttempts = limitOf(options);
  switch (event.type) {
    case "start": {
      if (state.phase !== "idle") {
        return unchanged(state);
      }
      const summary =
        typeof event.summary === "string" ? event.summary : "";
      const directory =
        typeof event.directory === "string" ? event.directory.trim() : "";
      const sourceSessionID =
        typeof event.sourceSessionID === "string"
          ? event.sourceSessionID.trim()
          : "";
      const sessionID =
        typeof event.sessionID === "string" ? event.sessionID.trim() : "";
      const messageID =
        typeof event.messageID === "string" ? event.messageID.trim() : "";
      const base: HandoffContinuationState = {
        ...INITIAL_HANDOFF_CONTINUATION_STATE,
        summary,
        directory,
        sourceSessionID,
        sessionID,
        messageID,
      };
      if (summary.trim() === "" || summary.length > charLimitOf(options)) {
        return {
          state: withFailure(base, "invalid_summary"),
          effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.invalidSummary)],
        };
      }
      if (
        directory === "" ||
        sourceSessionID === "" ||
        sessionID === "" ||
        messageID === ""
      ) {
        return {
          state: withFailure(base, "directory_unavailable"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.directoryUnavailable),
          ],
        };
      }
      if (sessionID === sourceSessionID) {
        return {
          state: withFailure(base, "unexpected_session"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.unexpectedSession),
          ],
        };
      }
      return { state: { ...base, phase: "review" }, effects: [] };
    }
    case "back": {
      if (state.phase !== "review") {
        return unchanged(state);
      }
      return { state: INITIAL_HANDOFF_CONTINUATION_STATE, effects: [] };
    }
    case "confirm": {
      if (state.phase !== "review") {
        return unchanged(state);
      }
      const summary = state.summary;
      const directory = state.directory;
      const sessionID = state.sessionID;
      const messageID = state.messageID;
      if (
        summary === undefined ||
        directory === undefined ||
        sessionID === undefined ||
        messageID === undefined
      ) {
        return {
          state: withFailure(state, "invalid_summary"),
          effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.invalidSummary)],
        };
      }
      return {
        state: {
          ...state,
          phase: "creating",
          createAttempts: state.createAttempts + 1,
          createRequested: true,
        },
        effects: [
          {
            type: "createSession",
            sessionID,
            title: titleOf(options),
            directory,
          },
        ],
      };
    }
    case "createSucceeded": {
      if (state.phase !== "creating") {
        return unchanged(state);
      }
      const sessionID =
        typeof event.sessionID === "string" ? event.sessionID : "";
      if (
        sessionID === "" ||
        state.sessionID === undefined ||
        sessionID !== state.sessionID ||
        sessionID === state.sourceSessionID
      ) {
        return {
          state: withFailure(state, "unexpected_session"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.unexpectedSession),
          ],
        };
      }
      if (event.parentID !== undefined && event.parentID !== null) {
        return {
          state: withFailure(state, "unexpected_parent"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.unexpectedParent),
          ],
        };
      }
      if (
        typeof event.directory !== "string" ||
        event.directory !== state.directory
      ) {
        return {
          state: withFailure(state, "directory_mismatch"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.directoryMismatch),
          ],
        };
      }
      if (state.messageID === undefined || state.summary === undefined) {
        return {
          state: withFailure(state, "create_failed"),
          effects: [],
        };
      }
      return {
        state: {
          ...state,
          phase: "queuing",
          createdSessionID: sessionID,
          promptAttempts: state.promptAttempts + 1,
          promptRequested: true,
        },
        effects: [
          {
            type: "queueSummary",
            sessionID,
            messageID: state.messageID,
            text: state.summary,
          },
        ],
      };
    }
    case "createUnknown": {
      if (state.phase !== "creating") {
        return unchanged(state);
      }
      return {
        state: { ...state, phase: "createUnknown" },
        effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.createUnknown)],
      };
    }
    case "createFailed": {
      if (state.phase !== "creating") {
        return unchanged(state);
      }
      return {
        state: withFailure(state, "create_failed", event.detail),
        effects: [
          notice(
            "error",
            "Context Sentinel: could not create a new session. The draft was kept.",
          ),
        ],
      };
    }
    case "retryCreate": {
      if (state.phase !== "createUnknown") {
        return unchanged(state);
      }
      if (state.createAttempts >= maxAttempts) {
        return {
          state,
          effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.retryLimit)],
        };
      }
      if (
        state.sessionID === undefined ||
        state.directory === undefined
      ) {
        return unchanged(state);
      }
      return {
        state: {
          ...state,
          phase: "creating",
          createAttempts: state.createAttempts + 1,
        },
        effects: [
          {
            type: "createSession",
            sessionID: state.sessionID,
            title: titleOf(options),
            directory: state.directory,
          },
        ],
      };
    }
    case "promptSucceeded": {
      if (state.phase !== "queuing") {
        return unchanged(state);
      }
      const matches =
        event.sessionID === state.createdSessionID &&
        event.messageID === state.messageID &&
        event.text === state.summary;
      if (!matches) {
        return {
          state: withFailure(state, "payload_mismatch"),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.payloadMismatch),
          ],
        };
      }
      if (state.createdSessionID === undefined) {
        return unchanged(state);
      }
      return {
        state: {
          ...state,
          phase: "navigating",
          navigateAttempts: state.navigateAttempts + 1,
        },
        effects: [{ type: "navigate", sessionID: state.createdSessionID }],
      };
    }
    case "promptUnknown": {
      if (state.phase !== "queuing") {
        return unchanged(state);
      }
      return {
        state: { ...state, phase: "queueUnknown" },
        effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.queueUnknown)],
      };
    }
    case "promptFailed": {
      if (state.phase !== "queuing") {
        return unchanged(state);
      }
      if (event.sessionMissing === true) {
        return {
          state: withFailure(state, "session_missing", event.detail),
          effects: [
            notice("warning", HANDOFF_CONTINUATION_MESSAGES.sessionMissing),
          ],
        };
      }
      return {
        state: withFailure(state, "prompt_failed", event.detail),
        effects: [
          notice(
            "error",
            "Context Sentinel: the summary could not be queued. The new session and draft were kept.",
          ),
        ],
      };
    }
    case "retryPrompt": {
      if (state.phase !== "queueUnknown") {
        return unchanged(state);
      }
      if (state.promptAttempts >= maxAttempts) {
        return {
          state,
          effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.retryLimit)],
        };
      }
      if (
        state.createdSessionID === undefined ||
        state.messageID === undefined ||
        state.summary === undefined
      ) {
        return unchanged(state);
      }
      return {
        state: {
          ...state,
          phase: "queuing",
          promptAttempts: state.promptAttempts + 1,
        },
        effects: [
          {
            type: "queueSummary",
            sessionID: state.createdSessionID,
            messageID: state.messageID,
            text: state.summary,
          },
        ],
      };
    }
    case "navigateSucceeded": {
      if (state.phase !== "navigating") {
        return unchanged(state);
      }
      return {
        state: { ...state, phase: "succeeded" },
        effects: [
          notice("success", HANDOFF_CONTINUATION_MESSAGES.success),
          { type: "close" },
        ],
      };
    }
    case "navigateFailed": {
      if (state.phase !== "navigating") {
        return unchanged(state);
      }
      return {
        state: { ...state, phase: "navigateFailed" },
        effects: [
          notice("warning", HANDOFF_CONTINUATION_MESSAGES.navigateFailed),
        ],
      };
    }
    case "retryNavigate": {
      if (state.phase !== "navigateFailed") {
        return unchanged(state);
      }
      if (state.navigateAttempts >= maxAttempts) {
        return {
          state,
          effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.retryLimit)],
        };
      }
      if (state.createdSessionID === undefined) {
        return unchanged(state);
      }
      return {
        state: {
          ...state,
          phase: "navigating",
          navigateAttempts: state.navigateAttempts + 1,
        },
        effects: [{ type: "navigate", sessionID: state.createdSessionID }],
      };
    }
    case "abandon": {
      if (isInFlight(state.phase) || state.phase === "idle") {
        return {
          state,
          effects: isInFlight(state.phase)
            ? [notice("warning", HANDOFF_CONTINUATION_MESSAGES.blocked)]
            : [],
        };
      }
      return {
        state: { ...state, phase: "abandoned" },
        effects: [notice("warning", HANDOFF_CONTINUATION_MESSAGES.abandoned)],
      };
    }
    default:
      return unchanged(state);
  }
}

export interface HandoffErrorClassification {
  readonly kind:
    | "ambiguous"
    | "conflict"
    | "not_found"
    | "invalid"
    | "unauthorized"
    | "unknown";
  readonly status?: number;
  readonly code?: string;
}

function readField(value: unknown, key: string): unknown {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

/**
 * Structural, never-throwing error classification. Ambiguous transport
 * failures (timeout, abort, network, 408/429/5xx) and unknown shapes are
 * retried only with the same pinned IDs and require verification.
 */
export function classifyHandoffError(
  error: unknown,
): HandoffErrorClassification {
  const statusRaw = readField(error, "status");
  const statusCodeRaw = readField(error, "statusCode");
  const status =
    typeof statusRaw === "number" && Number.isFinite(statusRaw)
      ? Math.floor(statusRaw)
      : typeof statusCodeRaw === "number" && Number.isFinite(statusCodeRaw)
        ? Math.floor(statusCodeRaw)
        : undefined;
  const codeRaw =
    readField(error, "code") ??
    readField(error, "_tag") ??
    readField(error, "name");
  const code = typeof codeRaw === "string" ? codeRaw : undefined;
  if (status !== undefined) {
    if (
      status === 408 ||
      status === 425 ||
      status === 429 ||
      status >= 500
    ) {
      return { kind: "ambiguous", status, code };
    }
    if (status === 409) {
      return { kind: "conflict", status, code };
    }
    if (status === 404) {
      return { kind: "not_found", status, code };
    }
    if (status === 400 || status === 422) {
      return { kind: "invalid", status, code };
    }
    if (status === 401 || status === 403) {
      return { kind: "unauthorized", status, code };
    }
  }
  if (code !== undefined) {
    const lower = code.toLowerCase();
    if (
      lower.includes("timeout") ||
      lower.includes("abort") ||
      lower.includes("network") ||
      lower.includes("fetch") ||
      lower.includes("unavailable") ||
      lower.includes("econnreset") ||
      lower.includes("econnrefused")
    ) {
      return { kind: "ambiguous", status, code };
    }
    if (lower.includes("conflict") || lower.includes("already")) {
      return { kind: "conflict", status, code };
    }
    if (lower.includes("notfound") || lower.includes("not_found")) {
      return { kind: "not_found", status, code };
    }
    if (lower.includes("invalid")) {
      return { kind: "invalid", status, code };
    }
    if (lower.includes("unauthorized") || lower.includes("forbidden")) {
      return { kind: "unauthorized", status, code };
    }
  }
  return { kind: "unknown", status, code };
}

/** True when the host reported an idempotency-key conflict (409). */
export function isHandoffConflict(error: unknown): boolean {
  return classifyHandoffError(error).kind === "conflict";
}

/** Ambiguous or unknown errors are retried only with the same IDs. */
export function isAmbiguousHandoffError(error: unknown): boolean {
  const kind = classifyHandoffError(error).kind;
  return kind === "ambiguous" || kind === "unknown";
}

function readString(source: unknown, key: string): string | undefined {
  if (source === null || typeof source !== "object") {
    return undefined;
  }
  try {
    const value = (source as Record<string, unknown>)[key];
    return typeof value === "string" && value !== "" ? value : undefined;
  } catch {
    return undefined;
  }
}

function readNestedString(
  source: unknown,
  outer: string,
  inner: string,
): string | undefined {
  if (source === null || typeof source !== "object") {
    return undefined;
  }
  try {
    return readString((source as Record<string, unknown>)[outer], inner);
  } catch {
    return undefined;
  }
}

/** Maps a create response to a settlement event without trusting its shape. */
export function settleSessionCreated(
  info: unknown,
): HandoffContinuationEvent {
  return {
    type: "createSucceeded",
    sessionID: readString(info, "id") ?? "",
    directory: readNestedString(info, "location", "directory"),
    parentID: readString(info, "parentID"),
  };
}

/** Maps an accepted prompt response to a settlement event. */
export function settleSummaryQueued(
  item: unknown,
): HandoffContinuationEvent {
  return {
    type: "promptSucceeded",
    sessionID: readString(item, "sessionID") ?? "",
    messageID: readString(item, "id") ?? "",
    text: readNestedString(item, "payload", "text") ?? "",
  };
}

/** Maps a create error to a retryable or terminal settlement event. */
export function failSessionCreate(
  error: unknown,
): HandoffContinuationEvent {
  const kind = classifyHandoffError(error).kind;
  return kind === "ambiguous" || kind === "unknown"
    ? { type: "createUnknown" }
    : { type: "createFailed" };
}

/** Maps a prompt error to a retryable, missing-session, or terminal event. */
export function failSummaryQueue(
  error: unknown,
  sessionMissing = false,
): HandoffContinuationEvent {
  const kind = classifyHandoffError(error).kind;
  if (sessionMissing || kind === "not_found") {
    return { type: "promptFailed", sessionMissing: true };
  }
  return kind === "ambiguous" || kind === "unknown"
    ? { type: "promptUnknown" }
    : { type: "promptFailed" };
}

export interface HandoffContinuation {
  state(): HandoffContinuationState;
  dispatch(event: HandoffContinuationEvent): HandoffContinuationState;
}

/**
 * Small holder around the reducer. It keeps the latest state and forwards
 * emitted effects synchronously; it never executes them itself.
 */
export function createHandoffContinuation(options: {
  readonly onEffect?: (
    effect: HandoffContinuationEffect,
    state: HandoffContinuationState,
  ) => void;
  readonly onState?: (state: HandoffContinuationState) => void;
  readonly title?: string;
  readonly maxChars?: number;
  readonly maxAttempts?: number;
}): HandoffContinuation {
  let current = INITIAL_HANDOFF_CONTINUATION_STATE;
  const reductionOptions: HandoffContinuationOptions = {
    title: options.title,
    maxChars: options.maxChars,
    maxAttempts: options.maxAttempts,
  };
  return {
    state() {
      return current;
    },
    dispatch(event) {
      const reduction = reduceHandoffContinuation(
        current,
        event,
        reductionOptions,
      );
      current = reduction.state;
      options.onState?.(current);
      for (const effect of reduction.effects) {
        options.onEffect?.(effect, current);
      }
      return current;
    },
  };
}
