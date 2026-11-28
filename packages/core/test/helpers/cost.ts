// Cost tests that hold under load (phase 19 final fix wave). A bare bound in milliseconds fails when other work shares
// the machine, as several did in full runs at a load of 5 to 12. These compare a small run with a large one instead:
// both take the load, so their ratio holds where the times don't. Each is the best of three, run in turns (small,
// large, small, …) so a busy spell skews both alike, with only a loose absolute guard against a collapse.
import { expect } from "vitest";

/** The time `f` takes, in ms. */
export const timeOf = (f: () => unknown): number => {
  const t = performance.now();
  f();
  return performance.now() - t;
};

/** The best of `runs` times each of `small` and `large`, taken in turns. */
export function bestPair(small: () => unknown, large: () => unknown, runs = 3): { small: number; large: number } {
  let s = Infinity;
  let l = Infinity;
  for (let r = 0; r < runs; r++) {
    s = Math.min(s, timeOf(small));
    l = Math.min(l, timeOf(large));
  }
  return { small: s, large: l };
}

export interface CostOptions {
  /** The large run is `factor` times the small one's size (default 4). */
  factor?: number;
  /** How the cost grows with the size when it is right: "linear" (the default) or "constant". */
  growth?: "linear" | "constant";
  /** A loose bound on the large run, in ms, against a collapse only (default 20 s). */
  guard?: number;
  /** Added to the ratio's bound, in ms, for timer noise on short runs (default 20). */
  slack?: number;
  runs?: number;
}

/**
 * Expects `run(large)` to cost what `run(small)` costs times the growth expected, within twice that: a linear cost at
 * 4 times the size is about 4 times the small run, and the bound is 8, where a quadratic one is 16. A constant cost
 * (growth "constant") is bounded by 2 times the small run, where a linear one is `factor` times it.
 */
export function expectCostGrowth(label: string, run: (size: number) => unknown, small: number, options: CostOptions = {}): { small: number; large: number } {
  const factor = options.factor ?? 4;
  const large = Math.round(small * factor);
  // A small run of a few ms is mostly timer noise: each measured run repeats the call until the small one takes 25 ms
  // (up to 1,024 times), the same number of times at both sizes.
  let reps = 1;
  while (reps < 1024 && timeOf(() => { for (let i = 0; i < reps; i++) run(small); }) < 25) reps *= 2;
  const each = (size: number): void => { for (let i = 0; i < reps; i++) run(size); };
  const times = bestPair(() => each(small), () => each(large), options.runs ?? 3);
  const expected = options.growth === "constant" ? 1 : factor;
  expect(times.large, `${label}: the large run against the guard`).toBeLessThan(options.guard ?? 20_000);
  expect(times.large, `${label}: ${times.large.toFixed(0)} ms at ${large} against ${times.small.toFixed(0)} ms at ${small}`)
    .toBeLessThan(2 * expected * times.small + (options.slack ?? 20));
  return times;
}
