// Phase 19 Task 2: toV3's main renames follow what extensions.asset_info says (packages/CHOICES.md, "toV3, asset
// names"), and toV4 reports an asset_info value that replaces an asset's own lang or variant_of ("A 3.1 key over a V3
// field"), each against the vendored reference (character-card-specs 70658ea).
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { appendixD, liftJson, validate, type Json, type JsonObject } from "../src/index.ts";
import { SCHEMAS, SPEC } from "./helpers/spec-fixtures.ts";
import { toV3, toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const ajv = new Ajv2020({ allErrors: true, strict: false });
const load = (p: string) => JSON.parse(readFileSync(join(SCHEMAS, p), "utf8"));
for (const p of ["v3/card.schema.json", "v3/lorebook.schema.json"]) ajv.addSchema(load(p), p);
const v30 = ajv.getSchema("v3/card.schema.json")!;

const v2 = (data: JsonObject): JsonObject => ({
  spec: "chara_card_v2", spec_version: "2.0",
  data: {
    name: "n", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "",
    extensions: {}, ...data,
  },
});
const v3 = (data: JsonObject, version = "3.0"): JsonObject => ({ spec: "chara_card_v3", spec_version: version, data: { name: "a", ...data } });
const asset = (name: string, more: JsonObject = {}): JsonObject => ({ type: "icon", uri: `embeded://assets/${name}.png`, name, ext: "png", ...more });
const dataOf = (doc: Json): JsonObject => (doc as JsonObject).data as JsonObject;
const originals = (data: Json): JsonObject => (((data as JsonObject).extensions as JsonObject).ccedit as JsonObject).original as JsonObject;

/** appendixD against toV3: the same card and losses. */
function sameV3(input: JsonObject) {
  const ours = appendixD(structuredClone(input));
  const ref = toV3(structuredClone(input));
  expect(ref.error).toBeUndefined();
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  return { ours, ref };
}

/** liftJson, extras off, against toV4. */
function sameV4(input: JsonObject) {
  const ours = liftJson(structuredClone(input), { extras: false });
  const ref = toV4(structuredClone(input));
  expect(ours.report.specLosses).toStrictEqual(ref.losses);
  expect(withoutOwn(ours.doc)).toStrictEqual(ref.card);
  return ours;
}

/** A small random number generator (mulberry32), so a failing case can be found again. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("toV3, asset names", () => {
  test("the fixture convert/appd-v2-asset-names", () => {
    const dir = join(SPEC, "convert", "appd-v2-asset-names");
    const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
    const { ours } = sameV3(read("input.json"));
    expect(withoutOwn(ours.doc)).toStrictEqual(read("expected.json"));
  });
  test("the items that describe a renamed asset follow it, reported changed", () => {
    const { ours } = sameV3(v2({
      assets: [asset("a"), asset("b")],
      extensions: { asset_info: [{ type: "icon", name: "a", lang: "en" }] },
    }));
    expect(dataOf(ours.doc).extensions).toMatchObject({ asset_info: [{ type: "icon", name: "main", lang: "en" }] });
    expect(ours.report.specLosses.map((l) => [l.pointer, l.kind])).toStrictEqual([
      ["/data/assets/0/name", "changed"], ["/data/extensions/asset_info/0/name", "changed"],
    ]);
  });
  test("a variant_of naming the icon written main follows it", () => {
    sameV3(v2({ assets: [asset("a"), asset("a-de", { lang: "de", variant_of: "a" }), asset("b")] }));
    sameV3(v2({
      assets: [asset("a"), asset("a-de"), asset("b")],
      extensions: { asset_info: [{ type: "icon", name: "a-de", lang: "de", variant_of: "a" }] },
    }));
  });
  test("an item named main that described no icon is dropped, kept in extensions.ccedit", () => {
    const item = { type: "icon", name: "main", lang: "fr" };
    const { ours } = sameV3(v2({ assets: [asset("a"), asset("b")], extensions: { asset_info: [item] } }));
    expect(originals(dataOf(ours.doc))["/data/extensions/asset_info/0"]).toStrictEqual(item);
  });
  test("the icon written main is the first that isn't a variant", () => {
    const { ours } = sameV3(v2({ assets: [asset("v", { lang: "fr", variant_of: "q" }), asset("b"), asset("c")] }));
    expect((dataOf(ours.doc).assets as JsonObject[]).map((a) => a.name)).toStrictEqual(["v", "main", "c"]);
  });
  test("two icons named main: the items of the renamed one follow it", () => {
    sameV3(v2({
      assets: [asset("main"), asset("main", { uri: "embeded://x.png" }), asset("main2")],
      extensions: { asset_info: [{ type: "icon", name: "main", lang: "en" }, { type: "icon", name: "main3", variant_of: "main" }] },
    }));
  });
  test("random asset lists give the reference's card and losses, and a V3 card valid when the reference's is", () => {
    const rnd = random(19);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
    const NAMES = ["main", "main2", "main3", "a", "b", "a-de"];
    const TYPES = ["icon", "icon", "background", "emotion", "x-risu-asset", "inline"];
    const LANGS = [undefined, "en", "de", "not a tag", 5];
    const part = (o: JsonObject, k: string, v: Json | undefined) => { if (v !== undefined) o[k] = v; };
    let renamed = 0;
    for (let i = 0; i < 4000; i++) {
      const assets: Json[] = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => {
        if (rnd() < 0.05) return null;
        const a: JsonObject = { type: pick(TYPES), uri: "embeded://x.png", name: pick(NAMES), ext: rnd() < 0.9 ? "png" : "PNG" };
        part(a, "lang", pick(LANGS));
        if (rnd() < 0.4) a.variant_of = pick(NAMES);
        return a;
      });
      const info: Json[] = Array.from({ length: Math.floor(rnd() * 4) }, () => {
        const x: JsonObject = { type: pick(TYPES), name: pick(NAMES) };
        part(x, "lang", pick(LANGS));
        if (rnd() < 0.5) x.variant_of = pick(NAMES);
        return x;
      });
      const input = v2({ assets, ...(info.length > 0 || rnd() < 0.5 ? { extensions: { asset_info: info } } : {}) });
      const ours = appendixD(structuredClone(input));
      const ref = toV3(structuredClone(input));
      expect([ours.report.specLosses, withoutOwn(ours.doc)], JSON.stringify(input)).toStrictEqual([ref.losses, ref.card]);
      if (v30(ref.card)) expect(v30(ours.doc), JSON.stringify(input)).toBe(true);
      if (ref.losses.some((l) => l.kind === "changed")) renamed++;
    }
    expect(renamed).toBeGreaterThan(500);
  });
});

describe("toV4: an asset_info value over an asset's own lang or variant_of (§13.3)", () => {
  const card = (own: JsonObject, info: Json[]) => v3({
    assets: [null, asset("main", { uri: "ccdefault:" }), null, { type: "emotion", uri: "u", name: "smile", ext: "png", ...own }],
    extensions: { asset_info: info },
  }, "3.1");
  const item = (more: JsonObject): JsonObject => ({ type: "emotion", name: "smile", ...more });
  test("the fixture convert/assets-info-replaces", () => {
    const dir = join(SPEC, "convert", "assets-info-replaces");
    const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
    const ours = sameV4(read("input.json"));
    expect(ours.report.specLosses).toStrictEqual(read("losses.json"));
  });
  test("the value a moved key replaces is reported at the asset's index in the input, and kept", () => {
    const ours = sameV4(card({ lang: "fr", variant_of: "orig" }, [item({ lang: "en", variant_of: "other" })]));
    expect(originals(dataOf(ours.doc))).toMatchObject({ "/data/assets/3/lang": "fr", "/data/assets/3/variant_of": "orig" });
  });
  test("the same value, or an asset without one, reports nothing", () => {
    sameV4(card({ lang: "en", variant_of: "other" }, [item({ lang: "en", variant_of: "other" })]));
    sameV4(card({}, [item({ lang: "en", variant_of: "other" })]));
    sameV4(card({ lang: null }, [item({ lang: "en" })]));
    sameV4(card({ lang: 5 }, [item({ lang: "en" })]));
  });
  test("a second item replaces what the first gave, reported on the first item and kept", () => {
    const ours = sameV4(card({ lang: "fr" }, [item({ lang: "en", variant_of: "a" }), null, item({ lang: "de", variant_of: "a" })]));
    expect(originals(dataOf(ours.doc))["/data/extensions/asset_info/0/lang"]).toBe("en");
  });
  test("a lang that is no language tag is not moved; from a V2 card too", () => {
    sameV4(card({ lang: "fr" }, [item({ lang: "not a tag" })]));
    sameV4({ ...card({ lang: "fr" }, [item({ lang: "en" })]), spec: "chara_card_v2", spec_version: "2.0" });
  });
  test("extras on: the same values are kept, and the card is schema-valid", () => {
    for (const input of [card({ lang: "fr", variant_of: "orig" }, [item({ lang: "en", variant_of: "other" })]),
      card({ lang: "fr" }, [item({ lang: "en", variant_of: "a" }), null, item({ lang: "de", variant_of: "a" })])]) {
      const off = liftJson(structuredClone(input), { extras: false });
      const on = liftJson(structuredClone(input));
      expect(on.report.specLosses).toStrictEqual(off.report.specLosses);
      expect(originals(dataOf(on.doc))).toMatchObject(originals(dataOf(off.doc)));
      expect(validate(on.doc, "card").filter((d) => d.rule === "schema" && d.severity === "error")).toStrictEqual([]);
    }
  });
});
