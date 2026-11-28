/**
 * V4 Appendix D: reading V1 and V2 cards, each made into a V3 card.
 */
import { versionOf } from "./detect.js";
import { clone, deepEqual, finiteCopy, hasKey, isObject, setKey, tooDeep, errorText, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses, isTooManyLosses, TOO_MANY_LOSSES, refuseLosses } from "./losses.js";
import { NameMap, NameSet } from "./names.js";
import { v4Valid } from "./validate.js";
const RULE = "Appendix D";
const V1_FIELDS = ["name", "description", "personality", "scenario", "first_mes", "mes_example"];
/** The required V3 fields beyond V1's six, with their defaults (§2.3), in the order they are added. */
const V1_DEFAULTS = [
    ["creator_notes", () => ""],
    ["system_prompt", () => ""],
    ["post_history_instructions", () => ""],
    ["creator", () => ""],
    ["character_version", () => ""],
    ["alternate_greetings", () => []],
    ["tags", () => []],
    ["extensions", () => ({})],
];
/**
 * Appendix D, "A V2 card": "A V2 card has `spec: "chara_card_v2"` and its fields in `data`."
 * `spec` becomes `chara_card_v3` and `spec_version` `"3.0"`; `group_only_greetings` is added as `[]`; each
 * lorebook entry that has no `use_regex` gets `use_regex: false`; everything else is copied as it is.
 */
export function appendixDFromV2(card, losses) {
    const out = {};
    for (const [k, v] of Object.entries(card)) {
        if (k === "spec")
            out.spec = "chara_card_v3";
        else if (k === "spec_version")
            out.spec_version = "3.0";
        else
            setKey(out, k, clone(v));
    }
    out.spec = "chara_card_v3";
    out.spec_version = "3.0";
    if (!isObject(out.data)) {
        if (out.data !== undefined)
            losses.add(["data"], "dropped", RULE);
        out.data = {};
    }
    const data = out.data;
    // Appendix D: `group_only_greetings` is added as `[]`. A `null` is absent; a value that is no array is no list of
    // greetings (CHOICES.md, "V2"): it becomes `[]` and is reported.
    const gog = data.group_only_greetings;
    if (gog === undefined || gog === null)
        data.group_only_greetings = [];
    else if (!Array.isArray(gog)) {
        losses.add(["data", "group_only_greetings"], "dropped", RULE);
        data.group_only_greetings = [];
    }
    const book = data.character_book;
    if (isObject(book) && Array.isArray(book.entries)) {
        for (const [i, entry] of book.entries.entries()) {
            if (!isObject(entry))
                continue;
            // A `null` is absent; a value that is no boolean becomes `false` and is reported, as for
            // `group_only_greetings` (CHOICES.md, "V2"; RESULT.kimi C10).
            if (entry.use_regex === undefined || entry.use_regex === null)
                entry.use_regex = false;
            else if (typeof entry.use_regex !== "boolean") {
                losses.add(["data", "character_book", "entries", i, "use_regex"], "dropped", RULE);
                entry.use_regex = false;
            }
        }
    }
    return { spec: out.spec, spec_version: out.spec_version, ...out };
}
/**
 * Appendix D, "A V1 card": "A V1 card has no `spec`, and its six fields (`name`, `description`, `personality`,
 * `scenario`, `first_mes`, `mes_example`) at the top level."
 * Those six go into `data`, the remaining required fields get their defaults, and the steps for a V2 card
 * follow. One of the six that is missing or null also gets its default, `""` (§2.3). Any other field at the top
 * level is dropped and reported.
 */
export function appendixDFromV1(card, losses) {
    const data = {};
    for (const k of V1_FIELDS) {
        // §2.3: a missing field, or a null one, gets its default and is not reported (nothing is lost); a value of
        // another type is read as absent, and since it is gone from the output it is reported dropped.
        const v = card[k];
        if (typeof v === "string")
            data[k] = v;
        else {
            if (v !== undefined && v !== null)
                losses.add([k], "dropped", RULE);
            data[k] = "";
        }
    }
    for (const [k, make] of V1_DEFAULTS)
        data[k] = make();
    for (const k of Object.keys(card)) {
        if (!V1_FIELDS.includes(k))
            losses.add([k], "dropped", RULE);
    }
    return appendixDFromV2({ spec: "chara_card_v2", spec_version: "2.0", data }, losses);
}
/**
 * Appendix D: "Some files in use have the V1 fields at the top level and a `data` object as well."
 * A reader uses `data`. A field at the top level whose value differs from the one in `data` is dropped, and
 * reported. Then the steps for a V2 card follow.
 */
export function appendixDFromV1WithData(card, losses) {
    // A copy: the defaults below must not be written into the caller's card (RESULT.audit5 M3).
    const data = clone(card.data);
    for (const [k, v] of Object.entries(card)) {
        // An own key only: `data["__proto__"]` of a `data` without that key is `Object.prototype`, which equals `{}`
        // (RESULT.audit7 V5).
        if (k !== "data" && !deepEqual(v, hasKey(data, k) ? data[k] : undefined))
            losses.add([k], "dropped", RULE);
    }
    // `data` is held to the rule of the top-level fields (§2.3): a field that is missing or null gets its default, and
    // one of another type is read as absent and reported dropped, so the V3 card is valid (RESULT.audit3 B23).
    const fill = (k, make) => {
        const v = data[k], d = make();
        const same = typeof d === "string" ? typeof v === "string" : Array.isArray(d) ? Array.isArray(v) : isObject(v);
        if (same)
            return;
        if (v !== undefined && v !== null)
            losses.add(["data", k], "dropped", RULE);
        data[k] = d;
    };
    for (const k of V1_FIELDS)
        fill(k, () => "");
    for (const [k, make] of V1_DEFAULTS)
        fill(k, make);
    return appendixDFromV2({ spec: "chara_card_v2", spec_version: "2.0", data }, losses);
}
/**
 * The `error` of a conversion that threw: the loss report went past its budget (RESULT.audit6 H1), or the input holds
 * a value JSON has no form for.
 */
export function thrownError(e) {
    // `isTooManyLosses`, not a bare `instanceof`, which throws for a revoked Proxy (RESULT.audit7 V6).
    return isTooManyLosses(e) ? TOO_MANY_LOSSES : `not a JSON value: ${errorText(e)}`;
}
/**
 * The most lorebook entries, and the most assets, of a card that `toV3` or `toV4` converts (CHOICES.md, "Conversion,
 * item limits"). A converter builds something for each item, so an item of 2 or 3 bytes cost 370 to 700 bytes of heap:
 * an 8 MiB card of them took 2.5 to 3.2 GB (RESULT.audit6 H3). The app readers refuse a book past the same number.
 */
export const MAX_LOREBOOK_ENTRIES = 50_000;
export const MAX_ASSETS = 50_000;
export const TOO_MANY_ENTRIES = `more than ${MAX_LOREBOOK_ENTRIES} lorebook entries`;
export const TOO_MANY_ASSETS = `more than ${MAX_ASSETS} assets`;
/**
 * The version a converter reads an input as: that of its copy without the numbers that aren't finite, where a `spec`
 * that is such a number is absent (RESULT.audit6 L6). Found here without making the copy.
 */
function versionAsRead(input) {
    if (isObject(input) && typeof input.spec === "number" && !Number.isFinite(input.spec))
        return hasKey(input, "name") ? "v1" : null;
    return versionOf(input);
}
/**
 * The error for an input of one of the versions a converter converts whose lorebook or `assets` holds more items than
 * it takes, or null. `null` items count. It reads the input's version and two lengths, and a converter asks first of
 * all, before it measures the depth or looks for numbers that aren't finite: a card past a limit gets this error
 * whatever else is wrong with it.
 */
export function tooManyItems(input, converted) {
    const version = versionAsRead(input);
    if (version === null || !converted.includes(version))
        return null;
    const data = input.data;
    if (!isObject(data))
        return null;
    const over = (v, max) => Array.isArray(v) && v.length > max;
    if (version === "lorebook_v3")
        return over(data.entries, MAX_LOREBOOK_ENTRIES) ? TOO_MANY_ENTRIES : null;
    const book = data.character_book;
    if (isObject(book) && over(book.entries, MAX_LOREBOOK_ENTRIES))
        return TOO_MANY_ENTRIES;
    return over(data.assets, MAX_ASSETS) ? TOO_MANY_ASSETS : null;
}
/**
 * How many items of a list are reported when it is read as a list of strings: those that are no string and not
 * `null` (or a value a copy reads as `null`).
 */
export function wrongItems(list) {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
        const x = list[i];
        if (typeof x !== "string" && x !== null && x !== undefined && typeof x !== "function")
            n++;
    }
    return n;
}
const STRING_LISTS = ["tags", "alternate_greetings", "group_only_greetings"];
/**
 * Refuses (throws `TooManyLossesError`) a card whose `tags`, a greeting list or an entry's `keys` alone holds more
 * items of the wrong type than a loss report holds items. Each is reported at its own index, so the report would pass
 * its budget; asked before the card is copied and before a loss is built for any of them, so that such a card costs
 * what parsing it cost (CHOICES.md, "Loss reports"; RESULT.audit7 P4). `card` is the input without its numbers that
 * aren't finite. `schemaPass` says that the V3 schema pass reads the card (`toV3`), not §13.4 (`toV4`): the pass
 * drops an entry whose `extensions` is no object before it reads its keys, and reads a `secondary_keys` list too.
 */
export function refuseWrongItems(card, schemaPass) {
    const data = isObject(card) ? card.data : undefined;
    if (!isObject(data))
        return;
    for (const k of STRING_LISTS) {
        const v = hasKey(data, k) ? data[k] : undefined;
        if (Array.isArray(v))
            refuseLosses(wrongItems(v));
    }
    refuseWrongKeys(data.character_book, schemaPass);
}
/** `refuseWrongItems` for the entries of a lorebook: a card's `character_book`, or the `data` of a lorebook file. */
export function refuseWrongKeys(book, schemaPass) {
    if (!isObject(book) || !Array.isArray(book.entries))
        return;
    for (const e of book.entries) {
        if (!isObject(e))
            continue;
        if (schemaPass) {
            const x = e.extensions;
            if (x !== null && x !== undefined && typeof x !== "function" && !isObject(x))
                continue;
            if (Array.isArray(e.secondary_keys))
                refuseLosses(wrongItems(e.secondary_keys));
        }
        if (Array.isArray(e.keys))
            refuseLosses(wrongItems(e.keys));
    }
}
/**
 * V1 and V2 cards become V3 cards (Appendix D). Any other input is returned unchanged. An input nested deeper than
 * `MAX_DEPTH` is returned as it is, with `error` set, and so is one with more lorebook entries or assets than
 * `MAX_LOREBOOK_ENTRIES` or `MAX_ASSETS`. Never throws.
 */
export function toV3(input) {
    // Never throws: a value built in code that JSON has no form for (a getter that throws, a revoked Proxy) is refused
    // as a result, as in Python.
    try {
        return convert(input, true);
    }
    catch (e) {
        return { card: input, losses: [], error: thrownError(e) };
    }
}
/** `toV3` without the V3 schema pass, for `toV4`, which checks its output against V4's schema itself. */
export function toV3ForV4(input) {
    try {
        return convert(input, false);
    }
    catch (e) {
        return { card: input, losses: [], error: thrownError(e) };
    }
}
function convert(input, schemaPass) {
    // Before anything is built for an item: a card with more entries or assets than a converter takes is refused
    // (CHOICES.md, "Conversion, item limits"; RESULT.audit6 H3).
    const many = tooManyItems(input, ["v1", "v2"]);
    if (many !== null)
        return { card: input, losses: [], error: many };
    if (tooDeep(input))
        return { card: input, losses: [], error: TOO_DEEP };
    const losses = new Losses();
    // A number that isn't finite is read as absent, as `null` is, and reported (CHOICES.md, "Conversion, numbers").
    const fin = finiteCopy(input);
    if (fin === null)
        return { card: input, losses: [], error: TOO_MANY_NON_FINITE };
    const { value: card, at } = fin;
    for (const p of at)
        losses.add(p, "dropped", "§2.3");
    // The version is the copy's, here and for the schema pass: a `spec` that is no finite number is absent there, so
    // the input is a V1 card, and its V3 card gets the pass like any other (RESULT.audit6 L6).
    const version = versionOf(card);
    if (version !== "v1" && version !== "v2")
        return { card: clone(card), losses: losses.sorted() };
    const c = card;
    refuseWrongItems(c, schemaPass);
    const out = version === "v2" ? appendixDFromV2(c, losses)
        : isObject(c.data) ? appendixDFromV1WithData(c, losses) : appendixDFromV1(c, losses);
    // A V3 card of a valid V1 or V2 input is valid: what V3's schema refuses is dropped (CHOICES.md, "Appendix D,
    // schema"; RESULT.audit5 L8). `toV4` reads the card before this step (its own step 3 does the same for V4).
    if (schemaPass)
        v3SchemaPass(out, losses);
    return { card: out, losses: losses.sorted() };
}
const isString = v => typeof v === "string";
const isNumber = v => typeof v === "number";
const isBoolean = v => typeof v === "boolean";
const isStrings = v => Array.isArray(v) && v.every(isString);
/** The required text fields of a V3 card's `data`. */
const V3_TEXTS = ["name", "description", "personality", "scenario", "first_mes", "mes_example", "creator_notes",
    "system_prompt", "post_history_instructions", "creator", "character_version"];
/**
 * The fields V3 requires of `data`, in the order `toV4` adds the ones that are missing (v4.ts, `REQUIRED`), so that
 * `toV4` of the V3 card is `toV4` of the input, key for key.
 */
const V3_REQUIRED = [
    ...["name", "creator", "character_version"].map(k => [k, () => ""]),
    ["tags", () => []],
    ...["description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions",
        "first_mes"].map(k => [k, () => ""]),
    ["alternate_greetings", () => []],
    ["group_only_greetings", () => []],
    ["creator_notes", () => ""],
    ["extensions", () => ({})],
];
/**
 * A field V3 requires. A `null` is read as absent (§2.3), and gets the default without a report; a value of another
 * type gets the default and is reported. A field that is missing gets the default too, unreported: nothing is lost
 * (RESULT.audit7 V2).
 */
function need(o, k, ok, make, at, report) {
    if (!hasKey(o, k)) {
        o[k] = make();
        return;
    }
    const v = o[k];
    if (v === null)
        o[k] = make();
    else if (!ok(v)) {
        o[k] = make();
        report([...at, k]);
    }
}
/** A field V3 doesn't require. A `null` is read as absent, unreported; a value V3 refuses is dropped and reported. */
function may(o, k, ok, at, report) {
    if (!hasKey(o, k))
        return;
    const v = o[k];
    if (v === null)
        delete o[k];
    else if (!ok(v)) {
        delete o[k];
        report([...at, k]);
    }
}
/**
 * The items of a list of strings, read as `toV4` reads them (v4.ts `readNulls`, `readWrongTypes`; §13.4 step 1), so
 * that a list keeps through `toV3` what it keeps through `toV4` (RESULT.audit6 M5): a `null` item is read as absent,
 * unreported, and an item of another type is reported at its index in the input. Each goes, or with `blank` becomes
 * `""`: a greeting keeps its place, since a locale's greetings follow the list by index (§6.2).
 */
function stringItems(o, k, at, report, blank) {
    const list = o[k];
    if (list.every(isString))
        return;
    refuseLosses(wrongItems(list)); // before a loss is built for any of them (RESULT.audit7 P4)
    const out = [];
    list.forEach((x, i) => {
        if (typeof x === "string") {
            out.push(x);
            return;
        }
        if (x !== null)
            report([...at, k, i]);
        if (blank)
            out.push("");
    });
    o[k] = out;
}
/** `ext` as V3's schema has it, `^[^.A-Z]+$`: not empty, with no dot and no ASCII capital. No regular expression. */
function v3Ext(v) {
    if (typeof v !== "string" || v === "")
        return false;
    for (let i = 0; i < v.length; i++) {
        const c = v.charCodeAt(i);
        if (c === 0x2e || (c >= 0x41 && c <= 0x5a))
            return false;
    }
    return true;
}
/** Whether V3's schema accepts a value as an asset (`#/$defs/Asset`). */
export function v3Asset(a) {
    return isObject(a) && typeof a.type === "string" && typeof a.uri === "string" && typeof a.name === "string" && v3Ext(a.ext);
}
const isLowerPair = (k) => k.length === 2 && k.charCodeAt(0) >= 0x61 && k.charCodeAt(0) <= 0x7a && k.charCodeAt(1) >= 0x61 && k.charCodeAt(1) <= 0x7a;
/**
 * `creator_notes_multilingual` as V3's schema has it: an object of texts, each key two letters from `a` to `z`. It is
 * read key by key, as `toV4` reads it (§13.2 step 4), not dropped whole for one key: a `null` is read as absent, and
 * a key or a value V3 refuses is dropped and reported at the key.
 */
function v3Notes(data, at, report) {
    may(data, "creator_notes_multilingual", isObject, at, report);
    const notes = data.creator_notes_multilingual;
    if (!isObject(notes))
        return;
    for (const k of Object.keys(notes)) {
        const v = notes[k];
        if (v === null)
            delete notes[k];
        else if (!isLowerPair(k) || typeof v !== "string") {
            delete notes[k];
            report([...at, "creator_notes_multilingual", k]);
        }
    }
}
const V3_POSITIONS = v => v === "before_char" || v === "after_char";
/**
 * Makes an object a V3 lorebook entry (`#/$defs/Entry`); false when it can't be one, and the caller drops it. The six
 * fields V3 requires are read as §13.4 step 1 reads them for V4 (lorebook.ts `step1Defaults`), so that `toV3` keeps
 * the entries `toV4` keeps (RESULT.audit6 M5): one that is missing or `null` gets its default, unreported, and one of
 * the wrong type gets it and is reported; in `keys` only the strings stay. An `extensions` that is no object can't be
 * mended, there as here. A field V3 doesn't require is dropped when V3 refuses it; in a `secondary_keys` list only the
 * strings stay (step 5 skips the others).
 */
export function v3Entry(e, at, report) {
    if (hasKey(e, "extensions") && e.extensions !== null && !isObject(e.extensions))
        return false;
    need(e, "use_regex", isBoolean, () => false, at, report);
    need(e, "enabled", isBoolean, () => true, at, report);
    need(e, "insertion_order", isNumber, () => 0, at, report);
    need(e, "keys", Array.isArray, () => [], at, report);
    stringItems(e, "keys", at, report, false);
    need(e, "extensions", isObject, () => ({}), at, report);
    need(e, "content", isString, () => "", at, report);
    for (const k of ["case_sensitive", "selective", "constant"])
        may(e, k, isBoolean, at, report);
    for (const k of ["name", "comment"])
        may(e, k, isString, at, report);
    may(e, "priority", isNumber, at, report);
    may(e, "id", v => typeof v === "string" || typeof v === "number", at, report);
    may(e, "position", V3_POSITIONS, at, report);
    if (Array.isArray(e.secondary_keys))
        stringItems(e, "secondary_keys", at, report, false);
    else
        may(e, "secondary_keys", isString, at, report);
    return true;
}
/**
 * Drops from a V3 card what V3's schema refuses (CHOICES.md, "Appendix D, schema"), each reported `dropped` (§2.3):
 * a field of `data`, of the lorebook or of an entry of a type V3 doesn't take is dropped, or for one V3 requires, given
 * its default (`""`, `[]`, `{}`); a list of strings loses the items that are none (a greeting becomes `""`); an asset
 * V3 refuses is dropped whole, and so is an entry whose `extensions` is no object; and with two or more icons, exactly
 * one is named `main` (and at most one background), the others renamed `main2`, … and reported `changed`. A `null` is
 * read as absent and not reported, and a lorebook with no `extensions` or `entries` gets them (RESULT.audit6 M4).
 */
export function v3SchemaPass(card, losses) {
    if (!isObject(card.data))
        return;
    const data = card.data;
    const D = ["data"];
    const report = (p, kind = "dropped") => losses.add(p, kind, "§2.3");
    // Each required field that is missing gets its default, as the V1 paths, the lorebook and `toV4` give it: a V2 card
    // without `creator_notes` gave a V3 card its schema refuses, with no loss (RESULT.audit7 V2).
    for (const [k, make] of V3_REQUIRED)
        if (!hasKey(data, k))
            data[k] = make();
    for (const k of V3_TEXTS)
        need(data, k, isString, () => "", D, report);
    need(data, "extensions", isObject, () => ({}), D, report);
    for (const k of ["alternate_greetings", "tags", "group_only_greetings"]) {
        need(data, k, Array.isArray, () => [], D, report);
        stringItems(data, k, D, report, k !== "tags");
    }
    may(data, "nickname", isString, D, report);
    v3Notes(data, D, report);
    // `source`, as `toV4` reads it: without its `null` items, and dropped whole for an item of another type.
    if (Array.isArray(data.source) && data.source.includes(null))
        data.source = data.source.filter(x => x !== null);
    may(data, "source", isStrings, D, report);
    may(data, "creation_date", isNumber, D, report);
    may(data, "modification_date", isNumber, D, report);
    may(data, "assets", Array.isArray, D, report);
    if (Array.isArray(data.assets))
        v3Assets(data, data.assets, report);
    may(data, "character_book", isObject, D, report);
    if (isObject(data.character_book)) {
        const book = data.character_book;
        const B = ["data", "character_book"];
        // A lorebook that lacks `extensions` or `entries` gets them, as in `toV4` (`fillBook`): nothing is lost, so
        // nothing is reported (RESULT.audit6 M4).
        need(book, "extensions", isObject, () => ({}), B, report);
        need(book, "entries", Array.isArray, () => [], B, report);
        for (const k of ["name", "description"])
            may(book, k, isString, B, report);
        for (const k of ["scan_depth", "token_budget"])
            may(book, k, isNumber, B, report);
        may(book, "recursive_scanning", isBoolean, B, report);
        const kept = [];
        book.entries.forEach((e, i) => {
            if (e === null)
                return;
            const at = [...B, "entries", i];
            if (isObject(e) && v3Entry(e, at, report))
                kept.push(e);
            else
                report(at);
        });
        book.entries = kept;
    }
}
const isTag = (v) => typeof v === "string" && v4Valid("#/$defs/LanguageTag", v);
/**
 * The assets of the pass: an item V3 refuses is dropped, and the names `main` are made right, as in the V3 export
 * (references/v3-export.md, step 10): with two icons or more and none named `main`, the first icon that isn't a
 * variant (else the first) is named `main`; of two or more icons, or backgrounds, named `main`, the first that isn't
 * a variant (else the first) keeps the name and each other takes the first free `main2`, `main3`, ….
 *
 * A rename changes nothing that `extensions.asset_info` says (CHOICES.md, "toV3, asset names"): `toV4` of the V3 card
 * gives each asset the `lang` and `variant_of` that `toV4` of the input gives it, and no `variant_of` names another
 * asset than it named. So the items that describe a renamed asset take its new name, and a `variant_of` that named
 * an icon written `main` is written `main`, each reported `changed`; an icon item named `main`, and an icon's
 * `variant_of` that is `main`, described and named no asset before an icon is written `main`, and are dropped; a
 * `main2`, … is free when no asset of the type has it, no `variant_of` names it and no item of the type has it; and a
 * `variant_of` that would still come to name another asset is dropped, with the rule and in the order of the
 * export's "A `variant_of` keeps its asset" (RESULT.audit6 review R3; RESULT.audit7 X4, E5).
 */
function v3Assets(data, assets, report) {
    const kept = [];
    assets.forEach((a, i) => {
        if (v3Asset(a))
            kept.push([i, a]);
        else if (a !== null)
            report(["data", "assets", i]);
    });
    const ext = data.extensions;
    const INFO = ["data", "extensions", "asset_info"];
    let info = [];
    if (isObject(ext) && Array.isArray(ext.asset_info))
        ext.asset_info.forEach((x, j) => { if (isObject(x))
            info.push([j, x]); });
    const gone = new Set(); // the items left out whole
    // An item describes the first asset of its type and name (§13.3). When V3 refuses that asset and keeps a later one
    // of the type and name, the item would come to describe the later one, and `toV4` would give it a `lang` or a
    // `variant_of` that `toV4` of the input gives to none: the item goes with its asset.
    if (info.length > 0 && assets.some(a => isObject(a) && !v3Asset(a))) {
        const key = (type, name) => {
            const t = type === "inline" ? "x-risu-asset" : type; // one type to `toV4` (§13.2 step 5)
            return `${t.length}:${t}${name}`;
        };
        const seen = new NameSet(), refused = new NameSet(), later = new NameSet();
        for (const a of assets) {
            if (!isObject(a) || typeof a.type !== "string" || typeof a.name !== "string")
                continue;
            const k = key(a.type, a.name);
            if (v3Asset(a)) {
                if (refused.has(k))
                    later.add(k);
            }
            else if (!seen.has(k))
                refused.add(k);
            seen.add(k);
        }
        if (later.size > 0) {
            for (const [j, x] of info) {
                if (typeof x.type !== "string" || typeof x.name !== "string" || !later.has(key(x.type, x.name)))
                    continue;
                gone.add(x);
                report([...INFO, j]);
            }
            info = info.filter(([, x]) => !gone.has(x));
        }
    }
    for (const type of ["icon", "background"]) {
        const of = kept.filter(([, a]) => a.type === type);
        const toMain = type === "icon" && of.length >= 2 && !of.some(([, a]) => a.name === "main");
        if (!toMain && of.filter(([, a]) => a.name === "main").length < 2)
            continue; // nothing is renamed, nothing is read
        // The assets of the type as `toV4` reads them, before any rename.
        const views = of.map(([i, a], pos) => ({ i, pos, a, items: [], lang: isTag(a.lang), vo: undefined, holders: [], variant: false, bound: -1 }));
        const byName = new NameMap(); // the first asset of each name: the one an item describes
        for (const v of views) {
            if (!byName.has(v.a.name))
                byName.set(v.a.name, v);
            if (typeof v.a.variant_of === "string") {
                v.vo = v.a.variant_of;
                v.holders.push([v.a, ["data", "assets", v.i, "variant_of"]]);
            }
        }
        const ofType = []; // the items of this type, and those of them that describe no asset
        const orphans = [];
        for (const [j, x] of info) {
            if (x.type !== type)
                continue;
            ofType.push([j, x]);
            const v = typeof x.name === "string" ? byName.get(x.name) : undefined;
            if (v === undefined) {
                orphans.push([j, x]);
                continue;
            }
            v.items.push([j, x]);
            if (isTag(x.lang))
                v.lang = true;
            if (typeof x.variant_of === "string") {
                v.vo = x.variant_of;
                v.holders.push([x, [...INFO, j, "variant_of"]]);
            }
        }
        const isVariant = (v) => v.lang && v.vo !== undefined;
        const plain = new NameMap(); // the first asset of each name that isn't a variant: the one a name chooses
        for (const v of views) {
            v.variant = isVariant(v);
            if (!v.variant && !plain.has(v.a.name))
                plain.set(v.a.name, v.pos);
        }
        for (const v of views)
            if (v.vo !== undefined)
                v.bound = plain.get(v.vo) ?? -1;
        /** Leaves an asset without a `variant_of`: every holder loses it, so that no earlier one is read instead. */
        const dropVariantOf = (v) => {
            for (const [o, at] of v.holders) {
                delete o.variant_of;
                report(at);
            }
            v.holders = [];
            v.vo = undefined;
        };
        const rename = (v, name) => {
            // The items that describe it follow: they would describe the next asset of the old name, or none.
            if (byName.get(v.a.name) === v) {
                for (const [j, x] of v.items) {
                    x.name = name;
                    report([...INFO, j, "name"], "changed");
                }
            }
            v.a.name = name;
            report(["data", "assets", v.i, "name"], "changed");
        };
        if (toMain) {
            // No icon was named `main`: an item of that name described none, and a `variant_of` that is `main` named none.
            for (const [j, x] of orphans)
                if (x.name === "main") {
                    gone.add(x);
                    report([...INFO, j]);
                }
            for (const [j, x] of ofType) {
                if (gone.has(x) || x.variant_of !== "main")
                    continue;
                delete x.variant_of;
                report([...INFO, j, "variant_of"]);
            }
            for (const v of views) {
                if (v.a.variant_of === "main") {
                    delete v.a.variant_of;
                    report(["data", "assets", v.i, "variant_of"]);
                }
                const was = v.vo;
                v.holders = v.holders.filter(([o]) => typeof o.variant_of === "string");
                if (was === "main")
                    dropVariantOf(v);
            }
            const pick = views.find(v => !v.variant) ?? views[0];
            const old = pick.a.name;
            rename(pick, "main");
            // Each `variant_of` that named it follows (references/v3-export.md, step 10; RESULT.audit7 E5).
            if (!pick.variant) {
                for (const v of views) {
                    if (v.vo !== old || v.bound !== pick.pos)
                        continue;
                    const [o, at] = v.holders[v.holders.length - 1];
                    o.variant_of = v.vo = "main";
                    report(at, "changed");
                }
            }
        }
        else {
            const mains = views.filter(v => v.a.name === "main");
            const keep = mains.find(v => !v.variant) ?? mains[0];
            const used = new NameSet(views.map(v => v.a.name));
            for (const [, x] of info)
                if (typeof x.variant_of === "string")
                    used.add(x.variant_of);
            for (const [, a] of kept)
                if (typeof a.variant_of === "string")
                    used.add(a.variant_of);
            for (const [, x] of ofType)
                if (typeof x.name === "string")
                    used.add(x.name);
            let k = 2;
            for (const v of mains) {
                if (v === keep)
                    continue;
                while (used.has(`main${k}`))
                    k++;
                used.add(`main${k}`);
                rename(v, `main${k}`);
            }
        }
        // No `variant_of` names another asset than it named: the export's `keepBindings`, on the assets as they are now.
        const first = new NameMap(), naming = new NameMap();
        for (const v of views) {
            if (!isVariant(v) && !first.has(v.a.name))
                first.set(v.a.name, v.pos);
            if (v.vo === undefined)
                continue;
            const others = naming.get(v.vo);
            if (others === undefined)
                naming.set(v.vo, [v]);
            else
                others.push(v);
        }
        const freed = []; // the variants that lost their `variant_of` here
        const drop = (v) => {
            if (isVariant(v))
                freed.push(v);
            dropVariantOf(v);
        };
        for (const v of views) {
            if (v.vo === undefined)
                continue;
            const now = first.get(v.vo);
            if (now !== undefined && now !== v.bound)
                drop(v);
        }
        for (let v = freed.pop(); v !== undefined; v = freed.pop()) {
            const now = first.get(v.a.name);
            if (now !== undefined && now < v.pos)
                continue; // an earlier asset has the name: nothing changes
            first.set(v.a.name, v.pos);
            // Each loses it here, so the list is read once: many freed variants of one name would each read it again.
            for (const w of naming.get(v.a.name) ?? [])
                if (w.vo !== undefined)
                    drop(w);
            naming.delete(v.a.name);
        }
    }
    if (gone.size > 0)
        ext.asset_info = ext.asset_info.filter(x => !gone.has(x));
    data.assets = kept.map(([, a]) => a);
}
