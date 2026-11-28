// Phase 11 Task 2: the reading rows of packages/CHOICES.md (character-card-specs 7344f8e) that decide which files open.
// Each describe is titled with the row's Area title. Where a row decides which card a file holds, the vendored
// reference library's `read` on the same bytes is the expectation.
import { describe, expect, test } from "vitest";
import { zlibSync } from "fflate";
import {
  decodeBase64, detect, liftFile, liftJson, ReadError, textChunk, unpack, unzipMembers, type Json, type JsonObject, type PngChunk,
} from "../src/index.ts";
import { read as refRead, toV4 } from "./helpers/reference.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { JPEG } from "./helpers/voxta-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { buildZip, type ZipEntry } from "./helpers/zip-build.ts";
import { NameMap } from "../src/name-map.ts";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};
const errorOf = (f: () => unknown): ReadError | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof ReadError) return e;
    throw e;
  }
  return undefined;
};
const card = (name: string): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name } });
const cardFile = (name: string): ZipEntry => ({ name: "card.json", data: enc(JSON.stringify(card(name))) });
/** The card ccedit reads from a file, as the cross-check compares it: the chosen payload's JSON. */
const ours = (bytes: Uint8Array): Json => unpack(bytes).chosen.json as Json;
const UTF8_INFO = "Some bytes were not valid UTF-8 and were replaced with U+FFFD";
const infos = (bytes: Uint8Array, name: string): string[] =>
  liftFile(bytes, name).report.changes.filter((c) => c.kind === "info").map((c) => c.message);

describe("CHARX, locating", () => {
  test("an archive after bytes that are not a JPEG is found from its end record", () => {
    const bytes = buildZip([cardFile("Pre")], { prefix: enc("GIF89a and some picture data") });
    expect(ours(bytes)).toStrictEqual(card("Pre"));
    expect(refRead(bytes).card).toStrictEqual(card("Pre"));
    expect((liftFile(bytes, "pre.charx").doc.data as JsonObject).name).toBe("Pre");
  });
  test("a JPEG whose data holds a stray PK\\3\\4 before the archive", () => {
    const jpeg = join(JPEG.subarray(0, 20), new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9]), JPEG.subarray(20));
    const bytes = buildZip([cardFile("Stray"), { name: "a.png", data: makePng() }], { prefix: jpeg });
    expect(ours(bytes)).toStrictEqual(card("Stray"));
    expect(refRead(bytes).card).toStrictEqual(card("Stray"));
  });
  test("offsets adjusted for the prefix (zip -A)", () => {
    const bytes = buildZip([cardFile("Adjusted")], { prefix: JPEG, adjust: true });
    expect(ours(bytes)).toStrictEqual(card("Adjusted"));
    expect(refRead(bytes).card).toStrictEqual(card("Adjusted"));
  });
  test("a ZIP64 archive, alone and after a JPEG, stored and deflated", () => {
    for (const prefix of [undefined, JPEG]) {
      const entries: ZipEntry[] = [{ ...cardFile("Sixty-four"), deflate: true }, { name: "x.txt", data: enc("x") }];
      const bytes = buildZip(entries, { zip64: true, ...(prefix ? { prefix } : {}) });
      expect(ours(bytes)).toStrictEqual(card("Sixty-four"));
      expect(refRead(bytes).card).toStrictEqual(card("Sixty-four"));
      expect(Object.keys(unpack(bytes).binaries.assets)).toStrictEqual(["embeded://x.txt"]);
    }
  });
  test("the end record is searched for over at most the last 65,557 bytes (22 + a 65,535-byte comment)", () => {
    const longest = buildZip([cardFile("Comment")], { comment: new Uint8Array(65_535).fill(32) });
    expect(ours(longest)).toStrictEqual(card("Comment"));
    expect(refRead(longest).card).toStrictEqual(card("Comment"));
    // One byte more after the record: it is past the window, so no archive is found, here or in the reference.
    const past = join(buildZip([cardFile("Comment")], { comment: new Uint8Array(65_535).fill(32) }), enc(" "));
    expect(errorOf(() => unpack(past))?.code).toBe("bad-zip");
    expect(refRead(past).card).toBeNull();
    const afterJpeg = join(buildZip([cardFile("Comment")], { prefix: JPEG }), new Uint8Array(65_536));
    expect(errorOf(() => unpack(afterJpeg))?.code).toBe("bad-json");
  });
  test("an archive over maxExpanded is too-large, with or without a prefix and with ZIP64 sizes", () => {
    const big: ZipEntry = { name: "card.json", data: enc(JSON.stringify(card("x".repeat(5000)))), deflate: true };
    for (const options of [{}, { prefix: JPEG }, { prefix: JPEG, adjust: true }, { zip64: true }, { zip64: true, prefix: enc("prefix") }]) {
      expect(errorOf(() => unpack(buildZip([big], options), { maxExpanded: 1000 }))?.code, JSON.stringify(options)).toBe("too-large");
    }
    // A size declared far beyond the limit is refused before anything is inflated.
    const liar = buildZip([cardFile("L"), { name: "huge.bin", data: enc("small"), deflate: true, declaredSize: 2 ** 40 }], { zip64: true, prefix: JPEG });
    expect(errorOf(() => unpack(liar))?.code).toBe("too-large");
  });
});

describe("CHARX, entries", () => {
  test("a path given twice keeps its first place and the last file's bytes; the earlier bytes are reported", () => {
    const bytes = buildZip([
      cardFile("First"), { name: "a.txt", data: enc("one") }, { name: "b.txt", data: enc("b") },
      { name: "a.txt", data: enc("two") }, { name: "b.txt", data: enc("b") }, cardFile("Last"),
    ]);
    const repeats: [string, boolean][] = [];
    const members = unzipMembers(bytes, 1e9, undefined, (name, same) => repeats.push([name, same]));
    expect(repeats).toStrictEqual([["a.txt", false], ["b.txt", true], ["card.json", false]]);
    expect(members).toBeInstanceOf(NameMap); // phase 18: a Map of names that costs a long one its length
    expect([...members.keys()]).toStrictEqual(["card.json", "a.txt", "b.txt"]);
    expect(new TextDecoder().decode(members.get("a.txt"))).toBe("two");
    expect(ours(bytes)).toStrictEqual(card("Last"));
    expect(refRead(bytes).card).toStrictEqual(card("Last"));
    const changes = liftFile(bytes, "twice.charx").report.changes.filter((c) => c.step === "container");
    expect(changes.map((c) => [c.kind, c.message])).toStrictEqual([
      ["loss", "The archive holds more than one file named \"a.txt\"; a reader uses the last, so the earlier one was left out."],
      ["info", "The archive holds the file \"b.txt\" more than once with the same bytes; one copy is kept."],
      ["loss", "The archive holds more than one file named \"card.json\"; a reader uses the last, so the earlier one was left out."],
    ]);
  });
  test("__proto__ is an ordinary path", () => {
    // Built by hand: fflate's zipSync takes its files as a plain object, where `__proto__` is no key.
    const bytes = buildZip([cardFile("P"), { name: "__proto__", data: enc("x") }]);
    const members = unzipMembers(bytes, 1e9);
    expect([...members.keys()]).toStrictEqual(["card.json", "__proto__"]);
    const u = unpack(bytes);
    expect(Object.hasOwn(u.binaries.assets, "embeded://__proto__")).toBe(true);
    expect(refRead(bytes).assets.map((a) => a.path)).toStrictEqual(["__proto__"]);
  });
});

describe("Base64", () => {
  const text = JSON.stringify(card("Sixty"));
  const b64 = enc(text).toBase64();
  const chunk = (t: string): Uint8Array => makePng([textChunk("ccv3", t)]);
  test("whitespace and trailing = are ignored; a length not a multiple of four is read for its whole bytes", () => {
    const wrapped = b64.replace(/.{0,10}/g, (s) => `${s}\r\n \t`);
    const unpadded = b64.replace(/=+$/, "");
    // Whole groups of four, then one character: its six bits make no whole byte.
    const whole = enc(`${text}${" ".repeat((3 - (text.length % 3)) % 3)}`).toBase64();
    const cases = [wrapped, `${b64}===`, unpadded, ` ${b64} `, `${whole}A`];
    for (const t of cases) {
      const bytes = chunk(t);
      expect(ours(bytes), JSON.stringify(t)).toStrictEqual(card("Sixty"));
      expect(refRead(bytes).card, JSON.stringify(t)).toStrictEqual(card("Sixty"));
    }
    expect([...decodeBase64("QUJD")!]).toStrictEqual([65, 66, 67]);
    expect([...decodeBase64("QUI")!]).toStrictEqual([65, 66]);
    expect([...decodeBase64("QQ")!]).toStrictEqual([65]);
    expect([...decodeBase64("Q")!]).toStrictEqual([]);
  });
  test("a long run of '=' that is not at the end is decoded in linear time", () => {
    // `/=+$/` retries at every '=' of the run, so 1 MB of '=' followed by a letter took minutes (quadratic).
    const hostile = "=".repeat(1_000_000) + "A";
    const started = performance.now();
    expect(decodeBase64(hostile)).toBeNull();
    expect(decodeBase64("QUI" + "=".repeat(1_000_000))).toStrictEqual(new Uint8Array([65, 66]));
    expect(performance.now() - started).toBeLessThan(1000);
  });
  test("any other character makes the chunk unreadable", () => {
    for (const t of [`${b64.slice(0, 8)}*${b64.slice(8)}`, `${b64.slice(0, 8)}=${b64.slice(8)}`, b64.replaceAll("+", "-"), `${b64}é`]) {
      if (t === b64) continue;
      const bytes = chunk(t);
      expect(errorOf(() => unpack(bytes))?.code, JSON.stringify(t)).toBe("bad-json");
      expect(refRead(bytes).card, JSON.stringify(t)).toBeNull();
    }
    expect(decodeBase64("QU=JD")).toBeNull();
  });
  test("a legacy asset chunk is read the same way", () => {
    const u = unpack(makePng([cardChunk("ccv3", card("A")), textChunk("chara-ext-asset_:a.png", "UElY\n")]));
    expect(new TextDecoder().decode(u.binaries.assets["__asset:a.png"])).toBe("PIX");
  });
});

describe("Assets in PNG", () => {
  test("chara-ext-asset_{path} without a colon reads as __asset:{path}, as the colon form does", () => {
    const bytes = makePng([cardChunk("ccv3", card("A")), textChunk("chara-ext-asset_smile.png", btoa("ONE")), textChunk("chara-ext-asset_:frown.png", btoa("TWO"))]);
    const assets = unpack(bytes).binaries.assets;
    expect(Object.keys(assets)).toStrictEqual(["__asset:smile.png", "__asset:frown.png"]);
    expect(new TextDecoder().decode(assets["__asset:smile.png"])).toBe("ONE");
    expect(refRead(bytes).assets.map((a) => a.path)).toStrictEqual(["__asset:smile.png", "__asset:frown.png"]);
  });
});

describe("Versions", () => {
  const V1 = { description: "d", personality: "", scenario: "", first_mes: "", mes_example: "" };
  test("a spec of null with a top-level name is V1; with an application's marker, that application's file", () => {
    expect(detect({ spec: null, name: "N", ...V1 }).form).toBe("v1");
    expect(detect({ spec: null, kind: "character", name: "Wren" }).form).toBe("agnai-character");
    expect(detect({ spec: null, entries: { 0: { uid: 0, content: "Fog." } } }).form).toBe("st-world-info");
  });
  test("a name key of any value with no spec is V1: null is read as absent, another type is dropped", () => {
    for (const name of [null, 5, "Named"]) {
      const input = { name, ...V1 } as JsonObject;
      expect(detect(input).form).toBe("v1");
      const lifted = liftJson(structuredClone(input), { extras: false });
      const ref = toV4(structuredClone(input));
      expect(withoutOwn(lifted.doc), JSON.stringify(name)).toStrictEqual(ref.card as Json);
      // A wrong-typed V1 field's spec loss is the "V1 fields" row's (a later task's); the value is reported either way.
      if (name !== 5) expect(lifted.report.specLosses, JSON.stringify(name)).toStrictEqual(ref.losses);
      else expect(lifted.report.changes.some((c) => c.kind === "loss" && c.path === "/data/name")).toBe(true);
    }
  });
  test("no spec and no top-level name is no card, whatever its shape", () => {
    for (const input of [{ spec_version: "2.0", data: { name: "N" } }, { spec_version: "3.0", data: { name: "N" } }, { data: { entries: [] } }]) {
      expect(errorOf(() => detect(input))?.code, JSON.stringify(input)).toBe("no-card");
      expect(refRead(enc(JSON.stringify(input))).card).toBeNull();
    }
    // A V1 card that also has data (Appendix D) still reads: it has its name.
    expect(detect({ name: "N", data: { name: "N" } }).form).toBe("v2");
  });
  test("chara_card_v4 with spec_version 3.1 is V4; chara_card_v3 with 3.1 is 3.1", () => {
    expect(detect({ spec: "chara_card_v4", spec_version: "3.1", data: {} }).form).toBe("v4");
    expect(detect({ spec: "chara_card_v3", spec_version: "3.1", data: { extensions: { rating: "general" } } }).form).toBe("v3+3.1");
  });
});

describe("PNG chunks", () => {
  const compressed = (keyword: string, json: unknown): PngChunk =>
    ({ type: "zTXt", data: join(enc(keyword), new Uint8Array([0, 0]), zlibSync(enc(enc(JSON.stringify(json)).toBase64()))) });
  const international = (keyword: string, json: unknown): PngChunk =>
    ({ type: "iTXt", data: join(enc(keyword), new Uint8Array([0, 0, 0, 0, 0]), enc(enc(JSON.stringify(json)).toBase64())) });
  test("a skipped zTXt or iTXt card chunk is named when the picture holds no other card", () => {
    const z = errorOf(() => liftFile(makePng([compressed("chara", card("Z"))]), "z.png"));
    expect(z?.code).toBe("no-card");
    expect(z?.message).toContain("a zTXt chara chunk was skipped");
    const i = errorOf(() => liftFile(makePng([international("ccv3", card("I"))]), "i.png"));
    expect(i?.code).toBe("no-card");
    expect(i?.message).toContain("an iTXt ccv3 chunk was skipped");
    expect(refRead(makePng([compressed("chara", card("Z"))])).card).toBeNull();
  });
  test("when another card is read, a loss names the skipped chunk (PNG export drops it)", () => {
    const bytes = makePng([compressed("ccv4", card("Z")), cardChunk("chara", card("T"))]);
    expect(ours(bytes)).toStrictEqual(card("T"));
    expect(refRead(bytes).card).toStrictEqual(card("T"));
    const skipped = (b: Uint8Array) => liftFile(b, "t.png").report.changes.filter((c) => c.message.includes("skipped")).map((c) => [c.kind, c.message]);
    expect(skipped(bytes)).toStrictEqual([
      ["loss", "A zTXt ccv4 chunk was skipped: a reader reads a card only from a tEXt chunk (§4.2). It isn't kept when the card is written as PNG."],
    ]);
    expect(skipped(makePng([cardChunk("chara", card("T"))]))).toStrictEqual([]);
  });
});

describe("JSON bytes", () => {
  const bad = (s: string): Uint8Array => {
    const at = s.indexOf("NAME");
    return join(enc(s.slice(0, at)), new Uint8Array([0x4e, 0xff, 0xf0, 0x9f, 0x98]), enc(s.slice(at + 4)));
  };
  const text = JSON.stringify(card("NAME"));
  /** The name as the reference reads it: each maximal invalid sequence one U+FFFD. */
  const replacedName = "N��";
  test("invalid UTF-8 in a JSON file opens with U+FFFD and an info change", () => {
    const bytes = bad(text);
    expect(ours(bytes)).toStrictEqual(card(replacedName));
    expect(refRead(bytes).card).toStrictEqual(card(replacedName));
    expect(infos(bytes, "j.json").filter((m) => m.includes("UTF-8"))).toStrictEqual([`${UTF8_INFO} (invalid UTF-8 replaced in json).`]);
    expect(refRead(bytes).warnings).toStrictEqual(["invalid UTF-8 replaced in json"]);
  });
  test("in a PNG chunk's text, after its base64 is decoded", () => {
    const bytes = makePng([textChunk("ccv3", bad(text).toBase64())]);
    expect(ours(bytes)).toStrictEqual(card(replacedName));
    expect(infos(bytes, "p.png").filter((m) => m.includes("UTF-8"))).toStrictEqual([`${UTF8_INFO} (invalid UTF-8 replaced in ccv3).`]);
  });
  test("in a CHARX card file", () => {
    const bytes = buildZip([{ name: "card.json", data: bad(text) }]);
    expect(ours(bytes)).toStrictEqual(card(replacedName));
    expect(infos(bytes, "c.charx").filter((m) => m.includes("UTF-8"))).toStrictEqual([`${UTF8_INFO} (invalid UTF-8 replaced in card.json).`]);
  });
  test("only the chunk or file used counts", () => {
    const unused = makePng([cardChunk("ccv4", card("Four")), textChunk("ccv3", bad(text).toBase64())]);
    expect(infos(unused, "u.png").filter((m) => m.includes("UTF-8"))).toStrictEqual([]);
    const second = makePng([cardChunk("chara", card("One")), textChunk("chara", bad(text).toBase64())]);
    expect(infos(second, "s.png").filter((m) => m.includes("UTF-8"))).toStrictEqual([]);
    const clean = buildZip([{ name: "card.json", data: enc(text) }, { name: "card_v4.json", data: bad(JSON.stringify({ ...card("NAME"), spec: "chara_card_v4", spec_version: "4.0" })) }]);
    expect(infos(clean, "c.charx").filter((m) => m.includes("UTF-8"))).toHaveLength(1);
    expect(infos(enc(text), "j.json").filter((m) => m.includes("UTF-8"))).toStrictEqual([]);
  });
});

describe("Byte order mark", () => {
  const text = JSON.stringify(card("B"));
  test("exactly one is removed; a second one is text, so the card file is JSON that doesn't parse", () => {
    const one = enc(`﻿${text}`);
    const two = enc(`﻿﻿${text}`);
    expect(ours(one)).toStrictEqual(card("B"));
    expect(errorOf(() => unpack(two))?.code).toBe("bad-json");
    expect(ours(makePng([textChunk("ccv3", one.toBase64())]))).toStrictEqual(card("B"));
    expect(errorOf(() => unpack(makePng([textChunk("ccv3", two.toBase64())])))?.code).toBe("bad-json");
    expect(ours(buildZip([{ name: "card.json", data: one }]))).toStrictEqual(card("B"));
    expect(errorOf(() => unpack(buildZip([{ name: "card.json", data: two }])))?.code).toBe("bad-json");
    // A byte order mark is not a replacement.
    expect(infos(one, "b.json").filter((m) => m.includes("UTF-8"))).toStrictEqual([]);
  });
});
