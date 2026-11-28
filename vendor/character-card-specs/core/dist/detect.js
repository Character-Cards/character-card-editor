import { decodeBase64 } from "./base64.js";
import { checkedLimit, checkedMax, readCharx } from "./charx.js";
import { readChunks, PNG_SIGNATURE } from "./png.js";
import { decodeLenient, stripBom, textTooDeep, tooDeep } from "./json.js";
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
        return { value: parseText(text), replaced };
    }
    catch {
        return { value: undefined, replaced };
    }
}
/** §4.4: JSON nested deeper than `MAX_DEPTH` is refused, read as if it didn't parse. */
const parsed = (v) => (tooDeep(v) ? undefined : v);
/**
 * JSON text, parsed; undefined when it doesn't parse or nests too deeply. The depth is measured on the text first, as
 * in Python: a key given twice whose first value nests too deeply is refused, though `JSON.parse` keeps only the last
 * (CHOICES.md, "Nesting"; RESULT.audit5 M10).
 */
const parseText = (text) => (textTooDeep(text) ? undefined : parsed(JSON.parse(text)));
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
/** The CHARX card files, in the order `detect` lists them. */
const CARD_FILES = ["card.json", "card_v4.json"];
/**
 * §4.1 to §4.3: finds the container and every card in it. JSON nested deeper than `MAX_DEPTH` (a JSON input, a
 * chunk or a card file) is read as JSON that doesn't parse. Invalid UTF-8 in a source is replaced, not refused,
 * and `warnings` says so (packages/CHOICES.md, "Warnings"); it is absent when there is none. Never throws.
 */
export function detect(input, options) {
    checkedOptions(options); // a bad option throws TypeError; bad input never throws
    const { result, replaced } = detectWithSources(input, options);
    // A warning about the file itself comes first (CHOICES.md, "PNG, damage"); then one for each source text, once,
    // when any card of that source was replaced (CHOICES.md, "Warnings").
    const sources = [...new Set(result.cards.filter((_, i) => replaced[i]).map(c => c.source))];
    const warnings = [...(result.warnings ?? []), ...sources.map(warning)];
    const { warnings: _, ...rest } = result;
    return warnings.length === 0 ? rest : { ...rest, warnings };
}
/** The default limit on the bytes of one card's JSON text (packages/CHOICES.md, "Card size limit"). */
export const DEFAULT_MAX_CARD_BYTES = 8 * 1024 * 1024;
/**
 * Checks the size options; anything but a number from 0 up throws `TypeError`. Returns the card limit. `null` options
 * are no options, as Python's `None` is (RESULT.audit7 X8).
 */
export function checkedOptions(options) {
    checkedMax(options?.maxTotalBytes);
    return checkedLimit("maxCardBytes", options?.maxCardBytes, DEFAULT_MAX_CARD_BYTES);
}
/** The UTF-8 length of a string, without encoding it (a lone surrogate counts 3, as U+FFFD would). */
function utf8Length(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x80)
            n += 1;
        else if (c < 0x800)
            n += 2;
        else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
            n += 4;
            i++;
        }
        else
            n += 3;
    }
    return n;
}
export const warning = (source) => `invalid UTF-8 replaced in ${source}`;
/** The warning for a PNG whose empty IEND chunk has a wrong CRC (CHOICES.md, "PNG, damage"). */
export const END_CRC_WARNING = "PNG end chunk has a wrong checksum";
/**
 * `detect`, with the sources that had text replaced, for `read` to pick from. Its result's `warnings` holds only the
 * warning about the file itself (a PNG's end chunk), when there is one.
 */
export function detectWithSources(input, options, full = false) {
    const none = detected(null, []);
    const cap = checkedOptions(options);
    try {
        let value;
        // JSON text past the card limit is not parsed (CHOICES.md, "Card size limit"): parsing costs many times its size.
        if (typeof input === "string") {
            if (utf8Length(input) > cap)
                return none;
            try {
                value = parseText(stripBom(input));
            }
            catch {
                return none;
            }
            return value === undefined ? none : detectJson(value, false);
        }
        const bytes = bytesOf(input);
        if (bytes !== undefined) {
            if (isPng(bytes))
                return detectPng(bytes, full, cap);
            if (firstNonSpace(bytes) === 0x7b) {
                if (bytes.length > cap)
                    return none;
                const r = parseJsonBytes(bytes);
                return r.value === undefined ? none : detectJson(r.value, r.replaced);
            }
            return detectCharx(bytes, options ?? {}, full);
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
function detectPng(bytes, full, cap) {
    // The card chunks are all detect looks at; read takes the asset chunks too (RESULT.kimi C5).
    const r = readChunks(bytes, full ? true : "cards");
    if (!r.ok)
        return detected(null, []);
    const cards = [];
    const replaced = [];
    // Only the first tEXt chunk of each keyword is parsed, the one `read` uses (CHOICES.md, "PNG, first chunk"); a
    // later one is listed, not parsed: a file of many card chunks would cost each one's parse (RESULT.audit3 B4).
    const parsedKeywords = new Set();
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
        if (parsedKeywords.has(k)) {
            // Decoded only to say whether its text had invalid UTF-8 (CHOICES.md, "Warnings"), which costs its size once.
            const bytes = Math.floor((c.text ?? "").length * 3 / 4) > cap ? null : decodeBase64(c.text ?? "");
            cards.push({ source: k, version: null, card: null });
            replaced.push(bytes !== null && decodeLenient(bytes).replaced);
            continue;
        }
        parsedKeywords.add(k);
        // A chunk whose text decodes past the card limit (4 base64 characters to 3 bytes) is not parsed.
        const p = Math.floor((c.text ?? "").length * 3 / 4) > cap ? { value: undefined, replaced: false } : parseChunkText(c.text ?? "");
        cards.push(isObject(p.value) ? found(k, p.value) : { source: k, version: null, card: null });
        replaced.push(p.replaced);
    }
    const d = detected("png", cards, replaced);
    if (r.endCrcWrong)
        d.result.warnings = [END_CRC_WARNING];
    if (full)
        d.chunks = r.chunks;
    return d;
}
function detectCharx(bytes, options, full) {
    // The directory first: a card file that declares more than the card limit is neither inflated nor parsed.
    const dir = readCharx(bytes, { maxTotalBytes: options.maxTotalBytes, only: [] });
    if (!dir.ok)
        return detected(null, []);
    const cap = checkedOptions(options);
    // A list, looked up with `includes`: a Set would cost V8 a comparison of each long name with every long name of
    // that length looked up before (names.ts; RESULT.audit6 review R4).
    const over = CARD_FILES.filter(n => (dir.sizes.get(n) ?? 0) > cap);
    // Only the card files are inflated unless `read` wants the assets too; the size limit counts every file either way.
    const only = (full ? dir.names : CARD_FILES).filter(n => !over.includes(n));
    // Inflated from the directory already read, not read again (RESULT.audit3 B16); a damaged file refuses the archive.
    const r = dir.inflate(only);
    if (r.failed.size > 0)
        return detected(null, []);
    const cards = [];
    const replaced = [];
    for (const name of CARD_FILES) {
        if (over.includes(name)) {
            cards.push({ source: name, version: null, card: null });
            replaced.push(false);
            continue;
        }
        const file = r.files.get(name);
        if (!file)
            continue;
        const p = parseJsonBytes(file);
        cards.push(isObject(p.value) ? found(name, p.value) : { source: name, version: null, card: null });
        replaced.push(p.replaced);
    }
    const d = detected("charx", cards, replaced);
    if (full) {
        d.files = r.files;
        d.names = dir.names;
    }
    return d;
}
