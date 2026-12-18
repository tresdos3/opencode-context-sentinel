import { describe, expect, it } from "vitest";
import {
  ASCII_GLYPHS,
  CACHE_UNKNOWN_LABEL,
  GAUGE_CELLS,
  MODEL_UNKNOWN_LABEL,
  ROW_LAYOUT_MIN_WIDTH,
  UNICODE_GLYPHS,
  buildCompactSidebar,
  buildExpandedPanel,
  buildGauge,
  formatCompactionLabel,
  levelGlyph,
  resolveGlyphs,
  truncateText,
  wrapText,
  type GlyphMode,
} from "../../src/application/context-presentation";
import {
  buildContextStatus,
  type ContextStatus,
} from "../../src/application/context-status";
import type { ContextSnapshot } from "../../src/domain/context";

const OBSERVED_AT = 1_700_000_000_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return {
    sessionId: "ses_presentation_fixture",
    observedAt: OBSERVED_AT,
    ...overrides,
  };
}

function utilizationStatus(
  utilization: number,
  overrides: Partial<ContextSnapshot> = {},
): ContextStatus {
  return buildContextStatus({
    snapshot: snapshot({ utilization, source: "measured", ...overrides }),
  });
}

function measuredStatus(
  overrides: Partial<ContextSnapshot> = {},
): ContextStatus {
  return buildContextStatus({
    snapshot: snapshot({
      usedTokens: 120_000,
      contextLimit: 200_000,
      source: "measured",
      ...overrides,
    }),
  });
}

function taskCompletedStatus(): ContextStatus {
  return buildContextStatus({
    snapshot: snapshot({
      usedTokens: 10_000,
      contextLimit: 100_000,
      source: "measured",
      taskCompleted: true,
    }),
  });
}

describe("gauge", () => {
  it("is a fixed 10-cell, 12-character bracketed gauge", () => {
    expect(GAUGE_CELLS).toBe(10);
    const gauges = [
      buildGauge(measuredStatus()),
      buildGauge(utilizationStatus(1.23)),
      buildGauge(buildContextStatus({})),
      buildGauge(measuredStatus(), UNICODE_GLYPHS),
    ];
    for (const gauge of gauges) {
      expect(gauge.cells).toHaveLength(12);
      expect(gauge.cells.startsWith("[")).toBe(true);
      expect(gauge.cells.endsWith("]")).toBe(true);
      expect(gauge.total).toBe(10);
    }
  });

  it("places fill boundaries without ever rounding up", () => {
    const cases = [
      { utilization: 0, label: "0%", filled: 0, cells: "[..........]", overflow: false },
      { utilization: 0.099, label: "9%", filled: 0, cells: "[..........]", overflow: false },
      { utilization: 0.1, label: "10%", filled: 1, cells: "[#.........]", overflow: false },
      { utilization: 0.699, label: "69%", filled: 6, cells: "[######....]", overflow: false },
      { utilization: 0.7, label: "70%", filled: 7, cells: "[#######...]", overflow: false },
      { utilization: 0.849, label: "84%", filled: 8, cells: "[########..]", overflow: false },
      { utilization: 0.85, label: "85%", filled: 8, cells: "[########..]", overflow: false },
      { utilization: 0.99, label: "99%", filled: 9, cells: "[#########.]", overflow: false },
      { utilization: 1, label: "100%", filled: 10, cells: "[##########]", overflow: false },
      { utilization: 1.23, label: "123%+", filled: 10, cells: "[##########]", overflow: true },
    ];
    for (const item of cases) {
      const status = utilizationStatus(item.utilization);
      const gauge = buildGauge(status);
      expect(status.utilization).toBe(item.utilization);
      expect(gauge).toStrictEqual({
        cells: item.cells,
        filled: item.filled,
        total: 10,
        overflow: item.overflow,
        approximate: false,
        label: item.label,
        available: true,
      });
    }
  });

  it("renders a question-mark gauge for missing, unavailable, NaN and huge utilization", () => {
    const statuses = [
      buildContextStatus({}),
      buildContextStatus({ snapshot: snapshot({ source: "unavailable" }) }),
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: 10,
          contextLimit: 100,
          utilization: Number.NaN,
          source: "measured",
        }),
      }),
      buildContextStatus({
        snapshot: snapshot({
          utilization: Number.POSITIVE_INFINITY,
          source: "measured",
        }),
      }),
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: Number.MAX_VALUE,
          contextLimit: 0.5,
          source: "measured",
        }),
      }),
      buildContextStatus({
        snapshot: snapshot({
          utilization: Number.MAX_VALUE,
          source: "measured",
        }),
      }),
    ];
    for (const status of statuses.slice(0, -1)) {
      expect(status.utilization).toBeUndefined();
    }
    expect(statuses.at(-1)?.utilization).toBe(Number.MAX_VALUE);
    for (const status of statuses) {
      expect(buildGauge(status)).toStrictEqual({
        cells: "[??????????]",
        filled: null,
        total: 10,
        overflow: false,
        approximate: false,
        label: "?",
        available: false,
      });
    }
  });

  it("marks estimated, fallback and unknown-source values as approximate", () => {
    const estimated = buildGauge(
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: 120_000,
          contextLimit: 200_000,
          source: "estimated",
        }),
      }),
    );
    expect(estimated).toMatchObject({
      cells: "[######....]",
      filled: 6,
      label: "~60%",
      approximate: true,
      available: true,
    });

    const fallback = buildGauge(
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: 120_000,
          contextLimit: 200_000,
          source: "fallback",
        }),
      }),
    );
    expect(fallback).toMatchObject({
      cells: "[######....]",
      filled: 6,
      label: "~60%",
      approximate: true,
      available: true,
    });

    const unknown = buildContextStatus({
      snapshot: snapshot({ usedTokens: 10_000, contextLimit: 100_000 }),
    });
    expect(unknown.source).toBe("unknown");
    expect(buildGauge(unknown)).toMatchObject({
      cells: "[#.........]",
      filled: 1,
      label: "~10%",
      approximate: true,
      available: true,
    });
  });

  it("renders an empty gauge with a 0%? label for an unverified zero after compaction", () => {
    const unverified = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    });
    expect(unverified.zeroUnverified).toBe(true);
    expect(unverified.level).toBe("unknown");
    expect(buildGauge(unverified)).toMatchObject({
      cells: "[..........]",
      filled: 0,
      total: 10,
      overflow: false,
      approximate: false,
      label: "0%?",
      available: true,
    });

    const trueZero = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        source: "measured",
      }),
    });
    expect(trueZero.zeroUnverified).toBe(false);
    expect(trueZero.level).toBe("healthy");
    expect(buildGauge(trueZero)).toMatchObject({
      cells: "[..........]",
      filled: 0,
      overflow: false,
      approximate: false,
      label: "0%",
      available: true,
    });
  });
});

describe("glyphs", () => {
  it("resolves ASCII by default and Unicode explicitly, sharing unknown", () => {
    expect(resolveGlyphs()).toBe(ASCII_GLYPHS);
    expect(resolveGlyphs("ascii")).toBe(ASCII_GLYPHS);
    expect(resolveGlyphs("unicode")).toBe(UNICODE_GLYPHS);
    expect(resolveGlyphs("unexpected" as GlyphMode)).toBe(ASCII_GLYPHS);
    expect(ASCII_GLYPHS).toStrictEqual({
      healthy: "*",
      attention: "!",
      compaction: "v",
      newSession: ">",
      unknown: "?",
      handoff: "->",
      overflow: "+",
      filled: "#",
      empty: ".",
    });
    expect(UNICODE_GLYPHS).toStrictEqual({
      healthy: "●",
      attention: "▲",
      compaction: "▼",
      newSession: "↗",
      unknown: "?",
      handoff: "→",
      overflow: "+",
      filled: "█",
      empty: "░",
    });
    expect(UNICODE_GLYPHS.unknown).toBe(ASCII_GLYPHS.unknown);
    expect(UNICODE_GLYPHS.overflow).toBe(ASCII_GLYPHS.overflow);
    expect(Object.keys(UNICODE_GLYPHS).sort()).toStrictEqual(
      Object.keys(ASCII_GLYPHS).sort(),
    );
  });

  it("maps levels with ASCII by default and honors a supplied glyph set", () => {
    expect(levelGlyph("healthy")).toBe("*");
    expect(levelGlyph("attention")).toBe("!");
    expect(levelGlyph("consider_compaction")).toBe("v");
    expect(levelGlyph("consider_new_session")).toBe(">");
    expect(levelGlyph("unknown")).toBe("?");
    expect(levelGlyph("other" as never)).toBe("?");

    expect(levelGlyph("healthy", UNICODE_GLYPHS)).toBe("●");
    expect(levelGlyph("attention", UNICODE_GLYPHS)).toBe("▲");
    expect(levelGlyph("consider_compaction", UNICODE_GLYPHS)).toBe("▼");
    expect(levelGlyph("consider_new_session", UNICODE_GLYPHS)).toBe("↗");
    expect(levelGlyph("unknown", UNICODE_GLYPHS)).toBe("?");
    expect(levelGlyph("other" as never, UNICODE_GLYPHS)).toBe("?");
  });

  it("renders Unicode gauge cells, levels and handoff in the compact sidebar", () => {
    expect(buildGauge(measuredStatus(), UNICODE_GLYPHS).cells).toBe(
      "[██████░░░░]",
    );
    expect(buildGauge(buildContextStatus({}), UNICODE_GLYPHS).cells).toBe(
      "[??????????]",
    );

    const lines = buildCompactSidebar(taskCompletedStatus(), {
      glyphs: UNICODE_GLYPHS,
    });
    expect(lines).toStrictEqual([
      "Context Sentinel",
      "[█░░░░░░░░░]",
      "10%",
      "↗ Consider a new session",
      "→ Prepare handoff",
    ]);
  });
});

describe("compact sidebar", () => {
  it("renders the default measured healthy lines with no handoff hint", () => {
    expect(buildCompactSidebar(measuredStatus())).toStrictEqual([
      "Context Sentinel",
      "[######....]",
      "60%",
      "* Healthy",
    ]);
  });

  it("adds the new-session hint and handoff action for completed tasks or changed objectives", () => {
    const completed = buildCompactSidebar(taskCompletedStatus());
    expect(completed).toStrictEqual([
      "Context Sentinel",
      "[#.........]",
      "10%",
      "> Consider a new session",
      "-> Prepare handoff",
    ]);

    const changed = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 10_000,
        contextLimit: 100_000,
        source: "measured",
        objectiveChanged: true,
      }),
    });
    expect(buildCompactSidebar(changed)).toStrictEqual(completed);
  });

  it("shows honest source hints for non-measured telemetry", () => {
    const at = (overrides: Partial<ContextSnapshot>) =>
      buildCompactSidebar(
        buildContextStatus({ snapshot: snapshot(overrides) }),
      );

    expect(at({ usedTokens: 120_000, contextLimit: 200_000, source: "estimated" })).toStrictEqual([
      "Context Sentinel",
      "[######....]",
      "~60%",
      "* Healthy",
      "~ estimate",
    ]);
    expect(at({ usedTokens: 120_000, contextLimit: 200_000, source: "fallback" })).toStrictEqual([
      "Context Sentinel",
      "[######....]",
      "~60%",
      "* Healthy",
      "~ fallback estimate",
    ]);
    expect(at({ usedTokens: 10_000, contextLimit: 100_000 })).toStrictEqual([
      "Context Sentinel",
      "[#.........]",
      "~10%",
      "* Healthy",
      "source unknown",
    ]);
    expect(at({ source: "unavailable" })).toStrictEqual([
      "Context Sentinel",
      "[??????????]",
      "?",
      "? Unknown",
      "unavailable",
    ]);
    expect(at({ usedTokens: 120_000, source: "unavailable" })).toStrictEqual([
      "Context Sentinel",
      "[??????????]",
      "?",
      "? Unknown",
      "partial telemetry",
    ]);
    expect(at({ contextLimit: 200_000, source: "unavailable" })).toStrictEqual([
      "Context Sentinel",
      "[??????????]",
      "?",
      "? Unknown",
      "partial telemetry",
    ]);
    expect(
      at({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    ).toStrictEqual([
      "Context Sentinel",
      "[..........]",
      "0%?",
      "? Unknown",
      "unverified zero",
    ]);
  });

  it("shows compaction in progress and falls back to unavailable for undefined status", () => {
    const compacting = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
      compactionInProgress: true,
    });
    expect(buildCompactSidebar(compacting)).toStrictEqual([
      "Context Sentinel",
      "[######....]",
      "60%",
      "* Healthy",
      "compaction in progress",
    ]);

    expect(buildCompactSidebar(undefined)).toStrictEqual([
      "Context Sentinel",
      "[??????????]",
      "?",
      "? Unknown",
      "unavailable",
    ]);
  });

  it("wraps prose at 20/40/60/80/120 while keeping the gauge intact", () => {
    const statuses = [
      taskCompletedStatus(),
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: 120_000,
          contextLimit: 200_000,
          source: "fallback",
        }),
        compactionInProgress: true,
      }),
    ];
    for (const status of statuses) {
      for (const width of [20, 40, 60, 80, 120]) {
        const lines = buildCompactSidebar(status, { width });
        expect(lines.every((line) => line.length <= width)).toBe(true);
        expect(lines.some((line) => /^\[[#.?]+\]$/.test(line))).toBe(true);
      }
    }
  });

  it("keeps the gauge intact and all lines within width 12 for a measured status", () => {
    const lines = buildCompactSidebar(measuredStatus(), { width: 12 });
    expect(lines.every((line) => line.length <= 12)).toBe(true);
    expect(lines).toContain("[######....]");
  });
});

describe("expanded panel", () => {
  it("aligns labeled rows at width 80 for a measured healthy status", () => {
    expect(ROW_LAYOUT_MIN_WIDTH).toBe(60);
    const lines = buildExpandedPanel(measuredStatus(), { width: 80 });

    expect(lines[0]).toBe("[######....] 60% * Healthy");
    const rowLines = lines.slice(1, 9);
    expect(rowLines).toStrictEqual([
      `Context${" ".repeat(8)}120k / 200k (60%)`,
      `Cache${" ".repeat(10)}${CACHE_UNKNOWN_LABEL}`,
      `Model${" ".repeat(10)}${MODEL_UNKNOWN_LABEL}`,
      `Source${" ".repeat(9)}Measured`,
      `Confidence${" ".repeat(5)}High (measured)`,
      `Assessment${" ".repeat(5)}Healthy`,
      "Recommendation Continue working",
      `Compaction${" ".repeat(5)}None`,
    ]);
    expect(lines.slice(9)).toStrictEqual([
      "",
      "Why",
      "- No context warning: Context utilization is 60%, below the attention threshold.",
      "",
      "ctrl+g close · /handoff prepare handoff",
    ]);
    expect(lines.some((line) => line.startsWith("Caveat"))).toBe(false);
    expect(lines.every((line) => line.length <= 80)).toBe(true);
  });

  it("includes a caveat row for estimated telemetry and omits it for measured", () => {
    const estimated = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "estimated",
      }),
    });
    const lines = buildExpandedPanel(estimated, { width: 80 });

    expect(lines[0]).toBe("[######....] ~60% * Healthy");
    expect(lines).toContain(
      `Caveat${" ".repeat(9)}Estimated by OpenCode; not a measured context window.`,
    );
    expect(
      buildExpandedPanel(measuredStatus(), { width: 80 }).some((line) =>
        line.startsWith("Caveat"),
      ),
    ).toBe(false);
  });

  it("accepts custom cache/model labels and falls back for blank or whitespace", () => {
    const custom = buildExpandedPanel(measuredStatus(), {
      width: 80,
      cacheLabel: "claude-sonnet",
      modelLabel: "gpt-5",
    });
    expect(custom).toContain(`Cache${" ".repeat(10)}claude-sonnet`);
    expect(custom).toContain(`Model${" ".repeat(10)}gpt-5`);

    const fallback = buildExpandedPanel(measuredStatus(), {
      width: 80,
      cacheLabel: "   ",
      modelLabel: " \t ",
    });
    expect(fallback).toContain(
      `Cache${" ".repeat(10)}${CACHE_UNKNOWN_LABEL}`,
    );
    expect(fallback).toContain(
      `Model${" ".repeat(10)}${MODEL_UNKNOWN_LABEL}`,
    );
  });

  it("formats compaction wording explicitly and uses it in the panel", () => {
    expect(formatCompactionLabel({ compactionInProgress: false })).toBe("None");
    expect(
      formatCompactionLabel({ compactionCount: 0, compactionInProgress: false }),
    ).toBe("None");
    expect(formatCompactionLabel({ compactionInProgress: true })).toBe(
      "In progress",
    );
    expect(
      formatCompactionLabel({ compactionCount: 1, compactionInProgress: false }),
    ).toBe("1 completed");
    expect(
      formatCompactionLabel({ compactionCount: 2, compactionInProgress: true }),
    ).toBe("2 completed, compaction in progress");
    expect(
      formatCompactionLabel({
        compactionCount: Number.NaN,
        compactionInProgress: false,
      }),
    ).toBe("None");
    expect(
      formatCompactionLabel({ compactionCount: -1, compactionInProgress: false }),
    ).toBe("None");

    const compacting = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        compactionCount: 2,
        source: "measured",
      }),
      compactionInProgress: true,
    });
    const lines = buildExpandedPanel(compacting, { width: 80 });
    expect(lines).toContain(
      `Compaction${" ".repeat(5)}2 completed, compaction in progress`,
    );
    expect(lines.some((line) => line.includes("(in progress)"))).toBe(false);
  });

  it("stacks labels below the row layout threshold at widths 40 and 20", () => {
    for (const width of [40, 20]) {
      const lines = buildExpandedPanel(measuredStatus(), { width });
      expect(lines.every((line) => line.length <= width)).toBe(true);
      expect(lines).toContain("Context");
      expect(lines).toContain("  120k / 200k (60%)");
      expect(lines.some((line) => /^Context\s{2,}/.test(line))).toBe(false);
    }
  });

  it("keeps all lines within width at 20/40/60/80/120", () => {
    const statuses = [
      measuredStatus(),
      buildContextStatus({
        snapshot: snapshot({
          usedTokens: 120_000,
          contextLimit: 200_000,
          source: "estimated",
        }),
      }),
      buildContextStatus({}),
    ];
    for (const status of statuses) {
      for (const width of [20, 40, 60, 80, 120]) {
        const lines = buildExpandedPanel(status, { width });
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every((line) => line.length <= width)).toBe(true);
      }
    }
  });

  it("does not fabricate missing metrics for unavailable telemetry", () => {
    const lines = buildExpandedPanel(buildContextStatus({}), { width: 80 });
    const joined = lines.join("\n");

    expect(lines[0]).toBe("[??????????] ? ? Unknown");
    expect(lines).toContain(`Context${" ".repeat(8)}Unavailable`);
    expect(lines).toContain(`Cache${" ".repeat(10)}${CACHE_UNKNOWN_LABEL}`);
    expect(lines).toContain(`Model${" ".repeat(10)}${MODEL_UNKNOWN_LABEL}`);
    expect(joined).not.toMatch(/\d+%/);
    expect(joined).not.toContain("0 tokens");
    expect(joined).not.toMatch(/\b0\s*\//);
  });

  it("keeps the gauge intact and all lines within width 12 for a measured status", () => {
    const lines = buildExpandedPanel(measuredStatus(), { width: 12 });
    expect(lines.every((line) => line.length <= 12)).toBe(true);
    expect(lines).toContain("[######....]");
  });
});

describe("measured partial telemetry", () => {
  function partialStatus(): ContextStatus {
    return buildContextStatus({
      snapshot: snapshot({ usedTokens: 120_000, source: "measured" }),
    });
  }

  it("shows an unknown gauge with no percentage", () => {
    const status = partialStatus();
    expect(status.source).toBe("measured");
    expect(status.utilization).toBeUndefined();
    expect(buildGauge(status)).toStrictEqual({
      cells: "[??????????]",
      filled: null,
      total: 10,
      overflow: false,
      approximate: false,
      label: "?",
      available: false,
    });
  });

  it("shows partial telemetry in the compact sidebar without a fabricated percentage", () => {
    const lines = buildCompactSidebar(partialStatus());
    expect(lines).toStrictEqual([
      "Context Sentinel",
      "[??????????]",
      "?",
      "? Unknown",
      "partial telemetry",
    ]);
    expect(lines.join("\n")).not.toMatch(/\d+%/);
  });

  it("shows token-only context and unknown cache/model in the expanded panel without a percentage", () => {
    const lines = buildExpandedPanel(partialStatus(), { width: 80 });
    const joined = lines.join("\n");

    expect(lines).toContain(`Context${" ".repeat(8)}120k tokens (window limit unknown)`);
    expect(lines).toContain(`Cache${" ".repeat(10)}${CACHE_UNKNOWN_LABEL}`);
    expect(lines).toContain(`Model${" ".repeat(10)}${MODEL_UNKNOWN_LABEL}`);
    expect(joined).not.toMatch(/\d+%/);
    expect(joined).not.toContain("120k / 200k");
  });
});

describe("wrapText", () => {
  it("preserves explicit newlines as separate lines", () => {
    expect(wrapText("one two\nthree four", 80)).toStrictEqual([
      "one two",
      "three four",
    ]);
    expect(wrapText("first\n\nsecond", 80)).toStrictEqual([
      "first",
      "",
      "second",
    ]);
    expect(wrapText("first\nsecond")).toStrictEqual(["first", "second"]);
  });

  it("wraps words at the given width", () => {
    expect(wrapText("alpha beta gamma delta", 11)).toStrictEqual([
      "alpha beta",
      "gamma delta",
    ]);
    expect(wrapText("alpha beta gamma", 10)).toStrictEqual([
      "alpha beta",
      "gamma",
    ]);
    expect(wrapText("alpha beta gamma", 80)).toStrictEqual([
      "alpha beta gamma",
    ]);
  });

  it("hard-splits tokens that cannot fit", () => {
    expect(wrapText("abcdefghij", 4)).toStrictEqual(["abcd", "efgh", "ij"]);
    expect(wrapText("hi abcdefghij", 4)).toStrictEqual([
      "hi",
      "abcd",
      "efgh",
      "ij",
    ]);
    expect(wrapText("abc", 1)).toStrictEqual(["a", "b", "c"]);
  });

  it("returns raw lines for invalid or absent widths", () => {
    const text = "alpha  beta\n gamma";
    expect(wrapText(text)).toStrictEqual(["alpha  beta", " gamma"]);
    for (const width of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      expect(wrapText(text, width)).toStrictEqual(["alpha  beta", " gamma"]);
    }
  });

  it("returns an empty array for non-string input", () => {
    expect(wrapText(null as unknown as string, 10)).toStrictEqual([]);
    expect(wrapText(42 as unknown as string, 10)).toStrictEqual([]);
  });
});

describe("truncateText", () => {
  it("truncates with an ellipsis only when needed", () => {
    expect(truncateText("short", 10)).toBe("short");
    expect(truncateText("exact", 5)).toBe("exact");
    expect(truncateText("abcdefghij", 6)).toBe("abcde…");
    expect(truncateText("abcdefghij", 2)).toBe("a…");
    expect(truncateText("abcdef", 1)).toBe("…");
    expect(truncateText("abc", 5)).not.toContain("…");
  });

  it("returns the text unchanged for absent or invalid widths", () => {
    expect(truncateText("abcdef")).toBe("abcdef");
    for (const width of [0, -3, Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      expect(truncateText("abcdef", width)).toBe("abcdef");
    }
  });

  it("returns an empty string for non-string input", () => {
    expect(truncateText(null as unknown as string, 5)).toBe("");
    expect(truncateText(42 as unknown as string, 5)).toBe("");
  });
});



