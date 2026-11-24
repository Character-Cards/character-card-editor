// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { MessageChannel, type MessagePort } from "node:worker_threads";
import { liftJson, validate, type JsonObject } from "@ccedit/core";
import { attach, type Port } from "../src/validate/validate.worker.ts";
import { inlineValidator, REQUEST_TIMEOUT_MS, workerValidator, type WorkerLike } from "../src/validate/client.ts";

/** The worker module's handler on the far end of a real MessageChannel: every request and response is
 * structured-cloned exactly as between a page and its Worker. */
class ChannelWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  terminated = false;
  readonly #near: MessagePort;
  constructor() {
    const { port1, port2 } = new MessageChannel();
    attach(port2 as unknown as Port);
    this.#near = port1;
    port1.on("message", (data: unknown) => this.onmessage?.({ data } as MessageEvent));
  }
  postMessage(message: unknown): void {
    this.#near.postMessage(message);
  }
  terminate(): void {
    this.terminated = true;
    this.#near.close();
  }
  /** What a Worker does when its script throws outside a message handler. */
  crash(message: string): void {
    this.onerror?.({ message, preventDefault() {} } as ErrorEvent);
  }
}

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const corpus = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string) => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));

/** A card most rules have something to say about. */
const busy = (): JsonObject => {
  const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "Busy", description: "<BOT>", tags: ["nsfw"] } });
  const data = doc.data as JsonObject;
  data.extensions = { rating: "adult" };
  data.assets = [{ type: "icon", uri: "ccdefault:", name: "a", ext: "png" }, { type: "icon", uri: "ccdefault:", name: "b", ext: "png", rating: "adult" }];
  data.scripts = [{ find: "/a(/", replace: "", targets: ["ai_output"], mode: "display" }];
  data.character_book = { extensions: {}, entries: [{ id: 1, keys: ["/[/"], use_regex: true, enabled: true, insertion_order: 0, extensions: {}, content: "Text\n@@depth x" }] };
  return doc;
};

describe("validation in a Worker equals inline validation", () => {
  test.each(corpus)("%s", async (file) => {
    const { doc, kind, report } = lifted(file);
    const pending = report.changes.filter((c) => c.kind === "judgement").map((c) => c.id);
    const validator = workerValidator(() => new ChannelWorker());
    expect(await validator.validate(doc, kind, pending)).toEqual(validate(doc, kind, { pending }));
    validator.dispose();
  });
  test("a card with many problems, and the inline fallback", async () => {
    const doc = busy();
    const pending = ["tags-rating:/data/rating"];
    const expected = validate(doc, "card", { pending });
    expect(new Set(expected.map((d) => d.rule)).size).toBeGreaterThanOrEqual(5);
    expect(await workerValidator(() => new ChannelWorker()).validate(doc, "card", pending)).toEqual(expected);
    expect(await inlineValidator().validate(doc, "card", pending)).toEqual(expected);
  });
});

describe("the client", () => {
  test("overlapping requests each get their own answer, from one Worker", async () => {
    let spawned = 0;
    const validator = workerValidator(() => { spawned++; return new ChannelWorker(); });
    const a = busy();
    const b = lifted("v3-minimal.json").doc;
    const [ra, rb] = await Promise.all([validator.validate(a, "card", []), validator.validate(b, "card", [])]);
    expect(ra).toEqual(validate(a, "card"));
    expect(rb).toEqual(validate(b, "card"));
    expect(spawned).toBe(1);
  });
  test("an exception in validate() comes back as a rejected request", async () => {
    const validator = workerValidator(() => new ChannelWorker());
    await expect(validator.validate({ data: {} }, "bogus" as "card", [])).rejects.toThrow(/./);
    await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
  });
  test("a Worker that fails rejects what waits on it, and the next request starts a new one", async () => {
    const workers: ChannelWorker[] = [];
    const validator = workerValidator(() => { const w = new ChannelWorker(); workers.push(w); return w; });
    const waiting = validator.validate(busy(), "card", []);
    workers[0]!.crash("out of memory");
    await expect(waiting).rejects.toThrow("The validation worker stopped: out of memory");
    expect(workers[0]!.terminated).toBe(true);
    await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
    expect(workers).toHaveLength(2);
  });
  test("a Worker that can't be started fails the request", async () => {
    const validator = workerValidator(() => { throw new Error("blocked by CSP"); });
    await expect(validator.validate(busy(), "card", [])).rejects.toThrow("blocked by CSP");
  });
  test("an unreadable reply rejects what waits and restarts the Worker", async () => {
    const workers: ChannelWorker[] = [];
    const validator = workerValidator(() => { const w = new ChannelWorker(); workers.push(w); return w; });
    const waiting = validator.validate(busy(), "card", []);
    workers[0]!.onmessageerror?.({} as MessageEvent);
    await expect(waiting).rejects.toThrow("The validation worker sent an unreadable reply.");
    expect(workers[0]!.terminated).toBe(true);
    await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
    expect(workers).toHaveLength(2);
  });
  test("a request that never gets an answer times out and the Worker is replaced", async () => {
    vi.useFakeTimers();
    try {
      const workers: ChannelWorker[] = [];
      const validator = workerValidator(() => {
        const w = new ChannelWorker();
        if (workers.length === 0) w.postMessage = () => {}; // hung: swallows requests
        workers.push(w);
        return w;
      });
      const waiting = validator.validate(busy(), "card", []);
      const failed = expect(waiting).rejects.toThrow("Validation timed out.");
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await failed;
      expect(workers[0]!.terminated).toBe(true);
      vi.useRealTimers();
      await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  test("a timeout rejects only its own request: a newer one waiting on the hung Worker goes to the new Worker", async () => {
    vi.useFakeTimers();
    try {
      const workers: ChannelWorker[] = [];
      const validator = workerValidator(() => {
        const w = new ChannelWorker();
        if (workers.length === 0) w.postMessage = () => {}; // hung: swallows requests
        workers.push(w);
        return w;
      });
      const older = validator.validate(busy(), "card", []);
      const failed = expect(older).rejects.toThrow("Validation timed out.");
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
      const newer = validator.validate(lifted("v3-minimal.json").doc, "card", []);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
      await failed;
      expect(workers[0]!.terminated).toBe(true);
      vi.useRealTimers();
      await expect(newer).resolves.toEqual(validate(lifted("v3-minimal.json").doc, "card"));
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  test("timeouts do not chain: requests queued behind a hung Worker share one deadline at its replacement, and fail together if that hangs too", async () => {
    vi.useFakeTimers();
    try {
      const workers: ChannelWorker[] = [];
      const validator = workerValidator(() => {
        const w = new ChannelWorker();
        if (workers.length < 2) w.postMessage = () => {}; // the first two hang
        workers.push(w);
        return w;
      });
      const doc = lifted("v3-minimal.json").doc;
      const first = expect(validator.validate(busy(), "card", [])).rejects.toThrow("Validation timed out.");
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
      const second = validator.validate(doc, "card", []);
      const third = validator.validate(doc, "card", []);
      const settled: string[] = [];
      const note = (name: string, p: Promise<unknown>) => p.then(() => settled.push(`${name} ok`), () => settled.push(`${name} failed`));
      void note("second", second);
      void note("third", third);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2); // the first one times out; the others move to Worker 2
      await first;
      expect(workers).toHaveLength(2);
      expect(settled).toEqual([]);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(settled).toEqual([]);
      await vi.advanceTimersByTimeAsync(1); // one deadline for both, 30 s after the replacement started
      expect(settled.sort()).toEqual(["second failed", "third failed"]);
      expect(workers).toHaveLength(2);
      expect(workers[1]!.terminated).toBe(true);
      vi.useRealTimers();
      await expect(validator.validate(doc, "card", [])).resolves.toEqual(validate(doc, "card"));
      expect(workers).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });
  test("a request answered by the replacement Worker ends the shared deadline", async () => {
    vi.useFakeTimers();
    try {
      const workers: ChannelWorker[] = [];
      const validator = workerValidator(() => {
        const w = new ChannelWorker();
        if (workers.length === 0) w.postMessage = () => {};
        workers.push(w);
        return w;
      });
      const doc = lifted("v3-minimal.json").doc;
      const first = expect(validator.validate(busy(), "card", [])).rejects.toThrow("Validation timed out.");
      const second = validator.validate(doc, "card", []);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await first;
      vi.useRealTimers();
      await expect(second).resolves.toEqual(validate(doc, "card"));
      vi.useFakeTimers();
      // Nothing is left waiting, so a later request on the same Worker is not cut off by the old deadline.
      const later = validator.validate(doc, "card", []);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      vi.useRealTimers();
      await expect(later).resolves.toEqual(validate(doc, "card"));
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  test("a request sent after the hand-off is not rejected by the shared deadline", async () => {
    vi.useFakeTimers();
    try {
      const workers: ChannelWorker[] = [];
      const validator = workerValidator(() => {
        const w = new ChannelWorker();
        if (workers.length < 2) w.postMessage = () => {}; // the first two hang
        workers.push(w);
        return w;
      });
      const doc = lifted("v3-minimal.json").doc;
      const first = expect(validator.validate(busy(), "card", [])).rejects.toThrow("Validation timed out.");
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
      const second = expect(validator.validate(doc, "card", [])).rejects.toThrow("Validation timed out.");
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2); // the first times out; the second is handed to Worker 2
      await first;
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
      let state = "waiting";
      const third = validator.validate(doc, "card", []);
      void third.then(() => { state = "ok"; }, () => { state = "failed"; });
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2); // the shared deadline passes: the second fails
      await second;
      expect(state).toBe("waiting");
      vi.useRealTimers();
      await expect(third).resolves.toEqual(validate(doc, "card"));
    } finally {
      vi.useRealTimers();
    }
  });
});
