import { Ajv2020 } from "ajv/dist/2020.js";
import { versionOf } from "./detect.js";
import { errorText, nonFinitePaths, tooDeep, TOO_DEEP, TOO_MANY_NON_FINITE } from "./json.js";
import { compareCodePoints, pointerOf } from "./losses.js";
import v1 from "./schemas/v1/card.schema.json" with { type: "json" };
import v2 from "./schemas/v2/card.schema.json" with { type: "json" };
import v3 from "./schemas/v3/card.schema.json" with { type: "json" };
import v3Lorebook from "./schemas/v3/lorebook.schema.json" with { type: "json" };
import v31 from "./schemas/v3.1/card.schema.json" with { type: "json" };
import v4 from "./schemas/v4/card.schema.json" with { type: "json" };
import v4Lorebook from "./schemas/v4/lorebook.schema.json" with { type: "json" };
const BASE = "https://schemas.local/";
const SCHEMAS = {
    "v1/card.schema.json": v1,
    "v2/card.schema.json": v2,
    "v3/card.schema.json": v3,
    "v3/lorebook.schema.json": v3Lorebook,
    "v3.1/card.schema.json": v31,
    "v4/card.schema.json": v4,
    "v4/lorebook.schema.json": v4Lorebook,
};
const PATH = {
    v1: "v1/card.schema.json",
    v2: "v2/card.schema.json",
    v3: "v3/card.schema.json",
    "v3.1": "v3.1/card.schema.json",
    v4: "v4/card.schema.json",
    lorebook_v3: "v3/lorebook.schema.json",
    lorebook_v4: "v4/lorebook.schema.json",
};
/** A language tag longer than this many UTF-16 units is no language tag (CHOICES.md, "Validation, patterns"). */
export const MAX_LANGUAGE_TAG = 255;
const LANGUAGE_TAG = v4.$defs.LanguageTag.pattern;
/**
 * The regular expression Ajv tests a schema `pattern` with. For the language tag's pattern (V4's `LanguageTag`, and
 * the same pattern where the 3.1 schema has it), a text longer than `MAX_LANGUAGE_TAG` doesn't match, and the pattern
 * is not run: V8 recurses once for each subtag of its `(-…)*` group, and a tag of 5.6 MB overflowed its stack, so
 * `validate` said invalid and `toV4` gave an error where Python said valid (RESULT.audit6 M6). The schemas stay as
 * they are. Every check of a tag goes through here: `validate`, `v4Valid`, and through them `toV4`.
 */
const schemaRegExp = Object.assign((pattern, flags) => {
    const re = new RegExp(pattern, flags);
    if (pattern !== LANGUAGE_TAG)
        return re;
    // Ajv keeps one compiled value for each `toString()`: this one must not be taken for the plain expression's.
    return { test: (s) => s.length <= MAX_LANGUAGE_TAG && re.test(s), toString: () => `language tag ${String(re)}` };
}, { code: "schemaRegExp" });
// Two instances: `full` reports every error (allErrors), `fast` stops at the first; a yes or no needs no more
// (RESULT.audit3 B2, B3).
//
// `full` is given each schema with its `$ref`s replaced by what they name (`inlined`). Ajv compiles a `$ref` to a
// schema that holds a `$ref` of its own (V4's `LorebookEntry`, `Asset`, `Script`, `Localization`) as a function, and
// with allErrors joins what each call reports to the errors so far with `concat`, which copies them all: the 19,900
// `{}` entries that fit under `FULL_ERRORS_MAX_VALUES`, a 60 KB card, took 3.5 to 6 s (RESULT.audit7 V1). With
// nothing left to call, every error is pushed onto one list, the cost is the number of errors, and the errors and
// their order are the same.
const ANNOTATIONS = new Set(["description", "title", "$comment"]);
/** The schema at `path` with each `$ref` replaced by a copy of what it names, and so on down; without its `$defs`. */
export function inlined(path) {
    const at = (file, pointer) => {
        let node = SCHEMAS[file];
        for (const token of pointer.split("/").slice(1)) {
            const key = token.replace(/~1/g, "/").replace(/~0/g, "~");
            if (typeof node !== "object" || node === null || !Object.hasOwn(node, key))
                throw new Error(`no schema at ${file}#${pointer}`);
            node = node[key];
        }
        if (node === undefined)
            throw new Error(`no schema at ${file}#${pointer}`);
        return node;
    };
    const open = new Set();
    const copy = (node, file, top) => {
        if (Array.isArray(node))
            return node.map(x => copy(x, file, false));
        if (typeof node !== "object" || node === null)
            return node;
        const o = node;
        if (typeof o.$ref === "string") {
            // Beside a `$ref` the schemas hold notes only; a keyword there would need an `allOf`, and a change of order.
            for (const k of Object.keys(o))
                if (k !== "$ref" && !ANNOTATIONS.has(k))
                    throw new Error(`a keyword beside $ref in ${file}: ${k}`);
            const url = new URL(o.$ref, BASE + file);
            const target = url.href.slice(BASE.length, url.href.length - url.hash.length);
            const pointer = decodeURIComponent(url.hash.slice(1));
            const key = target + "#" + pointer;
            if (!url.href.startsWith(BASE) || open.has(key))
                throw new Error(`a $ref that can't be inlined in ${file}: ${o.$ref}`);
            open.add(key);
            const out = copy(at(target, pointer), target, pointer === "");
            open.delete(key);
            return out;
        }
        const out = {};
        // `$defs` is a keyword only at the top of a schema: a field named `$defs` under `properties` is kept.
        for (const k of Object.keys(o))
            if (!(top && (k === "$defs" || k === "$id" || k === "$schema")))
                out[k] = copy(o[k], file, false);
        return out;
    };
    return copy(SCHEMAS[path], path, true);
}
const instances = {};
const compiled = new Map();
function instance(kind) {
    let a = instances[kind];
    if (!a) {
        // Built whole before it is kept: adding a schema compiles it, and a compile that fails must not leave a
        // half-built instance for the next call. `logger: false`: Ajv would print the failing code to the console.
        const built = new Ajv2020({ strict: false, allErrors: kind === "full", logger: false, code: { regExp: schemaRegExp } });
        for (const [p, schema] of Object.entries(SCHEMAS))
            built.addSchema(kind === "full" ? inlined(p) : schema, BASE + p);
        a = instances[kind] = built;
    }
    return a;
}
function validatorFor(ref, kind = "full") {
    const key = kind + " " + ref;
    let fn = compiled.get(key);
    if (fn)
        return fn;
    const a = instance(kind);
    try {
        fn = a.getSchema(BASE + ref);
    }
    catch (e) {
        // A schema that doesn't compile (no code generation under a CSP or --disallow-code-generation-from-strings)
        // leaves the instance half built: it is dropped, so the next call starts again.
        delete instances[kind];
        for (const k of [...compiled.keys()])
            if (k.startsWith(kind + " "))
                compiled.delete(k);
        throw e;
    }
    if (!fn)
        throw new Error("schema not registered: " + ref);
    compiled.set(key, fn);
    return fn;
}
/** Errors are collected in full only for a card of at most this many values; past it, the first one is reported. */
const FULL_ERRORS_MAX_VALUES = 20_000;
/**
 * The V4 lists with `uniqueItems`: `user_pov.genders` (3 distinct values) and a script's `targets` (5). One of more
 * than this many items gets the short list of errors: it is invalid by its length, and the check that its items are
 * distinct costs their count squared. Up to here that cost is small, so a card with a 4-item `genders` still gets
 * every error (RESULT.audit6 L9). Not 1,000: Ajv compares each pair of items with a deep equality, about 2.5 µs a
 * pair for objects whose keys differ, so one list of 1,000 `{"0":0}, {"1":0}, …` took 1.3 s, and the nine that fit
 * under `FULL_ERRORS_MAX_VALUES` (an 89 KB card) 11.5 s. Lists of 100 take a quarter of a second in all.
 */
const LONG_UNIQUE_LIST_ITEMS = 100;
const LONG_UNIQUE_LIST = "more errors are not listed: this list holds more items than it has distinct values";
function longUniqueList(card) {
    const data = isPlainObject(card) ? card.data : undefined;
    if (!isPlainObject(data))
        return null;
    const pov = data.user_pov;
    if (isPlainObject(pov) && Array.isArray(pov.genders) && pov.genders.length > LONG_UNIQUE_LIST_ITEMS)
        return "/data/user_pov/genders";
    if (Array.isArray(data.scripts)) {
        for (let i = 0; i < data.scripts.length; i++) {
            const s = data.scripts[i];
            if (isPlainObject(s) && Array.isArray(s.targets) && s.targets.length > LONG_UNIQUE_LIST_ITEMS)
                return `/data/scripts/${i}/targets`;
        }
    }
    return null;
}
const isPlainObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
/** At most this many characters of pointers and messages are listed (CHOICES.md, "Validation errors"). */
const FULL_ERRORS_MAX_CHARS = 1_000_000;
const MORE_ERRORS_TEXT = `more errors are not listed: their text passes ${FULL_ERRORS_MAX_CHARS} characters`;
const TOO_LONG_POINTER = `an error at a pointer longer than ${FULL_ERRORS_MAX_CHARS} characters`;
/** Whether a value holds more than `max` objects, arrays and scalars in all. Iterative; stops at `max`. */
function moreValuesThan(v, max) {
    let n = 0;
    const stack = [v];
    while (stack.length > 0) {
        const x = stack.pop();
        if (++n > max)
            return true;
        if (Array.isArray(x))
            for (const y of x)
                stack.push(y);
        else if (typeof x === "object" && x !== null)
            for (const k of Object.keys(x))
                stack.push(x[k]);
    }
    return false;
}
/**
 * Whether a value is valid against one part of the V4 card schema, named by a JSON pointer into it (such as
 * `#/$defs/CardData/properties/user_pov`). `toV4` drops what would make its output invalid (CHOICES.md, "Step 3,
 * schema"). A pointer the schema doesn't have throws: that is a bug here, not bad input.
 */
export function v4Valid(pointer, value) {
    return validatorFor(PATH.v4 + pointer, "fast")(value) === true;
}
/**
 * Whether a value is valid against one part of the V3 card schema, named by a JSON pointer into it. `toV3` checks by
 * hand (src/v3.ts); the tests hold those checks to this.
 */
export function v3Valid(pointer, value) {
    return validatorFor(PATH.v3 + pointer, "fast")(value) === true;
}
/** The fields one V4 definition (`CardData`, `Asset`, `Lorebook`, `LorebookEntry`) names, and those it requires. */
export function v4Fields(def) {
    const d = v4.$defs[def];
    if (!d)
        throw new Error("no such V4 definition: " + def);
    return { fields: Object.keys(d.properties ?? {}), required: new Set(d.required ?? []) };
}
/**
 * Drops from an object each field of a V4 definition whose value that definition refuses, and reports it `dropped`
 * at `at` and the field (packages/CHOICES.md, "Step 3, schema"). Returns false when a required field is refused: the
 * caller drops the whole object. `skip` names fields the caller checks itself.
 */
export function dropRefusedFields(o, def, at, report, skip = []) {
    const { fields, required } = v4Fields(def);
    let ok = true;
    for (const f of fields) {
        if (!Object.hasOwn(o, f) || skip.includes(f) || v4Valid(`#/$defs/${def}/properties/${f}`, o[f]))
            continue;
        if (required.has(f)) {
            ok = false;
            continue;
        }
        delete o[f];
        report([...at, f]);
    }
    return ok;
}
const unknown = { valid: false, errors: [{ pointer: "", message: "unknown card version" }] };
/**
 * Validates a card against its version's schema (the version comes from `versionOf` when not given). A card nested
 * deeper than `MAX_DEPTH` is invalid, with the one error "nested deeper than 1000 levels" at pointer "". Never throws.
 */
/** The message for a number that isn't finite (packages/CHOICES.md, "Validation, numbers"). */
export const NON_FINITE = "a number that is not finite: JSON has none";
/** Code point order, as Python sorts strings (UTF-16 order differs for characters past U+FFFF). */
/** The pointers of the numbers in a value that aren't finite (NaN, ±Infinity), in code point order. */
function nonFinite(value) {
    const paths = nonFinitePaths(value);
    return paths === null ? null : paths.map(pointerOf).sort(compareCodePoints);
}
export function validate(card, version) {
    try {
        if (tooDeep(card))
            return { valid: false, errors: [{ pointer: "", message: TOO_DEEP }] };
        // No schema type tells a finite number from NaN or Infinity, and a writer can't write either (CHOICES.md).
        const bad = nonFinite(card);
        if (bad === null)
            return { valid: false, errors: [{ pointer: "", message: TOO_MANY_NON_FINITE }] };
        if (bad.length > 0)
            return { valid: false, errors: bad.map(pointer => ({ pointer, message: NON_FINITE })) };
        const v = version ?? versionOf(card);
        const path = v ? PATH[v] : undefined;
        if (!path || !Object.hasOwn(PATH, v))
            return { valid: false, errors: [...unknown.errors] };
        // First a yes or no, which stops at the first error; the errors in full only for a card small enough that
        // collecting them is cheap (CHOICES.md, "Validation errors").
        const fast = validatorFor(path, "fast");
        if (fast(card))
            return { valid: true, errors: [] };
        // A long `uniqueItems` list is invalid by its length, and checking that its object items are distinct costs
        // their count squared: such a card gets the short list (RESULT.audit5 M9; only past 100 items, RESULT.audit6 L9).
        const tooLong = v === "v4" ? longUniqueList(card) : null;
        const fn = tooLong !== null || moreValuesThan(card, FULL_ERRORS_MAX_VALUES) ? fast : validatorFor(path);
        if (fn !== fast)
            fn(card);
        // The errors are listed while their pointers and messages hold at most FULL_ERRORS_MAX_CHARS characters: a long
        // key repeats in the pointer of every error below it (RESULT.audit5 F3).
        const errors = [];
        let chars = 0, cut = false;
        for (const e of fn.errors ?? []) {
            const item = { pointer: e.instancePath, message: e.message ?? "invalid" };
            chars += item.pointer.length + item.message.length;
            if (chars > FULL_ERRORS_MAX_CHARS && errors.length > 0) {
                cut = true;
                break;
            }
            errors.push(item.pointer.length > FULL_ERRORS_MAX_CHARS ? { pointer: "", message: TOO_LONG_POINTER } : item);
        }
        if (fn === fast && tooLong !== null)
            errors.push({ pointer: tooLong, message: LONG_UNIQUE_LIST });
        else if (fn === fast)
            errors.push({ pointer: "", message: `more errors are not listed: the card holds more than ${FULL_ERRORS_MAX_VALUES} values` });
        else if (cut)
            errors.push({ pointer: "", message: MORE_ERRORS_TEXT });
        return { valid: false, errors };
    }
    catch (e) {
        return { valid: false, errors: [{ pointer: "", message: errorText(e, "validation failed") }] };
    }
}
/** `validate(card, v).valid` for a card that is not too deep, with no list of errors made. */
function valid(card, v) {
    if (!Object.hasOwn(PATH, v))
        return false;
    const bad = nonFinitePaths(card);
    if (bad === null || bad.length > 0)
        return false;
    return validatorFor(PATH[v], "fast")(card) === true;
}
/**
 * §3.6, §7.3: a reader accepts a card that is valid, or invalid only because of an asset type `x-risu-asset`
 * (read as `inline`). With `version` the card is checked against that version's schema; without it the version
 * comes from `versionOf`, as in `validate`. A card nested deeper than `MAX_DEPTH` is not accepted. Never throws.
 */
export function accepts(card, version) {
    try {
        if (tooDeep(card))
            return false;
        const v = version ?? versionOf(card);
        if (v === null)
            return false;
        // A yes or no each time, from the validator that stops at the first error: `validate` would list the errors of
        // an invalid card, twice for one with an `x-risu-asset` (RESULT.audit7 V1).
        if (valid(card, v))
            return true;
        if (v !== "v4")
            return false;
        const copy = structuredClone(card);
        let changed = false;
        const fix = (assets) => {
            if (!Array.isArray(assets))
                return;
            for (const a of assets)
                if (a && typeof a === "object" && a.type === "x-risu-asset") {
                    a.type = "inline";
                    changed = true;
                }
        };
        fix(copy.data?.assets);
        fix(copy.assets);
        return changed && valid(copy, "v4");
    }
    catch {
        return false;
    }
}
