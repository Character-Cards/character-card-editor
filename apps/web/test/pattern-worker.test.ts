// @vitest-environment node
import { describe, expect, test } from "vitest";
import { Worker } from "node:worker_threads";
import { runPattern } from "../src/scripts/pattern.worker.ts";
import { MAX_MATCHES } from "../src/scripts/pattern-protocol.ts";
import { TOO_SLOW, workerPatternTester } from "../src/scripts/testPattern.ts";
import type { WorkerLike } from "../src/validate/client.ts";

const run = (pattern: string, flags: string, replacement: string, text: string) => runPattern({ seq: 1, pattern, flags, replacement, text });

describe("runPattern (inside the Worker)", () => {
  test("g replaces every match and lists them, with their groups", () => {
    expect(run("\\[sold: (\\d+)\\]", "g", "($1 sold)", "a [sold: 3] b [sold: 12]")).toEqual({
      ok: true, output: "a (3 sold) b (12 sold)", truncated: false,
      matches: [{ index: 2, text: "[sold: 3]", groups: ["3"] }, { index: 14, text: "[sold: 12]", groups: ["12"] }],
    });
  });
  test("without g only the first match is replaced (§11.3)", () => {
    expect(run("o", "", "0", "foo boo")).toEqual({ ok: true, output: "f0o boo", truncated: false, matches: [{ index: 1, text: "o", groups: [] }] });
  });
  test("ECMAScript replacement forms, and a group that didn't take part", () => {
    const r = run("(?<w>\\w+)(x)?", "", "$<w>-$2-$&-$$", "hi");
    expect(r).toEqual({ ok: true, output: "hi--hi-$", truncated: false, matches: [{ index: 0, text: "hi", groups: ["hi", null] }] });
  });
  test("no match", () => {
    expect(run("z", "g", "y", "abc")).toEqual({ ok: true, output: "abc", matches: [], truncated: false });
  });
  test("an invalid pattern or flag", () => {
    expect(run("a(", "", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/Invalid regular expression/) });
    expect(run("a", "gq", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/flags/i) });
  });
  test("only the first matches are listed; the output is complete", () => {
    const r = run("a", "g", "b", "a".repeat(MAX_MATCHES + 5));
    expect(r).toMatchObject({ ok: true, output: "b".repeat(MAX_MATCHES + 5), truncated: true });
    expect(r.ok && r.matches).toHaveLength(MAX_MATCHES);
  });
});

/** A node:worker_threads thread running the pattern Worker's handler, behind the browser Worker's interface. */
class ThreadWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  readonly thread = new Worker(new URL("./pattern-node-worker.ts", import.meta.url));
  terminated = false;
  constructor() {
    this.thread.on("message", (data: unknown) => this.onmessage?.({ data } as MessageEvent));
    this.thread.on("messageerror", () => this.onmessageerror?.({} as MessageEvent));
    this.thread.on("error", (e: Error) => this.onerror?.({ message: e.message, preventDefault() {} } as ErrorEvent));
  }
  postMessage(message: unknown): void {
    this.thread.postMessage(message);
  }
  terminate(): void {
    this.terminated = true;
    void this.thread.terminate();
  }
}

// /^(a+)+$/ backtracks exponentially on "aaa…ab": it would run for far longer than any test.
const CATASTROPHIC = ["^(a+)+$", "", "x", `${"a".repeat(40)}b`] as const;

describe("testPattern's Worker client, on a real thread", () => {
  test("a pattern's result comes back from the Worker", async () => {
    const tester = workerPatternTester(() => new ThreadWorker());
    expect(await tester.test("b", "g", "B", "abcb")).toMatchObject({ ok: true, output: "aBcB" });
    expect(await tester.test("(", "", "", "x")).toMatchObject({ ok: false, reason: "invalid" });
    tester.dispose();
  });

  test("a catastrophic pattern is stopped at the limit: the Worker is terminated and the next test gets a new one", async () => {
    const workers: ThreadWorker[] = [];
    const tester = workerPatternTester(() => { const w = new ThreadWorker(); workers.push(w); return w; }, 250);
    expect(await tester.test("a", "", "b", "a")).toMatchObject({ ok: true, output: "b" }); // the thread is up
    const started = performance.now();
    expect(await tester.test(...CATASTROPHIC)).toEqual({ ok: false, reason: "timeout", message: TOO_SLOW });
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(240);
    expect(took).toBeLessThan(2000);
    expect(workers[0]!.terminated).toBe(true);
    expect(await tester.test("a", "g", "b", "aa")).toMatchObject({ ok: true, output: "bb" });
    expect(workers).toHaveLength(2);
    expect(workers[1]!.terminated).toBe(false);
    tester.dispose();
    expect(workers[1]!.terminated).toBe(true);
  });

  test("tests run one at a time, so a slow one doesn't use up the next one's time", async () => {
    const tester = workerPatternTester(() => new ThreadWorker(), 250);
    await tester.test("a", "", "b", "a");
    const [slow, quick] = await Promise.all([tester.test(...CATASTROPHIC), tester.test("c", "", "d", "c")]);
    expect(slow).toMatchObject({ reason: "timeout" });
    expect(quick).toMatchObject({ ok: true, output: "d" });
    tester.dispose();
  });

  test("a Worker that can't start, or fails, is reported", async () => {
    const blocked = workerPatternTester(() => { throw new Error("blocked by CSP"); });
    expect(await blocked.test("a", "", "", "a")).toEqual({ ok: false, reason: "error", message: "blocked by CSP" });
    let n = 0;
    const failing = workerPatternTester(() => {
      n++;
      const w: WorkerLike = { onmessage: null, onerror: null, onmessageerror: null, terminate() {}, postMessage() { queueMicrotask(() => w.onerror?.({ message: "boom", preventDefault() {} } as ErrorEvent)); } };
      return w;
    });
    expect(await failing.test("a", "", "", "a")).toEqual({ ok: false, reason: "error", message: "boom" });
    await failing.test("a", "", "", "a");
    expect(n).toBe(2);
  });
});
