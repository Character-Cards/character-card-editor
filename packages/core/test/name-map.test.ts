// Phase 18 Task 4 (design §2.5): names from a file are kept where a long name costs its length (name-map.ts, the
// reference's names.ts at cbab27a, RESULT.audit6 review R4). V8 hashes a string longer than 16,383 characters by its
// length alone, so a Map or a Set keyed on many such names of one length costs their number squared.
import { describe, expect, it } from "vitest";
import { NameMap, NameSet, ValueMap } from "../src/name-map.ts";
import { unzipMembers } from "../src/container/unpack.ts";
import { writeV4 } from "../src/write/write.ts";
import { storedZip } from "../src/container/zip-write.ts";

/** `n` names of `length` characters that differ only at the end. */
const longNames = (n: number, length: number, prefix = ""): string[] =>
  Array.from({ length: n }, (_, i) => prefix + "k".repeat(length - 8 - prefix.length) + String(i).padStart(8, "0"));
const best = (runs: number, f: () => unknown): number => {
  let least = Infinity;
  for (let r = 0; r < runs; r++) {
    const t = performance.now();
    f();
    least = Math.min(least, performance.now() - t);
  }
  return least;
};

describe("NameMap, NameSet and ValueMap answer as Map and Set do", () => {
  const P = 4096; // the piece length of name-map.ts
  const pool = [
    "", "a", "card.json", "\u0000", "\u0000a", "\u00000,", "\u00000,1,", "\u0000\u00000,", "0,1,", "__proto__", "constructor",
    "x".repeat(P), "x".repeat(P + 1), "x".repeat(P) + "y", "y" + "x".repeat(P), "x".repeat(2 * P), "x".repeat(2 * P + 1),
    "x".repeat(P) + "y".repeat(P), "y".repeat(P) + "x".repeat(P), "x".repeat(3 * P + 5), "x".repeat(3 * P + 4) + "z",
    "x".repeat(P - 1) + "😀" + "x".repeat(P), "x".repeat(P - 1) + "\ud83d" + "x".repeat(P + 1),
    "x".repeat(P - 1) + "\ude00" + "x".repeat(P + 1), ...longNames(4, 16_400), ...longNames(3, 65_000),
  ];
  it("the pool's names are all different", () => expect(new Set(pool).size).toBe(pool.length));
  it("set, get, has, delete, size, forEach and the order, over a run of operations", () => {
    const mine = new NameMap<number>();
    const theirs = new Map<string, number>();
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let step = 0; step < 4000; step++) {
      // A copy of the name, so that no answer rests on the string being the same object.
      const name = (" " + pool[next(pool.length)]!).slice(1);
      const op = next(10);
      if (op < 5) {
        expect(mine.set(name, step)).toBe(mine);
        theirs.set(name, step);
      } else if (op < 7) expect(mine.delete(name)).toBe(theirs.delete(name));
      else if (op < 9) expect(mine.get(name)).toBe(theirs.get(name));
      else expect(mine.has(name)).toBe(theirs.has(name));
      expect(mine.size).toBe(theirs.size);
      if (step % 97 === 0) expect([...mine]).toEqual([...theirs]);
    }
    expect([...mine]).toEqual([...theirs]);
    expect([...mine.entries()]).toEqual([...theirs.entries()]);
    expect([...mine.keys()]).toEqual([...theirs.keys()]);
    expect([...mine.values()]).toEqual([...theirs.values()]);
    const seen: [string, number][] = [];
    mine.forEach((v, k, m) => {
      expect(m).toBe(mine);
      seen.push([k, v]);
    });
    expect(seen).toEqual([...theirs]);
    expect(Object.fromEntries(mine)).toEqual(Object.fromEntries(theirs));
  });
  it("a lookup doesn't add: a name never set is not there afterwards", () => {
    const m = new NameMap<number>([["a", 1]]);
    const long = "q".repeat(3 * P);
    expect(m.has(long)).toBe(false);
    expect(m.get(long)).toBeUndefined();
    expect(m.delete(long)).toBe(false);
    expect([...m]).toEqual([["a", 1]]);
  });
  it("NameSet: add, has, delete, size, the order of first insertion, and a constructor that takes names", () => {
    const names = [...pool, ...pool.slice(3, 9)];
    const mine = new NameSet(names);
    const theirs = new Set(names);
    expect([...mine]).toEqual([...theirs]);
    expect(mine.size).toBe(theirs.size);
    expect(mine.has("x".repeat(P + 2))).toBe(false);
    expect(mine.add("x".repeat(P + 2))).toBe(mine);
    expect(mine.has("x".repeat(P + 2))).toBe(true);
    expect(mine.size).toBe(theirs.size + 1);
    expect(mine.delete("x".repeat(P + 2))).toBe(true);
    expect(mine.delete("x".repeat(P + 2))).toBe(false);
    expect([...mine]).toEqual([...theirs]);
  });
  it("ValueMap keys strings by text and anything else as a Map does", () => {
    const o = { a: 1 };
    const keys: unknown[] = [...pool, 1, "1", 0, -0, NaN, null, undefined, true, "true", o, { a: 1 }];
    const mine = new ValueMap<number>();
    const theirs = new Map<unknown, number>();
    keys.forEach((k, i) => {
      if (i % 3 !== 0) {
        mine.set(k, i);
        theirs.set(k, i);
      }
    });
    for (const k of [...keys, (" " + pool[25]!).slice(1), { a: 1 }]) {
      expect(mine.has(k)).toBe(theirs.has(k));
      expect(mine.get(k)).toBe(theirs.get(k));
    }
  });
});

describe("long names of one length cost their length", () => {
  it("NameMap and NameSet: 3,000 names of 16,400 characters (a Map took 3 s, a lookup in a small Set 2 s)", () => {
    const names = longNames(3000, 16_400);
    const ms = best(2, () => {
      const m = new NameMap<number>();
      const s = new NameSet(["card.json"]);
      names.forEach((n, i) => m.set(n, i));
      let hits = 0;
      for (const n of names) {
        if (m.get(n) !== undefined) hits++;
        if (s.has(n)) hits++;
      }
      expect(hits).toBe(3000);
    });
    expect(ms).toBeLessThan(2000);
  }, 60_000);
  it("10,000 names of 10,000 characters sharing a prefix", () => {
    const names = longNames(10_000, 10_000, "assets/other/");
    const ms = best(2, () => {
      const m = new NameMap<number>(names.map((n, i) => [n, i]));
      const s = new NameSet(names);
      for (const n of names) expect(m.has(n) && s.has(n)).toBe(true);
      expect([m.size, s.size]).toEqual([10_000, 10_000]);
    });
    expect(ms).toBeLessThan(2000);
  }, 60_000);
  it("a zip of 3,000 member names of 16,400 characters is read in under 2 s (was 5.4 s), names in order", () => {
    const names = longNames(3000, 16_400);
    const empty = new Uint8Array(0);
    const z = storedZip([["card.json", new TextEncoder().encode("{}")], ...names.map((n): [string, Uint8Array] => [n, empty])]);
    let members: ReadonlyMap<string, Uint8Array> = new Map();
    expect(best(2, () => { members = unzipMembers(z, 1e9); })).toBeLessThan(2000);
    expect([...members.keys()]).toEqual(["card.json", ...names]);
    expect(members.get(names[1234]!)).toEqual(empty);
  }, 60_000);
  it("a member name without the UTF-8 flag is read byte for byte (ISO 8859-1), as before, and fast", () => {
    const name = Uint8Array.from({ length: 300 }, (_, i) => (i % 255) + 1);
    const long = new Uint8Array(40_000).fill(0xe9);
    const zip = (names: Uint8Array[]): Uint8Array => {
      const parts: Uint8Array[] = [];
      const central: Uint8Array[] = [];
      let offset = 0;
      for (const n of names) {
        const local = new Uint8Array(30);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(26, n.length, true);
        const entry = new Uint8Array(46);
        const ev = new DataView(entry.buffer);
        ev.setUint32(0, 0x02014b50, true);
        ev.setUint16(28, n.length, true);
        ev.setUint32(42, offset, true);
        parts.push(local, n);
        central.push(entry, n);
        offset += 30 + n.length;
      }
      const size = central.reduce((s, c) => s + c.length, 0);
      const end = new Uint8Array(22);
      const dv = new DataView(end.buffer);
      dv.setUint32(0, 0x06054b50, true);
      dv.setUint16(8, names.length, true);
      dv.setUint16(10, names.length, true);
      dv.setUint32(12, size, true);
      dv.setUint32(16, offset, true);
      const all = [...parts, ...central, end];
      const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
      let at = 0;
      for (const c of all) {
        out.set(c, at);
        at += c.length;
      }
      return out;
    };
    const old = (b: Uint8Array): string => {
      let s = "";
      for (const x of b) s += String.fromCharCode(x);
      return s;
    };
    const members = unzipMembers(zip([name, long]), 1e9);
    expect([...members.keys()]).toEqual([old(name), old(long)]);
    expect([...members.keys()][0]!.charCodeAt(0x80 - 1)).toBe(0x80); // not windows-1252's U+20AC
    const many = Array.from({ length: 3000 }, (_, i) => Uint8Array.from([...new Uint8Array(16_392).fill(0xe9), ...new TextEncoder().encode(String(i).padStart(8, "0"))]));
    const z = zip(many);
    expect(best(2, () => unzipMembers(z, 1e9))).toBeLessThan(2000);
  }, 60_000);
  it("a CHARX and a JSON write of 1,500 asset URIs of 16,400 characters (were 2.9 s and 0.5 s)", () => {
    const cardOf = (n: number) => {
      const paths = longNames(n, 16_400, "assets/other/").map((p) => `${p}.png`);
      const doc = {
        spec: "chara_card_v4", spec_version: "4.0",
        data: { name: "a", assets: paths.map((p, i) => ({ type: "other", uri: `embeded://${p}`, name: `n${i}`, ext: "png" })) },
      };
      // A Map or an object of the caller's would cost the names' number squared (V8 hashes a long name by its length);
      // a NameMap doesn't, and the writers don't add to it.
      const assets = new NameMap<Uint8Array>();
      for (const p of paths) assets.set(`embeded://${p}`, new Uint8Array([1]));
      return { doc, assets };
    };
    const small = cardOf(375);
    const big = cardOf(1500);
    let changes = -1;
    // Best of three each, small against large: the ratio is the check (quadratic: 16 times the small run, linear: 4),
    // so load on the machine moves both. The absolute bounds only guard against a collapse.
    for (const format of ["charx", "json"] as const) {
      const tSmall = best(3, () => writeV4(small.doc, { assets: small.assets }, format));
      const tBig = best(3, () => { changes = writeV4(big.doc, { assets: big.assets }, format).changes.length; });
      expect(tBig).toBeLessThan(10_000);
      expect(tBig).toBeLessThan(8 * tSmall + 50);
      // The CHARX keeps every asset; the JSON can't hold them, and records each.
      expect(changes).toBe(format === "charx" ? 0 : 1500);
    }
  }, 120_000);
});
