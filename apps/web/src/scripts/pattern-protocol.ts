/** One pattern test (V4 §11.3): `new RegExp(pattern, flags)` run over `text`, each match replaced by `replacement`. */
export interface PatternRequest {
  seq: number;
  pattern: string;
  flags: string;
  replacement: string;
  text: string;
}

export interface PatternMatch {
  index: number;
  text: string;
  /** Numbered groups; null for one that didn't take part in the match. */
  groups: (string | null)[];
}

export type PatternResult =
  | { ok: true; output: string; matches: PatternMatch[]; truncated: boolean }
  | { ok: false; reason: "invalid" | "error" | "timeout"; message: string };

export type PatternResponse = { seq: number; result: PatternResult };

/** At most this many matches are listed (the output is always complete). */
export const MAX_MATCHES = 100;
