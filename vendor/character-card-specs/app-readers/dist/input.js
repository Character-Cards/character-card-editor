import { DEFAULT_MAX_CARD_BYTES } from "character-card-specs";
import { decodeLenient, isObject, MAX_DEPTH, stripBom, tooDeep } from "./json.js";
const tag = (v) => Object.prototype.toString.call(v);
/** The bytes of an input given as bytes (the same rule as the core's `detect`); `undefined` otherwise. */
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
export function firstNonSpace(b) {
    let i = 0;
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf)
        i = 3;
    while (i < b.length && (b[i] === 32 || b[i] === 9 || b[i] === 10 || b[i] === 13))
        i++;
    return b[i] ?? -1;
}
const BAD = { kind: "bad" };
/**
 * Whether JSON text nests brackets deeper than the limit: a scan that skips strings and their escapes, so it decides
 * before any parse and whether or not the text is valid JSON.
 *
 * It gives the same answer as `text_too_deep` in packages/python/core/src/character_card_specs/json_util.py, whose
 * token pattern is `"(?:[^"\\]|\\.)*"|[\[\]{}]` (with `.` matching any character). A regular expression is not used
 * here because V8's matcher overflows on a single string of about 10 million characters. The pattern tries a string at
 * each `"`: it reads characters, taking a backslash with the character after it, until an unescaped `"` closes it.
 * When it reaches the end of the text first (or a backslash is the last character), `"` is no token and the scan goes
 * on with the next character, so brackets after an unterminated quote still count. After one such failure every later
 * `"` fails too: whether a quote is escaped depends only on the odd or even length of the run of backslashes before it,
 * not on where the attempt started, so no unescaped quote exists after the first failed one. The scan therefore
 * remembers the failure and never rescans, and takes linear time. The tests hold a table of results made with the
 * Python function.
 */
export function textTooDeep(text, max = MAX_DEPTH) {
    const n = text.length;
    let d = 0, unterminated = false, i = 0;
    while (i < n) {
        const c = text.charCodeAt(i);
        if (c === 0x22) { // "
            if (!unterminated) {
                let k = i + 1;
                while (k < n) {
                    const ch = text.charCodeAt(k);
                    if (ch === 0x5c)
                        k += 2; // a backslash and the character after it (at the end, k passes n: unterminated)
                    else if (ch === 0x22)
                        break;
                    else
                        k++;
                }
                if (k < n) {
                    i = k + 1;
                    continue;
                }
                unterminated = true;
            }
        }
        else if (c === 0x5b || c === 0x7b) { // [ {
            if (++d > max)
                return true;
        }
        else if (c === 0x5d || c === 0x7d) { // ] }
            d--;
        }
        i++;
    }
    return false;
}
/** The text of the warning for an input that was bytes with invalid UTF-8 (packages/CHOICES.md, "Warnings"). */
export const warningFor = (source) => `invalid UTF-8 replaced in ${source}`;
/** The `warnings` of a result: `{warnings: [...]}` when the input's bytes had invalid UTF-8, nothing otherwise. */
export const warningsOf = (parsed) => parsed.kind === "value" && parsed.replaced ? { warnings: [warningFor("json")] } : {};
function parseText(text) {
    // Text nested too deeply is refused with no card (`{}`), parsed or not (packages/CHOICES.md, "Depth refusal, card").
    if (textTooDeep(text))
        return { kind: "deep", value: {} };
    try {
        const value = JSON.parse(stripBom(text));
        return tooDeep(value) ? { kind: "deep", value: {} } : { kind: "value", value };
    }
    catch {
        return BAD;
    }
}
/**
 * Reads an input as JSON: a string is JSON text; bytes are JSON when their first character after one optional byte
 * order mark and spaces, tabs or line ends is `{`; invalid UTF-8 is replaced, not refused; any other value is taken as a parsed JSON value.
 */
export function parseInput(input) {
    try {
        return parseInputUnsafe(input);
    }
    catch {
        return BAD;
    }
}
/** The UTF-8 length of a string, without encoding it (a lone surrogate counts 3), as the core measures it. */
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
function parseInputUnsafe(input) {
    // JSON text past the core's card limit is not parsed (CHOICES.md, "Card size limit"): parsing costs many times its size.
    if (typeof input === "string")
        return utf8Length(input) > DEFAULT_MAX_CARD_BYTES ? BAD : parseText(input);
    const bytes = bytesOf(input);
    if (bytes !== undefined) {
        if (firstNonSpace(bytes) !== 0x7b || bytes.length > DEFAULT_MAX_CARD_BYTES)
            return BAD;
        const { text, replaced } = decodeLenient(bytes);
        const p = parseText(text);
        return p.kind === "value" && replaced ? { ...p, replaced } : p;
    }
    if (typeof input === "object" && input !== null)
        return tooDeep(input) ? { kind: "deep", value: input } : { kind: "value", value: input };
    return { kind: "value", value: input };
}
/** JSON null counts as absent (Convention 1). */
export const present = (v) => v !== undefined && v !== null;
export { isObject };
