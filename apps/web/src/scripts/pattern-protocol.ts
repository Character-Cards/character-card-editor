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
  /** The match text or a group value was cut, or groups beyond MAX_GROUPS were left out to MATCH_TEXT_LIMIT characters. */
  truncated: boolean;
}

export type PatternResult =
  | { ok: true; output: string; matches: PatternMatch[]; truncated: boolean; outputTruncated: boolean; matchesTruncated: boolean }
  | { ok: false; reason: "invalid" | "error" | "timeout"; message: string };

export type PatternResponse = { seq: number; result: PatternResult };

/** At most this many matches are listed. */
export const MAX_MATCHES = 100;

/** Nothing larger crosses from the Worker to the page: the output, and each listed match text or group value, are cut. */
export const OUTPUT_LIMIT = 100_000;
export const MATCH_TEXT_LIMIT = 200;
/** The longest sample text a test accepts. */
/** At most this many groups are listed per match. */
export const MAX_GROUPS = 20;
/** One budget for the whole reply: the output plus every listed match text and group value. */
export const REPLY_LIMIT = 200_000;
export const SAMPLE_LIMIT = 100_000;
export const SAMPLE_TOO_LONG = `Sample text is longer than ${SAMPLE_LIMIT.toLocaleString("en-US")} characters.`;
