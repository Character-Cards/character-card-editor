import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { applyDecisions, decisionKey, editPath, liftFileItems, liftJson, v4AsV3, writeCard, type Json, type JsonObject } from "../src/index.ts";
import { markDerived } from "../src/recorder.ts";

// Phase 8 §2: a V4 field the lift built from a source extension is named in a `derived` list on its holder, and
// v4AsV3 writes that extension from the current V4 value, or drops it (info) when the value is gone.

const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "D", ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (holder: JsonObject) => (holder.extensions ?? {}) as JsonObject;
const cceditOf = (holder: JsonObject) => extOf(holder).ccedit as JsonObject | undefined;
const entriesOf = (doc: JsonObject) => (dataOf(doc).character_book as JsonObject).entries as JsonObject[];
const down = (doc: JsonObject) => v4AsV3(doc, "card");
const json = (bytes: Uint8Array): JsonObject => JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
const v31 = (doc: JsonObject) => json(writeCard(doc, { assets: new Map() }, "json", { target: "v31" }).bytes);

const risuCard = () => v3({ extensions: { risuai: { defaultVariables: "a=1\nb=2", utilityBot: false } } });
/** Two SillyTavern entries: the first placed at depth 2 as a user message, the second with a 40% chance and a delay. */
const stCard = () => v3({
  character_book: {
    entries: [
      { keys: ["x"], content: "deep lore", extensions: { position: 4, depth: 2, role: 1, other: "kept" } },
      { keys: ["y"], content: "rare lore", extensions: { useProbability: true, probability: 40, delay: 3 } },
      { keys: ["z"], content: "plain lore", extensions: { other: "kept" } },
    ],
  },
});

describe("the lift records what it derived", () => {
  test("RisuAI's defaultVariables: the card's derived names variables", () => {
    const { doc } = liftJson(risuCard());
    expect(dataOf(doc).variables).toEqual({ a: "1", b: "2" });
    expect(cceditOf(dataOf(doc))!.derived).toEqual(["variables"]);
  });
  test("SillyTavern's entry settings: each entry whose run they give names decorators", () => {
    const entries = entriesOf(liftJson(stCard()).doc);
    expect(entries.map((e) => e.content)).toEqual(["@@depth 2\n@@role user\ndeep lore", "@@probability 40\n@@activate_only_after 3\nrare lore", "plain lore"]);
    expect(entries.map((e) => cceditOf(e)?.derived)).toEqual([["decorators"], ["decorators"], undefined]);
  });
  test("with extras off only a run §13.4 step 6 builds from every setting the entry has is recorded", () => {
    expect(cceditOf(dataOf(liftJson(risuCard(), { extras: false }).doc))).toBeUndefined();
    // The first entry's run is step 6's whole; the second's delay is left to Appendix F, so its run is not derived.
    expect(entriesOf(liftJson(stCard(), { extras: false }).doc).map((e) => cceditOf(e))).toEqual([{ derived: ["decorators"] }, undefined, undefined]);
  });
  test("rejecting the SillyTavern judgement takes the record away with the decorators", () => {
    const { doc, report } = liftJson(stCard());
    expect(report.changes.some((c) => c.step === "appendix-f.sillytavern-entry" && c.path === "/data/character_book/entries/0")).toBe(false);
    const judgement = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry" && c.path === "/data/character_book/entries/1")!;
    const rejected = applyDecisions(doc, report, { [decisionKey(judgement)]: { kind: "reject" } }).doc;
    const [first, second] = entriesOf(rejected);
    expect(second!.content).toBe("@@probability 40\nrare lore");
    expect(second!.extensions).toEqual({ useProbability: true, probability: 40, delay: 3 });
    expect(cceditOf(first!)!.derived).toEqual(["decorators"]);
  });
  test("editing that judgement still sets the entry's content (editPath skips the record's op) and keeps the record", () => {
    const { doc, report } = liftJson(stCard());
    const judgement = report.changes.find((c) => c.step === "appendix-f.sillytavern-entry" && c.path === "/data/character_book/entries/1")!;
    expect(editPath(judgement)).toBe("/data/character_book/entries/1/content");
    const edited = applyDecisions(doc, report, { [decisionKey(judgement)]: { kind: "edit", value: "@@activate_only_after 9\nrare lore" } }).doc;
    expect(entriesOf(edited)[1]!.content).toBe("@@activate_only_after 9\nrare lore");
    expect(cceditOf(entriesOf(edited)[1]!)!.derived).toEqual(["decorators"]);
  });
  test("re-reading the V3.1 export records the same (its run is already in the content)", () => {
    const first = liftJson(stCard()).doc;
    const again = liftJson(v31(first)).doc;
    expect(entriesOf(again).map((e) => e.content)).toEqual(entriesOf(first).map((e) => e.content));
    expect(entriesOf(again).map((e) => cceditOf(e)?.derived)).toEqual([["decorators"], ["decorators"], undefined]);
    expect(cceditOf(dataOf(liftJson(v31(liftJson(risuCard()).doc)).doc))!.derived).toEqual(["variables"]);
  });
  test("the list is sorted and de-duplicated", () => {
    const holder: JsonObject = {};
    markDerived(holder, "variables");
    markDerived(holder, "decorators");
    markDerived(holder, "variables");
    expect(holder).toEqual({ extensions: { ccedit: { derived: ["decorators", "variables"] } } });
  });
});

describe("v4AsV3 writes a derived extension from the V4 value", () => {
  test("the record itself is never written to V3.1", () => {
    const out = down(liftJson(v3({ ...dataOf(risuCard()), ...dataOf(stCard()) })).doc).doc;
    expect(cceditOf(dataOf(out))).toBeUndefined();
    for (const e of entriesOf(out)) expect(cceditOf(e)).toBeUndefined();
  });
  test("variables deleted in V4: defaultVariables is not written (info)", () => {
    const doc = liftJson(risuCard()).doc;
    delete dataOf(doc).variables;
    const { doc: out, changes } = down(doc);
    expect(extOf(dataOf(out)).risuai).toEqual({ utilityBot: false });
    expect(changes).toContainEqual(expect.objectContaining({
      step: "down.variables", kind: "info", path: "/data/variables", before: "a=1\nb=2", after: undefined,
      message: "variables removed in V4; RisuAI's defaultVariables not written",
    }));
    expect(dataOf(liftJson(v31(doc)).doc).variables).toBeUndefined();
  });
  test("an edited variable is written from the V4 value", () => {
    const doc = liftJson(risuCard()).doc;
    dataOf(doc).variables = { a: "9" };
    expect((extOf(dataOf(down(doc).doc)).risuai as JsonObject).defaultVariables).toBe("a=9");
  });
  test("decorators removed in V4: the entry's SillyTavern settings are not written (info)", () => {
    const doc = liftJson(stCard()).doc;
    entriesOf(doc)[0]!.content = "deep lore";
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual({ other: "kept" });
    expect(changes).toContainEqual(expect.objectContaining({
      step: "down.decorators", kind: "info", path: "/data/character_book/entries/0",
      before: { position: 4, depth: 2, role: 1 }, after: undefined,
      message: "decorators removed in V4; SillyTavern settings not written",
    }));
    const again = entriesOf(liftJson(v31(doc)).doc);
    expect(again[0]!.content).toBe("deep lore");
    expect(cceditOf(again[0]!)).toBeUndefined();
  });
  test("one decorator removed, one edited: those settings follow the run", () => {
    const doc = liftJson(stCard()).doc;
    entriesOf(doc)[0]!.content = "@@depth 6\n@@role assistant\n\ndeep lore";
    entriesOf(doc)[1]!.content = "@@probability 40\n\nrare lore";
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual({ position: 4, depth: 6, role: 2, other: "kept" });
    expect(extOf(entriesOf(out)[1]!)).toEqual({ useProbability: true, probability: 40 });
    expect(changes.filter((c) => c.step === "down.decorators").map((c) => [c.path, c.message])).toEqual([
      ["/data/character_book/entries/0", "decorators changed in V4; SillyTavern settings written from them: depth, role"],
      ["/data/character_book/entries/1", "decorators changed in V4; SillyTavern settings not written: delay"],
    ]);
    const again = entriesOf(liftJson(v31(doc)).doc);
    expect(again.map((e) => e.content)).toEqual(["@@depth 6\n@@role assistant\n\ndeep lore", "@@probability 40\n\nrare lore", "plain lore"]);
  });
  test("an entry's record moves with it when the entries are reordered", () => {
    const doc = liftJson(stCard()).doc;
    const book = dataOf(doc).character_book as JsonObject;
    book.entries = [...entriesOf(doc)].reverse();
    entriesOf(doc)[2]!.content = "deep lore"; // the first entry, now last
    const { doc: out } = down(doc);
    expect(entriesOf(out).map((e) => extOf(e))).toEqual([{ other: "kept" }, { useProbability: true, probability: 40, delay: 3 }, { other: "kept" }]);
  });
  test("no record (an older V4 card, Appendix F off): the extensions are carried as today", () => {
    const strip = (doc: JsonObject) => {
      delete extOf(dataOf(doc)).ccedit;
      for (const e of entriesOf(doc)) delete extOf(e).ccedit;
      return doc;
    };
    const doc = strip(liftJson(v3({ ...dataOf(risuCard()), ...dataOf(stCard()) })).doc);
    delete dataOf(doc).variables;
    entriesOf(doc)[0]!.content = "deep lore";
    const { doc: out, changes } = down(doc);
    expect((extOf(dataOf(out)).risuai as JsonObject).defaultVariables).toBe("a=1\nb=2");
    expect(extOf(entriesOf(out)[0]!)).toEqual({ position: 4, depth: 2, role: 1, other: "kept" });
    expect(changes.filter((c) => c.step === "down.decorators" || c.step === "down.variables")).toEqual([]);
  });
});

describe("fix round 1", () => {
  // The author's own run overrides the SillyTavern fields: nothing was derived, so the export is as master's.
  test.each([
    ["@@role user\nlore", { position: 4 }],
    ["@@depth 3\nlore", { position: 4, depth: 2, role: 0 }],
    ["@@probability 10\nlore", { useProbability: true, probability: 40 }],
  ])("an author's own decorator wins: %j is not recorded and the export is unchanged", (content, extensions) => {
    const doc = liftJson(v3({ character_book: { entries: [{ keys: ["k"], content, extensions }] } })).doc;
    expect(cceditOf(entriesOf(doc)[0]!)).toBeUndefined();
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual(extensions);
    expect(changes.filter((c) => c.step === "down.decorators")).toEqual([]);
  });
  test("the role line deleted while the depth stays: role is not left behind", () => {
    const doc = liftJson(stCard()).doc;
    entriesOf(doc)[0]!.content = "@@depth 2\n\ndeep lore";
    const { doc: out, changes } = down(doc);
    expect(extOf(entriesOf(out)[0]!)).toEqual({ position: 4, depth: 2, other: "kept" });
    expect(changes.find((c) => c.step === "down.decorators")!.message).toBe("decorators changed in V4; SillyTavern settings not written: role");
  });
});

describe("a plain conversion's V3.1 output is unchanged by the derived record", () => {
  // sha256 (first 16 hex digits) of writeCard(liftFileItems(file)[i].doc, binaries, "json", { target: "v31", provenance })
  // with Appendix F on, recorded on master 15f4b37 before the derived record existed. Re-recorded in phase 10 (task 2)
  // for each file with a lorebook entry whose §13.4 conversion changed: no blank line after the decorator run
  // (step 8), new ids as whole numbers (step 2), and the steps 3-6 and 9 lines and order of the spec. Re-recorded in
  // phase 11 (task 1) for the three files whose conversion now follows packages/CHOICES.md: decorators, locales, notes;
  // and in phase 11 (task 4) for the World Info and Agnai character files, now read as the reference app readers read them;
  // and in phase 12 (task 1) for the four files whose depth_prompt has no role: V3X step 7 writes `role: "system"`.
  const MASTER: Record<string, string> = {
    "golden/inputs/v2-card.json": "e2208b5863b0253c",
    "golden/inputs/v2-labelled-31.json": "ed352d1de66959ea",
    "golden/inputs/v3-assets.json": "0cc5d98b86e43b70",
    "golden/inputs/v3-book-fields.json": "18f07503e2fff317",
    "golden/inputs/v3-lorebook-decorators.json": "ce14967c3fd4e374",
    "golden/inputs/v3-lorebook-ids.json": "369db9ba4d349a80",
    "golden/inputs/v3-lorebook-locales.json": "f9d0de0fc266f81c",
    "golden/inputs/v3-lorebook-position.json": "814f41bcf0775336",
    "golden/inputs/v3-lorebook-secondary.json": "52f7217d17fb1893",
    "golden/inputs/v3-minimal.json": "25805622b387eed2",
    "golden/inputs/v3-notes-multilingual.json": "2468f32d62274172",
    "golden/inputs/v3-notes-with-locales.json": "89bdaab5ecd238db",
    "golden/inputs/v3-nulls-and-types.json": "ccb0fa9cc874a576",
    "golden/inputs/v3-placeholders.json": "4054236c9e2b88da",
    "golden/inputs/v3-st-risu-extensions.json": "1189b0dd601cb3ba",
    "golden/inputs/v3-tags-no-key.json": "6680fab01b190ad2",
    "golden/inputs/v3-tags.json": "1802ab738406b5d3",
    "golden/inputs/v3-talkativeness-bad.json": "be6e92e92a7b9e79",
    "golden/inputs/v31-keys.json": "b68c5d7d829fbd1a",
    "world-info/saltmarsh.json": "23987b5cb08ec4c6",
    "apps/agnai/character-attributes.json": "04975a9a8217816f",
    "apps/agnai/character-boostyle.json": "427ae74cbcab9cb8",
    "apps/agnai/character-sbf.json": "e21c429a0b5faeab",
    "apps/agnai/character-text.json": "896cec572f7042c9",
    "apps/agnai/character-wpp.json": "3943b9824412cfbd",
    "apps/agnai/memory-book.json": "024680914b4d7eb4",
    "apps/agnai/textgen.json": "5c5b1724da6aab69",
    "apps/aicc/no-original.aicc.png": "16742ac04f8cce0c",
    "apps/aicc/original-broken.aicc.png": "2bf3a0b8ca506fd0",
    "apps/aicc/original-edited.aicc.png": "188d95ca5f5a0e38",
    "apps/aicc/original-unchanged.aicc.png": "6d94aad1259abc87",
    "apps/risu/harbour-rules.json": "5d4e880ade0add66",
    "apps/risu/saltmarsh-lore.json": "ac9dc2cc56b5906e",
    "apps/risu/tidewatch.module.charx": "a670972529ad6ebb",
    "apps/risu/tidewatch.risum": "70e98226e5d18101",
    "apps/voxta/harbour-export.zip#7c2e3a4f-0000-4000-8000-000000000003": "f6f026a5c3293e2d",
    "apps/voxta/harbour-export.zip#6b1d2f3e-0000-4000-8000-000000000002": "f00104945f453dbe",
    "apps/voxta/harbour-export.zip#8d3f4b5a-0000-4000-8000-000000000004": "7929c070bfd47ecf",
    "apps/voxta/harbour-export.zip#9e4a5c6b-0000-4000-8000-000000000005": "ef8eab1151818c77",
    "apps/voxta/harbour.voxpkg#6b1d2f3e-0000-4000-8000-000000000002": "aab62e4ed044d9db",
    "apps/voxta/harbour.voxpkg#7c2e3a4f-0000-4000-8000-000000000003": "43c925d42354f747",
    "apps/voxta/harbour.voxpkg#8d3f4b5a-0000-4000-8000-000000000004": "1b7af9b99319dec9",
    "apps/voxta/harbour.voxpkg#9e4a5c6b-0000-4000-8000-000000000005": "cb7bd7e1c81aa2c1",
  };
  const fixtures = new URL("../../../fixtures/", import.meta.url);
  const files = [
    ...readdirSync(new URL("golden/inputs/", fixtures)).sort().map((f) => `golden/inputs/${f}`),
    "world-info/saltmarsh.json",
    ...["aicc", "agnai", "risu", "voxta"].flatMap((d) => readdirSync(new URL(`apps/${d}/`, fixtures)).sort().map((f) => `apps/${d}/${f}`)),
  ];
  test("every fixture", () => {
    const now: Record<string, string> = {};
    let derived = 0;
    const count = (v: Json): void => {
      if (Array.isArray(v)) v.forEach(count);
      else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) (k === "derived" ? derived++ : count(x));
    };
    for (const rel of files) {
      const name = rel.split("/").at(-1)!;
      for (const lifted of liftFileItems(new Uint8Array(readFileSync(new URL(rel, fixtures))), name)) {
        count(lifted.doc);
        const provenance = { sha256: lifted.source.sha256, fileName: name, form: lifted.report.form, converter: "ccedit test" };
        const written = writeCard(lifted.doc, lifted.binaries, "json", { target: "v31", provenance });
        now[`${rel}${lifted.item ? `#${lifted.item.id}` : ""}`] = createHash("sha256").update(written.bytes).digest("hex").slice(0, 16);
      }
    }
    expect(now).toEqual(MASTER);
    expect(derived).toBeGreaterThan(5); // the corpus does reach the new code
  });
});
