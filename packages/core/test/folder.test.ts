import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { readFileSync, readdirSync } from "node:fs";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { writeV4 } from "../src/write/write.ts";
import type { Json, JsonObject } from "../src/json.ts";
import type { Binaries } from "../src/model.ts";
import type { NameMap } from "../src/name-map.ts";
import {
  FOLDER_META, FolderError, folderDigest, packFolder, unpackCard,
  type FolderFiles, type FolderMeta, type FolderProblemCode,
} from "../src/folder/index.ts";
import { makePng } from "./helpers/png.ts";
import { unsafeAssetPath } from "../src/asset-path.ts";
import { book, card, entry } from "./helpers/lint.ts";
const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const inputs = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string): JsonObject => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8"))).doc;
const enc = new TextEncoder();
const dec = new TextDecoder();
const text = (files: FolderFiles, path: string): string => dec.decode(files.get(path));
const json = (files: FolderFiles, path: string): JsonObject => JSON.parse(text(files, path)) as JsonObject;
const ICON = "embeded://assets/icon/images/main.png";

/** The card's binaries with a small file for every embedded asset it points to. */
function filesFor(doc: JsonObject, image?: Uint8Array): Binaries {
  const assets = new Map<string, Uint8Array>();
  const list = (doc.data as JsonObject).assets;
  if (Array.isArray(list)) {
    list.forEach((a, i) => {
      const uri = (a as JsonObject).uri;
      if (typeof uri === "string" && uri.startsWith("embeded://")) assets.set(uri, new Uint8Array([i, 1, 2, 3]));
    });
  }
  return image ? { image, assets } : { assets };
}

/** unpack → pack gives the same document (same key order), kind, meta and byte-identical binaries. */
function roundTrip(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): FolderFiles {
  const files = unpackCard(doc, kind, binaries, meta);
  const back = packFolder(files);
  expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
  expect(back.kind).toBe(kind);
  expect(back.meta).toEqual(meta);
  expect(back.binaries.image).toEqual(binaries.image);
  expect(back.binaries.assets).toEqual(binaries.assets);
  return files;
}

/** The problem codes packFolder reports for `files`. */
function codes(files: FolderFiles): FolderProblemCode[] {
  try {
    packFolder(files);
  } catch (e) {
    if (e instanceof FolderError) return e.problems.map((p) => p.code);
    throw e;
  }
  return [];
}

const hashed = (id: string | number): string => `e-${bytesToHex(sha256(enc.encode(String(id)))).slice(0, 16)}`;
/** §2's folder name for an id with no other id of its book equal to it ignoring case. */
const folderOf = (id: string | number): string => (/^[A-Za-z0-9_-]{1,64}$/.test(String(id)) ? String(id) : hashed(id));

describe("golden cards: unpack → pack is exact", () => {
  test("corpus is complete", () => expect(inputs).toHaveLength(19));
  for (const file of inputs) {
    test(`${file} as JSON`, () => {
      const doc = lifted(file);
      roundTrip(doc, "card", filesFor(doc), { container: "json" });
    });
    test(`${file} with an APNG picture`, () => {
      const doc = lifted(file);
      const image = makePng([], { apng: true });
      const files = roundTrip(doc, "card", filesFor(doc, image), { container: "png", source: { fileName: `${file}.png`, sha256: "ab".repeat(32) } });
      expect(files.get("picture.png")).toBe(image);
    });
    test(`${file} as CHARX`, () => {
      const doc = lifted(file);
      const written = writeV4(doc, filesFor(doc, makePng()), "charx");
      const again = liftFile(written.bytes, "x.charx");
      const files = roundTrip(again.doc, "card", again.binaries, { container: "charx" });
      for (const [uri, bytes] of [...again.binaries.assets]) expect(files.get(`assets/${uri.slice("embeded://".length)}`)).toEqual(bytes);
    });
  }
});

describe("layout (§2)", () => {
  const doc = card({
    description: "Kaylee.", first_mes: "Hi!\n", alternate_greetings: ["One", "Two"], group_only_greetings: [],
    character_book: { name: "Book", extensions: {}, entries: [entry({ id: "ship", content: "Serenity" }), entry({ id: "a b", content: "x" })], scan_depth: 2 },
  });
  const files = unpackCard(doc, "card", { image: makePng(), assets: new Map() }, { container: "png", source: { fileName: "kaylee.png", sha256: "00" } });

  test("the files", () => {
    const hashed = folderOf("a b");
    expect([...files.keys()].sort()).toEqual([
      FOLDER_META, "card.json", "greetings/alternate/001.md", "greetings/alternate/002.md",
      `lorebook/entries/${hashed}/content.md`, `lorebook/entries/${hashed}/entry.json`,
      "lorebook/entries/ship/content.md", "lorebook/entries/ship/entry.json", "lorebook/book.json", "picture.png",
      ...["creator_notes", "description", "first_mes", "mes_example", "personality", "post_history_instructions", "scenario", "system_prompt"].map((f) => `text/${f}.md`),
    ].sort());
    expect(hashed).toMatch(/^e-[0-9a-f]{16}$/);
  });

  test("ccedit-folder.json", () => {
    expect(json(files, FOLDER_META)).toEqual({ format: 1, kind: "card", container: "png", source: { fileName: "kaylee.png", sha256: "00" } });
  });

  test("card.json keeps every key in place, with markers for prose, greetings and the lorebook", () => {
    const data = json(files, "card.json").data as JsonObject;
    expect(Object.keys(data)).toEqual(Object.keys(doc.data as JsonObject));
    expect(data.description).toEqual({ $file: "text/description.md" });
    expect(data.alternate_greetings).toEqual([{ $file: "greetings/alternate/001.md" }, { $file: "greetings/alternate/002.md" }]);
    expect(data.group_only_greetings).toEqual([]);
    expect(data.character_book).toEqual({ $file: "lorebook/book.json" });
    expect(data.name).toBe("M");
  });

  test("text files are the string plus one final newline", () => {
    expect(text(files, "text/description.md")).toBe("Kaylee.\n");
    expect(text(files, "text/first_mes.md")).toBe("Hi!\n\n");
    expect(text(files, "greetings/alternate/002.md")).toBe("Two\n");
    expect(text(files, "text/scenario.md")).toBe("\n");
  });

  test("book.json has order where entries was; entry.json has its id and a content marker", () => {
    const b = json(files, "lorebook/book.json");
    expect(Object.keys(b)).toEqual(["name", "extensions", "order", "scan_depth"]);
    expect(b.order).toEqual(["ship", "a b"]);
    const e = json(files, "lorebook/entries/ship/entry.json");
    expect(e.id).toBe("ship");
    expect(e.content).toEqual({ $file: "content.md" });
    expect(text(files, "lorebook/entries/ship/content.md")).toBe("Serenity\n");
  });

  test("__proto__ keys survive as data", () => {
    const doc = JSON.parse('{"spec":"chara_card_v4","spec_version":"4.0","data":{"__proto__":{"a":1},"description":"d","extensions":{"__proto__":2},'
      + '"character_book":{"__proto__":3,"entries":[{"id":"__proto__","content":"c","__proto__":{"b":2}}]}}}') as JsonObject;
    roundTrip(doc, "card", { assets: new Map() }, { container: "json" });
  });

  test("a folder written for a card made in the editor has no source", () => {
    expect(json(unpackCard(card(), "card", { assets: new Map() }, { container: "json" }), FOLDER_META)).toEqual({ format: 1, kind: "card", container: "json" });
  });

  test("whole-number ids name their folder; odd ids are hashed", () => {
    const f = unpackCard(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "x/y" }), entry({ id: "z".repeat(65) })] } }), "card", { assets: new Map() }, { container: "json" });
    expect(json(f, "lorebook/book.json").order).toEqual([7, "x/y", "z".repeat(65)]);
    expect(f.has("lorebook/entries/7/entry.json")).toBe(true);
    expect(f.has(`lorebook/entries/${folderOf("x/y")}/entry.json`)).toBe(true);
    expect(f.has(`lorebook/entries/${folderOf("z".repeat(65))}/entry.json`)).toBe(true);
    roundTrip(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "x/y" })] } }), "card", { assets: new Map() }, { container: "json" });
  });
});

describe("pictures and files", () => {
  test("embedded assets go under assets/, legacy __asset: keys under assets/__asset/", () => {
    const doc = card({ assets: [{ type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" }, { type: "x", uri: "__asset:old", name: "old", ext: "png" }] });
    const binaries = { assets: new Map(Object.entries({ "embeded://assets/emotion/images/a.png": new Uint8Array([1]), "__asset:old": new Uint8Array([2]), "embeded://module.risum": new Uint8Array([3]) })) };
    const files = roundTrip(doc, "card", binaries, { container: "charx" });
    expect(files.get("assets/assets/emotion/images/a.png")).toEqual(new Uint8Array([1]));
    expect(files.get("assets/__asset/old")).toEqual(new Uint8Array([2]));
    expect(files.get("assets/module.risum")).toEqual(new Uint8Array([3]));
  });

  test("a CHARX card's main icon is an asset file, byte for byte", () => {
    const doc = liftJson({ spec: "chara_card_v3", data: { name: "C", assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }] } }).doc;
    const icon = makePng([], { apng: true });
    const again = liftFile(writeV4(doc, { image: icon, assets: new Map() }, "charx").bytes, "c.charx");
    expect(again.binaries.assets.get(ICON)).toEqual(icon);
    const files = roundTrip(again.doc, "card", again.binaries, { container: "charx" });
    expect(files.get("assets/assets/icon/images/main.png")).toEqual(icon);
    expect(files.has("picture.png")).toBe(false);
  });

  test("data: URI assets stay in card.json", () => {
    const uri = "data:image/png;base64,AAAA";
    const doc = card({ assets: [{ type: "icon", uri, name: "main", ext: "png" }] });
    const files = roundTrip(doc, "card", { assets: new Map() }, { container: "json" });
    expect(((json(files, "card.json").data as JsonObject).assets as JsonObject[])[0]!.uri).toBe(uri);
    expect([...files.keys()].some((p) => p.startsWith("assets/"))).toBe(false);
  });
});

describe("standalone lorebooks", () => {
  const lore = book(entry({ id: "a", content: "A" }), entry({ id: "b", content: "B" }));

  test("ccedit-folder.json, book.json and entries/ at the root; no card.json", () => {
    const files = roundTrip(lore, "lorebook", { assets: new Map() }, { container: "json" });
    expect([...files.keys()].sort()).toEqual([FOLDER_META, "book.json", "entries/a/content.md", "entries/a/entry.json", "entries/b/content.md", "entries/b/entry.json"].sort());
    expect(json(files, FOLDER_META).kind).toBe("lorebook");
    const b = json(files, "book.json");
    expect(Object.keys(b)).toEqual(["spec", "spec_version", "data"]);
    expect(b.data).toEqual({ extensions: {}, order: ["a", "b"] });
  });

  test("the order in book.json is the order pack gives", () => {
    const files = unpackCard(lore, "lorebook", { assets: new Map() }, { container: "json" });
    files.set("book.json", enc.encode(JSON.stringify({ ...json(files, "book.json"), data: { extensions: {}, order: ["b", "a"] } })));
    const entries = ((packFolder(files).doc.data as JsonObject).entries as JsonObject[]).map((e) => e.id);
    expect(entries).toEqual(["b", "a"]);
  });
});

describe("a picture in a lorebook folder", () => {
  test("is a stray file: a lorebook has no picture, so pack must not drop it silently", () => {
    const files = unpackCard(book(entry({ id: "a", content: "A" })), "lorebook", { assets: new Map() }, { container: "json" });
    files.set("picture.png", makePng([]));
    expect(() => packFolder(files)).toThrow(expect.objectContaining({ problems: [expect.objectContaining({ path: "picture.png", code: "stray-file" })] }));
  });

  test("unpackCard refuses a lorebook that has a picture, so core never writes such a folder", () => {
    expect(() => unpackCard(book(entry({ id: "a", content: "A" })), "lorebook", { assets: new Map(), image: makePng([]) }, { container: "png" }))
      .toThrow(expect.objectContaining({ problems: [expect.objectContaining({ path: "image", code: "bad-marker" })] }));
  });
});

describe("text files", () => {
  const doc = card({ description: "line one\r\nline two" });
  const unpacked = () => unpackCard(doc, "card", { assets: new Map() }, { container: "json" });
  const description = (files: FolderFiles) => (packFolder(files).doc.data as JsonObject).description;

  test("an editor's added final newline changes nothing", () => {
    const files = unpacked();
    expect(text(files, "text/description.md")).toBe("line one\r\nline two\n");
    const edited = text(files, "text/description.md");
    files.set("text/description.md", enc.encode(edited.endsWith("\n") ? edited : `${edited}\n`));
    expect(description(files)).toBe("line one\r\nline two");
  });

  test("a missing final newline is kept as is", () => {
    const files = unpacked();
    files.set("text/description.md", enc.encode("no newline"));
    expect(description(files)).toBe("no newline");
  });

  test("CRLF line endings are kept; only one final \\n is removed", () => {
    const files = unpacked();
    files.set("text/description.md", enc.encode("a\r\nb\r\n\n"));
    expect(description(files)).toBe("a\r\nb\r\n");
  });

  test("a byte order mark is part of the string", () => {
    roundTrip(card({ description: "﻿BOM" }), "card", { assets: new Map() }, { container: "json" });
  });

  test("a string with a lone surrogate stays in card.json", () => {
    const files = roundTrip(card({ description: "x\ud800y" }), "card", { assets: new Map() }, { container: "json" });
    expect(files.has("text/description.md")).toBe(false);
  });

  test("a plain string instead of a marker is accepted", () => {
    const files = unpacked();
    const c = json(files, "card.json");
    (c.data as JsonObject).description = "inline";
    files.set("card.json", enc.encode(JSON.stringify(c)));
    files.delete("text/description.md");
    expect(description(files)).toBe("inline");
  });
});

describe("fast-check: unpack → pack is exact for generated V4 cards and lorebooks", () => {
  const prose = fc.oneof(
    fc.string({ unit: "binary", maxLength: 12 }),
    fc.constantFrom("", "\n", "a\r\nb\r\n", "﻿bom", "lone \ud800", "x\n\n", '{"$file":"no"}'),
  );
  const anyJson = fc.jsonValue({ maxDepth: 2 }) as fc.Arbitrary<Json>;
  const id = fc.oneof(fc.constantFrom("A", "a", "Ab", "aB", "x.y"), fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/), fc.string({ unit: "binary", maxLength: 8 }), fc.integer({ min: -5, max: 99 }));
  const entries = fc.uniqueArray(id, { maxLength: 4, selector: folderOf }).chain((ids) =>
    fc.tuple(...ids.map((i) => fc.record({ content: prose, extra: anyJson }).map(({ content, extra }) => entry({ id: i, content, x_extra: extra })))));
  const extras = fc.dictionary(fc.string({ maxLength: 6 }).filter((k) => k !== "$file"), anyJson, { maxKeys: 3 });
  const bytes = fc.uint8Array({ maxLength: 8 });
  // Paths the asset path rule accepts (a generated "nul.png" or "aux/a.png" is a Windows device name), none a duplicate of another.
  const assetPaths = fc.uniqueArray(fc.stringMatching(/^[a-z]{1,4}(\/[a-z]{1,4}){0,2}\.png$/).filter((p) => unsafeAssetPath(p) === null), { maxLength: 3 });

  test("cards", () => {
    fc.assert(fc.property(
      fc.record({ description: prose, first_mes: prose, creator_notes: prose, alternate_greetings: fc.array(prose, { maxLength: 3 }), group_only_greetings: fc.array(prose, { maxLength: 2 }) }),
      fc.option(entries, { nil: undefined }), extras, fc.option(bytes, { nil: undefined }), assetPaths, fc.constantFrom<FolderMeta["container"]>("json", "png", "charx"),
      (fields, list, extensions, image, paths, container) => {
        const filtered = paths.filter((p) => !paths.some((q) => q.startsWith(`${p.slice(0, -4)}/`)));
        const assets = new Map(filtered.map((p, i) => [`embeded://${p}`, new Uint8Array([i])]));
        const doc = card({
          ...fields, extensions: { ...extensions },
          ...(list ? { character_book: { extensions: {}, entries: list } } : {}),
          assets: filtered.map((p) => ({ type: "emotion", uri: `embeded://${p}`, name: p, ext: "png" })),
        });
        roundTrip(doc, "card", image ? { image, assets } : { assets }, { container });
      },
    ));
  });

  test("lorebooks", () => {
    fc.assert(fc.property(entries, extras, (list, extensions) => {
      roundTrip({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "B", extensions, entries: list } }, "lorebook", { assets: new Map() }, { container: "json" });
    }));
  });

  test("lorebooks that sometimes omit entries or carry their own order: exact or refused", () => {
    fc.assert(fc.property(fc.option(entries, { nil: undefined }), fc.option(anyJson, { nil: undefined }), extras, (list, order, extensions) => {
      const data: JsonObject = { name: "B", extensions };
      if (list) data.entries = list;
      if (order !== undefined) data.order = order;
      const doc = { spec: "lorebook_v4", spec_version: "4.0", data };
      if (order !== undefined) {
        expect(() => unpackCard(doc, "lorebook", { assets: new Map() }, { container: "json" })).toThrow(FolderError);
      } else roundTrip(doc, "lorebook", { assets: new Map() }, { container: "json" });
    }));
  });
});

describe("packFolder problems", () => {
  const base = (): NameMap<Uint8Array> => unpackCard(
    card({ description: "D", alternate_greetings: ["G"], character_book: { extensions: {}, entries: [entry({ id: "a", content: "A" }), entry({ id: "b", content: "B" })] } }),
    "card", { image: makePng(), assets: new Map(Object.entries({ "embeded://x/y.png": new Uint8Array([1]) })) }, { container: "png" },
  );
  const setJson = (files: NameMap<Uint8Array>, path: string, v: Json): NameMap<Uint8Array> => {
    files.set(path, enc.encode(JSON.stringify(v)));
    return files;
  };
  const withCardData = (fn: (data: JsonObject) => void): NameMap<Uint8Array> => {
    const files = base();
    const c = json(files, "card.json");
    fn(c.data as JsonObject);
    return setJson(files, "card.json", c);
  };
  const withBook = (fn: (b: JsonObject) => void): NameMap<Uint8Array> => {
    const files = base();
    const b = json(files, "lorebook/book.json");
    fn(b);
    return setJson(files, "lorebook/book.json", b);
  };

  test("an untouched folder packs", () => expect(codes(base())).toEqual([]));

  test("bad-meta: missing, not JSON, unknown format / kind / container", () => {
    const missing = base();
    missing.delete(FOLDER_META);
    expect(codes(missing)).toEqual(["bad-meta"]);
    expect(codes(base().set(FOLDER_META, enc.encode("{")))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 2, kind: "card", container: "png" }))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 1, kind: "deck", container: "png" }))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 1, kind: "card", container: "zip" }))).toEqual(["bad-meta"]);
  });

  test("stray-file: an unreferenced file, a text file no marker points to, entries/ junk", () => {
    expect(codes(base().set("notes.txt", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("text/extra.md", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("lorebook/entries/a/notes.md", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("lorebook/entries/loose.json", enc.encode("{}")))).toEqual(["stray-file"]);
  });

  test("stray-file: a lorebook folder with card.json", () => {
    const files = unpackCard(book(entry({ id: "a" })), "lorebook", { assets: new Map() }, { container: "json" });
    expect(codes(files.set("card.json", enc.encode("{}")))).toEqual(["stray-file"]);
  });

  test("missing-file: a marker's file, an entry's content, an embedded asset", () => {
    const a = base();
    a.delete("text/description.md");
    expect(codes(a)).toEqual(["missing-file"]);
    const b = base();
    b.delete("lorebook/entries/a/content.md");
    expect(codes(b)).toEqual(["missing-file"]);
    const c = withCardData((d) => void (d.assets = [{ type: "emotion", uri: "embeded://gone.png", name: "g", ext: "png" }]));
    expect(codes(c)).toEqual(["missing-file"]);
    const d = base();
    d.delete("lorebook/book.json");
    expect(codes(d)).toEqual(expect.arrayContaining(["missing-file"]));
  });

  test("bad-marker: in a place V4 doesn't require a string, malformed, or leaving the folder", () => {
    expect(codes(withCardData((d) => void (d.name = { $file: "text/description.md" })))).toContain("bad-marker");
    expect(codes(withCardData((d) => void (d.tags = [{ $file: "x.md" }])))).toEqual(["bad-marker"]);
    expect(codes(withCardData((d) => void (d.description = { $file: "text/description.md", x: 1 })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withCardData((d) => void (d.description = { $file: 3 })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withCardData((d) => void (d.description = { $file: "../x.md" })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withBook((b) => void (b.extensions = { $file: "x" })))).toEqual(["bad-marker"]);
  });

  test("not-json and not-utf8", () => {
    expect(codes(base().set("card.json", enc.encode("{ nope")))).toEqual(expect.arrayContaining(["not-json"]));
    expect(codes(base().set("lorebook/entries/a/entry.json", enc.encode("[")))).toEqual(expect.arrayContaining(["not-json"]));
    expect(codes(base().set("text/description.md", new Uint8Array([0x66, 0xff, 0xfe])))).toEqual(["not-utf8"]);
    expect(codes(base().set("greetings/alternate/001.md", new Uint8Array([0xc3])))).toEqual(["not-utf8"]);
  });

  test("entry-not-in-order", () => {
    expect(codes(withBook((b) => void (b.order = ["a"])))).toEqual(["entry-not-in-order"]);
  });

  test("order-without-entry", () => {
    expect(codes(withBook((b) => void (b.order = ["a", "b", "c"])))).toEqual(["order-without-entry"]);
    const files = base();
    files.delete("lorebook/entries/b/entry.json");
    files.delete("lorebook/entries/b/content.md");
    expect(codes(files)).toEqual(["order-without-entry"]);
  });

  test("duplicate-id: twice in order, or two entry folders with one id", () => {
    expect(codes(withBook((b) => void (b.order = ["a", "b", "a"])))).toEqual(["duplicate-id"]);
    const files = base();
    const b = json(files, "lorebook/entries/b/entry.json");
    files.set("lorebook/entries/b/entry.json", enc.encode(JSON.stringify({ ...b, id: "a" })));
    expect(codes(files)).toEqual(expect.arrayContaining(["duplicate-id"]));
  });

  test("entry-id-mismatch: an id whose folder isn't §2's, or no id", () => {
    const files = base();
    files.set("lorebook/entries/zz/entry.json", files.get("lorebook/entries/b/entry.json")!);
    files.set("lorebook/entries/zz/content.md", files.get("lorebook/entries/b/content.md")!);
    files.delete("lorebook/entries/b/entry.json");
    files.delete("lorebook/entries/b/content.md");
    expect(codes(files)).toEqual(["entry-id-mismatch"]);
    const noId = base();
    const { id: _id, ...rest } = json(noId, "lorebook/entries/b/entry.json");
    noId.set("lorebook/entries/b/entry.json", enc.encode(JSON.stringify(rest)));
    expect(codes(noId)).toEqual(expect.arrayContaining(["entry-id-mismatch"]));
  });

  test("two paths equal ignoring case: duplicate-id for entry folders, stray-file otherwise", () => {
    const problemsOf = (files: FolderFiles) => {
      try {
        packFolder(files);
      } catch (e) {
        return (e as FolderError).problems;
      }
      return [];
    };
    const entries = base();
    entries.set("lorebook/entries/A/entry.json", entries.get("lorebook/entries/a/entry.json")!);
    const caseProblem = problemsOf(entries).find((p) => p.message.includes("ignores case"));
    expect(caseProblem).toMatchObject({ code: "duplicate-id", path: "lorebook/entries/a/entry.json" });
    const text = base();
    text.set("TEXT/description.md", text.get("text/description.md")!);
    expect(problemsOf(text).find((p) => p.message.includes("ignores case"))).toMatchObject({ code: "stray-file", path: "text/description.md" });
  });

  test("two paths equal after Unicode normalization are stray-file", () => {
    const files = base();
    files.set("café.txt", enc.encode("a"));
    files.set("café.txt", enc.encode("b"));
    let problems: FolderError["problems"] = [];
    try {
      packFolder(files);
    } catch (e) {
      problems = (e as FolderError).problems;
    }
    expect(problems.find((p) => p.message.includes("ignores case"))).toMatchObject({ code: "stray-file" });
  });

  test("every problem is reported together, and nothing is built", () => {
    const files = withBook((b) => void (b.order = ["a", "c"]));
    files.delete("text/description.md");
    files.set("stray.txt", enc.encode("x"));
    files.set("greetings/alternate/001.md", new Uint8Array([0xff]));
    let caught: unknown;
    try {
      packFolder(files);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(FolderError);
    const problems = (caught as FolderError).problems;
    expect(problems.map((p) => p.code).sort()).toEqual(["entry-not-in-order", "missing-file", "not-utf8", "order-without-entry", "stray-file"]);
    expect(problems.find((p) => p.code === "stray-file")!.path).toBe("stray.txt");
    expect((caught as FolderError).message).toContain("stray.txt");
  });
});

describe("dot entries (.git/, .DS_Store, swap files)", () => {
  test("are ignored by pack: the folder packs identically", () => {
    const doc = card({ description: "D", character_book: { extensions: {}, entries: [entry({ id: "x", content: "X" })] } });
    const binaries = { image: makePng(), assets: new Map(Object.entries({ "embeded://a/b.png": new Uint8Array([1]) })) };
    const files = unpackCard(doc, "card", binaries, { container: "png" });
    files.set(".git/config", enc.encode("[core]"));
    files.set(".DS_Store", new Uint8Array([0, 0, 0, 1]));
    files.set("lorebook/entries/x/.content.md.swp", new Uint8Array([0xff, 0xfe]));
    files.set("assets/.hidden", new Uint8Array([9]));
    const back = packFolder(files);
    expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
    expect(back.binaries).toEqual(binaries);
  });

  test("are never written by unpack: an asset path with a dot segment is refused", () => {
    for (const key of ["embeded://.hidden/x.png", "embeded://a/.x", "__asset:.x"]) {
      expect(() => unpackCard(card(), "card", { assets: new Map(Object.entries({ [key]: new Uint8Array() })) }, { container: "charx" })).toThrow(FolderError);
    }
  });

  test("a marker pointing at a dot file is malformed", () => {
    const files = unpackCard(card({ description: "D" }), "card", { assets: new Map() }, { container: "json" });
    const c = json(files, "card.json");
    (c.data as JsonObject).description = { $file: "text/.description.md" };
    files.set("card.json", enc.encode(JSON.stringify(c)));
    expect(codes(files)).toEqual(["bad-marker", "stray-file"]);
  });
});

describe("case-insensitive file systems", () => {
  test("ids equal ignoring case both get hashed folders, and round-trip", () => {
    const doc = card({ character_book: { extensions: {}, entries: [entry({ id: "A", content: "1" }), entry({ id: "a", content: "2" }), entry({ id: "b" })] } });
    const files = roundTrip(doc, "card", { assets: new Map() }, { container: "json" });
    const folders = [...files.keys()].filter((p) => p.endsWith("/entry.json")).map((p) => p.split("/")[2]).sort();
    expect(folders).toEqual([hashed("A"), hashed("a"), "b"].sort());
    expect(folders.filter((f) => f!.startsWith("e-"))).toHaveLength(2);
  });

  test("asset paths equal ignoring case are refused on unpack", () => {
    const binaries = { assets: new Map(Object.entries({ "embeded://img/X.png": new Uint8Array([1]), "embeded://img/x.png": new Uint8Array([2]) })) };
    expect(() => unpackCard(card(), "card", binaries, { container: "charx" })).toThrow(/ignores case/);
    expect(() => unpackCard(card(), "card", { assets: new Map(Object.entries({ "embeded://IMG": new Uint8Array(), "embeded://img/a": new Uint8Array() })) }, { container: "charx" })).toThrow(FolderError);
  });
});

describe("unpackCard refuses what a folder can't hold exactly", () => {
  const refused = (doc: JsonObject, kind: "card" | "lorebook" = "card", binaries: Binaries = { assets: new Map() }): FolderProblemCode[] => {
    try {
      unpackCard(doc, kind, binaries, { container: "json" });
    } catch (e) {
      if (e instanceof FolderError) return e.problems.map((p) => p.code);
      throw e;
    }
    return [];
  };

  test("an object with a $file key", () => expect(refused(card({ extensions: { x: { $file: "a" } } }))).toEqual(["bad-marker"]));
  test("a lorebook with its own order key", () => expect(refused({ ...book(entry()), data: { entries: [entry()], order: 1 } }, "lorebook")).toEqual(["bad-marker"]));
  test("a lorebook's own order key, with or without an entries list", () => {
    expect(refused({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "x", order: [] } }, "lorebook")).toEqual(["bad-marker"]);
    expect(refused({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "x", order: [1] } }, "lorebook")).toEqual(["bad-marker"]);
    expect(refused(card({ character_book: { extensions: {}, order: [] } }))).toEqual(["bad-marker"]);
  });
  test("a path with a control character", () => {
    for (const key of ["embeded://a\u0000b", "embeded://a\nb.png", "embeded://a\u007f", "__asset:x\u001f"]) {
      expect(refused(card(), "card", { assets: new Map(Object.entries({ [key]: new Uint8Array() })) })).toEqual(["bad-marker"]);
    }
  });
  test("two paths equal after Unicode normalization", () => {
    const binaries = { assets: new Map(Object.entries({ "embeded://café.png": new Uint8Array([1]), "embeded://café.png": new Uint8Array([2]) })) };
    expect(refused(card(), "card", binaries)).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: new Map(Object.entries({ "embeded://cafÉ.png": new Uint8Array([1]), "embeded://café.png": new Uint8Array([2]) })) })).toEqual(["bad-marker"]);
  });
  test("an entry with no usable id", () => expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: true })] } }))).toEqual(["entry-id-mismatch"]));
  test("two entries with one id or one folder", () => {
    expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: "a" }), entry({ id: "a" })] } }))).toEqual(["duplicate-id"]);
    expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "7" })] } }))).toEqual(["duplicate-id"]);
  });
  test("an embedded asset with no file", () => {
    expect(refused(card({ assets: [{ type: "icon", uri: "embeded://gone.png", name: "main", ext: "png" }] }))).toEqual(["missing-file"]);
  });
  test("a binary with no safe path", () => {
    expect(refused(card(), "card", { assets: new Map(Object.entries({ "embeded://../x": new Uint8Array() })) })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: new Map(Object.entries({ "embeded://__asset/x": new Uint8Array() })) })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: new Map(Object.entries({ "other:x": new Uint8Array() })) })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: new Map(Object.entries({ "embeded://a": new Uint8Array(), "embeded://a/b": new Uint8Array() })) })).toEqual(["bad-marker", "bad-marker"]); // the file that is a folder, and the clash named too
  });
  test("a book whose entries aren't a list stays whole in book.json", () => {
    const doc = { spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: "none" } };
    const files = roundTrip(doc, "lorebook", { assets: new Map() }, { container: "json" });
    expect([...files.keys()].sort()).toEqual([FOLDER_META, "book.json"].sort());
  });
});

describe("folderDigest", () => {
  const files = (): Map<string, Uint8Array> => new Map([["b.md", enc.encode("b")], ["a.md", enc.encode("a")]]);
  test("is sha256 hex, independent of insertion order", async () => {
    const d = await folderDigest(files());
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(await folderDigest(new Map([...files()].reverse()))).toBe(d);
  });
  test("leaves out dot paths, as pack does", async () => {
    expect(await folderDigest(files().set(".git/HEAD", enc.encode("ref")).set("x/.swp", enc.encode("")))).toBe(await folderDigest(files()));
  });
  test("changes with a path or a content", async () => {
    const d = await folderDigest(files());
    expect(await folderDigest(files().set("a.md", enc.encode("A")))).not.toBe(d);
    const renamed = files();
    renamed.set("c.md", renamed.get("a.md")!);
    renamed.delete("a.md");
    expect(await folderDigest(renamed)).not.toBe(d);
    expect(await folderDigest(new Map([["ab", enc.encode("")]]))).not.toBe(await folderDigest(new Map([["a", enc.encode("b")]])));
  });
});

describe("unpackCard applies the asset path rule", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const run = (keys: string[]) =>
    unpackCard(card(), "card", { assets: new Map(keys.map((k) => [k, bytes])) }, { container: "json" });
  test.each(["embeded://assets/aux.png", "embeded://assets/a:b.png", "embeded://assets/x./y.png"])("refuses %s, naming it", (key) => {
    expect(() => run([key])).toThrow(expect.objectContaining({ problems: [expect.objectContaining({ path: key, code: "bad-marker" })] }));
  });
  test("refuses two keys that are one file once case is folded", () => {
    expect(() => run(["embeded://a/B.png", "embeded://a/b.png"])).toThrow(FolderError);
  });
  test("still writes a plain path", () => {
    expect([...run(["embeded://a/b.png"]).keys()]).toContain("assets/a/b.png");
  });
});
