import type { Diagnostic, JsonObject } from "@ccedit/core";
import { spawnValidationWorker } from "../workers/spawn.ts";
import { handleValidate, type ValidateRequest, type ValidateResponse } from "./protocol.ts";

/** What the client needs of a Worker (a real one, or a fake in tests). */
export interface WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface Validator {
  validate(doc: JsonObject, kind: "card" | "lorebook", pending: readonly string[]): Promise<Diagnostic[]>;
  dispose(): void;
}

/** How long one request may take before its Worker is presumed hung and replaced. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Validation in a Worker (main §8). Requests are answered in any order, each by its `seq`. When the Worker fails,
 * the requests waiting on it are rejected and the next request starts a new one. A request that times out is
 * rejected on its own: its Worker is presumed hung and replaced, and the newer requests still waiting are sent to
 * the new Worker (phase 4 §3.2.4) under one shared deadline: if the replacement hangs too they all fail together
 * (phase 8 §4.3), instead of one more full timeout for each. */
export function workerValidator(spawn: () => WorkerLike): Validator {
  let worker: WorkerLike | undefined;
  let seq = 0;
  const waiting = new Map<number, { request: ValidateRequest; resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  /** The one deadline of a replacement Worker's first requests; undefined when there is none. */
  let shared: ReturnType<typeof setTimeout> | undefined;
  /** The requests under that deadline (those handed to the replacement); a request sent later has its own timer. */
  const underShared = new Set<number>();
  const endShared = () => {
    if (shared !== undefined) clearTimeout(shared);
    shared = undefined;
    underShared.clear();
  };
  const stop = (message: string) => {
    endShared();
    for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error(message)); }
    waiting.clear();
    worker?.terminate();
    worker = undefined;
  };
  const ensure = (): WorkerLike => {
    if (worker) return worker;
    const w = spawn();
    w.onmessage = (e) => {
      const r = e.data as ValidateResponse;
      const p = waiting.get(r.seq);
      if (!p) return;
      waiting.delete(r.seq);
      clearTimeout(p.timer);
      underShared.delete(r.seq);
      if (shared !== undefined && underShared.size === 0) endShared();
      if (r.ok) p.resolve(r.diagnostics);
      else p.reject(new Error(r.error));
    };
    w.onmessageerror = () => stop("The validation worker sent an unreadable reply.");
    w.onerror = (e) => {
      e.preventDefault();
      stop(`The validation worker stopped${e.message ? `: ${e.message}` : "."}`);
    };
    worker = w;
    return w;
  };
  /** Post request `n` (to a new Worker if needed); a failure to post rejects that request alone. */
  const send = (n: number) => {
    const w = waiting.get(n);
    if (!w) return;
    try {
      ensure().postMessage(w.request);
    } catch (e) {
      clearTimeout(w.timer);
      waiting.delete(n);
      w.reject(e instanceof Error ? e : new Error(String(e)));
    }
  };
  const timedOut = (n: number) => {
    const w = waiting.get(n);
    if (!w) return;
    waiting.delete(n);
    w.reject(new Error("Validation timed out."));
    worker?.terminate();
    worker = undefined;
    endShared();
    if (waiting.size === 0) return;
    // The requests behind it share one deadline at the new Worker; if it hangs too they fail together.
    for (const [m, other] of waiting) { clearTimeout(other.timer); underShared.add(m); }
    shared = setTimeout(() => {
      const mine = [...underShared];
      endShared();
      for (const m of mine) {
        const w = waiting.get(m);
        waiting.delete(m);
        w?.reject(new Error("Validation timed out."));
      }
      // A request sent after the hand-off keeps its own timer; its Worker is presumed hung too, so it gets a new one.
      worker?.terminate();
      worker = undefined;
      for (const m of [...waiting.keys()]) send(m);
    }, REQUEST_TIMEOUT_MS);
    for (const m of [...waiting.keys()]) send(m);
  };
  return {
    validate(doc, kind, pending) {
      return new Promise((resolve, reject) => {
        const n = ++seq;
        const timer = setTimeout(() => timedOut(n), REQUEST_TIMEOUT_MS);
        waiting.set(n, { request: { seq: n, doc, kind, pending: [...pending] }, resolve, reject, timer });
        send(n);
      });
    },
    dispose: () => stop("The validation worker was closed."),
  };
}

/** The same work on this thread, for environments with no Worker at all (jsdom in the component tests). */
export function inlineValidator(): Validator {
  return {
    validate: async (doc, kind, pending) => {
      const r = handleValidate({ seq: 0, doc, kind, pending: [...pending] });
      if (!r.ok) throw new Error(r.error);
      return r.diagnostics;
    },
    dispose: () => {},
  };
}

let shared: Validator | undefined;

/** The app's validator: one Worker for the page's lifetime, started on first use and reused across card switches
 * (so there is no dispose hook). */
export function sharedValidator(): Validator {
  shared ??= typeof Worker === "function" ? workerValidator(spawnValidationWorker) : inlineValidator();
  return shared;
}
