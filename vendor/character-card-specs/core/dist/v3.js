/**
 * V4 Appendix D: reading V1 and V2 cards, each made into a V3 card.
 */
import { versionOf } from "./detect.js";
import { clone, deepEqual, finiteCopy, isObject, setKey, tooDeep, errorText, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses } from "./losses.js";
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
 * V1 and V2 cards become V3 cards (Appendix D). Any other input is returned unchanged. An input nested deeper than
 * `MAX_DEPTH` is returned as it is, with `error` set. Never throws.
 */
export function toV3(input) {
    // Never throws: a value built in code that JSON has no form for (a getter that throws, a revoked Proxy) is refused
    // as a result, as in Python.
    try {
        return toV3Unsafe(input);
    }
    catch (e) {
        return { card: input, losses: [], error: `not a JSON value: ${errorText(e)}` };
    }
}
function toV3Unsafe(input) {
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
    const version = versionOf(card);
    if (version === "v1") {
        const c = card;
        const out = isObject(c.data) ? appendixDFromV1WithData(c, losses) : appendixDFromV1(c, losses);
        return { card: out, losses: losses.sorted() };
    }
    if (version === "v2")
        return { card: appendixDFromV2(card, losses), losses: losses.sorted() };
    return { card: clone(card), losses: losses.sorted() };
}
