/** Returns the value when it is a finite number >= 0, otherwise undefined. */
export function asFiniteNonNegative(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Returns the value when it is a finite number > 0, otherwise undefined. */
export function asFinitePositive(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}
