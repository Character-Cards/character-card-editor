/**
 * Copied from packages/ts/core/src/charx.ts (not part of the core's public API), unchanged in behaviour: the ZIP
 * writer and the constants it uses.
 */
import { CardError } from "character-card-specs";
import { NameMap } from "./names.js";
import { crc32 } from "./png.js";
// oxlint-disable-next-line no-unused-vars -- EOCD64 and LOCATOR64 are the reader's: the line is the core's (test/drift.test.ts)
const EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOCATOR64 = 0x07064b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;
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
