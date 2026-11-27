import { parseInput, present, warningsOf } from "./input.js";
import { clone, deepEqual, finiteCopy, hasKey, isObject, setKey, tooDeep, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses, TooManyLossesError, TOO_MANY_LOSSES } from "./losses.js";
import { isWorldInfo, noSpec, refusal, tooDeepRefusal, truthy, TOO_MANY_ENTRIES, MAX_ENTRIES } from "./shared.js";
const ERROR = "not a SillyTavern world info file";
/** The 31 keys step 15 sets: [output key, entry field, fallback]. `NONE` means no fallback (an absent field leaves the key out). */
const NONE = Symbol("none");
// A fresh copy each call, so no two entries share a fallback array (RESULT.kimi C6).
const F = (v) => () => clone(v);
const EXT = [
    ["position", "position", NONE], ["exclude_recursion", "excludeRecursion", NONE], ["display_index", "displayIndex", NONE],
    ["probability", "probability", F(null)], ["sticky", "sticky", F(null)], ["cooldown", "cooldown", F(null)],
    ["delay", "delay", F(null)], ["group_weight", "groupWeight", F(null)], ["scan_depth", "scanDepth", F(null)],
    ["match_whole_words", "matchWholeWords", F(null)], ["case_sensitive", "caseSensitive", F(null)],
    ["useProbability", "useProbability", F(false)], ["vectorized", "vectorized", F(false)],
    ["group_override", "groupOverride", F(false)], ["prevent_recursion", "preventRecursion", F(false)],
    ["delay_until_recursion", "delayUntilRecursion", F(false)], ["use_group_scoring", "useGroupScoring", F(false)],
    ["ignore_budget", "ignoreBudget", F(false)],
    ["match_persona_description", "matchPersonaDescription", F(false)],
    ["match_character_description", "matchCharacterDescription", F(false)],
    ["match_character_personality", "matchCharacterPersonality", F(false)],
    ["match_character_depth_prompt", "matchCharacterDepthPrompt", F(false)],
    ["match_scenario", "matchScenario", F(false)], ["match_creator_notes", "matchCreatorNotes", F(false)],
    ["depth", "depth", F(4)], ["selectiveLogic", "selectiveLogic", F(0)], ["role", "role", F(0)],
    ["group", "group", F("")], ["outlet_name", "outletName", F("")], ["automation_id", "automationId", F("")],
    ["triggers", "triggers", F([])],
];
const READ_FIELDS = new Set([
    "uid", "key", "keysecondary", "comment", "content", "constant", "selective", "order", "disable", "position",
    "extensions", ...EXT.map(e => e[1]),
]);
/**
 * Reads a SillyTavern world info file into a `lorebook_v3` file (references/app-readers.md, "SillyTavern world info").
 * `options.name` is the book's name, which SillyTavern takes from the file name. Never throws.
 */
export function readWorldInfo(input, options) {
    const parsed = parseInput(input);
    try {
        if (parsed.kind !== "value")
            return refusal(parsed, ERROR);
        const raw = parsed.value;
        // Step 1.
        if (!isObject(raw) || !noSpec(raw) || !isWorldInfo(raw))
            return refusal(parsed, ERROR);
        if (Object.keys(raw.entries).length > MAX_ENTRIES)
            return refusal(parsed, TOO_MANY_ENTRIES);
        const losses = new Losses();
        // A number that isn't finite is read as absent, as `null` is, and reported (CHOICES.md, "Conversion, numbers").
        const fin = finiteCopy(raw);
        if (fin === null)
            return refusal(parsed, TOO_MANY_NON_FINITE);
        const { value: root, at: nonFinite } = fin;
        for (const p of nonFinite)
            losses.add(p, "dropped", "ST-WI step 1");
        // Step 2.
        for (const k of Object.keys(root)) {
            if (k !== "entries" && k !== "originalData" && present(root[k]))
                losses.add([k], "dropped", "ST-WI step 2");
        }
        const entries = [];
        const src = root.entries;
        // Step 3: JavaScript's key order.
        for (const key of Object.keys(src)) {
            const e = src[key];
            if (e === null || e === undefined)
                continue;
            const at = ["entries", key];
            if (!isObject(e)) {
                losses.add(at, "dropped", "ST-WI step 4");
                continue;
            }
            entries.push(entry(e, at, losses));
        }
        const book = {};
        if (typeof options?.name === "string")
            book.name = options.name;
        book.extensions = {};
        book.entries = entries;
        const out = { spec: "lorebook_v3", data: book };
        // Values are copied a level or more below where they were, so the output can be too deep (Convention 9).
        if (tooDeep(out))
            return tooDeepRefusal(input);
        return { card: out, losses: losses.sorted(), ...warningsOf(parsed) };
    }
    catch (e) {
        // A loss report past its budget refuses the input with its own error (RESULT.audit6 H1).
        return refusal(parsed, e instanceof TooManyLossesError ? TOO_MANY_LOSSES : ERROR);
    }
}
function entry(e, at, losses) {
    const rule = (n) => `ST-WI step ${n}`;
    const drop = (n, ...sub) => losses.add([...at, ...sub], "dropped", rule(n));
    const out = {};
    // Step 5.
    if (typeof e.uid === "string" || typeof e.uid === "number")
        out.id = e.uid;
    else if (present(e.uid))
        drop(5, "uid");
    // Step 6.
    const keys = [];
    if (Array.isArray(e.key)) {
        e.key.forEach((x, i) => { if (typeof x === "string")
            keys.push(x);
        else if (present(x))
            drop(6, "key", i); });
    }
    else if (present(e.key))
        drop(6, "key");
    out.keys = keys;
    // Step 7.
    if (typeof e.keysecondary === "string")
        out.secondary_keys = e.keysecondary;
    else if (Array.isArray(e.keysecondary)) {
        const sec = [];
        e.keysecondary.forEach((x, i) => { if (typeof x === "string")
            sec.push(x);
        else if (present(x))
            drop(7, "keysecondary", i); });
        out.secondary_keys = sec;
    }
    else if (present(e.keysecondary))
        drop(7, "keysecondary");
    // Step 8.
    if (typeof e.comment === "string")
        out.comment = e.comment;
    else if (present(e.comment))
        drop(8, "comment");
    // Step 9.
    if (typeof e.content === "string")
        out.content = e.content;
    else {
        out.content = "";
        if (present(e.content))
            drop(9, "content");
    }
    // Step 10.
    for (const f of ["constant", "selective"]) {
        if (typeof e[f] === "boolean")
            out[f] = e[f];
        else if (present(e[f]))
            drop(10, f);
    }
    // Step 11.
    if (typeof e.order === "number")
        out.insertion_order = e.order;
    else {
        out.insertion_order = 100;
        if (present(e.order))
            drop(11, "order");
    }
    // Steps 12 to 14.
    out.enabled = !truthy(e.disable);
    out.position = e.position === 0 ? "before_char" : "after_char";
    out.use_regex = true;
    // Step 15.
    const ext = isObject(e.extensions) ? clone(e.extensions) : {};
    if (!isObject(e.extensions) && present(e.extensions))
        drop(15, "extensions");
    for (const [name, field, fallback] of EXT) {
        const v = e[field];
        const had = hasKey(ext, name);
        const old = had ? ext[name] : undefined;
        let next;
        if (v === undefined || (v === null && fallback !== NONE))
            next = fallback === NONE ? undefined : { value: fallback() };
        else
            next = { value: clone(v) };
        if (next === undefined)
            delete ext[name];
        else
            setKey(ext, name, next.value);
        if (had && (next === undefined || !deepEqual(old, next.value)))
            drop(15, "extensions", name);
    }
    out.extensions = ext;
    // Step 16.
    for (const k of Object.keys(e)) {
        if (!READ_FIELDS.has(k) && k !== "addMemo" && present(e[k]))
            drop(16, k);
    }
    return out;
}
