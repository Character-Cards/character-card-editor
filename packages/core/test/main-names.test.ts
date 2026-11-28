// Phase 18 Task 3: the V3 export's main names (packages/CHOICES.md, "V3 export, main names"), its item limits and loss
// budget ("Conversion, item limits", "Loss reports"), the writers' check order and the byte views they take ("Byte
// inputs"), each against the vendored reference (character-card-specs cbab27a).
import { describe, expect, test } from "vitest";
import { liftJson, v4AsV3, writeCard, WriteError, type Binaries, type Json, type JsonObject } from "../src/index.ts";
import { exportV3, writeCharxWithV3, writePngWithV3 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { makePng } from "./helpers/png.ts";
import { unpack } from "../src/container/unpack.ts";
import { FolderError, unpackCard } from "../src/folder/index.ts";

const card = (data: JsonObject, top: JsonObject = {}): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", ...top, data: { name: "A", ...data } });
const asset = (extra: JsonObject = {}): JsonObject => ({ type: "icon", uri: "ccdefault:", name: "main", ext: "png", ...extra });

/** ccedit's card (its own keys removed) and spec losses, extras off, against the reference's; the input unchanged. */
function same(input: JsonObject): void {
  const before = structuredClone(input);
  const ref = exportV3(structuredClone(input) as never);
  expect(ref.error).toBeUndefined();
  for (const v4Only of ["keep", "drop"] as const) {
    const r = v4AsV3(input, "card", { extras: false, v4Only });
    expect(withoutOwn(r.doc)).toStrictEqual(ref.card as Json);
    expect(r.specLosses).toStrictEqual(ref.losses);
  }
  expect(input).toStrictEqual(before);
}

/** The error `run` throws (fails when it throws none). */
function thrown(run: () => unknown): Error {
  try {
    run();
  } catch (e) {
    return e as Error;
  }
  throw new Error("expected a throw");
}

describe("V3 export, main names", () => {
  test("two icons named main: the first that isn't a variant keeps it, the other is main2, reported changed", () => {
    same(card({ assets: [asset(), asset({ uri: "embeded://b.png" })] }));
    same(card({ assets: [asset({ lang: "fr", variant_of: "x" }), asset({ uri: "embeded://b.png" }), asset({ uri: "embeded://c.png" })] }));
    same(card({ assets: [asset({ lang: "fr", variant_of: "x" }), asset({ lang: "de", variant_of: "x" })] }));
  });
  test("a mainN that an asset's name or variant_of takes is skipped", () => {
    same(card({ assets: [asset(), asset({ name: "main2" }), asset({ uri: "embeded://c.png" }), asset({ name: "o", type: "background", lang: "x", variant_of: "main3" }), asset({ uri: "embeded://d.png" })] }));
  });
  test("backgrounds: two or more named main are renamed as the icons; none named main is valid and left so", () => {
    same(card({ assets: [asset({ type: "background" }), asset({ type: "background", uri: "embeded://b.png" })] }));
    same(card({ assets: [asset({ type: "background", lang: "fr", variant_of: "main" }), asset({ type: "background" }), asset({ type: "background", name: "main2" })] }));
    same(card({ assets: [asset({ type: "background", name: "a" }), asset({ type: "background", name: "b" })] }));
  });
  test("icons and none named main: the first that isn't a variant is named main, and a variant_of main is dropped first", () => {
    same(card({ assets: [asset({ name: "a" }), asset({ name: "b" })] }));
    same(card({ assets: [asset({ name: "a", lang: "fr", variant_of: "q" }), asset({ name: "b", lang: "de", variant_of: "q" })] }));
    same(card({ assets: [asset({ name: "a" }), asset({ name: "b" }), asset({ name: "c", lang: "de", variant_of: "main" })] }));
    same(card({ assets: [asset({ name: "a" }), asset({ name: "a-fr", lang: "fr", variant_of: "a" }), asset({ name: "b", lang: "de", variant_of: "main" })] }));
  });
  test("random asset lists give the reference's card and losses, variant_of included", { timeout: 60_000 }, () => {
    let withVariantOf = 0;
    let seed = 11;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
    const names = ["main", "main2", "main3", "a", "b"];
    for (let t = 0; t < 1000; t++) {
      const assets = Array.from({ length: 1 + rnd(6) }, (_, i) => {
        const a: JsonObject = { type: ["icon", "background", "other", "inline"][rnd(4)]!, uri: `embeded://f${i}.png`, name: names[rnd(names.length)]!, ext: "png" };
        if (rnd(3) === 0) a.lang = "fr";
        if (rnd(2) === 0) a.variant_of = names[rnd(names.length)]!;
        if (rnd(12) === 0) a.uri = "embeded://../x.png";
        return a;
      });
      if (assets.some((a) => a.variant_of !== undefined)) withVariantOf++;
      same(card({ assets }));
    }
    expect(withVariantOf).toBeGreaterThan(500);
  });
  test("a variant_of that would name another asset than in the input is dropped and reported, in both modes", () => {
    // variant-of-variant-pair: the second `x` loses its pair's claim, so is no variant, and the first's `variant_of: "x"`
    // (which named only variants) would come to name it.
    const input = card({ assets: [asset({ name: "x", lang: "en", variant_of: "x" }), asset({ name: "x", uri: "embeded://x.png", lang: "en", variant_of: "y" }), asset({ uri: "embeded://m.png" })] });
    same(input);
    for (const v4Only of ["keep", "drop"] as const) {
      const r = v4AsV3(input, "card", { extras: true, v4Only });
      expect(r.changes.filter((c) => c.path === "/data/assets/0/variant_of").map((c) => [c.kind, c.before])).toStrictEqual([["loss", "x"]]);
      const info = ((r.doc.data as JsonObject).extensions as JsonObject).asset_info as JsonObject[];
      expect(info).toStrictEqual([{ type: "icon", name: "x", lang: "en" }]);
    }
  });
  test("an icon written main takes every icon's variant_of naming its old name along, a variant's or not (changed)", () => {
    const input = card({ assets: [asset({ name: "b", variant_of: "a" }), asset({ name: "a", uri: "embeded://a.png", lang: "en", variant_of: "a" }), asset({ name: "c", uri: "embeded://c.png", variant_of: "b" })] });
    same(input);
    const r = v4AsV3(input, "card", { extras: true });
    expect(r.changes.filter((c) => c.path === "/data/assets/2/variant_of").map((c) => [c.kind, c.before, c.after])).toStrictEqual([["info", "b", "main"]]);
  });
  test("a long chain of freed variants is linear: about 50,000 links, a quarter of them in about a quarter of the time", { timeout: 60_000 }, () => {
    // Each icon is a variant of the next one's name, all one type; a claim drop at the end frees the chain back to front.
    const chain = (n: number): JsonObject => {
      const assets = Array.from({ length: n }, (_, i) => asset({ name: `n${i}`, uri: `embeded://f${i}.png`, lang: "en", variant_of: `n${i + 1}` }));
      assets.push(asset({ name: `n${n - 1}`, uri: "embeded://last.png", lang: "en", variant_of: "z" }));
      assets.push(asset({ uri: "embeded://m.png" }));
      return card({ assets });
    };
    same(chain(2_000));
    const time = (n: number): number => {
      const input = chain(n);
      const t = performance.now();
      const r = v4AsV3(input, "card", { extras: false, v4Only: "drop" });
      const ms = performance.now() - t;
      // Every link is freed: the n - 1 links, and the last asset's claim drop.
      expect(r.specLosses.filter((l) => l.pointer.endsWith("/variant_of")).length).toBeGreaterThanOrEqual(n - 1);
      return ms;
    };
    time(1_000); // warm up
    // The best of three runs each, so a busy machine skews the ratio less.
    const best = (n: number): number => Math.min(time(n), time(n), time(n));
    const small = best(12_499);
    const big = best(49_998);
    // A guard against a collapse only (a quadratic rescan here is about 10^9 steps); the ratio below is the check.
    expect(big).toBeLessThan(5000);
    // Linear is about 4 times the quarter; quadratic would be about 16.
    expect(big).toBeLessThan(8 * small + 100);
  });
  test("keep mode: a non-claiming asset's variant_of is a loss, never kept to come back naming an asset a drop freed", () => {
    const other = (name: string, uri: string, extra: JsonObject = {}): JsonObject => ({ type: "other", uri: `embeded://${uri}.png`, name, ext: "png", ...extra });
    const input = card({ assets: [other("x", "x1", { lang: "en", variant_of: "x" }), other("x", "x2", { lang: "en", variant_of: "y" }), other("w", "w1"), other("w", "w2", { lang: "en", variant_of: "x" })] });
    same(input);
    const r = v4AsV3(input, "card", {});
    expect(r.changes.filter((c) => c.path === "/data/assets/3/variant_of").map((c) => c.kind)).toStrictEqual(["loss"]);
    const back = (liftJson(r.doc, {}).doc.data as JsonObject).assets as JsonObject[];
    expect(back[3]!.variant_of).toBeUndefined();
    expect(back[3]!.lang).toBe("en");
  });
  test("keep mode: a value kept under an asset goes back onto that asset when an earlier one was skipped", () => {
    const other = (name: string, uri: string, extra: JsonObject = {}): JsonObject => ({ type: "other", uri: `embeded://${uri}.png`, name, ext: "png", ...extra });
    const input = card({ assets: [other("s", "../bad"), other("a", "a", { variant_of: "q" }), other("b", "b", { alt: "the b picture" }), other("b", "c", { lang: "fr" })] });
    const r = v4AsV3(input, "card", {});
    // The changes and spec losses keep the input's pointers.
    expect(r.changes.filter((c) => c.step === "down.kept").map((c) => c.path)).toStrictEqual(["/data/assets/0", "/data/assets/2/alt", "/data/assets/3/lang"]);
    const back = (liftJson(r.doc, {}).doc.data as JsonObject).assets as JsonObject[];
    expect(back.map((a) => [a.uri, a.alt, a.lang])).toStrictEqual([
      ["embeded://a.png", undefined, undefined], ["embeded://b.png", "the b picture", undefined], ["embeded://c.png", undefined, "fr"],
    ]);
  });
  test("keep mode round trip: every variant_of names the asset it named in the input, or its loss is reported", { timeout: 60_000 }, () => {
    let seed = 29;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
    const names = ["main", "main2", "x", "y", "w"];
    const isV = (a: JsonObject): boolean => typeof a.lang === "string" && typeof a.variant_of === "string";
    const norm = (t: Json | undefined): Json | undefined => (t === "inline" ? "x-risu-asset" : t);
    /** The uri of the asset `a`'s variant_of chooses in `list` (V4 §7.6: the first of its type that isn't a variant). */
    const boundUri = (list: JsonObject[], a: JsonObject): Json | null =>
      list.find((b) => norm(b.type) === norm(a.type) && b.name === a.variant_of && !isV(b))?.uri ?? null;
    let mismatches = 0;
    const found: string[] = [];
    for (let t = 0; t < 5000; t++) {
      const assets: JsonObject[] = Array.from({ length: 1 + rnd(7) }, (_, i) => {
        const a: JsonObject = { type: ["icon", "background", "other", "inline"][rnd(4)]!, uri: `embeded://f${i}.png`, name: names[rnd(names.length)]!, ext: "png" };
        if (rnd(2) === 0) a.lang = "en";
        if (rnd(2) === 0) a.variant_of = names[rnd(names.length)]!;
        if (rnd(15) === 0) a.uri = `embeded://../f${i}.png`;
        if (rnd(4) === 0) a.alt = `alt ${i}`;
        return a;
      });
      for (const extras of [true, false]) {
        const r = v4AsV3(card({ assets }), "card", { extras, v4Only: "keep" });
        const back = ((liftJson(r.doc, { extras }).doc.data as JsonObject).assets as JsonObject[] | undefined) ?? [];
        for (const b of back) {
          const i = assets.findIndex((a) => a.uri === b.uri);
          // A kept value goes back onto its own asset.
          if (b.alt !== undefined && b.alt !== `alt ${i}`) {
            mismatches++;
            if (found.length < 3) found.push(`alt: ${JSON.stringify(assets)}`);
          }
          if (typeof b.variant_of !== "string") continue;
          const before = i < 0 ? null : boundUri(assets, assets[i]!);
          const after = boundUri(back, b);
          // Naming nothing where it named an asset the export skipped is no binding to another asset: V4 ignores it.
          if (after === before || after === null) continue;
          if (r.changes.some((c) => c.kind === "loss" && c.path === `/data/assets/${i}/variant_of`)) continue;
          mismatches++;
          if (found.length < 3) found.push(JSON.stringify(assets));
        }
      }
    }
    expect(found).toStrictEqual([]);
    expect(mismatches).toBe(0);
  });
  test("each rename is an info change; a dropped variant_of is a loss in both modes, never kept to come back naming the renamed icon", () => {
    const input = card({ assets: [asset({ name: "a" }), asset({ name: "b" }), asset({ name: "c", lang: "de", variant_of: "main" }), asset({ type: "background" }), asset({ type: "background", uri: "embeded://b.png" })] });
    for (const v4Only of ["keep", "drop"] as const) {
      const r = v4AsV3(input, "card", { extras: false, v4Only });
      const at = (p: string) => r.changes.filter((c) => c.path === p).map((c) => [c.kind, c.before, c.after]);
      expect(at("/data/assets/0/name")).toStrictEqual([["info", "a", "main"]]);
      expect(at("/data/assets/4/name")).toStrictEqual([["info", "main", "main2"]]);
      expect(at("/data/assets/2/variant_of")).toStrictEqual([["loss", "main", undefined]]);
      expect((((r.doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.v4).toBeUndefined();
    }
  });
});

describe("V3 export, item limits and loss budget", () => {
  const list = (n: number, item: Json = 0): Json[] => new Array<Json>(n).fill(item);
  let deep: Json = 0;
  for (let i = 0; i < 1100; i++) deep = [deep];
  const cases: [string, JsonObject][] = [
    ["more than 50,000 entries, null items counted", card({ character_book: { entries: list(50_001, null) } })],
    ["more than 50,000 assets", card({ assets: list(50_001, {}) })],
    ["the entries first", card({ character_book: { entries: list(50_001) }, assets: list(50_001) })],
    ["before the depth and the numbers that aren't finite", card({ assets: list(50_001), extensions: { deep, bad: list(1001, Number.NaN) } })],
  ];
  for (const [name, input] of cases) {
    test(`${name}: refused with the reference's text, in under a second, every writer too`, () => {
      const reason = exportV3(input as never).error!;
      expect(reason).toMatch(/^more than 50000 (lorebook entries|assets)$/);
      const t = performance.now();
      const e = thrown(() => v4AsV3(input, "card", { extras: false }));
      expect(performance.now() - t).toBeLessThan(1000);
      expect(e).toBeInstanceOf(WriteError);
      expect(e.message).toContain(reason);
      for (const format of ["json", "png", "charx"] as const) {
        const w = thrown(() => writeCard(input, { assets: new Map(), image: makePng() }, format, { target: "v31" }));
        expect(w).toBeInstanceOf(WriteError);
        expect(w.message).toContain(reason);
      }
    });
  }
  test("at the limits the card is exported", () => {
    expect(() => v4AsV3(card({ character_book: { entries: list(50_000, null) }, assets: list(50_000, null) }), "card", { extras: false })).not.toThrow();
  });
  test("a loss report past 16,000,000 characters of pointers refuses the export, extras on or off, with the reference's text", () => {
    const input = card({}, { ["k".repeat(16_000_000)]: 1 });
    const reason = exportV3(input as never).error!;
    expect(reason).toBe("more than 1000000 losses, or more than 16000000 characters of loss pointers");
    for (const extras of [false, true]) {
      for (const v4Only of ["keep", "drop"] as const) {
        const e = thrown(() => v4AsV3(input, "card", { extras, v4Only }));
        expect(e).toBeInstanceOf(WriteError);
        expect(e.message).toContain(reason);
      }
    }
    expect(thrown(() => writeCard(input, { assets: new Map() }, "charx", { target: "v4+v31" })).message).toContain(reason);
  });
  test("more than 1,000,000 losses refuse it", { timeout: 60_000 }, () => {
    const input = card({ tags: list(1_000_001, 0) });
    const reason = exportV3(input as never).error!;
    expect(reason).toBe("more than 1000000 losses, or more than 16000000 characters of loss pointers");
    const e = thrown(() => v4AsV3(input, "card", { extras: false, v4Only: "drop" }));
    expect(e).toBeInstanceOf(WriteError);
    expect(e.message).toContain(reason);
  });
});

describe("the writers' check order is the reference's", () => {
  const bytes = new Uint8Array([1]);
  test("the V3 export's refusal comes before the card's URIs", () => {
    let deep: Json = 0;
    for (let i = 0; i < 1100; i++) deep = [deep];
    const inputs = [
      card({ assets: [asset({ uri: "embeded://../x" })], extensions: { deep } }),
      card({ assets: [asset({ uri: "embeded://../x" }), ...new Array<Json>(50_001).fill(null)] }),
    ];
    for (const input of inputs) {
      const ref = thrown(() => writeCharxWithV3(input as never, []));
      expect(thrown(() => writePngWithV3(input as never)).message).toBe(ref.message);
      for (const format of ["json", "png", "charx"] as const) {
        const e = thrown(() => writeCard(input, { assets: new Map(), image: makePng() }, format, { target: format === "json" ? "v31" : "v4+v31" }));
        expect(e).toBeInstanceOf(WriteError);
        expect(e.message).toContain(ref.message);
      }
    }
  });
  test("CHARX: the asset paths before the card's URIs", () => {
    const input = card({ assets: [asset({ uri: "embeded://../x" }), asset({ uri: "embeded://a\\b.png", name: "b" })] });
    const ref = thrown(() => writeCharxWithV3(input as never, [{ path: "a\\b.png", bytes }]));
    expect(ref.message).toContain("unsafe asset path");
    for (const target of ["v4", "v4+v31"] as const) {
      const e = thrown(() => writeCard(input, { assets: new Map(Object.entries({ "embeded://a\\b.png": bytes })) }, "charx", { target }));
      expect(e).toBeInstanceOf(WriteError);
      expect(e.message).toContain("a\\\\b.png");
      expect(e.message).toContain("backslash");
    }
  });
  test("the card's URIs before its numbers", () => {
    const input = card({ assets: [asset({ uri: "embeded://../x" })], extensions: { n: Number.NaN } });
    const ref = thrown(() => writeCharxWithV3(input as never, []));
    expect(ref.message).toContain("unsafe asset uri");
    for (const format of ["json", "charx"] as const) {
      const e = thrown(() => writeCard(input, { assets: new Map() }, format, { target: "v4" }));
      expect((e as WriteError).code).toBe("bad-path");
    }
  });
  // The reference builds both card texts before it reads the picture (70658ea, "Seventh audit" X5; write-order.test.ts).
  test("a V3 PNG: the numbers before the picture", () => {
    const input = card({ extensions: { n: Number.NaN } });
    const bad = makePng().slice(0, 8);
    const iendOnly = new Uint8Array([...makePng().slice(0, 8), 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    for (const picture of [bad, iendOnly]) {
      const ref = thrown(() => writePngWithV3(input as never, picture));
      expect(ref.message).toContain("not finite");
      const e = thrown(() => writeCard(input, { assets: new Map(), image: picture }, "png", { target: "v4+v31" }));
      expect((e as WriteError).code).toBe("not-finite");
    }
    // With a good picture the number is refused.
    expect((thrown(() => writeCard(input, { assets: new Map(), image: makePng() }, "png", { target: "v4+v31" })) as WriteError).code).toBe("not-finite");
  });
});

describe("the writers take bytes in every form the readers take", () => {
  const uri = "embeded://a.png";
  const doc = card({ assets: [asset({ uri, name: "a" })] });
  const views = (): [string, unknown][] => {
    const buf = new ArrayBuffer(4);
    new Uint8Array(buf).set([9, 1, 2, 9]);
    return [
      ["a DataView", new DataView(buf, 1, 2)],
      ["a Float32Array's bytes", new Uint8Array(new Float32Array([1]).buffer).slice(0, 2).buffer],
      ["an Int16Array", new Int16Array(new Uint8Array([1, 2]).buffer)],
      ["an ArrayBuffer", new Uint8Array([1, 2]).buffer],
      ["a Uint8Array window", new Uint8Array(buf, 1, 2)],
    ];
  };
  test.each(views())("%s is written as the bytes it covers", (_, view) => {
    const expected = (() => {
      const v = view as ArrayBufferView | ArrayBuffer;
      return ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice() : new Uint8Array(v).slice();
    })();
    const w = writeCard(doc, { assets: new Map(Object.entries({ [uri]: view as Uint8Array })) }, "charx", { target: "v4" });
    expect(new Uint8Array(unpack(w.bytes).binaries.assets.get(uri)!)).toStrictEqual(expected);
  });
  test("a DataView with a spoofed tag is read by its own slots, not by properties it claims", () => {
    const real = new DataView(new Uint8Array([7, 8]).buffer);
    Object.defineProperty(real, Symbol.toStringTag, { value: "Uint8Array" });
    Object.defineProperty(real, "byteLength", { value: 100 });
    Object.defineProperty(real, "buffer", { value: new ArrayBuffer(100) });
    const w = writeCard(doc, { assets: new Map(Object.entries({ [uri]: real as unknown as Uint8Array })) }, "charx", { target: "v4" });
    expect(new Uint8Array(unpack(w.bytes).binaries.assets.get(uri)!)).toStrictEqual(new Uint8Array([7, 8]));
  });
  test("an object that only claims to be an ArrayBuffer, an array and a string are refused", () => {
    const fake = { [Symbol.toStringTag]: "ArrayBuffer", byteLength: 1 };
    for (const bad of [fake, [1, 2], "ab", { length: 1 }]) {
      const e = thrown(() => writeCard(doc, { assets: new Map(Object.entries({ [uri]: bad as unknown as Uint8Array })) }, "charx", { target: "v4" }));
      expect(e).toBeInstanceOf(WriteError);
      expect(e.message).toContain("an asset is {path, bytes}");
    }
  });
  test("a picture as an ArrayBuffer or a DataView is a picture", () => {
    const png = makePng();
    for (const picture of [png.slice().buffer, new DataView(png.slice().buffer)]) {
      const w = writeCard(card({}), { assets: new Map(), image: picture as unknown as Uint8Array }, "png", { target: "v4+v31" });
      expect(w.bytes.length).toBeGreaterThan(png.length);
    }
    const e = thrown(() => writeCard(card({}), { assets: new Map(), image: "png" as unknown as Uint8Array }, "png", { target: "v4" }));
    expect(e).toBeInstanceOf(WriteError);
  });
});

// Fix round 1 (review-t3.md I1, M1, M2, M3, M5).
describe("fix round 1: the reference's first problem", () => {
  const bytes = new Uint8Array([1]);
  const BUDGET = "more than 1000000 losses, or more than 16000000 characters of loss pointers";
  test("the loss budget comes first in the V3 writers: a 16,000,000-character key and a bad uri, or a NaN", () => {
    const inputs = [
      card({ assets: [asset({ uri: "embeded://../x" })] }, { ["k".repeat(16_000_000)]: 1 }),
      card({ extensions: { n: Number.NaN } }, { ["k".repeat(16_000_000)]: 1 }),
      card({ assets: [asset({ uri: "embeded://a.png" })] }, { ["k".repeat(16_000_000)]: 1 }),
    ];
    for (const [i, input] of inputs.entries()) {
      // The third has an unsafe asset path among the files given.
      const given = i === 2 ? [{ path: "a\\b.png", bytes }] : [];
      expect(thrown(() => writeCharxWithV3(input as never, given)).message).toBe(BUDGET);
      expect(thrown(() => writePngWithV3(input as never)).message).toBe(BUDGET);
      const assets = new Map(i === 2 ? [["embeded://a\\b.png", bytes]] : []);
      for (const [format, target] of [["charx", "v4+v31"], ["png", "v4+v31"], ["json", "v31"]] as const) {
        const e = thrown(() => writeCard(input, { assets, image: makePng() }, format, { target }));
        expect(e, `${format} ${i}`).toBeInstanceOf(WriteError);
        expect(e.message).toContain(BUDGET);
      }
    }
  });
  test("the picture is checked after the card's URIs, and not at all for JSON", () => {
    const input = card({ assets: [asset({ uri: "embeded://../x" })] });
    expect(thrown(() => writePngWithV3(input as never, "png" as never)).message).toContain("unsafe asset uri");
    const e = thrown(() => writeCard(input, { assets: new Map(), image: "png" as unknown as Uint8Array }, "png", { target: "v4+v31" }));
    expect((e as WriteError).code).toBe("bad-path");
    expect(() => writeCard(card({}), { assets: new Map(), image: "png" as unknown as Uint8Array }, "json", { target: "v4" })).not.toThrow();
  });
  test("CHARX: each asset in turn, its bytes then its path", () => {
    const doc = card({});
    const cases: [unknown[], string, string][] = [
      [[["a\\b.png", bytes], ["c.png", "not bytes"]], "unsafe asset path", "backslash"],
      [[["c.png", "not bytes"], ["a\\b.png", bytes]], "an asset is {path, bytes}", "an asset is {path, bytes}"],
    ];
    for (const [list, refText, ours] of cases) {
      const items = list as [string, unknown][];
      expect(thrown(() => writeCharxWithV3(doc as never, items.map(([path, b]) => ({ path, bytes: b })) as never)).message).toContain(refText);
      const assets = new Map(items.map(([path, b]) => [`embeded://${path}`, b])) as unknown as Binaries["assets"];
      for (const target of ["v4", "v4+v31"] as const) expect(thrown(() => writeCard(doc, { assets }, "charx", { target })).message).toContain(ours);
    }
  });
  test("the folder writer holds an orphan binary key to the asset path rule only; one a card uri names, to the uri's", () => {
    for (const key of ["embeded://a#b.png", "embeded://a%20b.png"]) {
      const assets = new Map([[key, bytes]]);
      expect(() => writeCard(card({}), { assets }, "charx", { target: "v4" })).not.toThrow();
      const files = unpackCard(card({}), "card", { assets }, { container: "charx" });
      expect(files.has(`assets/${key.slice("embeded://".length)}`)).toBe(true);
      const named = card({ assets: [asset({ uri: key, name: "a" })] });
      expect(() => unpackCard(named, "card", { assets }, { container: "charx" })).toThrow(FolderError);
    }
  });
  test("extras on accepts a card extras off accepts, though it has more changes than the budget's count", { timeout: 120_000 }, () => {
    // 960,000 top-level keys (each a spec loss and a change, pointers of 3 to 6 characters) and 50,000 inline assets
    // (each an info change, no spec loss): 1,010,000 changes, 960,000 spec losses.
    const input = card({ assets: Array.from({ length: 50_000 }, (_, i) => ({ type: "inline", uri: "ccdefault:", name: `i${i}`, ext: "png" })) });
    for (let i = 0; i < 960_000; i++) input[`k${i.toString(36)}`] = 0;
    expect(exportV3(input as never).error).toBeUndefined();
    for (const extras of [false, true]) {
      const r = v4AsV3(input, "card", { extras });
      expect(r.specLosses).toHaveLength(960_000);
      if (extras) expect(r.changes.length).toBeGreaterThan(1_000_000);
    }
  });
});
