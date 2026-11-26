import { Inflate } from "fflate";
import { crc32 } from "./png.js";
import { CardError } from "./types.js";
// The archive is read and written here, not with fflate's `zipSync`/`unzipSync`: those keep entries in a plain
// object, where a path `__proto__` sets the object's prototype in place of an entry. Entries are kept in a `Map`, so
// every path is an ordinary path. fflate still inflates compressed entries.
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 0x1000000;
const u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 0x100000000;
const EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true }); // keeps a leading U+FEFF: a name like `card.json` is not it
const latin1 = (b) => { let s = ""; for (const x of b)
    s += String.fromCharCode(x); return s; };
/** The end of central directory record, searched for from the end: a comment of up to 65,535 bytes may follow it. */
function findEocd(b) {
    for (let e = b.length - 22; e >= 0 && b.length - e <= 22 + 0xffff; e--)
        if (u32(b, e) === EOCD)
            return e;
    return -1;
}
/** The input is fed to the inflater in pieces of this size, so output past the declared size stops it early. */
const INFLATE_STEP = 4096;
/**
 * Inflates raw deflate data whose declared size is `size`. Returns `null` once the output passes `size`, without
 * decoding the rest. A stream that ends early throws; one that ends short of `size` gives what it holds.
 */
function inflateAtMost(data, size) {
    const out = new Uint8Array(size);
    let n = 0, over = false;
    const inflater = new Inflate((chunk) => {
        if (over)
            return;
        if (n + chunk.length > size) {
            over = true;
            return;
        }
        out.set(chunk, n);
        n += chunk.length;
    });
    let at = 0;
    do {
        const end = Math.min(at + INFLATE_STEP, data.length);
        inflater.push(data.subarray(at, end), end === data.length);
        at = end;
    } while (at < data.length && !over);
    return over ? null : out.subarray(0, n);
}
/**
 * Reads a ZIP archive, which may follow other bytes (a JPEG, §4.3). The archive is found from its end of central
 * directory record: the bytes before it are its total size less where the central directory says it starts. So a
 * prefix that happens to hold the bytes of a local file header doesn't matter, and an archive whose offsets were
 * already adjusted for the prefix (`zip -A`) reads too. ZIP64 records are read. Directory entries are left out.
 * An archive is refused when two entries overlap (records sharing one stream would each inflate it again), and when
 * a compressed entry inflates to more than its declared size.
 */
export function readCharx(bytes) {
    try {
        const e = findEocd(bytes);
        if (e < 0)
            return { ok: false, error: "no ZIP end of central directory record found" };
        let count = u16(bytes, e + 10), cdSize = u32(bytes, e + 12), cdOffset = u32(bytes, e + 16), cdEnd = e;
        let zip64 = false;
        const z = e - 20 - 56;
        if (e >= 20 && u32(bytes, e - 20) === LOCATOR64 && z >= 0 && u32(bytes, z) === EOCD64) {
            zip64 = true;
            count = u64(bytes, z + 32);
            cdSize = u64(bytes, z + 40);
            cdOffset = u64(bytes, z + 48);
            cdEnd = z;
        }
        const prefix = cdEnd - cdSize - cdOffset;
        if (prefix < 0)
            return { ok: false, error: "bad ZIP: central directory out of range" };
        const entries = [];
        let p = prefix + cdOffset;
        for (let i = 0; i < count; i++) {
            if (p + 46 > bytes.length || u32(bytes, p) !== CENTRAL)
                return { ok: false, error: "bad ZIP: central directory" };
            const flags = u16(bytes, p + 8), method = u16(bytes, p + 10);
            let packed = u32(bytes, p + 20), size = u32(bytes, p + 24), offset = u32(bytes, p + 42);
            const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
            const nameBytes = bytes.subarray(p + 46, p + 46 + nameLen);
            const name = flags & 0x800 ? utf8.decode(nameBytes) : latin1(nameBytes);
            if (zip64 && (packed === MAX32 || size === MAX32 || offset === MAX32)) {
                // The ZIP64 extra field (id 1) holds, in this order, each of these three that is 0xFFFFFFFF above.
                for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end; x += 4 + u16(bytes, x + 2)) {
                    if (u16(bytes, x) !== 1)
                        continue;
                    let at = x + 4;
                    if (size === MAX32) {
                        size = u64(bytes, at);
                        at += 8;
                    }
                    if (packed === MAX32) {
                        packed = u64(bytes, at);
                        at += 8;
                    }
                    if (offset === MAX32)
                        offset = u64(bytes, at);
                    break;
                }
            }
            p += 46 + nameLen + extraLen + commentLen;
            const local = prefix + offset;
            if (local + 30 > bytes.length || u32(bytes, local) !== LOCAL)
                return { ok: false, error: `bad ZIP: local header of ${name}` };
            const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
            if (start + packed > bytes.length)
                return { ok: false, error: `bad ZIP: ${name} runs past the end` };
            if (method !== 0 && method !== 8)
                return { ok: false, error: `bad ZIP: unknown compression method ${method} for ${name}` };
            entries.push({ name, method, local, start, packed, size });
        }
        // Each entry spans its local header and its data. Sorted by where they start (ties keep the directory's order),
        // an entry that starts before the previous one ends overlaps it.
        const spans = entries.map((it, i) => ({ it, i })).sort((a, b) => a.it.local - b.it.local || a.i - b.i);
        for (let k = 1; k < spans.length; k++) {
            const before = spans[k - 1].it, it = spans[k].it;
            if (it.local < before.start + before.packed)
                return { ok: false, error: `bad ZIP: ${it.name} overlaps another entry` };
        }
        const files = new Map();
        for (const { name, method, start, packed, size } of entries) {
            const data = bytes.subarray(start, start + packed);
            let content;
            if (method === 0)
                content = data.slice();
            else {
                const inflated = inflateAtMost(data, size);
                if (inflated === null)
                    return { ok: false, error: `bad ZIP: ${name} is larger than its declared size` };
                content = inflated;
            }
            if (!name.endsWith("/"))
                files.set(name, content);
        }
        return { ok: true, files };
    }
    catch (err) {
        return { ok: false, error: `bad ZIP: ${err instanceof Error ? err.message : String(err)}` };
    }
}
const put16 = (b, i, v) => { b[i] = v & 0xff; b[i + 1] = (v >>> 8) & 0xff; };
const put32 = (b, i, v) => { put16(b, i, v & 0xffff); put16(b, i + 2, v >>> 16); };
/** 1980-01-01 in MS-DOS form: (year − 1980) << 9 | month << 5 | day. The time, 00:00:00, is 0. */
const DOS_DATE = (1 << 5) | 1;
/**
 * Writes a ZIP archive of stored (uncompressed) files, in the order given, with the fixed time 1980-01-01 00:00 on
 * every entry, so the same files give the same bytes in any time zone. A path is written as UTF-8, flagged as such
 * when it isn't ASCII. Throws `CardError` for a path given twice. The layout is the one fflate's `zipSync` writes
 * with `level: 0`.
 */
export function writeCharx(files) {
    const entries = new Map();
    for (const [path, bytes] of files) {
        if (entries.has(path))
            throw new CardError(`duplicate path in archive: ${path}`);
        entries.set(path, bytes);
    }
    const enc = new TextEncoder();
    const items = [...entries].map(([path, data]) => {
        const name = enc.encode(path);
        if (name.length > 0xffff)
            throw new CardError(`path too long for a ZIP archive: ${path.slice(0, 40)}…`);
        return { name, data, crc: crc32([data]), utf8: name.length !== path.length };
    });
    let localSize = 0, centralSize = 0;
    for (const it of items) {
        localSize += 30 + it.name.length + it.data.length;
        centralSize += 46 + it.name.length;
    }
    if (localSize + centralSize > MAX32 || items.length > 0xffff)
        throw new CardError("archive too large: ZIP64 is not written");
    const out = new Uint8Array(localSize + centralSize + 22);
    const header = (at, it, central, offset) => {
        put32(out, at, central ? CENTRAL : LOCAL);
        at += 4;
        if (central) {
            put16(out, at, 20);
            at += 2;
        } // version made by: 2.0, MS-DOS
        put16(out, at, 20); // version needed: 2.0
        put16(out, at + 2, it.utf8 ? 0x800 : 0); // flags: bit 11, a UTF-8 name
        put16(out, at + 4, 0); // method: stored
        put16(out, at + 6, 0);
        put16(out, at + 8, DOS_DATE); // time, date
        put32(out, at + 10, it.crc);
        put32(out, at + 14, it.data.length);
        put32(out, at + 18, it.data.length);
        put16(out, at + 22, it.name.length);
        put16(out, at + 24, 0);
        at += 26;
        if (central) {
            put32(out, at + 10, offset);
            at += 14;
        } // comment, disk, attributes: 0; then the offset
        out.set(it.name, at);
        return at + it.name.length;
    };
    let at = 0;
    const offsets = [];
    for (const it of items) {
        offsets.push(at);
        at = header(at, it, false, 0);
        out.set(it.data, at);
        at += it.data.length;
    }
    items.forEach((it, i) => { at = header(at, it, true, offsets[i]); });
    put32(out, at, EOCD);
    put16(out, at + 8, items.length);
    put16(out, at + 10, items.length);
    put32(out, at + 12, centralSize);
    put32(out, at + 16, localSize);
    return out;
}
