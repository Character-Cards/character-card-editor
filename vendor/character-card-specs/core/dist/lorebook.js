/**
 * V4 §13.4: converting lorebook entries. One function per step, applied in order by `convertEntries`.
 *
 * Each step takes the whole list (step 2 needs it) and the loss report. An item of the list that is not an object
 * (and not `null`, which §13.2 step 2 dropped) is left out and reported before the steps (§2.3).
 */
import { formatRun, joinList, parseRun, splitList, trimSpaces } from "./decorators.js";
import { clone, deepEqual, hasKey, isObject, setKey } from "./json.js";
import { refuseLosses } from "./losses.js";
import { dropRefusedFields, v4Valid } from "./validate.js";
const ENTRY_LOCALES = "#/$defs/LorebookEntry/properties/localizations";
const rule = (n) => `§13.4 step ${n}`;
/** The placement decorators of steps 3 and 6. */
const PLACEMENT = new Set(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "end"]);
const line = (name, value = "") => ({ name, value, fallback: 0 });
/** Whether the run has a decorator line (not a fallback line) of this name. */
const firstOf = (run, name) => run.findIndex(d => d.fallback === 0 && d.name === name);
const has = (run, name) => firstOf(run, name) >= 0;
const hasPlacement = (run) => run.some(d => d.fallback === 0 && PLACEMENT.has(d.name));
const absent = (o, k) => !hasKey(o, k) || o[k] === null || o[k] === undefined;
/**
 * Sets up the conversion of a list of entries. `path` is where the list is in the input card. `input` is the list
 * as the input card has it, before §13.2 step 2 dropped its `null` items and those of each entry's `keys`, so that
 * loss pointers point into the input.
 *
 * §2.3 (packages/CHOICES.md, "Non-object items"): an item of the list that is not an object is read as absent. It is
 * left out and reported `dropped` in `losses`, at its index in the input, and nothing is built for it: a record for
 * each such item cost about 500 bytes of heap for an item of 2 (RESULT.audit6 H3). The other entries keep their
 * places (step 2).
 */
export function prepare(entries, path, input, losses) {
    const originals = Array.isArray(input) ? input : entries;
    const index = originals.flatMap((x, i) => (x === null ? [] : [i]));
    const aligned = Array.isArray(input) && index.length === entries.length;
    const works = [];
    entries.forEach((item, j) => {
        const i = aligned ? index[j] : j;
        if (!isObject(item)) {
            losses?.add([...path, i], "dropped", "§2.3");
            return;
        }
        const at = [...path, i];
        const entry = clone(item);
        const orig = aligned ? originals[i] : item;
        const keys = Array.isArray(entry.keys) ? entry.keys : [];
        const origKeys = isObject(orig) && Array.isArray(orig.keys) ? orig.keys : keys;
        const kept = origKeys.flatMap((k, n) => (k === null ? [] : [n]));
        const keyIndex = kept.length === keys.length ? kept : keys.map((_, n) => n);
        const { lines, rest } = parseRun(typeof entry.content === "string" ? entry.content : "");
        works.push({ entry, at, keyIndex, run: lines, rest, tail: [] });
    });
    return works;
}
/**
 * §13.4, "For each entry:" steps 1 to 9, in order. `path` is where the entries list is in the input card, and
 * `input` the list as it is there (see `prepare`). Returns new entries; the arguments are not changed.
 */
export function convertEntries(entries, losses, path, input) {
    const works = prepare(entries, path, input, losses);
    step1Defaults(works, losses);
    step2Ids(works, losses);
    step3Position(works, losses);
    step4RegexPlainKeys(works, losses);
    step5SecondaryKeys(works, losses);
    step6SillyTavern(works, losses);
    step7Localizations(works, losses);
    step8Decorators(works, losses);
    step9EndAndPriority(works, losses);
    return stepSchema(works, losses).map(w => w.entry);
}
/**
 * The end of §13.4 (packages/CHOICES.md, "Step 3, schema"): a field of the entry V4's schema refuses (a key of V3's own
 * with a V4 name, such as `localizations: "x"`) is dropped and reported; an entry whose required field is refused is
 * dropped whole. So each entry is a valid V4 entry.
 */
function stepSchema(works, losses) {
    return works.filter(w => {
        // Most entries are valid: the fields are looked at one by one only for one that isn't.
        if (v4Valid("#/$defs/LorebookEntry", w.entry))
            return true;
        const ok = dropRefusedFields(w.entry, "LorebookEntry", w.at, p => losses.add(p, "dropped", "§2.3"))
            && v4Valid("#/$defs/LorebookEntry", w.entry);
        if (!ok)
            losses.add(w.at, "dropped", "§2.3");
        return ok;
    });
}
const each = (works, f) => {
    for (const w of works)
        f(w.entry, w);
};
/**
 * §13.4 step 1: "**`use_regex`** missing becomes `false`. **`enabled`** missing becomes `true`.
 * **`insertion_order`** missing becomes 0."
 * The entry's other required fields that have a default get it too (§2.3, §13.2 step 2): `keys` `[]`, `content`
 * `""` and `extensions` `{}`. A value of the wrong type is read as absent (§2.3) and takes the same default: `content`
 * (not a string) `""`, `use_regex` (not a boolean) `false`, `enabled` (not a boolean) `true`, `insertion_order` (not a
 * number; a boolean is not one) 0, `keys` (not an array) `[]`. In `keys` only the string items stay. Each value that
 * goes is reported dropped, at its own pointer (a `keys` item at its index in the input).
 */
export function step1Defaults(works, losses) {
    each(works, (e, w) => {
        const fix = (k, ok, make) => {
            if (absent(e, k))
                e[k] = make();
            else if (!ok(e[k])) {
                losses.add([...w.at, k], "dropped", rule(1));
                e[k] = make();
            }
        };
        fix("use_regex", v => typeof v === "boolean", () => false);
        fix("enabled", v => typeof v === "boolean", () => true);
        fix("insertion_order", v => typeof v === "number", () => 0);
        fix("keys", Array.isArray, () => []);
        if (absent(e, "extensions"))
            e.extensions = {};
        fix("content", v => typeof v === "string", () => "");
        const keys = e.keys;
        if (keys.some(k => typeof k !== "string")) {
            // Before a loss is built for any of them: more than a report holds (RESULT.audit7 P4).
            let wrong = 0;
            for (const k of keys)
                if (typeof k !== "string")
                    wrong++;
            refuseLosses(wrong);
            const index = [];
            e.keys = keys.filter((k, n) => {
                if (typeof k === "string") {
                    index.push(w.keyIndex[n] ?? n);
                    return true;
                }
                losses.add([...w.at, "keys", w.keyIndex[n] ?? n], "dropped", rule(1));
                return false;
            });
            w.keyIndex = index;
        }
    });
}
/** An `id` as text, for comparing (§8.2). */
const idText = (id) => (typeof id === "string" ? id : String(id));
/**
 * §13.4 step 2: "**`id`.** An entry without one gets a new one, and so does an entry whose `id` an earlier entry
 * of the book already has: of the entries that share an `id`, the first keeps it."
 * The new `id` is the default the step names: from the entry's place in the list up, the first whole number that
 * no entry keeps (as text) and that hasn't been given already. An `id` that is a number but not a whole one is
 * rounded down (§2.3); one that is neither a string nor a number is read as absent and reported dropped.
 */
export function step2Ids(works, losses) {
    each(works, (e, w) => {
        if (!hasKey(e, "id"))
            return;
        const id = e.id;
        if (typeof id === "number") {
            if (!Number.isInteger(id))
                e.id = Math.floor(id);
            return;
        }
        if (typeof id === "string" && id !== "")
            return; // V4 has no empty id: "" is read as absent, and reported
        if (id !== null && id !== undefined)
            losses.add([...w.at, "id"], "dropped", rule(2));
        delete e.id;
    });
    const kept = new Set();
    const renew = works.map(w => {
        if (!hasKey(w.entry, "id"))
            return true;
        const t = idText(w.entry.id);
        if (kept.has(t))
            return true;
        kept.add(t);
        return false;
    });
    // Places only grow down the list, and every number from an earlier entry's place up to the id it was given was
    // taken then; so a later entry can start from just past that id. The search is linear in all, not quadratic.
    const given = new Set();
    let lastPlace = -Infinity, cursor = -Infinity;
    works.forEach((w, at) => {
        if (!renew[at])
            return;
        const place = w.at[w.at.length - 1]; // the index in the input list (CHOICES.md, "Step 2, place")
        let n = place >= lastPlace ? Math.max(place, cursor) : place;
        while (kept.has(String(n)) || given.has(n))
            n++;
        given.add(n);
        w.entry.id = n;
        lastPlace = place;
        cursor = n + 1;
    });
}
/**
 * §13.4 step 3: "**`position`** is removed."
 * `before_char` and `after_char` add the line `@@position …`, unless the entry has a placement decorator or
 * `extensions.position` is 4. A `position` for which no line is added is reported dropped.
 */
export function step3Position(works, losses) {
    each(works, (e, w) => {
        if (!hasKey(e, "position"))
            return;
        const p = e.position;
        delete e.position;
        if (p === null || p === undefined)
            return;
        const stAtDepth = isObject(e.extensions) && e.extensions.position === 4;
        if ((p === "before_char" || p === "after_char") && !hasPlacement(w.run) && !stAtDepth) {
            w.tail.push(line("position", p));
        }
        else {
            losses.add([...w.at, "position"], "dropped", rule(3));
        }
    });
}
/**
 * The form `/pattern/flags` (§8.3): a slash, a pattern of at least one character, a slash, and ECMAScript flags.
 * The pattern is not checked: a key of this form that is not a valid expression is still a regular expression,
 * one that never matches (§8.3).
 */
const REGEX_FORM = /^\/[\s\S]+\/[dgimsuvy]*$/;
/**
 * §13.4 step 5: "`secondary_keys` is read as an array of strings, or as one string split at commas." Items that
 * are not strings are skipped, keys split from a string are trimmed of spaces, and empty keys are left out. `at` is
 * the key's place in the entry: `secondary_keys/i` in an array, `secondary_keys` for a key split from a string.
 */
function readSecondary(v) {
    if (typeof v === "string") {
        return v.split(",").map(trimSpaces).filter(k => k !== "")
            .map(key => ({ key, at: ["secondary_keys"] }));
    }
    if (!Array.isArray(v))
        return [];
    return v.flatMap((key, i) => (typeof key === "string" && key !== "" ? [{ key, at: ["secondary_keys", i] }] : []));
}
/**
 * §13.4 step 4: "**`use_regex` with plain keys.** When `use_regex` is `true` and any item of `keys`, or of
 * `secondary_keys` (read as step 5 reads it) when `selective` is `true`, is not of the form `/pattern/flags`
 * (§8.3), `use_regex` becomes `false`."
 * Each key of that form is then plain text, and is reported changed. Items of `keys` that are not strings don't
 * count.
 */
export function step4RegexPlainKeys(works, losses) {
    each(works, (e, w) => {
        if (e.use_regex !== true)
            return;
        const keys = (Array.isArray(e.keys) ? e.keys : []).flatMap((k, i) => typeof k === "string" ? [{ key: k, at: ["keys", w.keyIndex[i] ?? i] }] : []);
        const second = e.selective === true ? readSecondary(e.secondary_keys) : [];
        const all = [...keys, ...second];
        if (all.every(k => REGEX_FORM.test(k.key)))
            return;
        e.use_regex = false;
        for (const k of all)
            if (REGEX_FORM.test(k.key))
                losses.add([...w.at, ...k.at], "changed", rule(4));
    });
}
/** §13.4 step 5's table: a `selectiveLogic` that is not 0, 1, 2 or 3 is read as absent, which is 0. */
function selectiveLogic(e) {
    const v = isObject(e.extensions) ? e.extensions.selectiveLogic : undefined;
    return v === 1 || v === 2 || v === 3 ? v : 0;
}
/** Places lines before the run's first decorator line of their name, or at the end of the run when it has none. */
function placeBefore(w, name, lines) {
    // No spread into a call: one line per key can be more lines than a call takes arguments (RESULT.audit5 M2).
    const i = firstOf(w.run, name);
    if (i < 0) {
        for (const l of lines)
            w.tail.push(l);
        return;
    }
    const after = w.run.splice(i);
    for (const l of lines)
        w.run.push(l);
    for (const l of after)
        w.run.push(l);
}
/**
 * §13.4 step 5: "**`secondary_keys` and `selective`** are removed."
 * When `selective` is `true`, the keys are not empty and `use_regex` is not `true`, they become decorator lines
 * chosen by `extensions.selectiveLogic`; otherwise they are dropped and reported. Beside the author's
 * `@@exclude_keys` they join that line; beside the author's `@@exclude_keys_all` they are dropped and reported. A
 * key that holds a line end (CR or LF) is dropped and reported.
 */
export function step5SecondaryKeys(works, losses) {
    each(works, (e, w) => {
        const selective = e.selective;
        const read = readSecondary(e.secondary_keys);
        delete e.selective;
        delete e.secondary_keys;
        if (read.length === 0)
            return;
        const dropped = () => losses.add([...w.at, "secondary_keys"], "dropped", rule(5));
        if (selective !== true || e.use_regex === true) {
            dropped();
            return;
        }
        // A decorator is one line: a key with a line end would end it and start lines of its own (CHOICES.md, "Step 5,
        // line ends"). Such a key is dropped and reported.
        const keys = [];
        for (const k of read) {
            if (/[\r\n]/.test(k.key))
                losses.add([...w.at, ...k.at], "dropped", rule(5));
            else
                keys.push(k.key);
        }
        if (keys.length === 0)
            return;
        switch (selectiveLogic(e)) {
            case 0:
                placeBefore(w, "additional_keys", [line("additional_keys", joinList(keys))]);
                break;
            case 3:
                placeBefore(w, "additional_keys", keys.map(k => line("additional_keys", joinList([k]))));
                break;
            case 2: {
                const i = firstOf(w.run, "exclude_keys");
                if (i < 0)
                    w.tail.push(line("exclude_keys", joinList(keys)));
                else
                    w.run[i] = { ...w.run[i], value: joinList([...splitList(w.run[i].value), ...keys]) };
                break;
            }
            case 1:
                if (has(w.run, "exclude_keys_all"))
                    dropped();
                else
                    w.tail.push(line("exclude_keys_all", joinList(keys)));
                break;
        }
    });
}
const ROLES = ["system", "user", "assistant"];
const isRole = (v) => v === 0 || v === 1 || v === 2;
/** §13.4 step 6, as §13.3 reads `depth_prompt.depth`: rounded down, a negative one 0, a value not a number 4. */
/**
 * A whole number as decimal digits, as §9.1 wants a decorator's number: String(n) writes `1e+21` from 10^21 up, which
 * is no whole number to a V4 reader (RESULT.audit2 A18).
 */
function wholeText(n) {
    return Number.isSafeInteger(n) || Math.abs(n) < 1e21 ? String(n) : BigInt(n).toString();
}
function stDepth(v) {
    return typeof v === "number" ? Math.max(0, Math.floor(v)) : 4;
}
/**
 * §13.4 step 6: "**SillyTavern's settings of an entry.** SillyTavern keeps settings of its own in the entry's
 * `extensions`. Three of them have an exact V4 decorator, and a converter adds it".
 * The settings stay in `extensions`. One that would have added a line, but that the entry's own decorator
 * overrides, is reported kept (fixtures/README.md), as are a placement with no V4 form (`extensions.position` 2, 3,
 * 5, 6 or 7) and the settings Appendix F.1 gives a form for that §13.4 leaves (`delay` above 0,
 * `exclude_recursion` and `prevent_recursion` `true`).
 */
export function step6SillyTavern(works, losses) {
    each(works, (e, w) => {
        const ext = e.extensions;
        if (!isObject(ext))
            return;
        const kept = (k) => losses.add([...w.at, "extensions", k], "kept", rule(6));
        if (ext.position === 4) {
            if (hasPlacement(w.run)) {
                kept("position");
                if (typeof ext.depth === "number")
                    kept("depth");
                if (isRole(ext.role))
                    kept("role");
            }
            else {
                w.tail.push(line("depth", wholeText(stDepth(ext.depth))));
                const role = ext.role === undefined || ext.role === null ? "system" : isRole(ext.role) ? ROLES[ext.role] : undefined;
                if (role !== undefined) {
                    if (!has(w.run, "role"))
                        w.tail.push(line("role", role));
                    else if (isRole(ext.role))
                        kept("role");
                }
            }
        }
        else if ([2, 3, 5, 6, 7].includes(ext.position)) {
            kept("position");
        }
        const p = ext.probability;
        if (ext.useProbability === true && typeof p === "number" && Number.isInteger(p) && p < 100) {
            if (has(w.run, "probability")) {
                kept("probability");
                kept("useProbability");
            }
            else
                w.tail.push(line("probability", String(Math.max(0, p)))); // §13.4 step 6: "or 0 when the number is below 0"
        }
        if (typeof ext.match_whole_words === "boolean") {
            if (has(w.run, "match_full_word") || has(w.run, "match_partial_word"))
                kept("match_whole_words");
            else
                w.tail.push(line(ext.match_whole_words ? "match_full_word" : "match_partial_word"));
        }
        if (typeof ext.delay === "number" && ext.delay > 0)
            kept("delay");
        if (ext.exclude_recursion === true)
            kept("exclude_recursion");
        if (ext.prevent_recursion === true)
            kept("prevent_recursion");
    });
}
/** The fields of an entry's locale (§8). A `null` in one is read as absent (§2.3), as is a `null` key. */
const LOCALE_TEXTS = new Set(["content", "name", "comment", "base_hash"]);
const LOCALE_LISTS = new Set(["keys", "additional_keys"]);
/**
 * §13.4 step 7: "**`extensions.localizations`** of the entry becomes the entry's `localizations`, with
 * `secondary_keys` in a locale renamed `additional_keys`. On an entry whose `extensions.selectiveLogic` is 1, 2 or
 * 3, a locale's `secondary_keys` are dropped instead, and a converter reports them as lost."
 * The moved value is read as a V4 field is (§2.3): `null` fields and keys are left out. A locale's
 * `secondary_keys` are read as step 5 reads them, and follow any `additional_keys` it has. A value of
 * `extensions.localizations` that is not an object is read as absent and reported dropped. An entry that already
 * had `localizations` gets the moved ones, and the old value is reported dropped when it differs.
 */
export function step7Localizations(works, losses) {
    each(works, (e, w) => {
        const ext = e.extensions;
        if (!isObject(ext) || !hasKey(ext, "localizations"))
            return;
        const raw = ext.localizations;
        delete ext.localizations;
        if (raw === null || raw === undefined)
            return;
        const from = [...w.at, "extensions", "localizations"];
        if (!isObject(raw)) {
            losses.add(from, "dropped", rule(7));
            return;
        }
        const strict = [1, 2, 3].includes(ext.selectiveLogic);
        const out = {};
        for (const [tag, locale] of Object.entries(raw)) {
            if (locale === null)
                continue;
            if (!isObject(locale)) {
                losses.add([...from, tag], "dropped", rule(7));
                continue;
            } // V4 has no such locale
            const l = {};
            for (const [k, v] of Object.entries(locale)) {
                if (k === "secondary_keys")
                    continue;
                if (LOCALE_TEXTS.has(k) || LOCALE_LISTS.has(k)) {
                    if (v === null)
                        continue;
                    setKey(l, k, LOCALE_LISTS.has(k) && Array.isArray(v) ? v.filter(x => x !== null).map(clone) : clone(v));
                }
                else
                    setKey(l, k, clone(v));
            }
            if (!absent(locale, "secondary_keys")) {
                const keys = readSecondary(locale.secondary_keys).map(k => k.key);
                if (strict) {
                    if (keys.length > 0)
                        losses.add([...from, tag, "secondary_keys"], "dropped", rule(7));
                }
                else {
                    l.additional_keys = [...(Array.isArray(l.additional_keys) ? l.additional_keys : []), ...keys];
                }
            }
            // A locale V4 refuses (its tag, or text such as content that starts with `@@`) is dropped and reported
            // (CHOICES.md, "Step 3, schema").
            if (!v4Valid(ENTRY_LOCALES, { [tag]: l })) {
                losses.add([...from, tag], "dropped", rule(7));
                continue;
            }
            setKey(out, tag, l);
        }
        if (hasKey(e, "localizations") && !deepEqual(e.localizations, out)) {
            losses.add([...w.at, "localizations"], "dropped", rule(7));
        }
        e.localizations = out;
    });
}
/**
 * §13.4 step 8: "**Decorators.** V3 doesn't say where in `content` a decorator may stand. A converter takes as
 * decorators the lines starting with `@@` before the first other line that isn't empty, and writes them as one run
 * at the start (§9.1)."
 * `prepare` takes the run, since steps 3, 5 and 6 read it; this step writes it, with the lines they added at its
 * end. Content with no decorators and no added lines is left as it is.
 */
export function step8Decorators(works, _losses) {
    each(works, (e, w) => {
        if (w.run.length === 0 && w.tail.length === 0)
            return;
        w.run = [...w.run, ...w.tail];
        w.tail = [];
        e.content = formatRun(w.run, w.rest);
    });
}
/** Removes the line at `i`, with the fallback lines that follow it (§9.2). */
function removeLine(run, i) {
    let n = 1;
    while (i + n < run.length && run[i + n].fallback > 0)
        n++;
    run.splice(i, n);
}
/**
 * Removes every line of this name (not a fallback line), each with the fallback lines that follow it (§9.2), in one
 * pass: removing them one at a time is quadratic in the number of lines.
 */
function removeAll(run, name) {
    let kept = 0, removing = false;
    for (const d of run) {
        if (d.fallback === 0)
            removing = d.name === name;
        if (!removing)
            run[kept++] = d;
    }
    run.length = kept;
}
const WHOLE = /^-?\d+$/;
/**
 * §13.4 step 9: "**Two decorators that V4 has another form for.** `@@end` becomes `@@depth 0`."
 * Beside a `@@depth`, the later of the two decides. `@@priority N` is removed, and N becomes `priority`; a
 * `priority` field it replaces is reported dropped when it differs. Only the first line of each name counts (§9.1):
 * later `@@end` and `@@priority` lines are removed too, with their fallbacks. A fallback `@@@end` becomes
 * `@@@depth 0`. A `@@priority` whose value is not a whole number, or is too long to be a finite double, is left as
 * it is.
 */
export function step9EndAndPriority(works, losses) {
    each(works, (e, w) => {
        const run = w.run;
        let changed = false;
        const end = firstOf(run, "end");
        if (end >= 0) {
            changed = true;
            const depth = firstOf(run, "depth");
            if (depth < 0)
                run[end] = line("depth", "0");
            else {
                if (end > depth)
                    run[depth] = { ...run[depth], value: "0" };
                removeLine(run, end);
            }
            removeAll(run, "end");
        }
        for (let i = 0; i < run.length; i++) {
            const d = run[i];
            if (d.fallback > 0 && d.name === "end") {
                run[i] = { name: "depth", value: "0", fallback: d.fallback };
                changed = true;
            }
        }
        const pri = firstOf(run, "priority");
        const value = pri >= 0 ? trimSpaces(run[pri].value) : "";
        // A value too long for a double (Infinity) is no number a card can hold, so it is left as it is too.
        if (pri >= 0 && WHOLE.test(value) && Number.isFinite(Number(value))) {
            changed = true;
            const n = Number(value);
            if (!absent(e, "priority") && !deepEqual(e.priority, n))
                losses.add([...w.at, "priority"], "dropped", rule(9));
            e.priority = n;
            removeAll(run, "priority");
        }
        if (changed)
            e.content = formatRun(run, w.rest);
    });
}
