import { describe, expect, it } from "vitest";
import {
  buildContextStatus,
  buildStatusRows,
  type ContextStatus,
} from "../../src/application/context-status";
import type { ContextSnapshot } from "../../src/domain/context";
import { evaluateContext } from "../../src/domain/evaluator";
import { formatPercent } from "../../src/domain/percent";

const OBSERVED_AT = 1_700_000_000_000;

function snapshot(overrides: Partial<ContextSnapshot> = {}): ContextSnapshot {
  return { sessionId: "ses_status_hardening", observedAt: OBSERVED_AT, ...overrides };
}

function contextRow(status: ContextStatus): string | undefined {
  return buildStatusRows(status).find((row) => row.label === "Context")?.value;
}

describe("measured zero resolved only from an explicit utilization", () => {
  it("marks a zero utilization after compaction as unverified", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ utilization: 0, compactionCount: 1, source: "measured" }),
    });

    expect(status.zeroUnverified).toBe(true);
    expect(status.level).toBe("unknown");
    expect(status.recommendedAction).toBe("inspect");
    expect(status.indicator).toBe("ctx 0%?");
    expect(contextRow(status)).toBe(
      "utilization 0% (token counts unavailable) - unverified",
    );
    expect(status.reasons.map((reason) => reason.code)).toStrictEqual([
      "unverified_zero_after_compaction",
    ]);
  });

  it("keeps a zero utilization healthy when no compaction is recorded", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ utilization: 0, source: "measured" }),
    });

    expect(status.zeroUnverified).toBe(false);
    expect(status.level).toBe("healthy");
    expect(status.recommendedAction).toBe("continue");
    expect(status.indicator).toBe("ctx 0%");
    expect(contextRow(status)).toBe("utilization 0% (token counts unavailable)");
    expect(status.reasons.map((reason) => reason.code)).toStrictEqual([
      "within_normal_range",
    ]);
  });
});

describe("stronger signals survive an unverified zero", () => {
  it("keeps the task-completed assessment and its reason", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
        taskCompleted: true,
      }),
    });

    expect(status.zeroUnverified).toBe(true);
    expect(status.level).toBe("consider_new_session");
    expect(status.levelLabel).toBe("Consider a new session");
    expect(status.recommendedAction).toBe("prepare_handoff");
    expect(status.actionLabel).toBe("Prepare a handoff (informational)");
    expect(status.reasons.map((reason) => reason.code)).toStrictEqual([
      "task_completed",
    ]);
    expect(status.reasons.map((reason) => reason.code)).not.toContain(
      "unverified_zero_after_compaction",
    );
  });

  it("keeps the objective-changed assessment and its reason", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
        objectiveChanged: true,
      }),
    });

    expect(status.zeroUnverified).toBe(true);
    expect(status.level).toBe("consider_new_session");
    expect(status.levelLabel).toBe("Consider a new session");
    expect(status.recommendedAction).toBe("prepare_handoff");
    expect(status.actionLabel).toBe("Prepare a handoff (informational)");
    expect(status.reasons.map((reason) => reason.code)).toStrictEqual([
      "objective_changed",
    ]);
    expect(status.reasons.map((reason) => reason.code)).not.toContain(
      "unverified_zero_after_compaction",
    );
  });
});

describe("indicator for a measured zero after compaction", () => {
  it("renders ctx ? when utilization cannot be resolved", () => {
    const status = buildContextStatus({
      snapshot: snapshot({ usedTokens: 0, compactionCount: 1, source: "measured" }),
    });

    expect(status.utilization).toBeUndefined();
    expect(status.zeroUnverified).toBe(true);
    expect(status.indicator).toBe("ctx ?");
    expect(status.indicator).not.toBe("ctx 0%?");
    expect(contextRow(status)).toBe("0 tokens (window limit unknown) - unverified");
  });

  it("renders ctx 0%? when a valid limit resolves the zero utilization", () => {
    const status = buildContextStatus({
      snapshot: snapshot({
        usedTokens: 0,
        contextLimit: 160_000,
        compactionCount: 1,
        source: "measured",
      }),
    });

    expect(status.utilization).toBe(0);
    expect(status.zeroUnverified).toBe(true);
    expect(status.indicator).toBe("ctx 0%?");
    expect(contextRow(status)).toBe("0 / 160k (0%) - unverified");
  });
});

describe("reason isolation between statuses", () => {
  it("returns a fresh unverified-zero reason so mutation cannot leak into the next status", () => {
    const input = snapshot({ utilization: 0, compactionCount: 1, source: "measured" });
    const earlier = buildContextStatus({ snapshot: input });
    const MUTATED = "mutated by a consumer";
    earlier.reasons[0].title = MUTATED;
    earlier.reasons[0].detail = MUTATED;

    const later = buildContextStatus({ snapshot: input });

    expect(earlier.reasons[0]?.title).toBe(MUTATED);
    expect(later.reasons[0]).not.toBe(earlier.reasons[0]);
    expect(later.reasons[0]?.title).toBe("Unverified zero measurement");
    expect(later.reasons[0]?.detail).not.toContain(MUTATED);
  });
});

describe("documented floating-point limit", () => {
  it("documents the epsilon boundary: 0.6999999999999998 displays 70% yet evaluates healthy (known limit, not desired behavior)", () => {
    const justBelowAttention = 0.6999999999999998;

    // The epsilon in percentOf exists so 0.29 does not display as 28%. A side
    // effect is that a value just below the attention threshold displays at
    // the threshold while the evaluator compares the exact value.
    expect(justBelowAttention).toBeLessThan(0.7);
    expect(formatPercent(justBelowAttention)).toBe("70%");
    expect(
      evaluateContext(snapshot({ utilization: justBelowAttention, source: "measured" }))
        .level,
    ).toBe("healthy");

    // At the exact threshold the evaluator does warn.
    expect(
      evaluateContext(snapshot({ utilization: 0.7, source: "measured" })).level,
    ).toBe("attention");
  });
});
