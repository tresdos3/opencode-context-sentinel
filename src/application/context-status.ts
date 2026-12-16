import type {
  AssessmentReason,
  ContextSnapshot,
  HealthLevel,
  RecommendedAction,
  TelemetrySource,
} from "../domain/context";
import {
  evaluateContext,
  resolveUtilization,
  type EvaluatorConfig,
} from "../domain/evaluator";
import { formatPercent } from "../domain/percent";

// Compatibility re-export: the domain module is the source of this formatter.
export { formatPercent } from "../domain/percent";

/**
 * How much the displayed numbers can be trusted. Deliberately separate from
 * the raw source: a token fallback is an estimate even though it is not
 * "estimated" by the SDK.
 */
export type TelemetryConfidence = "measured" | "estimated" | "unavailable";

/** Source as displayed, including the honest "unknown" case. */
export type DisplaySource = TelemetrySource | "unknown";

/** Allowlisted, presentation-ready view of one session's context health. */
export interface ContextStatus {
  source: DisplaySource;
  confidence: TelemetryConfidence;
  sourceLabel: string;
  usedTokens?: number;
  contextLimit?: number;
  utilization?: number;
  utilizationLabel?: string;
  compactionCount?: number;
  compactionInProgress: boolean;
  level: HealthLevel;
  levelLabel: string;
  recommendedAction: RecommendedAction;
  actionLabel: string;
  /**
   * True when a measured zero follows compaction with no confirmed new
   * measurement step. A healthy assessment is then displayed as unknown
   * instead, and the numbers stay visible but marked unverified; stronger
   * signals (task completed, objective changed) keep their own assessment.
   */
  zeroUnverified: boolean;
  /** Compact footer text, e.g. `ctx 61%`, `ctx ~61%`, `ctx ?`, `ctx 86%!`, `ctx 0%?`. */
  indicator: string;
  reasons: readonly AssessmentReason[];
}

export interface StatusRow {
  readonly label: string;
  readonly value: string;
}

const SOURCE_LABELS: Record<DisplaySource, string> = {
  measured: "Measured",
  estimated: "Estimated by OpenCode",
  fallback: "Token fallback (estimate)",
  unavailable: "Unavailable",
  unknown: "Unknown source",
};

const CONFIDENCE_BY_SOURCE: Record<DisplaySource, TelemetryConfidence> = {
  measured: "measured",
  estimated: "estimated",
  fallback: "estimated",
  unavailable: "unavailable",
  unknown: "unavailable",
};

const LEVEL_LABELS: Record<HealthLevel, string> = {
  healthy: "Healthy",
  attention: "Attention",
  consider_compaction: "Consider compaction",
  consider_new_session: "Consider a new session",
  unknown: "Unknown",
};

const ACTION_LABELS: Record<RecommendedAction, string> = {
  continue: "Continue working",
  compact: "Consider compaction",
  fork: "Consider a fork (informational)",
  new_session: "Consider a new session (informational)",
  prepare_handoff: "Prepare a handoff (informational)",
  inspect: "Inspect context details",
};

/** Compact token count, e.g. `120k`, `1.2M`. Never invents precision. */
export function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value < 0) {
    return "?";
  }
  const trim = (scaled: number): string => scaled.toFixed(1).replace(/\.0$/, "");
  if (value >= 1_000_000) {
    return `${trim(value / 1_000_000)}M`;
  }
  if (value >= 1_000) {
    const thousands = value / 1_000;
    // 999_999 would otherwise read "1000k"; promote once rounding reaches 1M.
    return thousands >= 999.95 ? `${trim(value / 1_000_000)}M` : `${trim(thousands)}k`;
  }
  return String(Math.round(value));
}

/** A usable non-negative count; hostile values are treated as absent. */
function usableCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/** Only the declared TelemetrySource literals are trusted for display. */
function usableSource(value: unknown): TelemetrySource | undefined {
  switch (value) {
    case "measured":
    case "estimated":
    case "fallback":
    case "unavailable":
      return value;
    default:
      return undefined;
  }
}

/**
 * Compact indicator for the footer. Unverified zeros are overridden by the
 * caller because they need their own marker, not a healthy-looking `0%`.
 */
function buildIndicator(
  confidence: TelemetryConfidence,
  utilization: number | undefined,
  level: HealthLevel,
): string {
  if (utilization === undefined) {
    return "ctx ?";
  }
  // Anything not measured is approximate, including an unknown source.
  const approximate = confidence === "measured" ? "" : "~";
  const warning =
    level === "attention" || level === "consider_compaction" ? "!" : "";
  return `ctx ${approximate}${formatPercent(utilization)}${warning}`;
}

/**
 * Fresh unverified-zero reason. Returning a copy per status keeps a consumer
 * that mutates `status.reasons` from corrupting later statuses.
 */
function unverifiedZeroReason(): AssessmentReason {
  return {
    code: "unverified_zero_after_compaction",
    title: "Unverified zero measurement",
    detail:
      "A zero measurement after compaction has no confirmed new measurement step, so it is not treated as an empty context.",
  };
}

/**
 * Builds the display status from a snapshot. Missing telemetry stays
 * `unavailable`; it is never rounded to a healthy zero. Estimated sources are
 * always labelled as estimates, never as measured.
 *
 * A measured zero that follows a compaction is also not trusted: with no step
 * evidence in the snapshot, any compaction count makes it unverified, whether
 * the zero comes from token counts or from a resolved utilization. A healthy
 * assessment is then displayed as `unknown`/`inspect` with the provenance
 * kept intact and no estimate substituted; stronger signals keep their own
 * assessment because a zero context does not cancel them.
 */
export function buildContextStatus(input: {
  snapshot?: ContextSnapshot;
  compactionInProgress?: boolean;
  config?: EvaluatorConfig;
}): ContextStatus {
  const provided = input.snapshot !== undefined;
  const snapshot: ContextSnapshot = input.snapshot ?? {
    sessionId: "",
    observedAt: 0,
  };
  const assessment = evaluateContext(snapshot, input.config);
  const utilization = resolveUtilization(snapshot);
  // Hostile snapshot fields never reach the labels: an unknown source string
  // falls back to "unknown", and an unusable compaction count is absent.
  const source: DisplaySource = provided
    ? (usableSource(snapshot.source) ?? "unknown")
    : "unavailable";
  const confidence = CONFIDENCE_BY_SOURCE[source];
  const compactionCount = usableCount(snapshot.compactionCount);
  // A measured zero right after compaction may only mean the new measurement
  // step has not run yet. There is no step evidence in the snapshot, so any
  // compaction count makes it unverified; a resolved utilization of zero
  // counts as zero even without token counts. The snapshot is read, never
  // mutated, and no estimated total is substituted.
  const zeroUnverified =
    source === "measured" &&
    (snapshot.usedTokens === 0 || utilization === 0) &&
    (compactionCount ?? 0) > 0;
  // A completed task or a changed objective is a stronger signal than a zero
  // context, so the override only replaces a healthy assessment.
  const zeroOverride = zeroUnverified && assessment.level === "healthy";
  const level: HealthLevel = zeroOverride ? "unknown" : assessment.level;
  const recommendedAction: RecommendedAction = zeroOverride
    ? "inspect"
    : assessment.recommendedAction;

  return {
    source,
    confidence,
    sourceLabel: SOURCE_LABELS[source],
    usedTokens: snapshot.usedTokens,
    contextLimit: snapshot.contextLimit,
    utilization,
    utilizationLabel: utilization === undefined ? undefined : formatPercent(utilization),
    compactionCount,
    compactionInProgress: input.compactionInProgress === true,
    level,
    levelLabel: LEVEL_LABELS[level],
    recommendedAction,
    actionLabel: ACTION_LABELS[recommendedAction],
    zeroUnverified,
    // Never claim a number that was not resolved; buildIndicator already
    // renders an undefined utilization as `ctx ?`.
    indicator:
      zeroUnverified && utilization === 0
        ? "ctx 0%?"
        : buildIndicator(confidence, utilization, level),
    reasons: zeroOverride ? [unverifiedZeroReason()] : assessment.reasons,
  };
}

function describeContext(status: ContextStatus): string {
  const { usedTokens, contextLimit, utilization } = status;
  let value: string;
  if (usedTokens !== undefined && contextLimit !== undefined) {
    const percent = utilization === undefined ? "" : ` (${formatPercent(utilization)})`;
    value = `${formatTokens(usedTokens)} / ${formatTokens(contextLimit)}${percent}`;
  } else if (usedTokens !== undefined) {
    value = `${formatTokens(usedTokens)} tokens (window limit unknown)`;
  } else if (contextLimit !== undefined) {
    value = `window ${formatTokens(contextLimit)} (usage unknown)`;
  } else if (utilization !== undefined) {
    value = `utilization ${formatPercent(utilization)} (token counts unavailable)`;
  } else {
    value = "Unavailable";
  }
  // Keep the numbers visible, but never present a possibly stale zero as a
  // confirmed empty context.
  return status.zeroUnverified ? `${value} - unverified` : value;
}

function describeConfidence(confidence: TelemetryConfidence): string {
  switch (confidence) {
    case "measured":
      return "High (measured)";
    case "estimated":
      return "Medium (estimate)";
    case "unavailable":
      return "None";
  }
}

function describeCompaction(status: ContextStatus): string {
  const count = status.compactionCount ?? 0;
  if (count === 0) {
    return status.compactionInProgress ? "In progress" : "None";
  }
  return status.compactionInProgress ? `${count} (in progress)` : String(count);
}

/** Label/value rows for the details panel. Stable order. */
export function buildStatusRows(status: ContextStatus): StatusRow[] {
  return [
    { label: "Context", value: describeContext(status) },
    { label: "Source", value: status.sourceLabel },
    { label: "Confidence", value: describeConfidence(status.confidence) },
    { label: "Assessment", value: status.levelLabel },
    { label: "Recommendation", value: status.actionLabel },
    { label: "Compaction", value: describeCompaction(status) },
  ];
}

/**
 * One-line caveat explaining what the numbers are (or are not). Absent only
 * when the numbers are measured.
 */
export function statusCaveat(status: ContextStatus): string | undefined {
  if (status.confidence === "measured") {
    return undefined;
  }
  switch (status.source) {
    case "fallback":
      return "Derived from session token totals, not a measured context window.";
    case "estimated":
      return "Estimated by OpenCode; not a measured context window.";
    case "unavailable":
      return status.usedTokens === undefined
        ? "No context telemetry available; nothing is inferred."
        : "Partial telemetry: token usage is known but the context window limit is not, so utilization is unavailable.";
    case "unknown":
      return "The source of these numbers is unknown; treat them as unverified.";
    case "measured":
      return undefined;
  }
}
