/**
 * V4 §13.4: converting lorebook entries. One function per step, applied in order by `convertEntries`.
 *
 * Each step takes the whole list (step 2 needs it) and the loss report. An item of the list that is not an object
 * (and not `null`, which §13.2 step 2 dropped) is removed and reported before the steps (§2.3).
 */
import { type Decorator } from "./decorators.js";
import { type Obj } from "./json.js";
import type { Losses, Path } from "./losses.js";
/** One entry as it is converted. */
export interface EntryWork {
    /** The entry, a copy of the input's; `null` for an item that is not an object. */
    entry: Obj | null;
    /** The item as it is output when it is not an object. */
    item: unknown;
    /** Where the entry is in the input card. */
    at: Path;
    /** For each item of the entry's `keys` now, its index in the input (§13.2 step 2 drops `null` items). */
    keyIndex: readonly number[];
    /** The decorators step 8 takes (§13.4 step 8), with the lines step 5 places before one of the same name. */
    run: Decorator[];
    /** What follows the run in `content`. */
    rest: string;
    /** The lines steps 3, 5 and 6 add at the end of the run, in the order they add them. */
    tail: Decorator[];
}
/**
 * Sets up the conversion of a list of entries. `path` is where the list is in the input card. `input` is the list
 * as the input card has it, before §13.2 step 2 dropped its `null` items and those of each entry's `keys`, so that
 * loss pointers point into the input.
 */
export declare function prepare(entries: readonly unknown[], path: Path, input?: unknown): EntryWork[];
/**
 * §13.4, "For each entry:" steps 1 to 9, in order. `path` is where the entries list is in the input card, and
 * `input` the list as it is there (see `prepare`). Returns new entries; the arguments are not changed.
 */
export declare function convertEntries(entries: readonly unknown[], losses: Losses, path: Path, input?: unknown): unknown[];
/**
 * §2.3 (packages/CHOICES.md, "Non-object items"): an item of the list that is not an object is read as absent. It is
 * removed and reported `dropped` at its index in the input. The other entries keep their places (step 2).
 */
export declare function removeNonObjects(works: EntryWork[], losses: Losses): EntryWork[];
/**
 * §13.4 step 1: "**`use_regex`** missing becomes `false`. **`enabled`** missing becomes `true`.
 * **`insertion_order`** missing becomes 0."
 * The entry's other required fields that have a default get it too (§2.3, §13.2 step 2): `keys` `[]`, `content`
 * `""` and `extensions` `{}`. A value of the wrong type is read as absent (§2.3) and takes the same default: `content`
 * (not a string) `""`, `use_regex` (not a boolean) `false`, `enabled` (not a boolean) `true`, `insertion_order` (not a
 * number; a boolean is not one) 0, `keys` (not an array) `[]`. In `keys` only the string items stay. Each value that
 * goes is reported dropped, at its own pointer (a `keys` item at its index in the input).
 */
export declare function step1Defaults(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 2: "**`id`.** An entry without one gets a new one, and so does an entry whose `id` an earlier entry
 * of the book already has: of the entries that share an `id`, the first keeps it."
 * The new `id` is the default the step names: from the entry's place in the list up, the first whole number that
 * no entry keeps (as text) and that hasn't been given already. An `id` that is a number but not a whole one is
 * rounded down (§2.3); one that is neither a string nor a number is read as absent and reported dropped.
 */
export declare function step2Ids(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 3: "**`position`** is removed."
 * `before_char` and `after_char` add the line `@@position …`, unless the entry has a placement decorator or
 * `extensions.position` is 4. A `position` for which no line is added is reported dropped.
 */
export declare function step3Position(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 4: "**`use_regex` with plain keys.** When `use_regex` is `true` and any item of `keys`, or of
 * `secondary_keys` (read as step 5 reads it) when `selective` is `true`, is not of the form `/pattern/flags`
 * (§8.3), `use_regex` becomes `false`."
 * Each key of that form is then plain text, and is reported changed. Items of `keys` that are not strings don't
 * count.
 */
export declare function step4RegexPlainKeys(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 5: "**`secondary_keys` and `selective`** are removed."
 * When `selective` is `true`, the keys are not empty and `use_regex` is not `true`, they become decorator lines
 * chosen by `extensions.selectiveLogic`; otherwise they are dropped and reported. Beside the author's
 * `@@exclude_keys` they join that line; beside the author's `@@exclude_keys_all` they are dropped and reported. A
 * key that holds a line end (CR or LF) is dropped and reported.
 */
export declare function step5SecondaryKeys(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 6: "**SillyTavern's settings of an entry.** SillyTavern keeps settings of its own in the entry's
 * `extensions`. Three of them have an exact V4 decorator, and a converter adds it".
 * The settings stay in `extensions`. One that would have added a line, but that the entry's own decorator
 * overrides, is reported kept (fixtures/README.md), as are a placement with no V4 form (`extensions.position` 2, 3,
 * 5, 6 or 7) and the settings Appendix F.1 gives a form for that §13.4 leaves (`delay` above 0,
 * `exclude_recursion` and `prevent_recursion` `true`).
 */
export declare function step6SillyTavern(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 7: "**`extensions.localizations`** of the entry becomes the entry's `localizations`, with
 * `secondary_keys` in a locale renamed `additional_keys`. On an entry whose `extensions.selectiveLogic` is 1, 2 or
 * 3, a locale's `secondary_keys` are dropped instead, and a converter reports them as lost."
 * The moved value is read as a V4 field is (§2.3): `null` fields and keys are left out. A locale's
 * `secondary_keys` are read as step 5 reads them, and follow any `additional_keys` it has. A value of
 * `extensions.localizations` that is not an object is read as absent and reported dropped. An entry that already
 * had `localizations` gets the moved ones, and the old value is reported dropped when it differs.
 */
export declare function step7Localizations(works: readonly EntryWork[], losses: Losses): void;
/**
 * §13.4 step 8: "**Decorators.** V3 doesn't say where in `content` a decorator may stand. A converter takes as
 * decorators the lines starting with `@@` before the first other line that isn't empty, and writes them as one run
 * at the start (§9.1)."
 * `prepare` takes the run, since steps 3, 5 and 6 read it; this step writes it, with the lines they added at its
 * end. Content with no decorators and no added lines is left as it is.
 */
export declare function step8Decorators(works: readonly EntryWork[], _losses: Losses): void;
/**
 * §13.4 step 9: "**Two decorators that V4 has another form for.** `@@end` becomes `@@depth 0`."
 * Beside a `@@depth`, the later of the two decides. `@@priority N` is removed, and N becomes `priority`; a
 * `priority` field it replaces is reported dropped when it differs. Only the first line of each name counts (§9.1):
 * later `@@end` and `@@priority` lines are removed too, with their fallbacks. A fallback `@@@end` becomes
 * `@@@depth 0`. A `@@priority` whose value is not a whole number, or is too long to be a finite double, is left as
 * it is.
 */
export declare function step9EndAndPriority(works: readonly EntryWork[], losses: Losses): void;
