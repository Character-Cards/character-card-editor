import { spawnPatternWorker } from "../workers/spawn.ts";
import type { WorkerLike } from "../validate/client.ts";
import { SAMPLE_LIMIT, SAMPLE_TOO_LONG, type PatternResponse, type PatternResult } from "./pattern-protocol.ts";

/** How long a pattern may run (main §9.3, phase 3 §5.3). */
export const PATTERN_LIMIT_MS = 250;
export const TOO_SLOW = "pattern too slow";

export interface PatternTester {
  test(pattern: string, flags: string, replacement: string, text: string): Promise<PatternResult>;
  dispose(): void;
}

/** Runs patterns in a dedicated Worker, one test at a time. A test still running after `limitMs` is answered
 * "pattern too slow"; its Worker is terminated (the only way to stop a runaway pattern) and the next test starts a
 * new one. A Worker that fails is replaced the same way. */
export function workerPatternTester(spawn: () => WorkerLike, limitMs = PATTERN_LIMIT_MS): PatternTester {
  let worker: WorkerLike | undefined;
  let seq = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const kill = () => {
    worker?.terminate();
    worker = undefined;
  };
  const once = (pattern: string, flags: string, replacement: string, text: string) =>
    new Promise<PatternResult>((resolve) => {
      const n = ++seq;
      let w: WorkerLike;
      try {
        w = worker ??= spawn();
      } catch (e) {
        resolve({ ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) });
        return;
      }
      const done = (result: PatternResult) => {
        clearTimeout(timer);
        w.onmessage = null;
        w.onerror = null;
        w.onmessageerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => {
        kill();
        done({ ok: false, reason: "timeout", message: TOO_SLOW });
      }, limitMs);
      w.onmessage = (e) => {
        const r = e.data as PatternResponse | null;
        if (typeof r !== "object" || r === null || typeof r.seq !== "number" || typeof r.result !== "object" || r.result === null) {
          kill();
          done({ ok: false, reason: "error", message: "The pattern tester sent an unreadable reply." });
          return;
        }
        if (r.seq === n) done(r.result);
      };
      w.onerror = (e) => {
        e.preventDefault();
        kill();
        done({ ok: false, reason: "error", message: e.message || "The pattern tester stopped." });
      };
      w.onmessageerror = () => {
        kill();
        done({ ok: false, reason: "error", message: "The pattern tester sent an unreadable reply." });
      };
      try {
        w.postMessage({ seq: n, pattern, flags, replacement, text });
      } catch (e) {
        kill();
        done({ ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) });
      }
    });
  return {
    test(pattern, flags, replacement, text) {
      if (text.length > SAMPLE_LIMIT) return Promise.resolve({ ok: false, reason: "error", message: SAMPLE_TOO_LONG });
      const run = queue.then(() => once(pattern, flags, replacement, text));
      queue = run;
      return run;
    },
    dispose: kill,
  };
}

/** Where there are no Workers at all (jsdom), patterns are never run on the page's own thread. */
export const noWorkerTester: PatternTester = {
  test: async () => ({ ok: false, reason: "error", message: "This browser can't start a Worker, so patterns can't be tested safely." }),
  dispose: () => {},
};

let shared: PatternTester | undefined;

/** The app's pattern tester, started on first use. */
export function sharedPatternTester(): PatternTester {
  shared ??= typeof Worker === "function" ? workerPatternTester(spawnPatternWorker) : noWorkerTester;
  return shared;
}

/** Test one pattern in the app's pattern Worker (phase 3 §5.3). */
export const testPattern = (pattern: string, flags: string, replacement: string, text: string): Promise<PatternResult> =>
  sharedPatternTester().test(pattern, flags, replacement, text);
