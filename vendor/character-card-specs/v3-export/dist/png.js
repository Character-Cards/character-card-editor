/**
 * Copied from packages/ts/core/src/png.ts (not part of the core's public API), unchanged in behaviour: the signature,
 * the 1x1 picture, the chunk reader, CRC-32 and the chunk writer. The core's `writePngWithText` is not copied: it
 * keeps `iTXt` and `zTXt` card chunks, and the export's writer (files.ts) removes them (ruling R15).
 */
export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
/** A 1x1 greyscale PNG; the same bytes as tiny_png() in scripts/make-container-fixtures.py. */
export const TINY_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0, 58, 126, 155, 85, 0, 0, 0, 13, 73, 68, 65, 84, 120, 1, 1, 2, 0, 253, 255, 0, 128, 0, 130, 0, 129, 195, 110, 37, 224, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++)
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();
/** CRC-32 (ISO 3309), as PNG chunks and ZIP entries use it, over the parts in order. */
export function crc32(parts) {
    let c = 0xffffffff;
    for (const p of parts)
        for (let i = 0; i < p.length; i++)
            c = CRC_TABLE[(c ^ p[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
/** Latin-1 text of bytes, built from slices so a long chunk gives one flat string (not one join per byte). */
const latin1 = (b) => {
    const parts = [];
    for (let i = 0; i < b.length; i += 0x8000)
        parts.push(String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)));
    return parts.join("");
};
/** The longest string V8 holds on a 64-bit system (2^29 − 24 UTF-16 units). */
const MAX_STRING = 0x1fffffe8;
/** Only these tEXt chunks have their text decoded: the card chunks and the legacy asset chunks (§4.2). */
const hasCardText = (k) => k === "chara" || k === "ccv3" || k === "ccv4" || k.startsWith("chara-ext-asset_");
const toLatin1 = (s) => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++)
        out[i] = s.charCodeAt(i) & 255;
    return out;
};
/**
 * The chunks of a PNG, in order, up to and including IEND. With `onlyCards`, only the text chunks a reader takes cards
 * or assets from (`chara`, `ccv3`, `ccv4`, `chara-ext-asset_…`) are kept: a file of millions of other chunks then
 * costs no object for each (RESULT.audit2 A23). With `"cards"`, the asset chunks are left out too, their text not
 * decoded: `detect` needs none of them (RESULT.kimi C5). Every chunk's CRC is checked either way.
 */
export function readChunks(bytes, onlyCards = false) {
    const wanted = (k) => hasCardText(k) && (onlyCards !== "cards" || !k.startsWith("chara-ext-asset_"));
    if (bytes.length < 8)
        return { ok: false, error: "not a PNG: too short" };
    for (let i = 0; i < 8; i++)
        if (bytes[i] !== PNG_SIGNATURE[i])
            return { ok: false, error: "not a PNG: bad signature" };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks = [];
    let pos = 8, endCrcWrong = false;
    while (pos < bytes.length) {
        if (pos + 12 > bytes.length)
            return { ok: false, error: "truncated chunk header" };
        const len = view.getUint32(pos);
        if (pos + 12 + len > bytes.length)
            return { ok: false, error: "truncated chunk" };
        const typeBytes = bytes.subarray(pos + 4, pos + 8);
        const data = bytes.subarray(pos + 8, pos + 8 + len);
        const type = latin1(typeBytes);
        if (crc32([typeBytes, data]) !== view.getUint32(pos + 8 + len)) {
            // An empty IEND with a wrong CRC is read: it holds nothing a CRC could protect (CHOICES.md, "PNG, damage").
            if (type === "IEND" && len === 0)
                endCrcWrong = true;
            else
                return { ok: false, error: "bad CRC in chunk " + type };
        }
        const chunk = { type, data };
        if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
            const nul = data.indexOf(0);
            if (nul >= 0) {
                chunk.keyword = latin1(data.subarray(0, nul));
                // A text longer than the longest string V8 can hold is left without `text`, as text that doesn't decode:
                // building it would throw and lose every other chunk (RESULT.audit3 B15).
                if (type === "tEXt" && wanted(chunk.keyword) && data.length - nul - 1 <= MAX_STRING)
                    chunk.text = latin1(data.subarray(nul + 1));
                else if (type === "zTXt")
                    chunk.compressed = true;
            }
        }
        if (!onlyCards || (chunk.keyword !== undefined && wanted(chunk.keyword)))
            chunks.push(chunk);
        pos += 12 + len;
        if (type === "IEND")
            break;
    }
    return endCrcWrong ? { ok: true, chunks, endCrcWrong: true } : { ok: true, chunks };
}
export function chunkBytes(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    const typeBytes = toLatin1(type);
    view.setUint32(0, data.length);
    out.set(typeBytes, 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32([typeBytes, data]));
    return out;
}
