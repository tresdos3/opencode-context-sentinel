import { describe, expect, it, vi } from "vitest";
import {
  HANDOFF_ACTIONS,
  HANDOFF_DIALOG_WIDTHS,
  HANDOFF_DRAFT_NOTE,
  HANDOFF_EDITOR_MAX_HEIGHT,
  HANDOFF_EDITOR_MIN_HEIGHT,
  HANDOFF_STATE_MESSAGES,
  applyHandoffDialogOptions,
  buildHandoffActionLines,
  buildHandoffCounterLine,
  buildHandoffDialogLayout,
  buildHandoffDialogOptions,
  buildHandoffProvenanceLines,
  buildSummaryBlockLines,
  describeHandoffValidity,
  escapeForReview,
  type HandoffDialogOptionsPort,
  type HandoffDialogSize,
} from "../../src/application/handoff-presentation";
import {
  buildHandoffProvenance,
  type HandoffProvenance,
  type HandoffValidation,
} from "../../src/application/handoff-preview";
import type { ContextSnapshot } from "../../src/domain/context";

const OBSERVED_AT = 1_700_000_000_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return {
    sessionId: "ses_handoff_presentation",
    observedAt: OBSERVED_AT,
    ...overrides,
  };
}

function measuredSnapshot(
  overrides: Partial<ContextSnapshot> = {},
): ContextSnapshot {
  return snapshot({
    usedTokens: 120_000,
    contextLimit: 200_000,
    source: "measured",
    ...overrides,
  });
}

function validation(
  overrides: Partial<HandoffValidation> = {},
): HandoffValidation {
  return {
    ok: true,
    codes: [],
    length: 12,
    maxLength: 20_000,
    ...overrides,
  };
}

describe("handoff provenance lines", () => {
  it("renders the read-only header, gauge/status/source, summary and draft note for measured 60%", () => {
    const provenance = buildHandoffProvenance(measuredSnapshot());
    expect(buildHandoffProvenanceLines(provenance)).toStrictEqual([
      "Context (read-only)",
      "[######....] 60%  * Healthy · Measured",
      "120k / 200k (60%) · Compaction: None",
      HANDOFF_DRAFT_NOTE,
    ]);
  });

  it("shows the compaction count in the summary line", () => {
    const provenance = buildHandoffProvenance(
      measuredSnapshot({ compactionCount: 2 }),
    );
    const lines = buildHandoffProvenanceLines(provenance);
    expect(lines[2]).toBe("120k / 200k (60%) · Compaction: 2 completed");
  });

  it("keeps the completed count when compaction is still in progress", () => {
    const provenance = buildHandoffProvenance(
      measuredSnapshot({ compactionCount: 2 }),
    );
    const inProgress: HandoffProvenance = {
      ...provenance,
      status: { ...provenance.status, compactionInProgress: true },
    };
    const lines = buildHandoffProvenanceLines(inProgress);
    expect(lines[2]).toBe(
      "120k / 200k (60%) · Compaction: 2 completed, compaction in progress",
    );
  });

  it("renders measured partial telemetry without inventing a percentage", () => {
    const provenance = buildHandoffProvenance(
      snapshot({ usedTokens: 120_000, source: "measured" }),
    );
    const lines = buildHandoffProvenanceLines(provenance);
    expect(lines[1]).toBe("[??????????] ?  ? Unknown · Measured");
    expect(lines[2]).toBe(
      "120k tokens (window limit unknown) · Compaction: None",
    );
    expect(lines.join("\n")).not.toMatch(/\d+%/);
  });

  it("includes the caveat when present and omits it for measured telemetry", () => {
    const estimated = buildHandoffProvenance(
      snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "estimated",
      }),
    );
    const estimatedLines = buildHandoffProvenanceLines(estimated);
    expect(estimatedLines[1]).toContain("~60%");
    expect(estimatedLines).toContain(
      "Caveat: Estimated by OpenCode; not a measured context window.",
    );

    const measured = buildHandoffProvenance(measuredSnapshot());
    expect(
      buildHandoffProvenanceLines(measured).some((line) =>
        line.startsWith("Caveat:"),
      ),
    ).toBe(false);

    const blankCaveat: HandoffProvenance = { ...estimated, caveat: "   " };
    expect(
      buildHandoffProvenanceLines(blankCaveat).some((line) =>
        line.startsWith("Caveat:"),
      ),
    ).toBe(false);
  });

  it("handles a missing or blank Context row without stray separators", () => {
    const provenance = buildHandoffProvenance(measuredSnapshot());
    const noContextRow: HandoffProvenance = {
      ...provenance,
      rows: [{ label: "Source", value: "Measured" }],
    };
    const lines = buildHandoffProvenanceLines(noContextRow);
    expect(lines[2]).toBe("Compaction: None");
    expect(lines[2]?.startsWith(" · ")).toBe(false);
  });

  it("wraps at 40/60/80/120 with all lines within width and content preserved", () => {
    const provenance = buildHandoffProvenance(
      snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "estimated",
      }),
    );
    for (const width of [40, 60, 80, 120]) {
      const lines = buildHandoffProvenanceLines(provenance, { width });
      expect(lines[0]).toBe("Context (read-only)");
      expect(lines.every((line) => line.length <= width)).toBe(true);
      const joined = lines.join(" ");
      expect(joined).toContain("Context (read-only)");
      expect(joined).toContain(
        "Caveat: Estimated by OpenCode; not a measured context window.",
      );
      expect(joined).toContain(HANDOFF_DRAFT_NOTE);
    }
  });

  it("never renders session metadata from the snapshot or extra provenance fields", () => {
    const secretId = "ses_secret_provenance_id";
    const extraId = "ses_extra_should_not_render";
    const observedAt = 1_700_000_999_000;
    const provenance = buildHandoffProvenance(
      snapshot({
        sessionId: secretId,
        observedAt,
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    );
    const withExtras = {
      ...provenance,
      sessionId: extraId,
      observedAt,
    } as HandoffProvenance & { sessionId: string; observedAt: number };
    const joined = buildHandoffProvenanceLines(withExtras, {
      width: 60,
    }).join("\n");

    expect(joined).not.toContain(secretId);
    expect(joined).not.toContain(extraId);
    expect(joined).not.toContain(String(observedAt));
    expect(joined).not.toMatch(/ses_[A-Za-z0-9]+/);
    expect(joined).not.toContain("sessionId");
    expect(joined).not.toContain("observedAt");
  });
});

describe("handoff validity and counter line", () => {
  it("describes valid, empty, over limit and combined failures", () => {
    expect(describeHandoffValidity(validation())).toBe("valid");
    expect(
      describeHandoffValidity(
        validation({ ok: false, codes: ["empty"], length: 0 }),
      ),
    ).toBe("empty");
    expect(
      describeHandoffValidity(
        validation({ ok: false, codes: ["too_large"], length: 20_001 }),
      ),
    ).toBe("over limit");
    expect(
      describeHandoffValidity(
        validation({
          ok: false,
          codes: ["empty", "too_large"],
          length: 20_001,
        }),
      ),
    ).toBe("empty, over limit");
    expect(describeHandoffValidity(validation({ ok: false, codes: [] }))).toBe(
      "invalid",
    );
    expect(
      describeHandoffValidity(
        validation({ ok: false, codes: ["other" as never] }),
      ),
    ).toBe("invalid");
  });

  it("formats the exact counter line for generated and edited drafts", () => {
    expect(
      buildHandoffCounterLine({
        modified: false,
        validation: validation({ length: 12 }),
      }),
    ).toBe("12 / 20000 chars (generated) - valid");
    expect(
      buildHandoffCounterLine({
        modified: true,
        validation: validation({
          ok: false,
          codes: ["too_large"],
          length: 20_001,
        }),
      }),
    ).toBe("20001 / 20000 chars (edited) - over limit");
    expect(
      buildHandoffCounterLine({
        modified: false,
        validation: validation({ ok: false, codes: ["empty"], length: 0 }),
      }),
    ).toBe("0 / 20000 chars (generated) - empty");
    expect(
      buildHandoffCounterLine({
        modified: true,
        validation: validation({
          ok: false,
          codes: ["empty", "too_large"],
          length: 20_001,
        }),
      }),
    ).toBe("20001 / 20000 chars (edited) - empty, over limit");
  });
});

describe("handoff actions", () => {
  it("defines the documented action order, ids and labels", () => {
    expect(HANDOFF_ACTIONS).toStrictEqual([
      { id: "confirm", label: "Confirm draft" },
      { id: "new_session", label: "Continue in new session" },
      { id: "cancel", label: "Cancel" },
    ]);
  });

  it("fits on one line at width 80 when focused new_session fits", () => {
    expect(
      buildHandoffActionLines({ width: 80, focused: "new_session" }),
    ).toStrictEqual([
      "Actions (Tab from editor): Confirm draft   > Continue in new session   Cancel",
    ]);
    expect(buildHandoffActionLines()).toStrictEqual([
      "Actions (Tab from editor): Confirm draft   Continue in new session   Cancel",
    ]);
    expect(buildHandoffActionLines({ focused: "cancel" })).toStrictEqual([
      "Actions (Tab from editor): Confirm draft   Continue in new session   > Cancel",
    ]);
    expect(buildHandoffActionLines({ width: Number.NaN })).toHaveLength(1);
    expect(buildHandoffActionLines({ width: 0 })).toHaveLength(1);
  });

  it("stacks at widths 60 and 40 with the marker only on the focused action", () => {
    for (const width of [60, 40]) {
      expect(
        buildHandoffActionLines({ width, focused: "new_session" }),
      ).toStrictEqual([
        "Actions (Tab from editor):",
        "  Confirm draft",
        "> Continue in new session",
        "  Cancel",
      ]);
    }
    expect(
      buildHandoffActionLines({ width: 60, focused: "confirm" }),
    ).toStrictEqual([
      "Actions (Tab from editor):",
      "> Confirm draft",
      "  Continue in new session",
      "  Cancel",
    ]);

    for (const focused of ["confirm", "new_session", "cancel"] as const) {
      const lines = buildHandoffActionLines({ width: 60, focused });
      const marked = lines.filter((line) => line.startsWith("> "));
      expect(marked).toHaveLength(1);
      const label = HANDOFF_ACTIONS.find(
        (action) => action.id === focused,
      )?.label;
      expect(marked[0]).toBe(`> ${label}`);
    }
    expect(buildHandoffActionLines({ width: 120 }).join("\n")).not.toContain(
      ">",
    );
  });

  it("shows the disabled header and suppresses focus markers", () => {
    const flat = buildHandoffActionLines({
      width: 80,
      disabled: true,
      focused: "confirm",
    });
    expect(flat).toStrictEqual([
      "Actions (disabled): Confirm draft   Continue in new session   Cancel",
    ]);
    expect(flat.join("\n")).not.toContain(">");

    const stacked = buildHandoffActionLines({
      width: 40,
      disabled: true,
      focused: "confirm",
    });
    expect(stacked).toStrictEqual([
      "Actions (disabled):",
      "  Confirm draft",
      "  Continue in new session",
      "  Cancel",
    ]);
    expect(stacked.join("\n")).not.toContain(">");
  });

  it("stacks within width 26 for focused and disabled states", () => {
    const focused = buildHandoffActionLines({
      width: 26,
      focused: "new_session",
    });
    expect(focused).toStrictEqual([
      "Actions (Tab from editor):",
      "  Confirm draft",
      "> Continue in new session",
      "  Cancel",
    ]);
    expect(focused.every((line) => line.length <= 26)).toBe(true);

    const disabled = buildHandoffActionLines({
      width: 26,
      disabled: true,
      focused: "new_session",
    });
    expect(disabled).toStrictEqual([
      "Actions (disabled):",
      "  Confirm draft",
      "  Continue in new session",
      "  Cancel",
    ]);
    expect(disabled.every((line) => line.length <= 26)).toBe(true);
    expect(disabled.join("\n")).not.toContain(">");
  });

  it("keeps every line within width at 26/40/60/80/120 for all focus and disabled states", () => {
    for (const width of [26, 40, 60, 80, 120]) {
      for (const disabled of [false, true]) {
        for (const focused of [
          undefined,
          "confirm",
          "new_session",
          "cancel",
        ] as const) {
          const lines = buildHandoffActionLines({ width, focused, disabled });
          expect(lines.every((line) => line.length <= width)).toBe(true);
          expect(lines.length).toBe(width >= 80 ? 1 : 4);
        }
      }
    }
  });
});

describe("handoff state messages", () => {
  it("provides pending lines and disabled copy", () => {
    expect(HANDOFF_STATE_MESSAGES.pending).toStrictEqual([
      "[pending] Creating new session...",
      "Actions disabled until this finishes.",
    ]);
  });

  it("provides failure/success copy that is static and sanitized", () => {
    expect(HANDOFF_STATE_MESSAGES.success).toContain("summary queued");
    expect(HANDOFF_STATE_MESSAGES.success).toContain("next session run");
    expect(HANDOFF_STATE_MESSAGES.createFailed).toContain(
      "Could not create a new session",
    );
    expect(HANDOFF_STATE_MESSAGES.createFailed).toContain("nothing was queued");
    expect(HANDOFF_STATE_MESSAGES.promptFailed).toContain(
      "may or may not have been queued",
    );
    expect(HANDOFF_STATE_MESSAGES.promptFailed).toContain(
      "Draft is still here",
    );
    expect(HANDOFF_STATE_MESSAGES.navigateFailed).toContain(
      "could not be opened",
    );
    expect(HANDOFF_STATE_MESSAGES.manualFallback).toContain("Manual fallback");
    expect(HANDOFF_STATE_MESSAGES.manualFallback).toContain(
      "paste it yourself",
    );

    expect(Object.keys(HANDOFF_STATE_MESSAGES).sort()).toStrictEqual([
      "createFailed",
      "manualFallback",
      "navigateFailed",
      "pending",
      "promptFailed",
      "success",
    ]);
    const messages: unknown[] = [
      ...HANDOFF_STATE_MESSAGES.pending,
      HANDOFF_STATE_MESSAGES.success,
      HANDOFF_STATE_MESSAGES.createFailed,
      HANDOFF_STATE_MESSAGES.promptFailed,
      HANDOFF_STATE_MESSAGES.navigateFailed,
      HANDOFF_STATE_MESSAGES.manualFallback,
    ];
    for (const message of messages) {
      expect(typeof message).toBe("string");
      const text = message as string;
      expect(text).not.toMatch(/ses_[A-Za-z0-9_-]+/i);
      expect(text).not.toMatch(/https?:\/\//i);
      expect(text).not.toMatch(/\b(?:api[_-]?key|bearer|secret|token)\b/i);
      expect(text).not.toMatch(/\b[A-Za-z0-9+/=]{24,}\b/);
      expect(text).not.toMatch(/\berror\b|\bexception\b|stack trace/i);
      expect(text).not.toMatch(/\b(?:undefined|null|NaN)\b/);
      expect(text).not.toContain("${");
    }
  });
});

describe("handoff dialog options", () => {
  it("uses verified dialog widths and picks the largest size that fits with margin", () => {
    expect(HANDOFF_DIALOG_WIDTHS).toStrictEqual({
      medium: 60,
      large: 88,
      xlarge: 116,
    });
    const cases: Array<[number | undefined, HandoffDialogSize]> = [
      [undefined, "xlarge"],
      [Number.NaN, "xlarge"],
      [0, "xlarge"],
      [-10, "xlarge"],
      [Number.POSITIVE_INFINITY, "xlarge"],
      [200, "xlarge"],
      [118, "xlarge"],
      [117, "large"],
      [100, "large"],
      [90, "large"],
      [89, "medium"],
      [60, "medium"],
      [10, "medium"],
    ];
    for (const [width, size] of cases) {
      expect(buildHandoffDialogOptions(width)).toStrictEqual({
        size,
        centered: true,
      });
    }
  });

  it("applies options once and returns the same options object", () => {
    const port = { set: vi.fn() };
    const applied = applyHandoffDialogOptions(port, 100);
    expect(applied).toStrictEqual({ size: "large", centered: true });
    expect(port.set).toHaveBeenCalledTimes(1);
    expect(port.set).toHaveBeenCalledWith(applied);
    expect(port.set.mock.calls[0]?.[0]).toBe(applied);

    const defaultPort = { set: vi.fn() };
    const defaultApplied = applyHandoffDialogOptions(defaultPort);
    expect(defaultApplied).toStrictEqual({ size: "xlarge", centered: true });
    expect(defaultPort.set).toHaveBeenCalledTimes(1);
    expect(defaultPort.set).toHaveBeenCalledWith(defaultApplied);
    expect(defaultPort.set.mock.calls[0]?.[0]).toBe(defaultApplied);
  });

  it("returns undefined without throwing when set throws or the port is malformed", () => {
    const throwingPort = {
      set() {
        throw new Error("dialog failure");
      },
    };
    expect(() => applyHandoffDialogOptions(throwingPort, 100)).not.toThrow();
    expect(applyHandoffDialogOptions(throwingPort, 100)).toBeUndefined();

    const malformed: unknown[] = [
      null,
      undefined,
      {},
      [],
      { set: 42 },
      { set: "nope" },
      { set: null },
      42,
      "port",
    ];
    for (const value of malformed) {
      const port = value as HandoffDialogOptionsPort;
      expect(() => applyHandoffDialogOptions(port, 100)).not.toThrow();
      expect(applyHandoffDialogOptions(port, 100)).toBeUndefined();
    }

    const getterPort: Record<string, unknown> = {};
    Object.defineProperty(getterPort, "set", {
      get() {
        throw new Error("getter failure");
      },
    });
    const port = getterPort as unknown as HandoffDialogOptionsPort;
    expect(() => applyHandoffDialogOptions(port, 100)).not.toThrow();
    expect(applyHandoffDialogOptions(port, 100)).toBeUndefined();
  });
});

describe("handoff dialog layout", () => {
  const provenance = buildHandoffProvenance(measuredSnapshot());

  it("exposes the editor height bounds", () => {
    expect(HANDOFF_EDITOR_MIN_HEIGHT).toBe(1);
    expect(HANDOFF_EDITOR_MAX_HEIGHT).toBe(10);
  });

  it("lays out a wide 120x40 terminal with xlarge dialog and full editor", () => {
    const layout = buildHandoffDialogLayout(provenance, 120, 40);
    expect(layout.options).toStrictEqual(buildHandoffDialogOptions(120));
    expect(layout.options).toStrictEqual({ size: "xlarge", centered: true });
    expect(layout.width).toBe(116);
    expect(layout.contentWidth).toBe(114);
    expect(layout.editorHeight).toBe(HANDOFF_EDITOR_MAX_HEIGHT);
    expect(layout.editorHeight).toBe(10);
    expect(layout.verticalPadding).toBe(1);
    expect(layout.spacerRows).toBe(1);
    expect(layout.provenanceLines).toStrictEqual(
      buildHandoffProvenanceLines(provenance, { width: 114 }),
    );
    expect(
      layout.provenanceLines.every(
        (line) => line.length <= layout.contentWidth,
      ),
    ).toBe(true);
  });

  it("picks dialog sizes and clamps width at thresholds and invalid widths", () => {
    const cases: Array<
      [number | undefined, HandoffDialogSize, number, number]
    > = [
      [100, "large", 88, 86],
      [70, "medium", 60, 58],
      [50, "medium", 48, 46],
      [undefined, "xlarge", 116, 114],
      [Number.NaN, "xlarge", 116, 114],
      [0, "xlarge", 116, 114],
      [-10, "xlarge", 116, 114],
    ];
    for (const [terminalWidth, size, width, contentWidth] of cases) {
      const layout = buildHandoffDialogLayout(provenance, terminalWidth, 40);
      expect(layout.options).toStrictEqual({ size, centered: true });
      expect(layout.options).toStrictEqual(
        buildHandoffDialogOptions(terminalWidth),
      );
      expect(layout.width).toBe(width);
      expect(layout.contentWidth).toBe(contentWidth);
      expect(layout.editorHeight).toBe(HANDOFF_EDITOR_MAX_HEIGHT);
      expect(
        layout.provenanceLines.every(
          (line) => line.length <= layout.contentWidth,
        ),
      ).toBe(true);
    }
  });

  it("handles terminal widths 1 and 2 at the minimum dialog width", () => {
    for (const terminalWidth of [1, 2]) {
      const layout = buildHandoffDialogLayout(provenance, terminalWidth, 40);
      expect(layout.options).toStrictEqual({ size: "medium", centered: true });
      expect(layout.width).toBe(1);
      expect(layout.contentWidth).toBe(1);
      expect(layout.provenanceLines.length).toBeGreaterThan(0);
      expect(
        layout.provenanceLines.every((line) => line.length <= 1),
      ).toBe(true);
      expect(layout.editorHeight).toBeGreaterThanOrEqual(
        HANDOFF_EDITOR_MIN_HEIGHT,
      );
      expect(layout.editorHeight).toBeLessThanOrEqual(
        HANDOFF_EDITOR_MAX_HEIGHT,
      );
    }
  });

  it("shrinks the editor to fit provenance and chrome at short heights", () => {
    const provenanceLineCount = buildHandoffDialogLayout(
      provenance,
      120,
      undefined,
    ).provenanceLines.length;

    for (const terminalHeight of [16, 12]) {
      const layout = buildHandoffDialogLayout(provenance, 120, terminalHeight);
      expect(layout.provenanceLines).toHaveLength(provenanceLineCount);
      expect(layout.editorHeight).toBeLessThan(HANDOFF_EDITOR_MAX_HEIGHT);
      expect(layout.editorHeight).toBeGreaterThanOrEqual(
        HANDOFF_EDITOR_MIN_HEIGHT,
      );
      expect(layout.verticalPadding).toBe(1);
      expect(layout.spacerRows).toBe(1);
      expect(layout.editorHeight).toBe(
        terminalHeight - provenanceLineCount - 6,
      );
      expect(
        layout.provenanceLines.length + layout.editorHeight + 6,
      ).toBeLessThanOrEqual(terminalHeight);
    }
    expect(buildHandoffDialogLayout(provenance, 120, 16).editorHeight).toBe(6);
    expect(buildHandoffDialogLayout(provenance, 120, 12).editorHeight).toBe(2);
  });

  it("clamps the editor to 1 at very short heights and defaults invalid heights to max", () => {
    expect(() => buildHandoffDialogLayout(provenance, 120, 3)).not.toThrow();
    const short = buildHandoffDialogLayout(provenance, 120, 3);
    expect(short.editorHeight).toBe(HANDOFF_EDITOR_MIN_HEIGHT);
    expect(short.editorHeight).toBe(1);
    expect(short.verticalPadding).toBe(0);
    expect(short.spacerRows).toBe(0);
    expect(short.provenanceLines).toStrictEqual(
      buildHandoffProvenanceLines(provenance, { width: 114 }),
    );

    for (const terminalHeight of [undefined, Number.NaN, 0, -10]) {
      const layout = buildHandoffDialogLayout(provenance, 120, terminalHeight);
      expect(layout.editorHeight).toBe(HANDOFF_EDITOR_MAX_HEIGHT);
      expect(layout.editorHeight).toBe(10);
      expect(layout.verticalPadding).toBe(1);
      expect(layout.spacerRows).toBe(1);
    }
  });

  it("wraps provenance lines to the narrower content width", () => {
    const wide = buildHandoffDialogLayout(provenance, 120, 40);
    const narrow = buildHandoffDialogLayout(provenance, 50, 40);
    expect(narrow.width).toBe(48);
    expect(narrow.contentWidth).toBe(46);
    expect(
      narrow.provenanceLines.every((line) => line.length <= 46),
    ).toBe(true);
    expect(narrow.provenanceLines.length).toBeGreaterThan(
      wide.provenanceLines.length,
    );
    expect(narrow.provenanceLines).toStrictEqual(
      buildHandoffProvenanceLines(provenance, { width: narrow.contentWidth }),
    );
  });

  it("drops vertical padding and spacer rows when full padding leaves no room for the editor", () => {
    const unmeasured = buildHandoffProvenance(undefined);

    const tight = buildHandoffDialogLayout(unmeasured, 60, 12);
    expect(tight.width).toBe(58);
    expect(tight.contentWidth).toBe(56);
    expect(tight.provenanceLines).toHaveLength(7);
    expect(tight.verticalPadding).toBe(0);
    expect(tight.spacerRows).toBe(0);
    expect(tight.editorHeight).toBe(2);
    expect(
      tight.provenanceLines.length +
        tight.editorHeight +
        3 +
        tight.spacerRows +
        tight.verticalPadding * 2,
    ).toBe(12);

    const thirteen = buildHandoffDialogLayout(unmeasured, 60, 13);
    expect(thirteen.verticalPadding).toBe(0);
    expect(thirteen.spacerRows).toBe(1);
    expect(thirteen.editorHeight).toBe(1);
    expect(
      thirteen.provenanceLines.length +
        thirteen.editorHeight +
        3 +
        thirteen.spacerRows +
        thirteen.verticalPadding * 2,
    ).toBe(12);

    const sixteen = buildHandoffDialogLayout(unmeasured, 60, 16);
    expect(sixteen.verticalPadding).toBe(1);
    expect(sixteen.spacerRows).toBe(1);
    expect(sixteen.editorHeight).toBe(3);
    expect(
      sixteen.provenanceLines.length +
        sixteen.editorHeight +
        3 +
        sixteen.spacerRows +
        sixteen.verticalPadding * 2,
    ).toBe(16);

    expect(() =>
      buildHandoffDialogLayout(unmeasured, 60, 3),
    ).not.toThrow();
    const extreme = buildHandoffDialogLayout(unmeasured, 60, 3);
    expect(extreme.verticalPadding).toBe(0);
    expect(extreme.spacerRows).toBe(0);
    expect(extreme.editorHeight).toBe(1);
    expect(
      extreme.provenanceLines.length +
        extreme.editorHeight +
        3 +
        extreme.spacerRows +
        extreme.verticalPadding * 2,
    ).toBeGreaterThan(3);
  });

  it("keeps counter and hint visible when dropping both padding and spacer rows", () => {
    const partial = buildHandoffProvenance(
      snapshot({ usedTokens: 0, source: "unavailable" }),
    );

    const twelve = buildHandoffDialogLayout(partial, 60, 12);
    expect(twelve.provenanceLines).toHaveLength(8);
    expect(twelve.verticalPadding).toBe(0);
    expect(twelve.spacerRows).toBe(0);
    expect(twelve.editorHeight).toBe(1);
    expect(
      twelve.provenanceLines.length +
        twelve.editorHeight +
        3 +
        twelve.spacerRows +
        twelve.verticalPadding * 2,
    ).toBe(12);

    const thirteen = buildHandoffDialogLayout(partial, 60, 13);
    expect(thirteen.verticalPadding).toBe(0);
    expect(thirteen.spacerRows).toBe(0);
    expect(thirteen.editorHeight).toBe(2);
    expect(
      thirteen.provenanceLines.length +
        thirteen.editorHeight +
        3 +
        thirteen.spacerRows +
        thirteen.verticalPadding * 2,
    ).toBe(13);

    const sixteen = buildHandoffDialogLayout(partial, 60, 16);
    expect(sixteen.verticalPadding).toBe(1);
    expect(sixteen.spacerRows).toBe(1);
    expect(sixteen.editorHeight).toBe(2);
    expect(
      sixteen.provenanceLines.length +
        sixteen.editorHeight +
        3 +
        sixteen.spacerRows +
        sixteen.verticalPadding * 2,
    ).toBe(16);
  });

  it("keeps full padding, spacer and max editor height for invalid terminal heights", () => {
    for (const terminalHeight of [
      undefined,
      Number.NaN,
      0,
      -10,
    ] as const) {
      const layout = buildHandoffDialogLayout(
        provenance,
        120,
        terminalHeight,
      );
      expect(layout.verticalPadding).toBe(1);
      expect(layout.spacerRows).toBe(1);
      expect(layout.editorHeight).toBe(10);
    }
  });
});

const REVIEW_BIDI_CONTROLS: readonly number[] = [
  0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066,
  0x2067, 0x2068, 0x2069,
];

function hex4(codePoint: number): string {
  return codePoint.toString(16).padStart(4, "0");
}

function isForbiddenRawCodePoint(codePoint: number): boolean {
  return (
    (codePoint <= 0x1f && codePoint !== 0x09) ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    REVIEW_BIDI_CONTROLS.includes(codePoint) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  );
}

function expectNoForbiddenRawCodePoints(lines: readonly string[]): void {
  for (const line of lines) {
    for (const character of Array.from(line)) {
      const codePoint = character.codePointAt(0) ?? 0;
      if (codePoint === 0x09) {
        continue;
      }
      expect(isForbiddenRawCodePoint(codePoint)).toBe(false);
    }
  }
}

function reviewCorpus(): string {
  const parts: string[] = [];
  for (let codePoint = 0x00; codePoint <= 0x9f; codePoint += 1) {
    parts.push(String.fromCodePoint(codePoint));
  }
  for (const codePoint of REVIEW_BIDI_CONTROLS) {
    parts.push(String.fromCodePoint(codePoint));
  }
  parts.push(
    "\u2028",
    "\u2029",
    "\u{1F680}",
    "\u{1F469}\u200D\u{1F4BB}",
    "e\u0301",
    "\u2764\uFE0F",
    "\t",
    " ",
    "  ",
    "\uD800",
    "\uDFFF",
    "plain ASCII",
    "caf\u00e9",
  );
  return parts.join("");
}

describe("escapeForReview", () => {
  it("returns an empty string for non-string input instead of throwing", () => {
    for (const value of [undefined, null, 42, {}, [], true] as unknown[]) {
      expect(() => escapeForReview(value as unknown as string)).not.toThrow();
      expect(escapeForReview(value as unknown as string)).toBe("");
    }
  });

  it("doubles literal backslashes so escape-looking payloads stay unambiguous", () => {
    expect(escapeForReview("a\\b")).toBe("a\\\\b");
    expect(escapeForReview("\\u0085")).toBe("\\\\u0085");
    expect(escapeForReview("A\\u001b[31mB")).toBe("A\\\\u001b[31mB");
  });

  it("keeps TAB but escapes every other C0 control as lowercase \\uXXXX", () => {
    expect(escapeForReview("\t")).toBe("\t");
    expect(escapeForReview("a\tb")).toBe("a\tb");
    for (let codePoint = 0x00; codePoint <= 0x1f; codePoint += 1) {
      if (codePoint === 0x09) {
        continue;
      }
      expect(escapeForReview(String.fromCodePoint(codePoint))).toBe(
        `\\u${hex4(codePoint)}`,
      );
    }
    expect(escapeForReview("\n")).toBe("\\u000a");
    expect(escapeForReview("\r")).toBe("\\u000d");
    expect(escapeForReview("\u001b")).toBe("\\u001b");
    expect(escapeForReview("A\u001b[31mB")).toBe("A\\u001b[31mB");
  });

  it("escapes DEL and every C1 control as lowercase \\uXXXX", () => {
    for (let codePoint = 0x7f; codePoint <= 0x9f; codePoint += 1) {
      expect(escapeForReview(String.fromCodePoint(codePoint))).toBe(
        `\\u${hex4(codePoint)}`,
      );
    }
    expect(escapeForReview("\u0085")).toBe("\\u0085");
    expect(escapeForReview("\u009b]B")).toBe("\\u009b]B");
  });

  it("marks bidi controls and line separators with uppercase [U+XXXX]", () => {
    for (const codePoint of REVIEW_BIDI_CONTROLS) {
      expect(escapeForReview(String.fromCodePoint(codePoint))).toBe(
        `[U+${hex4(codePoint).toUpperCase()}]`,
      );
    }
    expect(escapeForReview("\u202e")).toBe("[U+202E]");
    expect(escapeForReview("\u2028")).toBe("[U+2028]");
    expect(escapeForReview("\u2029")).toBe("[U+2029]");
  });

  it("escapes lone surrogates instead of emitting raw code units", () => {
    expect(escapeForReview("\uD800")).toBe("\\ud800");
    expect(escapeForReview("\uDFFF")).toBe("\\udfff");
    expect(escapeForReview("a\uD800b")).toBe("a\\ud800b");
  });

  it("preserves ASCII, accented text, emoji ZWJ sequences, combining marks, variation selectors, spaces and tab", () => {
    const preserved = [
      "Hello, world! 123 ~!@#$%^&*()_+`-={}|[]:;'<>,.?/",
      "caf\u00e9",
      "\u{1F680}",
      "\u{1F469}\u200D\u{1F4BB}",
      "e\u0301",
      "\u2764\uFE0F",
      " a  b ",
      "\t",
    ];
    for (const value of preserved) {
      expect(escapeForReview(value)).toBe(value);
    }
  });

  it("escapes a mixed payload without leaking raw controls", () => {
    expect(escapeForReview("a\u0000\t\u007f\u202e\u2028\uD800z")).toBe(
      "a\\u0000\t\\u007f[U+202E][U+2028]\\ud800z",
    );
  });

  it("never emits a raw C0/C1/DEL/bidi/line-separator/lone-surrogate code point except TAB", () => {
    const output = escapeForReview(reviewCorpus());
    expectNoForbiddenRawCodePoints([output]);
    expect(output).toContain("\t");
    expect(output).toContain("\u{1F680}");
    expect(output).toContain("\u{1F469}\u200D\u{1F4BB}");
    expect(output).toContain("e\u0301");
  });
});

const SUMMARY_LEGEND =
  "Legend: \\uXXXX = control \u00b7 [U+XXXX] = bidi/line separator \u00b7 display only; queued text unchanged.";

function emptySummaryLines(): string[] {
  return [
    "--- begin summary (0 chars) ---",
    "",
    "--- end summary ---",
    SUMMARY_LEGEND,
    "Ends with newline: no \u00b7 lines with trailing whitespace: none",
  ];
}

describe("buildSummaryBlockLines", () => {
  it("wraps an escaped body with markers, legend and indicators", () => {
    expect(buildSummaryBlockLines("hello")).toStrictEqual([
      "--- begin summary (5 chars) ---",
      "hello",
      "--- end summary ---",
      SUMMARY_LEGEND,
      "Ends with newline: no \u00b7 lines with trailing whitespace: none",
    ]);
  });

  it("uses UTF-16 length in the header so astral characters count as two", () => {
    expect(buildSummaryBlockLines("\u{1F680}")[0]).toBe(
      "--- begin summary (2 chars) ---",
    );
    expect(buildSummaryBlockLines("caf\u00e9")[0]).toBe(
      "--- begin summary (4 chars) ---",
    );
  });

  it("reports the required mixed summary with an empty trailing body line", () => {
    const lines = buildSummaryBlockLines("\u03b1\u{1F680}\nline2 \n");
    expect(lines).toStrictEqual([
      "--- begin summary (11 chars) ---",
      "\u03b1\u{1F680}",
      "line2 ",
      "",
      "--- end summary ---",
      SUMMARY_LEGEND,
      "Ends with newline: yes \u00b7 lines with trailing whitespace: 2",
    ]);
  });

  it("keeps a trailing empty body line when the summary ends with a newline", () => {
    const lines = buildSummaryBlockLines("a\n");
    expect(lines[0]).toBe("--- begin summary (2 chars) ---");
    expect(lines.slice(1, 4)).toStrictEqual([
      "a",
      "",
      "--- end summary ---",
    ]);
    expect(lines[lines.length - 1]).toBe(
      "Ends with newline: yes \u00b7 lines with trailing whitespace: none",
    );
  });

  it("preserves trailing spaces and tabs in the body and lists 1-based line numbers", () => {
    const lines = buildSummaryBlockLines("x \ny\t\nz");
    expect(lines.slice(1, 5)).toStrictEqual([
      "x ",
      "y\t",
      "z",
      "--- end summary ---",
    ]);
    expect(lines[lines.length - 1]).toBe(
      "Ends with newline: no \u00b7 lines with trailing whitespace: 1, 2",
    );
  });

  it("escapes control and bidi characters in the body", () => {
    const lines = buildSummaryBlockLines("A\u001bB\nC\u202eD");
    expect(lines[1]).toBe("A\\u001bB");
    expect(lines[2]).toBe("C[U+202E]D");
  });

  it("returns safe empty-summary output for empty and non-string input without throwing", () => {
    expect(buildSummaryBlockLines("")).toStrictEqual(emptySummaryLines());
    for (const value of [undefined, null, 42, {}, [], true] as unknown[]) {
      let lines: string[] = [];
      expect(() => {
        lines = buildSummaryBlockLines(value as unknown as string);
      }).not.toThrow();
      expect(lines).toStrictEqual(emptySummaryLines());
    }
  });

  it("never returns a raw C0/C1/DEL/bidi/line-separator/lone-surrogate code point except TAB", () => {
    const lines = buildSummaryBlockLines(reviewCorpus());
    expectNoForbiddenRawCodePoints(lines);
    expect(lines.some((line) => line.includes("\t"))).toBe(true);
  });
});

