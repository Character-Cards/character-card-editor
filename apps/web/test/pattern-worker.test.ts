// @vitest-environment node
import { describe, expect, test } from "vitest";
import { Worker } from "node:worker_threads";
import { runPattern } from "../src/scripts/pattern.worker.ts";
import { MATCH_TEXT_LIMIT, MAX_GROUPS, REPLY_LIMIT, MAX_MATCHES, OUTPUT_LIMIT, SAMPLE_LIMIT, SAMPLE_TOO_LONG } from "../src/scripts/pattern-protocol.ts";
import { TOO_SLOW, workerPatternTester } from "../src/scripts/testPattern.ts";
import type { WorkerLike } from "../src/validate/client.ts";

const run = (pattern: string, flags: string, replacement: string, text: string) => runPattern({ seq: 1, pattern, flags, replacement, text });

describe("runPattern (inside the Worker)", () => {
  test("g replaces every match and lists them, with their groups", () => {
    expect(run("\\[sold: (\\d+)\\]", "g", "($1 sold)", "a [sold: 3] b [sold: 12]")).toEqual({
      ok: true, output: "a (3 sold) b (12 sold)", truncated: false, outputTruncated: false, matchesTruncated: false,
      matches: [{ index: 2, text: "[sold: 3]", groups: ["3"], truncated: false }, { index: 14, text: "[sold: 12]", groups: ["12"], truncated: false }],
    });
  });
  test("without g only the first match is replaced (§11.3)", () => {
    expect(run("o", "", "0", "foo boo")).toEqual({ ok: true, output: "f0o boo", truncated: false, outputTruncated: false, matchesTruncated: false, matches: [{ index: 1, text: "o", groups: [], truncated: false }] });
  });
  test("ECMAScript replacement forms, and a group that didn't take part", () => {
    const r = run("(?<w>\\w+)(x)?", "", "$<w>-$2-$&-$$", "hi");
    expect(r).toEqual({ ok: true, output: "hi--hi-$", truncated: false, outputTruncated: false, matchesTruncated: false, matches: [{ index: 0, text: "hi", groups: ["hi", null], truncated: false }] });
  });
  test("no match", () => {
    expect(run("z", "g", "y", "abc")).toEqual({ ok: true, output: "abc", matches: [], truncated: false, outputTruncated: false, matchesTruncated: false });
  });
  test("an invalid pattern or flag", () => {
    expect(run("a(", "", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/Invalid regular expression/) });
    expect(run("a", "gq", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/flags/i) });
  });
  test("a huge replacement can't make a huge reply: the output is cut", () => {
    const r = run("(?:)", "g", "x".repeat(1_000_000), "a".repeat(200));
    expect(r).toMatchObject({ ok: true, outputTruncated: true });
    expect(r.ok && r.output).toHaveLength(OUTPUT_LIMIT);
  });
  test("an oversized replace is an error, not a crash", () => {
    expect(run("(?:)", "g", "x".repeat(10_000_000), "a".repeat(200))).toMatchObject({ ok: false, reason: "error" });
  });
  test("long match text and group values are cut, and flagged", () => {
    const r = run("(a+)", "", "", "a".repeat(1000));
    expect(r.ok && r.matches[0]).toMatchObject({ truncated: true });
    expect(r.ok && r.matches[0]!.text).toHaveLength(MATCH_TEXT_LIMIT);
    expect(r.ok && r.matches[0]!.groups[0]).toHaveLength(MATCH_TEXT_LIMIT);
  });
  test("a pattern with a thousand groups can't make a huge reply", () => {
    const pattern = "(?:(?=(.{200})))".repeat(1000) + ".";
    const r = run(pattern, "g", "", "x".repeat(300));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const size = r.output.length + r.matches.reduce((n, m) => n + m.text.length + m.groups.reduce((k, g) => k + (g?.length ?? 0), 0), 0);
    expect(size).toBeLessThanOrEqual(REPLY_LIMIT);
    expect(r.matches[0]!.groups).toHaveLength(MAX_GROUPS);
    expect(r.matches[0]!.truncated).toBe(true);
    expect(JSON.stringify(r).length).toBeLessThan(REPLY_LIMIT + 20_000);
  });
  test("when the reply budget runs out, listing stops and says so", () => {
    const r = run("(?:(?=(.{200})))".repeat(20) + ".", "g", "", "x".repeat(300));
    expect(r).toMatchObject({ ok: true, matchesTruncated: true });
    expect(r.ok && r.matches.length).toBeGreaterThan(0);
  });
  test("a sample longer than the limit is refused", () => {
    expect(run("a", "", "", "a".repeat(SAMPLE_LIMIT + 1))).toEqual({ ok: false, reason: "error", message: SAMPLE_TOO_LONG });
  });
  test("only the first matches are listed; the output is complete", () => {
    const r = run("a", "g", "b", "a".repeat(MAX_MATCHES + 5));
    expect(r).toMatchObject({ ok: true, output: "b".repeat(MAX_MATCHES + 5), truncated: true, outputTruncated: false, matchesTruncated: false });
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
  /** Resolves once the thread has loaded the handler (its first message, "ready", which never reaches onmessage). */
  readonly ready: Promise<void>;
  constructor() {
    let started!: () => void;
    this.ready = new Promise((resolve) => (started = resolve));
    this.thread.on("message", (data: unknown) => {
      if (data === "ready") started();
      else this.onmessage?.({ data } as MessageEvent);
    });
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

/**
 * Threads started and loaded before the tester asks for them, handed out in order. Starting a thread (and loading
 * the TypeScript handler in it) is not part of what these tests time: on a loaded machine it alone can take longer
 * than the 250 ms limit, which made a test that spawned on demand answer "pattern too slow" at random.
 */
async function startedThreads(n: number): Promise<{ spawn: () => ThreadWorker; threads: ThreadWorker[]; spawned: () => number }> {
  const threads = Array.from({ length: n }, () => new ThreadWorker());
  await Promise.all(threads.map((t) => t.ready));
  let next = 0;
  return {
    threads,
    spawn: () => {
      const t = threads[next];
      if (!t) throw new Error("the test started too few threads");
      next++;
      return t;
    },
    spawned: () => next,
  };
}

// /^(a+)+$/ backtracks exponentially on "aaa…ab": it would run for far longer than any test.
const CATASTROPHIC = ["^(a+)+$", "", "x", `${"a".repeat(40)}b`] as const;

describe("testPattern's Worker client, on a real thread", () => {
  test("a pattern's result comes back from the Worker", async () => {
    const { spawn } = await startedThreads(1);
    const tester = workerPatternTester(spawn);
    expect(await tester.test("b", "g", "B", "abcb")).toMatchObject({ ok: true, output: "aBcB" });
    expect(await tester.test("(", "", "", "x")).toMatchObject({ ok: false, reason: "invalid" });
    tester.dispose();
  });

  test("a catastrophic pattern is stopped at the limit: the Worker is terminated and the next test gets a new one", async () => {
    const { spawn, threads: workers, spawned } = await startedThreads(2);
    const tester = workerPatternTester(spawn, 250);
    expect(await tester.test("a", "", "b", "a")).toMatchObject({ ok: true, output: "b" });
    const started = performance.now();
    expect(await tester.test(...CATASTROPHIC)).toEqual({ ok: false, reason: "timeout", message: TOO_SLOW });
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(240);
    expect(took).toBeLessThan(2000);
    expect(workers[0]!.terminated).toBe(true);
    expect(await tester.test("a", "g", "b", "aa")).toMatchObject({ ok: true, output: "bb" });
    expect(spawned()).toBe(2);
    expect(workers[1]!.terminated).toBe(false);
    tester.dispose();
    expect(workers[1]!.terminated).toBe(true);
  });

  test("tests run one at a time, so a slow one doesn't use up the next one's time", async () => {
    const { spawn, threads } = await startedThreads(2);
    const tester = workerPatternTester(spawn, 250);
    await tester.test("a", "", "b", "a");
    const [slow, quick] = await Promise.all([tester.test(...CATASTROPHIC), tester.test("c", "", "d", "c")]);
    expect(slow).toMatchObject({ reason: "timeout" });
    expect(quick).toMatchObject({ ok: true, output: "d" });
    tester.dispose();
    for (const t of threads) t.terminate();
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

  const fake = (post: (w: WorkerLike) => void): (() => WorkerLike) => () => {
    const w: WorkerLike = { onmessage: null, onerror: null, onmessageerror: null, terminate() {}, postMessage() { post(w); } };
    return w;
  };
  test("an unreadable reply restarts the Worker", async () => {
    let n = 0;
    const t = workerPatternTester(() => { n++; return fake((w) => queueMicrotask(() => w.onmessageerror?.({} as MessageEvent)))(); });
    expect(await t.test("a", "", "", "a")).toMatchObject({ ok: false, reason: "error", message: expect.stringMatching(/unreadable/) });
    await t.test("a", "", "", "a");
    expect(n).toBe(2);
  });
  test("postMessage throwing is reported", async () => {
    const t = workerPatternTester(fake(() => { throw new Error("DataCloneError"); }));
    expect(await t.test("a", "", "", "a")).toEqual({ ok: false, reason: "error", message: "DataCloneError" });
  });
  test("a malformed reply is an error, not 'too slow'", async () => {
    for (const bad of [null, "x", {}, { seq: 1 }, { seq: "1", result: {} }]) {
      const t = workerPatternTester(fake((w) => queueMicrotask(() => w.onmessage?.({ data: bad } as MessageEvent))));
      expect(await t.test("a", "", "", "a")).toMatchObject({ ok: false, reason: "error" });
    }
  });
  test("a sample over the limit is refused before reaching the Worker", async () => {
    let spawned = 0;
    const t = workerPatternTester(() => { spawned++; throw new Error("no"); });
    expect(await t.test("a", "", "", "a".repeat(SAMPLE_LIMIT + 1))).toEqual({ ok: false, reason: "error", message: SAMPLE_TOO_LONG });
    expect(spawned).toBe(0);
  });
});
