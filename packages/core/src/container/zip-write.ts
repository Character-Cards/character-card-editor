import { WriteError } from "../errors.ts";
import { crc32 } from "./png.ts";

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const MAX32 = 0xffffffff;
/** 1980-01-01 in MS-DOS form, (year − 1980) << 9 | month << 5 | day; the time 00:00:00 is 0. */
const DOS_DATE = (1 << 5) | 1;

/**
 * A ZIP archive of the files in the order given, each stored (uncompressed) and dated 1980-01-01 00:00, so the same
 * files give the same bytes in every time zone and at every time (packages/CHOICES.md, "CHARX"). A name is written
 * as UTF-8, flagged so (bit 11) when it isn't ASCII. The layout is the reference libraries' (fflate's `zipSync` with
 * `level: 0`). ZIP64 is not written: an archive too large for it is refused.
 */
export function storedZip(files: readonly (readonly [string, Uint8Array])[]): Uint8Array {
  const encoder = new TextEncoder();
  const items = files.map(([path, data]) => {
    const name = encoder.encode(path);
    if (name.length > 0xffff) throw new WriteError("bad-path", `The archive path ${JSON.stringify(path.slice(0, 40))}… is too long for a ZIP archive.`);
    return { name, data, crc: crc32(data), utf8: name.length !== path.length };
  });
  let localSize = 0;
  let centralSize = 0;
  for (const it of items) {
    localSize += 30 + it.name.length + it.data.length;
    centralSize += 46 + it.name.length;
  }
  if (localSize + centralSize > MAX32 || items.length > 0xffff) {
    throw new WriteError("bad-format", "The CHARX would be too large for a ZIP archive without ZIP64, which isn't written.");
  }
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  const header = (at: number, it: (typeof items)[number], offset: number | undefined): number => {
    view.setUint32(at, offset === undefined ? LOCAL : CENTRAL, true);
    at += 4;
    if (offset !== undefined) {
      view.setUint16(at, 20, true); // version made by: 2.0, MS-DOS
      at += 2;
    }
    view.setUint16(at, 20, true); // version needed: 2.0
    view.setUint16(at + 2, it.utf8 ? 0x800 : 0, true); // flags: bit 11, a UTF-8 name
    view.setUint16(at + 4, 0, true); // method: stored
    view.setUint16(at + 6, 0, true); // time 00:00:00
    view.setUint16(at + 8, DOS_DATE, true);
    view.setUint32(at + 10, it.crc, true);
    view.setUint32(at + 14, it.data.length, true);
    view.setUint32(at + 18, it.data.length, true);
    view.setUint16(at + 22, it.name.length, true);
    view.setUint16(at + 24, 0, true); // extra field length
    at += 26;
    if (offset !== undefined) {
      // comment length, disk, internal and external attributes: 0; then the local header's offset
      view.setUint32(at + 10, offset, true);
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
    out.set(it.data, at);
    at += it.data.length;
  }
  items.forEach((it, i) => {
    at = header(at, it, offsets[i]!);
  });
  view.setUint32(at, END, true);
  view.setUint16(at + 8, items.length, true);
  view.setUint16(at + 10, items.length, true);
  view.setUint32(at + 12, centralSize, true);
  view.setUint32(at + 16, localSize, true);
  return out;
}
