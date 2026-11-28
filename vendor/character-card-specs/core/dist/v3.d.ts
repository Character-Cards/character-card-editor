import { type Obj } from "./json.js";
import { Losses, type Path } from "./losses.js";
import type { Card, Converted, Version } from "./types.js";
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
 * The `error` of a conversion that threw: the loss report went past its budget (RESULT.audit6 H1), or the input holds
 * a value JSON has no form for.
 */
export declare function thrownError(e: unknown): string;
/**
 * The most lorebook entries, and the most assets, of a card that `toV3` or `toV4` converts (CHOICES.md, "Conversion,
 * item limits"). A converter builds something for each item, so an item of 2 or 3 bytes cost 370 to 700 bytes of heap:
 * an 8 MiB card of them took 2.5 to 3.2 GB (RESULT.audit6 H3). The app readers refuse a book past the same number.
 */
export declare const MAX_LOREBOOK_ENTRIES = 50000;
export declare const MAX_ASSETS = 50000;
export declare const TOO_MANY_ENTRIES = "more than 50000 lorebook entries";
export declare const TOO_MANY_ASSETS = "more than 50000 assets";
/**
 * The error for an input of one of the versions a converter converts whose lorebook or `assets` holds more items than
 * it takes, or null. `null` items count. It reads the input's version and two lengths, and a converter asks first of
 * all, before it measures the depth or looks for numbers that aren't finite: a card past a limit gets this error
 * whatever else is wrong with it.
 */
export declare function tooManyItems(input: unknown, converted: readonly Version[]): string | null;
/**
 * How many items of a list are reported when it is read as a list of strings: those that are no string and not
 * `null` (or a value a copy reads as `null`).
 */
export declare function wrongItems(list: readonly unknown[]): number;
/**
 * Refuses (throws `TooManyLossesError`) a card whose `tags`, a greeting list or an entry's `keys` alone holds more
 * items of the wrong type than a loss report holds items. Each is reported at its own index, so the report would pass
 * its budget; asked before the card is copied and before a loss is built for any of them, so that such a card costs
 * what parsing it cost (CHOICES.md, "Loss reports"; RESULT.audit7 P4). `card` is the input without its numbers that
 * aren't finite. `schemaPass` says that the V3 schema pass reads the card (`toV3`), not §13.4 (`toV4`): the pass
 * drops an entry whose `extensions` is no object before it reads its keys, and reads a `secondary_keys` list too.
 */
export declare function refuseWrongItems(card: unknown, schemaPass: boolean): void;
/** `refuseWrongItems` for the entries of a lorebook: a card's `character_book`, or the `data` of a lorebook file. */
export declare function refuseWrongKeys(book: unknown, schemaPass: boolean): void;
/**
 * V1 and V2 cards become V3 cards (Appendix D). Any other input is returned unchanged. An input nested deeper than
 * `MAX_DEPTH` is returned as it is, with `error` set, and so is one with more lorebook entries or assets than
 * `MAX_LOREBOOK_ENTRIES` or `MAX_ASSETS`. Never throws.
 */
export declare function toV3(input: unknown): Converted;
/** `toV3` without the V3 schema pass, for `toV4`, which checks its output against V4's schema itself. */
export declare function toV3ForV4(input: unknown): Converted;
type Report = (p: Path, kind?: "dropped" | "changed") => void;
/** Whether V3's schema accepts a value as an asset (`#/$defs/Asset`). */
export declare function v3Asset(a: unknown): a is Obj;
/**
 * Makes an object a V3 lorebook entry (`#/$defs/Entry`); false when it can't be one, and the caller drops it. The six
 * fields V3 requires are read as §13.4 step 1 reads them for V4 (lorebook.ts `step1Defaults`), so that `toV3` keeps
 * the entries `toV4` keeps (RESULT.audit6 M5): one that is missing or `null` gets its default, unreported, and one of
 * the wrong type gets it and is reported; in `keys` only the strings stay. An `extensions` that is no object can't be
 * mended, there as here. A field V3 doesn't require is dropped when V3 refuses it; in a `secondary_keys` list only the
 * strings stay (step 5 skips the others).
 */
export declare function v3Entry(e: Obj, at: Path, report: Report): boolean;
/**
 * Drops from a V3 card what V3's schema refuses (CHOICES.md, "Appendix D, schema"), each reported `dropped` (§2.3):
 * a field of `data`, of the lorebook or of an entry of a type V3 doesn't take is dropped, or for one V3 requires, given
 * its default (`""`, `[]`, `{}`); a list of strings loses the items that are none (a greeting becomes `""`); an asset
 * V3 refuses is dropped whole, and so is an entry whose `extensions` is no object; and with two or more icons, exactly
 * one is named `main` (and at most one background), the others renamed `main2`, … and reported `changed`. A `null` is
 * read as absent and not reported, and a lorebook with no `extensions` or `entries` gets them (RESULT.audit6 M4).
 */
export declare function v3SchemaPass(card: Obj, losses: Losses): void;
export {};
