// Phase 11 final review fix wave: a __proto__ asset on CHARX write, empty items in a list decorator, zip inflate
// amplification, a zip member name starting with U+FEFF, a skipped iTXt/zTXt card chunk, Agnai's falsy characterBook,
// and the refusal of a card's data with no spec and no top-level name.
import { describe, expect, test } from "vitest";
import { deflateSync, inflateSync, zlibSync } from "fflate";
import {
  liftFile, liftJson, quickFix, ReadError, unpack, unpackItems, unzipMembers, validate, writeV4, type JsonObject, type PngChunk,
} from "../src/index.ts";
import { applyPatch } from "../src/patch.ts";
import { storedZip } from "../src/container/zip-write.ts";
import { read as refRead } from "./helpers/reference.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { buildZip } from "./helpers/zip-build.ts";
import { contentOf, entry, found, withEntries } from "./helpers/lint.ts";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const errorOf = (f: () => unknown): ReadError | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof ReadError) return e;
    throw e;
  }
  return undefined;
};
const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "X", ...data } });
const asset = (path: string, name: string) => ({ type: "other", uri: `embeded://${path}`, name, ext: "bin" });

describe("1. CHARX write keeps an asset whose path is __proto__, and every asset in its place", () => {
  test("card.json with assets __proto__ and ok.bin: written as CHARX, all three files are there and read back", () => {
    const card = v3({ assets: [asset("__proto__", "blob"), asset("ok.bin", "ok")] });
    const bytes = buildZip([
      { name: "card.json", data: enc(JSON.stringify(card)) }, { name: "__proto__", data: new Uint8Array([1, 2, 3]) }, { name: "ok.bin", data: new Uint8Array([4]) },
    ]);
    const lifted = liftFile(bytes, "t.charx");
    const out = writeV4(lifted.doc, lifted.binaries, "charx");
    expect([...unzipMembers(out.bytes, 1e9).keys()]).toStrictEqual(["card_v4.json", "__proto__", "ok.bin"]);
    const back = unpack(out.bytes);
    expect(back.binaries.assets.has("embeded://__proto__")).toBe(true);
    expect([...back.binaries.assets.get("embeded://__proto__")!]).toStrictEqual([1, 2, 3]);
    expect([...back.binaries.assets.get("embeded://ok.bin")!]).toStrictEqual([4]);
    expect(refRead(out.bytes).assets.map((a) => a.path)).toStrictEqual(["__proto__", "ok.bin"]);
    expect(out.changes.filter((c) => c.kind === "loss")).toStrictEqual([]);
  });
  test("an asset named 5 keeps its place after the card file", () => {
    const card = v3({ assets: [asset("a.bin", "a"), asset("5", "five")] });
    const bytes = storedZip([["card.json", enc(JSON.stringify(card))], ["a.bin", new Uint8Array([1])], ["5", new Uint8Array([5])]]);
    const lifted = liftFile(bytes, "t.charx");
    const out = writeV4(lifted.doc, lifted.binaries, "charx");
    expect([...unzipMembers(out.bytes, 1e9).keys()]).toStrictEqual(["card_v4.json", "a.bin", "5"]);
  });
});

describe("2. empty items in a list decorator are a warning, not an error", () => {
  const ERR = "decorator-bad-value";
  const WARN = "decorator-empty-list-item";
  const repros = [
    ["@@exclude_keys a, b,\nbody", "@@exclude_keys a, b\nbody"],
    ["@@exclude_keys a,,k\nbody", "@@exclude_keys a,k\nbody"],
  ] as const;
  for (const [content, fixed] of repros) {
    test(`${JSON.stringify(content)}: no error, one warning, and the quick fix gives ${JSON.stringify(fixed)}`, () => {
      const doc = withEntries(entry({ keys: ["a"], content }));
      expect(found(doc, ERR)).toStrictEqual([]);
      const warnings = found(doc, WARN);
      expect(warnings.map((d) => [d.severity, d.path])).toStrictEqual([["warning", "/data/character_book/entries/0/content"]]);
      const after = applyPatch(doc, quickFix(doc, "card", warnings[0]!)!);
      expect(contentOf(after)).toBe(fixed);
      expect(found(after, WARN)).toStrictEqual([]);
    });
  }
  test("a fallback line's empty items are found and removed too", () => {
    const doc = withEntries(entry({ keys: ["a"], content: "@@myapp_x\n@@@exclude_keys ,a,\nbody" }));
    const warnings = found(doc, WARN);
    expect(warnings).toHaveLength(1);
    expect(contentOf(applyPatch(doc, quickFix(doc, "card", warnings[0]!)!))).toBe("@@myapp_x\n@@@exclude_keys a\nbody");
  });
  test("a list of only commas is still an error, and gets no empty-item warning", () => {
    const doc = withEntries(entry({ keys: ["a"], content: "@@exclude_keys , ,\nbody" }));
    expect(found(doc, ERR).map((d) => d.message)).toStrictEqual(["@@exclude_keys takes a list of keys."]);
    expect(found(doc, WARN)).toStrictEqual([]);
  });
  test("ccedit's own step 5 merge (a V2 entry with a trailing comma and secondary keys) lifts with no error", () => {
    const e = { keys: ["a"], content: "@@exclude_keys a,\nbody", enabled: true, insertion_order: 0, use_regex: false, selective: true, secondary_keys: ["k"], extensions: { selectiveLogic: 2 } };
    const lifted = liftJson({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "X", character_book: { entries: [e], extensions: {} } } });
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toStrictEqual([]);
    expect(validate(lifted.doc, "card").filter((d) => d.rule === WARN)).toHaveLength(1);
  });
});

const zeros = (mb: number): Uint8Array => deflateSync(new Uint8Array(mb * 1024 * 1024), { level: 9 });

/** Probe 3: one local entry holding a deflate stream of `mb` MB of zeros, and `n` central records that all point at
 * it, each declaring an uncompressed size of 1. */
function sharedStream(n: number, mb: number, stream = zeros(mb)): Uint8Array {
  const local = new Uint8Array(31);
  const dv = new DataView(local.buffer);
  dv.setUint32(0, 0x04034b50, true);
  dv.setUint16(8, 8, true);
  dv.setUint16(26, 1, true);
  local[30] = 0x61;
  const parts: Uint8Array[] = [local, stream];
  const cdStart = local.length + stream.length;
  let cdSize = 0;
  for (let i = 0; i < n; i++) {
    const name = enc(`f${i}`);
    const c = new Uint8Array(46 + name.length);
    const v = new DataView(c.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(10, 8, true);
    v.setUint32(20, stream.length, true);
    v.setUint32(24, 1, true);
    v.setUint16(28, name.length, true);
    c.set(name, 46);
    parts.push(c);
    cdSize += c.length;
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, n, true);
  ev.setUint16(10, n, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  parts.push(end);
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}

/** A ZIP64 archive whose one central record's extra field runs to the end of the file, so its ZIP64 size would be
 * read from past the end: the extra holds an unknown field (over the ZIP64 end records) and then a ZIP64 field (id 1)
 * of no length made of the end record's last four bytes. */
function zip64ExtraAtEof(): Uint8Array {
  const packed = deflateSync(enc("hello"));
  const name = enc("a");
  const localLen = 30 + name.length;
  const cd = localLen + packed.length;
  // Central record: 46 + name, then its extra field to the end of the file.
  const z = cd + 46 + name.length + 4; // the ZIP64 end record, inside the unknown field's data
  const e = z + 56 + 20;
  const total = e + 22;
  const b = new Uint8Array(total);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(8, 8, true);
  v.setUint32(18, packed.length, true);
  v.setUint32(22, 5, true);
  v.setUint16(26, name.length, true);
  b.set(name, 30);
  b.set(packed, localLen);
  v.setUint32(cd, 0x02014b50, true);
  v.setUint16(cd + 10, 8, true);
  v.setUint32(cd + 20, packed.length, true);
  v.setUint32(cd + 24, 0xffffffff, true); // size in the ZIP64 extra
  v.setUint16(cd + 28, name.length, true);
  v.setUint16(cd + 30, total - (cd + 46 + name.length), true);
  b.set(name, cd + 46);
  const x = cd + 46 + name.length;
  v.setUint16(x, 0x9999, true);
  v.setUint16(x + 2, e + 18 - (x + 4), true);
  v.setUint32(z, 0x06064b50, true);
  v.setUint32(z + 32, 1, true);
  v.setUint32(z + 40, z - cd, true);
  v.setUint32(z + 48, cd, true);
  v.setUint32(z + 56, 0x07064b50, true);
  v.setUint32(e, 0x06054b50, true);
  v.setUint16(e + 8, 1, true);
  v.setUint16(e + 10, 1, true);
  v.setUint16(e + 18, 1, true); // the ZIP64 field's id (the high half of the end record's directory offset)
  v.setUint16(e + 20, 0, true); // its length (the comment length)
  return b;
}

describe("3. zip inflate can't be amplified", () => {
  test("probe 3: 20 central records sharing one 64 MB-of-zeros stream are refused in under 200 ms", { retry: 2 }, () => {
    const bytes = sharedStream(20, 64);
    const t = performance.now();
    expect(errorOf(() => unpackItems(bytes))?.code).toBe("bad-zip");
    expect(performance.now() - t).toBeLessThan(200);
  });
  test("two records pointing at the same local entry are refused, even when small", () => {
    expect(errorOf(() => unzipMembers(sharedStream(2, 0.001), 1e9))?.code).toBe("bad-zip");
  });
  test("a stream that expands past its declared size is refused without decoding it all", { retry: 2, timeout: 20_000 }, () => {
    // One record declaring 1 byte for a stream of 64 MB of zeros. The bound is relative, so a loaded machine doesn't
    // fail it: refusing takes well under a third of decoding the whole stream into a buffer of the declared size (what
    // the reader did before).
    const stream = zeros(64);
    const bytes = sharedStream(1, 64, stream);
    let t = performance.now();
    inflateSync(stream, { out: new Uint8Array(1) });
    const whole = performance.now() - t;
    t = performance.now();
    expect(errorOf(() => unzipMembers(bytes, 1e9))?.code).toBe("bad-zip");
    expect(performance.now() - t).toBeLessThan(whole / 3);
  });
  test("a stream that expands past its declared size by one byte is refused", () => {
    const bytes = buildZip([{ name: "a.bin", data: enc("hello"), deflate: true, declaredSize: 4 }]);
    expect(errorOf(() => unzipMembers(bytes, 1e9))?.code).toBe("bad-zip");
  });
  test("a stream of exactly its declared size, and a large one, still read", () => {
    const data = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 7919) % 251);
    const members = unzipMembers(buildZip([{ name: "a.bin", data: enc("hello"), deflate: true }, { name: "b.bin", data, deflate: true }]), 1e9);
    expect(new TextDecoder().decode(members.get("a.bin"))).toBe("hello");
    expect(members.get("b.bin")).toStrictEqual(data);
  });
  test("a ZIP64 extra field at the end of the file is refused", () => {
    expect(errorOf(() => unzipMembers(zip64ExtraAtEof(), 1e9))?.code).toBe("bad-zip");
  });
});

describe("6. a zip member name keeps a leading U+FEFF", () => {
  test("a member named \"\\uFEFFcard.json\" is not read as the card", () => {
    const bytes = storedZip([["\uFEFFcard.json", enc(JSON.stringify(v3({ name: "B" })))]]);
    expect([...unzipMembers(bytes, 1e9).keys()]).toStrictEqual(["\uFEFFcard.json"]);
    expect(errorOf(() => liftFile(bytes, "b.charx"))).toBeInstanceOf(ReadError);
    // The reference library (fflate's name decoding) drops the U+FEFF and reads this member as card.json; the final
    // review's ruling keeps the name as written.
  });
});

describe("7. a skipped iTXt/zTXt card chunk is a loss: PNG export drops it", () => {
  const compressed = (keyword: string, json: unknown): PngChunk =>
    ({ type: "zTXt", data: new Uint8Array([...enc(keyword), 0, 0, ...zlibSync(enc(enc(JSON.stringify(json)).toBase64()))]) });
  const international = (keyword: string, json: unknown): PngChunk =>
    ({ type: "iTXt", data: new Uint8Array([...enc(keyword), 0, 0, 0, 0, 0, ...enc(enc(JSON.stringify(json)).toBase64())]) });
  test("the zTXt and iTXt chunks are reported as losses that say export doesn't keep them", () => {
    const bytes = makePng([compressed("ccv4", v3({ name: "Z" })), international("ccv3", v3({ name: "I" })), cardChunk("chara", v3({ name: "T" }))]);
    const changes = liftFile(bytes, "t.png").report.changes.filter((c) => c.message.includes("skipped"));
    expect(changes.map((c) => [c.kind, c.message])).toStrictEqual([
      ["loss", "A zTXt ccv4 chunk was skipped: a reader reads a card only from a tEXt chunk (§4.2). It isn't kept when the card is written as PNG."],
      ["loss", "An iTXt ccv3 chunk was skipped: a reader reads a card only from a tEXt chunk (§4.2). It isn't kept when the card is written as PNG."],
    ]);
  });
});

describe("8. an Agnai character's falsy characterBook is kept", () => {
  const agnai = (characterBook: unknown): JsonObject =>
    ({ kind: "character", name: "Ag", persona: { kind: "text", attributes: { text: ["p"] } }, greeting: "hi", scenario: "", sampleChat: "", characterBook } as JsonObject);
  for (const b of [false, "", 0]) {
    test(`characterBook ${JSON.stringify(b)}: kept in extensions.ccedit.original with a loss`, () => {
      const lifted = liftJson(agnai(b));
      const data = lifted.doc.data as JsonObject;
      expect(data.character_book).toBeUndefined();
      const original = ((data.extensions as JsonObject).ccedit as JsonObject).original as JsonObject;
      expect(original["/characterBook"]).toStrictEqual(b);
      expect(lifted.report.changes.filter((c) => c.kind === "loss" && c.path.endsWith("~1characterBook")).map((c) => c.before)).toStrictEqual([b]);
    });
  }
  test("a null or absent characterBook gives no loss", () => {
    for (const b of [null, undefined]) {
      const lifted = liftJson(agnai(b));
      expect(lifted.report.changes.filter((c) => c.path.endsWith("~1characterBook"))).toStrictEqual([]);
    }
  });
});

describe("9. a card's data with no spec and no top-level name", () => {
  test("is refused with a message naming the missing name", () => {
    for (const json of [{ data: { name: "x" } }, { data: {} }]) {
      const err = errorOf(() => liftJson(json));
      expect(err?.code).toBe("no-card");
      expect(err?.message).toBe("This looks like a card's data with no spec and no top-level name, so its version can't be told.");
    }
  });
  test("other JSON keeps the general message", () => {
    expect(errorOf(() => liftJson({ hello: 1 }))?.message).toBe("The file's JSON is not a character card or a lorebook.");
    expect(errorOf(() => liftJson({ data: "x" }))?.message).toBe("The file's JSON is not a character card or a lorebook.");
  });
});
