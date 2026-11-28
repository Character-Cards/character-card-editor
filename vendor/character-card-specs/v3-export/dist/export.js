import { clone, finiteCopy, hasKey, isObject, setKey, tooDeep, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses, isTooManyLosses, TOO_MANY_LOSSES } from "./losses.js";
import { NameMap, NameSet } from "./names.js";
import { unsafeEmbeddedUri } from "./paths.js";
// references/v3-export.md, step by step. Every function names the step it follows. Pointers are token paths into the
// input card (`Path`), and `rule(n)` is the rule text of step n.
const rule = (n) => `V3X step ${n}`;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const present = (v) => v !== undefined && v !== null;
const get = (o, k) => (hasKey(o, k) ? o[k] : undefined);
/** A to Z fold to a to z, and nothing else does (Convention 8). */
const fold = (s) => s.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
const same = (a, b) => fold(a) === b;
const COPIED_TEXT = ["name", "creator", "character_version", "description", "personality", "scenario", "mes_example",
    "system_prompt", "post_history_instructions", "first_mes", "creator_notes"];
const LOCALE_TEXT = ["name", "nickname", "description", "personality", "scenario", "first_mes", "mes_example",
    "system_prompt", "post_history_instructions", "creator_notes"];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
const RESERVED_EXTENSIONS = ["localizations", "asset_info", "narration", "user_pov", "depth_prompt", "rating", "license",
    "talkativeness"];
const NO_PLACE = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice", "scripts",
    "variables"];
/** The keys of `data` that steps 3 to 14 read. Any other key is copied (step 2). */
const READ_KEYS = new Set([...COPIED_TEXT, ...GREETINGS, ...NO_PLACE, "tags", "nickname", "source",
    "creation_date", "modification_date", "extensions", "language", "localizations", "narration", "user_pov", "license",
    "talkativeness", "depth_prompt", "rating", "assets", "character_book", "creator_notes_multilingual"]);
// ---------------------------------------------------------------------------------------------------------------
// Reading (Convention 1)
function refuse(input, error) {
    return { card: input, losses: [], error };
}
/** A string, or absent. A value of another type (not `null`) is reported at `ptr`. */
function readStr(L, v, ptr, step) {
    if (typeof v === "string")
        return v;
    if (present(v))
        L.add(ptr, "dropped", rule(step));
    return undefined;
}
function readNum(L, v, ptr, step) {
    if (isNum(v))
        return v;
    if (present(v))
        L.add(ptr, "dropped", rule(step));
    return undefined;
}
function readBool(L, v, ptr, step) {
    if (typeof v === "boolean")
        return v;
    if (present(v))
        L.add(ptr, "dropped", rule(step));
    return undefined;
}
function readObj(L, v, ptr, step) {
    if (isObject(v))
        return v;
    if (present(v))
        L.add(ptr, "dropped", rule(step));
    return undefined;
}
/**
 * A list of strings. An item that is `null` is skipped (or `""` in `blank` mode, the greeting lists); any other item
 * that is not a string is skipped (or `""`) and reported at `…/<i>`. A value that is not a list is reported and absent.
 * `index` receives the input index of each kept item.
 */
function readStrList(L, v, ptr, step, blank = false, index) {
    if (!Array.isArray(v)) {
        if (present(v))
            L.add(ptr, "dropped", rule(step));
        return undefined;
    }
    const out = [];
    v.forEach((x, i) => {
        if (typeof x === "string") {
            out.push(x);
            index?.push(i);
        }
        else {
            if (present(x))
                L.add([...ptr, i], "dropped", rule(step));
            if (blank) {
                out.push("");
                index?.push(i);
            }
        }
    });
    return out;
}
/** Reports each key of `src` that is not in `known` and has a value other than `null`, at `ptr/<key>`. */
function reportOthers(L, src, known, ptr, step) {
    for (const k of Object.keys(src))
        if (!known.includes(k) && present(src[k]))
            L.add([...ptr, k], "dropped", rule(step));
}
const hasLang = (s) => typeof s === "string" && fold(s).includes("{{lang}}");
// ---------------------------------------------------------------------------------------------------------------
/**
 * The most lorebook entries and the most assets of a card that is exported, and the errors past them: the numbers and
 * texts of the core's `toV3` and `toV4`, which the core doesn't export. The four lines are copied from
 * packages/ts/core/src/v3.ts, and test/drift.test.ts compares them.
 */
export const MAX_LOREBOOK_ENTRIES = 50_000;
export const MAX_ASSETS = 50_000;
export const TOO_MANY_ENTRIES = `more than ${MAX_LOREBOOK_ENTRIES} lorebook entries`;
export const TOO_MANY_ASSETS = `more than ${MAX_ASSETS} assets`;
/**
 * V4 to V3 with 3.1's keys (references/v3-export.md). Never throws on a bad input. A card with more lorebook entries
 * or assets than `MAX_LOREBOOK_ENTRIES` or `MAX_ASSETS` is refused, as one nested too deeply is.
 */
export function exportV3(input) {
    // Never throws: a value built in code that JSON has no form for (a getter that throws, a revoked Proxy) is refused.
    // A loss report past its budget refuses the card with its own error (RESULT.audit6 H1).
    try {
        return exportV3Unsafe(input);
    }
    catch (e) {
        return refuse(input, isTooManyLosses(e) ? TOO_MANY_LOSSES : "not a V4 card");
    }
}
/**
 * The error for a V4 card whose lorebook or `assets` holds more items than the export takes, or null. `null` items
 * count. It reads the `spec` and two lengths, before anything is built for an item (RESULT.audit6 H3).
 */
function tooManyItems(input) {
    if (!isObject(input) || get(input, "spec") !== "chara_card_v4")
        return null;
    const D = get(input, "data");
    if (!isObject(D))
        return null;
    const book = get(D, "character_book"), entries = isObject(book) ? get(book, "entries") : undefined;
    if (Array.isArray(entries) && entries.length > MAX_LOREBOOK_ENTRIES)
        return TOO_MANY_ENTRIES;
    const assets = get(D, "assets");
    return Array.isArray(assets) && assets.length > MAX_ASSETS ? TOO_MANY_ASSETS : null;
}
function exportV3Unsafe(input) {
    // Step 1: the item limits before any walk of the card, as in the core's converters (CHOICES.md, "Conversion, item
    // limits"): a card past a limit gets that error whatever else is wrong with it.
    const many = tooManyItems(input);
    if (many !== null)
        return refuse(input, many);
    // Then the depth, without recursion, then the spec.
    if (tooDeep(input))
        return refuse(input, TOO_DEEP);
    if (!isObject(input) || get(input, "spec") !== "chara_card_v4" || !isObject(get(input, "data"))) {
        return refuse(input, "not a V4 card");
    }
    const L = new Losses();
    // A number that isn't finite is read as absent, as `null` is, and reported (CHOICES.md, "Conversion, numbers").
    const fin = finiteCopy(input);
    if (fin === null)
        return refuse(input, TOO_MANY_NON_FINITE);
    const { value: card, at } = fin;
    for (const p of at)
        L.add(p, "dropped", rule(1));
    const D = card.data;
    const data = {};
    // Step 2: the frame, and the keys of `data` that no step reads.
    for (const k of Object.keys(card))
        if (k !== "spec" && k !== "spec_version" && k !== "data")
            L.add([k], "dropped", rule(2));
    if (hasKey(D, "creator_notes_multilingual"))
        L.add(["data", "creator_notes_multilingual"], "dropped", rule(2));
    for (const k of Object.keys(D))
        if (!READ_KEYS.has(k))
            setKey(data, k, clone(D[k]));
    const tags = step3(L, D, data);
    const ext = step4(L, D);
    step5(L, D, ext);
    const userPov = step6(L, D, ext);
    step7(L, D, ext);
    const rating = step8(L, D, ext);
    data.tags = step9(L, tags, rating, userPov);
    step10(L, D, ext, data);
    step11to13(L, D, data);
    for (const k of NO_PLACE)
        if (present(get(D, k)))
            L.add(["data", k], "dropped", rule(14));
    data.extensions = ext;
    const out = { spec: "chara_card_v3", spec_version: needs31(data) ? "3.1" : "3.0", data };
    return { card: out, losses: L.sorted() };
}
// Step 3 -------------------------------------------------------------------------------------------------------
/** Fills the copied fields. Returns the tags with the input index of each (step 9 reports by it). */
function step3(L, D, data) {
    for (const k of COPIED_TEXT)
        data[k] = readStr(L, get(D, k), ["data", k], 3) ?? "";
    const idx = [];
    const tags = readStrList(L, get(D, "tags"), ["data", "tags"], 3, false, idx) ?? [];
    for (const k of GREETINGS)
        data[k] = readStrList(L, get(D, k), ["data", k], 3, true) ?? [];
    const nick = readStr(L, get(D, "nickname"), ["data", "nickname"], 3);
    if (nick !== undefined)
        data.nickname = nick;
    const source = readStrList(L, get(D, "source"), ["data", "source"], 3);
    if (source !== undefined)
        data.source = source;
    for (const k of ["creation_date", "modification_date"]) {
        const n = readNum(L, get(D, k), ["data", k], 3);
        if (n !== undefined)
            data[k] = n;
    }
    return tags.map((t, k) => ({ t, i: idx[k] }));
}
// Step 4 -------------------------------------------------------------------------------------------------------
function step4(L, D) {
    const v = get(D, "extensions");
    let ext = {};
    if (isObject(v))
        ext = clone(v);
    else if (present(v))
        L.add(["data", "extensions"], "dropped", rule(4));
    for (const name of RESERVED_EXTENSIONS) {
        if (hasKey(ext, name)) {
            delete ext[name];
            L.add(["data", "extensions", name], "dropped", rule(4));
        }
    }
    return ext;
}
// Step 5 -------------------------------------------------------------------------------------------------------
function step5(L, D, ext) {
    const out = {};
    const language = readStr(L, get(D, "language"), ["data", "language"], 5);
    if (language !== undefined)
        out.language = language;
    const locs = readObj(L, get(D, "localizations"), ["data", "localizations"], 5);
    if (locs !== undefined) {
        const locales = {};
        for (const tag of Object.keys(locs)) {
            const loc = readObj(L, locs[tag], ["data", "localizations", tag], 5);
            if (loc !== undefined)
                setKey(locales, tag, cardLocale(L, loc, ["data", "localizations", tag]));
        }
        out.locales = locales;
    }
    if (Object.keys(out).length > 0)
        ext.localizations = out;
}
function cardLocale(L, src, ptr) {
    const out = {};
    for (const k of LOCALE_TEXT) {
        const s = readStr(L, get(src, k), [...ptr, k], 5);
        if (s !== undefined)
            out[k] = s;
    }
    for (const k of GREETINGS) {
        const l = readStrList(L, get(src, k), [...ptr, k], 5, true);
        if (l !== undefined)
            out[k] = l;
    }
    const nested = (key, strings, numbers = []) => {
        const o = readObj(L, get(src, key), [...ptr, key], 5);
        if (o === undefined)
            return;
        const w = {};
        for (const k of strings) {
            const s = readStr(L, get(o, k), [...ptr, key, k], 5);
            if (s !== undefined)
                w[k] = s;
        }
        for (const k of numbers) {
            const n = readNum(L, get(o, k), [...ptr, key, k], 5);
            if (n !== undefined)
                w[k] = n;
        }
        reportOthers(L, o, [...strings, ...numbers], [...ptr, key], 5);
        out[key] = w;
    };
    nested("user_pov", ["role"]);
    nested("depth_prompt", ["prompt"]);
    nested("meta", ["origin", "translator"], ["based_on"]);
    reportOthers(L, src, [...LOCALE_TEXT, ...GREETINGS, "user_pov", "depth_prompt", "meta"], ptr, 5);
    return out;
}
// Step 6 -------------------------------------------------------------------------------------------------------
/** Returns the `user_pov` as written (its genders as written), or undefined when none was written. */
function step6(L, D, ext) {
    let userPov;
    const nar = readObj(L, get(D, "narration"), ["data", "narration"], 6);
    if (nar !== undefined) {
        const w = {};
        for (const k of ["person", "tense"]) {
            const s = readStr(L, get(nar, k), ["data", "narration", k], 6);
            if (s !== undefined)
                w[k] = s;
        }
        reportOthers(L, nar, ["person", "tense"], ["data", "narration"], 6);
        ext.narration = w;
    }
    const up = readObj(L, get(D, "user_pov"), ["data", "user_pov"], 6);
    if (up !== undefined) {
        const w = {};
        const role = readStr(L, get(up, "role"), ["data", "user_pov", "role"], 6);
        if (role !== undefined)
            w.role = role;
        let genders;
        const gv = get(up, "genders");
        if (Array.isArray(gv)) {
            const list = [];
            gv.forEach((g, i) => {
                if (g === "female" || g === "male" || g === "nonbinary")
                    list.push(g);
                else if (present(g))
                    L.add(["data", "user_pov", "genders", i], "dropped", rule(6));
            });
            w.genders = genders = list;
        }
        else if (present(gv))
            L.add(["data", "user_pov", "genders"], "dropped", rule(6));
        reportOthers(L, up, ["role", "genders"], ["data", "user_pov"], 6);
        ext.user_pov = w;
        userPov = { genders };
    }
    const lic = get(D, "license");
    if (isObject(lic)) {
        if (typeof lic.id === "string") {
            const w = { id: lic.id };
            const url = readStr(L, get(lic, "url"), ["data", "license", "url"], 6);
            if (url !== undefined)
                w.url = url;
            reportOthers(L, lic, ["id", "url"], ["data", "license"], 6);
            ext.license = w;
        }
        else
            L.add(["data", "license"], "dropped", rule(6));
    }
    else if (present(lic))
        L.add(["data", "license"], "dropped", rule(6));
    const t = readNum(L, get(D, "talkativeness"), ["data", "talkativeness"], 6);
    if (t !== undefined) {
        const c = (t < 0 ? 0 : t > 1 ? 1 : t) + 0; // + 0: -0 is written 0 (R17)
        if (c !== t)
            L.add(["data", "talkativeness"], "changed", rule(6));
        ext.talkativeness = c;
    }
    return userPov;
}
// Step 7 -------------------------------------------------------------------------------------------------------
function step7(L, D, ext) {
    const dp = readObj(L, get(D, "depth_prompt"), ["data", "depth_prompt"], 7);
    if (dp === undefined)
        return;
    const p = ["data", "depth_prompt"];
    const prompt = readStr(L, get(dp, "prompt"), [...p, "prompt"], 7) ?? "";
    let depth = readNum(L, get(dp, "depth"), [...p, "depth"], 7);
    depth = depth === undefined ? 4 : depth < 0 ? 0 : Math.floor(depth) + 0; // + 0: -0 is written 0 (R17)
    const rv = get(dp, "role");
    let role = "system";
    if (rv === "system" || rv === "user" || rv === "assistant")
        role = rv;
    else if (present(rv))
        L.add([...p, "role"], "dropped", rule(7));
    reportOthers(L, dp, ["prompt", "depth", "role"], p, 7);
    ext.depth_prompt = { prompt, depth, role };
}
// Step 8 -------------------------------------------------------------------------------------------------------
const RATINGS = ["general", "mature", "adult"];
const isRating = (r) => typeof r === "string" && RATINGS.includes(r);
/**
 * Writes the rating a V4 reader reads (V4 §5.4, §7.8; ruling R20): the highest of the card's own rating and every
 * asset's, those Step 10 skips included. One that differs from the card's own is reported `changed`.
 */
function step8(L, D, ext) {
    const r = get(D, "rating");
    let written;
    if (isRating(r))
        written = r;
    else if (present(r))
        L.add(["data", "rating"], "dropped", rule(8));
    if (Array.isArray(D.assets)) {
        for (const a of D.assets) {
            if (isObject(a) && isRating(a.rating) && (written === undefined || RATINGS.indexOf(a.rating) > RATINGS.indexOf(written))) {
                written = a.rating;
            }
        }
    }
    if (written === undefined)
        return undefined;
    if (written !== r)
        L.add(["data", "rating"], "changed", rule(8));
    ext.rating = written;
    return written;
}
// Step 9 -------------------------------------------------------------------------------------------------------
function step9(L, tags, rating, userPov) {
    let items = tags;
    const remove = (pred) => {
        items = items.filter(x => {
            if (!pred(x.t))
                return true;
            L.add(["data", "tags", x.i], "dropped", rule(9));
            return false;
        });
    };
    // a. nsfw
    if (rating === "adult") {
        if (!items.some(x => same(x.t, "nsfw")))
            items = [...items, { t: "nsfw", i: -1 }];
    }
    else if (rating === "general" || rating === "mature") {
        remove(t => same(t, "nsfw"));
    }
    // b. point of view
    if (userPov !== undefined) {
        const g = userPov.genders;
        const wanted = [];
        if (g?.includes("female"))
            wanted.push("female pov");
        if (g?.includes("male"))
            wanted.push("male pov");
        if (g !== undefined && g.length === 0)
            wanted.push("any pov");
        const names = ["female pov", "male pov", "any pov"];
        remove(t => names.some(n => same(t, n)) && !wanted.some(n => same(t, n)));
        for (const w of wanted)
            if (!items.some(x => same(x.t, w)))
                items = [...items, { t: w, i: -1 }];
    }
    return items.map(x => x.t);
}
/**
 * A map keyed on a type and a name. Both are the card's own text of any length, so neither is a key of a `Map` or a
 * `Set` (names.ts; RESULT.audit7 X6).
 */
class PairMap {
    types = new NameMap();
    get(type, name) { return this.types.get(type)?.get(name); }
    set(type, name, value) {
        let names = this.types.get(type);
        if (names === undefined)
            this.types.set(type, (names = new NameMap()));
        names.set(name, value);
    }
}
/** A variant has both `lang` and `variant_of` (3.1, "Language variants"). */
const isVariant = (a) => a.lang !== undefined && a.variant_of !== undefined;
/**
 * Leaves one asset of `group` (the icons, or the backgrounds) named `main`: of two or more, the first that isn't a
 * variant (else the first) keeps the name, and each other takes the first of `main2`, `main3`, … that is free, each
 * rename reported `changed`. A name is free when no asset of the group has it and no asset's `variant_of` names it:
 * a `variant_of` that named no asset would otherwise come to name the renamed one (RESULT.audit6 L1).
 */
function oneMain(L, list, group) {
    const named = group.filter(a => a.name === "main");
    if (named.length < 2)
        return;
    const keep = named.find(a => !isVariant(a)) ?? named[0];
    const used = new NameSet(group.map(a => a.name));
    for (const a of list)
        if (a.variant_of !== undefined)
            used.add(a.variant_of);
    let k = 2;
    for (const a of named) {
        if (a === keep)
            continue;
        while (used.has(`main${k}`))
            k++;
        a.name = `main${k}`;
        used.add(a.name);
        L.add(["data", "assets", a.i, "name"], "changed", rule(10));
    }
}
/**
 * Before an asset of `group` is given a name that none of the group has: each `variant_of` of the group that names it
 * named no asset, and would come to name the renamed one, so it is dropped and reported (RESULT.audit6 review R3).
 * The `main2`, … of `oneMain` are never such a name, so this is for the rename to `main` only.
 */
function dropDangling(L, group, name) {
    for (const a of group) {
        if (a.variant_of !== name)
            continue;
        delete a.variant_of;
        L.add(["data", "assets", a.i, "variant_of"], "dropped", rule(10));
    }
}
/**
 * For each item of the input's `assets`, the asset its `variant_of` named there. A name chooses the first asset of
 * the type that isn't a variant (V4 §7.6: "wherever an asset is chosen by its name … variants are passed over"), so
 * this is the index of the first item of the item's `type` that isn't a variant and has that name, or -1 for an item
 * without a `variant_of`, or whose `variant_of` names no asset or only variants. The types are the input's own
 * (`inline` and `x-risu-asset` are two), and an item Step 10 skips still counts when its `type` and `name` are strings.
 */
function boundBefore(av) {
    const variant = (a) => typeof get(a, "lang") === "string" && typeof get(a, "variant_of") === "string";
    const first = new PairMap();
    av.forEach((a, i) => {
        if (!isObject(a) || variant(a))
            return;
        const type = get(a, "type"), name = get(a, "name");
        if (typeof type === "string" && typeof name === "string" && first.get(type, name) === undefined)
            first.set(type, name, i);
    });
    return av.map(a => {
        if (!isObject(a))
            return -1;
        const type = get(a, "type"), named = get(a, "variant_of");
        return typeof type === "string" && typeof named === "string" ? first.get(type, named) ?? -1 : -1;
    });
}
/**
 * After the renames and the drops of Step 10: no `variant_of` comes to name an asset it didn't name in the input.
 * An asset that lost its `variant_of` is no variant any more, so a `variant_of` that is its name, which V4 ignored (a
 * variant of a variant) or read as a later asset of that name, would name it; so would one whose asset was skipped
 * when a later asset has the name. Each such `variant_of` is dropped and reported, and a variant that loses it is then
 * no variant either, so the same is asked of the `variant_of` that are its name, until none is left (RESULT.audit7
 * X4). The order doesn't matter: the set of assets that aren't variants only grows, so a `variant_of` once wrong
 * stays wrong.
 */
function keepBindings(L, list) {
    const first = new PairMap(); // the first asset of a type and name that isn't a variant: the one a name chooses
    const naming = new PairMap(); // the assets whose `variant_of` is that name
    for (const a of list) {
        if (!isVariant(a) && first.get(a.type, a.name) === undefined)
            first.set(a.type, a.name, a.i);
        if (a.variant_of === undefined)
            continue;
        const others = naming.get(a.type, a.variant_of);
        if (others === undefined)
            naming.set(a.type, a.variant_of, [a]);
        else
            others.push(a);
    }
    const freed = []; // the variants that lost their `variant_of` here
    const drop = (a) => {
        if (isVariant(a))
            freed.push(a);
        delete a.variant_of;
        L.add(["data", "assets", a.i, "variant_of"], "dropped", rule(10));
    };
    for (const a of list) {
        if (a.variant_of === undefined)
            continue;
        const now = first.get(a.type, a.variant_of);
        if (now !== undefined && now !== a.bound)
            drop(a);
    }
    for (let a = freed.pop(); a !== undefined; a = freed.pop()) {
        const now = first.get(a.type, a.name);
        if (now !== undefined && now < a.i)
            continue; // an earlier asset has the name: nothing changes
        first.set(a.type, a.name, a.i);
        // It was a variant in the input, so no `variant_of` named it there.
        for (const v of naming.get(a.type, a.name) ?? [])
            if (v.variant_of !== undefined)
                drop(v);
    }
}
function step10(L, D, ext, data) {
    const av = get(D, "assets");
    if (!Array.isArray(av)) {
        if (present(av))
            L.add(["data", "assets"], "dropped", rule(10));
        return;
    }
    const list = [];
    const bound = boundBefore(av);
    av.forEach((a, i) => {
        if (!isObject(a)) {
            if (present(a))
                L.add(["data", "assets", i], "dropped", rule(10));
            return;
        }
        const p = ["data", "assets", i];
        const [type, uri, name, ex] = ["type", "uri", "name", "ext"].map(k => get(a, k));
        if (typeof type !== "string" || typeof uri !== "string" || typeof name !== "string" || typeof ex !== "string") {
            L.add(p, "dropped", rule(10));
            return;
        }
        // An `embeded://` path the writers refuse (`../x`, `/etc/x`, `C:/x`) would name a file outside the archive's
        // folder to whoever resolves it; the asset is skipped as a malformed one is.
        if (unsafeEmbeddedUri(uri)) {
            L.add(p, "dropped", rule(10));
            return;
        }
        const o = { i, type: type === "inline" ? "x-risu-asset" : type, uri, name, ext: ex, bound: bound[i] };
        const lang = readStr(L, get(a, "lang"), [...p, "lang"], 10);
        if (lang !== undefined)
            o.lang = lang;
        const vo = readStr(L, get(a, "variant_of"), [...p, "variant_of"], 10);
        if (vo !== undefined)
            o.variant_of = vo;
        reportOthers(L, a, ["type", "uri", "name", "ext", "lang", "variant_of"], p, 10);
        list.push(o);
    });
    // The main icon (R10).
    const icons = list.filter(a => a.type === "icon");
    if (icons.length >= 2) {
        const mains = icons.filter(a => !isVariant(a));
        const main = mains[0];
        if (mains.length === 1 && main !== undefined && main.name !== "main" && !icons.some(a => a !== main && a.name === "main")) {
            const old = main.name;
            dropDangling(L, icons, "main");
            main.name = "main";
            L.add(["data", "assets", main.i, "name"], "changed", rule(10));
            // Every `variant_of` that is the old name follows, a variant's or not: the name chose this asset (§7.6), and
            // would name none, or another icon, once it is renamed (RESULT.audit7 E5).
            for (const a of icons) {
                if (a.variant_of === old) {
                    a.variant_of = "main";
                    L.add(["data", "assets", a.i, "variant_of"], "changed", rule(10));
                }
            }
        }
        // V3 holds exactly one icon named `main` when it has two or more (RESULT.audit5 M6). With none, the first icon
        // that isn't a variant (else the first icon) is named `main`, and each `variant_of` that named it follows. With more,
        // the first that isn't a variant (else the first) keeps it, and each other takes the first free `main2`,
        // `main3`, … (`oneMain`). Each rename is reported `changed`.
        if (!icons.some(a => a.name === "main")) {
            const pick = icons.find(a => !isVariant(a)) ?? icons[0];
            const old = pick.name;
            dropDangling(L, icons, "main");
            pick.name = "main";
            L.add(["data", "assets", pick.i, "name"], "changed", rule(10));
            for (const a of icons) {
                if (a.variant_of === old) {
                    a.variant_of = "main";
                    L.add(["data", "assets", a.i, "variant_of"], "changed", rule(10));
                }
            }
        }
        else
            oneMain(L, list, icons);
    }
    // 3.1 takes at most one background named `main`, variants counted, so the others are renamed as the icons are
    // (RESULT.audit6 M1). A card with no `main` background is valid V3, so none is named.
    oneMain(L, list, list.filter(a => a.type === "background"));
    // asset_info: the first asset of a (type, name) pair claims it. A later one loses its `lang` and `variant_of`.
    const seen = new PairMap();
    const claims = new Set();
    for (const a of list) {
        if (seen.get(a.type, a.name) === undefined) {
            seen.set(a.type, a.name, true);
            claims.add(a);
            continue;
        }
        if (a.lang !== undefined)
            L.add(["data", "assets", a.i, "lang"], "dropped", rule(10));
        if (a.variant_of !== undefined)
            L.add(["data", "assets", a.i, "variant_of"], "dropped", rule(10));
        delete a.lang;
        delete a.variant_of;
    }
    // The assets are now as `toV4` reads them back, and each `variant_of` is held to the asset it named.
    keepBindings(L, list);
    const info = [];
    for (const a of list) {
        if (!claims.has(a) || (a.lang === undefined && a.variant_of === undefined))
            continue;
        const item = { type: a.type, name: a.name };
        if (a.lang !== undefined)
            item.lang = a.lang;
        if (a.variant_of !== undefined)
            item.variant_of = a.variant_of;
        info.push(item);
    }
    if (info.length > 0)
        ext.asset_info = info;
    data.assets = list.map(a => ({ type: a.type, uri: a.uri, name: a.name, ext: a.ext }));
}
// Steps 11 to 13 -----------------------------------------------------------------------------------------------
function step11to13(L, D, data) {
    const B = ["data", "character_book"];
    const book = readObj(L, get(D, "character_book"), B, 11);
    if (book === undefined)
        return;
    const out = {};
    for (const k of ["name", "description"]) {
        const s = readStr(L, get(book, k), [...B, k], 11);
        if (s !== undefined)
            out[k] = s;
    }
    for (const k of ["scan_depth", "token_budget"]) {
        const n = readNum(L, get(book, k), [...B, k], 11);
        if (n !== undefined)
            out[k] = n;
    }
    const rs = readBool(L, get(book, "recursive_scanning"), [...B, "recursive_scanning"], 11);
    if (rs !== undefined)
        out.recursive_scanning = rs;
    const ev = get(book, "extensions");
    out.extensions = isObject(ev) ? clone(ev) : {};
    if (!isObject(ev) && present(ev))
        L.add([...B, "extensions"], "dropped", rule(11));
    const entries = [];
    const raw = get(book, "entries");
    if (Array.isArray(raw)) {
        raw.forEach((e, i) => {
            if (isObject(e))
                entries.push(entry(L, e, [...B, "entries", i]));
            else if (present(e))
                L.add([...B, "entries", i], "dropped", rule(11));
        });
    }
    else if (present(raw))
        L.add([...B, "entries"], "dropped", rule(11));
    out.entries = entries;
    if (present(get(book, "localizations")))
        L.add([...B, "localizations"], "dropped", rule(11));
    reportOthers(L, book, ["name", "description", "scan_depth", "token_budget", "recursive_scanning", "extensions",
        "entries", "localizations"], B, 11);
    data.character_book = out;
}
function entry(L, src, E) {
    const out = {};
    out.keys = readStrList(L, get(src, "keys"), [...E, "keys"], 12) ?? [];
    out.content = readStr(L, get(src, "content"), [...E, "content"], 12) ?? "";
    out.use_regex = readBool(L, get(src, "use_regex"), [...E, "use_regex"], 12) ?? false;
    out.enabled = readBool(L, get(src, "enabled"), [...E, "enabled"], 12) ?? true;
    out.insertion_order = readNum(L, get(src, "insertion_order"), [...E, "insertion_order"], 12) ?? 0;
    const ev = get(src, "extensions");
    const ext = isObject(ev) ? clone(ev) : {};
    if (!isObject(ev) && present(ev))
        L.add([...E, "extensions"], "dropped", rule(12));
    if (hasKey(ext, "localizations")) {
        delete ext.localizations;
        L.add([...E, "extensions", "localizations"], "dropped", rule(12));
    }
    out.extensions = ext;
    const id = get(src, "id");
    if (typeof id === "string" || isNum(id))
        out.id = id;
    else if (present(id))
        L.add([...E, "id"], "dropped", rule(12));
    for (const k of ["name", "comment"]) {
        const s = readStr(L, get(src, k), [...E, k], 12);
        if (s !== undefined)
            out[k] = s;
    }
    for (const k of ["case_sensitive", "constant"]) {
        const b = readBool(L, get(src, k), [...E, k], 12);
        if (b !== undefined)
            out[k] = b;
    }
    const pr = readNum(L, get(src, "priority"), [...E, "priority"], 12);
    if (pr !== undefined)
        out.priority = pr;
    reportOthers(L, src, ["keys", "content", "use_regex", "enabled", "insertion_order", "extensions", "id", "name",
        "comment", "case_sensitive", "constant", "priority", "localizations"], E, 12);
    // Step 13
    const locs = readObj(L, get(src, "localizations"), [...E, "localizations"], 13);
    if (locs !== undefined) {
        const w = {};
        for (const tag of Object.keys(locs)) {
            const P = [...E, "localizations", tag];
            const loc = readObj(L, locs[tag], P, 13);
            if (loc === undefined)
                continue;
            const lo = {};
            const keys = readStrList(L, get(loc, "keys"), [...P, "keys"], 13);
            if (keys !== undefined)
                lo.keys = keys;
            for (const k of ["content", "name", "comment"]) {
                const s = readStr(L, get(loc, k), [...P, k], 13);
                if (s !== undefined)
                    lo[k] = s;
            }
            reportOthers(L, loc, ["keys", "content", "name", "comment"], P, 13);
            setKey(w, tag, lo);
        }
        ext.localizations = w;
    }
    return out;
}
// Step 15 ------------------------------------------------------------------------------------------------------
/** Whether the card as written needs 3.1: a 3.1 key, or the `{{lang}}` macro in a macro text. */
function needs31(data) {
    const ext = data.extensions;
    if (["localizations", "asset_info", "narration", "user_pov", "rating", "license"].some(k => hasKey(ext, k)))
        return true;
    const texts = ["description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions",
        "first_mes"];
    const dp = get(ext, "depth_prompt");
    if (isObject(dp) && hasLang(dp.prompt))
        return true;
    if (texts.some(k => hasLang(data[k])))
        return true;
    if (GREETINGS.some(k => data[k].some(hasLang)))
        return true;
    const loc = get(ext, "localizations");
    if (isObject(loc) && isObject(loc.locales)) {
        for (const l of Object.values(loc.locales)) {
            if (!isObject(l))
                continue;
            if (texts.some(k => hasLang(l[k])))
                return true;
            if (GREETINGS.some(k => Array.isArray(l[k]) && l[k].some(hasLang)))
                return true;
            if (isObject(l.depth_prompt) && hasLang(l.depth_prompt.prompt))
                return true;
        }
    }
    const book = data.character_book;
    if (isObject(book)) {
        for (const e of book.entries) {
            if (hasLang(e.content))
                return true;
            if (hasKey(e.extensions, "localizations"))
                return true;
        }
    }
    return false;
}
