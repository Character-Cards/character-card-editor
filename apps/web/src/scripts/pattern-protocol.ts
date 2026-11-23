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
  /** The matched text, cut to MATCH_TEXT_LIMIT characters. */
  text: string;
  /** The numbered groups, at most MAX_GROUPS, each cut to MATCH_TEXT_LIMIT characters; null for a group that didn't
   * take part in the match. */
  groups: (string | null)[];
  /** Something of this match was left out: its text or a group value was cut, or it has more than MAX_GROUPS groups. */
  truncated: boolean;
}

export type PatternResult =
  | {
    ok: true;
    /** The replaced text, cut to OUTPUT_LIMIT characters (then outputTruncated). */
    output: string;
    matches: PatternMatch[];
    /** There were more than MAX_MATCHES matches: only the first are listed. */
    truncated: boolean;
    outputTruncated: boolean;
    /** The reply budget (REPLY_LIMIT) ran out: the list stops before the last match found. */
    matchesTruncated: boolean;
  }
  | { ok: false; reason: "invalid" | "error" | "timeout"; message: string };

export type PatternResponse = { seq: number; result: PatternResult };

/** At most this many matches are listed. */
export const MAX_MATCHES = 100;

/** Nothing larger crosses from the Worker to the page: the output is cut to OUTPUT_LIMIT characters, and each listed
 * match text or group value to MATCH_TEXT_LIMIT. */
export const OUTPUT_LIMIT = 100_000;
export const MATCH_TEXT_LIMIT = 200;
/** At most this many groups are listed per match. */
export const MAX_GROUPS = 20;
/** One budget for the whole reply: the output plus every listed match text and group value. */
export const REPLY_LIMIT = 200_000;
/** The longest sample text a test accepts. */
export const SAMPLE_LIMIT = 100_000;
export const SAMPLE_TOO_LONG = `Sample text is longer than ${SAMPLE_LIMIT.toLocaleString("en-US")} characters.`;
