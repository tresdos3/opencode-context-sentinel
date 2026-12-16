import { describe, expect, it } from "vitest";
import {
  buildHandoffProvenance,
  createHandoffPreview,
  reduceHandoffDialog,
  type HandoffPreviewInput,
  type HandoffPreviewState,
} from "../../src/application/handoff-preview";
import {
  buildContextStatus,
  buildStatusRows,
  statusCaveat,
} from "../../src/application/context-status";
import type { ContextSnapshot } from "../../src/domain/context";

const OBSERVED_AT = 1_700_000_000_000;
const DEFAULT_MAX_LENGTH = 20_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return { sessionId: "ses_handoff_fixture", observedAt: OBSERVED_AT, ...overrides };
}

/** The line directly under "## Current status" in the generated draft. */
function statusLine(state: HandoffPreviewState): string {
  const lines = state.generated.split("\n");
  const index = lines.indexOf("## Current status");
  return index === -1 ? "" : (lines[index + 1] ?? "");
}

describe("generation", () => {
  it("starts from the documented template", () => {
    const state = createHandoffPreview().state();

    expect(state.generated).toContain("# Session Handoff");
    expect(state.generated).toContain("- No session metadata supplied");
    expect(state.current).toBe(state.generated);
    expect(state.modified).toBe(false);
    expect(state.status).toBe("open");
    expect(state.validation.ok).toBe(true);
  });

  it("derives the status line from the displayed ContextStatus fields", () => {
    const preview = createHandoffPreview({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    });

    expect(statusLine(preview.state())).toBe(
      "ctx 60% · Healthy · Continue working · source: Measured",
    );
  });

  it("includes the compaction count when the status reports one", () => {
    const preview = createHandoffPreview({
      snapshot: snapshot({
        usedTokens: 144_000,
        contextLimit: 200_000,
        compactionCount: 2,
        source: "measured",
      }),
    });

    expect(statusLine(preview.state())).toBe(
      "ctx 72%! · Attention · Inspect context details · source: Measured · compactions: 2",
    );
  });

  it("uses the snapshot for provenance only, never for session metadata", () => {
    const preview = createHandoffPreview({
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    });
    const generated = preview.state().generated;

    expect(generated).toContain("- No session metadata supplied");
    expect(generated).toContain("source: Measured");
    expect(generated).not.toContain("ses_handoff_fixture");
  });

  it("keeps the session identity and observation time out of every displayed field", () => {
    const sessionId = "ses_CANARY_9f3";
    const observedAt = 1_717_171_717_171;
    const canary: ContextSnapshot = {
      sessionId,
      observedAt,
      source: "estimated",
      usedTokens: 120_000,
      contextLimit: 200_000,
    };

    const preview = createHandoffPreview({ snapshot: canary });
    const state = preview.state();
    const provenance = buildHandoffProvenance(canary);
    const toast = reduceHandoffDialog(preview, "confirm").toast?.message ?? "";

    // The caveat must be non-empty, otherwise it would cover nothing.
    expect(provenance.caveat ?? "").not.toBe("");

    const fields: Array<[string, string]> = [
      ["generated", state.generated],
      ["current", state.current],
      ["indicator", provenance.status.indicator],
      ...provenance.rows.map(
        (row): [string, string] => [`row ${row.label}`, row.value],
      ),
      ["caveat", provenance.caveat ?? ""],
      ["toast", toast],
    ];
    const forbidden = [
      sessionId,
      String(observedAt),
      new Date(observedAt).toISOString(),
    ];

    for (const [field, value] of fields) {
      for (const needle of forbidden) {
        expect(value, `${field} must not contain ${needle}`).not.toContain(needle);
      }
    }
    // No path separator may leak from the snapshot into the visible draft.
    expect(state.generated).not.toMatch(/[/\\]/);
    expect(state.current).not.toMatch(/[/\\]/);
  });
});

describe("preview state machine", () => {
  it("tracks edits and clears modified when the text matches the generated draft again", () => {
    const preview = createHandoffPreview();
    const generated = preview.state().generated;

    const edited = preview.edit("Objective: finish Gate 2");
    expect(edited.current).toBe("Objective: finish Gate 2");
    expect(edited.modified).toBe(true);

    const restored = preview.edit(generated);
    expect(restored.current).toBe(generated);
    expect(restored.modified).toBe(false);
  });

  it("resets to the generated draft and clears modified", () => {
    const preview = createHandoffPreview();
    const generated = preview.state().generated;
    preview.edit("draft");

    const reset = preview.reset();

    expect(reset.current).toBe(generated);
    expect(reset.modified).toBe(false);
  });

  it("confirms a valid draft and then ignores every later operation", () => {
    const preview = createHandoffPreview();
    const generated = preview.state().generated;

    const result = preview.confirm();

    expect(result.ok).toBe(true);
    expect(result.content).toBe(generated);
    expect(result.validation.ok).toBe(true);
    expect(preview.state().status).toBe("confirmed");

    expect(preview.edit("after confirm").current).toBe(generated);
    expect(preview.reset().current).toBe(generated);
    const second = preview.confirm();
    expect(second.ok).toBe(false);
    expect(second.content).toBeUndefined();
    expect(preview.cancel().status).toBe("confirmed");
  });

  it("rejects an invalid draft and stays open", () => {
    const preview = createHandoffPreview();
    preview.edit("   ");

    const result = preview.confirm();

    expect(result.ok).toBe(false);
    expect(result.content).toBeUndefined();
    expect(result.validation).toStrictEqual({
      ok: false,
      codes: ["empty"],
      length: 3,
      maxLength: DEFAULT_MAX_LENGTH,
    });
    expect(preview.state().status).toBe("open");
  });

  it("cancels into a settled state that yields no content", () => {
    const preview = createHandoffPreview();

    expect(preview.cancel().status).toBe("cancelled");
    const result = preview.confirm();

    expect(result.ok).toBe(false);
    expect(result.content).toBeUndefined();
    expect(preview.state().status).toBe("cancelled");
  });

  it("treats the untouched generated draft as valid", () => {
    const state = createHandoffPreview().state();

    expect(state.modified).toBe(false);
    expect(state.validation.ok).toBe(true);
    expect(state.validation.codes).toStrictEqual([]);
    expect(state.validation.maxLength).toBe(DEFAULT_MAX_LENGTH);
  });
});

describe("validation boundaries", () => {
  const MAX = 10;

  function validationOf(content: string) {
    return createHandoffPreview({ maxLength: MAX }).edit(content).validation;
  }

  it("rejects the empty draft", () => {
    expect(validationOf("")).toStrictEqual({
      ok: false,
      codes: ["empty"],
      length: 0,
      maxLength: MAX,
    });
  });

  it("treats whitespace-only content as empty", () => {
    expect(validationOf("   ")).toStrictEqual({
      ok: false,
      codes: ["empty"],
      length: 3,
      maxLength: MAX,
    });
  });

  it("accepts exactly the maximum length", () => {
    expect(validationOf("abcdefghij")).toStrictEqual({
      ok: true,
      codes: [],
      length: MAX,
      maxLength: MAX,
    });
  });

  it("rejects one character over the maximum", () => {
    expect(validationOf("abcdefghijk")).toStrictEqual({
      ok: false,
      codes: ["too_large"],
      length: MAX + 1,
      maxLength: MAX,
    });
  });

  it("reports only empty for a whitespace draft below the cap", () => {
    expect(validationOf(" ".repeat(MAX - 1))).toStrictEqual({
      ok: false,
      codes: ["empty"],
      length: MAX - 1,
      maxLength: MAX,
    });
  });

  it("reports both codes when whitespace exceeds the cap", () => {
    expect(validationOf(" ".repeat(MAX + 1))).toStrictEqual({
      ok: false,
      codes: ["empty", "too_large"],
      length: MAX + 1,
      maxLength: MAX,
    });
  });
});

describe("provenance", () => {
  const cases: Array<{
    name: string;
    input: ContextSnapshot;
    caveat: string | undefined;
  }> = [
    {
      name: "measured",
      input: snapshot({ usedTokens: 120_000, contextLimit: 200_000, source: "measured" }),
      caveat: undefined,
    },
    {
      name: "estimated",
      input: snapshot({ usedTokens: 120_000, contextLimit: 200_000, source: "estimated" }),
      caveat: "Estimated by OpenCode; not a measured context window.",
    },
    {
      name: "fallback",
      input: snapshot({ usedTokens: 95_000, contextLimit: 200_000, source: "fallback" }),
      caveat: "Derived from session token totals, not a measured context window.",
    },
    {
      name: "unavailable",
      input: snapshot({ source: "unavailable" }),
      caveat: "No context telemetry available; nothing is inferred.",
    },
  ];

  it.each(cases)(
    "$name provenance matches the context-status primitives",
    ({ input, caveat }) => {
      const provenance = buildHandoffProvenance(input);
      const status = buildContextStatus({ snapshot: input });

      expect(provenance.status).toStrictEqual(status);
      expect(provenance.rows).toStrictEqual(buildStatusRows(status));
      expect(provenance.caveat).toBe(statusCaveat(status));
      expect(provenance.caveat).toBe(caveat);
    },
  );

  it("keeps a measured zero after compaction unverified and never healthy", () => {
    const provenance = buildHandoffProvenance(
      snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    );
    const row = (label: string) =>
      provenance.rows.find((entry) => entry.label === label)?.value;

    expect(provenance.status.zeroUnverified).toBe(true);
    expect(row("Context")).toBe("0 / 160k (0%) - unverified");
    expect(row("Assessment")).toBe("Unknown");
    expect(provenance.rows.map((entry) => entry.value).join(" ")).not.toMatch(/Healthy/);
    expect(provenance.caveat).toBeUndefined();
  });
});

describe("dialog reducer", () => {
  it("confirms a valid draft, closes, and reports an info toast", () => {
    const preview = createHandoffPreview();
    preview.edit("Short handoff");

    const outcome = reduceHandoffDialog(preview, "confirm");

    expect(outcome.close).toBe(true);
    expect(outcome.confirmed).toBe("Short handoff");
    expect(outcome.preview.status).toBe("confirmed");
    expect(outcome.toast).toStrictEqual({
      variant: "info",
      message:
        "Handoff confirmed (13 characters). Held in memory; nothing was sent or changed.",
    });

    const after = reduceHandoffDialog(preview, "dismiss");
    expect(after.close).toBe(false);
    expect(after.confirmed).toBeUndefined();
    expect(after.toast).toBeUndefined();
    expect(after.preview.status).toBe("confirmed");
  });

  it("keeps an invalid draft open and warns", () => {
    const preview = createHandoffPreview();
    preview.edit("   ");

    const outcome = reduceHandoffDialog(preview, "confirm");

    expect(outcome.close).toBe(false);
    expect(outcome.confirmed).toBeUndefined();
    expect(outcome.preview.status).toBe("open");
    expect(outcome.toast).toStrictEqual({
      variant: "warning",
      message: "Handoff not confirmed: the draft is empty.",
    });
  });

  it("names the limit when the draft is too large", () => {
    const preview = createHandoffPreview({ maxLength: 10 });
    preview.edit("abcdefghijk");

    const outcome = reduceHandoffDialog(preview, "confirm");

    expect(outcome.close).toBe(false);
    expect(outcome.toast).toStrictEqual({
      variant: "warning",
      message: "Handoff not confirmed: the draft is 11 characters (limit 10).",
    });
  });

  it("cancels and closes without content or a toast", () => {
    const preview = createHandoffPreview();

    const outcome = reduceHandoffDialog(preview, "cancel");

    expect(outcome.close).toBe(true);
    expect(outcome.confirmed).toBeUndefined();
    expect(outcome.toast).toBeUndefined();
    expect(outcome.preview.status).toBe("cancelled");
  });

  it("treats dismiss exactly like cancel", () => {
    const preview = createHandoffPreview();

    const outcome = reduceHandoffDialog(preview, "dismiss");

    expect(outcome.close).toBe(true);
    expect(outcome.confirmed).toBeUndefined();
    expect(outcome.toast).toBeUndefined();
    expect(outcome.preview.status).toBe("cancelled");
  });
});

describe("hostile input", () => {
  it.each([42, null, undefined, { text: "nope" }])(
    "ignores the non-string edit %s",
    (value) => {
      const preview = createHandoffPreview();
      const before = preview.state();

      const after = preview.edit(value as unknown as string);

      expect(after).toStrictEqual(before);
    },
  );

  it("accepts a huge draft without throwing and reports it as too large", () => {
    const preview = createHandoffPreview();
    const huge = "x".repeat(50_000);

    const state = preview.edit(huge);

    expect(state.current.length).toBe(50_000);
    expect(state.modified).toBe(true);
    expect(state.validation).toStrictEqual({
      ok: false,
      codes: ["too_large"],
      length: 50_000,
      maxLength: DEFAULT_MAX_LENGTH,
    });
    expect(preview.confirm().ok).toBe(false);
  });

  it("tolerates undefined input fields", () => {
    const preview = createHandoffPreview({
      objective: undefined,
      status: undefined,
      decisions: undefined,
      snapshot: undefined,
    });
    const generated = preview.state().generated;

    expect(generated).toContain("## Objective\nNot specified");
    expect(generated).toContain("## Current status\nctx ?");
    expect(generated).toContain("- No session metadata supplied");
  });

  it("filters hostile list items and ignores a non-object snapshot", () => {
    const preview = createHandoffPreview({
      decisions: ["keep", 42, null] as unknown as string[],
      snapshot: "not-a-snapshot" as unknown as ContextSnapshot,
    });
    const generated = preview.state().generated;

    expect(generated).toContain("## Decisions and constraints\n- keep");
    expect(generated).not.toContain("- 42");
    expect(generated).not.toContain("- null");
    expect(generated).toContain("- No session metadata supplied");
  });

  it("falls back to the documented cap for a hostile maxLength", () => {
    expect(
      createHandoffPreview({ maxLength: -1 }).edit("x".repeat(20_001)).validation.maxLength,
    ).toBe(DEFAULT_MAX_LENGTH);
    expect(
      createHandoffPreview({ maxLength: Number.NaN }).edit("x").validation.maxLength,
    ).toBe(DEFAULT_MAX_LENGTH);
    expect(
      createHandoffPreview({ maxLength: 10.9 }).edit("abcdefghij").validation.ok,
    ).toBe(true);
    expect(
      createHandoffPreview({ maxLength: 10.9 }).edit("abcdefghijk").validation.codes,
    ).toStrictEqual(["too_large"]);
  });

  it("treats a null input as the default options", () => {
    const preview = createHandoffPreview(null as unknown as HandoffPreviewInput);

    expect(preview.state().generated).toContain("# Session Handoff");
    expect(preview.state().generated).toContain("- No session metadata supplied");
  });

  it("does not mutate the input object", () => {
    const input: HandoffPreviewInput = {
      objective: "Ship Gate 2",
      decisions: ["keep this"],
      completed: ["tests"],
      maxLength: 1_000,
      snapshot: snapshot({
        usedTokens: 120_000,
        contextLimit: 200_000,
        source: "measured",
      }),
    };
    const before = JSON.parse(JSON.stringify(input)) as HandoffPreviewInput;

    const preview = createHandoffPreview(input);
    preview.edit("changed");
    preview.reset();
    preview.confirm();

    expect(input).toStrictEqual(before);
  });

  it("returns an independent state snapshot on every call", () => {
    const preview = createHandoffPreview();
    const generated = preview.state().generated;
    const leaked = preview.state();
    leaked.current = "mutated by a consumer";
    leaked.modified = true;
    leaked.status = "cancelled";

    const fresh = preview.state();

    expect(fresh.current).toBe(generated);
    expect(fresh.modified).toBe(false);
    expect(fresh.status).toBe("open");
  });
});

describe("hardening regressions", () => {
  it("never displays a hostile compaction count", () => {
    const hostile = {
      sessionId: "ses_x",
      observedAt: 0,
      compactionCount: "ses_CANARY_9f3" as unknown as number,
    } as ContextSnapshot;

    const state = createHandoffPreview({ snapshot: hostile }).state();
    const provenance = buildHandoffProvenance(hostile);
    const compaction = provenance.rows.find((row) => row.label === "Compaction");

    expect(compaction?.value).toBe("None");
    expect(statusLine(state)).not.toContain("ses_CANARY_9f3");
    expect(
      provenance.rows.map((row) => `${row.label}: ${row.value}`).join("\n"),
    ).not.toContain("ses_CANARY_9f3");
    expect(state.generated).not.toContain("ses_CANARY_9f3");
  });

  it("renders a hostile source as Unknown source", () => {
    const sources: unknown[] = ["__proto__", { toString: () => "object source" }];

    for (const source of sources) {
      const provenance = buildHandoffProvenance(
        snapshot({ source: source as ContextSnapshot["source"] }),
      );
      const row = provenance.rows.find((entry) => entry.label === "Source");

      expect(row?.value).toBe("Unknown source");
      expect(row?.value).not.toContain("undefined");
      expect(row?.value).not.toContain("[object Object]");
    }
  });

  it("survives a snapshot whose usedTokens getter throws", () => {
    const hostile: ContextSnapshot = {
      sessionId: "ses_throwing",
      observedAt: 0,
      get usedTokens(): number {
        throw new Error("hostile getter");
      },
    };

    expect(() => buildHandoffProvenance(hostile)).not.toThrow();
    expect(() => createHandoffPreview({ snapshot: hostile })).not.toThrow();

    const provenance = buildHandoffProvenance(hostile);
    expect(provenance.status.source).toBe("unavailable");
    expect(provenance.status.confidence).toBe("unavailable");
    expect(provenance.status.indicator).toBe("ctx ?");

    const state = createHandoffPreview({ snapshot: hostile }).state();
    expect(statusLine(state)).toContain("ctx ?");
    expect(state.generated).toContain("- No session metadata supplied");
  });

  it("accepts exactly the default cap and rejects one UTF-16 unit more", () => {
    expect(createHandoffPreview().edit("x".repeat(20_000)).validation).toStrictEqual({
      ok: true,
      codes: [],
      length: 20_000,
      maxLength: DEFAULT_MAX_LENGTH,
    });

    const over = createHandoffPreview().edit("x".repeat(20_001)).validation;
    expect(over.ok).toBe(false);
    expect(over.codes).toStrictEqual(["too_large"]);
    expect(over.length).toBe(20_001);
    expect(over.maxLength).toBe(DEFAULT_MAX_LENGTH);
  });

  it("resolves hostile maxLength values to the documented cap", () => {
    const hostile = [Number.POSITIVE_INFINITY, null, "10", 0];

    for (const value of hostile) {
      const preview = createHandoffPreview({ maxLength: value as unknown as number });
      expect(preview.state().validation.maxLength).toBe(DEFAULT_MAX_LENGTH);
    }
  });

  it("measures the limit in UTF-16 code units", () => {
    const preview = createHandoffPreview({ maxLength: 2 });

    expect(preview.edit("👍").validation).toStrictEqual({
      ok: true,
      codes: [],
      length: 2,
      maxLength: 2,
    });
    expect(preview.edit("👍a").validation).toStrictEqual({
      ok: false,
      codes: ["too_large"],
      length: 3,
      maxLength: 2,
    });
  });

  it("warns about both validation codes in one message", () => {
    const preview = createHandoffPreview({ maxLength: 10 });
    preview.edit(" ".repeat(11));

    const outcome = reduceHandoffDialog(preview, "confirm");

    expect(outcome.close).toBe(false);
    expect(outcome.confirmed).toBeUndefined();
    expect(outcome.preview.validation.codes).toStrictEqual(["empty", "too_large"]);
    expect(outcome.toast).toStrictEqual({
      variant: "warning",
      message: "Handoff not confirmed: the draft is empty and exceeds the 10 character limit.",
    });
  });

  it("ignores edit, reset and confirm after cancel", () => {
    const preview = createHandoffPreview();
    preview.edit("draft before cancel");
    preview.cancel();

    const edited = preview.edit("after cancel");
    const reset = preview.reset();
    const confirmed = preview.confirm();

    expect(edited).toStrictEqual(reset);
    expect(edited.current).toBe("draft before cancel");
    expect(edited.status).toBe("cancelled");
    expect(confirmed.ok).toBe(false);
    expect(confirmed.content).toBeUndefined();
    expect(preview.state().status).toBe("cancelled");
  });

  it("ignores an unknown runtime event", () => {
    const preview = createHandoffPreview();
    const before = preview.state();

    const outcome = reduceHandoffDialog(preview, "submit" as never);

    expect(outcome).toStrictEqual({ preview: before, close: false });
    expect(preview.state().status).toBe("open");
  });

  it("does not cancel or toast after a confirmation", () => {
    const preview = createHandoffPreview();
    preview.edit("valid handoff");
    const confirmed = reduceHandoffDialog(preview, "confirm");
    expect(confirmed.close).toBe(true);
    expect(confirmed.confirmed).toBe("valid handoff");

    const cancelled = reduceHandoffDialog(preview, "cancel");

    expect(cancelled.close).toBe(false);
    expect(cancelled.confirmed).toBeUndefined();
    expect(cancelled.toast).toBeUndefined();
    expect(cancelled.preview.status).toBe("confirmed");
  });

  it("uses an explicit status and renders every optional generation field", () => {
    const state = createHandoffPreview({
      objective: "   ",
      status: "Custom status override",
      completed: ["Finished the parser"],
      files: ["src/parser.ts"],
      blockers: ["Waiting on review"],
      nextSteps: ["Ship the release"],
    }).state();

    expect(state.generated).toContain("## Objective\nNot specified");
    expect(state.generated).toContain("## Current status\nCustom status override");
    expect(state.generated).toContain("## Completed work\n- Finished the parser");
    expect(state.generated).toContain("## Relevant files\n- src/parser.ts");
    expect(state.generated).toContain("## Blockers\n- Waiting on review");
    expect(state.generated).toContain("## Next steps\n- Ship the release");
  });
});
