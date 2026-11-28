import { errorText } from "./json.js";
import { NameMap, NameSet } from "./names.js";
import { crc32 } from "./png.js";
import { CardError } from "./types.js";
// The archive is read and written here, not with fflate's `zipSync`/`unzipSync`: those keep entries in a plain
// object, where a path `__proto__` sets the object's prototype in place of an entry. Entries are kept in a `NameMap`
// (a `Map` whose cost doesn't grow with long names of one length: names.ts; RESULT.audit6 review R4), so every path is
// an ordinary path. Compressed entries are inflated here too, with zlib's rules (`inflateRaw`).
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 0x1000000;
const u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 0x100000000;
const EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true }); // keeps a leading U+FEFF: a name like `card.json` is not it
/** Latin-1 text of a name, built from slices: one join per byte kept every rope cell alive (RESULT.audit2 A13). */
const latin1 = (b) => {
    const parts = [];
    for (let i = 0; i < b.length; i += 0x8000)
        parts.push(String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)));
    return parts.join("");
};
/** The end of central directory record, searched for from the end: a comment of up to 65,535 bytes may follow it. */
function findEocd(b) {
    for (let e = b.length - 22; e >= 0 && b.length - e <= 22 + 0xffff; e--)
        if (u32(b, e) === EOCD)
            return e;
    return -1;
}
// A raw deflate decoder (RFC 1951) that refuses what zlib refuses, so the two libraries read the same archives:
// Python uses zlib, and fflate accepted streams zlib refuses (RESULT.audit5 M1). It refuses
// - a stored block whose NLEN isn't the complement of LEN;
// - a code-length code that is incomplete or over-subscribed, and a literal/length or distance code that is
//   over-subscribed, or incomplete unless it is a single code of one bit;
// - more than 286 length or 30 distance codes, a missing end-of-block code, a bad repeat in the code lengths;
// - the length symbols 286 and 287, the distance codes 30 and 31, a distance past the output, and a stream that ends
//   before its final block.
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
    4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const FAST_BITS = 9;
/** The tables of a code of up to `symbols` symbols, for `add` and `huffman` to fill, any number of times. */
const tables = (symbols) => ({
    count: new Uint16Array(16), offs: new Uint16Array(16), symbol: new Uint16Array(symbols),
    fast: new Int32Array(1 << FAST_BITS), bits: 0,
    coded: new Uint16Array(symbols), next: 0, same: true, built: -1,
});
class InflateError extends Error {
}
/** Gives `symbol` a code of `length` bits (1 to 15) in the code `h` is to hold next. The symbols come in rising
 * order, after `h.next = 0; h.same = true`, and `huffman` then builds the code. A symbol without a code isn't given. */
function add(h, symbol, length) {
    const entry = (symbol << 4) | length;
    if (h.coded[h.next] !== entry) {
        h.coded[h.next] = entry;
        h.same = false;
    }
    h.next++;
}
/**
 * Builds in `h` the code of the symbols given to `add`. `incomplete` is "single" (only one code of one bit may be
 * incomplete) or "refuse". The tables are the caller's, filled again for each block, and the lookup table is filled
 * only as far as the longest code needs: a stream of empty dynamic blocks, 90 bits each, otherwise cost four new
 * arrays and 512 entries for each of a block's three codes (RESULT.audit6 M2). Two more things keep a block's cost to
 * the codes it has. The tables are built from the symbols that have a code, with no pass over those that have none.
 * And when the symbols and lengths are the ones the tables were last built from, nothing is built: the code is the
 * same one, and it was not refused then. `built` is -1 while a code is being built, so a refused code is never
 * taken for a built one.
 */
function huffman(h, incomplete) {
    const { count, offs, symbol, fast, coded } = h, n = h.next;
    if (h.same && n === h.built)
        return h;
    h.built = -1;
    count.fill(0);
    for (let i = 0; i < n; i++)
        count[coded[i] & 15]++;
    let left = 1, max = 0;
    for (let len = 1; len <= 15; len++) {
        left = left * 2 - count[len];
        if (left < 0)
            throw new InflateError("over-subscribed code");
        if (count[len] > 0)
            max = len;
    }
    if (left > 0 && max > 0 && (incomplete === "refuse" || max !== 1))
        throw new InflateError("incomplete code");
    if (max === 0 && incomplete === "refuse")
        throw new InflateError("incomplete code");
    offs[1] = 0;
    for (let len = 1; len < 15; len++)
        offs[len + 1] = offs[len] + count[len];
    for (let i = 0; i < n; i++)
        symbol[offs[coded[i] & 15]++] = coded[i] >> 4;
    // No code is longer than `max`, so a table indexed by `bits` bits tells as much as one indexed by FAST_BITS.
    const bits = Math.min(max, FAST_BITS);
    fast.fill(-1, 0, 1 << bits);
    let code = 0, k = 0;
    for (let len = 1; len <= bits; len++) {
        for (let j = 0; j < count[len]; j++, k++, code++) {
            let r = 0; // the code's bits reversed: the stream sends a code's first bit first
            for (let b = 0; b < len; b++)
                r |= ((code >> b) & 1) << (len - 1 - b);
            for (let fill = r; fill < 1 << bits; fill += 1 << len)
                fast[fill] = (symbol[k] << 4) | len;
        }
        code <<= 1;
    }
    h.bits = bits;
    h.built = n;
    return h;
}
let fixedCodes;
function fixed() {
    if (fixedCodes === undefined) {
        const lit = tables(288), dist = tables(32);
        for (let i = 0; i < 288; i++)
            add(lit, i, i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
        for (let i = 0; i < 32; i++)
            add(dist, i, 5);
        fixedCodes = [huffman(lit, "single"), huffman(dist, "single")];
    }
    return fixedCodes;
}
/**
 * Inflates raw deflate data whose declared size is `size`. Returns `null` once the output passes `size`, without
 * decoding the rest. A damaged stream, one that ends early among them, throws; one that ends short of `size` gives
 * what it holds. The output grows by doubling up to `size`, then is copied once to its real length.
 */
function inflateAtMost(data, size) {
    let pos = 0, buf = 0, cnt = 0;
    const need = (n) => {
        while (cnt < n) {
            if (pos >= data.length)
                throw new InflateError("unexpected end of compressed data");
            buf |= data[pos++] << cnt;
            cnt += 8;
        }
    };
    const bits = (n) => { need(n); const v = buf & ((1 << n) - 1); buf >>>= n; cnt -= n; return v; };
    let out = new Uint8Array(Math.min(size, 1 << 16)), n = 0;
    const room = (k) => {
        if (n + k > size)
            return false;
        if (n + k > out.length) {
            const bigger = new Uint8Array(Math.min(size, Math.max(n + k, out.length * 2)));
            bigger.set(out.subarray(0, n));
            out = bigger;
        }
        return true;
    };
    const decode = (h) => {
        while (cnt < 15 && pos < data.length) {
            buf |= data[pos++] << cnt;
            cnt += 8;
        }
        const e = h.fast[buf & ((1 << h.bits) - 1)];
        if (e >= 0 && (e & 15) <= cnt) {
            buf >>>= e & 15;
            cnt -= e & 15;
            return e >> 4;
        }
        let code = 0, first = 0, index = 0; // canonical decoding, a bit at a time (puff.c)
        for (let len = 1; len <= 15; len++) {
            code |= bits(1);
            const c = h.count[len];
            if (code - c < first)
                return h.symbol[index + (code - first)];
            index += c;
            first = (first + c) << 1;
            code <<= 1;
        }
        throw new InflateError("invalid code");
    };
    // A dynamic block's three codes and the lengths of its code-length code, made at the first such block and used
    // again by every later one of this call (RESULT.audit6 M2).
    let dyn;
    for (let last = 0; !last;) {
        last = bits(1);
        const type = bits(2);
        if (type === 0) {
            // Stored: to the next byte boundary, then LEN and NLEN; the whole bytes already in the buffer go back.
            buf >>>= cnt & 7;
            cnt -= cnt & 7;
            pos -= cnt >> 3;
            buf = 0;
            cnt = 0;
            if (pos + 4 > data.length)
                throw new InflateError("unexpected end of compressed data");
            const len = data[pos] | (data[pos + 1] << 8), nlen = data[pos + 2] | (data[pos + 3] << 8);
            if (len !== (~nlen & 0xffff))
                throw new InflateError("invalid stored block lengths");
            pos += 4;
            if (pos + len > data.length)
                throw new InflateError("unexpected end of compressed data");
            if (!room(len))
                return null;
            out.set(data.subarray(pos, pos + len), n);
            n += len;
            pos += len;
            continue;
        }
        let lit, dist;
        if (type === 1)
            [lit, dist] = fixed();
        else if (type === 2) {
            const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
            if (hlit > 286 || hdist > 30)
                throw new InflateError("too many length or distance symbols");
            dyn ??= { cl: new Uint8Array(19), clCode: tables(19), lit: tables(286), dist: tables(30) };
            const { cl } = dyn;
            cl.fill(0);
            for (let i = 0; i < hclen; i++)
                cl[CODE_ORDER[i]] = bits(3);
            const clCode = dyn.clCode;
            clCode.next = 0;
            clCode.same = true;
            for (let i = 0; i < 19; i++)
                if (cl[i] !== 0)
                    add(clCode, i, cl[i]);
            huffman(clCode, "refuse");
            // The hlit + hdist code lengths, kept only as the symbols that have a code (`add`): a run of zeros costs
            // nothing but its count. `prev` is the length before `i`, for a repeat, and `end` whether 256 has a code.
            lit = dyn.lit;
            dist = dyn.dist;
            lit.next = 0;
            lit.same = true;
            dist.next = 0;
            dist.same = true;
            let prev = 0, end = false;
            for (let i = 0; i < hlit + hdist;) {
                const sym = decode(clCode);
                let len = 0, rep = 1;
                if (sym < 16)
                    len = sym;
                else if (sym === 16) {
                    if (i === 0)
                        throw new InflateError("invalid bit length repeat");
                    len = prev;
                    rep = 3 + bits(2);
                }
                else if (sym === 17)
                    rep = 3 + bits(3);
                else
                    rep = 11 + bits(7);
                if (i + rep > hlit + hdist)
                    throw new InflateError("invalid bit length repeat");
                if (len !== 0) {
                    for (let j = i; j < i + rep; j++) {
                        if (j < hlit)
                            add(lit, j, len);
                        else
                            add(dist, j - hlit, len);
                    }
                    if (i <= 256 && 256 < i + rep)
                        end = true;
                }
                prev = len;
                i += rep;
            }
            if (!end)
                throw new InflateError("invalid code -- missing end-of-block");
            huffman(lit, "single");
            huffman(dist, "single");
        }
        else
            throw new InflateError("invalid block type");
        for (;;) {
            const sym = decode(lit);
            if (sym < 256) {
                if (!room(1))
                    return null;
                out[n++] = sym;
                continue;
            }
            if (sym === 256)
                break;
            if (sym > 285)
                throw new InflateError("invalid literal/length code");
            const len = LENGTH_BASE[sym - 257] + bits(LENGTH_EXTRA[sym - 257]);
            const ds = decode(dist);
            if (ds > 29)
                throw new InflateError("invalid distance code");
            const d = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
            if (d > n)
                throw new InflateError("invalid distance too far back");
            if (!room(len))
                return null;
            for (let j = 0; j < len; j++, n++)
                out[n] = out[n - d];
        }
    }
    return out.slice(0, n);
}
/**
 * The `maxTotalBytes` option, or the default. Anything but a number from 0 up (NaN, a string from a failed parse)
 * throws `TypeError`: it is a mistake in the caller, and NaN would otherwise pass every size check.
 */
export function checkedMax(max) {
    return checkedLimit("maxTotalBytes", max, DEFAULT_MAX_TOTAL_BYTES);
}
/** A size option, or its default; anything but a number from 0 up throws `TypeError` (see `checkedMax`). */
export function checkedLimit(name, value, fallback) {
    if (value === undefined)
        return fallback;
    // oxlint-disable-next-line typescript/no-base-to-string -- the caller's own option, shown as String() shows it
    if (typeof value !== "number" || !(value >= 0))
        throw new TypeError(`${name} must be a number from 0 up, not ${String(value)}`);
    return value;
}
/** The default limit on the bytes an archive's files hold once inflated (packages/CHOICES.md, "CHARX, size limit"). */
export const DEFAULT_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
/** The most entries an archive may hold; more is refused (CHOICES.md, "CHARX, size limit"). Each costs `read` about
 * 1.4 KB, so a million of them, an 88 MB file, took 1.4 GB (RESULT.audit7 T3). */
export const MAX_ENTRIES = 100_000;
/**
 * The most bytes a deflated entry of the declared size `size` may be packed into; one with more is refused before
 * anything is inflated (CHOICES.md, "CHARX, size limit"). Deflate makes data it can't compress larger by little: zlib
 * at its worst (fixed codes only, each byte 9 bits) by an eighth and a few bytes, and stored blocks by 5 bytes each.
 * A quarter and 1,024 bytes leave room past that for an encoder's flushes. Without it, an entry declaring 0 bytes could
 * hold megabytes of empty blocks to decode: 32 MB took 7.8 s (RESULT.audit7 T5).
 */
export const maxPacked = (size) => size + Math.floor(size / 4) + 1024;
/**
 * Reads a ZIP archive, which may follow other bytes (a JPEG, §4.3). The archive is found from its end of central
 * directory record: the bytes before it are its total size less where the central directory says it starts. So a
 * prefix that happens to hold the bytes of a local file header doesn't matter, and an archive whose offsets were
 * already adjusted for the prefix (`zip -A`) reads too. ZIP64 records are read. Directory entries are left out.
 * An archive is refused when two entries overlap (records sharing one stream would each inflate it again), when
 * a compressed entry inflates to more than its declared size or is packed into more bytes than deflate needs for
 * that size (`maxPacked`), and when its files hold more than `maxTotalBytes` (the last two checked from the central
 * directory, before anything is inflated).
 */
export function readCharx(bytes, options = {}) {
    const max = checkedMax(options.maxTotalBytes); // throws for a bad option, before the try
    // Before the try as well: inside it, this TypeError came back as a `bad ZIP` result (RESULT.audit6 L4).
    if (options.only !== undefined && !Array.isArray(options.only))
        throw new TypeError("only must be an array of paths");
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
        // Each entry costs an object, so the count is capped (CHOICES.md, "CHARX, size limit"; RESULT.audit3 B16).
        if (!(count <= MAX_ENTRIES))
            return { ok: false, error: `bad ZIP: more than ${MAX_ENTRIES} entries` };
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
                // Each field must lie inside the extra field and the file: read past the end, a value would be NaN, and NaN
                // passes every size check (CHOICES.md, "CHARX, size limit").
                const need = 8 * [size, packed, offset].filter(v => v === MAX32).length;
                for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end; x += 4 + u16(bytes, x + 2)) {
                    if (u16(bytes, x) !== 1)
                        continue;
                    if (end > bytes.length || x + 4 + u16(bytes, x + 2) > end || u16(bytes, x + 2) < need) {
                        return { ok: false, error: `bad ZIP: ZIP64 field of ${name}` };
                    }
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
            if (p > bytes.length || ![size, packed, offset].every(Number.isFinite) || (zip64 && [size, packed, offset].includes(MAX32))) {
                return { ok: false, error: `bad ZIP: central directory entry of ${name}` };
            }
            const local = prefix + offset;
            if (local + 30 > bytes.length || u32(bytes, local) !== LOCAL)
                return { ok: false, error: `bad ZIP: local header of ${name}` };
            const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
            if (start + packed > bytes.length)
                return { ok: false, error: `bad ZIP: ${name} runs past the end` };
            if (method !== 0 && method !== 8)
                return { ok: false, error: `bad ZIP: unknown compression method ${method} for ${name}` };
            if (method === 8 && packed > maxPacked(size)) {
                return { ok: false, error: `bad ZIP: ${name} has more compressed data than its declared size allows` };
            }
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
        // A stored file holds its packed bytes; a deflated one at most its declared size.
        let total = 0;
        for (const it of entries)
            if (!it.name.endsWith("/"))
                total += it.method === 0 ? it.packed : it.size;
        if (!(total <= max))
            return { ok: false, error: `archive too large: its files hold ${total} bytes, more than ${max}` };
        /** One file's bytes, or null when it inflates past its declared size. */
        const content = (it) => {
            const data = bytes.subarray(it.start, it.start + it.packed);
            return it.method === 0 ? data.slice() : inflateAtMost(data, it.size);
        };
        // A NameSet: even a lookup of a long name in a small Set costs V8 a comparison with every long name of that
        // length looked up before (names.ts). Every entry name is a string, so no other item of `only` could match.
        const only = options.only === undefined ? undefined : new NameSet(options.only.filter(n => typeof n === "string"));
        const files = new NameMap();
        for (const it of entries) {
            if (it.name.endsWith("/") || (only !== undefined && !only.has(it.name)))
                continue;
            const c = content(it);
            if (c === null)
                return { ok: false, error: `bad ZIP: ${it.name} is larger than its declared size` };
            files.set(it.name, c);
        }
        const names = [...new NameSet(entries.filter(it => !it.name.endsWith("/")).map(it => it.name))];
        const sizes = new NameMap();
        const byName = new NameMap();
        for (const it of entries) {
            if (it.name.endsWith("/"))
                continue;
            sizes.set(it.name, Math.max(sizes.get(it.name) ?? 0, it.method === 0 ? it.packed : it.size));
            const list = byName.get(it.name);
            if (list)
                list.push(it);
            else
                byName.set(it.name, [it]);
        }
        const inflate = (want) => {
            const out = new NameMap(), failed = new NameSet();
            for (const n of new NameSet(want)) {
                for (const it of byName.get(n) ?? []) {
                    let c = null;
                    try {
                        c = content(it);
                    }
                    catch {
                        c = null;
                    }
                    if (c === null) {
                        failed.add(n);
                        out.delete(n);
                        break;
                    }
                    out.set(n, c); // a path given twice keeps the last file's bytes
                }
            }
            return { files: out, failed };
        };
        return { ok: true, files, names, sizes, inflate };
    }
    catch (err) {
        return { ok: false, error: `bad ZIP: ${errorText(err)}` };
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
    const entries = new NameMap();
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
