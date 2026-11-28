// Phase 19 Task 4 (design §2.5): `Binaries.assets` is built in time linear in its names' length. V8 hashes a string
// longer than 16,383 characters by its length alone, so an object keyed on many such names of one length costs their
// number squared (its table of property names); a CHARX of 3,000 asset names of 16,400 characters took 6.5 s to read.
// `Binaries.assets` is now a ReadonlyMap, and the readers give a NameMap (name-map.ts), where a name costs its length.
import { describe, expect, it } from "vitest";
import { liftFile } from "../src/lift/file.ts";
import { FolderError, packFolder, unpackCard } from "../src/folder/index.ts";
import { storedZip } from "../src/container/zip-write.ts";
import { writeCard } from "../src/write/write.ts";
import { unpack } from "../src/container/unpack.ts";
import { NameMap } from "../src/name-map.ts";

const LENGTH = 16_400;
/** `n` asset paths of LENGTH characters under `prefix`, that differ only near the end. */
const longPaths = (n: number, prefix: string): string[] =>
  Array.from({ length: n }, (_, i) => prefix + "k".repeat(LENGTH - prefix.length - 12) + String(i).padStart(8, "0") + ".png");
/** A card listing the first three of `uris` (a card text holds at most 8 MiB: the others are files no asset names). */
const cardJson = (uris: string[]): Uint8Array => new TextEncoder().encode(JSON.stringify({
  spec: "chara_card_v3", spec_version: "3.0",
  data: { name: "a", assets: uris.slice(0, 3).map((uri, i) => ({ type: "other", uri, name: `n${i}`, ext: "png" })) },
}));
const bytesOf = (i: number): Uint8Array => Uint8Array.of(i & 255, i >> 8);
/** The best of three runs of `f`, in ms. */
const best = (f: () => unknown): number => {
  let least = Infinity;
  for (let r = 0; r < 3; r++) {
    const t = performance.now();
    f();
    least = Math.min(least, performance.now() - t);
  }
  return least;
};

describe("Binaries.assets of long names is linear", () => {
  it("a CHARX of 3,000 asset names of 16,400 characters reads in linear time (was 6.5 s), names and bytes in order", () => {
    const charx = (n: number): Uint8Array => {
      const paths = longPaths(n, "assets/other/");
      return storedZip([["card.json", cardJson(paths.map((p) => `embeded://${p}`))], ...paths.map((p, i): [string, Uint8Array] => [p, bytesOf(i)])]);
    };
    const small = charx(750);
    const big = charx(3000);
    const tSmall = best(() => liftFile(small, "c.charx"));
    const tBig = best(() => liftFile(big, "c.charx"));
    // A guard against a collapse only (it was 5 s, and came within 2 times of it at a load of 5 to 12); the ratio is
    // the check (quadratic: 16 times the small run, linear: 4).
    expect(tBig).toBeLessThan(20_000);
    expect(tBig).toBeLessThan(8 * tSmall + 100);
    const paths = longPaths(3000, "assets/other/");
    const { binaries } = liftFile(big, "c.charx");
    expect([...binaries.assets.keys()]).toEqual(paths.map((p) => `embeded://${p}`));
    expect(binaries.assets.get(`embeded://${paths[1234]!}`)).toEqual(bytesOf(1234));
    expect(binaries.assets.get(`embeded://${paths[1234]!}x`)).toBeUndefined();
    expect(unpack(big).binaries.assets.size).toBe(3000);
  }, 120_000);

  it("a folder of 3,000 asset files of 16,400 characters packs in linear time, and unpacks back", () => {
    const folder = (n: number): NameMap<Uint8Array> => {
      const paths = longPaths(n, "assets/other/");
      return new NameMap<Uint8Array>([
        ["ccedit-folder.json", new TextEncoder().encode('{"format": 1, "kind": "card", "container": "charx"}')],
        ["card.json", cardJson(paths.map((p) => `embeded://${p.slice("assets/".length)}`))],
        ...paths.map((p, i): [string, Uint8Array] => [p, bytesOf(i)]),
      ]);
    };
    const small = folder(750);
    const big = folder(3000);
    const tSmall = best(() => packFolder(small));
    const tBig = best(() => packFolder(big));
    expect(tBig).toBeLessThan(20_000);
    expect(tBig).toBeLessThan(8 * tSmall + 100);
    const paths = longPaths(3000, "assets/other/");
    const packed = packFolder(big);
    const uris = paths.map((p) => `embeded://${p.slice("assets/".length)}`);
    expect([...packed.binaries.assets.keys()]).toEqual(uris);
    expect(packed.binaries.assets.get(uris[2999]!)).toEqual(bytesOf(2999));
    // And back: unpackCard holds every file, at its path, in linear time too (its files are a NameMap).
    const unpackSmall = packFolder(small);
    const tUnSmall = best(() => unpackCard(unpackSmall.doc, unpackSmall.kind, unpackSmall.binaries, unpackSmall.meta));
    const tUnBig = best(() => unpackCard(packed.doc, packed.kind, packed.binaries, packed.meta));
    expect(tUnBig).toBeLessThan(20_000);
    expect(tUnBig).toBeLessThan(8 * tUnSmall + 100);
    const files = unpackCard(packed.doc, packed.kind, packed.binaries, packed.meta);
    expect(files.size).toBe(3002);
    expect(files.get(paths[17]!)).toEqual(bytesOf(17));
  }, 120_000);

  it("writing a CHARX from the read binaries is linear too, and keeps every file", () => {
    const paths = longPaths(1500, "assets/other/");
    const z = storedZip([["card.json", cardJson(paths.map((p) => `embeded://${p}`))], ...paths.map((p, i): [string, Uint8Array] => [p, bytesOf(i)])]);
    const lifted = liftFile(z, "c.charx");
    let out: Uint8Array = new Uint8Array();
    expect(best(() => { out = writeCard(lifted.doc, lifted.binaries, "charx", { target: "v4" }).bytes; })).toBeLessThan(5000);
    const again = unpack(out).binaries.assets;
    expect(again.size).toBe(1500);
    expect(again.get(`embeded://${paths[700]!}`)).toEqual(bytesOf(700));
  }, 120_000);
});

describe("the test setup's NameMap equality (tools/vitest-name-map.ts)", () => {
  it("toEqual: a NameMap equals a Map of the same entries, in any order, and nothing else", () => {
    const m = new NameMap<Uint8Array>([["a", bytesOf(1)], ["b", bytesOf(2)]]);
    expect(m).toEqual(new Map([["b", bytesOf(2)], ["a", bytesOf(1)]]));
    expect(m).toEqual(new NameMap([["a", bytesOf(1)], ["b", bytesOf(2)]]));
    expect(m).not.toEqual(new Map([["a", bytesOf(1)]]));
    expect(m).not.toEqual(new Map([["a", bytesOf(1)], ["b", bytesOf(3)]]));
    expect(m).not.toEqual({ a: bytesOf(1), b: bytesOf(2) });
    expect({ x: m }).toEqual({ x: new Map([["a", bytesOf(1)], ["b", bytesOf(2)]]) });
  });
  it("toStrictEqual: the values' classes count (a Buffer is no Uint8Array), and the maps' class", () => {
    const m = new NameMap<Uint8Array>([["a", Uint8Array.of(1)]]);
    expect(m).toStrictEqual(new NameMap([["a", Uint8Array.of(1)]]));
    expect(m).not.toStrictEqual(new NameMap([["a", Buffer.from([1])]]));
    expect(m).not.toStrictEqual(new Map([["a", Uint8Array.of(1)]]));
  });
});

describe("Binaries.assets as a map", () => {
  const uri = "embeded://assets/other/a.png";
  const doc = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "a", assets: [{ type: "other", uri, name: "a", ext: "png" }] } };
  it("a plain Map is read as the readers' NameMap is", () => {
    const out = writeCard(doc, { assets: new Map([[uri, bytesOf(5)]]) }, "charx", { target: "v4" });
    expect(unpack(out.bytes).binaries.assets).toEqual(new Map([[uri, bytesOf(5)]]));
    expect(unpackCard(doc, "card", { assets: new Map([[uri, bytesOf(5)]]) }, { container: "charx" }).get("assets/assets/other/a.png")).toEqual(bytesOf(5));
  });
  it("an object of the old type, from JavaScript, is still read: its own keys, in order", () => {
    const old = { [uri]: bytesOf(6), "embeded://z.bin": bytesOf(7) } as unknown as ReadonlyMap<string, Uint8Array>;
    const out = writeCard(doc, { assets: old }, "charx", { target: "v4" });
    expect([...unpack(out.bytes).binaries.assets]).toEqual([[uri, bytesOf(6)], ["embeded://z.bin", bytesOf(7)]]);
    expect([...unpackCard(doc, "card", { assets: old }, { container: "charx" }).keys()].filter((p) => p.startsWith("assets/")))
      .toEqual(["assets/assets/other/a.png", "assets/z.bin"]);
  });
  it("a CHARX of more than 65,535 files is refused, not written with a truncated count (storedZip writes no ZIP64)", () => {
    const many = new NameMap<Uint8Array>(Array.from({ length: 65_536 }, (_, i): [string, Uint8Array] => [`embeded://f/${i}.bin`, bytesOf(i)]));
    expect(() => writeCard(doc, { assets: many }, "charx", { target: "v4" })).toThrow("too large for a ZIP archive without ZIP64");
    const fewer = new NameMap([...many].slice(0, 65_534));
    expect(unpack(writeCard(doc, { assets: fewer }, "charx", { target: "v4" }).bytes).binaries.assets.size).toBe(65_534);
  }, 120_000);
  it("a key that is no string is refused, by the writers and the folder writer", () => {
    const bad = new Map<unknown, Uint8Array>([[uri, bytesOf(1)], [7, bytesOf(2)]]) as unknown as ReadonlyMap<string, Uint8Array>;
    for (const format of ["json", "charx"] as const) {
      expect(() => writeCard(doc, { assets: bad }, format, { target: "v4" })).toThrow("An asset's key is number, not a URI");
    }
    expect(() => unpackCard(doc, "card", { assets: bad }, { container: "charx" })).toThrow(FolderError);
    try {
      unpackCard(doc, "card", { assets: bad }, { container: "charx" });
    } catch (e) {
      expect((e as FolderError).problems).toEqual([{ path: "number", code: "bad-marker", message: "A binary's key is a number, not a URI (embeded://… or __asset:…)." }]);
    }
  });
});
