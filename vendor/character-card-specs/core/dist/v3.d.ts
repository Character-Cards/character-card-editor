import { type Obj } from "./json.js";
import { Losses } from "./losses.js";
import type { Card, Converted } from "./types.js";
/**
 * Appendix D, "A V2 card": "A V2 card has `spec: "chara_card_v2"` and its fields in `data`."
 * `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`; `group_only_greetings` is added as `[]`; each
 * lorebook entry that has no `use_regex` gets `use_regex: false`; everything else is copied as it is.
 */
export declare function appendixDFromV2(card: Obj, losses: Losses): Card;
/**
 * Appendix D, "A V1 card": "A V1 card has no `spec`, and its six fields (`name`, `description`, `personality`,
 * `scenario`, `first_mes`, `mes_example`) at the top level."
 * Those six go into `data`, the remaining required fields get their defaults, and the steps for a V2 card
 * follow. One of the six that is missing or null also gets its default, `""` (§2.3). Any other field at the top
 * level is dropped and reported.
 */
export declare function appendixDFromV1(card: Obj, losses: Losses): Card;
/**
 * Appendix D: "Some files in use have the V1 fields at the top level and a `data` object as well."
 * A reader uses `data`. A field at the top level whose value differs from the one in `data` is dropped, and
 * reported. Then the steps for a V2 card follow.
 */
export declare function appendixDFromV1WithData(card: Obj, losses: Losses): Card;
/**
 * V1 and V2 cards become V3 cards (Appendix D). Any other input is returned unchanged. An input nested deeper than
 * `MAX_DEPTH` is returned as it is, with `error` set. Never throws.
 */
export declare function toV3(input: unknown): Converted;
