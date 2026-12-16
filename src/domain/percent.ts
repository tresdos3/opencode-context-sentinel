/**
 * Truncated whole percentage of a non-negative finite ratio.
 *
 * Truncation never rounds up, but it tolerates binary floating-point error:
 * a `1e-9` epsilon in percent space is added before flooring, so 0.29 reads
 * 29% even though 0.29 * 100 is 28.999999999999996, while 0.6999 still reads
 * 69%. Because of that epsilon, a value within the tiny band of a threshold
 * may display the threshold (0.7 reads 70%) while the evaluator compares the
 * exact value; this is unobservable for real token ratios.
 *
 * Returns undefined for a non-finite or negative value, or when the
 * percentage itself would not be finite (e.g. Number.MAX_VALUE).
 */
export function percentOf(value: number): number | undefined {
  if (!Number.isFinite(value) || value < 0) {
    return undefined;
  }
  const percent = value * 100;
  if (!Number.isFinite(percent)) {
    return undefined;
  }
  return Math.floor(percent + 1e-9);
}

/** `percentOf` as display text: `"61%"`, or `"?"` when the value is unusable. */
export function formatPercent(value: number): string {
  const percent = percentOf(value);
  return percent === undefined ? "?" : `${percent}%`;
}
