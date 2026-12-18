import type {
  HandoffPreviewState,
  HandoffProvenance,
  HandoffValidation,
} from "./handoff-preview";
import {
  ASCII_GLYPHS,
  buildGauge,
  formatCompactionLabel,
  levelGlyph,
  wrapText,
  type PresentationOptions,
} from "./context-presentation";

export const HANDOFF_DRAFT_NOTE =
  "Draft: template + context status only; no transcript read.";

export function describeHandoffValidity(validation: HandoffValidation): string {
  if (validation.ok) {
    return "valid";
  }
  const labels = validation.codes.map((code) =>
    code === "empty"
      ? "empty"
      : code === "too_large"
        ? "over limit"
        : "invalid",
  );
  return labels.length > 0 ? labels.join(", ") : "invalid";
}

/**
 * Read-only provenance block for the handoff dialog. It is built only from
 * the allowlisted provenance view-model and never includes session metadata.
 */
export function buildHandoffProvenanceLines(
  provenance: HandoffProvenance,
  options: PresentationOptions = {},
): string[] {
  const glyphs = options.glyphs ?? ASCII_GLYPHS;
  const status = provenance.status;
  const gauge = buildGauge(status, glyphs);
  const lines: string[] = [];
  lines.push(...wrapText("Context (read-only)", options.width));
  lines.push(
    ...wrapText(
      `${gauge.cells} ${gauge.label}  ${levelGlyph(
        status.level,
        glyphs,
      )} ${status.levelLabel} · ${status.sourceLabel}`,
      options.width,
    ),
  );
  const contextValue = provenance.rows.find(
    (row) => row.label === "Context",
  )?.value;
  const summaryParts: string[] = [];
  if (contextValue !== undefined && contextValue.trim() !== "") {
    summaryParts.push(contextValue);
  }
  summaryParts.push(`Compaction: ${formatCompactionLabel(status)}`);
  lines.push(...wrapText(summaryParts.join(" · "), options.width));
  if (provenance.caveat !== undefined && provenance.caveat.trim() !== "") {
    lines.push(
      ...wrapText(`Caveat: ${provenance.caveat}`, options.width),
    );
  }
  lines.push(...wrapText(HANDOFF_DRAFT_NOTE, options.width));
  return lines;
}

/** Counter and validity line shown beneath the editor. */
export function buildHandoffCounterLine(
  state: Pick<HandoffPreviewState, "modified" | "validation">,
): string {
  const validation = state.validation;
  return `${validation.length} / ${validation.maxLength} chars (${
    state.modified ? "edited" : "generated"
  }) - ${describeHandoffValidity(validation)}`;
}

const REVIEW_BIDI_CONTROLS: ReadonlySet<number> = new Set([
  0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066,
  0x2067, 0x2068, 0x2069,
]);
const REVIEW_LINE_SEPARATORS: ReadonlySet<number> = new Set([0x2028, 0x2029]);

function hex4(value: number): string {
  return value.toString(16).padStart(4, "0");
}

/**
 * Display-only escaping for the continuation review.
 *
 * C0 (except TAB), C1, DEL, and lone surrogates become `\uXXXX`; bidi
 * controls and line separators become `[U+XXXX]`; a literal backslash is
 * doubled so an escape-looking sequence in the payload stays unambiguous.
 * Emoji, combining marks, TAB, ordinary spaces, and every other code point
 * are preserved. The input string is never returned for queueing; callers
 * keep the frozen payload separate and unchanged.
 */
export function escapeForReview(value: string): string {
  if (typeof value !== "string") {
    return "";
  }
  let output = "";
  for (const character of Array.from(value)) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (character === "\\") {
      output += "\\\\";
    } else if (codePoint === 0x09) {
      output += character;
    } else if (
      (codePoint >= 0x00 && codePoint <= 0x1f) ||
      (codePoint >= 0x7f && codePoint <= 0x9f)
    ) {
      output += `\\u${hex4(codePoint)}`;
    } else if (REVIEW_BIDI_CONTROLS.has(codePoint)) {
      output += `[U+${hex4(codePoint).toUpperCase()}]`;
    } else if (REVIEW_LINE_SEPARATORS.has(codePoint)) {
      output += `[U+${hex4(codePoint).toUpperCase()}]`;
    } else if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      output += `\\u${hex4(codePoint)}`;
    } else {
      output += character;
    }
  }
  return output;
}

/**
 * Read-only review block for the exact frozen summary: marker header, escaped
 * body, end marker, legend, and explicit trailing-whitespace/final-newline
 * indicators. It never rewrites the payload; the caller queues the original
 * summary string.
 */
export function buildSummaryBlockLines(summary: string): string[] {
  const text = typeof summary === "string" ? summary : "";
  const rawLines = text.split("\n");
  const trailing = rawLines
    .map((line, index) => (/[ \t]+$/.test(line) ? index + 1 : 0))
    .filter((index) => index > 0);
  const body = rawLines.map((line) => escapeForReview(line));
  return [
    `--- begin summary (${text.length} chars) ---`,
    ...body,
    "--- end summary ---",
    "Legend: \\uXXXX = control · [U+XXXX] = bidi/line separator · display only; queued text unchanged.",
    `Ends with newline: ${text.endsWith("\n") ? "yes" : "no"} · lines with trailing whitespace: ${
      trailing.length > 0 ? trailing.join(", ") : "none"
    }`,
  ];
}

export type HandoffActionId = "confirm" | "new_session" | "cancel";

export interface HandoffActionDescriptor {
  readonly id: HandoffActionId;
  readonly label: string;
}

export const HANDOFF_ACTIONS: readonly HandoffActionDescriptor[] = [
  { id: "confirm", label: "Confirm draft" },
  { id: "new_session", label: "Continue in new session" },
  { id: "cancel", label: "Cancel" },
];

export interface HandoffActionOptions {
  width?: number;
  focused?: HandoffActionId;
  disabled?: boolean;
}

/**
 * Lays out the action row for a known width: one line when it fits, otherwise
 * a header followed by one action per line. The focused item is marked with
 * `>` in addition to any theme highlight. Disabled actions never show focus.
 * Width is measured in UTF-16 code units; 26 columns is the minimum width at
 * which the stacked header and labels fit.
 */
export function buildHandoffActionLines(
  options: HandoffActionOptions = {},
): string[] {
  const disabled = options.disabled === true;
  const header = disabled ? "Actions (disabled):" : "Actions (Tab from editor):";
  const focused = disabled ? undefined : options.focused;
  const flat = (action: HandoffActionDescriptor): string =>
    focused === action.id ? `> ${action.label}` : action.label;
  const lineItem = (action: HandoffActionDescriptor): string =>
    focused === action.id ? `> ${action.label}` : `  ${action.label}`;
  const candidate = `${header} ${HANDOFF_ACTIONS.map(flat).join("   ")}`;
  const width =
    typeof options.width === "number" &&
    Number.isFinite(options.width) &&
    options.width >= 1
      ? Math.max(1, Math.floor(options.width))
      : undefined;
  if (width === undefined || candidate.length <= width) {
    return [candidate];
  }
  return [header, ...HANDOFF_ACTIONS.map(lineItem)];
}

/**
 * Fixed copy retained for presentation tests. The continuation flow in
 * `handoff-continuation.ts` owns its own messages and any session action.
 */
export const HANDOFF_STATE_MESSAGES = {
  pending: [
    "[pending] Creating new session...",
    "Actions disabled until this finishes.",
  ],
  success:
    "Context Sentinel: summary queued in the new session. It runs on the next session run.",
  createFailed:
    "! Could not create a new session. Handoff draft kept here; nothing was queued.",
  promptFailed:
    "! The summary may or may not have been queued. Retry with the same IDs or open the new session. Draft is still here.",
  navigateFailed:
    "! New session created and summary inserted, but it could not be opened. Retry opening, or find it in the session list.",
  manualFallback: "Manual fallback: select the draft text and paste it yourself.",
} as const;

export type HandoffDialogSize = "medium" | "large" | "xlarge";

/**
 * Dialog widths verified in the OpenCode v2.6.1 host. The host clamps width
 * to the terminal, while `centered: true` is required for true vertical
 * centering because `show()` resets options and the default is false.
 */
export const HANDOFF_DIALOG_WIDTHS: Readonly<
  Record<HandoffDialogSize, number>
> = {
  medium: 60,
  large: 88,
  xlarge: 116,
};

export interface HandoffDialogOptions {
  readonly size: HandoffDialogSize;
  readonly centered: true;
}

export interface HandoffDialogOptionsPort {
  set(options: HandoffDialogOptions): void;
}

const DIALOG_MARGIN = 2;

/** Picks the largest dialog size that fits with a 2-column margin. */
export function resolveHandoffDialogSize(
  terminalWidth?: number,
): HandoffDialogSize {
  if (
    typeof terminalWidth !== "number" ||
    !Number.isFinite(terminalWidth) ||
    terminalWidth <= 0
  ) {
    return "xlarge";
  }
  const width = Math.floor(terminalWidth);
  if (width >= HANDOFF_DIALOG_WIDTHS.xlarge + DIALOG_MARGIN) {
    return "xlarge";
  }
  if (width >= HANDOFF_DIALOG_WIDTHS.large + DIALOG_MARGIN) {
    return "large";
  }
  return "medium";
}

/** Always includes `centered: true`; pass the result to dialog.set after show. */
export function buildHandoffDialogOptions(
  terminalWidth?: number,
): HandoffDialogOptions {
  return {
    size: resolveHandoffDialogSize(terminalWidth),
    centered: true,
  };
}

export const HANDOFF_EDITOR_MIN_HEIGHT = 1;
export const HANDOFF_EDITOR_MAX_HEIGHT = 10;

export interface HandoffDialogLayout {
  readonly options: HandoffDialogOptions;
  readonly width: number;
  readonly contentWidth: number;
  readonly provenanceLines: string[];
  readonly editorHeight: number;
  readonly verticalPadding: 0 | 1;
  readonly spacerRows: 0 | 1;
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function clampEditorHeight(value: number): number {
  return Math.min(
    HANDOFF_EDITOR_MAX_HEIGHT,
    Math.max(HANDOFF_EDITOR_MIN_HEIGHT, value),
  );
}

/**
 * Lays out the handoff dialog for a terminal size. The host overlay takes the
 * full terminal height, its dialog box is at most `terminalWidth - 2` with one
 * top padding row, and this dialog's root normally adds two vertical padding
 * rows plus one blank spacer row. Provenance lines, spacer, counter, and hint
 * therefore occupy `provenanceLines.length + 6` rows, and the editor receives
 * the rest clamped to 1..10. When that full-padding budget leaves no room for
 * even one editor row, vertical padding falls back to zero while keeping the
 * spacer (`provenanceLines.length + 5` rows, editor budget
 * `height - provenanceLines.length - 5`). If that still leaves no editor row,
 * the spacer is dropped too: fixed chrome becomes three rows (host top
 * padding, counter, hint) and the editor receives
 * `height - provenanceLines.length - 3` clamped to 1..10. At extremely short
 * heights the fixed provenance and footer content can still exceed the
 * terminal; provenance lines are never hidden or truncated to make room.
 */
export function buildHandoffDialogLayout(
  provenance: HandoffProvenance,
  terminalWidth?: number,
  terminalHeight?: number,
): HandoffDialogLayout {
  const options = buildHandoffDialogOptions(terminalWidth);
  const sizeWidth = HANDOFF_DIALOG_WIDTHS[options.size];
  const width = isPositiveFinite(terminalWidth)
    ? Math.min(sizeWidth, Math.max(1, Math.floor(terminalWidth) - 2))
    : sizeWidth;
  const contentWidth = Math.max(1, width - 2);
  const provenanceLines = buildHandoffProvenanceLines(provenance, {
    width: contentWidth,
  });
  let verticalPadding: 0 | 1 = 1;
  let spacerRows: 0 | 1 = 1;
  let editorHeight: number;
  if (isPositiveFinite(terminalHeight)) {
    const height = Math.floor(terminalHeight);
    // Fixed chrome excluding root vertical padding and spacer: host top
    // padding 1, counter 1, and hint 1.
    const fullPaddingBudget = height - provenanceLines.length - 6;
    if (fullPaddingBudget >= 1) {
      editorHeight = clampEditorHeight(fullPaddingBudget);
    } else {
      verticalPadding = 0;
      const noPaddingBudget = height - provenanceLines.length - 5;
      if (noPaddingBudget >= 1) {
        editorHeight = clampEditorHeight(noPaddingBudget);
      } else {
        spacerRows = 0;
        editorHeight = clampEditorHeight(
          height - provenanceLines.length - 3,
        );
      }
    }
  } else {
    editorHeight = HANDOFF_EDITOR_MAX_HEIGHT;
  }
  return {
    options,
    width,
    contentWidth,
    provenanceLines,
    editorHeight,
    verticalPadding,
    spacerRows,
  };
}

/**
 * Applies the options to a dialog port, swallowing host failures. Call this
 * only after `dialog.show(...)`, which resets dialog options.
 */
export function applyHandoffDialogOptions(
  port: HandoffDialogOptionsPort,
  terminalWidth?: number,
): HandoffDialogOptions | undefined {
  const options = buildHandoffDialogOptions(terminalWidth);
  try {
    if (
      port === null ||
      typeof port !== "object" ||
      typeof port.set !== "function"
    ) {
      return undefined;
    }
    port.set(options);
    return options;
  } catch {
    return undefined;
  }
}
