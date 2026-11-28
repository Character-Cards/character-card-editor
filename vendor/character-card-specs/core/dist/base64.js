const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(256).fill(-1);
for (let i = 0; i < 64; i++)
    LOOKUP[ALPHABET.charCodeAt(i)] = i;
/** Whether a UTF-16 code unit is one that JavaScript's `\s` matches. */
const isSpace = (c) => c <= 0x20
    ? c === 0x20 || (c >= 9 && c <= 13)
    : c >= 0xa0 && (c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029
        || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff);
export function encodeBase64(bytes) {
    const parts = [];
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
        const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
        out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63]
            + (b === undefined ? "=" : ALPHABET[(n >> 6) & 63])
            + (c === undefined ? "=" : ALPHABET[n & 63]);
        if (out.length >= 8192) {
            parts.push(out);
            out = "";
        }
    }
    parts.push(out);
    return parts.join("");
}
/** Decodes base64, ignoring whitespace and `=` at the end; returns null on any other invalid character. Whitespace is
 * skipped where it stands: removing it first with a global `replace` cost V8 about 60 bytes of heap for each match, so
 * a 100 MB chunk of `Q ` took 2.3 GB (RESULT.audit7 T2). */
export function decodeBase64(text) {
    // `=` and whitespace at the end are trimmed by a loop: the regex /=+$/ backtracks quadratically on a long run of
    // `=` that is not at the end.
    let end = text.length;
    for (; end > 0; end--) {
        const code = text.charCodeAt(end - 1);
        if (code !== 61 && !isSpace(code))
            break;
    }
    // Sized for a text without whitespace, which is the usual one; one with some gets a copy of its real length below.
    const out = new Uint8Array(Math.floor((end * 3) / 4));
    let bits = 0, value = 0, pos = 0;
    for (let i = 0; i < end; i++) {
        const code = text.charCodeAt(i);
        const v = code < 256 ? LOOKUP[code] : -1;
        if (v < 0) {
            if (isSpace(code))
                continue;
            return null;
        }
        value = ((value << 6) | v) & 0xffffff;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[pos++] = (value >> bits) & 0xff;
        }
    }
    return pos === out.length ? out : out.slice(0, pos);
}
