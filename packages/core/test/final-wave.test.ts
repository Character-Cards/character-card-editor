import { describe, expect, test } from "vitest";
import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { ReadError } from "../src/errors.ts";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { liftJson } from "../src/lift/lift.ts";
import { parseRisum, readRisum } from "../src/container/risum.ts";
import { unpack } from "../src/container/unpack.ts";
import { voxtaContext, voxtaItems } from "../src/container/voxpkg.ts";
import { writeV4 } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";
import { writeRisum } from "./helpers/risum.ts";

const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? `${e.code}: ${e.message}` : `other: ${String(e)}`;
  }
  return "none";
};
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const card = strToU8(JSON.stringify({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C" } }));
const character = strToU8(JSON.stringify({ $type: "character", Id: "c", Name: "C" }));
const risum = writeRisum({ type: "risuModule", module: { name: "m" } });

/** A zip whose member `from` is renamed `to` (same length) in both its headers, so the archive repeats a name. */
function renamed(files: Zippable, from: string, to: string): Uint8Array {
  const bytes = zipSync(files);
  const a = strToU8(from);
  const b = strToU8(to);
  for (let i = 0; i + a.length <= bytes.length; i++) if (a.every((x, j) => bytes[i + j] === x)) bytes.set(b, i);
  return bytes;
}
const withProto = (files: Zippable): Uint8Array => renamed({ ...files, "__prota__": strToU8("x") }, "__prota__", "__proto__");

describe("zip members that would be lost", () => {
  const cases: [string, Zippable, (bytes: Uint8Array) => unknown][] = [
    ["CHARX", { "card.json": card, "aaa.png": makePng(), "bbb.png": makePng() }, (b) => unpack(b)],
    ["module CHARX", { "module.risum": risum, "aaa.txt": strToU8("1"), "bbb.txt": strToU8("2") }, (b) => unpack(b)],
    ["module CHARX read directly", { "module.risum": risum, "aaa.txt": strToU8("1"), "bbb.txt": strToU8("2") }, (b) => readRisum(b)],
    ["voxpkg", { "Characters/c/character.json": character, "aaa.txt": strToU8("1"), "bbb.txt": strToU8("2") }, (b) => liftFileItems(b, "p.voxpkg")],
  ];
  // Phase 11 (packages/CHOICES.md, "CHARX, entries"): entries are held in a Map, so __proto__ is an ordinary path in
  // every archive. A CHARX given a path twice keeps its first place and the last bytes, and says so; ccedit's own
  // archive readings (a .risum's zip read directly, a Voxta package) still refuse a repeated name.
  for (const [name, files, read] of cases) {
    test(`${name}: a member named __proto__ is an ordinary path`, () => {
      expect(code(() => read(withProto(files)))).toBe("none");
    });
    const refuses = name === "module CHARX read directly" || name === "voxpkg";
    test(`${name}: a repeated member name is ${refuses ? "refused by name" : "read, the last bytes kept and reported"}`, () => {
      const bytes = renamed(files, "bbb.", "aaa.");
      if (refuses) expect(code(() => read(bytes))).toMatch(/^bad-zip: .*aaa\./);
      else expect((read(bytes) as ReturnType<typeof unpack>).notes.map((n) => n.message).join(" ")).toMatch(/"aaa\.(png|txt)" more than once|more than one file named "aaa\./);
    });
  }
  test("a __proto__ member of a CHARX is an asset, of a module CHARX a reported file", () => {
    expect(Object.hasOwn(unpack(withProto(cases[0]![1])).binaries.assets, "embeded://__proto__")).toBe(true);
    expect(unpack(withProto(cases[1]![1])).notes.map((n) => n.message).join(" ")).toContain("__proto__");
    const items = liftFileItems(withProto(cases[3]![1]), "p.voxpkg");
    expect(items.flatMap((i) => Object.keys(i.binaries.assets)).some((k) => k.endsWith("__proto__"))).toBe(true);
  });
  test("the same zip without the clash reads", () => {
    expect(code(() => unpack(zipSync({ "card.json": card, "aaa.png": makePng() })))).toBe("none");
  });
});

describe("very deep JSON", () => {
  const deep = (n: number) => `${"[".repeat(n)}${"]".repeat(n)}`;
  const cardWith = (n: number) => `{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"D","extensions":{"x":${deep(n)}}}}`;
  const message = /^bad-json: .*nested deeper than 1000 levels/;
  test("a JSON file, a CHARX card, a .risum, a Voxta member", () => {
    expect(code(() => liftFile(strToU8(cardWith(5000)), "d.json"))).toMatch(message);
    expect(code(() => liftFile(zipSync({ "card.json": strToU8(cardWith(5000)) }), "d.charx"))).toMatch(message);
    expect(code(() => parseRisum(writeRisum({ type: "risuModule", module: { name: "m", x: JSON.parse(deep(5000)) } })))).toMatch(message);
    expect(code(() => liftFileItems(zipSync({ "Characters/c/character.json": strToU8(`{"$type":"character","Id":"c","Name":"C","X":${deep(5000)}}`) }), "p.zip"))).toMatch(message);
  });
  test("900 levels still read", () => {
    expect(code(() => liftFile(strToU8(cardWith(900)), "d.json"))).toBe("none");
  });
});

describe("Voxta fixes of the final wave", () => {
  test("a character's own card.json member can't clash with the CHARX card: it is renamed and the export works", () => {
    const [item] = liftFileItems(zipSync({
      "Characters/c/character.json": character, "Characters/c/card.json": strToU8("{}"), "Characters/c/card_v4.json": strToU8("{}"),
    }), "p.zip");
    const uris = (dataOf(item!.doc).assets as JsonObject[]).map((a) => a.uri);
    expect(uris).toEqual(["embeded://card-2.json", "embeded://card_v4-2.json"]);
    expect(item!.report.changes.filter((c) => c.message.includes("already came out"))).toHaveLength(2);
    expect(Object.keys(unzipSync(writeV4(item!.doc, item!.binaries, "charx").bytes)).sort()).toEqual(["card-2.json", "card_v4-2.json", "card_v4.json"]);
  });
  test("a linked book's non-list Items is kept under a pointer of the character's own MemoryBooks", () => {
    const [chara] = voxtaItems(new Map(Object.entries(unzipSync(zipSync({
      "Characters/c/character.json": strToU8(JSON.stringify({ $type: "character", Id: "c", MemoryBooks: ["b1"] })),
      "Books/b1/book.json": strToU8(JSON.stringify({ $type: "book", Id: "b1", Items: "none" })),
    })))));
    const { doc } = liftJson(chara!.json);
    const original = ((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original as JsonObject;
    expect(original).toEqual({ "/MemoryBooks/b1/Items": "none" });
    expect(voxtaContext(chara!.json).bookIds).toEqual(["b1"]);
  });
  test("collisions: the work is asserted (names and count), with a generous bound", () => {
    const files: Zippable = { "Characters/c/character.json": character };
    for (let i = 0; i < 10_000; i++) files[`Characters/c/Assets/a${String.fromCharCode(0x100 + i)}b.png`] = makePng();
    const started = performance.now();
    const [many] = voxtaItems(new Map(Object.entries(unzipSync(zipSync(files)))));
    expect(performance.now() - started).toBeLessThan(20_000); // only has to catch the old super-linear behaviour, which took minutes; load can slow it
    const uris = Object.keys(many!.binaries.assets);
    expect(new Set(uris).size).toBe(10_000);
    expect(uris[0]).toBe("embeded://Assets/a_b.png");
    expect(uris[9_999]).toBe("embeded://Assets/a_b-10000.png");
    expect((voxtaContext(many!.json).renamed as unknown[]).length).toBe(9_999);
  }, 60_000);
});
