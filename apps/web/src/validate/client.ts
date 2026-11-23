import type { Diagnostic, JsonObject } from "@ccedit/core";
import { spawnValidationWorker } from "../workers/spawn.ts";
import { handleValidate, type ValidateResponse } from "./protocol.ts";

/** What the client needs of a Worker (a real one, or a fake in tests). */
export interface WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface Validator {
  validate(doc: JsonObject, kind: "card" | "lorebook", pending: readonly string[]): Promise<Diagnostic[]>;
  dispose(): void;
}

/** Validation in a Worker (main §8). Requests are answered in any order, each by its `seq`. When the Worker fails,
 * the requests waiting on it are rejected and the next request starts a new one. */
export function workerValidator(spawn: () => WorkerLike): Validator {
  let worker: WorkerLike | undefined;
  let seq = 0;
  const waiting = new Map<number, { resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void }>();
  const stop = (message: string) => {
    for (const w of waiting.values()) w.reject(new Error(message));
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
      if (r.ok) p.resolve(r.diagnostics);
      else p.reject(new Error(r.error));
    };
    w.onerror = (e) => {
      e.preventDefault();
      stop(`The validation worker stopped${e.message ? `: ${e.message}` : "."}`);
    };
    worker = w;
    return w;
  };
  return {
    validate(doc, kind, pending) {
      return new Promise((resolve, reject) => {
        const n = ++seq;
        waiting.set(n, { resolve, reject });
        try {
          ensure().postMessage({ seq: n, doc, kind, pending: [...pending] });
        } catch (e) {
          waiting.delete(n);
          reject(e instanceof Error ? e : new Error(String(e)));
        }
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

/** The app's validator: one Worker for the page, started on first use. */
export function sharedValidator(): Validator {
  shared ??= typeof Worker === "function" ? workerValidator(spawnValidationWorker) : inlineValidator();
  return shared;
}
