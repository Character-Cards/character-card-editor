/**
 * V4 Appendix D: reading V1 and V2 cards, each made into a V3 card.
 */
import { versionOf } from "./detect.js";
import { clone, deepEqual, finiteCopy, hasKey, isObject, setKey, tooDeep, errorText, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses, TooManyLossesError, TOO_MANY_LOSSES } from "./losses.js";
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
        if (k !== "data" && !deepEqual(v, data[k]))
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
export const thrownError = (e) => e instanceof TooManyLossesError ? TOO_MANY_LOSSES : `not a JSON value: ${errorText(e)}`;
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
 * A field V3 requires. A `null` is read as absent (§2.3), and gets the default without a report; a value of another
 * type gets the default and is reported. A field that is missing gets the default only when `fill` is set.
 */
function need(o, k, ok, make, at, report, fill) {
    if (!hasKey(o, k)) {
        if (fill)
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
    need(e, "use_regex", isBoolean, () => false, at, report, true);
    need(e, "enabled", isBoolean, () => true, at, report, true);
    need(e, "insertion_order", isNumber, () => 0, at, report, true);
    need(e, "keys", Array.isArray, () => [], at, report, true);
    stringItems(e, "keys", at, report, false);
    need(e, "extensions", isObject, () => ({}), at, report, true);
    need(e, "content", isString, () => "", at, report, true);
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
    for (const k of V3_TEXTS)
        need(data, k, isString, () => "", D, report, false);
    need(data, "extensions", isObject, () => ({}), D, report, false);
    for (const k of ["alternate_greetings", "tags", "group_only_greetings"]) {
        need(data, k, Array.isArray, () => [], D, report, false);
        if (Array.isArray(data[k]))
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
        need(book, "extensions", isObject, () => ({}), B, report, true);
        need(book, "entries", Array.isArray, () => [], B, report, true);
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
/** The assets of the pass: an item V3 refuses is dropped, and the names `main` are made right. */
function v3Assets(data, assets, report) {
    const kept = [];
    assets.forEach((a, i) => {
        if (v3Asset(a))
            kept.push([i, a]);
        else if (a !== null)
            report(["data", "assets", i]);
    });
    // A `variant_of` (in `extensions.asset_info`) that names no asset must not come to name a renamed one
    // (RESULT.audit6 review R3): one of an icon that names `main` is dropped before an icon is named `main`, and
    // a `main2`, … that any `variant_of` names is not taken, as in the V3 export (references/v3-export.md, step 10).
    const ext = data.extensions;
    const info = [];
    if (isObject(ext) && Array.isArray(ext.asset_info))
        ext.asset_info.forEach((x, j) => { if (isObject(x))
            info.push([j, x]); });
    for (const type of ["icon", "background"]) {
        const of = kept.filter(([, a]) => a.type === type);
        const mains = of.filter(([, a]) => a.name === "main");
        if (type === "icon" && of.length >= 2 && mains.length === 0) {
            for (const [j, x] of info) {
                if (x.type !== "icon" || x.variant_of !== "main")
                    continue;
                delete x.variant_of;
                report(["data", "extensions", "asset_info", j, "variant_of"]);
            }
            of[0][1].name = "main";
            report(["data", "assets", of[0][0], "name"], "changed");
        }
        if (mains.length < 2)
            continue;
        const used = new Set(of.map(([, a]) => a.name));
        for (const [, x] of info)
            if (typeof x.variant_of === "string")
                used.add(x.variant_of);
        let k = 2;
        for (const [i, a] of mains.slice(1)) {
            while (used.has(`main${k}`))
                k++;
            a.name = `main${k}`;
            used.add(a.name);
            report(["data", "assets", i, "name"], "changed");
        }
    }
    data.assets = kept.map(([, a]) => a);
}
