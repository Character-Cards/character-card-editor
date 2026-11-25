/**
 * Copied from packages/ts/core/src/base64.ts (not part of the core's public API): the alphabet and `encodeBase64`.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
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
