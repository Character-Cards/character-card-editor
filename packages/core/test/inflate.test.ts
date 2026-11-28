// Phase 18 Task 1 (character-card-specs cbab27a, CHOICES "CHARX, damaged archives"): CHARX entries are inflated by a
// port of the reference's decoder, which refuses what zlib refuses, with the reference's messages.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { constants, deflateRawSync, inflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { inflateAtMost, InflateError } from "../src/container/inflate.ts";
import { unzipMembers } from "../src/container/safe.ts";
import { liftFile, ReadError } from "../src/index.ts";
import { SPEC } from "./helpers/spec-fixtures.ts";
import { storedZip } from "../src/container/zip-write.ts";
import { refReadCharx } from "./helpers/reference.ts";

/** A CHARX whose one file, `name`, is the deflate stream given, declared as `size` bytes (the reference test's way). */
function deflated(data: Uint8Array, size: number, name = "a.bin"): Uint8Array {
  const z = storedZip([[name, data]]);
  const view = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const central = 30 + name.length + data.length;
  view.setUint16(8, 8, true); view.setUint32(22, size, true);
  view.setUint16(central + 10, 8, true); view.setUint32(central + 24, size, true);
  return z;
}

/** ccedit's read path on one deflated file: its bytes, or the refusal's message. */
function ours(zip: Uint8Array): Uint8Array | string {
  try {
    return unzipMembers(zip, 512 * 1024 * 1024).get("a.bin")!;
  } catch (e) {
    return e instanceof ReadError ? e.message : `not a ReadError: ${String(e)}`;
  }
}

/** The vendored reference on the same file. */
function theirs(zip: Uint8Array): Uint8Array | string {
  const r = refReadCharx(zip);
  return r.ok ? r.files.get("a.bin")! : r.error;
}

const refusal = (f: () => unknown): string => {
  try { f(); } catch (e) { return e instanceof Error ? e.message : String(e); }
  return "none";
};

describe("the ported decoder refuses what zlib refuses", () => {
  test("a stored block whose NLEN is not the complement of LEN", () => {
    // Final stored block, LEN 5, NLEN 0.
    expect(refusal(() => inflateAtMost(new Uint8Array([1, 5, 0, 0, 0, 1, 2, 3, 4, 5]), 5))).toBe("invalid stored block lengths");
    expect(() => inflateAtMost(new Uint8Array([1, 5, 0, 0, 0, 1, 2, 3, 4, 5]), 5)).toThrow(InflateError);
    // The same block with NLEN right reads.
    expect(inflateAtMost(new Uint8Array([1, 5, 0, 0xfa, 0xff, 1, 2, 3, 4, 5]), 5)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });
  for (const [name, message] of [
    ["charx-deflate-bad-nlen", "bad ZIP: invalid stored block lengths"],
    ["charx-deflate-incomplete-code", "bad ZIP: incomplete code"],
    ["charx-deflate-length-286", "bad ZIP: invalid literal/length code"],
    ["charx-deflate-no-final-block", "bad ZIP: unexpected end of compressed data"],
  ] as const) {
    test(`${name}: refused with the reference's message`, () => {
      const bytes = new Uint8Array(readFileSync(join(SPEC, "containers", `${name}.charx`)));
      const ref = refReadCharx(bytes);
      expect(ref.ok ? "read" : ref.error).toBe(message);
      let threw: unknown;
      try { liftFile(bytes, `${name}.charx`); } catch (e) { threw = e; }
      expect(threw).toBeInstanceOf(ReadError);
      expect((threw as ReadError).code).toBe("bad-zip");
      expect((threw as ReadError).message).toBe(message);
    });
  }
  test("a .risum's archive keeps its own error for a damaged stream", () => {
    const zip = deflated(new Uint8Array([1, 5, 0, 0, 0, 1, 2, 3, 4, 5]), 5);
    expect(refusal(() => unzipMembers(zip, 1 << 20, () => new ReadError("damaged", "damaged")))).toBe("damaged");
  });
  test("a directory entry is not inflated, so a damaged stream under one is not refused, as in the reference", () => {
    const zip = deflated(new Uint8Array([1, 5, 0, 0, 0, 1, 2, 3, 4, 5]), 5, "foo/");
    const ref = refReadCharx(zip);
    expect(ref.ok && [...ref.files.keys()]).toEqual([]);
    expect([...unzipMembers(zip, 1 << 20).keys()]).toEqual([]);
    // The same stream under a file name is refused by both.
    const file = deflated(new Uint8Array([1, 5, 0, 0, 0, 1, 2, 3, 4, 5]), 5, "foo");
    expect(refReadCharx(file)).toEqual({ ok: false, error: "bad ZIP: invalid stored block lengths" });
    expect(refusal(() => unzipMembers(file, 1 << 20))).toBe("bad ZIP: invalid stored block lengths");
  });
  test("a directory entry's declared size doesn't count toward the archive's limit, as in the reference (charx.ts total)", () => {
    // Declared 4 GiB less 16 bytes, past the 512 MiB limit: the reference reads the archive, and so does ccedit.
    const zip = deflated(new Uint8Array([3, 0]), 0xfffffff0, "foo/");
    const ref = refReadCharx(zip);
    expect(ref.ok && [...ref.files.keys()]).toEqual([]);
    expect(refusal(() => unzipMembers(zip, 512 * 1024 * 1024))).toBe("none");
    // The same size declared for a file is refused by both.
    const file = deflated(new Uint8Array([3, 0]), 0xfffffff0, "foo");
    expect(refReadCharx(file).ok).toBe(false);
    expect(refusal(() => unzipMembers(file, 512 * 1024 * 1024))).toBe("The archive expands to more than the limit.");
  });
  test("a file that inflates past its declared size is refused with the reference's message", () => {
    const zip = deflated(deflateRawSync(new Uint8Array(100)), 99);
    expect(theirs(zip)).toBe("bad ZIP: a.bin is larger than its declared size");
    expect(ours(zip)).toBe("bad ZIP: a.bin is larger than its declared size");
  });
});

describe("the zip size limits still stop it mid-stream", () => {
  test("a deflate bomb declared small is refused before its output passes the declared size", () => {
    // 256 MiB of zeros is about 256 KB of deflate; declared 1,000 bytes, nothing past that is decoded or kept.
    const bomb = deflateRawSync(new Uint8Array(256 * 1024 * 1024), { level: 9 });
    const started = performance.now();
    expect(inflateAtMost(bomb, 1000)).toBeNull();
    // In an archive it is declared as large as it is packed, so the packed-size check (maxPacked) passes it.
    expect(ours(deflated(bomb, bomb.length))).toBe("bad ZIP: a.bin is larger than its declared size");
    expect(performance.now() - started).toBeLessThan(200);
    // Declared 1,000 bytes, it is refused before anything is inflated, as the reference refuses it.
    expect(ours(deflated(bomb, 1000))).toBe("bad ZIP: a.bin has more compressed data than its declared size allows");
    expect(theirs(deflated(bomb, 1000))).toBe(ours(deflated(bomb, 1000)));
  });
  test("the output grows by doubling up to the declared size, and is cut to what the stream holds", () => {
    const data = new Uint8Array(200_000).map((_, i) => (i * 7) & 255);
    const stream = deflateRawSync(data);
    expect(inflateAtMost(stream, 10_000_000)).toEqual(data);
    expect(inflateAtMost(stream, 200_000)).toEqual(data);
    expect(inflateAtMost(stream, 199_999)).toBeNull();
  });
});

describe("empty dynamic blocks", () => {
  // One empty dynamic block is 90 bits, so four are these 45 bytes; then a last one (the reference's stream).
  const FOUR = Buffer.from("04c081000000000090ff6b100007020000000040feaf41001c080000000000f9bf060170200000000000e4ff1a", "hex");
  const LAST = Buffer.from("05c081000000000090ff6b00", "hex");
  test("96 MB of them are decoded in under 15 s; in an archive declaring 0 bytes they are refused unread", () => {
    const groups = Math.ceil((96 * 1024 * 1024) / FOUR.length);
    const stream = Buffer.concat([Buffer.alloc(FOUR.length * groups, FOUR), LAST]);
    const started = performance.now();
    expect(inflateAtMost(stream, 0)).toEqual(new Uint8Array(0));
    expect(performance.now() - started).toBeLessThan(15_000);
    // The reference's maxPacked (70658ea): 32 MB of them took it 7.8 s.
    const zip = deflated(stream, 0);
    const t = performance.now();
    expect(ours(zip)).toBe("bad ZIP: a.bin has more compressed data than its declared size allows");
    expect(performance.now() - t).toBeLessThan(1000);
    expect(theirs(zip)).toBe(ours(zip));
  }, 60_000);
  test("a block that gives the codes of the block before uses them as they are, and an unlike one builds its own", () => {
    // Blocks ended with a sync flush: the same source twice (like codes), another, then the first again.
    const a = new Uint8Array(3000).map((_, i) => (i % 7) * 3 + (i % 3));
    const b = new Uint8Array(3000).map((_, i) => 200 - ((i * i) % 50));
    const sources = [a, a, b, a, b, b];
    const parts = sources.map((s, i) => deflateRawSync(s, { level: 9, finishFlush: i === sources.length - 1 ? constants.Z_FINISH : constants.Z_SYNC_FLUSH }));
    const stream = new Uint8Array(Buffer.concat(parts));
    const all = new Uint8Array(Buffer.concat(sources));
    expect(inflateRawSync(stream)).toEqual(Buffer.from(all));
    expect(inflateAtMost(stream, all.length)).toEqual(all);
    expect(ours(deflated(stream, all.length))).toEqual(theirs(deflated(stream, all.length)));
  });
});

/** mulberry32, seeded: the same streams on every run. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("fuzzed streams: ccedit's read path gives the vendored decoder's bytes or error", () => {
  const FUZZ = 2500;
  // The reference (70658ea, CHOICES "CHARX, size limit") refuses a deflated entry whose packed size passes its declared
  // size plus a quarter plus 1,024, before anything is inflated. The decoder alone does not check it, so the rounds the
  // archive refuses so are compared through the archive only.
  const PACKED = /more compressed data than its declared size/;
  test("a packed size past the declared size plus a quarter plus 1,024 is refused, as the reference refuses it", () => {
    const noise = new Uint8Array(5000).map((_, i) => (i * 2654435761) >>> 24);
    const zip = deflated(new Uint8Array(deflateRawSync(noise, { level: 0 })), 100);
    expect(ours(zip)).toEqual(theirs(zip));
    expect(theirs(zip)).toBe("bad ZIP: a.bin has more compressed data than its declared size allows");
  });
  test("at the bound it is read; one byte past it is refused, as the reference reads and refuses them", () => {
    for (const size of [0, 3, 100, 4096, 70_001]) {
      const bound = size + Math.floor(size / 4) + 1024;
      const src = new Uint8Array(size).map((_, i) => i % 7);
      const stream = new Uint8Array(deflateRawSync(src));
      // Bytes after the final block are not read: the stream is padded to the length wanted.
      const padded = (n: number) => { const b = new Uint8Array(n); b.set(stream); return b; };
      const at = deflated(padded(bound), size);
      expect(ours(at)).toEqual(src);
      expect(theirs(at)).toEqual(src);
      const past = deflated(padded(bound + 1), size);
      expect(ours(past)).toBe("bad ZIP: a.bin has more compressed data than its declared size allows");
      expect(theirs(past)).toBe(ours(past));
    }
  });
  test("the declared total is checked after every entry and the overlap check: a later entry's packed size is the first error, as the reference's", () => {
    // A: deflated, declares 600 MB (past the 512 MiB total). B: deflated, packed past maxPacked of its declared 0.
    const a = new Uint8Array(deflateRawSync(new Uint8Array(10)));
    const b = new Uint8Array(2000);
    const z = storedZip([["a.bin", a], ["b.bin", b]]);
    const view = new DataView(z.buffer, z.byteOffset, z.byteLength);
    const localB = 30 + 5 + a.length;
    const central = localB + 30 + 5 + b.length;
    const centralB = central + 46 + 5;
    view.setUint16(8, 8, true); view.setUint32(22, 600_000_000, true);
    view.setUint16(central + 10, 8, true); view.setUint32(central + 24, 600_000_000, true);
    view.setUint16(localB + 8, 8, true); view.setUint32(localB + 22, 0, true);
    view.setUint16(centralB + 10, 8, true); view.setUint32(centralB + 24, 0, true);
    const PACKED_B = "bad ZIP: b.bin has more compressed data than its declared size allows";
    const ref = refReadCharx(z);
    expect(ref.ok ? "read" : ref.error).toBe(PACKED_B);
    expect(refusal(() => unzipMembers(z, 512 * 1024 * 1024))).toBe(PACKED_B);
    expect(refusal(() => liftFile(z, "a.charx"))).toBe(PACKED_B);
    // A .risum reports it as damage.
    expect(() => unzipMembers(z, 512 * 1024 * 1024, () => new ReadError("damaged", "damaged"))).toThrow(expect.objectContaining({ code: "damaged" }));
    // With B whole, the total is the error.
    const whole = z.slice();
    const w = new DataView(whole.buffer);
    w.setUint32(localB + 18, 0, true); w.setUint16(localB + 8, 0, true); w.setUint16(centralB + 10, 0, true);
    w.setUint32(centralB + 20, 0, true); w.setUint32(localB + 22, 0, true);
    const refWhole = refReadCharx(whole);
    expect(refWhole.ok ? "read" : refWhole.error).toMatch(/^archive too large/);
    expect(() => unzipMembers(whole, 512 * 1024 * 1024)).toThrow(expect.objectContaining({ code: "too-large" }));
  });
  test("overlapping entries are refused before the declared total is checked, as the reference refuses them", () => {
    // Two central records for one stored local entry, the first declaring 600 MB deflated.
    const data = new Uint8Array(deflateRawSync(new Uint8Array(10)));
    const z = storedZip([["a.bin", data]]);
    const view = new DataView(z.buffer, z.byteOffset, z.byteLength);
    const central = 30 + 5 + data.length;
    view.setUint16(8, 8, true); view.setUint32(22, 600_000_000, true);
    view.setUint16(central + 10, 8, true); view.setUint32(central + 24, 600_000_000, true);
    const record = z.slice(central, central + 51);
    const out = new Uint8Array(central + 51 * 2 + 22);
    out.set(z.subarray(0, central + 51));
    out.set(record, central + 51);
    out.set(z.subarray(central + 51), central + 102);
    const o = new DataView(out.buffer);
    const end = central + 102;
    o.setUint16(end + 8, 2, true); o.setUint16(end + 10, 2, true); o.setUint32(end + 12, 102, true);
    const ref = refReadCharx(out);
    expect(ref.ok ? "read" : ref.error).toMatch(/overlaps another entry/);
    expect(() => unzipMembers(out, 512 * 1024 * 1024)).toThrow(expect.objectContaining({ code: "bad-zip" }));
  });
  test("a .risum's entry packed past the bound is damaged", () => {
    // 300 empty stored blocks, then an empty final one: a whole stream of no bytes, 1,505 bytes packed.
    const blocks = new Uint8Array(301 * 5);
    for (let i = 0; i < 301; i++) blocks.set([i === 300 ? 1 : 0, 0, 0, 0xff, 0xff], i * 5);
    const past = deflated(blocks, 0);
    expect(theirs(past)).toBe("bad ZIP: a.bin has more compressed data than its declared size allows");
    expect(() => unzipMembers(past, 1 << 20, () => new ReadError("damaged", "damaged"))).toThrow(expect.objectContaining({ code: "damaged" }));
  });
  test(`${FUZZ} seeded streams`, () => {
    const mismatches: string[] = [];
    let packedRounds = 0;
    const rnd = random(0x5eed18);
    const ri = (n: number) => Math.floor(rnd() * n);
    const kinds = new Map<string, number>();
    for (let round = 0; round < FUZZ; round++) {
      // Source bytes skewed so that the codes vary: long, short, a single one.
      const k = 1 + ri(40);
      const src = new Uint8Array(ri(4) === 0 ? ri(5000) : ri(400));
      for (let i = 0; i < src.length; i++) src[i] = rnd() < 0.3 && i > 4 ? src[i - 1 - ri(4)]! : Math.min(255, Math.floor(-Math.log(1 - rnd()) * k));
      let stream: Uint8Array;
      const shape = ri(10);
      if (shape === 0) {
        // Random bytes.
        stream = new Uint8Array(ri(64)).map(() => ri(256));
      } else {
        const parts: Buffer[] = [];
        for (let b = 1 + ri(3); b > 0; b--) {
          const piece = src.subarray(ri(src.length + 1));
          parts.push(deflateRawSync(piece, { level: ri(10), strategy: ri(5), finishFlush: b === 1 ? constants.Z_FINISH : constants.Z_SYNC_FLUSH }));
        }
        stream = new Uint8Array(Buffer.concat(parts));
        // Damage: flip bits, cut the end, or change a byte, most rounds; some stay whole.
        const damage = ri(6);
        if (stream.length > 0 && damage <= 2) for (let n = 1 + ri(3); n > 0; n--) stream[ri(stream.length)]! ^= 1 << ri(8);
        else if (damage === 3) stream = stream.subarray(0, ri(stream.length + 1));
        else if (damage === 4 && stream.length > 0) stream[ri(stream.length)] = ri(256);
      }
      // The declared size: ample, or near the real size (which may make the file larger than it declares).
      const size = ri(3) === 0 ? Math.max(0, src.length - ri(8)) : 1 << 16;
      const zip = deflated(stream, size);
      const mine = ours(zip);
      const ref = theirs(zip);
      kinds.set(typeof ref === "string" ? ref.replace(/^bad ZIP: /, "") : "read", (kinds.get(typeof ref === "string" ? ref.replace(/^bad ZIP: /, "") : "read") ?? 0) + 1);
      try { expect(mine, `round ${round}`).toEqual(ref); } catch (e) { mismatches.push((e as Error).message); }
      if (typeof ref === "string" && PACKED.test(ref)) { packedRounds++; continue; }
      // The decoder itself, without the archive around it.
      let direct: Uint8Array | string | null;
      try { direct = inflateAtMost(stream, size); } catch (e) { direct = `bad ZIP: ${(e as Error).message}`; }
      try { expect(direct === null ? "bad ZIP: a.bin is larger than its declared size" : direct, `direct, round ${round}`).toEqual(ref); } catch (e) { mismatches.push((e as Error).message); }
    }
    expect(mismatches).toStrictEqual([]);
    // Not vacuous: streams read, and several kinds of refusal came up.
    expect(kinds.get("read") ?? 0).toBeGreaterThan(200);
    expect([...kinds.keys()].length).toBeGreaterThan(6);
    // The packed-size refusal came up, and was compared.
    expect(packedRounds).toBeGreaterThan(0);
  }, 120_000);
});
