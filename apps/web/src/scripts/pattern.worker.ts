// The only place the editor runs a card's pattern against text (main §9.3). It imports nothing at run time, so the
// tests can start it under Node's worker_threads too.
import { MAX_MATCHES, type PatternMatch, type PatternRequest, type PatternResponse, type PatternResult } from "./pattern-protocol.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Compiles and runs one request. An invalid pattern or flags is "invalid"; anything thrown while running, "error". */
export function runPattern(req: PatternRequest): PatternResult {
  let re: RegExp;
  try {
    re = new RegExp(req.pattern, req.flags);
  } catch (e) {
    return { ok: false, reason: "invalid", message: message(e) };
  }
  try {
    const matches: PatternMatch[] = [];
    let truncated = false;
    // Without the g flag only the first match is replaced (§11.3), so only it is listed.
    const all = re.global ? req.text.matchAll(re) : [re.exec(req.text)];
    for (const m of all) {
      if (!m) break;
      if (matches.length === MAX_MATCHES) {
        truncated = true;
        break;
      }
      matches.push({ index: m.index ?? 0, text: m[0], groups: m.slice(1).map((g) => g ?? null) });
    }
    re.lastIndex = 0;
    return { ok: true, output: req.text.replace(re, req.replacement), matches, truncated };
  } catch (e) {
    return { ok: false, reason: "error", message: message(e) };
  }
}

/** The end of a channel the Worker answers on: its global scope in a browser, an adapter in tests. */
export interface Port {
  onmessage: ((e: MessageEvent<PatternRequest>) => void) | null;
  postMessage(message: unknown): void;
}

export function attach(port: Port): void {
  port.onmessage = (e) => port.postMessage({ seq: e.data.seq, result: runPattern(e.data) } satisfies PatternResponse);
}

if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === "function") attach(self as unknown as Port);
