/**
 * Copied from packages/ts/core/src/png.ts (not part of the core's public API), unchanged in behaviour: the whole
 * module, with `chunkBytes` exported for the tests. The export's PNG writer is the core's `writePngWithText`, which
 * removes the card chunks of every text kind and the `chara-ext-asset_` chunks (ruling R13).
 */
import { CardError } from "character-card-specs";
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
/** The CRC-32 of `b[from..to)`: a chunk's type and data lie together, so no view of either is made for it. */
function crcOf(b, from, to) {
    let c = 0xffffffff;
    for (let i = from; i < to; i++)
        c = CRC_TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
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
/** The most chunks of a writer's picture; a PNG with more is refused (CHOICES.md, "PNG chunks"). */
const MAX_CHUNKS = 1_000_000;
/** The most card chunks a reader keeps; a PNG with more is refused. Only the first of each keyword is parsed, but each
 * kept costs `detect` about 500 bytes, so a million of them in a 17 MB file came to 507 MB (RESULT.audit7 T4). */
const MAX_CARD_CHUNKS = 100_000;
/** The most asset chunks a reader keeps. Each costs about 1 KB once kept and decoded, an empty one too, so a million
 * of them in a 31 MB file came to 1.5 GB (RESULT.audit6 M3). */
const MAX_ASSET_CHUNKS = 100_000;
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
/** Chunk types, as the big-endian numbers their four bytes are. */
const IEND = 0x49454e44, TEXT = 0x74455874, ZTXT = 0x7a545874, ITXT = 0x69545874;
const CCV = toLatin1("ccv"), CHARA = toLatin1("chara"), ASSET_PREFIX = toLatin1("chara-ext-asset_");
const startsWith = (b, at, end, word) => {
    if (end - at < word.length)
        return false;
    for (let i = 0; i < word.length; i++)
        if (b[at + i] !== word[i])
            return false;
    return true;
};
/**
 * Where the keyword of a text chunk's data `b[start..end)` ends (its NUL), when it is a card keyword (`chara`, `ccv3`,
 * `ccv4`) or an asset keyword (`chara-ext-asset_…`); -1 for any other data. Told from the bytes, so nothing is built
 * for a chunk a reader doesn't keep, nor for one past a cap (RESULT.audit6 M3).
 */
function cardKeywordEnd(b, start, end) {
    if (startsWith(b, start, end, CCV)) {
        return start + 4 < end && (b[start + 3] === 0x33 || b[start + 3] === 0x34) && b[start + 4] === 0 ? start + 4 : -1;
    }
    if (!startsWith(b, start, end, CHARA))
        return -1;
    if (b[start + 5] === 0 && start + 5 < end)
        return start + 5;
    if (!startsWith(b, start, end, ASSET_PREFIX))
        return -1;
    // A keyword longer than the longest string V8 can hold is no keyword (RESULT.audit5 L1): building it would throw.
    for (let i = start + ASSET_PREFIX.length; i < end && i - start <= MAX_STRING; i++)
        if (b[i] === 0)
            return i;
    return -1;
}
/** The refusal of a PNG past a cap, which the text names. */
const tooMany = (cap, what) => ({ ok: false, error: `bad PNG: more than ${cap} ${what}` });
/**
 * Why a writer refuses a picture's chunks, or undefined when it takes them: the first must be an IHDR of 13 bytes, as
 * in every PNG. Without it, the file written was no PNG, though the readers here read it (RESULT.audit6 L3).
 */
export function pictureError(chunks) {
    const first = chunks[0];
    if (first !== undefined && first.type === "IHDR" && first.data.length === 13)
        return undefined;
    return "bad PNG: its first chunk is not a 13-byte IHDR";
}
/**
 * The chunks of a PNG, in order, up to and including IEND. With `onlyCards`, only the text chunks a reader takes cards
 * or assets from (`chara`, `ccv3`, `ccv4`, `chara-ext-asset_…`) are kept: a file of millions of other chunks then
 * costs no object for each (RESULT.audit2 A23). With `"cards"`, the asset chunks are left out too, their text not
 * decoded: `detect` needs none of them (RESULT.kimi C5). Every chunk's CRC is checked either way. A reader's card
 * chunks are capped, and its asset chunks apart from them; without `onlyCards`, the chunks of any kind are.
 */
export function readChunks(bytes, onlyCards = false) {
    if (bytes.length < 8)
        return { ok: false, error: "not a PNG: too short" };
    for (let i = 0; i < 8; i++)
        if (bytes[i] !== PNG_SIGNATURE[i])
            return { ok: false, error: "not a PNG: bad signature" };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks = [];
    let pos = 8, endCrcWrong = false, cards = 0, assets = 0;
    while (pos < bytes.length) {
        if (pos + 12 > bytes.length)
            return { ok: false, error: "truncated chunk header" };
        const len = view.getUint32(pos);
        if (pos + 12 + len > bytes.length)
            return { ok: false, error: "truncated chunk" };
        const code = view.getUint32(pos + 4), start = pos + 8, end = start + len;
        if (crcOf(bytes, pos + 4, end) !== view.getUint32(end)) {
            // An empty IEND with a wrong CRC is read: it holds nothing a CRC could protect (CHOICES.md, "PNG, damage").
            if (code === IEND && len === 0)
                endCrcWrong = true;
            else
                return { ok: false, error: "bad CRC in chunk " + latin1(bytes.subarray(pos + 4, start)) };
        }
        const isText = code === TEXT || code === ZTXT || code === ITXT;
        if (!onlyCards) {
            if (chunks.length >= MAX_CHUNKS)
                return tooMany(MAX_CHUNKS, "chunks");
            const data = bytes.subarray(start, end);
            const chunk = { type: latin1(bytes.subarray(pos + 4, start)), data };
            // A keyword longer than the longest string V8 can hold is no keyword (RESULT.audit5 L1): building it would throw.
            const nul = isText ? data.indexOf(0) : -1;
            if (nul >= 0 && nul <= MAX_STRING) {
                chunk.keyword = latin1(data.subarray(0, nul));
                // A text longer than the longest string V8 can hold is left without `text`, as text that doesn't decode:
                // building it would throw and lose every other chunk (RESULT.audit3 B15).
                const wanted = code === TEXT && hasCardText(chunk.keyword) && len - nul - 1 <= MAX_STRING;
                if (wanted)
                    chunk.text = latin1(data.subarray(nul + 1));
                else if (code === ZTXT)
                    chunk.compressed = true;
            }
            chunks.push(chunk);
        }
        else if (isText) {
            const nul = cardKeywordEnd(bytes, start, end);
            const asset = nul - start >= ASSET_PREFIX.length;
            if (nul >= 0 && !(asset && onlyCards === "cards")) {
                // Each kept chunk costs an object and its strings, so a reader's are capped, and counted before any of that
                // is built (RESULT.audit5 M11; RESULT.audit6 M3).
                if (asset && assets++ >= MAX_ASSET_CHUNKS)
                    return tooMany(MAX_ASSET_CHUNKS, "asset chunks");
                if (!asset && cards++ >= MAX_CARD_CHUNKS)
                    return tooMany(MAX_CARD_CHUNKS, "card chunks");
                const type = code === TEXT ? "tEXt" : code === ZTXT ? "zTXt" : "iTXt";
                const chunk = { type, data: bytes.subarray(start, end), keyword: latin1(bytes.subarray(start, nul)) };
                // As above (RESULT.audit3 B15): a text too long for a string is left out.
                if (code === TEXT && end - nul - 1 <= MAX_STRING)
                    chunk.text = latin1(bytes.subarray(nul + 1, end));
                else if (code === ZTXT)
                    chunk.compressed = true;
                chunks.push(chunk);
            }
        }
        pos += 12 + len;
        if (code === IEND)
            break;
    }
    return endCrcWrong ? { ok: true, chunks, endCrcWrong: true } : { ok: true, chunks };
}
function isCardKeyword(keyword, dropAssets) {
    // In any letter case (A to Z): SillyTavern matches keywords so, and takes the first `ccv3` it finds, so a picture's
    // `CCV3` chunk kept ahead of the new one would be the card it reads (RESULT.audit5 M8).
    // Only the first 16 characters are folded, the longest any of these is: a keyword may be as long as the file.
    const k = keyword.slice(0, 16).replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
    return k === "chara" || k === "ccv3" || k === "ccv4" || (dropAssets && k.startsWith("chara-ext-asset_"));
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
/** Rewrites a PNG: drops existing card text chunks (and `chara-ext-asset_` chunks unless dropAssets is false), writes the new tEXt chunks just before IEND. Throws only on a bad picture, as one whose first chunk isn't a 13-byte IHDR is (RESULT.audit6 L3). */
export function writePngWithText(picture, texts, dropAssets = true) {
    const r = readChunks(picture);
    if (!r.ok)
        throw new CardError(r.error);
    const bad = pictureError(r.chunks);
    if (bad !== undefined)
        throw new CardError(bad);
    const out = [PNG_SIGNATURE];
    const fresh = texts.map(t => {
        const k = toLatin1(t.keyword), v = toLatin1(t.text);
        const data = new Uint8Array(k.length + 1 + v.length);
        data.set(k, 0);
        data.set(v, k.length + 1);
        return chunkBytes("tEXt", data);
    });
    let wrote = false;
    for (const c of r.chunks) {
        if (c.keyword !== undefined && isCardKeyword(c.keyword, dropAssets))
            continue;
        if (c.type === "IEND") {
            out.push(...fresh);
            wrote = true;
        }
        out.push(chunkBytes(c.type, c.data));
    }
    if (!wrote)
        out.push(...fresh, chunkBytes("IEND", new Uint8Array(0)));
    let total = 0;
    for (const p of out)
        total += p.length;
    const result = new Uint8Array(total);
    let at = 0;
    for (const p of out) {
        result.set(p, at);
        at += p.length;
    }
    return result;
}
