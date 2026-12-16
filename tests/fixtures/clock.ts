/** Deterministic clock for TTL and observed-at assertions. No timers, no sleeps. */
export interface FakeClock {
  now: () => number;
  advance: (ms: number) => void;
  set: (value: number) => void;
}

export function createFakeClock(start: number): FakeClock {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
    set: (value) => {
      current = value;
    },
  };
}
