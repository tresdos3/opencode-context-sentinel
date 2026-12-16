import { Plugin } from "@opencode/plugin/tui";
import type {
  ContentChangeEvent,
  KeyEvent,
  TextareaRenderable,
} from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { createSignal } from "solid-js";
import {
  buildContextStatus,
  buildStatusRows,
  statusCaveat,
  type ContextStatus,
} from "./application/context-status";
import {
  buildHandoffProvenance,
  createHandoffPreview,
  reduceHandoffDialog,
  type HandoffPreviewState,
  type HandoffProvenance,
  type HandoffValidation,
} from "./application/handoff-preview";
import { createTelemetryStore } from "./application/telemetry-store";
import { createTuiWiring } from "./tui-wiring";

const PANEL_NAME = "context-sentinel";

/** Compact, unobtrusive footer indicator; the panel carries the details. */
function StatusIndicator(props: { status: () => ContextStatus | undefined }): JSX.Element {
  return <text>{props.status()?.indicator ?? ""}</text>;
}

/** Read-only details: telemetry, its source and confidence, and the assessment. */
function DetailsPanel(props: { status: () => ContextStatus | undefined }): JSX.Element {
  const current = (): ContextStatus => props.status() ?? buildContextStatus({});
  return (
    <box
      border
      borderStyle="rounded"
      title="Context Sentinel"
      flexDirection="column"
      width="100%"
      padding={1}
      gap={0}
    >
      <text>{current().indicator}</text>
      {buildStatusRows(current()).map((row) => (
        <text>
          {row.label}: {row.value}
        </text>
      ))}
      <text> </text>
      {current().reasons.map((reason) => (
        <text>
          - {reason.title}: {reason.detail}
        </text>
      ))}
      <text> </text>
      <text>{statusCaveat(current()) ?? ""}</text>
      <text> </text>
      <text>ctrl+g toggles this panel</text>
    </box>
  );
}

/** Short validity label for the footer line under the editor. */
function describeValidity(validation: HandoffValidation): string {
  if (validation.ok) {
    return "valid";
  }
  return validation.codes
    .map((code) => (code === "empty" ? "empty" : "over limit"))
    .join(", ");
}

/**
 * Handoff dialog: read-only provenance above an uncontrolled editor.
 *
 * The textarea receives its value once and is never fed state back, so the
 * cursor cannot reset while typing. Only the footer line reads the signal.
 */
function HandoffDialog(props: {
  generated: string;
  provenance: HandoffProvenance;
  state: () => HandoffPreviewState;
  onEdit: (value: string) => void;
  onConfirm: () => void;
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

  return (
    <box flexDirection="column" gap={0} width="100%" padding={1}>
      <text>{props.provenance.status.indicator}</text>
      {props.provenance.rows.map((row) => (
        <text>
          {row.label}: {row.value}
        </text>
      ))}
      {props.provenance.caveat !== undefined ? (
        <text>{props.provenance.caveat}</text>
      ) : undefined}
      <text> </text>
      <textarea
        focused
        minHeight={10}
        ref={(node) => {
          editor = node;
        }}
        initialValue={props.generated}
        onContentChange={onContentChange}
        onSubmit={props.onConfirm}
        onKeyDown={onKeyDown}
      />
      <text>
        {props.state().current.length} / {props.state().validation.maxLength} chars
        {props.state().modified ? " (edited)" : " (generated)"} -{" "}
        {describeValidity(props.state().validation)}
      </text>
      <text>ctrl+o confirm · esc cancel</text>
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
    const store = createTelemetryStore();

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
      const generated = preview.state().generated;
      // Created when the command opens the dialog, outside the render
      // function, so edits survive dialog re-renders.
      const [previewState, setPreview] = createSignal(preview.state());

      const confirm = (): void => {
        try {
          const outcome = reduceHandoffDialog(preview, "confirm");
          // Clear first so a throwing toast cannot leave the dialog open.
          if (outcome.close) {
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
              generated={generated}
              provenance={provenance}
              state={previewState}
              onEdit={(value) => setPreview(preview.edit(value))}
              onConfirm={confirm}
            />
          ),
          onClose,
        );
        // show() resets the dialog options, so the size is set afterwards.
        ctx.ui.dialog.set({ size: "xlarge" });
      } catch {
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
        append: "prompt.footer.status",
        render: (input) => <StatusIndicator status={() => statusFor(input.sessionID)} />,
      }),
    );

    claim(() =>
      ctx.ui.slot({
        append: "session.panel",
        render: (input) => (
          <>
            {input.name === PANEL_NAME ? (
              <DetailsPanel status={() => statusFor(input.sessionID)} />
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
