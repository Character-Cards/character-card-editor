import { deflateSync } from "fflate";
import { crc32 } from "@ccedit/core";

const MAX32 = 0xffffffff;

/** One member: its path, its bytes, and the deflate level (0 stores it; undefined is fflate's default, 6). */
export type ZipEntry = readonly [path: string, data: Uint8Array, level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | undefined];

/**
 * A ZIP archive of `entries`, in their order, byte for byte what fflate's `zipSync` writes for an object of the same
 * members (local headers with sizes and CRC, no data descriptors, version 2.0, bit 11 for a name that isn't ASCII,
 * the date `mtime` in local time). It takes a list, not an object: V8 hashes a property name longer than 16,383
 * characters by its length alone, so an object of many long member names (a backup of long asset URIs) costs their
 * number squared (phase 19). Throws for a name over 65,535 bytes or a date outside 1980–2099, as zipSync does. The
 * caller gives each path once.
 *
 * More than 65,535 members don't fit the end record's 16-bit counts, which zipSync truncates silently (a reader then
 * sees only the count mod 65,536): here the archive gets ZIP64's end record and locator, which core's reader takes
 * (unzipMembers), with the true count. A member, an offset or a central directory of 4 GiB or more is refused, not
 * written in ZIP64 (no browser holds such an archive in one array).
 */
export function zipEntries(entries: readonly ZipEntry[], mtime: Date = new Date()): Uint8Array {
  const year = mtime.getFullYear() - 1980;
  if (year < 0 || year > 119) throw new Error("The date can't be written in a ZIP archive (1980 to 2099).");
  const dosTime = ((year << 25) | ((mtime.getMonth() + 1) << 21) | (mtime.getDate() << 16) | (mtime.getHours() << 11)
    | (mtime.getMinutes() << 5) | (mtime.getSeconds() >> 1)) >>> 0;
  const encoder = new TextEncoder();
  const items = entries.map(([path, data, level]) => {
    const name = encoder.encode(path);
    if (name.length > 0xffff) throw new Error(`The member name ${JSON.stringify(path.slice(0, 40))}… is too long for a ZIP archive.`);
    const stored = level === 0;
    return { name, utf8: name.length !== path.length, method: stored ? 0 : 8, size: data.length, crc: crc32(data), packed: stored ? data : deflateSync(data, level === undefined ? {} : { level }) };
  });
  let localSize = 0;
  let centralSize = 0;
  for (const it of items) {
    localSize += 30 + it.name.length + it.packed.length;
    centralSize += 46 + it.name.length;
  }
  const tooLarge = items.some((it) => it.size >= MAX32 || it.packed.length >= MAX32) || localSize >= MAX32 || centralSize >= MAX32;
  if (tooLarge) throw new Error("The archive would reach 4 GiB, more than a ZIP archive without ZIP64 sizes holds; it was not written.");
  const zip64 = items.length > 0xffff;
  const out = new Uint8Array(localSize + centralSize + (zip64 ? 56 + 20 : 0) + 22);
  const view = new DataView(out.buffer);
  const header = (at: number, it: (typeof items)[number], offset: number | undefined): number => {
    view.setUint32(at, offset === undefined ? 0x04034b50 : 0x02014b50, true);
    at += 4;
    if (offset !== undefined) {
      view.setUint16(at, 20, true); // version made by: 2.0, MS-DOS
      at += 2;
    }
    view.setUint16(at, 20, true); // version needed: 2.0
    view.setUint16(at + 2, it.utf8 ? 0x800 : 0, true);
    view.setUint16(at + 4, it.method, true);
    view.setUint32(at + 6, dosTime, true);
    view.setUint32(at + 10, it.crc, true);
    view.setUint32(at + 14, it.packed.length, true);
    view.setUint32(at + 18, it.size, true);
    view.setUint16(at + 22, it.name.length, true);
    view.setUint16(at + 24, 0, true); // no extra field
    at += 26;
    if (offset !== undefined) {
      view.setUint32(at + 10, offset, true); // after the comment length, disk and attributes, all 0
      at += 14;
    }
    out.set(it.name, at);
    return at + it.name.length;
  };
  let at = 0;
  const offsets: number[] = [];
  for (const it of items) {
    offsets.push(at);
    at = header(at, it, undefined);
    out.set(it.packed, at);
    at += it.packed.length;
  }
  items.forEach((it, i) => {
    at = header(at, it, offsets[i]!);
  });
  if (zip64) {
    // The ZIP64 end of central directory record (56 bytes, version 4.5), then its locator; the classic end record
    // below says 0xFFFF entries, which tells a reader to look for them.
    const end64 = at;
    view.setUint32(at, 0x06064b50, true);
    view.setBigUint64(at + 4, 44n, true); // the size of the rest of the record
    view.setUint16(at + 12, 45, true);
    view.setUint16(at + 14, 45, true);
    view.setBigUint64(at + 24, BigInt(items.length), true); // entries on this disk; disks 0 at +16 and +20
    view.setBigUint64(at + 32, BigInt(items.length), true);
    view.setBigUint64(at + 40, BigInt(centralSize), true);
    view.setBigUint64(at + 48, BigInt(localSize), true);
    at += 56;
    view.setUint32(at, 0x07064b50, true);
    view.setBigUint64(at + 8, BigInt(end64), true); // the disk at +4 is 0
    view.setUint32(at + 16, 1, true); // one disk
    at += 20;
  }
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, zip64 ? 0xffff : items.length, true);
  view.setUint16(at + 10, zip64 ? 0xffff : items.length, true);
  view.setUint32(at + 12, centralSize, true);
  view.setUint32(at + 16, localSize, true);
  return out;
}
