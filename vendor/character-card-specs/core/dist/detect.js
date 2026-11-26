import { decodeBase64 } from "./base64.js";
import { readCharx } from "./charx.js";
import { readChunks, PNG_SIGNATURE } from "./png.js";
import { decodeLenient, stripBom, tooDeep } from "./json.js";
const tag = (v) => Object.prototype.toString.call(v);
/**
 * The bytes of an input given as bytes, as a `Uint8Array` over the same memory; `undefined` for a string or a
 * parsed object. An `ArrayBuffer` (what `await file.arrayBuffer()` gives in a browser), a `SharedArrayBuffer`, a
 * `DataView` and every typed array count as bytes. Checked by tag as well as `instanceof`, so values from another
 * realm (an iframe, a worker) count too.
 */
export function bytesOf(input) {
    if (typeof input !== "object" || input === null)
        return undefined;
    if (input instanceof Uint8Array)
        return input;
    if (ArrayBuffer.isView(input))
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const t = tag(input);
    if (input instanceof ArrayBuffer || t === "[object ArrayBuffer]" || t === "[object SharedArrayBuffer]") {
        return new Uint8Array(input);
    }
    return undefined;
}
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/**
 * §13.1: tells versions apart by `spec` (and `spec_version` for 3.1). "no `spec`, and `name` at the top level" is a
 * V1 card; a `spec` of `null` is read as absent (§2.3).
 */
export function versionOf(card) {
    if (!isObject(card))
        return null;
    switch (card.spec) {
        case "chara_card_v2": return "v2";
        case "chara_card_v3": return card.spec_version === "3.1" ? "v3.1" : "v3";
        case "chara_card_v4": return "v4";
        case "lorebook_v3": return "lorebook_v3";
        case "lorebook_v4": return "lorebook_v4";
    }
    if ((card.spec === undefined || card.spec === null) && Object.prototype.hasOwnProperty.call(card, "name"))
        return "v1";
    return null;
}
const found = (source, card) => ({ source, version: versionOf(card), card });
/**
 * Decodes UTF-8 and parses it as JSON. Invalid UTF-8 is not refused: each maximal invalid sequence becomes one U+FFFD, and `replaced`
 * says so (packages/CHOICES.md, "JSON bytes"). Exactly one U+FEFF at the start is removed ("Byte order mark"):
 * the decoder is told to keep it, so that a second one stays text and the JSON doesn't parse.
 */
function parseJsonBytes(bytes) {
    let replaced = false;
    try {
        const d = decodeLenient(bytes);
        replaced = d.replaced;
        const text = stripBom(d.text);
        return { value: parsed(JSON.parse(text)), replaced };
    }
    catch {
        return { value: undefined, replaced };
    }
}
/** §4.4: JSON nested deeper than `MAX_DEPTH` is refused, read as if it didn't parse. */
const parsed = (v) => (tooDeep(v) ? undefined : v);
function parseChunkText(text) {
    const bytes = decodeBase64(text);
    return bytes === null ? { value: undefined, replaced: false } : parseJsonBytes(bytes);
}
function isPng(b) {
    return b.length >= 8 && PNG_SIGNATURE.every((x, i) => b[i] === x);
}
function firstNonSpace(b) {
    let i = 0;
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf)
        i = 3;
    while (i < b.length && (b[i] === 32 || b[i] === 9 || b[i] === 10 || b[i] === 13))
        i++;
    return b[i] ?? -1;
}
const detected = (container, cards, replaced = []) => ({ result: { container, cards }, replaced });
/**
 * §4.1 to §4.3: finds the container and every card in it. JSON nested deeper than `MAX_DEPTH` (a JSON input, a
 * chunk or a card file) is read as JSON that doesn't parse. Invalid UTF-8 in a source is replaced, not refused,
 * and `warnings` says so (packages/CHOICES.md, "Warnings"); it is absent when there is none. Never throws.
 */
export function detect(input) {
    const { result, replaced } = detectWithSources(input);
    // A warning about the file itself comes first (CHOICES.md, "PNG, damage"); then one for each source text, once,
    // when any card of that source was replaced (CHOICES.md, "Warnings").
    const sources = [...new Set(result.cards.filter((_, i) => replaced[i]).map(c => c.source))];
    const warnings = [...(result.warnings ?? []), ...sources.map(warning)];
    const { warnings: _, ...rest } = result;
    return warnings.length === 0 ? rest : { ...rest, warnings };
}
export const warning = (source) => `invalid UTF-8 replaced in ${source}`;
/** The warning for a PNG whose empty IEND chunk has a wrong CRC (CHOICES.md, "PNG, damage"). */
export const END_CRC_WARNING = "PNG end chunk has a wrong checksum";
/**
 * `detect`, with the sources that had text replaced, for `read` to pick from. Its result's `warnings` holds only the
 * warning about the file itself (a PNG's end chunk), when there is one.
 */
export function detectWithSources(input) {
    const none = detected(null, []);
    try {
        let value;
        if (typeof input === "string") {
            try {
                value = parsed(JSON.parse(stripBom(input)));
            }
            catch {
                return none;
            }
            return value === undefined ? none : detectJson(value, false);
        }
        const bytes = bytesOf(input);
        if (bytes !== undefined) {
            if (isPng(bytes))
                return detectPng(bytes);
            if (firstNonSpace(bytes) === 0x7b) {
                const r = parseJsonBytes(bytes);
                return r.value === undefined ? none : detectJson(r.value, r.replaced);
            }
            return detectCharx(bytes);
        }
        return tooDeep(input) ? none : detectJson(input, false);
    }
    catch {
        return none;
    }
}
function detectJson(value, replaced) {
    if (!isObject(value))
        return detected(null, []);
    const card = found("json", value);
    return card.version === null ? detected("json", []) : detected("json", [card], [replaced]);
}
function detectPng(bytes) {
    const r = readChunks(bytes);
    if (!r.ok)
        return detected(null, []);
    const cards = [];
    const replaced = [];
    for (const c of r.chunks) {
        const k = c.keyword;
        if (k !== "chara" && k !== "ccv3" && k !== "ccv4")
            continue;
        if (c.type === "zTXt") {
            cards.push({ source: `zTXt:${k}`, version: null, card: null });
            replaced.push(false);
            continue;
        }
        if (c.type !== "tEXt")
            continue;
        const p = parseChunkText(c.text ?? "");
        cards.push(isObject(p.value) ? found(k, p.value) : { source: k, version: null, card: null });
        replaced.push(p.replaced);
    }
    const d = detected("png", cards, replaced);
    if (r.endCrcWrong)
        d.result.warnings = [END_CRC_WARNING];
    return d;
}
function detectCharx(bytes) {
    const r = readCharx(bytes);
    if (!r.ok)
        return detected(null, []);
    const cards = [];
    const replaced = [];
    for (const name of ["card.json", "card_v4.json"]) {
        const file = r.files.get(name);
        if (!file)
            continue;
        const p = parseJsonBytes(file);
        cards.push(isObject(p.value) ? found(name, p.value) : { source: name, version: null, card: null });
        replaced.push(p.replaced);
    }
    return detected("charx", cards, replaced);
}
