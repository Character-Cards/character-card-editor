const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(256).fill(-1);
for (let i = 0; i < 64; i++)
    LOOKUP[ALPHABET.charCodeAt(i)] = i;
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
/** Decodes base64, ignoring whitespace; returns null on any other invalid character. */
export function decodeBase64(text) {
    const spaceless = text.replace(/[\s]/g, "");
    // `=` at the end is trimmed by a loop: the regex /=+$/ backtracks quadratically on a long run of `=` that is not
    // at the end.
    let end = spaceless.length;
    while (end > 0 && spaceless.charCodeAt(end - 1) === 61)
        end--;
    const clean = spaceless.slice(0, end);
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let bits = 0, value = 0, pos = 0;
    for (let i = 0; i < clean.length; i++) {
        const code = clean.charCodeAt(i);
        const v = code < 256 ? LOOKUP[code] : -1;
        if (v < 0)
            return null;
        value = ((value << 6) | v) & 0xffffff;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[pos++] = (value >> bits) & 0xff;
        }
    }
    return out.subarray(0, pos);
}
