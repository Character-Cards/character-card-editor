import { encodeBase64 } from "./base64.js";
import { readCharx } from "./charx.js";
import { bytesOf, present, warningFor } from "./input.js";
import { decodeLenient, isObject, stripBom, tooDeep } from "./json.js";
import { Losses } from "./losses.js";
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
    let out = "";
    let i = 0;
    while (i < text.length) {
        let hit;
        if (text.charCodeAt(i) === 0x7b && text[i - 1] !== "{") {
            for (const pair of [["{character}", "{{char}}"], ["{user}", "{{user}}"]]) {
                if (text.startsWith(pair[0], i) && text[i + pair[0].length] !== "}") {
                    hit = [pair[0], pair[1]];
                    break;
                }
            }
        }
        if (hit) {
            out += hit[1];
            i += hit[0].length;
        }
        else {
            out += text[i];
            i++;
        }
    }
    return out;
}
/**
 * Reads a Backyard archive (`.byaf`) into V3 cards, one per character (references/app-readers.md, "Backyard
 * archive"). The result holds one card for a version 1 archive; `error` is set, and `cards` empty, when the input is
 * refused. Never throws.
 */
export function readByaf(input) {
    try {
        const bytes = bytesOf(input);
        // Step 1.
        if (bytes === undefined)
            return refuse("not a BYAF archive");
        const zip = readCharx(bytes);
        if (!zip.ok || zip.files.has("card.json") || zip.files.has("card_v4.json"))
            return refuse("not a BYAF archive");
        const files = zip.files;
        const warnings = [];
        const readJson = (name) => {
            const f = files.get(name);
            if (f === undefined)
                return undefined;
            try {
                // Invalid UTF-8 is replaced, not refused; exactly one byte order mark is removed.
                const d = decodeLenient(f);
                const text = stripBom(d.text);
                if (d.replaced && !warnings.includes(warningFor(name)))
                    warnings.push(warningFor(name)); // once for each entry path
                const v = JSON.parse(text);
                return isObject(v) && !tooDeep(v) ? v : undefined;
            }
            catch {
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
        const character = typeof charPath === "string" && CHARACTER_PATH.test(charPath) ? readJson(charPath) : undefined;
        if (character === undefined || typeof charPath !== "string")
            return refuse("no character");
        chars.forEach((x, i) => { if (i > 0 && present(x))
            drop(2, ...M, "characters", i); });
        const scenarioPaths = [];
        const scenarios = [];
        if (Array.isArray(manifest.scenarios)) {
            manifest.scenarios.forEach((x, i) => {
                if (x === null || x === undefined)
                    return;
                const s = typeof x === "string" && SCENARIO_PATH.test(x) ? readJson(x) : undefined;
                if (s === undefined)
                    drop(2, ...M, "scenarios", i);
                else {
                    scenarioPaths.push(x);
                    scenarios.push(s);
                }
            });
        }
        else if (present(manifest.scenarios))
            drop(2, ...M, "scenarios");
        // Step 3, the version checks.
        if (character.schemaVersion !== 1 || scenarios.some(s => s.schemaVersion !== 1))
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
        const asset = (type, aname, path, bytes) => {
            const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
            return { type, uri: `data:${MIME[ext]};base64,${encodeBase64(bytes)}`, name: aname, ext };
        };
        const assets = [];
        const images = character.images;
        if (Array.isArray(images)) {
            images.forEach((x, i) => {
                if (x === null || x === undefined)
                    return;
                const path = isObject(x) ? x.path : undefined;
                const data = typeof path === "string" && IMAGE_PATH.test(path) ? files.get(folder + path) : undefined;
                if (!isObject(x) || typeof path !== "string" || data === undefined) {
                    drop(11, ...C, "images", i);
                    return;
                }
                assets.push(asset("icon", assets.length === 0 ? "main" : `image${assets.length + 1}`, path, data));
                if (present(x.label))
                    drop(11, ...C, "images", i, "label");
            });
        }
        else if (present(images))
            drop(11, ...C, "images");
        if (first !== undefined && present(first.backgroundImage)) {
            const bg = first.backgroundImage;
            const data = typeof bg === "string" && PICTURE_END.test(bg) ? files.get(bg) : undefined;
            if (typeof bg === "string" && data !== undefined)
                assets.push(asset("background", "main", bg, data));
            else
                drop(12, ...S, "backgroundImage");
        }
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
        return { cards: [{ card, losses: losses.sorted() }], ...(warnings.length > 0 ? { warnings } : {}) };
    }
    catch {
        return refuse("not a BYAF archive");
    }
}
