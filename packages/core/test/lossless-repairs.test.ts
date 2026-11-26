// Phase 14: with extras on, the repairs that lose nothing. Each keeps the original under extensions.ccedit.original
// and records a mechanical change; with extras: false nothing changes.
import { describe, expect, test } from "vitest";
import { liftJson, validate } from "../src/index.ts";
import type { Json, JsonObject } from "../src/index.ts";

const v3data = (data: JsonObject = {}): JsonObject => ({
  name: "A", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
  system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "",
  extensions: {}, group_only_greetings: [], ...data });
const v3 = (data: JsonObject = {}): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: v3data(data) });
const v4 = (data: JsonObject = {}): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data: v3data(data) });
const book = (b: JsonObject): JsonObject => ({ extensions: {}, entries: [], ...b });
const entry = (e: JsonObject = {}): JsonObject => ({ keys: ["k"], content: "c", extensions: {}, enabled: true, insertion_order: 0, id: 0, ...e });

const data = (doc: JsonObject): JsonObject => doc.data as JsonObject;
const original = (holder: JsonObject): JsonObject => (((holder.extensions as JsonObject)?.ccedit as JsonObject)?.original ?? {}) as JsonObject;
const schemaErrors = (doc: JsonObject, kind: "card" | "lorebook" = "card") =>
  validate(doc, kind).filter((d) => d.rule === "schema" && d.severity === "error");
const mechanical = (r: ReturnType<typeof liftJson>, path: string) =>
  r.report.changes.filter((c) => c.kind === "mechanical" && c.path === path);

/** The shared shape of a test: extras on repairs, keeps the original, records, validates; extras off leaves it. */
function check(input: JsonObject, o: { path: string; at: (d: JsonObject) => Json | undefined; fixed: Json; kept: string;
  keptValue: Json; holder?: (d: JsonObject) => JsonObject; kind?: "card" | "lorebook" }): void {
  const kind = o.kind ?? "card";
  const on = liftJson(input);
  const d = data(on.doc);
  expect(o.at(d)).toEqual(o.fixed);
  expect(original((o.holder ?? ((x) => x))(d))[o.kept]).toEqual(o.keptValue);
  expect(mechanical(on, o.path).length).toBeGreaterThan(0);
  expect(schemaErrors(on.doc, kind).filter((e) => e.path === o.path || e.path.startsWith(`${o.path}/`))).toEqual([]);
  const off = liftJson(input, { extras: false });
  expect(o.at(data(off.doc))).not.toEqual(o.fixed);
  expect(mechanical(off, o.path)).toEqual([]);
}

describe("1. numeric strings become numbers", () => {
  test("book scan_depth and token_budget", () => {
    const input = v3({ character_book: book({ scan_depth: "5", token_budget: " 200 " }) });
    const b = (x: JsonObject) => x.character_book as JsonObject;
    check(input, { path: "/data/character_book/scan_depth", at: (x) => b(x).scan_depth!, fixed: 5, kept: "/scan_depth", keptValue: "5", holder: b });
    check(input, { path: "/data/character_book/token_budget", at: (x) => b(x).token_budget!, fixed: 200, kept: "/token_budget", keptValue: " 200 ", holder: b });
  });
  test("a lorebook file's scan_depth", () => {
    const input = { spec: "lorebook_v3", spec_version: "3.0", data: book({ scan_depth: "7" }) };
    check(input, { path: "/data/scan_depth", at: (x) => x.scan_depth!, fixed: 7, kept: "/scan_depth", keptValue: "7", kind: "lorebook" });
  });
  test("a string that is not wholly a number has no repair: dropped as V4 refuses it, and kept (phase 15)", () => {
    const r = liftJson(v3({ character_book: book({ scan_depth: "5 pages" }), creation_date: "2024-01-02" }));
    const b = data(r.doc).character_book as JsonObject;
    expect(b.scan_depth).toBeUndefined();
    expect(original(b)["/scan_depth"]).toBe("5 pages");
    expect(data(r.doc).creation_date).toBeUndefined();
    expect(original(data(r.doc))["/data/creation_date"]).toBe("2024-01-02");
    expect(schemaErrors(r.doc)).toEqual([]);
  });
  test("creation_date and modification_date", () => {
    const input = v3({ creation_date: "1700000000", modification_date: "1700000001.5" });
    check(input, { path: "/data/creation_date", at: (x) => x.creation_date!, fixed: 1700000000, kept: "/data/creation_date", keptValue: "1700000000" });
    check(input, { path: "/data/modification_date", at: (x) => x.modification_date!, fixed: 1700000001.5, kept: "/data/modification_date", keptValue: "1700000001.5" });
  });
  test("V4 talkativeness", () => {
    check(v4({ talkativeness: "0.5" }), { path: "/data/talkativeness", at: (x) => x.talkativeness!, fixed: 0.5, kept: "/data/talkativeness", keptValue: "0.5" });
  });
});

describe("2. fractions where a whole number is required are floored", () => {
  test("book scan_depth and token_budget", () => {
    const input = v3({ character_book: book({ scan_depth: 4.7, token_budget: 10.2 }) });
    const b = (x: JsonObject) => x.character_book as JsonObject;
    check(input, { path: "/data/character_book/scan_depth", at: (x) => b(x).scan_depth!, fixed: 4, kept: "/scan_depth", keptValue: 4.7, holder: b });
    check(input, { path: "/data/character_book/token_budget", at: (x) => b(x).token_budget!, fixed: 10, kept: "/token_budget", keptValue: 10.2, holder: b });
  });
  test("a numeric string with a fraction is read, then floored, one original", () => {
    const r = liftJson(v3({ character_book: book({ scan_depth: "4.7" }) }));
    const b = data(r.doc).character_book as JsonObject;
    expect(b.scan_depth).toBe(4);
    expect(original(b)["/scan_depth"]).toBe("4.7");
  });
  test("a negative one has no repair: dropped as V4 refuses it, and kept (phase 15)", () => {
    const r = liftJson(v3({ character_book: book({ scan_depth: -2 }) }));
    const b = data(r.doc).character_book as JsonObject;
    expect(b.scan_depth).toBeUndefined();
    expect(original(b)["/scan_depth"]).toBe(-2);
  });
  test("depth_prompt.depth of a V4 card", () => {
    check(v4({ depth_prompt: { prompt: "p", depth: 3.9 } }), { path: "/data/depth_prompt/depth",
      at: (x) => (x.depth_prompt as JsonObject).depth!, fixed: 3, kept: "/data/depth_prompt/depth", keptValue: 3.9 });
  });
});

describe("3. asset ext", () => {
  const asset = (ext: string) => ({ type: "icon", uri: "ccdefault:", name: "main", ext });
  test("lowercased", () => {
    check(v3({ assets: [asset("PNG")] }), { path: "/data/assets/0/ext", at: (x) => (x.assets as JsonObject[])[0]?.ext, fixed: "png",
      kept: "/data/assets/0/ext", keptValue: "PNG" });
  });
  test("one leading dot stripped", () => {
    check(v4({ assets: [asset(".Webp")] }), { path: "/data/assets/0/ext", at: (x) => (x.assets as JsonObject[])[0]?.ext, fixed: "webp",
      kept: "/data/assets/0/ext", keptValue: ".Webp" });
  });
  test("one that still fails the pattern has no repair: the asset is dropped as V4 refuses it, and kept (phase 15)", () => {
    const r = liftJson(v3({ assets: [asset("tar.gz"), asset("..png")] }));
    expect(data(r.doc).assets).toEqual([]);
    expect(original(data(r.doc))).toMatchObject({ "/data/assets/0": asset("tar.gz"), "/data/assets/1": asset("..png") });
  });
});

describe("4. locale tags", () => {
  test("card localizations key", () => {
    const input = v4({ localizations: { en_US: { name: "N" } } });
    const on = liftJson(input);
    expect(Object.keys(data(on.doc).localizations as JsonObject)).toEqual(["en-US"]);
    expect(original(data(on.doc))["/data/localizations/en_US"]).toEqual({ name: "N" });
    expect(mechanical(on, "/data/localizations").length).toBe(1);
    expect(schemaErrors(on.doc).filter((e) => e.path.startsWith("/data/localizations"))).toEqual([]);
    expect(Object.keys(data(liftJson(input, { extras: false }).doc).localizations as JsonObject)).toEqual(["en_US"]);
  });
  test("a tag the schema accepts stays as written, and a tag that already exists blocks a rename", () => {
    const r = liftJson(v4({ localizations: { "EN-us": { name: "N" } }, language: "EN-us" }));
    expect(Object.keys(data(r.doc).localizations as JsonObject)).toEqual(["EN-us"]);
    expect(data(r.doc).language).toBe("EN-us");
    const blocked = liftJson(v4({ localizations: { "en-US": { name: "A" }, en_US: { name: "B" } } }));
    expect(Object.keys(data(blocked.doc).localizations as JsonObject)).toEqual(["en-US", "en_US"]);
    expect((data(blocked.doc).localizations as JsonObject)["en-US"]).toEqual({ name: "A" });
    // A converted card's blocked rename leaves a key V4 refuses: it is dropped and kept (phase 15).
    const converted = liftJson(v3({ extensions: { localizations: { locales: { "en-US": { name: "A" }, en_US: { name: "B" } } } } }));
    expect(Object.keys(data(converted.doc).localizations as JsonObject)).toEqual(["en-US"]);
    expect(original(data(converted.doc))["/data/extensions/localizations/locales/en_US"]).toEqual({ name: "B" });
  });
  test("a key that is no tag even normalised stays in a V4 card; a converted card drops it and keeps it (phase 15)", () => {
    const r = liftJson(v4({ localizations: { "not a tag": { name: "N" } } }));
    expect(Object.keys(data(r.doc).localizations as JsonObject)).toEqual(["not a tag"]);
    const converted = liftJson(v3({ extensions: { localizations: { locales: { "not a tag": { name: "N" } } } } }));
    expect(data(converted.doc).localizations).toEqual({});
    expect(original(data(converted.doc))["/data/extensions/localizations/locales/not a tag"]).toEqual({ name: "N" });
  });
  test("entry locale key", () => {
    const input = v4({ character_book: book({ entries: [entry({ id: "a", localizations: { pt_br: { name: "x" } } })] }) });
    const on = liftJson(input);
    const e = ((data(on.doc).character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(Object.keys(e.localizations as JsonObject)).toEqual(["pt-BR"]);
    expect(original(e)["/localizations/pt_br"]).toEqual({ name: "x" });
    expect(mechanical(on, "/data/character_book/entries/0/localizations").length).toBe(1);
    expect(schemaErrors(on.doc).filter((x) => x.path.includes("/localizations"))).toEqual([]);
    const off = ((data(liftJson(input, { extras: false }).doc).character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(Object.keys(off.localizations as JsonObject)).toEqual(["pt_br"]);
  });
  test("language", () => {
    check(v4({ language: "en_US" }), { path: "/data/language", at: (x) => x.language!, fixed: "en-US", kept: "/data/language", keptValue: "en_US" });
  });
});

describe("5. duplicate items removed", () => {
  test("user_pov.genders", () => {
    check(v4({ user_pov: { genders: ["male", "female", "male"] } }), { path: "/data/user_pov/genders",
      at: (x) => (x.user_pov as JsonObject).genders!, fixed: ["male", "female"], kept: "/data/user_pov/genders", keptValue: ["male", "female", "male"] });
  });
  test("script targets", () => {
    const script = { find: "/a/", replace: "b", targets: ["ai_output", "ai_output", "user_input"], mode: "display" };
    check(v4({ scripts: [script] }), { path: "/data/scripts/0/targets", at: (x) => ((x.scripts as JsonObject[])[0]!).targets!,
      fixed: ["ai_output", "user_input"], kept: "/data/scripts/0/targets", keptValue: ["ai_output", "ai_output", "user_input"] });
  });
});

describe("6. a string source", () => {
  test("is wrapped in a list", () => {
    check(v3({ source: "https://example.com/card" }), { path: "/data/source", at: (x) => x.source!, fixed: ["https://example.com/card"],
      kept: "/data/source", keptValue: "https://example.com/card" });
  });
});

describe("7. an entry id of empty text", () => {
  test("is given a fresh id", () => {
    const input = v4({ character_book: book({ entries: [entry({ id: "" }), entry({ id: 1 })] }) });
    const on = liftJson(input);
    const es = (data(on.doc).character_book as JsonObject).entries as JsonObject[];
    expect(es[0]!.id).not.toBe("");
    expect(es[0]!.id).not.toBe(es[1]!.id);
    expect(original(es[0]!)["/id"]).toBe("");
    expect(schemaErrors(on.doc).filter((e) => e.path.endsWith("/id"))).toEqual([]);
    const off = (data(liftJson(input, { extras: false }).doc).character_book as JsonObject).entries as JsonObject[];
    expect(off[0]!.id).toBe("");
  });
});

describe("2b. a negative V4 depth_prompt.depth", () => {
  test("is read as 0 (as for V3 input), original kept, mechanical change", () => {
    const input = v4({ depth_prompt: { prompt: "p", depth: -3 } });
    const on = liftJson(input);
    expect((data(on.doc).depth_prompt as JsonObject).depth).toBe(0);
    expect(original(data(on.doc))["/data/depth_prompt/depth"]).toBe(-3);
    expect(mechanical(on, "/data/depth_prompt/depth").length).toBe(1);
    expect(schemaErrors(on.doc)).toEqual([]);
    expect((data(liftJson(input, { extras: false }).doc).depth_prompt as JsonObject).depth).toBe(-3);
  });
});

describe("8. V4 input gets V3 input's talkativeness and depth_prompt repairs", () => {
  test("talkativeness out of range is clamped, depth_prompt without a prompt is given one", () => {
    const input = v4({ talkativeness: 1.5, depth_prompt: { depth: 2 } });
    const on = liftJson(input);
    expect(data(on.doc).talkativeness).toBe(1);
    expect(original(data(on.doc))["/data/talkativeness"]).toBe(1.5);
    expect(data(on.doc).depth_prompt).toEqual({ depth: 2, prompt: "" });
    expect(schemaErrors(on.doc)).toEqual([]);
    const off = liftJson(input, { extras: false });
    expect(data(off.doc).talkativeness).toBe(1.5);
    expect((data(off.doc).depth_prompt as JsonObject).prompt).toBeUndefined();
  });
});
