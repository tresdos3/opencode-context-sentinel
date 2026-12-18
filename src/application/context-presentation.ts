import type { HealthLevel } from "../domain/context";
import { percentOf } from "../domain/percent";
import {
  buildContextStatus,
  buildStatusRows,
  statusCaveat,
  type ContextStatus,
  type StatusRow,
} from "./context-status";

/** Fixed number of gauge cells; the brackets make the rendered gauge 12 chars wide. */
export const GAUGE_CELLS = 10;
/** Minimum panel content width at which labeled rows stay on one line. */
export const ROW_LAYOUT_MIN_WIDTH = 60;

export type GlyphMode = "ascii" | "unicode";

/**
 * Semantic glyphs. Every meaning also has a text label, so glyph choice is
 * decoration and never the only carrier of meaning.
 */
export interface GlyphSet {
  readonly healthy: string;
  readonly attention: string;
  readonly compaction: string;
  readonly newSession: string;
  readonly unknown: string;
  readonly handoff: string;
  readonly overflow: string;
  readonly filled: string;
  readonly empty: string;
}

export const ASCII_GLYPHS: Readonly<GlyphSet> = {
  healthy: "*",
  attention: "!",
  compaction: "v",
  newSession: ">",
  unknown: "?",
  handoff: "->",
  overflow: "+",
  filled: "#",
  empty: ".",
};

export const UNICODE_GLYPHS: Readonly<GlyphSet> = {
  healthy: "●",
  attention: "▲",
  compaction: "▼",
  newSession: "↗",
  unknown: "?",
  handoff: "→",
  overflow: "+",
  filled: "█",
  empty: "░",
};

export const CACHE_UNKNOWN_LABEL = "unknown (not reported)";
export const MODEL_UNKNOWN_LABEL = "unknown (host data unavailable)";

export function resolveGlyphs(mode: GlyphMode = "ascii"): Readonly<GlyphSet> {
  return mode === "unicode" ? UNICODE_GLYPHS : ASCII_GLYPHS;
}

export function levelGlyph(
  level: HealthLevel,
  glyphs: Readonly<GlyphSet> = ASCII_GLYPHS,
): string {
  switch (level) {
    case "healthy":
      return glyphs.healthy;
    case "attention":
      return glyphs.attention;
    case "consider_compaction":
      return glyphs.compaction;
    case "consider_new_session":
      return glyphs.newSession;
    case "unknown":
      return glyphs.unknown;
    default:
      return glyphs.unknown;
  }
}

export interface GaugeModel {
  /** Always either 10 cells in brackets or 10 question marks in brackets. */
  readonly cells: string;
  readonly filled: number | null;
  readonly total: number;
  readonly overflow: boolean;
  readonly approximate: boolean;
  readonly label: string;
  readonly available: boolean;
}

export interface PresentationOptions {
  glyphs?: Readonly<GlyphSet>;
  width?: number;
}

export interface ExpandedPanelOptions extends PresentationOptions {
  cacheLabel?: string;
  modelLabel?: string;
}

function usableWidth(width: number | undefined): number | undefined {
  if (typeof width !== "number" || !Number.isFinite(width) || width < 1) {
    return undefined;
  }
  return Math.max(1, Math.floor(width));
}

function wrapWords(text: string, width: number): string[] {
  const words = text.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return [""];
  }
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (word.length > width) {
      if (current !== "") {
        lines.push(current);
        current = "";
      }
      let rest = word;
      while (rest.length > width) {
        lines.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      current = rest;
      continue;
    }
    if (current === "") {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== "") {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

/**
 * Wraps prose to a maximum width. Explicit newlines are preserved as separate
 * lines; whitespace inside a line is collapsed. Without a usable width the
 * input lines are returned unchanged. Long unbreakable tokens are hard-split
 * only when they cannot fit; semantic notes avoid passing such tokens here.
 * Width is measured in UTF-16 code units (ASCII/default glyphs), not terminal
 * display cells.
 */
export function wrapText(text: string, width?: number): string[] {
  if (typeof text !== "string") {
    return [];
  }
  const raw = text.split("\n");
  const limit = usableWidth(width);
  if (limit === undefined) {
    return raw;
  }
  const lines: string[] = [];
  for (const line of raw) {
    if (line.trim() === "") {
      lines.push("");
      continue;
    }
    lines.push(...wrapWords(line, limit));
  }
  return lines;
}

/**
 * Truncates non-semantic decoration with an explicit ellipsis. Do not use for
 * percentages, units, sources, actions, or other meaning-bearing strings.
 */
export function truncateText(text: string, width?: number): string {
  if (typeof text !== "string") {
    return "";
  }
  const limit = usableWidth(width);
  if (limit === undefined || text.length <= limit) {
    return text;
  }
  if (limit <= 1) {
    return "…".slice(0, limit);
  }
  return `${text.slice(0, limit - 1)}…`;
}

function appendHanging(
  lines: string[],
  prefix: string,
  text: string,
  width?: number,
): void {
  const limit = usableWidth(width);
  if (limit === undefined) {
    lines.push(`${prefix}${text}`);
    return;
  }
  if (prefix.length >= limit) {
    lines.push(...wrapText(`${prefix.trim()} ${text}`, limit));
    return;
  }
  const available = limit - prefix.length;
  const chunks = wrapText(text, available);
  chunks.forEach((chunk, index) => {
    if (chunk === "") {
      lines.push("");
      return;
    }
    lines.push((index === 0 ? prefix : " ".repeat(prefix.length)) + chunk);
  });
}

function appendStackedRow(
  lines: string[],
  label: string,
  value: string,
  width?: number,
): void {
  lines.push(...wrapText(label, width));
  const limit = usableWidth(width);
  if (limit === undefined) {
    lines.push(`  ${value}`);
    return;
  }
  const indent = limit >= 4 ? "  " : "";
  const available = Math.max(1, limit - indent.length);
  for (const chunk of wrapText(value, available)) {
    lines.push(chunk === "" ? "" : indent + chunk);
  }
}

function appendRow(
  lines: string[],
  row: StatusRow,
  labelWidth: number,
  width?: number,
): void {
  const limit = usableWidth(width);
  if (limit !== undefined && limit < ROW_LAYOUT_MIN_WIDTH) {
    appendStackedRow(lines, row.label, row.value, width);
    return;
  }
  const prefix = `${row.label.padEnd(labelWidth)} `;
  if (limit !== undefined && prefix.length >= limit) {
    appendStackedRow(lines, row.label, row.value, width);
    return;
  }
  appendHanging(lines, prefix, row.value, width);
}

/**
 * Fixed 10-cell gauge derived from the same truncated percentage formatter
 * the evaluator display uses. Missing utilization yields a question-mark
 * gauge, never an empty healthy-looking one; >100% fills the gauge and marks
 * the label with `+`. The label always reports the true truncated percentage.
 */
export function buildGauge(
  status: ContextStatus,
  glyphs: Readonly<GlyphSet> = ASCII_GLYPHS,
): GaugeModel {
  const percent =
    status.utilization === undefined ? undefined : percentOf(status.utilization);
  if (percent === undefined) {
    return {
      cells: `[${glyphs.unknown.repeat(GAUGE_CELLS)}]`,
      filled: null,
      total: GAUGE_CELLS,
      overflow: false,
      approximate: false,
      label: "?",
      available: false,
    };
  }
  const approximate = status.confidence !== "measured";
  const overflow = percent > 100;
  const filled = Math.max(
    0,
    Math.min(GAUGE_CELLS, Math.floor(percent / (100 / GAUGE_CELLS))),
  );
  const suffix = status.zeroUnverified ? "?" : overflow ? glyphs.overflow : "";
  const label = `${approximate ? "~" : ""}${percent}%${suffix}`;
  const cells = `[${glyphs.filled.repeat(filled)}${glyphs.empty.repeat(
    GAUGE_CELLS - filled,
  )}]`;
  return {
    cells,
    filled,
    total: GAUGE_CELLS,
    overflow,
    approximate,
    label,
    available: true,
  };
}

function compactSourceHint(status: ContextStatus): string | undefined {
  if (status.zeroUnverified) {
    return "unverified zero";
  }
  switch (status.source) {
    case "measured":
      return status.utilization === undefined &&
        (status.usedTokens !== undefined || status.contextLimit !== undefined)
        ? "partial telemetry"
        : undefined;
    case "estimated":
      return "~ estimate";
    case "fallback":
      return "~ fallback estimate";
    case "unknown":
      return "source unknown";
    case "unavailable":
      return status.usedTokens !== undefined || status.contextLimit !== undefined
        ? "partial telemetry"
        : "unavailable";
  }
}

/**
 * Default compact right-sidebar lines. Stacked deliberately so the fixed
 * 12-character gauge survives typical narrow sidebar widths; prose lines wrap
 * when a width is supplied (width is measured in UTF-16 code units and widths
 * below 12 cannot contain the gauge). The handoff action line is only present
 * when the existing recommendation is `prepare_handoff`.
 */
export function buildCompactSidebar(
  status: ContextStatus | undefined,
  options: PresentationOptions = {},
): string[] {
  const glyphs = options.glyphs ?? ASCII_GLYPHS;
  const current = status ?? buildContextStatus({});
  const gauge = buildGauge(current, glyphs);
  const lines: string[] = [
    ...wrapText("Context Sentinel", options.width),
    gauge.cells,
    gauge.label,
    ...wrapText(
      `${levelGlyph(current.level, glyphs)} ${current.levelLabel}`,
      options.width,
    ),
  ];
  const hint = compactSourceHint(current);
  if (hint !== undefined) {
    lines.push(...wrapText(hint, options.width));
  }
  if (current.compactionInProgress) {
    lines.push(...wrapText("compaction in progress", options.width));
  }
  if (current.recommendedAction === "prepare_handoff") {
    lines.push(
      ...wrapText(`${glyphs.handoff} Prepare handoff`, options.width),
    );
  }
  return lines;
}

/** Display wording for compaction that keeps completed counts explicit. */
export function formatCompactionLabel(
  status: Pick<ContextStatus, "compactionCount" | "compactionInProgress">,
): string {
  const count =
    typeof status.compactionCount === "number" &&
    Number.isFinite(status.compactionCount) &&
    status.compactionCount > 0
      ? status.compactionCount
      : 0;
  if (count === 0) {
    return status.compactionInProgress ? "In progress" : "None";
  }
  return status.compactionInProgress
    ? `${count} completed, compaction in progress`
    : `${count} completed`;
}

function displayOrUnknown(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed === "" ? fallback : trimmed;
}

/**
 * Expanded details-panel lines. Reuses the status view-model rows plus safe
 * display-only cache/model labels; missing labels stay explicitly unknown and
 * are never inferred. Width-aware layout stacks labels below 60 columns and
 * wraps prose with hanging indentation at wider sizes.
 */
export function buildExpandedPanel(
  status: ContextStatus | undefined,
  options: ExpandedPanelOptions = {},
): string[] {
  const glyphs = options.glyphs ?? ASCII_GLYPHS;
  const current = status ?? buildContextStatus({});
  const width = usableWidth(options.width);
  const gauge = buildGauge(current, glyphs);
  const lines: string[] = [];
  const header = `${gauge.cells} ${gauge.label}  ${levelGlyph(
    current.level,
    glyphs,
  )} ${current.levelLabel}`;
  lines.push(...wrapText(header, width));

  const baseRows = buildStatusRows(current).map((row) =>
    row.label === "Compaction"
      ? { label: row.label, value: formatCompactionLabel(current) }
      : row,
  );
  const extraRows: StatusRow[] = [
    {
      label: "Cache",
      value: displayOrUnknown(options.cacheLabel, CACHE_UNKNOWN_LABEL),
    },
    {
      label: "Model",
      value: displayOrUnknown(options.modelLabel, MODEL_UNKNOWN_LABEL),
    },
  ];
  const contextIndex = baseRows.findIndex((row) => row.label === "Context");
  const rows =
    contextIndex >= 0
      ? [
          ...baseRows.slice(0, contextIndex + 1),
          ...extraRows,
          ...baseRows.slice(contextIndex + 1),
        ]
      : [...baseRows, ...extraRows];
  const caveat = statusCaveat(current);
  const allRows =
    caveat !== undefined ? [...rows, { label: "Caveat", value: caveat }] : rows;
  const labelWidth = Math.max(...allRows.map((row) => row.label.length));
  for (const row of allRows) {
    appendRow(lines, row, labelWidth, width);
  }

  lines.push("");
  lines.push(...wrapText("Why", width));
  for (const reason of current.reasons) {
    appendHanging(
      lines,
      "- ",
      `${reason.title}: ${reason.detail}`,
      width,
    );
  }
  lines.push("");
  lines.push(
    ...wrapText("ctrl+g close · /handoff prepare handoff", width),
  );
  return lines;
}
