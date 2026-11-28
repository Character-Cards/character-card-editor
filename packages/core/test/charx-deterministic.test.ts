// Deterministic CHARX (packages/CHOICES.md, "CHARX"): the card file first, then the assets in the order given, each
// stored uncompressed and dated 1980-01-01 00:00, so the same card gives the same bytes on every write.
import { describe, expect, test, vi } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { unpack } from "../src/container/unpack.ts";
import { writeCard, writeV4 } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";
import { read } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const doc = liftJson({
  spec: "chara_card_v3", spec_version: "3.0",
  data: {
    name: "Wren",
    assets: [
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: "embeded://assets/emotion/images/b.png", name: "b", ext: "png" },
      { type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" },
    ],
  },
}).doc;
const binaries = () => ({
  image: makePng(),
  assets: new Map(Object.entries({
    "embeded://assets/emotion/images/b.png": new Uint8Array([2, 2]),
    "embeded://assets/emotion/images/a.png": new Uint8Array([1]),
  })),
});

interface Local { name: string; method: number; time: number; date: number; packed: number; size: number }
/** The local file headers of a ZIP archive, in the order they are written. */
function locals(bytes: Uint8Array): Local[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Local[] = [];
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const packed = view.getUint32(at + 18, true);
    out.push({
      name: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)),
      method: view.getUint16(at + 8, true), time: view.getUint16(at + 10, true), date: view.getUint16(at + 12, true),
      packed, size: view.getUint32(at + 22, true),
    });
    at += 30 + nameLength + extra + packed;
  }
  return out;
}
const DOS_1980_01_01 = (0 << 9) | (1 << 5) | 1;

describe("deterministic CHARX", () => {
  test("two writes give the same bytes, whatever the time", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 24, 9, 30, 0));
      const a = writeV4(doc, binaries(), "charx").bytes;
      vi.setSystemTime(new Date(2031, 2, 3, 17, 45, 10));
      const b = writeV4(doc, binaries(), "charx").bytes;
      expect(b).toStrictEqual(a);
    } finally {
      vi.useRealTimers();
    }
  });

  test("every entry is stored (level 0) and dated 1980-01-01 00:00", () => {
    const entries = locals(writeV4(doc, binaries(), "charx").bytes);
    expect(entries.length).toBe(4);
    for (const e of entries) {
      expect(e.method).toBe(0);
      expect(e.packed).toBe(e.size);
      expect(e.time).toBe(0);
      expect(e.date).toBe(DOS_1980_01_01);
    }
  });

  test("the card file comes first, then the assets in the order given", () => {
    expect(locals(writeV4(doc, binaries(), "charx").bytes).map((e) => e.name)).toStrictEqual([
      "card_v4.json", "assets/emotion/images/b.png", "assets/emotion/images/a.png", "assets/icon/images/main.png",
    ]);
    // With the V3.1 companion, both card files come before the assets.
    const both = writeCard(doc, binaries(), "charx", { target: "v4+v31" }).bytes;
    expect(locals(both).map((e) => e.name).slice(0, 2)).toStrictEqual(["card_v4.json", "card.json"]);
  });

  test("an integer-like asset path keeps its place after the card file", () => {
    const d = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N",
      assets: [{ type: "x", uri: "embeded://z.png", name: "z", ext: "png" }, { type: "x", uri: "embeded://5", name: "five", ext: "png" }] } }).doc;
    const bytes = writeV4(d, { assets: new Map(Object.entries({ "embeded://z.png": new Uint8Array([3]), "embeded://5": new Uint8Array([5]) })) }, "charx").bytes;
    expect(locals(bytes)[0]!.name).toBe("card_v4.json");
  });

  test("the reference library and ccedit's own unpack read it back", () => {
    const w = writeV4(doc, binaries(), "charx");
    const r = read(w.bytes);
    expect(r.version).toBe("v4");
    expect(r.card).toStrictEqual(JSON.parse(JSON.stringify(w.doc)));
    expect(r.assets.map((a) => a.path)).toStrictEqual(["assets/emotion/images/b.png", "assets/emotion/images/a.png", "assets/icon/images/main.png"]);
    const own = unpack(w.bytes);
    expect(withoutOwn(own.chosen.json as JsonObject)).toStrictEqual(withoutOwn(w.doc));
    expect([...own.binaries.assets.keys()].sort()).toStrictEqual([
      "embeded://assets/emotion/images/a.png", "embeded://assets/emotion/images/b.png", "embeded://assets/icon/images/main.png",
    ]);
  });

  test("a non-ASCII path is written as UTF-8 and read back", () => {
    const d = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N",
      assets: [{ type: "x", uri: "embeded://assets/x/é.png", name: "e", ext: "png" }] } }).doc;
    const bytes = writeV4(d, { assets: new Map(Object.entries({ "embeded://assets/x/é.png": new Uint8Array([9]) })) }, "charx").bytes;
    expect(read(bytes).assets.map((a) => a.path)).toStrictEqual(["assets/x/é.png"]);
    expect([...unpack(bytes).binaries.assets.keys()]).toStrictEqual(["embeded://assets/x/é.png"]);
  });
});
