import { describe, expect, it } from "vitest";
import { formatPercent as formatPercentFromStatus } from "../../src/application/context-status";
import { formatPercent, percentOf } from "../../src/domain/percent";

const USABLE: Array<{ value: number; percent: number }> = [
  { value: 0, percent: 0 },
  { value: 0.29, percent: 29 },
  { value: 0.615, percent: 61 },
  { value: 0.6999, percent: 69 },
  { value: 0.7, percent: 70 },
  { value: 0.85, percent: 85 },
  { value: 1.5, percent: 150 },
];

const UNUSABLE: number[] = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  -1,
  Number.MAX_VALUE,
];

describe("percentOf", () => {
  it.each(USABLE)("truncates $value to $percent", ({ value, percent }) => {
    expect(percentOf(value)).toBe(percent);
  });

  it("corrects binary floating-point error instead of rounding down", () => {
    // 0.29 * 100 is 28.999999999999996 without the epsilon correction.
    expect(0.29 * 100).toBeLessThan(29);
    expect(percentOf(0.29)).toBe(29);
  });

  it.each(UNUSABLE)("returns undefined for the unusable value %s", (value) => {
    expect(percentOf(value)).toBeUndefined();
  });
});

describe("formatPercent", () => {
  it.each(USABLE)("renders $value as $percent%", ({ value, percent }) => {
    expect(formatPercent(value)).toBe(`${percent}%`);
  });

  it("keeps the exact threshold boundaries on their own side", () => {
    expect(formatPercent(0.6999)).toBe("69%");
    expect(formatPercent(0.7)).toBe("70%");
    expect(formatPercent(0.85)).toBe("85%");
  });

  it.each(UNUSABLE)("renders the unusable value %s as ?", (value) => {
    expect(formatPercent(value)).toBe("?");
  });

  it("is the same function re-exported from context-status", () => {
    expect(formatPercentFromStatus).toBe(formatPercent);
  });
});
