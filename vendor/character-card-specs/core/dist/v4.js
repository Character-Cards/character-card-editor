/**
 * V4 §13: reading older cards. §13.1 tells versions apart, Appendix D makes a V3 card of a V1 or V2 card
 * (src/v3.ts), §13.2 and §13.3 convert the card, and §13.4 its lorebook entries (src/lorebook.ts).
 */
import { versionOf } from "./detect.js";
import { clone, deepEqual, finiteCopy, hasKey, isObject, setKey, tooDeep, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { convertEntries } from "./lorebook.js";
import { NameMap } from "./names.js";
import { Losses } from "./losses.js";
import { dropRefusedFields, v4Valid } from "./validate.js";
import { refuseWrongItems, refuseWrongKeys, thrownError, tooManyItems, toV3ForV4 as toV3 } from "./v3.js";
const leaf = { kind: "leaf" };
const opaque = { kind: "opaque" };
const obj = (fields) => ({ kind: "obj", fields });
const list = (item = leaf) => ({ kind: "list", item, indexed: false });
/** A list that another follows by index, or that follows another: a `null` item is read as `""` (§2.3). */
const indexed = () => ({ kind: "list", item: leaf, indexed: true });
const map = (value = leaf) => ({ kind: "map", value });
const fieldsOf = (names, extra = {}) => ({ ...Object.fromEntries(names.split(" ").map(n => [n, leaf])), ...extra });
const LICENSE = obj(fieldsOf("id url"));
const DEPTH_PROMPT = obj(fieldsOf("prompt depth role"));
const NARRATION = obj(fieldsOf("person tense"));
const USER_POV = obj(fieldsOf("genders role", { genders: list() }));
const LOCALIZATION = obj(fieldsOf("name nickname description personality scenario first_mes mes_example system_prompt post_history_instructions " +
    "creator_notes appearance", {
    alternate_greetings: indexed(),
    group_only_greetings: indexed(),
    user_pov: obj(fieldsOf("role")),
    depth_prompt: obj(fieldsOf("prompt")),
    voice: obj(fieldsOf("accent description")),
    meta: obj(fieldsOf("origin translator based_on", { base_hashes: map(indexed()) })),
}));
const LOCALIZATIONS = map(LOCALIZATION);
const VOICE = obj(fieldsOf("gender age pitch pace accent description", { engines: map(opaque) }));
const MODEL_FILE = obj(fieldsOf("name sha256 url"));
const PICTURE_PROMPT = obj(fieldsOf("positive negative", { emotions: map(), engines: map(obj(fieldsOf("positive negative seed", { emotions: map(), model: MODEL_FILE, loras: list(obj(fieldsOf("name sha256 url weight"))) }))) }));
const ASSET = obj(fieldsOf("type uri name ext lang variant_of alt rating credit", {
    license: LICENSE,
    localizations: map(obj(fieldsOf("alt"))),
}));
const ENTRY = obj(fieldsOf("id name comment use_regex case_sensitive constant enabled content insertion_order priority", {
    keys: list(),
    localizations: map(obj(fieldsOf("content name comment base_hash", { keys: list(), additional_keys: list() }))),
    extensions: opaque,
}));
const LOREBOOK = obj(fieldsOf("name description scan_depth token_budget recursive_scanning", {
    localizations: map(obj(fieldsOf("name description"))),
    extensions: opaque,
    entries: list(ENTRY),
}));
const SCRIPT = obj(fieldsOf("id name find replace mode enabled min_depth max_depth lang", {
    targets: list(), trim: list(),
}));
const CARD_DATA = obj(fieldsOf("name nickname creator character_version creation_date modification_date description personality scenario " +
    "mes_example system_prompt post_history_instructions first_mes creator_notes rating characters_adult " +
    "talkativeness appearance language", {
    tags: list(), source: list(), content_warnings: list(),
    alternate_greetings: indexed(), group_only_greetings: indexed(),
    depth_prompt: DEPTH_PROMPT, license: LICENSE, narration: NARRATION, user_pov: USER_POV,
    picture_prompt: PICTURE_PROMPT, voice: VOICE,
    localizations: LOCALIZATIONS, assets: list(ASSET), character_book: LOREBOOK, scripts: list(SCRIPT),
    variables: map(), extensions: opaque,
}));
/** §2.3: a `null` in a field V4 defines is read as absent, at any depth. Values of another type are kept. */
function readNulls(value, shape) {
    switch (shape.kind) {
        case "leaf":
        case "opaque": return value;
        case "obj": {
            if (!isObject(value))
                return value;
            const out = {};
            for (const [k, v] of Object.entries(value)) {
                if (!hasKey(shape.fields, k)) {
                    setKey(out, k, v);
                    continue;
                }
                if (v !== null)
                    setKey(out, k, readNulls(v, shape.fields[k]));
            }
            return out;
        }
        case "list": {
            if (!Array.isArray(value))
                return value;
            const out = [];
            for (const v of value) {
                if (v !== null)
                    out.push(readNulls(v, shape.item));
                else if (shape.indexed)
                    out.push("");
            }
            return out;
        }
        case "map": {
            if (!isObject(value))
                return value;
            const out = {};
            for (const [k, v] of Object.entries(value))
                if (v !== null)
                    setKey(out, k, readNulls(v, shape.value));
            return out;
        }
    }
}
const REQUIRED_TEXT = ["name", "description", "personality", "scenario", "first_mes", "mes_example", "creator_notes",
    "system_prompt", "post_history_instructions", "creator", "character_version"];
/**
 * §2.3: a required field of `data` of the wrong type is read as absent (packages/CHOICES.md, "Wrong types"): a text
 * field that is not a string becomes `""`, `extensions` that is not an object `{}`, and a list that is not an array
 * `[]`. In `tags` the items that are not strings are removed; in the greeting lists, which a locale follows by index
 * (§6.2), they become `""`. Each is reported dropped at its own pointer, an item at its index in the input (the
 * `null`s are counted, and not reported: `readNulls` deals with them after this).
 */
function readWrongTypes(data, losses) {
    const gone = (path) => losses.add(path, "dropped", "§2.3");
    for (const k of REQUIRED_TEXT) {
        if (hasKey(data, k) && data[k] !== null && typeof data[k] !== "string") {
            gone([...DATA, k]);
            data[k] = "";
        }
    }
    if (hasKey(data, "extensions") && data.extensions !== null && !isObject(data.extensions)) {
        gone([...DATA, "extensions"]);
        data.extensions = {};
    }
    for (const k of ["tags", "alternate_greetings", "group_only_greetings"]) {
        const v = data[k];
        if (!hasKey(data, k) || v === null)
            continue;
        if (!Array.isArray(v)) {
            gone([...DATA, k]);
            data[k] = [];
            continue;
        }
        const out = [];
        v.forEach((x, i) => {
            if (x === null || typeof x === "string")
                out.push(x);
            else {
                gone([...DATA, k, i]);
                if (k !== "tags")
                    out.push("");
            }
        });
        data[k] = out;
    }
}
/** §5: the required fields of `data`, each defaulting to an empty value of its type (§2.3). */
const REQUIRED = [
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
 * Gives each missing required field its default: those of `data` (§5), `depth_prompt.prompt` (§5.2, §13.3) and
 * the lorebook's `entries` and `extensions` (§8). Required fields with no sensible default are left missing
 * (§2.3; a licence's `id`, a locale's `meta.origin`). The fields of an entry are §13.4's.
 */
function fillRequired(data) {
    for (const [k, make] of REQUIRED)
        if (!hasKey(data, k))
            data[k] = make();
    if (isObject(data.depth_prompt) && !hasKey(data.depth_prompt, "prompt"))
        data.depth_prompt.prompt = "";
    if (isObject(data.character_book))
        fillBook(data.character_book);
}
function fillBook(book) {
    if (!hasKey(book, "extensions"))
        book.extensions = {};
    if (!hasKey(book, "entries"))
        book.entries = [];
}
// ---------------------------------------------------------------------------------------------------------------
// §13.2, one function per step.
const DATA = ["data"];
const EXT = ["data", "extensions"];
/**
 * §13.2 step 1: "**The label.** `spec` becomes `chara_card_v4` and `spec_version` `"4.0"`."
 * The V4 card is made of the V3 card's `data`; any other key at the top level has no place in it, and is reported
 * as dropped. A `data` that is no object is of the wrong type, so read as absent and reported (§2.3; RESULT.audit7 V3).
 */
export function step13_2_1_label(v3, losses) {
    for (const k of Object.keys(v3)) {
        if (k !== "spec" && k !== "spec_version" && k !== "data")
            losses.add([k], "dropped", "§13.2 step 1");
    }
    wrongData(v3, losses);
    return { spec: "chara_card_v4", spec_version: "4.0", data: isObject(v3.data) ? clone(v3.data) : {} };
}
/** Reports a `data` that is there, not `null` and no object: the converters read it as absent (§2.3). */
function wrongData(file, losses) {
    if (hasKey(file, "data") && file.data !== null && file.data !== undefined && !isObject(file.data))
        losses.add(DATA, "dropped", "§2.3");
}
/**
 * §13.2 step 2: "**Missing fields and `null`.** A `null` in a field this specification defines is read as absent
 * (§2.3)". A `null` item in the greetings of the card and of a locale, and in their fingerprints, becomes `""`;
 * any other `null` is dropped. Then each required field that is missing gets its default (§5).
 */
export function step13_2_2_nullsAndDefaults(s) {
    readWrongTypes(s.data, s.losses);
    s.data = readNulls(s.data, CARD_DATA);
    fillRequired(s.data);
}
/**
 * §13.2 step 3: "**Version 3.1's keys** move from `extensions` to `data`, and are removed from `extensions`
 * (§13.3)." Then the two older forms §13.3 reads once: the `nsfw` tag and the point-of-view tags.
 */
export function step13_2_3_v31Keys(s) {
    step13_3_keys(s);
    step13_3_nsfwTag(s);
    step13_3_povTags(s);
}
/**
 * §13.2 step 4: "**`creator_notes_multilingual`** is removed." On a card with locales after step 3, nothing more
 * is done with it. On a card with none, each key becomes a locale holding that text as `creator_notes`, except the
 * key equal to the primary language subtag of `language`, whose text becomes `creator_notes` when it differs.
 */
export function step13_2_4_creatorNotesMultilingual(s) {
    const { data, losses } = s;
    if (!hasKey(data, "creator_notes_multilingual"))
        return;
    const notes = data.creator_notes_multilingual;
    delete data.creator_notes_multilingual;
    if (!isObject(notes))
        return; // null, or a value of another type: read as absent (§2.3)
    const rule = "§13.2 step 4";
    if (isObject(data.localizations) && Object.keys(data.localizations).length > 0) {
        if (Object.keys(notes).length > 0)
            losses.add(["data", "creator_notes_multilingual"], "dropped", rule);
        return;
    }
    const primary = typeof data.language === "string" ? data.language.split("-")[0].toLowerCase() : undefined;
    const locales = {};
    for (const [tag, text] of Object.entries(notes)) {
        if (typeof text !== "string")
            continue;
        if (primary !== undefined && tag.toLowerCase() === primary) {
            if (text !== data.creator_notes) {
                if (typeof data.creator_notes === "string" && data.creator_notes !== "") {
                    losses.add(["data", "creator_notes"], "dropped", rule);
                }
                data.creator_notes = text;
            }
            continue;
        }
        if (text === "")
            continue;
        // A key that is no language tag can't name a locale in V4 (CHOICES.md, "Step 3, schema").
        if (!v4Valid("#/$defs/LanguageTag", tag)) {
            losses.add(["data", "creator_notes_multilingual", tag], "dropped", rule);
            continue;
        }
        setKey(locales, tag, { creator_notes: text });
    }
    if (Object.keys(locales).length === 0)
        return;
    // A `localizations` that is here and is no object (step 3 would have returned above for one with locales) is of the
    // wrong type, so read as absent: the locales take its place, and it is reported as the end of the conversion
    // reports it when nothing takes its place (RESULT.audit6 L7).
    if (hasKey(data, "localizations") && !isObject(data.localizations))
        losses.add(["data", "localizations"], "dropped", "§2.3");
    data.localizations = locales;
}
/**
 * §13.2 step 5: "**Assets.** An asset of type `x-risu-asset` becomes `inline`."
 * (Assets in PNG chunks are a container's business: `toV4` converts the card object only.)
 */
export function step13_2_5_assets(s) {
    if (!Array.isArray(s.data.assets))
        return;
    for (const a of s.data.assets)
        if (isObject(a) && a.type === "x-risu-asset")
            a.type = "inline";
}
/** §13.2 step 6: "**The lorebook** is converted entry by entry (§13.4)." */
export function step13_2_6_lorebook(s) {
    const book = s.data.character_book;
    if (!isObject(book) || !Array.isArray(book.entries))
        return;
    book.entries = convertEntries(book.entries, s.losses, ["data", "character_book", "entries"], s.inputEntries);
}
/**
 * §13.2 step 7: "**Placeholders.** In every text where V4 replaces macros (§10.2), the exact tokens `<BOT>` and
 * `<CHAR>` become `{{char}}`, and `<USER>` becomes `{{user}}`, in any letter case."
 * §10.2's texts: the fields of §5.2 and §5.3, `appearance`, lorebook `content`, and their translations.
 */
export function step13_2_7_placeholders(s) {
    replaceInTexts(s.data);
    if (isObject(s.data.localizations)) {
        for (const locale of Object.values(s.data.localizations))
            if (isObject(locale))
                replaceInTexts(locale);
    }
    if (isObject(s.data.character_book))
        replaceInEntries(s.data.character_book);
}
const PROMPT_TEXTS = ["description", "personality", "scenario", "mes_example", "system_prompt",
    "post_history_instructions", "first_mes", "appearance"];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
const placeholders = (t) => t.replace(/<(?:bot|char)>/gi, "{{char}}").replace(/<user>/gi, "{{user}}");
function replaceInTexts(o) {
    for (const k of PROMPT_TEXTS)
        if (typeof o[k] === "string")
            o[k] = placeholders(o[k]);
    for (const k of GREETINGS) {
        const v = o[k];
        if (Array.isArray(v))
            o[k] = v.map(x => (typeof x === "string" ? placeholders(x) : x));
    }
    if (isObject(o.depth_prompt) && typeof o.depth_prompt.prompt === "string") {
        o.depth_prompt.prompt = placeholders(o.depth_prompt.prompt);
    }
}
function replaceInEntries(book) {
    if (!Array.isArray(book.entries))
        return;
    for (const e of book.entries) {
        if (!isObject(e))
            continue;
        if (typeof e.content === "string")
            e.content = placeholders(e.content);
        if (isObject(e.localizations)) {
            for (const l of Object.values(e.localizations)) {
                if (isObject(l) && typeof l.content === "string")
                    l.content = placeholders(l.content);
            }
        }
    }
}
// ---------------------------------------------------------------------------------------------------------------
// §13.3, the table and the two older forms.
const RULE_13_3 = "§13.3";
/** Sets a V4 field from a 3.1 key. A value the V3 card already had there, and that differs, is reported dropped. */
function setMoved(s, field, value, from) {
    if (hasKey(s.data, field) && !deepEqual(s.data[field], value))
        s.losses.add(["data", field], "dropped", RULE_13_3);
    s.data[field] = value;
    s.movedFrom.set(field, from);
}
/** Takes a 3.1 key out of `extensions`. `undefined`: it isn't there, or is `null`, which is read as absent. */
function take(ext, key) {
    if (!hasKey(ext, key))
        return undefined;
    const v = ext[key];
    delete ext[key];
    return v === null ? undefined : v;
}
// A decimal number as text. `\d+(?:\.\d*)?`, not `\d+\.?\d*`: the second splits a run of digits two ways and
// backtracks quadratically on a long one that doesn't match.
const NUMBER_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/**
 * §13.3, the table: "In `extensions` | Becomes". Each key moves to its V4 field and is read as that field is
 * (§2.3), so no `null` reaches the V4 card; a required field then gets its default. A value of the wrong type
 * for its field is read as absent (§2.3); it is gone from the output, so it is reported dropped.
 */
export function step13_3_keys(s) {
    const ext = s.data.extensions;
    if (!isObject(ext))
        return;
    /** Moves the value when it is of its field's type; otherwise it is read as absent and reported dropped. */
    // A value of the wrong type, or one V4's schema refuses for its field (a gender twice or unknown, a `role` V4
    // has no name for, a licence without its `id`), is read as absent and reported (CHOICES.md, "Step 3, schema").
    const move = (field, value, ok, from, make = () => value) => {
        if (value === undefined)
            return;
        const made = ok ? make() : undefined;
        if (ok && v4Valid(`#/$defs/CardData/properties/${field}`, made))
            setMoved(s, field, made, from);
        else
            s.losses.add(from, "dropped", RULE_13_3);
    };
    const lz = ext.localizations;
    if (isObject(lz)) {
        const lzPath = [...EXT, "localizations"];
        const language = take(lz, "language");
        move("language", language, typeof language === "string", [...lzPath, "language"]);
        const locales = take(lz, "locales");
        move("localizations", locales, isObject(locales), [...lzPath, "locales"], () => {
            // One locale V4 refuses (its tag, or what it holds) is dropped and reported, not every locale.
            const all = readNulls(locales, LOCALIZATIONS);
            for (const tag of Object.keys(all)) {
                if (!v4Valid("#/$defs/LanguageTag", tag) || !v4Valid("#/$defs/Localization", all[tag])) {
                    s.losses.add([...lzPath, "locales", tag], "dropped", RULE_13_3);
                    delete all[tag];
                }
            }
            return all;
        });
        if (Object.keys(lz).length === 0)
            delete ext.localizations;
    }
    const assetInfo = take(ext, "asset_info");
    if (assetInfo !== undefined)
        moveAssetInfo(s, assetInfo);
    const narration = take(ext, "narration");
    move("narration", narration, isObject(narration), [...EXT, "narration"], () => readNulls(narration, NARRATION));
    const userPov = take(ext, "user_pov");
    move("user_pov", userPov, isObject(userPov), [...EXT, "user_pov"], () => userPovOf(s, userPov));
    const depthPrompt = take(ext, "depth_prompt");
    move("depth_prompt", depthPrompt, isObject(depthPrompt), [...EXT, "depth_prompt"], () => depthPromptOf(s, depthPrompt));
    const rating = take(ext, "rating");
    move("rating", rating, typeof rating === "string" && RATINGS.has(rating), [...EXT, "rating"]);
    const license = take(ext, "license");
    move("license", license, isObject(license), [...EXT, "license"], () => readNulls(license, LICENSE));
    const talk = take(ext, "talkativeness");
    const n = typeof talk === "number" ? talk
        : typeof talk === "string" && NUMBER_TEXT.test(talk.trim()) ? Number(talk.trim()) : NaN;
    move("talkativeness", talk, Number.isFinite(n), [...EXT, "talkativeness"], () => Math.min(1, Math.max(0, n)));
    fillRequired(s.data);
}
const RATINGS = new Set(["general", "mature", "adult"]);
/** `user_pov`, read as V4 reads it: `genders` that is not an array is read as absent, and reported dropped. */
function userPovOf(s, v) {
    const up = readNulls(v, USER_POV);
    if (hasKey(up, "genders") && !Array.isArray(up.genders)) {
        s.losses.add([...EXT, "user_pov", "genders"], "dropped", RULE_13_3);
        delete up.genders;
    }
    return up;
}
/**
 * §13.3: "`depth_prompt`; a `depth` that is not a whole number is rounded down, and then a negative one becomes 0."
 * Version 3.1 read a `depth` that is not a whole number as its default, so rounding it down is reported changed.
 */
function depthPromptOf(s, v) {
    const dp = readNulls(v, DEPTH_PROMPT);
    if (typeof dp.depth === "number") {
        if (!Number.isInteger(dp.depth)) {
            s.losses.add([...EXT, "depth_prompt", "depth"], "changed", RULE_13_3);
            dp.depth = Math.floor(dp.depth);
        }
        if (dp.depth < 0)
            dp.depth = 0;
    }
    else if (hasKey(dp, "depth")) {
        s.losses.add([...EXT, "depth_prompt", "depth"], "dropped", RULE_13_3); // not a number: read as absent (§2.3)
        delete dp.depth;
    }
    if (!hasKey(dp, "prompt"))
        dp.prompt = "";
    return dp;
}
const RISU_KEY = Symbol("x-risu-asset or inline");
/** A map keyed on one value of any type: a string through a `NameMap`, any other value as a `Map` compares it. */
class AnyMap {
    strings = new NameMap();
    others = new Map();
    get(k) { return typeof k === "string" ? this.strings.get(k) : this.others.get(k); }
    set(k, v) {
        if (typeof k === "string")
            this.strings.set(k, v);
        else
            this.others.set(k, v);
    }
}
/** The first asset of each `name` and `type`, with its index in the input: the one an `asset_info` item describes. */
class FirstAssets {
    types = new AnyMap();
    // Compared, not looked up in a `Set` of the two: a lookup of a long string costs as a `Map` key does (src/names.ts).
    static key(type) { return type === "x-risu-asset" || type === "inline" ? RISU_KEY : type; }
    add(name, type, value) {
        const t = FirstAssets.key(type);
        let names = this.types.get(t);
        if (names === undefined)
            this.types.set(t, (names = new AnyMap()));
        if (names.get(name) === undefined)
            names.set(name, value);
    }
    get(name, type) { return this.types.get(FirstAssets.key(type))?.get(name); }
}
/**
 * §13.3: "`asset_info` | `lang` and `variant_of` on the asset with that `type` and `name`." An item that names
 * `x-risu-asset` describes that asset whichever of the two types it has (§13.2 step 5). An item that matches no
 * asset is reported dropped. A `lang` or `variant_of` the asset has already, and that differs, is reported dropped
 * where the input has it, as `setMoved` reports a `data` field a 3.1 key replaces (CHOICES.md, "A 3.1 key over a V3
 * field"; RESULT.audit7 V4): on the asset, at its index in the input, or on the earlier item that gave it.
 */
function moveAssetInfo(s, info) {
    const path = [...EXT, "asset_info"];
    if (!Array.isArray(info)) {
        s.losses.add(path, "dropped", RULE_13_3);
        return;
    }
    const assets = Array.isArray(s.data.assets) ? s.data.assets : [];
    // The first asset of each name and type, found once: `===` on the name, `FirstAssets.key` on the type (x-risu-asset and
    // inline are one), so each item costs a lookup, not a scan of the assets (RESULT.audit5 F4). A Map's keys compare
    // as `===` does for every value a name or type can hold here (no NaN reaches this step); a name or a type that is
    // a string is looked up through a `NameMap`, since V8 hashes a long string by its length (src/names.ts): 4,000
    // assets and items with names of 16,400 characters took 10 s in a `Map`.
    const firsts = new FirstAssets();
    // An asset's index in the input, which counts the `null` items step 2 dropped (as `dropRefused` finds it).
    const index = Array.isArray(s.inputAssets) ? s.inputAssets.flatMap((x, n) => (x === null ? [] : [n])) : [];
    const aligned = index.length === assets.length;
    assets.forEach((a, j) => {
        if (isObject(a))
            firsts.add(a.name, a.type, [a, aligned ? index[j] : j]);
    });
    // Where the value an asset's field holds came from, once an item has set it: that item's own field.
    const from = new Map();
    const set = (asset, n, field, value, at) => {
        let given = from.get(asset);
        if (given === undefined)
            from.set(asset, (given = {}));
        if (hasKey(asset, field) && !deepEqual(asset[field], value)) {
            s.losses.add(given[field] ?? ["data", "assets", n, field], "dropped", RULE_13_3);
        }
        asset[field] = value;
        given[field] = at;
    };
    info.forEach((raw, i) => {
        if (raw === null)
            return;
        const item = isObject(raw) ? readNulls(raw, obj(fieldsOf("type name lang variant_of"))) : undefined;
        const hit = item && firsts.get(item.name, item.type);
        if (!item || !hit) {
            s.losses.add([...path, i], "dropped", RULE_13_3);
            return;
        }
        const [asset, n] = hit;
        // A `lang` that is no language tag is reported here, where the input has it: moved to the asset, the end of the
        // conversion dropped it there and reported `/data/assets/N/lang`, which the input doesn't have (RESULT.audit6 L5).
        if (typeof item.lang === "string") {
            if (v4Valid("#/$defs/LanguageTag", item.lang))
                set(asset, n, "lang", item.lang, [...path, i, "lang"]);
            else
                s.losses.add([...path, i, "lang"], "dropped", RULE_13_3);
        }
        if (typeof item.variant_of === "string")
            set(asset, n, "variant_of", item.variant_of, [...path, i, "variant_of"]);
    });
}
const tagSet = (tags) => new Set(Array.isArray(tags) ? tags.filter((t) => typeof t === "string").map(t => t.toLowerCase()) : []);
/**
 * §13.3: "**The `nsfw` tag** (any letter case). A card with this tag gets `rating: "adult"`, whatever
 * `extensions.rating` said. The tag stays a tag." A rating it raises is reported changed.
 */
export function step13_3_nsfwTag(s) {
    if (!tagSet(s.data.tags).has("nsfw"))
        return;
    if (s.data.rating !== undefined && s.data.rating !== "adult") {
        s.losses.add(s.movedFrom.get("rating") ?? [...DATA, "rating"], "changed", RULE_13_3);
    }
    s.data.rating = "adult";
}
const POV = { "female pov": "female", "male pov": "male" };
/**
 * §13.3: "**The tags `male pov`, `female pov` and `any pov`** (any letter case) stand for `genders` of `male`,
 * `female` and an empty list." Read on a card with `extensions.user_pov` only: the base path doesn't take up the
 * *MAY* for a card without it. `genders` the tags override is reported changed.
 */
export function step13_3_povTags(s) {
    const from = s.movedFrom.get("user_pov");
    const pov = s.data.user_pov;
    if (from === undefined || !isObject(pov))
        return;
    const genders = Array.isArray(pov.genders) ? pov.genders : undefined;
    const given = new Set();
    if (genders?.length === 0)
        given.add("any pov");
    for (const [tag, g] of Object.entries(POV))
        if (genders?.includes(g))
            given.add(tag);
    const tags = tagSet(s.data.tags);
    const onCard = new Set(["female pov", "male pov", "any pov"].filter(t => tags.has(t)));
    // §13.3: "When the card has none of the three tags, they say nothing, and `genders` is used too".
    if (onCard.size === 0)
        return;
    if (given.size === onCard.size && [...given].every(t => onCard.has(t)))
        return;
    const made = onCard.has("any pov") && onCard.size === 1 ? [] : [
        ...(onCard.has("female pov") ? ["female"] : []),
        ...(onCard.has("male pov") ? ["male"] : []),
        ...(genders?.includes("nonbinary") ? ["nonbinary"] : []),
    ];
    if (genders !== undefined && !sameMembers(genders, made))
        s.losses.add([...from, "genders"], "changed", RULE_13_3);
    pov.genders = made;
}
const sameMembers = (a, b) => a.every(x => b.includes(x)) && b.every(x => a.includes(x));
// ---------------------------------------------------------------------------------------------------------------
/** §13.2: "A converter takes the V3 card's `data` and makes these changes, in this order." */
function convertV3(v3, losses) {
    const card = step13_2_1_label(v3, losses);
    const data = isObject(v3.data) ? v3.data : {};
    const inputEntries = isObject(data.character_book) ? data.character_book.entries : undefined;
    const s = { data: card.data, losses, movedFrom: new Map(), inputEntries, inputAssets: data.assets };
    step13_2_2_nullsAndDefaults(s);
    step13_2_3_v31Keys(s);
    step13_2_4_creatorNotesMultilingual(s);
    step13_2_5_assets(s);
    step13_2_6_lorebook(s);
    step13_2_7_placeholders(s);
    dropRefused(s.data, ["data"], "CardData", losses, s.inputAssets);
    card.data = s.data;
    return card;
}
/**
 * The end of conversion (packages/CHOICES.md, "Step 3, schema"): V2 and V3 allow keys of their own in `data`, an
 * asset and the lorebook, and where such a key has a V4 name it is kept as it is. Each one V4's schema refuses is
 * dropped and reported, as a value of the wrong type is (§2.3); an asset whose required field is refused is dropped
 * whole. The entries are checked in §13.4 (lorebook.ts). So the output is a valid V4 card. `inputAssets` is the
 * card's `assets` as the input has them: an asset is reported at its index there, which counts the `null` items that
 * step 2 dropped, as an entry is (RESULT.audit6 L5).
 */
function dropRefused(data, at, def, losses, inputAssets) {
    const report = (p) => losses.add(p, "dropped", "§2.3");
    // A lorebook of the wrong type, and a lorebook's `entries` or `extensions` of the wrong type, are read as absent:
    // the book is dropped, and the required two get their defaults (RESULT.audit5 L9).
    if (def === "Lorebook") {
        if (!Array.isArray(data.entries)) {
            data.entries = [];
            report([...at, "entries"]);
        }
        if (!isObject(data.extensions)) {
            data.extensions = {};
            report([...at, "extensions"]);
        }
        dropRefusedFields(data, def, at, report, ["entries"]);
        // V4 gives a lorebook no `assets` and no `character_book`: a key of that name is the book's own, and it stays as
        // it is. Read as a card's, it was dropped or filled, and what was filled was reported `dropped` at a pointer the
        // input doesn't have (`/data/character_book/entries` for a `lorebook_v3` file with `character_book: {}`).
        return;
    }
    if (hasKey(data, "character_book") && !isObject(data.character_book)) {
        delete data.character_book;
        report([...at, "character_book"]);
    }
    dropRefusedFields(data, def, at, report, ["assets", "character_book", "entries"]);
    // An `assets` that isn't a list, and an item of it that isn't an object, are of the wrong type (RESULT.kimi C3).
    if ("assets" in data && !Array.isArray(data.assets)) {
        delete data.assets;
        report([...at, "assets"]);
    }
    if (Array.isArray(data.assets)) {
        const index = Array.isArray(inputAssets) ? inputAssets.flatMap((x, n) => (x === null ? [] : [n])) : [];
        const aligned = Array.isArray(inputAssets) && index.length === data.assets.length;
        data.assets = data.assets.filter((a, j) => {
            const i = aligned ? index[j] : j;
            if (!isObject(a)) {
                report([...at, "assets", i]);
                return false;
            }
            if (v4Valid("#/$defs/Asset", a))
                return true;
            const keep = dropRefusedFields(a, "Asset", [...at, "assets", i], report) && v4Valid("#/$defs/Asset", a);
            if (!keep)
                report([...at, "assets", i]);
            return keep;
        });
    }
    if (isObject(data.character_book))
        dropRefused(data.character_book, [...at, "character_book"], "Lorebook", losses);
}
/**
 * End of §13.4: "A lorebook file labelled `lorebook_v3` is converted the same way: its `data` is converted as a
 * card's `character_book` is, `spec` becomes `lorebook_v4`, and `spec_version` `"4.0"` is added (§8)."
 */
function convertLorebookFile(file, losses) {
    for (const k of Object.keys(file)) {
        if (k !== "spec" && k !== "spec_version" && k !== "data")
            losses.add([k], "dropped", "§13.4");
    }
    wrongData(file, losses);
    const book = readNulls(isObject(file.data) ? clone(file.data) : {}, LOREBOOK);
    fillBook(book);
    const inputEntries = isObject(file.data) ? file.data.entries : undefined;
    if (Array.isArray(book.entries))
        book.entries = convertEntries(book.entries, losses, ["data", "entries"], inputEntries);
    replaceInEntries(book);
    dropRefused(book, ["data"], "Lorebook", losses);
    return { spec: "lorebook_v4", spec_version: "4.0", data: book };
}
/**
 * Converts a V1, V2, V3 or 3.1 card, or a `lorebook_v3` file, to V4 (§13; V1 and V2 through Appendix D first).
 * Any other input is returned unchanged with an empty report. An input nested deeper than `MAX_DEPTH` is returned
 * as it is, with `error` set, and so is one with more than 50,000 lorebook entries or assets (src/v3.ts,
 * `tooManyItems`). Never throws, and doesn't change its input.
 */
export function toV4(input) {
    // Never throws: a value built in code that JSON has no form for (a getter that throws, a revoked Proxy) is refused
    // as a result, as in Python.
    try {
        return toV4Unsafe(input);
    }
    catch (e) {
        return { card: input, losses: [], error: thrownError(e) };
    }
}
function toV4Unsafe(input) {
    // Before anything is built for an item: a card with more entries or assets than a converter takes is refused
    // (CHOICES.md, "Conversion, item limits"; RESULT.audit6 H3).
    const many = tooManyItems(input, ["v1", "v2", "v3", "v3.1", "lorebook_v3"]);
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
    switch (versionOf(card)) {
        case "v1":
        case "v2": {
            const v3 = toV3(card);
            // Appendix D refused the card (its report alone was past the budget, RESULT.audit6 H1, or any other error):
            // refused here too, as in Python, not converted from the card it returned unchanged (RESULT.audit6 review R5).
            if (v3.error !== undefined)
                return { card: input, losses: [], error: v3.error };
            losses.addAll(v3.losses);
            return { card: convertV3(v3.card, losses), losses: losses.sorted() };
        }
        case "v3":
        case "v3.1":
            // Before the card is copied: a list of more wrong items than a report holds (v3.ts; RESULT.audit7 P4).
            refuseWrongItems(card, false);
            return { card: convertV3(card, losses), losses: losses.sorted() };
        case "lorebook_v3":
            refuseWrongKeys(card.data, false);
            return { card: convertLorebookFile(card, losses), losses: losses.sorted() };
        default:
            return { card: clone(card), losses: losses.sorted() };
    }
}
