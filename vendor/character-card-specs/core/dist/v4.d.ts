import { type Obj } from "./json.js";
import { Losses, type Path } from "./losses.js";
import type { Card, Converted } from "./types.js";
/** What the steps share: the card's `data` as it is converted, and the report. */
interface State {
    data: Obj;
    losses: Losses;
    /** Where in the input each V4 field that §13.3 moved from `extensions` came from. */
    movedFrom: Map<string, Path>;
    /** The lorebook's entries as the input has them, before step 2, for loss pointers (§13.4). */
    inputEntries?: unknown;
    /** The assets as the input has them, before step 2 dropped the `null` items, for loss pointers (RESULT.audit6 L5). */
    inputAssets?: unknown;
}
/**
 * §13.2 step 1: "**The label.** `spec` becomes `chara_card_v4` and `spec_version` `"4.0"`."
 * The V4 card is made of the V3 card's `data`; any other key at the top level has no place in it, and is reported
 * as dropped. A `data` that is no object is of the wrong type, so read as absent and reported (§2.3; RESULT.audit7 V3).
 */
export declare function step13_2_1_label(v3: Obj, losses: Losses): Card;
/**
 * §13.2 step 2: "**Missing fields and `null`.** A `null` in a field this specification defines is read as absent
 * (§2.3)". A `null` item in the greetings of the card and of a locale, and in their fingerprints, becomes `""`;
 * any other `null` is dropped. Then each required field that is missing gets its default (§5).
 */
export declare function step13_2_2_nullsAndDefaults(s: State): void;
/**
 * §13.2 step 3: "**Version 3.1's keys** move from `extensions` to `data`, and are removed from `extensions`
 * (§13.3)." Then the two older forms §13.3 reads once: the `nsfw` tag and the point-of-view tags.
 */
export declare function step13_2_3_v31Keys(s: State): void;
/**
 * §13.2 step 4: "**`creator_notes_multilingual`** is removed." On a card with locales after step 3, nothing more
 * is done with it. On a card with none, each key becomes a locale holding that text as `creator_notes`, except the
 * key equal to the primary language subtag of `language`, whose text becomes `creator_notes` when it differs.
 */
export declare function step13_2_4_creatorNotesMultilingual(s: State): void;
/**
 * §13.2 step 5: "**Assets.** An asset of type `x-risu-asset` becomes `inline`."
 * (Assets in PNG chunks are a container's business: `toV4` converts the card object only.)
 */
export declare function step13_2_5_assets(s: State): void;
/** §13.2 step 6: "**The lorebook** is converted entry by entry (§13.4)." */
export declare function step13_2_6_lorebook(s: State): void;
/**
 * §13.2 step 7: "**Placeholders.** In every text where V4 replaces macros (§10.2), the exact tokens `<BOT>` and
 * `<CHAR>` become `{{char}}`, and `<USER>` becomes `{{user}}`, in any letter case."
 * §10.2's texts: the fields of §5.2 and §5.3, `appearance`, lorebook `content`, and their translations.
 */
export declare function step13_2_7_placeholders(s: State): void;
/**
 * §13.3, the table: "In `extensions` | Becomes". Each key moves to its V4 field and is read as that field is
 * (§2.3), so no `null` reaches the V4 card; a required field then gets its default. A value of the wrong type
 * for its field is read as absent (§2.3); it is gone from the output, so it is reported dropped.
 */
export declare function step13_3_keys(s: State): void;
/**
 * §13.3: "**The `nsfw` tag** (any letter case). A card with this tag gets `rating: "adult"`, whatever
 * `extensions.rating` said. The tag stays a tag." A rating it raises is reported changed.
 */
export declare function step13_3_nsfwTag(s: State): void;
/**
 * §13.3: "**The tags `male pov`, `female pov` and `any pov`** (any letter case) stand for `genders` of `male`,
 * `female` and an empty list." Read on a card with `extensions.user_pov` only: the base path doesn't take up the
 * *MAY* for a card without it. `genders` the tags override is reported changed.
 */
export declare function step13_3_povTags(s: State): void;
/**
 * Converts a V1, V2, V3 or 3.1 card, or a `lorebook_v3` file, to V4 (§13; V1 and V2 through Appendix D first).
 * Any other input is returned unchanged with an empty report. An input nested deeper than `MAX_DEPTH` is returned
 * as it is, with `error` set, and so is one with more than 50,000 lorebook entries or assets (src/v3.ts,
 * `tooManyItems`). Never throws, and doesn't change its input.
 */
export declare function toV4(input: unknown): Converted;
export {};
