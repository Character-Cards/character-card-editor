import { DEFAULT_MAX_CARD_BYTES } from "character-card-specs";
import { encodeBase64 } from "./base64.js";
import { checkedLimit, checkedMax, readCharx } from "./charx.js";
import { bytesOf, present, warningFor } from "./input.js";
import { decodeLenient, finiteCopy, isObject, stripBom, tooDeep, TOO_DEEP } from "./json.js";
import { Losses, isTooManyLosses, TOO_MANY_LOSSES } from "./losses.js";
import { NameMap, NameSet } from "./names.js";
import { MAX_ASSETS, MAX_ENTRIES, TOO_MANY_ASSETS, TOO_MANY_ENTRIES } from "./shared.js";
const refuse = (error) => ({ cards: [], error });
const CHARACTER_PATH = /^characters\/[^/]+\/character\.json$/;
const SCENARIO_PATH = /^scenarios\/[^/]+\.json$/;
const IMAGE_PATH = /^images\/[^/]+\.(png|jpe?g|webp|gif)$/;
const PICTURE_END = /\.(png|jpe?g|webp|gif)$/i;
const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const CHARACTER_KEYS = new Set(["schemaVersion", "$schema", "id", "name", "displayName", "isNSFW", "persona", "createdAt", "updatedAt", "loreItems", "images"]);
const SCENARIO_KEYS = new Set([
    "schemaVersion", "$schema", "formattingInstructions", "narrative", "temperature", "topK", "topP", "minP", "minPEnabled",
    "repeatPenalty", "repeatLastN", "promptTemplate", "grammar", "exampleMessages", "canDeleteExampleMessages",
    "firstMessages", "messages", "title", "model", "backgroundImage",
]);
const MANIFEST_READ = new Set(["schemaVersion", "createdAt", "$schema", "characters", "scenarios", "author"]);
const SCENARIO_SETTINGS = [
    "formattingInstructions", "temperature", "topK", "topP", "minP", "minPEnabled", "repeatPenalty", "repeatLastN",
    "canDeleteExampleMessages", "title", "model",
];
/** Step 14: `{character}` becomes `{{char}}` and `{user}` becomes `{{user}}`, unless part of a double-brace token. */
function placeholders(text) {
    // The text between hits is copied as slices and joined once: adding a character at a time would build a string of
    // one cell per character (RESULT.audit5 M7).
    const parts = [];
    let from = 0;
    for (let i = text.indexOf("{"); i >= 0; i = text.indexOf("{", i)) {
        let hit;
        if (text[i - 1] !== "{") {
            for (const pair of [["{character}", "{{char}}"], ["{user}", "{{user}}"]]) {
                if (text.startsWith(pair[0], i) && text[i + pair[0].length] !== "}") {
                    hit = pair;
                    break;
                }
            }
        }
        if (hit) {
            parts.push(text.slice(from, i), hit[1]);
            i += hit[0].length;
            from = i;
        }
        else
            i++;
    }
    parts.push(text.slice(from));
    return parts.join("");
}
/**
 * Reads a Backyard archive (`.byaf`) into V3 cards, one per character (references/app-readers.md, "Backyard
 * archive"). The result holds one card for a version 1 archive; `error` is set, and `cards` empty, when the input is
 * refused. Never throws.
 */
export function readByaf(input, options) {
    // A bad option throws TypeError, as the core's `read` does; bad input never throws. `null` options are no options,
    // as Python's `None` is (RESULT.audit7 X8).
    const maxTotalBytes = checkedMax(options?.maxTotalBytes);
    const cap = checkedLimit("maxCardBytes", options?.maxCardBytes, DEFAULT_MAX_CARD_BYTES);
    try {
        const bytes = bytesOf(input);
        // Step 1.
        if (bytes === undefined)
            return refuse("not a BYAF archive");
        // The directory only, read once: an entry is inflated when a step looks it up, so an entry nothing names costs
        // nothing, and a damaged one is unreadable, not a reason to refuse the archive (CHOICES.md, "BYAF, reading").
        // The size limit counts every entry.
        const dir = readCharx(bytes, { maxTotalBytes, only: [] });
        if (!dir.ok || dir.names.includes("card.json") || dir.names.includes("card_v4.json"))
            return refuse("not a BYAF archive");
        // Entry names are kept in `NameSet` and `NameMap`, not `Set` and `Map`: V8 looks up a string past 16,383
        // characters by its length alone, so many long names of one length cost their number squared (names.ts;
        // RESULT.audit6 review R4).
        const names = new NameSet(dir.names);
        const inflated = new NameMap();
        const fetched = new NameSet(); // inflated once, even if let go since
        const damaged = new NameSet(); // inflated past its declared size: unreadable, as a missing entry is
        /** Inflates these entries from the directory already read (RESULT.audit3 B6); a damaged one is unreadable. */
        const fetch = (want) => {
            const todo = [...new NameSet(want)].filter(n => names.has(n) && !fetched.has(n));
            if (todo.length === 0)
                return;
            for (const n of todo)
                fetched.add(n);
            const r = dir.inflate(todo);
            for (const [n, b] of r.files)
                inflated.set(n, b);
            for (const n of r.failed)
                damaged.add(n);
        };
        const files = {
            has: (n) => names.has(n),
            get: (n) => {
                if (!names.has(n) || damaged.has(n))
                    return undefined;
                fetch([n]);
                return inflated.get(n);
            },
        };
        let parsedBytes = 0;
        const warned = new NameSet();
        const warnings = [];
        // Each entry is parsed once however often the manifest names it: a small archive can name one large scenario
        // thousands of times. The objects are only read, never changed, so sharing them is safe.
        const parsed = new NameMap();
        const readJson = (name) => {
            if (!parsed.has(name))
                parsed.set(name, parseJson(name));
            return parsed.get(name);
        };
        const parseJson = (name) => {
            // Past the card limit, or past what the archive may parse in all (three times the card limit: the manifest, the
            // character and the first scenario, and whatever later scenarios fit), an entry is unreadable and not even
            // inflated (RESULT.audit3 B5).
            const size = dir.sizes.get(name) ?? 0;
            if (size > cap || parsedBytes + size > 3 * cap)
                return undefined;
            parsedBytes += size;
            const f = files.get(name);
            inflated.delete(name); // parsed once (`parsed`), so its bytes are never needed again (RESULT.audit5 M4)
            // An entry past the core's card limit is not parsed (CHOICES.md, "Card size limit").
            if (f === undefined || f.length > cap)
                return undefined;
            try {
                // Invalid UTF-8 is replaced, not refused; exactly one byte order mark is removed.
                const d = decodeLenient(f);
                const text = stripBom(d.text);
                if (d.replaced && !warned.has(name)) {
                    warned.add(name);
                    warnings.push(warningFor(name));
                } // once for each entry path
                const v = JSON.parse(text);
                if (!isObject(v) || tooDeep(v))
                    return undefined;
                // A number that isn't finite is read as absent, as `null` is, and reported (CHOICES.md, "Conversion, numbers").
                const fin = finiteCopy(v);
                if (fin === null)
                    return undefined; // more than MAX_NON_FINITE: the entry is unreadable
                const { value, at } = fin;
                for (const p of at)
                    drop(1, name, ...p);
                return value;
            }
            catch (e) {
                // The loss report past its budget refuses the archive; it doesn't make this entry unreadable (RESULT.audit6 H1).
                if (isTooManyLosses(e))
                    throw e;
                return undefined;
            }
        };
        const losses = new Losses();
        const drop = (n, ...at) => losses.add(at, "dropped", `BYAF step ${n}`);
        // Step 2.
        if (!files.has("manifest.json"))
            return refuse("no manifest.json");
        const manifest = readJson("manifest.json");
        if (manifest === undefined)
            return refuse("manifest.json is not a JSON object");
        if (manifest.schemaVersion !== 1)
            return refuse("unsupported schemaVersion");
        const M = ["manifest.json"];
        const chars = manifest.characters;
        const charPath = Array.isArray(chars) ? chars[0] : undefined;
        // The character and the first scenario in one pass; later scenarios in groups, each let go once read.
        // The scenarios that could be read, each once, in the manifest's order: a name that is no scenario path, isn't in
        // the archive or is past the card limit is never inflated (RESULT.audit3 B7, B10).
        const scenarioNames = (Array.isArray(manifest.scenarios) ? manifest.scenarios : []).filter((x) => typeof x === "string");
        const scenarioQueue = [...new NameSet(scenarioNames)]
            .filter(x => SCENARIO_PATH.test(x) && names.has(x) && (dir.sizes.get(x) ?? 0) <= cap);
        const queueIndex = new NameMap(scenarioQueue.map((n, i) => [n, i]));
        // The character is inflated only once its path and declared size pass (RESULT.audit5 M5).
        const charOk = typeof charPath === "string" && CHARACTER_PATH.test(charPath) && names.has(charPath)
            && (dir.sizes.get(charPath) ?? 0) <= cap;
        fetch([...(charOk ? [charPath] : []), ...scenarioQueue.slice(0, 1)]);
        const character = charOk ? readJson(charPath) : undefined;
        if (character === undefined || typeof charPath !== "string")
            return refuse("no character");
        chars.forEach((x, i) => { if (i > 0 && present(x))
            drop(2, ...M, "characters", i); });
        const scenarioPaths = [];
        const scenarios = []; // the first only: a later scenario is read for its schemaVersion and let go
        let laterVersions = true;
        if (Array.isArray(manifest.scenarios)) {
            manifest.scenarios.forEach((x, i) => {
                if (x === null || x === undefined)
                    return;
                if (typeof x === "string" && !fetched.has(x) && queueIndex.has(x)) {
                    // A group of up to 64 that together fit the parse budget left: one past it is never inflated
                    // (RESULT.audit5 M4).
                    const group = [];
                    let sum = parsedBytes;
                    for (let j = queueIndex.get(x); j < scenarioQueue.length && group.length < 64; j++) {
                        const n = scenarioQueue[j];
                        if (fetched.has(n))
                            continue;
                        const d = dir.sizes.get(n) ?? 0;
                        if (sum + d > 3 * cap)
                            break;
                        group.push(n);
                        sum += d;
                    }
                    fetch(group);
                }
                const s = typeof x === "string" && SCENARIO_PATH.test(x) ? readJson(x) : undefined;
                if (s === undefined) {
                    drop(2, ...M, "scenarios", i);
                    return;
                }
                scenarioPaths.push(x);
                if (scenarios.length === 0) {
                    scenarios.push(s);
                    return;
                }
                if (s.schemaVersion !== 1)
                    laterVersions = false;
                if (x !== scenarioPaths[0]) {
                    parsed.set(x, { schemaVersion: s.schemaVersion });
                    inflated.delete(x);
                }
            });
        }
        else if (present(manifest.scenarios))
            drop(2, ...M, "scenarios");
        // Step 3, the version checks.
        if (character.schemaVersion !== 1 || scenarios.some(s => s.schemaVersion !== 1) || !laterVersions)
            return refuse("unsupported schemaVersion");
        // The author.
        let authorName;
        if (isObject(manifest.author)) {
            authorName = manifest.author.name;
            for (const k of Object.keys(manifest.author))
                if (k !== "name" && present(manifest.author[k]))
                    drop(2, ...M, "author", k);
        }
        else if (present(manifest.author))
            drop(2, ...M, "author");
        for (const k of Object.keys(manifest))
            if (!MANIFEST_READ.has(k) && present(manifest[k]))
                drop(2, ...M, k);
        const C = [charPath];
        for (const k of Object.keys(character))
            if (!CHARACTER_KEYS.has(k) && present(character[k]))
                drop(3, ...C, k);
        // Step 4.
        const first = scenarios[0];
        const S = scenarioPaths.length > 0 ? [scenarioPaths[0]] : [];
        for (let i = 1; i < scenarioPaths.length; i++)
            drop(4, scenarioPaths[i]);
        if (first !== undefined)
            for (const k of Object.keys(first))
                if (!SCENARIO_KEYS.has(k) && present(first[k]))
                    drop(4, ...S, k);
        // Step 5.
        const text = (o, field, at, step) => {
            const v = o[field];
            if (typeof v === "string")
                return v;
            if (present(v))
                drop(step, ...at, field);
            return undefined;
        };
        const displayName = text(character, "displayName", C, 5);
        const shortName = text(character, "name", C, 5);
        const name = displayName !== undefined && displayName !== "" ? displayName : shortName ?? "";
        const nickname = shortName !== undefined && shortName !== "" && shortName !== name ? shortName : undefined;
        // Steps 6 and 7.
        const description = text(character, "persona", C, 6) ?? "";
        const scenario = first === undefined ? "" : text(first, "narrative", S, 7) ?? "";
        // Steps 8 and 9.
        const messages = (field, step) => {
            const out = [];
            if (first === undefined)
                return out;
            const v = first[field];
            if (Array.isArray(v)) {
                v.forEach((x, i) => {
                    if (x === null || x === undefined)
                        return;
                    if (isObject(x) && typeof x.text === "string")
                        out.push(x.text);
                    else
                        drop(step, ...S, field, i);
                });
            }
            else if (present(v))
                drop(step, ...S, field);
            return out;
        };
        const firstMes = messages("firstMessages", 8);
        // Each usable item after the first is reported too: redo the walk for the indices.
        if (first !== undefined && Array.isArray(first.firstMessages)) {
            let n = 0;
            first.firstMessages.forEach((x, i) => {
                if (isObject(x) && typeof x.text === "string" && n++ > 0)
                    drop(8, ...S, "firstMessages", i);
            });
        }
        const exampleMes = messages("exampleMessages", 9);
        // Step 10.
        const lore = [];
        const items = character.loreItems;
        // As the other app readers, a book of more than MAX_ENTRIES is refused (CHOICES.md, "App readers, entry limit").
        if (Array.isArray(items) && items.length > MAX_ENTRIES)
            return refuse(TOO_MANY_ENTRIES);
        // Each picture becomes an asset, and the core's `toV4` refuses a card of more than MAX_ASSETS: so is a character
        // whose `images` holds more, `null` items counted, before any is looked at (RESULT.audit7 X3).
        if (Array.isArray(character.images) && character.images.length > MAX_ASSETS)
            return refuse(TOO_MANY_ASSETS);
        if (Array.isArray(items)) {
            items.forEach((x, i) => {
                if (x === null || x === undefined)
                    return;
                if (isObject(x) && typeof x.key === "string" && typeof x.value === "string") {
                    lore.push({ keys: [x.key], content: placeholders(x.value), extensions: {}, enabled: true, insertion_order: i, use_regex: false });
                }
                else
                    drop(10, ...C, "loreItems", i);
            });
        }
        else if (present(items))
            drop(10, ...C, "loreItems");
        // Steps 11 and 12.
        const folder = charPath.slice(0, charPath.lastIndexOf("/") + 1);
        // The archive's own names of the pictures under `folder`, by the rest of each name. A picture is looked up here
        // by its `path`: joining the folder's name, which may be 65 KB, to every item cost the items times its length
        // (RESULT.audit7 X1).
        const pictureFolder = folder + "images/";
        const under = new NameMap();
        for (const n of dir.names)
            if (n.startsWith(pictureFolder))
                under.set(n.slice(folder.length), n);
        // Each entry is encoded once however many images name it; the URIs share one string.
        const encoded = new Map();
        // The pictures go into the card as `data:` URIs, so together they may take no more than the card size limit:
        // past it the card could not be read back (CHOICES.md, "BYAF, reading"). A picture that doesn't fit is dropped.
        let uriBytes = 0;
        const fits = (path, bytes) => {
            const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
            const n = `data:${MIME[ext]};base64,`.length + 4 * Math.ceil(bytes.length / 3);
            if (uriBytes + n > cap)
                return false;
            uriBytes += n;
            return true;
        };
        const asset = (type, aname, path, bytes) => {
            const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
            let b64 = encoded.get(bytes);
            if (b64 === undefined) {
                b64 = encodeBase64(bytes);
                encoded.set(bytes, b64);
            }
            return { type, uri: `data:${MIME[ext]};base64,${b64}`, name: aname, ext };
        };
        const assets = [];
        const seenPaths = new NameSet(); // a path named again is not usable (step 11)
        const images = character.images;
        // The pictures and the background are inflated as they are reached, in groups that together declare no more than
        // the room left under the card limit; one that can't fit by its declared size is never inflated.
        // An item's place holds the name of its entry: undefined when the archive has none, "" when its path is no
        // picture path.
        const pictureNames = [...(Array.isArray(images)
                ? images.map(x => (isObject(x) && typeof x.path === "string" && IMAGE_PATH.test(x.path) ? under.get(x.path) : "")) : []),
            ...(first !== undefined && typeof first.backgroundImage === "string" ? [first.backgroundImage] : [])];
        const pictureIndex = new NameMap();
        pictureNames.forEach((n, i) => { if (n !== undefined && !pictureIndex.has(n))
            pictureIndex.set(n, i); });
        const room = () => cap - uriBytes;
        const uriSize = (declared) => 4 * Math.ceil(declared / 3);
        const picture = (name) => {
            if (name === undefined)
                return undefined;
            const declared = dir.sizes.get(name);
            if (declared === undefined || uriSize(declared) > room())
                return undefined;
            // A name fetched before, damaged or not, is looked up, not grouped again: regrouping for each damaged picture
            // was quadratic (RESULT.audit5 F5).
            if (!fetched.has(name)) {
                const group = [];
                let sum = 0;
                for (let j = pictureIndex.get(name) ?? pictureNames.length; j < pictureNames.length; j++) {
                    const n = pictureNames[j];
                    const d = n === undefined ? undefined : dir.sizes.get(n);
                    if (n === undefined || d === undefined || fetched.has(n) || uriSize(d) > room())
                        continue;
                    if (sum + uriSize(d) > room() && group.length > 0)
                        break;
                    group.push(n);
                    sum += uriSize(d);
                }
                fetch(group);
            }
            return inflated.get(name);
        };
        if (Array.isArray(images)) {
            images.forEach((x, i) => {
                if (x === null || x === undefined)
                    return;
                const path = isObject(x) ? x.path : undefined;
                const data = typeof path === "string" && IMAGE_PATH.test(path) && !seenPaths.has(path) ? picture(pictureNames[i]) : undefined;
                if (!isObject(x) || typeof path !== "string" || data === undefined || seenPaths.has(path) || !fits(path, data)) {
                    drop(11, ...C, "images", i);
                    return;
                }
                seenPaths.add(path);
                assets.push(asset("icon", assets.length === 0 ? "main" : `image${assets.length + 1}`, path, data));
                if (present(x.label))
                    drop(11, ...C, "images", i, "label");
            });
        }
        else if (present(images))
            drop(11, ...C, "images");
        if (first !== undefined && present(first.backgroundImage)) {
            const bg = first.backgroundImage;
            const data = typeof bg === "string" && PICTURE_END.test(bg) && names.has(bg) ? picture(bg) : undefined;
            if (typeof bg === "string" && data !== undefined && fits(bg, data))
                assets.push(asset("background", "main", bg, data));
            else
                drop(12, ...S, "backgroundImage");
        }
        // MAX_ASSETS usable pictures and a background are one asset too many.
        if (assets.length > MAX_ASSETS)
            return refuse(TOO_MANY_ASSETS);
        // Step 13.
        let creator = "";
        if (typeof authorName === "string")
            creator = authorName;
        else if (present(authorName))
            drop(13, ...M, "author", "name");
        // Steps 14 and 15.
        const data = {
            name, description: placeholders(description), personality: "", scenario: placeholders(scenario),
            first_mes: placeholders(firstMes[0] ?? ""), mes_example: placeholders(exampleMes.join("\n")),
            creator_notes: "", system_prompt: "", post_history_instructions: "", character_version: "",
            alternate_greetings: [], tags: [], creator, group_only_greetings: [], extensions: {},
        };
        if (nickname !== undefined)
            data.nickname = nickname;
        if (lore.length > 0)
            data.character_book = { extensions: {}, entries: lore };
        if (assets.length > 0)
            data.assets = assets;
        // Step 16.
        for (const k of ["isNSFW", "createdAt", "updatedAt"])
            if (present(character[k]))
                drop(16, ...C, k);
        if (first !== undefined) {
            for (const k of SCENARIO_SETTINGS)
                if (present(first[k]))
                    drop(16, ...S, k);
            for (const k of ["promptTemplate", "grammar"])
                if (present(first[k]))
                    drop(16, ...S, k);
            const m = first.messages;
            if (present(m) && !(Array.isArray(m) && m.length === 0))
                drop(16, ...S, "messages");
        }
        const card = { spec: "chara_card_v3", spec_version: "3.0", data };
        // Values are copied a level or more below where they were, so the card can be too deep (Convention 9).
        if (tooDeep(card))
            return refuse(TOO_DEEP);
        return { cards: [{ card, losses: losses.sorted() }], ...(warnings.length > 0 ? { warnings } : {}) };
    }
    catch (e) {
        // A card's loss report past its budget refuses the archive, as other refusals do (RESULT.audit6 H1).
        return refuse(isTooManyLosses(e) ? TOO_MANY_LOSSES : "not a BYAF archive");
    }
}
