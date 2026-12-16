import { describe, expect, it } from "vitest";
import {
  buildContextStatus,
  buildStatusRows,
  formatPercent,
  formatTokens,
  statusCaveat,
} from "../../src/application/context-status";
import type { ContextSnapshot } from "../../src/domain/context";
import { resolveUtilization } from "../../src/domain/evaluator";

const OBSERVED_AT = 1_700_000_000_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return { sessionId: "ses_status", observedAt: OBSERVED_AT, ...overrides };
}

describe("formatting", () => {
  it("formats token counts compactly without inventing precision", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(120_000)).toBe("120k");
    expect(formatTokens(123_456)).toBe("123.5k");
    expect(formatTokens(999_949)).toBe("999.9k");
    expect(formatTokens(999_999)).toBe("1M");
    expect(formatTokens(1_234_567)).toBe("1.2M");
    expect(formatTokens(Number.NaN)).toBe("?");
    expect(formatTokens(-1)).toBe("?");
  });

  it("truncates percentages and rejects unusable values", () => {
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.615)).toBe("61%");
    expect(formatPercent(0.699)).toBe("69%");
    expect(formatPercent(0.7)).toBe("70%");
    expect(formatPercent(1.5)).toBe("150%");
    expect(formatPercent(Number.NaN)).toBe("?");
    expect(formatPercent(-0.1)).toBe("?");
    expect(formatPercent(Number.MAX_VALUE)).toBe("?");
  });
});

describe("measured telemetry", () => {
  it("labels a measured snapshot as measured and evaluates it", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    });

    expect(status.source).toBe("measured");
    expect(status.confidence).toBe("measured");
    expect(status.sourceLabel).toBe("Measured");
    expect(status.utilization).toBe(0.6);
    expect(status.utilizationLabel).toBe("60%");
    expect(status.indicator).toBe("ctx 60%");
    expect(status.level).toBe("healthy");
    expect(status.actionLabel).toBe("Continue working");
    expect(statusCaveat(status)).toBeUndefined();
  });

  it("flags high utilization without claiming reasoning degradation", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 172_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    });

    expect(status.level).toBe("consider_compaction");
    expect(status.indicator).toBe("ctx 86%!");
    expect(status.actionLabel).toBe("Consider compaction");
    expect(status.reasons.map((reason) => reason.code)).toContain(
      "high_context_utilization",
    );

    const words = status.reasons
      .map((reason) => `${reason.title} ${reason.detail}`)
      .join(" ");
    expect(words).not.toMatch(/forget|degrad|memory loss|reasoning/i);
  });

  it("marks attention between the thresholds", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 144_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    });

    expect(status.level).toBe("attention");
    expect(status.indicator).toBe("ctx 72%!");
  });

  it("uses an explicit utilization over the token ratio", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 10,
        contextLimit: 100,
        utilization: 0.9,
        source: "measured",
      }),
    });

    expect(status.indicator).toBe("ctx 90%!");
    expect(status.level).toBe("consider_compaction");
  });

  it("ignores an invalid explicit utilization instead of fabricating one", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 10,
        contextLimit: 100,
        utilization: Number.NaN,
        source: "measured",
      }),
    });

    expect(status.utilization).toBeUndefined();
    expect(status.indicator).toBe("ctx ?");
    expect(status.level).toBe("unknown");
  });
});

describe("estimated telemetry is never presented as measured", () => {
  it("marks SDK-estimated numbers with a tilde and a caveat", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "estimated",
      }),
    });

    expect(status.confidence).toBe("estimated");
    expect(status.sourceLabel).toBe("Estimated by OpenCode");
    expect(status.indicator).toBe("ctx ~60%");
    expect(statusCaveat(status)).toMatch(/estimated/i);
  });

  it("marks token-fallback numbers as an estimate with its own caveat", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 95_000,
        contextLimit: 200_000,
        source: "fallback",
      }),
    });

    expect(status.confidence).toBe("estimated");
    expect(status.sourceLabel).toBe("Token fallback (estimate)");
    expect(status.indicator).toBe("ctx ~47%");
    expect(statusCaveat(status)).toMatch(/token totals/i);
  });

  it("shows no percentage for a fallback without a known window limit", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ usedTokens: 95_000, source: "fallback" }),
    });

    expect(status.usedTokens).toBe(95_000);
    expect(status.utilization).toBeUndefined();
    expect(status.indicator).toBe("ctx ?");
  });
});

describe("unavailable telemetry", () => {
  it("stays unavailable and never rounds missing data to a healthy zero", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ source: "unavailable" }),
    });

    expect(status.usedTokens).toBeUndefined();
    expect(status.utilization).toBeUndefined();
    expect(status.indicator).toBe("ctx ?");
    expect(status.level).toBe("unknown");
    expect(status.actionLabel).toBe("Inspect context details");
    expect(statusCaveat(status)).toMatch(/no context telemetry/i);
  });

  it("treats a missing snapshot as unavailable", () => {
    const status = buildContextStatus({});

    expect(status.indicator).toBe("ctx ?");
    expect(status.level).toBe("unknown");
    expect(status.usedTokens).toBeUndefined();
    expect(status.source).toBe("unavailable");
    expect(status.sourceLabel).toBe("Unavailable");
    expect(statusCaveat(status)).toMatch(/no context telemetry/i);
  });

  it("does not claim a source when the snapshot has none", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ usedTokens: 10, contextLimit: 100 }),
    });

    expect(status.source).toBe("unknown");
    expect(status.confidence).toBe("unavailable");
    expect(status.sourceLabel).toBe("Unknown source");
    expect(status.indicator).toBe("ctx ~10%");
    expect(statusCaveat(status)).toMatch(/unknown/i);
  });

  it("refuses a ratio whose percentage would not be finite", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: Number.MAX_VALUE,
        contextLimit: 0.5,
        source: "measured",
      }),
    });

    expect(status.utilization).toBeUndefined();
    expect(status.indicator).toBe("ctx ?");
    expect(status.reasons.map((reason) => reason.detail).join(" ")).not.toContain(
      "Infinity",
    );
  });
});

describe("details rows", () => {
  it("lists the allowlisted fields in a stable order", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        compactionCount: 2,
        source: "measured",
      }),
      compactionInProgress: true,
    });

    expect(buildStatusRows(status)).toStrictEqual([
      { label: "Context", value: "120k / 200k (60%)" },
      { label: "Source", value: "Measured" },
      { label: "Confidence", value: "High (measured)" },
      { label: "Assessment", value: "Healthy" },
      { label: "Recommendation", value: "Continue working" },
      { label: "Compaction", value: "2 (in progress)" },
    ]);
  });

  it("shows unavailable rows without numbers", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ source: "unavailable" }),
    });

    expect(buildStatusRows(status)).toStrictEqual([
      { label: "Context", value: "Unavailable" },
      { label: "Source", value: "Unavailable" },
      { label: "Confidence", value: "None" },
      { label: "Assessment", value: "Unknown" },
      { label: "Recommendation", value: "Inspect context details" },
      { label: "Compaction", value: "None" },
    ]);
  });

  it("keeps a known limit visible when usage is missing", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ contextLimit: 200_000, source: "unavailable" }),
    });

    expect(buildStatusRows(status)[0]).toStrictEqual({
      label: "Context",
      value: "window 200k (usage unknown)",
    });
  });

  it("shows an explicit utilization even without token counts", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ utilization: 0.9, source: "measured" }),
    });

    expect(status.indicator).toBe("ctx 90%!");
    expect(buildStatusRows(status)[0]).toStrictEqual({
      label: "Context",
      value: "utilization 90% (token counts unavailable)",
    });
  });
});

describe("resolveUtilization", () => {
  it("prefers an explicit utilization and validates the token ratio", () => {
    expect(
      resolveUtilization(
        snapshot({ usedTokens: 10, contextLimit: 100, utilization: 0.5 }),
      ),
    ).toBe(0.5);
    expect(resolveUtilization(snapshot({ usedTokens: 10, contextLimit: 100 }))).toBeCloseTo(
      0.1,
    );
    expect(resolveUtilization(snapshot({ usedTokens: 10 }))).toBeUndefined();
    expect(
      resolveUtilization(snapshot({ usedTokens: -1, contextLimit: 100 })),
    ).toBeUndefined();
  });
});

describe("informational recommendations", () => {
  it("maps a completed task to an informational new-session hint only", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 10,
        contextLimit: 100,
        taskCompleted: true,
        source: "measured",
      }),
    });

    expect(status.level).toBe("consider_new_session");
    expect(status.actionLabel).toBe("Prepare a handoff (informational)");
    expect(status.actionLabel).not.toMatch(/fork now|create|switch/i);
    // Task completion is not context pressure, so the indicator stays plain.
    expect(status.indicator).toBe("ctx 10%");
  });
});

describe("unverified zero after compaction", () => {
  it("overrides a measured zero with an unverified unknown when a compaction is recorded", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    });

    expect(status.zeroUnverified).toBe(true);
    expect(status.level).toBe("unknown");
    expect(status.recommendedAction).toBe("inspect");
    expect(status.indicator).toBe("ctx 0%?");
    expect(status.reasons).toHaveLength(1);
    expect(status.reasons[0]?.code).toBe("unverified_zero_after_compaction");

    const context = buildStatusRows(status).find((row) => row.label === "Context");
    expect(context?.value.endsWith(" - unverified")).toBe(true);
  });

  it("keeps a measured zero healthy when no compaction is recorded", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        source: "measured",
      }),
    });

    expect(status.zeroUnverified).toBe(false);
    expect(status.level).toBe("healthy");
    expect(status.indicator).toBe("ctx 0%");
    expect(status.reasons.map((reason) => reason.code)).not.toContain(
      "unverified_zero_after_compaction",
    );

    const context = buildStatusRows(status).find((row) => row.label === "Context");
    expect(context?.value).toBe("0 / 160k (0%)");
    expect(context?.value).not.toMatch(/unverified/);
  });

  it("applies the policy only to measured sources, so an estimated zero stays healthy", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "estimated",
      }),
    });

    // Documented outcome: the unverified-zero policy is measured-only, so an
    // estimated zero is not treated as a suspect measurement and the
    // evaluator's true-zero assessment stands (healthy, with a tilde marker).
    expect(status.zeroUnverified).toBe(false);
    expect(status.level).toBe("healthy");
    expect(status.indicator).toBe("ctx ~0%");
  });

  it("does not flag non-zero measured usage even after compaction", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 4_960,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    });

    expect(status.zeroUnverified).toBe(false);
    expect(status.level).toBe("healthy");
    expect(status.indicator).toBe("ctx 3%");
  });

  it("does not mutate the input snapshot", () => {
    const input = snapshot({
      usedTokens: 0,
      contextLimit: 160_000,
      compactionCount: 1,
      source: "measured",
    });
    const before = { ...input };

    buildContextStatus({ snapshot: input });

    expect(input).toStrictEqual(before);
  });
});
