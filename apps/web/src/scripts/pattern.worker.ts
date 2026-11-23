// The only place the editor runs a card's pattern against text (main §9.3). It imports nothing at run time, so the
// tests can start it under Node's worker_threads too.
import { MATCH_TEXT_LIMIT, MAX_GROUPS, MAX_MATCHES, OUTPUT_LIMIT, REPLY_LIMIT, SAMPLE_LIMIT, SAMPLE_TOO_LONG, type PatternMatch, type PatternRequest, type PatternResponse, type PatternResult } from "./pattern-protocol.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const cut = (s: string) => s.slice(0, MATCH_TEXT_LIMIT);

/** Compiles and runs one request. An invalid pattern or flags is "invalid"; anything thrown while running, "error".
 * What is returned is bounded: the output, and the listed matches within what is left of REPLY_LIMIT. */
export function runPattern(req: PatternRequest): PatternResult {
  if (req.text.length > SAMPLE_LIMIT) return { ok: false, reason: "error", message: SAMPLE_TOO_LONG };
  let re: RegExp;
  try {
    re = new RegExp(req.pattern, req.flags);
  } catch (e) {
    return { ok: false, reason: "invalid", message: message(e) };
  }
  try {
    const matches: PatternMatch[] = [];
    let truncated = false;
    let matchesTruncated = false;
    // Without the g flag only the first match is replaced (§11.3), so only it is listed.
    const all = re.global ? req.text.matchAll(re) : [re.exec(req.text)];
    const found: RegExpMatchArray[] = [];
    for (const m of all) {
      if (!m) break;
      if (found.length === MAX_MATCHES) {
        truncated = true;
        break;
      }
      found.push(m);
    }
    re.lastIndex = 0;
    const output = req.text.replace(re, req.replacement);
    let budget = REPLY_LIMIT - Math.min(output.length, OUTPUT_LIMIT);
    for (const m of found) {
      const every = m.slice(1);
      const groups = every.slice(0, MAX_GROUPS).map((g) => (g === undefined ? null : cut(g)));
      const text = cut(m[0]);
      const cost = text.length + groups.reduce((n, g) => n + (g?.length ?? 0), 0);
      if (cost > budget) {
        matchesTruncated = true;
        break;
      }
      budget -= cost;
      const long = m[0].length > MATCH_TEXT_LIMIT || every.length > MAX_GROUPS || every.some((g) => g !== undefined && g.length > MATCH_TEXT_LIMIT);
      matches.push({ index: m.index ?? 0, text, groups, truncated: long });
    }
    return { ok: true, output: output.slice(0, OUTPUT_LIMIT), matches, truncated, outputTruncated: output.length > OUTPUT_LIMIT, matchesTruncated };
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
