import { Plugin } from "@opencode/plugin/tui";
import type {
  ContentChangeEvent,
  KeyEvent,
  TextareaRenderable,
} from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import {
  buildCompactSidebar,
  buildExpandedPanel,
} from "./application/context-presentation";
import {
  buildContextStatus,
  type ContextStatus,
} from "./application/context-status";
import {
  HANDOFF_CONTINUATION_MESSAGES,
  HANDOFF_NEW_SESSION_TITLE,
  INITIAL_HANDOFF_CONTINUATION_STATE,
  createHandoffContinuation,
  failSessionCreate,
  failSummaryQueue,
  isHandoffConflict,
  settleSessionCreated,
  settleSummaryQueued,
  type HandoffContinuationEffect,
  type HandoffContinuationEvent,
  type HandoffContinuationState,
} from "./application/handoff-continuation";
import {
  applyHandoffDialogOptions,
  buildHandoffCounterLine,
  buildHandoffDialogLayout,
  buildSummaryBlockLines,
  escapeForReview,
  type HandoffDialogLayout,
} from "./application/handoff-presentation";
import {
  buildHandoffProvenance,
  createHandoffPreview,
  reduceHandoffDialog,
  type HandoffPreviewState,
} from "./application/handoff-preview";
import { createTelemetryStore } from "./application/telemetry-store";
import {
  resolveThemeRoles,
  themeColorToHex,
  type ThemeRoles,
} from "./application/theme-roles";
import { createTuiWiring } from "./tui-wiring";

const PANEL_NAME = "context-sentinel";

type SemanticColors = Readonly<Record<keyof ThemeRoles, string | undefined>>;

function toSemanticColors(roles: ThemeRoles): SemanticColors {
  return {
    title: themeColorToHex(roles.title),
    body: themeColorToHex(roles.body),
    muted: themeColorToHex(roles.muted),
    success: themeColorToHex(roles.success),
    warning: themeColorToHex(roles.warning),
    danger: themeColorToHex(roles.danger),
    info: themeColorToHex(roles.info),
    action: themeColorToHex(roles.action),
    actionFocused: themeColorToHex(roles.actionFocused),
    border: themeColorToHex(roles.border),
  };
}

/** Reads the host theme defensively; a throwing getter yields no colors. */
function readSemanticColors(readTheme: () => unknown): SemanticColors {
  let roles: ThemeRoles = {};
  try {
    roles = resolveThemeRoles(readTheme());
  } catch {
    roles = {};
  }
  return toSemanticColors(roles);
}

/** Reads a renderer dimension without letting a getter throw or return NaN. */
function readFiniteNumber(read: () => unknown): number | undefined {
  try {
    const value = read();
    return typeof value === "number" && Number.isFinite(value)
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

/** Per-request deadline; no automatic retries or polling follow it. */
const HANDOFF_REQUEST_TIMEOUT_MS = 15_000;

function handoffRequestOptions(): { signal?: AbortSignal } {
  try {
    if (
      typeof AbortSignal !== "undefined" &&
      typeof AbortSignal.timeout === "function"
    ) {
      return { signal: AbortSignal.timeout(HANDOFF_REQUEST_TIMEOUT_MS) };
    }
  } catch {
    // A host without usable AbortSignal simply gets no deadline.
  }
  return {};
}

/** High-entropy idempotency keys; the host requires ses/msg prefixes. */
function createPinnedId(prefix: "ses_" | "msg_"): string | undefined {
  try {
    const uuid: unknown = globalThis.crypto?.randomUUID?.();
    return typeof uuid === "string" && uuid !== ""
      ? `${prefix}${uuid}`
      : undefined;
  } catch {
    return undefined;
  }
}

function pinnedIds(): { sessionID: string; messageID: string } | undefined {
  const sessionID = createPinnedId("ses_");
  const messageID = createPinnedId("msg_");
  return sessionID === undefined || messageID === undefined
    ? undefined
    : { sessionID, messageID };
}

/** One short toast, never letting a host failure escape. */
function showToast(
  ui: { readonly toast: { show(options: unknown): void } },
  message: string,
  variant: "info" | "success" | "warning" | "error" = "info",
): void {
  try {
    ui.toast.show({ message, variant });
  } catch {
    // A misbehaving host must not turn a notice into an error surface.
  }
}

function levelColor(
  status: ContextStatus | undefined,
  colors: SemanticColors,
): string | undefined {
  const fallback = colors.body;
  switch (status?.level) {
    case "healthy":
      return colors.success ?? fallback;
    case "attention":
    case "consider_compaction":
    case "consider_new_session":
      return colors.warning ?? fallback;
    case "unknown":
      return colors.muted ?? fallback;
    default:
      return fallback;
  }
}

/** Compact, unobtrusive footer indicator; the panel carries the details. */
function StatusIndicator(props: {
  status: () => ContextStatus | undefined;
  colors: SemanticColors;
}): JSX.Element {
  return (
    <text fg={levelColor(props.status(), props.colors)}>
      {props.status()?.indicator ?? ""}
    </text>
  );
}

/** Top-of-sidebar summary; additive so native sidebar content stays intact. */
function SidebarContent(props: {
  status: () => ContextStatus | undefined;
  colors: SemanticColors;
}): JSX.Element {
  const lines = (): string[] => buildCompactSidebar(props.status());
  const lineColor = (index: number): string | undefined =>
    index === 0
      ? (props.colors.title ?? props.colors.body)
      : props.colors.body;
  return (
    <box flexDirection="column" gap={0} width="100%">
      {lines().map((line, index) => (
        <text fg={lineColor(index)}>{line === "" ? " " : line}</text>
      ))}
    </box>
  );
}

/** Read-only details: telemetry, its source and confidence, and the assessment. */
function DetailsPanel(props: {
  status: () => ContextStatus | undefined;
  width: number | undefined;
  colors: SemanticColors;
}): JSX.Element {
  const current = (): ContextStatus => props.status() ?? buildContextStatus({});
  // The panel box adds a 1-cell border and 1-cell padding on each side.
  const lines = (): string[] =>
    buildExpandedPanel(current(), {
      width:
        props.width === undefined
          ? undefined
          : Math.max(1, props.width - 4),
    });
  const lineColor = (line: string, index: number): string | undefined => {
    if (index === 0) {
      return props.colors.title ?? props.colors.body;
    }
    if (line.includes("ctrl+g")) {
      return props.colors.muted ?? props.colors.body;
    }
    return props.colors.body;
  };
  return (
    <box
      border
      borderStyle="rounded"
      borderColor={props.colors.border}
      title="Context Sentinel"
      titleColor={props.colors.title}
      flexDirection="column"
      width="100%"
      padding={1}
      gap={0}
    >
      {lines().map((line, index) => (
        <text fg={lineColor(line, index)}>{line === "" ? " " : line}</text>
      ))}
    </box>
  );
}

/**
 * Handoff dialog: read-only provenance above an uncontrolled editor.
 *
 * The textarea receives its value once and is never fed state back, so the
 * cursor cannot reset while typing. Only the footer line reads the signal.
 * Continuation starts only from the review phase, which renders the frozen
 * payload read-only; the queued text is exactly what is shown there.
 */
function HandoffDialog(props: {
  layout: HandoffDialogLayout;
  state: () => HandoffPreviewState;
  continuation: () => HandoffContinuationState;
  onEdit: (value: string) => void;
  onConfirm: () => void;
  registerReader: (reader: (() => string) | undefined) => void;
  colors: SemanticColors;
}): JSX.Element {
  // The editor is uncontrolled: the textarea is never fed state back.
  let editor: TextareaRenderable | undefined;
  const onContentChange = (value: string | ContentChangeEvent): void => {
    if (typeof value === "string") {
      props.onEdit(value);
      return;
    }
    // Some hosts emit an empty change event instead of the new text.
    if (editor !== undefined) {
      props.onEdit(editor.plainText);
    }
  };
  // Submit chords are handled here because terminal return bindings are not
  // reliably delivered; preventing the default stops a newline insertion.
  const onKeyDown = (event: KeyEvent): void => {
    const confirmChord =
      (event.name === "return" && (event.ctrl || event.meta)) ||
      (event.ctrl && event.name === "o");
    if (!confirmChord) {
      return;
    }
    try {
      event.preventDefault();
      event.stopPropagation();
      props.onConfirm();
    } catch {
      // A malformed event or misbehaving host must not surface an error.
    }
  };
  const provenanceColor = (line: string, index: number): string | undefined => {
    if (index === 0) {
      return props.colors.title ?? props.colors.body;
    }
    if (line.startsWith("Caveat:")) {
      return props.colors.warning ?? props.colors.body;
    }
    if (line.startsWith("Draft:")) {
      return props.colors.muted ?? props.colors.body;
    }
    return props.colors.body;
  };
  const counterColor = (state: HandoffPreviewState): string | undefined =>
    state.validation.ok
      ? (props.colors.muted ?? props.colors.body)
      : (props.colors.warning ?? props.colors.danger ?? props.colors.body);
  const hintColor = (): string | undefined =>
    props.colors.muted ?? props.colors.body;
  const warningColor = (): string | undefined =>
    props.colors.warning ?? props.colors.body;
  const editorHeight = (): number => props.layout.editorHeight;
  const phase = (): HandoffContinuationState["phase"] =>
    props.continuation().phase;
  const summary = (): string => props.continuation().summary ?? "";
  const pendingMessage = (): string | undefined => {
    switch (phase()) {
      case "creating":
        return HANDOFF_CONTINUATION_MESSAGES.pendingCreate;
      case "queuing":
        return HANDOFF_CONTINUATION_MESSAGES.pendingQueue;
      case "navigating":
        return HANDOFF_CONTINUATION_MESSAGES.pendingNavigate;
      default:
        return undefined;
    }
  };
  const retainedMessage = (): string =>
    `Payload retained (${summary().length} chars).`;

  props.registerReader(() =>
    editor !== undefined ? editor.plainText : props.state().current,
  );

  const summaryBlock = (): JSX.Element => (
    <>
      {buildSummaryBlockLines(summary()).map((line, index) => {
        const isEdge =
          index === 0 || line === "--- end summary ---";
        const isNote =
          line.startsWith("Legend:") ||
          line.startsWith("Ends with newline:");
        return (
          <text
            fg={
              isEdge
                ? (props.colors.title ?? props.colors.body)
                : isNote
                  ? (props.colors.muted ?? props.colors.body)
                  : props.colors.body
            }
          >
            {line === "" ? " " : line}
          </text>
        );
      })}
    </>
  );

  return (
    <box
      flexDirection="column"
      gap={0}
      width="100%"
      paddingLeft={1}
      paddingRight={1}
      paddingTop={props.layout.verticalPadding}
      paddingBottom={props.layout.verticalPadding}
    >
      {phase() === "idle" ? (
        <>
          {props.layout.provenanceLines.map((line, index) => (
            <text fg={provenanceColor(line, index)}>
              {line === "" ? " " : line}
            </text>
          ))}
          {props.layout.spacerRows === 1 ? <text> </text> : undefined}
          <textarea
            focused
            height={editorHeight()}
            minHeight={editorHeight()}
            maxHeight={editorHeight()}
            textColor={props.colors.body}
            focusedTextColor={props.colors.body}
            ref={(node) => {
              editor = node;
            }}
            initialValue={props.state().current}
            onContentChange={onContentChange}
            onSubmit={props.onConfirm}
            onKeyDown={onKeyDown}
          />
          <text fg={counterColor(props.state())}>
            {buildHandoffCounterLine(props.state())}
          </text>
          <text fg={hintColor()}>ctrl+o confirm · esc cancel</text>
          <text fg={hintColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.editHint}
          </text>
        </>
      ) : undefined}
      {phase() === "review" ? (
        <>
          <text fg={props.colors.title ?? props.colors.body}>
            {HANDOFF_NEW_SESSION_TITLE}
          </text>
          {summaryBlock()}
          <text fg={hintColor()}>
            Markers are display only; the text between them is queued exactly.
          </text>
          <text fg={props.colors.body}>
            {`Destination: ${escapeForReview(props.continuation().directory ?? "unknown")}`}
          </text>
          <text fg={hintColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.reviewHint}
          </text>
        </>
      ) : undefined}
      {pendingMessage() !== undefined ? (
        <>
          <text fg={props.colors.body}>{pendingMessage()}</text>
          <text fg={hintColor()}>
            This dialog stays open until the request settles.
          </text>
        </>
      ) : undefined}
      {phase() === "createUnknown" ? (
        <>
          <text fg={warningColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.createUnknown}
          </text>
          <text fg={hintColor()}>{retainedMessage()}</text>
          <text fg={hintColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.retryHint}
          </text>
        </>
      ) : undefined}
      {phase() === "queueUnknown" ? (
        <>
          <text fg={warningColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.queueUnknown}
          </text>
          <text fg={hintColor()}>{retainedMessage()}</text>
          <text fg={hintColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.retryHint}
          </text>
        </>
      ) : undefined}
      {phase() === "navigateFailed" ? (
        <>
          <text fg={warningColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.navigateFailed}
          </text>
          <text fg={hintColor()}>{retainedMessage()}</text>
          <text fg={hintColor()}>
            {HANDOFF_CONTINUATION_MESSAGES.navigateRetryHint}
          </text>
        </>
      ) : undefined}
      {phase() === "failed" || phase() === "abandoned" ? (
        <>
          <text fg={warningColor()}>
            {phase() === "abandoned"
              ? HANDOFF_CONTINUATION_MESSAGES.abandoned
              : `Context Sentinel: continuation stopped (${props.continuation().failure?.code ?? "unknown"}).`}
          </text>
          <text fg={hintColor()}>{retainedMessage()} esc close.</text>
        </>
      ) : undefined}
    </box>
  );
}

/**
 * TUI entry point.
 *
 * Glue only: the SDK-free wiring owns subscriptions and bounded telemetry, the
 * status view-model owns every displayed string, and this file only claims
 * slots, registers commands, and renders JSX.
 */
export default Plugin.define({
  id: "opencode-context-sentinel-tui",
  setup(ctx) {
    const [version, setVersion] = createSignal(0);
    const [handoffOpen, setHandoffOpen] = createSignal(false);
    const [continuationState, setContinuationState] =
      createSignal<HandoffContinuationState>(INITIAL_HANDOFF_CONTINUATION_STATE);
    const [abandonArmed, setAbandonArmed] = createSignal(false);
    let handoffConfirm: (() => void) | undefined;
    let handoffReview: (() => void) | undefined;
    let handoffContinueConfirm: (() => void) | undefined;
    let handoffRetry: (() => void) | undefined;
    let handoffBack: (() => void) | undefined;
    let handoffAbandon: (() => void) | undefined;
    let readApprovedSummary: (() => string) | undefined;
    let continuationGeneration = 0;
    const store = createTelemetryStore();
    const colors = readSemanticColors(() => ctx.theme);

    const activeSessionID = (): string | undefined => {
      try {
        const route = ctx.ui.router.current();
        return route.type === "session" ? route.sessionID : undefined;
      } catch {
        return undefined;
      }
    };

    const wiring = createTuiWiring({
      contextUsage: {
        contextUsage: (input) => ctx.client.experimental.session.contextUsage(input),
      },
      on: (type, handler) => ctx.data.on(type, handler),
      currentSessionID: activeSessionID,
      store,
      onChange: () => setVersion((value) => value + 1),
    });

    const statusFor = (sessionID: string | undefined): ContextStatus | undefined => {
      version();
      if (sessionID === undefined) {
        return undefined;
      }
      const snapshot = wiring.telemetry.snapshot(sessionID);
      if (snapshot === undefined) {
        return undefined;
      }
      return buildContextStatus({
        snapshot,
        compactionInProgress: store.get(sessionID)?.compactionInProgress,
      });
    };

    const togglePanel = (): void => {
      try {
        if (ctx.ui.panel.current()?.name === PANEL_NAME) {
          ctx.ui.panel.close();
          return;
        }
        if (activeSessionID() === undefined) {
          ctx.ui.toast.show({
            message: "Context Sentinel: open a session to see context details.",
          });
          return;
        }
        // Populate the panel before it opens; the version signal updates it.
        wiring.refreshActive();
        if (!ctx.ui.panel.open(PANEL_NAME)) {
          ctx.ui.toast.show({
            message: "Context Sentinel: the details panel is unavailable here.",
          });
        }
      } catch {
        // A misbehaving host must not turn a command into an error surface.
      }
    };

    /**
     * Opens the handoff preview dialog for the active session.
     *
     * Everything is in-memory and transient: the confirmed content is not
     * retained after the dialog closes because no destination (clipboard,
     * storage, session) is authorized.
     */
    const openHandoffPreview = (): void => {
      if (handoffOpen()) {
        showToast(ctx.ui, "Context Sentinel: a handoff dialog is already open.", "warning");
        return;
      }
      let sessionID: string | undefined;
      try {
        sessionID = activeSessionID();
      } catch {
        sessionID = undefined;
      }
      if (sessionID === undefined) {
        try {
          ctx.ui.toast.show({
            message: "Context Sentinel: open a session to prepare a handoff.",
          });
        } catch {
          // A misbehaving host must not turn a command into an error surface.
        }
        return;
      }

      // Fire and forget: the dialog may show the previous aggregates, which is
      // honest and never affects the generated text's safety.
      wiring.refreshActive();

      let snapshot: ReturnType<typeof wiring.telemetry.snapshot>;
      try {
        snapshot = wiring.telemetry.snapshot(sessionID);
      } catch {
        snapshot = undefined;
      }

      const preview = createHandoffPreview({ snapshot });
      const provenance = buildHandoffProvenance(snapshot);
      const terminalWidth = readFiniteNumber(() => ctx.renderer.width);
      const terminalHeight = readFiniteNumber(() => ctx.renderer.height);
      const layout = buildHandoffDialogLayout(
        provenance,
        terminalWidth,
        terminalHeight,
      );
      // Created when the command opens the dialog, outside the render
      // function, so edits survive dialog re-renders.
      const [previewState, setPreview] = createSignal(preview.state());
      setContinuationState(INITIAL_HANDOFF_CONTINUATION_STATE);
      setAbandonArmed(false);
      const generation = ++continuationGeneration;

      let dialogClosed = false;
      let continuation:
        | ReturnType<typeof createHandoffContinuation>
        | undefined;
      const dispatchContinuation = (event: HandoffContinuationEvent): void => {
        try {
          continuation?.dispatch(event);
        } catch {
          // A malformed event must not escape the pure reducer.
        }
      };

      const runEffect = (effect: HandoffContinuationEffect): void => {
        if (generation !== continuationGeneration) {
          return;
        }
        switch (effect.type) {
          case "createSession": {
            void (async () => {
              try {
                const info = await ctx.client.session.create(
                  {
                    id: effect.sessionID,
                    title: effect.title,
                    location: { directory: effect.directory },
                  },
                  handoffRequestOptions(),
                );
                dispatchContinuation(settleSessionCreated(info));
              } catch (error) {
                if (isHandoffConflict(error)) {
                  try {
                    const info = await ctx.client.session.get(
                      { sessionID: effect.sessionID },
                      handoffRequestOptions(),
                    );
                    dispatchContinuation(settleSessionCreated(info));
                    return;
                  } catch (verificationError) {
                    dispatchContinuation(failSessionCreate(verificationError));
                    return;
                  }
                }
                dispatchContinuation(failSessionCreate(error));
              }
            })();
            return;
          }
          case "queueSummary": {
            void (async () => {
              try {
                const queued = await ctx.client.session.prompt(
                  {
                    sessionID: effect.sessionID,
                    id: effect.messageID,
                    text: effect.text,
                    delivery: "queue",
                    resume: false,
                  },
                  handoffRequestOptions(),
                );
                dispatchContinuation(settleSummaryQueued(queued));
              } catch (error) {
                if (isHandoffConflict(error)) {
                  try {
                    const inbox = await ctx.client.session.inbox.list(
                      { sessionID: effect.sessionID },
                      handoffRequestOptions(),
                    );
                    const settlement = Array.isArray(inbox)
                      ? inbox
                          .map((item) => settleSummaryQueued(item))
                          .find(
                            (candidate) =>
                              candidate.type === "promptSucceeded" &&
                              candidate.messageID === effect.messageID,
                          )
                      : undefined;
                    if (
                      settlement !== undefined &&
                      settlement.type === "promptSucceeded"
                    ) {
                      dispatchContinuation(settlement);
                      return;
                    }
                  } catch (verificationError) {
                    dispatchContinuation(failSummaryQueue(verificationError));
                    return;
                  }
                  // The summary may already be delivered; retrying the same
                  // message ID is the documented-safe way to find out.
                  dispatchContinuation({ type: "promptUnknown" });
                  return;
                }
                dispatchContinuation(failSummaryQueue(error));
              }
            })();
            return;
          }
          case "navigate": {
            if (dialogClosed) {
              dispatchContinuation({ type: "navigateFailed" });
              return;
            }
            let opened = false;
            try {
              if (ctx.ui.tabs.enabled()) {
                ctx.ui.tabs.open(effect.sessionID);
                ctx.ui.tabs.focus(effect.sessionID);
              }
            } catch {
              // The router attempt below is still authoritative.
            }
            try {
              ctx.ui.router.navigate({
                type: "session",
                sessionID: effect.sessionID,
              });
              const route = ctx.ui.router.current();
              opened =
                route.type === "session" &&
                route.sessionID === effect.sessionID;
            } catch {
              opened = false;
            }
            dispatchContinuation(
              opened
                ? { type: "navigateSucceeded" }
                : { type: "navigateFailed" },
            );
            return;
          }
          case "notice": {
            showToast(ctx.ui, effect.message, effect.tone);
            return;
          }
          case "close": {
            setHandoffOpen(false);
            try {
              ctx.ui.dialog.clear();
            } catch {
              // The dialog is already closed or the host is misbehaving.
            }
            return;
          }
        }
      };

      continuation = createHandoffContinuation({
        title: HANDOFF_NEW_SESSION_TITLE,
        onState: (state) => {
          if (generation !== continuationGeneration) {
            return;
          }
          setContinuationState(state);
        },
        onEffect: runEffect,
      });

      const enterReview = (): void => {
        setAbandonArmed(false);
        const current = continuation?.state();
        if (current !== undefined && current.phase !== "idle") {
          return;
        }
        let directory: string | undefined;
        try {
          directory = ctx.data.session.get(sessionID)?.location?.directory;
        } catch {
          directory = undefined;
        }
        if (typeof directory !== "string" || directory.trim() === "") {
          showToast(
            ctx.ui,
            HANDOFF_CONTINUATION_MESSAGES.directoryUnavailable,
            "warning",
          );
          return;
        }
        const ids = pinnedIds();
        if (ids === undefined) {
          showToast(
            ctx.ui,
            "Context Sentinel: could not generate pinned IDs; continuation is disabled.",
            "warning",
          );
          return;
        }
        const approved = readApprovedSummary?.() ?? preview.state().current;
        dispatchContinuation({
          type: "start",
          summary: approved,
          directory,
          sourceSessionID: sessionID,
          ...ids,
        });
      };

      const confirm = (): void => {
        try {
          const outcome = reduceHandoffDialog(preview, "confirm");
          // Clear first so a throwing toast cannot leave the dialog open.
          if (outcome.close) {
            handoffConfirm = undefined;
            setHandoffOpen(false);
            ctx.ui.dialog.clear();
          }
          if (outcome.toast !== undefined) {
            ctx.ui.toast.show({
              message: outcome.toast.message,
              variant: outcome.toast.variant,
            });
          }
        } catch {
          // A misbehaving host must not turn a command into an error surface.
        }
      };

      const onClose = (): void => {
        if (generation !== continuationGeneration) {
          return;
        }
        continuationGeneration += 1;
        dialogClosed = true;
        const phase = continuation?.state().phase;
        if (
          phase === "creating" ||
          phase === "queuing" ||
          phase === "navigating"
        ) {
          showToast(ctx.ui, HANDOFF_CONTINUATION_MESSAGES.blocked, "warning");
        } else if (phase === "createUnknown" || phase === "queueUnknown") {
          showToast(
            ctx.ui,
            "Context Sentinel: closing loses the pinned IDs; the draft was kept only in memory.",
            "warning",
          );
        }
        handoffConfirm = undefined;
        handoffReview = undefined;
        handoffContinueConfirm = undefined;
        handoffRetry = undefined;
        handoffBack = undefined;
        handoffAbandon = undefined;
        readApprovedSummary = undefined;
        setHandoffOpen(false);
        setAbandonArmed(false);
        setContinuationState(INITIAL_HANDOFF_CONTINUATION_STATE);
        try {
          // After a confirmed close the reducer is a no-op, so this cannot
          // cancel the confirmation.
          const outcome = reduceHandoffDialog(preview, "dismiss");
          if (outcome.toast !== undefined) {
            ctx.ui.toast.show({
              message: outcome.toast.message,
              variant: outcome.toast.variant,
            });
          }
        } catch {
          // A misbehaving host must not turn a command into an error surface.
        }
      };

      try {
        ctx.ui.dialog.show(
          () => (
            <HandoffDialog
              layout={layout}
              state={previewState}
              continuation={continuationState}
              onEdit={(value) => setPreview(preview.edit(value))}
              onConfirm={confirm}
              registerReader={(reader) => {
                readApprovedSummary = reader;
              }}
              colors={colors}
            />
          ),
          onClose,
        );
        handoffConfirm = confirm;
        handoffReview = enterReview;
        handoffContinueConfirm = () =>
          dispatchContinuation({ type: "confirm" });
        handoffRetry = () => {
          const phase = continuation?.state().phase;
          setAbandonArmed(false);
          if (phase === "createUnknown") {
            dispatchContinuation({ type: "retryCreate" });
          } else if (phase === "queueUnknown") {
            dispatchContinuation({ type: "retryPrompt" });
          } else if (phase === "navigateFailed") {
            dispatchContinuation({ type: "retryNavigate" });
          }
        };
        handoffBack = () => {
          setAbandonArmed(false);
          dispatchContinuation({ type: "back" });
        };
        handoffAbandon = () => {
          setAbandonArmed(false);
          dispatchContinuation({ type: "abandon" });
        };
        setHandoffOpen(true);
        // show() resets the dialog options, so the size and centering are set
        // afterwards.
        applyHandoffDialogOptions(ctx.ui.dialog, terminalWidth);
      } catch {
        continuationGeneration += 1;
        handoffConfirm = undefined;
        handoffReview = undefined;
        handoffContinueConfirm = undefined;
        handoffRetry = undefined;
        handoffBack = undefined;
        handoffAbandon = undefined;
        readApprovedSummary = undefined;
        setHandoffOpen(false);
        setAbandonArmed(false);
        setContinuationState(INITIAL_HANDOFF_CONTINUATION_STATE);
        // A misbehaving host must not turn a command into an error surface.
      }
    };

    try {
      ctx.keymap.layer(() => ({
        mode: "global",
        priority: 10,
        commands: [
          {
            id: "context-sentinel.details",
            title: "Context Sentinel: context details",
            group: "Context Sentinel",
            bind: "ctrl+g",
            palette: true,
            slash: { name: "context" },
            run: () => {
              togglePanel();
            },
          },
          {
            id: "context-sentinel.handoff",
            title: "Context Sentinel: handoff preview",
            group: "Context Sentinel",
            palette: true,
            slash: { name: "handoff" },
            run: () => {
              openHandoffPreview();
            },
          },
        ],
        bindings: ["context-sentinel.details"],
      }));
    } catch {
      // Commands are optional; the indicator and panel still work.
    }

    // The host's global `open.menu` binding intercepts ctrl+o unless a higher
    // modal layer claims it while the handoff dialog is open. This layer is
    // dialog-scoped, never global. The textarea onKeyDown handler remains a
    // fallback if this keymap layer is unavailable.
    const guardKey = (event: KeyEvent | undefined): void => {
      try {
        event?.preventDefault();
        event?.stopPropagation();
      } catch {
        // A malformed event must not surface an error.
      }
    };
    try {
      ctx.keymap.layer(() => {
        const phase = continuationState().phase;
        const inFlight =
          phase === "creating" ||
          phase === "queuing" ||
          phase === "navigating";
        const retryable =
          phase === "createUnknown" ||
          phase === "queueUnknown" ||
          phase === "navigateFailed";
        return {
          mode: "modal",
          priority: 2,
          enabled: handoffOpen(),
          commands: [
            {
              id: "context-sentinel.handoff.confirm",
              title: "Context Sentinel: confirm handoff or continuation",
              group: "Context Sentinel",
              bind: "ctrl+o",
              run: (_input, event) => {
                guardKey(event);
                if (phase === "review") {
                  handoffContinueConfirm?.();
                  return;
                }
                if (retryable) {
                  handoffRetry?.();
                  return;
                }
                if (inFlight) {
                  showToast(
                    ctx.ui,
                    HANDOFF_CONTINUATION_MESSAGES.blocked,
                    "warning",
                  );
                  return;
                }
                if (phase === "idle") {
                  handoffConfirm?.();
                }
              },
            },
            {
              id: "context-sentinel.handoff.review",
              title: "Context Sentinel: review continuation payload",
              group: "Context Sentinel",
              bind: "ctrl+n",
              enabled: phase === "idle",
              run: (_input, event) => {
                guardKey(event);
                handoffReview?.();
              },
            },
            {
              id: "context-sentinel.handoff.retry",
              title: "Context Sentinel: retry the failed step",
              group: "Context Sentinel",
              bind: "ctrl+r",
              enabled: retryable,
              run: (_input, event) => {
                guardKey(event);
                handoffRetry?.();
              },
            },
            {
              id: "context-sentinel.handoff.escape",
              title: "Context Sentinel: back or abandon",
              group: "Context Sentinel",
              bind: "escape",
              enabled: phase === "review" || inFlight || retryable,
              run: (_input, event) => {
                guardKey(event);
                if (phase === "review") {
                  handoffBack?.();
                  return;
                }
                if (inFlight) {
                  showToast(
                    ctx.ui,
                    HANDOFF_CONTINUATION_MESSAGES.blocked,
                    "warning",
                  );
                  return;
                }
                if (retryable) {
                  if (!abandonArmed()) {
                    setAbandonArmed(true);
                    showToast(
                      ctx.ui,
                      HANDOFF_CONTINUATION_MESSAGES.confirmAbandon,
                      "warning",
                    );
                    return;
                  }
                  setAbandonArmed(false);
                  handoffAbandon?.();
                }
              },
            },
            {
              id: "context-sentinel.handoff.hold",
              title: "Context Sentinel: keep the dialog open",
              group: "Context Sentinel",
              bind: "ctrl+c",
              enabled: inFlight,
              run: (_input, event) => {
                guardKey(event);
                showToast(
                  ctx.ui,
                  HANDOFF_CONTINUATION_MESSAGES.blocked,
                  "warning",
                );
              },
            },
          ],
        };
      });
    } catch {
      // The textarea key handler remains a fallback without the modal layer.
    }

    const disposeSlots: Array<() => void> = [];
    const claim = (register: () => () => void): void => {
      try {
        disposeSlots.push(register());
      } catch {
        // The UI is optional; keep whatever claims succeeded.
      }
    };

    claim(() =>
      ctx.ui.slot({
        prepend: "sidebar.content",
        render: (input) => (
          <SidebarContent
            status={() => statusFor(input.sessionID)}
            colors={colors}
          />
        ),
      }),
    );

    claim(() =>
      ctx.ui.slot({
        append: "prompt.footer.status",
        render: (input) => (
          <StatusIndicator
            status={() => statusFor(input.sessionID)}
            colors={colors}
          />
        ),
      }),
    );

    claim(() =>
      ctx.ui.slot({
        append: "session.panel",
        render: (input) => (
          <>
            {input.name === PANEL_NAME ? (
              <DetailsPanel
                status={() => statusFor(input.sessionID)}
                width={input.width}
                colors={colors}
              />
            ) : undefined}
          </>
        ),
      }),
    );

    wiring.refreshActive();

    return () => {
      try {
        for (const dispose of disposeSlots) {
          try {
            dispose();
          } catch {
            // Keep releasing the remaining slot claims.
          }
        }
      } finally {
        wiring.cleanup();
      }
    };
  },
});
