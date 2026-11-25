// SillyTavern World Info, read as the reference's app reader reads it (character-card-specs references/app-readers.md,
// ST-WI steps 1–16), then lifted to V4. fixtures/spec/apps/st-world-info is run case by case in spec-apps.test.ts.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { ST_EXTENSIONS, worldInfoAsV3 } from "../src/lift/world-info.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";

const fixture = (): JsonObject =>
  JSON.parse(readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url), "utf8")) as JsonObject;
const entriesOf = (doc: JsonObject) => (doc.data as JsonObject).entries as JsonObject[];
const extOf = (e: JsonObject) => e.extensions as JsonObject;
const keptOf = (o: JsonObject) => (((extOf(o).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject);
const v3Of = (json: JsonObject, rec = new Recorder(), fileName?: string) => worldInfoAsV3(json, rec, fileName).data as JsonObject;
/** The entry fields ST-WI steps 5–15 read, and the extension each step 15 field becomes. */
const EXT_OF = new Map(ST_EXTENSIONS.map(([name, field]) => [field, name]));
const READ = new Set(["uid", "key", "keysecondary", "comment", "content", "constant", "selective", "order", "disable", "position", "extensions", ...EXT_OF.keys()]);

describe("detect (ST-WI step 1)", () => {
  test("an entries object is World Info", () => {
    expect(detect({ entries: { 0: { uid: 0 }, 7: { uid: 7 } } })).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    expect(detect(fixture())).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    expect(detect({ entries: {} }).form).toBe("st-world-info");
    expect(detect({ entries: [{ keys: [] }] }).form).toBe("lorebook-v2");
  });
  test("whatever its values hold: no value need be an object, and a top-level name doesn't make a V1 card", () => {
    expect(detect({ entries: { 0: "a", 1: [1] } }).form).toBe("st-world-info");
    expect(detect({ name: "Old", entries: { 0: 1 } }).form).toBe("st-world-info");
  });
  test("a spec, or a data object beside a top-level name, wins", () => {
    expect(detect({ spec: "lorebook_v3", data: { entries: [] }, entries: { 0: {} } }).form).toBe("lorebook-v3");
    expect(detect({ name: "C", data: { name: "C" }, entries: { 0: {} } }).form).toBe("v2");
    // Phase 11 (packages/CHOICES.md, "Versions"): a data object with no top-level name and no spec is no card.
    expect(detect({ data: { name: "C" }, entries: { 0: {} } }).form).toBe("st-world-info");
  });
});

describe("worldInfoAsV3", () => {
  test("field by field (steps 5–16): the lorebook_v3 file SillyTavern's conversion makes", () => {
    const rec = new Recorder();
    const v3 = worldInfoAsV3(fixture(), rec);
    expect(v3.spec).toBe("lorebook_v3");
    const rows = (v3.data as JsonObject).entries as JsonObject[];
    expect(rows.map((r) => r.id)).toEqual([0, 1, 2, 3, 4]);
    expect(rows[1]).toEqual({
      id: 1, keys: ["tower", "spire"], secondary_keys: ["night"], comment: "The Tower",
      content: "The tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      constant: false, selective: true, insertion_order: 100, enabled: true, position: "before_char", use_regex: true,
      extensions: {
        position: 0, display_index: 0, exclude_recursion: true, prevent_recursion: false, delay_until_recursion: false,
        probability: 100, useProbability: true, depth: 4, selectiveLogic: 2, outlet_name: "", group: "", group_override: false,
        group_weight: 100, scan_depth: null, case_sensitive: null, match_whole_words: null, use_group_scoring: false,
        automation_id: "", role: 0, vectorized: false, sticky: 0, cooldown: 0, delay: 0,
        match_persona_description: false, match_character_description: false, match_character_personality: false,
        match_character_depth_prompt: false, match_scenario: false, match_creator_notes: false, triggers: [],
        ignore_budget: false,
        // addMemo is dropped silently (step 16); characterFilter is dropped and reported. Both are kept here.
        ccedit: { original: { "/addMemo": true, "/characterFilter": { isExclude: false, names: [], tags: [] } } },
      },
    });
    expect(rows[2]).toMatchObject({ id: 2, position: "after_char", extensions: { position: 4, depth: 2, role: 1, case_sensitive: true } });
    expect(rows[2]!.case_sensitive).toBeUndefined();
    expect(rows[4]).toMatchObject({ id: 4, enabled: false, extensions: { position: 7, outlet_name: "rumours" } });
    // Step 2: originalData is left out without a report; it is kept.
    expect((v3.data as JsonObject).extensions).toEqual({ ccedit: { original: { "/originalData": fixture().originalData! } } });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => c.path)).toEqual(
      [0, 1, 2, 3, 4].map((i) => `/data/entries/${i}/extensions/ccedit/original/~1characterFilter`));
  });
  test("order: JavaScript's key order (step 3): index keys by number, then the others as written", () => {
    const rows = v3Of({ entries: { b: { content: "b" }, 10: { content: "10" }, "01": { content: "01" }, 2: { content: "2" }, 5: { displayIndex: 0, content: "5" } } }).entries as JsonObject[];
    expect(rows.map((e) => e.content)).toEqual(["2", "5", "10", "b", "01"]);
  });
  test("no uid: no id (step 5); the lift gives one", () => {
    const rows = v3Of({ entries: { 3: { content: "x" }, tower: { content: "y" } } }).entries as JsonObject[];
    expect(rows.map((r) => "id" in r)).toEqual([false, false]);
    expect(entriesOf(liftJson({ entries: { 3: { content: "x" }, tower: { content: "y" } } }).doc).map((e) => e.id)).toEqual([0, 1]);
  });
  test("the input is not changed", () => {
    const input = fixture();
    const copy = structuredClone(input);
    worldInfoAsV3(input, new Recorder());
    liftJson(input);
    expect(input).toEqual(copy);
  });
  test("step 2: other top-level keys are left out, kept and reported; the name is the file's", () => {
    const rec = new Recorder();
    const book = v3Of({ name: "Book", entries: {}, extensions: { x: 1 }, gone: null }, rec, "dir/Salt Marsh.v2.json");
    expect(book).toEqual({ name: "Salt Marsh.v2", entries: [], extensions: { ccedit: { original: { "/name": "Book", "/extensions": { x: 1 } } } } });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => [c.path, c.specRef])).toEqual([
      ["/data/extensions/ccedit/original/~1name", "references/app-readers.md, ST-WI step 2"],
      ["/data/extensions/ccedit/original/~1extensions", "references/app-readers.md, ST-WI step 2"],
    ]);
    expect("name" in v3Of({ name: "Book", originalData: { name: "Orig" }, entries: {} })).toBe(false);
  });
  test("step 15: the entry's own extensions first; a value the 31 keys replace or remove is kept and reported", () => {
    const rec = new Recorder();
    const rows = v3Of({ entries: { 0: { uid: 0, extensions: { mine: 1, depth: 9, display_index: 3, group: "" }, depth: 2 } } }, rec).entries as JsonObject[];
    const ext = extOf(rows[0]!);
    expect(ext).toMatchObject({ mine: 1, depth: 2, group: "" });
    expect("display_index" in ext).toBe(false);
    expect(keptOf(rows[0]!)).toEqual({ "/extensions/depth": 9, "/extensions/display_index": 3 });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => c.specRef)).toEqual(["references/app-readers.md, ST-WI step 15", "references/app-readers.md, ST-WI step 15"]);
  });
  test("step 15's fallbacks: null for an absent field with no fallback leaves the key out; null with one gives it", () => {
    const ext = extOf((v3Of({ entries: { 0: { excludeRecursion: null, depth: null, triggers: ["x"] } } }).entries as JsonObject[])[0]!);
    expect(ext).toMatchObject({ exclude_recursion: null, depth: 4, triggers: ["x"], probability: null, useProbability: false, role: 0 });
    expect("position" in ext || "display_index" in ext).toBe(false);
  });
});

describe("wrong types and non-objects (Conventions 1 and 2)", () => {
  test("an entry that isn't an object is left out, kept in the book's original map and reported; null is skipped", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, key: ["a"], content: "A" }, "1/x": "broken", 2: null } });
    expect(entriesOf(doc)).toHaveLength(1);
    expect(keptOf(doc.data as JsonObject)).toEqual({ "/entries/1~1x": "broken" });
    const loss = report.changes.find((c) => c.step === "world-info" && c.kind === "loss")!;
    expect(loss).toMatchObject({ path: "/data/extensions/ccedit/original/~1entries~11~01x", before: "broken", specRef: "references/app-readers.md, ST-WI step 4" });
  });
  test("wrong-typed fields get the step's default and are kept; wrong list items are left out", () => {
    const rec = new Recorder();
    const row = (v3Of({ entries: { 0: { uid: true, key: ["a", 1, null], keysecondary: 5, comment: 2, content: [], constant: "y", order: "1" } } }, rec).entries as JsonObject[])[0]!;
    expect(row).toMatchObject({ keys: ["a"], content: "", insertion_order: 100 });
    expect(["id", "secondary_keys", "comment", "constant"].filter((k) => k in row)).toEqual([]);
    expect(keptOf(row)).toEqual({ "/uid": true, "/key/1": 1, "/keysecondary": 5, "/comment": 2, "/content": [], "/constant": "y", "/order": "1" });
    expect(rec.changes.filter((c) => c.kind === "loss").map((c) => c.specRef.replace(/.*step /, ""))).toEqual(["5", "6", "7", "8", "9", "10", "11"]);
  });
  test("disable is tested as JavaScript tests it (step 12), and not reported", () => {
    const enabled = (disable: Json) => ((v3Of({ entries: { 0: { disable } } }).entries as JsonObject[])[0]!).enabled;
    expect([false, 0, "", null].map(enabled)).toEqual([true, true, true, true]);
    expect([true, 1, "no", [], {}].map(enabled)).toEqual([false, false, false, false, false]);
  });
  test("only the number 0 is before_char (step 13); the value is kept in extensions.position", () => {
    const of = (position: Json) => ((v3Of({ entries: { 0: { position } } }).entries as JsonObject[])[0]!);
    expect([0, -0, "0", false, 4, [1]].map((p) => of(p).position)).toEqual(["before_char", "before_char", "after_char", "after_char", "after_char", "after_char"]);
    expect(extOf(of([1])).position).toEqual([1]);
  });
  test("empty entries: an empty lorebook", () => {
    const { doc, kind, report } = liftJson({ entries: {} });
    expect(kind).toBe("lorebook");
    expect(report.form).toBe("st-world-info");
    expect(doc).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [], extensions: {} } });
  });
});

describe("a field named ccedit", () => {
  test("top level: kept with the dropped entries, both survive", () => {
    const { doc } = liftJson({ ccedit: "top", entries: { 0: "bad", 1: { uid: 1 } } });
    expect(keptOf(doc.data as JsonObject)).toEqual({ "/ccedit": "top", "/entries/0": "bad" });
  });
  test("entry: kept beside another kept original", () => {
    const { doc } = liftJson({ entries: { 0: { uid: 0, order: "x", ccedit: "mine" } } });
    expect(keptOf(entriesOf(doc)[0]!)).toEqual({ "/order": "x", "/ccedit": "mine" });
  });
});

describe("the lifted fixture", () => {
  test("a valid V4 lorebook, entries in key order, with Appendix F decorators", () => {
    const { doc, kind, report } = liftJson(fixture());
    expect(kind).toBe("lorebook");
    expect(report.form).toBe("st-world-info");
    expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    const entries = entriesOf(doc);
    expect(entries.map((e) => [e.id, e.name ?? e.comment, e.enabled, e.insertion_order])).toEqual([
      [0, "The Old Road", true, 90],
      [1, "The Tower", true, 100],
      [2, "Mira", true, 100],
      [3, "Harbour", true, 80],
      [4, "Smugglers (unused)", false, 100],
    ]);
    // §13.4 step 8: the lines of steps 3, 5 and 6 in that order, then Appendix F's; no blank line added.
    expect(entries.map((e) => e.content)).toEqual([
      "@@position after_char\n@@unrecursive\n@@activate_only_after 3\nThe old road crosses the marsh on a stone causeway. At high tide {{user}} must wait at the toll house.",
      "@@position before_char\n@@exclude_keys night\n@@no_recursive_search\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      "@@depth 2\n@@role user\n@@probability 40\n@@match_full_word\nMira keeps the toll house and knows every boat by its sail.",
      "@@additional_keys ship\n@@additional_keys boat\n@@match_partial_word\nThe harbour silts up every spring; only flat-bottomed boats can reach the quay.",
      "Nobody in Saltmarsh admits to knowing the smugglers.",
    ]);
    expect(extOf(entries[4]!)).toMatchObject({ position: 7, outlet_name: "rumours", ignore_budget: true });
    expect(keptOf(entries[4]!)).toMatchObject({ "/characterFilter": { isExclude: true, names: ["Mira"], tags: [] } });
    expect(keptOf(doc.data as JsonObject)).toEqual({ "/originalData": fixture().originalData! });
  });
  test("the change record: world-info first, one Appendix F judgement per entry it changes (Mira's settings are §13.4 step 6's)", () => {
    const { report } = liftJson(fixture());
    expect(report.changes[0]).toMatchObject({ step: "world-info", kind: "mechanical" });
    expect(report.changes.filter((c) => c.step === "world-info")).toHaveLength(6);
    const f = report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry");
    expect(f.map((c) => [c.kind, c.path])).toEqual([0, 1, 3, 4].map((i) => ["judgement", `/data/entries/${i}`]));
    expect(f[3]!.message).toMatch(/extensions.position 7 has no V4 equivalent/);
    expect(report.changes.find((c) => c.step === "lorebook.st-settings" && c.path === "/data/entries/2/content")).toMatchObject({ kind: "mechanical", specRef: "§13.4 step 6" });
  });
  test("rejecting the Appendix F judgements gives the plain §13 conversion", () => {
    const { doc, report } = liftJson(fixture());
    const plain = applyGuesses(doc, report, "reject");
    expect(entriesOf(plain)[1]!.content).toBe("@@position before_char\n@@exclude_keys night\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.");
    expect(liftJson(fixture(), { extras: false }).doc).toEqual(plain);
  });
});

describe("nothing lost (property)", () => {
  const value = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "road", "tower"), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
  const known = fc.record({
    uid: fc.integer({ min: 0, max: 50 }),
    key: fc.array(fc.string(), { maxLength: 3 }),
    comment: fc.string(),
    content: words,
    constant: fc.boolean(),
    order: fc.integer(),
    disable: fc.boolean(),
    position: fc.integer({ min: 0, max: 7 }),
    ...Object.fromEntries([...EXT_OF.keys()].filter((k) => k !== "position").map((k) => [k, value])),
  }, { requiredKeys: [] });
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !READ.has(k) && k !== "__proto__"), value, { maxKeys: 3 });

  test("every key of an entry reaches the lorebook entry, its extensions, or its extensions.ccedit.original", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject), ...u };
      const e = (v3Of({ entries: { 0: raw } }).entries as JsonObject[])[0]!;
      const ext = extOf(e);
      const kept = keptOf(e);
      for (const [name, v] of Object.entries(raw)) {
        if (v === null && !EXT_OF.has(name)) continue; // null is absent (Convention 1)
        const reached = ((): boolean => {
          switch (name) {
            case "uid": return e.id === v;
            case "key": return deepEqual(e.keys, v);
            case "comment": return e.comment === v;
            case "content": return e.content === v;
            case "constant": return e.constant === v;
            case "order": return e.insertion_order === v;
            case "disable": return e.enabled === !v;
            default: {
              const where = EXT_OF.get(name);
              if (where !== undefined) return deepEqual(ext[where]!, v as Json) || (v === null && Object.hasOwn(ext, where));
              return deepEqual(kept[`/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`]!, v as Json);
            }
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });
});

describe("a foreign extensions.ccedit on an entry that has another loss too", () => {
  test("a non-object ccedit is kept with the other originals and recorded", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, order: "yes", extensions: { ccedit: "foreign" } } } });
    expect(keptOf(entriesOf(doc)[0]!)).toEqual({ "/extensions/ccedit": "foreign", "/order": "yes" });
    expect(report.changes.find((c) => c.path === "/data/entries/0/extensions/ccedit")).toMatchObject({ kind: "loss", before: "foreign" });
  });
  test("a non-object ccedit.original is kept with the other originals and recorded", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, order: "x", extensions: { ccedit: { original: "orig-str" } } } } });
    expect(keptOf(entriesOf(doc)[0]!)).toEqual({ "/extensions/ccedit/original": "orig-str", "/order": "x" });
    expect(report.changes.find((c) => c.path === "/data/entries/0/extensions/ccedit/original")).toMatchObject({ kind: "loss", before: "orig-str" });
  });
});

describe("the book's name (step 2)", () => {
  const nameOf = (doc: JsonObject) => (doc.data as JsonObject).name;
  test("the file's name without its extension, whatever the file holds", () => {
    expect(nameOf(liftJson({ name: "Top", originalData: { name: "Orig" }, entries: {} }, { fileName: "dir/Salt Marsh.v2.json" }).doc)).toBe("Salt Marsh.v2");
  });
  test("no file name: no name", () => {
    expect(nameOf(liftJson({ name: "Top", originalData: { name: "Orig" }, entries: {} }).doc)).toBeUndefined();
  });
});

describe("spec losses (V1–V4 cards and lorebooks only)", () => {
  test("a World Info book's report has no spec losses: its pointers would not point into the input", () => {
    const wi = { entries: { "7": { uid: 7, key: ["a"], content: "x", position: 4, depth: 2, delay: 3 } } };
    expect(liftJson(wi, { extras: false }).report.specLosses).toEqual([]);
    expect(liftJson(wi).report.specLosses).toEqual([]);
    expect(liftJson(fixture()).report.specLosses).toEqual([]);
  });
});
