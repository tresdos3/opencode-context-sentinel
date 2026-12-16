import type { ContextSnapshot } from "../domain/context";
import {
  buildContextStatus,
  buildStatusRows,
  statusCaveat,
  type ContextStatus,
  type StatusRow,
} from "./context-status";
import { createHandoff } from "./handoff";

/** Hard cap on a handoff draft, in UTF-16 code units. */
export const HANDOFF_MAX_CHARS = 20_000;

/** Optional user-authored fields plus the telemetry snapshot used for provenance. */
export interface HandoffPreviewInput {
  objective?: string;
  status?: string;
  decisions?: string[];
  completed?: string[];
  files?: string[];
  blockers?: string[];
  nextSteps?: string[];
  snapshot?: ContextSnapshot;
  maxLength?: number;
}

export type HandoffPreviewStatus = "open" | "confirmed" | "cancelled";

export type HandoffValidationCode = "empty" | "too_large";

/** Content check shared by the state, the confirm result and the dialog reducer. */
export interface HandoffValidation {
  ok: boolean;
  codes: readonly HandoffValidationCode[];
  length: number;
  maxLength: number;
}

/** Immutable view of one preview; every call returns a fresh copy. */
export interface HandoffPreviewState {
  status: HandoffPreviewStatus;
  generated: string;
  current: string;
  modified: boolean;
  validation: HandoffValidation;
}

export interface HandoffConfirmResult {
  ok: boolean;
  content?: string;
  validation: HandoffValidation;
}

/**
 * Small state machine around one handoff draft.
 *
 * Only `confirm` on a valid draft yields content, and once the draft is
 * confirmed or cancelled every operation is a no-op. Methods never throw and
 * never mutate the input they were built from.
 */
export interface HandoffPreview {
  state(): HandoffPreviewState;
  edit(content: string): HandoffPreviewState;
  reset(): HandoffPreviewState;
  confirm(): HandoffConfirmResult;
  cancel(): HandoffPreviewState;
}

/** Read-only provenance shown above the editor: labels and aggregates only. */
export interface HandoffProvenance {
  status: ContextStatus;
  rows: StatusRow[];
  caveat?: string;
}

export type HandoffDialogEvent = "confirm" | "cancel" | "dismiss";

export interface HandoffDialogOutcome {
  preview: HandoffPreviewState;
  close: boolean;
  confirmed?: string;
  toast?: { variant: "info" | "warning"; message: string };
}

/** Copies a string field, ignoring hostile non-string values. */
function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Copies only the string items of a list, never the caller's array. */
function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item): item is string => typeof item === "string");
}

/** Ignores a null or non-object snapshot instead of letting the evaluator throw. */
function asSnapshot(value: unknown): ContextSnapshot | undefined {
  return value !== null && typeof value === "object"
    ? (value as ContextSnapshot)
    : undefined;
}

/** A hostile maxLength falls back to the documented cap; the result is > 0. */
function resolveMaxLength(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return HANDOFF_MAX_CHARS;
  }
  const floored = Math.floor(value);
  return floored > 0 ? floored : HANDOFF_MAX_CHARS;
}

/**
 * buildContextStatus reads snapshot fields, so a throwing getter must not
 * escape. Any read failure falls back to the no-snapshot status (unavailable).
 */
function safeContextStatus(snapshot: ContextSnapshot | undefined): ContextStatus {
  try {
    return buildContextStatus({ snapshot });
  } catch {
    return buildContextStatus({});
  }
}

/**
 * One status line assembled exclusively from displayed ContextStatus fields.
 * The indicator already carries the utilization; the labels explain it.
 */
function describeStatus(status: ContextStatus): string {
  const parts = [
    status.indicator,
    status.levelLabel,
    status.actionLabel,
    `source: ${status.sourceLabel}`,
  ];
  if (status.compactionCount !== undefined && status.compactionCount > 0) {
    parts.push(`compactions: ${status.compactionCount}`);
  }
  return parts.join(" · ");
}

/** Content check: both codes can apply to one draft. */
function validate(content: string, maxLength: number): HandoffValidation {
  const codes: HandoffValidationCode[] = [];
  if (content.trim() === "") {
    codes.push("empty");
  }
  if (content.length > maxLength) {
    codes.push("too_large");
  }
  return {
    ok: codes.length === 0,
    codes,
    length: content.length,
    maxLength,
  };
}

/**
 * Builds the default draft from safe aggregates.
 *
 * The formatter is called without a snapshot on purpose: session IDs,
 * timestamps, message data and paths can never enter the generated text.
 * The session snapshot is used for provenance only.
 */
function generateDraft(input: HandoffPreviewInput): string {
  const snapshot = asSnapshot(input.snapshot);
  const provenance = buildHandoffProvenance(snapshot);
  const objective = asString(input.objective);
  const status = asString(input.status);

  return createHandoff({
    objective:
      objective !== undefined && objective.trim() !== "" ? objective : "Not specified",
    status:
      status !== undefined && status.trim() !== ""
        ? status
        : describeStatus(provenance.status),
    decisions: asStringList(input.decisions),
    completed: asStringList(input.completed),
    files: asStringList(input.files),
    blockers: asStringList(input.blockers),
    nextSteps: asStringList(input.nextSteps),
  });
}

/**
 * User-editable handoff preview.
 *
 * `generated` is the immutable draft, `current` is what the user sees. Editing
 * recomputes `modified` and validation from the content; reset restores the
 * draft. Hostile input (non-string edits, huge strings, missing fields,
 * throwing snapshot getters) is tolerated without throwing.
 */
export function createHandoffPreview(
  input: HandoffPreviewInput = {},
): HandoffPreview {
  const options: HandoffPreviewInput = input ?? {};
  const maxLength = resolveMaxLength(options.maxLength);
  const generated = generateDraft(options);

  let current = generated;
  let modified = false;
  let status: HandoffPreviewStatus = "open";

  const snapshotState = (): HandoffPreviewState => ({
    status,
    generated,
    current,
    modified,
    validation: validate(current, maxLength),
  });

  const settled = (): boolean => status !== "open";

  return {
    state: snapshotState,

    edit(content) {
      if (settled()) {
        return snapshotState();
      }
      const text = asString(content);
      if (text === undefined) {
        return snapshotState();
      }
      current = text;
      modified = current !== generated;
      return snapshotState();
    },

    reset() {
      if (settled()) {
        return snapshotState();
      }
      current = generated;
      modified = false;
      return snapshotState();
    },

    confirm() {
      const validation = validate(current, maxLength);
      if (settled() || !validation.ok) {
        return { ok: false, validation };
      }
      status = "confirmed";
      return { ok: true, content: current, validation };
    },

    cancel() {
      if (!settled()) {
        status = "cancelled";
      }
      return snapshotState();
    },
  };
}

/**
 * Provenance for the dialog header. Only labels and aggregates are returned;
 * the session ID and observation time never leave the snapshot.
 */
export function buildHandoffProvenance(
  snapshot?: ContextSnapshot,
): HandoffProvenance {
  const status = safeContextStatus(asSnapshot(snapshot));
  return {
    status,
    rows: buildStatusRows(status),
    caveat: statusCaveat(status),
  };
}

/** Human-readable reason for a rejected confirmation. */
function describeInvalid(validation: HandoffValidation): string {
  const empty = validation.codes.includes("empty");
  const tooLarge = validation.codes.includes("too_large");
  if (empty && tooLarge) {
    return `Handoff not confirmed: the draft is empty and exceeds the ${validation.maxLength} character limit.`;
  }
  if (empty) {
    return "Handoff not confirmed: the draft is empty.";
  }
  if (tooLarge) {
    return `Handoff not confirmed: the draft is ${validation.length} characters (limit ${validation.maxLength}).`;
  }
  return "Handoff not confirmed: the draft is invalid.";
}

/**
 * Maps one dialog event to the next preview state and the host actions.
 *
 * After the preview is settled every event is a no-op, so the dialog's
 * `onClose` (fired after a confirmed close) can never cancel the confirmation.
 */
export function reduceHandoffDialog(
  preview: HandoffPreview,
  event: HandoffDialogEvent,
): HandoffDialogOutcome {
  const before = preview.state();
  if (before.status !== "open") {
    return { preview: before, close: false };
  }

  switch (event) {
    case "cancel":
    case "dismiss":
      return { preview: preview.cancel(), close: true };

    case "confirm": {
      const result = preview.confirm();
      const after = preview.state();
      if (result.ok && result.content !== undefined) {
        return {
          preview: after,
          close: true,
          confirmed: result.content,
          toast: {
            variant: "info",
            message: `Handoff confirmed (${result.content.length} characters). Held in memory; nothing was sent or changed.`,
          },
        };
      }
      return {
        preview: after,
        close: false,
        toast: {
          variant: "warning",
          message: describeInvalid(result.validation),
        },
      };
    }

    default:
      // Unknown runtime values can never yield content.
      return { preview: before, close: false };
  }
}
