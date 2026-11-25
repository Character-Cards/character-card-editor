// A small ZIP writer for tests of how an archive is found and read (phase 11 Task 2): a prefix before the archive,
// offsets adjusted for it (`zip -A`), ZIP64 records, a comment after the end record, repeated names. fflate writes
// none of these.
import { deflateSync } from "fflate";
import { crc32 } from "../../src/container/png.ts";

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** Deflate the data (method 8); stored (method 0) otherwise. */
  deflate?: boolean;
  /** Declare this uncompressed size instead of the real one. */
  declaredSize?: number;
}

export interface ZipOptions {
  /** Bytes before the archive (a JPEG, say). */
  prefix?: Uint8Array;
  /** `zip -A`: every offset counts from the start of the file, prefix included. */
  adjust?: boolean;
  /** Write ZIP64 records: an end record and locator, and each entry's sizes and offset in a ZIP64 extra field. */
  zip64?: boolean;
  /** A comment after the end of central directory record. */
  comment?: Uint8Array;
}

const enc = new TextEncoder();

class Out {
  parts: number[] = [];
  u16(v: number) { this.parts.push(v & 255, (v >>> 8) & 255); }
  u32(v: number) { this.u16(v & 0xffff); this.u16(Math.floor(v / 0x10000) & 0xffff); }
  u64(v: number) { this.u32(v % 0x100000000); this.u32(Math.floor(v / 0x100000000)); }
  bytes(b: Uint8Array) { for (const x of b) this.parts.push(x); }
  get length() { return this.parts.length; }
}

export function buildZip(entries: readonly ZipEntry[], options: ZipOptions = {}): Uint8Array {
  const prefix = options.prefix ?? new Uint8Array();
  const base = options.adjust ? prefix.length : 0;
  const z64 = options.zip64 === true;
  const MAX32 = 0xffffffff;
  const out = new Out();
  out.bytes(prefix);
  const items = entries.map((e) => {
    const name = enc.encode(e.name);
    const packed = e.deflate ? deflateSync(e.data) : e.data;
    const offset = out.length - prefix.length + base;
    const size = e.declaredSize ?? e.data.length;
    out.u32(0x04034b50);
    out.u16(z64 ? 45 : 20);
    out.u16(0x800);
    out.u16(e.deflate ? 8 : 0);
    out.u16(0);
    out.u16(0x21);
    out.u32(crc32(e.data));
    out.u32(packed.length);
    out.u32(size);
    out.u16(name.length);
    out.u16(0);
    out.bytes(name);
    out.bytes(packed);
    return { name, packed: packed.length, size, offset, crc: crc32(e.data), method: e.deflate ? 8 : 0 };
  });
  const cdOffset = out.length - prefix.length + base;
  for (const it of items) {
    out.u32(0x02014b50);
    out.u16(z64 ? 45 : 20);
    out.u16(z64 ? 45 : 20);
    out.u16(0x800);
    out.u16(it.method);
    out.u16(0);
    out.u16(0x21);
    out.u32(it.crc);
    out.u32(z64 ? MAX32 : it.packed);
    out.u32(z64 ? MAX32 : it.size);
    out.u16(it.name.length);
    out.u16(z64 ? 28 : 0);
    out.u16(0);
    out.u16(0);
    out.u16(0);
    out.u32(0);
    out.u32(z64 ? MAX32 : it.offset);
    out.bytes(it.name);
    if (z64) {
      out.u16(1);
      out.u16(24);
      out.u64(it.size);
      out.u64(it.packed);
      out.u64(it.offset);
    }
  }
  const cdSize = out.length - prefix.length + base - cdOffset;
  if (z64) {
    const eocd64 = out.length - prefix.length + base;
    out.u32(0x06064b50);
    out.u64(44);
    out.u16(45);
    out.u16(45);
    out.u32(0);
    out.u32(0);
    out.u64(items.length);
    out.u64(items.length);
    out.u64(cdSize);
    out.u64(cdOffset);
    out.u32(0x07064b50);
    out.u32(0);
    out.u64(eocd64);
    out.u32(1);
  }
  const comment = options.comment ?? new Uint8Array();
  out.u32(0x06054b50);
  out.u16(0);
  out.u16(0);
  out.u16(z64 ? 0xffff : items.length);
  out.u16(z64 ? 0xffff : items.length);
  out.u32(z64 ? MAX32 : cdSize);
  out.u32(z64 ? MAX32 : cdOffset);
  out.u16(comment.length);
  out.bytes(comment);
  return new Uint8Array(out.parts);
}
