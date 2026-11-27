import { parseInput, present, warningsOf } from "./input.js";
import { clone, deepEqual, finiteCopy, hasKey, isObject, setKey, tooDeep, TOO_MANY_NON_FINITE } from "./json.js";
import { Losses, TooManyLossesError, TOO_MANY_LOSSES } from "./losses.js";
import { isAgnaiCharacter, refusal, tooDeepRefusal, truthy, TOO_MANY_ENTRIES, MAX_ENTRIES } from "./shared.js";
const ERROR = "not an Agnai character";
const NOT_LOADED = "[Character not fully loaded]";
const READ = new Set([
    "kind", "name", "persona", "greeting", "scenario", "sampleChat", "description", "systemPrompt",
    "postHistoryInstructions", "creator", "characterVersion", "alternateGreetings", "tags", "characterBook",
    "extensions", "insert", "voice", "appearance", "json", "sprite",
]);
const BOOKKEEPING = new Set(["_id", "userId", "createdAt", "updatedAt", "deletedAt", "avatar", "folder", "favorite"]);
const BOOK_READ = new Set(["name", "description", "entries", "extensions", "scanDepth", "tokenBudget", "recursiveScanning"]);
const BOOK_BOOKKEEPING = new Set(["kind", "_id", "userId"]);
const ENTRY_READ = new Set([
    "keywords", "entry", "weight", "enabled", "name", "comment", "priority", "id", "selective", "constant",
    "secondaryKeys", "position",
]);
const quote = (s) => `"${s}"`;
/** Step 3: the persona made into text, following `formatCharacter`. */
function personaText(name, p) {
    if (!isObject(p) || !truthy(p.kind))
        return NOT_LOADED;
    const attrs = isObject(p.attributes) ? p.attributes : {};
    const entries = Object.keys(attrs).map(k => {
        const v = attrs[k];
        return [k, Array.isArray(v) ? v.filter((x) => typeof x === "string") : []];
    });
    switch (p.kind) {
        case "wpp": {
            const lines = entries.map(([k, vs]) => `${k}(${vs.map(quote).join(" + ")})`);
            return [`[character(${quote(name)}) {`, lines.join("\n"), "}]"].join("\n");
        }
        case "sbf": {
            const items = entries.map(([k, vs]) => `${k}: ${vs.map(quote).join(", ")}`);
            return `[ character: ${quote(name)}; ${items.join("; ")} ]`;
        }
        case "boostyle":
            return [name, ...entries.flatMap(([, vs]) => vs)].join(" + ");
        case "attributes":
            return `Name: ${name}\n` + entries.map(([k, vs]) => `${k}: ${vs.join(", ")}`).join("\n");
        case "text": {
            const t = attrs.text;
            return Array.isArray(t) && typeof t[0] === "string" ? t[0] : "";
        }
        default:
            return "";
    }
}
/**
 * Reads an Agnai character export (its own JSON form) into a V3 card (references/app-readers.md, "Agnai character").
 * Never throws.
 */
export function readAgnai(input) {
    const parsed = parseInput(input);
    try {
        if (parsed.kind !== "value")
            return refusal(parsed, ERROR);
        const raw = parsed.value;
        if (!isObject(raw) || !isAgnaiCharacter(raw))
            return refusal(parsed, ERROR);
        const rawBook = raw.characterBook;
        if (isObject(rawBook) && Array.isArray(rawBook.entries) && rawBook.entries.length > MAX_ENTRIES)
            return refusal(parsed, TOO_MANY_ENTRIES);
        const losses = new Losses();
        const drop = (n, ...at) => losses.add(at, "dropped", `AGNAI step ${n}`);
        // A number that isn't finite is read as absent, as `null` is, and reported (CHOICES.md, "Conversion, numbers").
        const fin = finiteCopy(raw);
        if (fin === null)
            return refusal(parsed, TOO_MANY_NON_FINITE);
        const { value: c, at: nonFinite } = fin;
        for (const p of nonFinite)
            drop(1, ...p);
        const str = (field, step) => {
            const v = c[field];
            if (typeof v === "string")
                return v;
            if (present(v))
                drop(step, field);
            return "";
        };
        // Step 2.
        const name = str("name", 2);
        // Step 3.
        const description = personaText(name, c.persona);
        // Steps 4 and 5.
        const first_mes = str("greeting", 4), scenario = str("scenario", 4), mes_example = str("sampleChat", 4);
        const creator_notes = str("description", 5), system_prompt = str("systemPrompt", 5);
        const post_history_instructions = str("postHistoryInstructions", 5), creator = str("creator", 5);
        const character_version = str("characterVersion", 5);
        // Step 6.
        const strings = (field) => {
            const v = c[field];
            if (Array.isArray(v)) {
                const out = [];
                v.forEach((x, i) => { if (typeof x === "string")
                    out.push(x);
                else if (present(x))
                    drop(6, field, i); });
                return out;
            }
            if (present(v))
                drop(6, field);
            return [];
        };
        const alternate_greetings = strings("alternateGreetings"), tags = strings("tags");
        // Steps 7 and 8.
        const data = {
            name, description, personality: "", scenario, first_mes, mes_example, creator_notes, system_prompt,
            post_history_instructions, alternate_greetings, tags, creator, character_version,
        };
        const b = c.characterBook;
        if (truthy(b)) {
            if (isObject(b))
                data.character_book = book(b, losses);
            else
                drop(7, "characterBook");
        }
        // Step 9.
        const ext = isObject(c.extensions) ? clone(c.extensions) : {};
        if (!isObject(c.extensions) && present(c.extensions))
            drop(9, "extensions");
        const own = (k) => ({ had: hasKey(ext, k), old: ext[k] });
        const ownDepth = own("depth_prompt"), ownAgnai = own("agnai");
        if (hasKey(c, "insert"))
            setKey(ext, "depth_prompt", clone(c.insert));
        else
            delete ext.depth_prompt;
        const agnai = {};
        for (const k of ["voice", "persona", "appearance", "json", "sprite"])
            if (hasKey(c, k))
                setKey(agnai, k, clone(c[k]));
        ext.agnai = agnai;
        if (ownDepth.had && !(hasKey(ext, "depth_prompt") && deepEqual(ownDepth.old, ext.depth_prompt)))
            drop(9, "extensions", "depth_prompt");
        if (ownAgnai.had && !deepEqual(ownAgnai.old, agnai))
            drop(9, "extensions", "agnai");
        data.extensions = ext;
        // Steps 10 and 11: the V2 card, then Appendix D's V3 card.
        data.group_only_greetings = [];
        // Step 12.
        for (const k of Object.keys(c)) {
            if (!READ.has(k) && !BOOKKEEPING.has(k) && present(c[k]))
                drop(12, k);
        }
        const card = {
            spec: "chara_card_v3", spec_version: "3.0", data,
            name, first_mes, scenario, description, personality: "", mes_example,
        };
        // Values are copied a level or more below where they were, so the output can be too deep (Convention 9).
        if (tooDeep(card))
            return tooDeepRefusal(input);
        return { card: card, losses: losses.sorted(), ...warningsOf(parsed) };
    }
    catch (e) {
        // A loss report past its budget refuses the input with its own error (RESULT.audit6 H1).
        return refusal(parsed, e instanceof TooManyLossesError ? TOO_MANY_LOSSES : ERROR);
    }
}
function book(m, losses) {
    const drop = (n, ...at) => losses.add(["characterBook", ...at], "dropped", `AGNAI step ${n}`);
    const out = {};
    const typed = (field, type, to) => {
        const v = m[field];
        if (typeof v === type)
            out[to] = v;
        else if (present(v))
            drop(7, field);
    };
    typed("name", "string", "name");
    typed("description", "string", "description");
    if (Array.isArray(m.entries))
        out.entries = entries(m.entries, losses);
    else {
        out.entries = [];
        if (present(m.entries))
            drop(7, "entries");
    }
    if (isObject(m.extensions))
        out.extensions = clone(m.extensions);
    else {
        out.extensions = {};
        if (present(m.extensions))
            drop(7, "extensions");
    }
    typed("scanDepth", "number", "scan_depth");
    typed("tokenBudget", "number", "token_budget");
    typed("recursiveScanning", "boolean", "recursive_scanning");
    for (const k of Object.keys(m)) {
        if (!BOOK_READ.has(k) && !BOOK_BOOKKEEPING.has(k) && present(m[k]))
            drop(7, k);
    }
    return out;
}
function entries(list, losses) {
    const out = [];
    list.forEach((I, i) => {
        if (I === null || I === undefined)
            return;
        const drop = (...at) => losses.add(["characterBook", "entries", i, ...at], "dropped", "AGNAI step 8");
        if (!isObject(I)) {
            drop();
            return;
        }
        const strs = (field) => {
            const v = I[field];
            if (!Array.isArray(v)) {
                if (present(v))
                    drop(field);
                return undefined;
            }
            const r = [];
            v.forEach((x, j) => { if (typeof x === "string")
                r.push(x);
            else if (present(x))
                drop(field, j); });
            return r;
        };
        const e = {};
        e.keys = strs("keywords") ?? [];
        if (typeof I.entry === "string")
            e.content = I.entry;
        else {
            e.content = "";
            if (present(I.entry))
                drop("entry");
        }
        e.extensions = {};
        if (typeof I.enabled === "boolean")
            e.enabled = I.enabled;
        else {
            e.enabled = true;
            if (present(I.enabled))
                drop("enabled");
        }
        if (typeof I.weight === "number")
            e.insertion_order = I.weight;
        else {
            e.insertion_order = 0;
            if (present(I.weight))
                drop("weight");
        }
        e.use_regex = false;
        const opt = (field, to, ok) => {
            const v = I[field];
            if (ok(v))
                e[to] = v;
            else if (present(v))
                drop(field);
        };
        opt("name", "name", v => typeof v === "string");
        opt("comment", "comment", v => typeof v === "string");
        opt("priority", "priority", v => typeof v === "number");
        opt("id", "id", v => typeof v === "number" || typeof v === "string");
        opt("selective", "selective", v => typeof v === "boolean");
        opt("constant", "constant", v => typeof v === "boolean");
        const sec = strs("secondaryKeys");
        if (sec !== undefined)
            e.secondary_keys = sec;
        opt("position", "position", v => v === "before_char" || v === "after_char");
        for (const k of Object.keys(I))
            if (!ENTRY_READ.has(k) && present(I[k]))
                drop(k);
        out.push(e);
    });
    return out;
}
