import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { ST_EXTENSION_NAMES, worldInfoAsV2 } from "../src/lift/world-info.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";

const fixture = (): JsonObject =>
  JSON.parse(readFileSync(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url), "utf8")) as JsonObject;
const entriesOf = (doc: JsonObject) => (doc.data as JsonObject).entries as JsonObject[];
const extOf = (e: JsonObject) => e.extensions as JsonObject;
/** World Info names that have a V2 entry field (§5). */
const V2_NAMES = new Set(["uid", "key", "keysecondary", "comment", "content", "constant", "selective", "order", "disable", "caseSensitive", "position"]);

describe("detect", () => {
  test("entries keyed by uid is World Info", () => {
    expect(detect({ entries: { 0: { uid: 0 }, 7: { uid: 7 } } })).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    expect(detect(fixture())).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
  });
  test("an empty entries object is World Info; an entries array stays lorebook-v2", () => {
    expect(detect({ entries: {} }).form).toBe("st-world-info");
    expect(detect({ entries: [{ keys: [] }] }).form).toBe("lorebook-v2");
  });
  test("some values not objects: still World Info when one is; none an object: not World Info", () => {
    expect(detect({ entries: { 0: { uid: 0 }, 1: "broken" } }).form).toBe("st-world-info");
    expect(() => detect({ entries: { 0: "a", 1: [1] } })).toThrow(/not a character card/);
    expect(detect({ name: "Old", entries: { 0: 1 } }).form).toBe("v1");
  });
  test("a spec, or a data object beside a top-level name, wins", () => {
    expect(detect({ spec: "lorebook_v3", data: { entries: [] }, entries: { 0: {} } }).form).toBe("lorebook-v3");
    expect(detect({ name: "C", data: { name: "C" }, entries: { 0: {} } }).form).toBe("v2");
    // Phase 11 (packages/CHOICES.md, "Versions"): a data object with no top-level name and no spec is no card.
    expect(detect({ data: { name: "C" }, entries: { 0: {} } }).form).toBe("st-world-info");
  });
});

describe("worldInfoAsV2", () => {
  test("field by field", () => {
    const rec = new Recorder();
    const v2 = worldInfoAsV2(fixture(), rec);
    const rows = v2.entries as JsonObject[];
    expect(rows.map((r) => r.id)).toEqual([1, 2, 0, 3, 4]);
    expect(rows[0]).toEqual({
      id: 1, keys: ["tower", "spire"], secondary_keys: ["night"], comment: "The Tower",
      content: "The tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      constant: false, selective: true, insertion_order: 100, enabled: true, position: "before_char",
      extensions: {
        position: 0, display_index: 0, exclude_recursion: true, prevent_recursion: false, delay_until_recursion: false,
        probability: 100, useProbability: true, depth: 4, selectiveLogic: 2, outlet_name: "", group: "", group_override: false,
        group_weight: 100, scan_depth: null, case_sensitive: null, match_whole_words: null, use_group_scoring: null,
        automation_id: "", role: null, vectorized: false, sticky: 0, cooldown: 0, delay: 0,
        match_persona_description: false, match_character_description: false, match_character_personality: false,
        match_character_depth_prompt: false, match_scenario: false, match_creator_notes: false, triggers: [],
        ignore_budget: false, character_filter: { isExclude: false, names: [], tags: [] }, addMemo: true,
      },
    });
    expect(rows[1]).toMatchObject({ id: 2, position: "after_char", case_sensitive: true, extensions: { position: 4, depth: 2, role: 1, case_sensitive: true } });
    expect(rows[4]).toMatchObject({ id: 4, enabled: false, extensions: { position: 7, outlet_name: "rumours" } });
    expect(v2.extensions).toEqual({ originalData: fixture().originalData! });
    expect(rec.changes).toEqual([{
      id: "world-info:/data", step: "world-info", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "App. F.1",
      message: "Read as SillyTavern World Info (entries keyed by uid, ordered by displayIndex)",
    }, {
      id: "world-info:/data/name", step: "world-info", kind: "mechanical", path: "/data/name", before: undefined, after: "Saltmarsh", specRef: "§5",
      message: "The World Info has no name; it is named from originalData.name.",
    }]);
  });
  test("order: displayIndex, then uid (numbers before other keys); no displayIndex goes last", () => {
    const v2 = worldInfoAsV2({ entries: { b: { content: "b" }, 10: { content: "10" }, 2: { content: "2" }, 5: { displayIndex: 1, content: "5" }, 9: { displayIndex: 0, content: "9" } } }, new Recorder());
    expect((v2.entries as JsonObject[]).map((e) => e.content)).toEqual(["9", "5", "2", "10", "b"]);
  });
  test("no uid: the id is the entry's key", () => {
    const rows = worldInfoAsV2({ entries: { 3: { content: "x" }, tower: { content: "y" } } }, new Recorder()).entries as JsonObject[];
    expect(rows.map((r) => r.id)).toEqual([3, "tower"]);
  });
  test("the input is not changed", () => {
    const input = fixture();
    const copy = structuredClone(input);
    worldInfoAsV2(input, new Recorder());
    liftJson(input);
    expect(input).toEqual(copy);
  });
  test("a name is the book's name; other top-level fields go to the book's extensions", () => {
    const v2 = worldInfoAsV2({ name: "Book", entries: {}, extensions: { x: 1 } }, new Recorder());
    expect(v2).toEqual({ name: "Book", entries: [], extensions: { extensions: { x: 1 } } });
    expect((liftJson({ name: "Saltmarsh", entries: { 0: { uid: 0, content: "A" } } }).doc.data as JsonObject).name).toBe("Saltmarsh");
    expect((liftJson(fixture()).doc.data as JsonObject).name).toBe("Saltmarsh");
  });
  test("a name that isn't text is read as absent, a loss kept in the book's extensions.ccedit.original", () => {
    const { doc, report } = liftJson({ name: 7, entries: {} });
    const data = doc.data as JsonObject;
    expect("name" in data).toBe(false);
    expect((extOf(data).ccedit as JsonObject).original).toEqual({ "/name": 7 });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/name", before: 7 });
  });
  test("an entry's own extensions are merged; a value SillyTavern's names replace is kept", () => {
    const rows = worldInfoAsV2({ entries: { 0: { uid: 0, extensions: { mine: 1, depth: 9 }, depth: 2 } } }, new Recorder()).entries as JsonObject[];
    expect(rows[0]!.extensions).toEqual({ mine: 1, depth: 2, ccedit: { original: { "/extensions/depth": 9 } } });
  });
});

describe("wrong types and non-objects (main §11, §8)", () => {
  test("an entry that isn't an object is a loss, kept in the book's extensions.ccedit.original", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, key: ["a"], content: "A" }, "1/x": "broken", 2: null } });
    expect(entriesOf(doc)).toHaveLength(1);
    expect(((extOf(doc.data as JsonObject).ccedit as JsonObject).original as JsonObject)).toEqual({ "/entries/1~1x": "broken", "/entries/2": null });
    const loss = report.changes.find((c) => c.step === "world-info" && c.kind === "loss")!;
    expect(loss).toMatchObject({ path: "/data/entries", before: { "1/x": "broken", 2: null } });
    expect(loss.message).toBe("2 World Info entries weren't objects and were left out; they are kept in extensions.ccedit.original.");
  });
  test("disable that isn't a boolean is read as absent (enabled), a loss", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, content: "A", disable: "yes" } } });
    const e = entriesOf(doc)[0]!;
    expect(e.enabled).toBe(true);
    expect((extOf(e).ccedit as JsonObject).original).toEqual({ "/disable": "yes" });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/entries/0/enabled", before: "yes" });
  });
  test("null disable and null position are kept in extensions, with no V2 field", () => {
    const rows = worldInfoAsV2({ entries: { 0: { uid: 0, disable: null, position: null } } }, new Recorder()).entries as JsonObject[];
    expect(rows[0]).toEqual({ id: 0, extensions: { disable: null, position: null } });
  });
  test("position that is neither a number nor text is read as absent, a loss", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, content: "A", position: [1] } } });
    const e = entriesOf(doc)[0]!;
    expect(e.content).toBe("A");
    expect(extOf(e).position).toBeUndefined();
    expect((extOf(e).ccedit as JsonObject).original).toEqual({ "/position": [1] });
    expect(report.changes.find((c) => c.step === "world-info" && c.kind === "loss")).toMatchObject({ path: "/data/entries/0/position", before: [1] });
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
    const { doc, report } = liftJson({ ccedit: "top", entries: { 0: "bad", 1: { uid: 1 } } });
    expect((extOf(doc.data as JsonObject).ccedit as JsonObject).original).toEqual({ "/ccedit": "top", "/entries/0": "bad" });
    expect(report.changes.find((c) => c.step === "world-info" && c.path === "/data/ccedit")).toMatchObject({ kind: "loss", before: "top" });
  });
  test("entry: kept beside another kept original", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, disable: "yes", ccedit: "mine" } } });
    expect((extOf(entriesOf(doc)[0]!).ccedit as JsonObject).original).toEqual({ "/disable": "yes", "/ccedit": "mine" });
    expect(report.changes.find((c) => c.step === "world-info" && c.path === "/data/entries/0/ccedit")).toMatchObject({ kind: "loss", before: "mine" });
  });
});

describe("the lifted fixture", () => {
  test("a valid V4 lorebook, entries in displayIndex order, with Appendix F decorators", () => {
    const { doc, kind, report } = liftJson(fixture());
    expect(kind).toBe("lorebook");
    expect(report.form).toBe("st-world-info");
    expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    const entries = entriesOf(doc);
    expect(entries.map((e) => [e.id, e.name ?? e.comment, e.enabled, e.insertion_order, e.case_sensitive])).toEqual([
      [1, "The Tower", true, 100, undefined],
      [2, "Mira", true, 100, true],
      [0, "The Old Road", true, 90, undefined],
      [3, "Harbour", true, 80, false],
      [4, "Smugglers (unused)", false, 100, undefined],
    ]);
    // §13.4 step 8: the lines of steps 3, 5 and 6 in that order, then Appendix F's; no blank line added.
    expect(entries.map((e) => e.content)).toEqual([
      "@@position before_char\n@@exclude_keys night\n@@no_recursive_search\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.",
      "@@depth 2\n@@role user\n@@probability 40\n@@match_full_word\nMira keeps the toll house and knows every boat by its sail.",
      "@@position after_char\n@@unrecursive\n@@activate_only_after 3\nThe old road crosses the marsh on a stone causeway. At high tide {{user}} must wait at the toll house.",
      "@@additional_keys ship\n@@additional_keys boat\n@@match_partial_word\nThe harbour silts up every spring; only flat-bottomed boats can reach the quay.",
      "Nobody in Saltmarsh admits to knowing the smugglers.",
    ]);
    expect(extOf(entries[4]!)).toMatchObject({ position: 7, outlet_name: "rumours", ignore_budget: true, character_filter: { isExclude: true, names: ["Mira"], tags: [] } });
    expect(extOf(doc.data as JsonObject)).toEqual({ originalData: fixture().originalData! });
  });
  test("the change record: world-info first, one Appendix F judgement per entry it changes (Mira's settings are §13.4 step 6's)", () => {
    const { report } = liftJson(fixture());
    expect(report.changes[0]).toMatchObject({ step: "world-info", kind: "mechanical" });
    expect(report.changes.filter((c) => c.step === "world-info")).toHaveLength(2);
    const f = report.changes.filter((c) => c.step === "appendix-f.sillytavern-entry");
    expect(f.map((c) => [c.kind, c.path])).toEqual([0, 2, 3, 4].map((i) => ["judgement", `/data/entries/${i}`]));
    expect(f[3]!.message).toMatch(/extensions.position 7 has no V4 equivalent/);
    expect(report.changes.find((c) => c.step === "lorebook.st-settings" && c.path === "/data/entries/1/content")).toMatchObject({ kind: "mechanical", specRef: "§13.4 step 6" });
  });
  test("rejecting the Appendix F judgements gives the plain §13 conversion", () => {
    const { doc, report } = liftJson(fixture());
    const plain = applyGuesses(doc, report, "reject");
    expect(entriesOf(plain)[0]!.content).toBe("@@position before_char\n@@exclude_keys night\nThe tower of Saltmarsh leans toward the sea. {{char}} climbs it every morning to read the tide.");
    expect(liftJson(fixture(), { extras: false }).doc).toEqual(plain);
  });
});

describe("nothing lost (property)", () => {
  const value = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "road", "tower"), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
  const known = fc.record({
    uid: fc.integer({ min: 0, max: 50 }),
    key: fc.array(fc.string(), { maxLength: 3 }),
    keysecondary: fc.array(fc.string(), { maxLength: 3 }),
    comment: fc.string(),
    content: words,
    constant: fc.boolean(),
    selective: fc.boolean(),
    order: fc.integer(),
    disable: fc.boolean(),
    caseSensitive: fc.option(fc.boolean()),
    position: fc.integer({ min: 0, max: 7 }),
    ...Object.fromEntries(Object.keys(ST_EXTENSION_NAMES).filter((k) => k !== "position" && k !== "caseSensitive").map((k) => [k, value])),
  }, { requiredKeys: [] });
  const RESERVED = new Set(["extensions", "localizations"]);
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !Object.hasOwn(ST_EXTENSION_NAMES, k) && !RESERVED.has(k) && !V2_NAMES.has(k)), value, { maxKeys: 3 });

  test("every key of an entry reaches the V4 book or an extensions entry", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc, report } = liftJson({ entries: { 0: raw } });
      const e = entriesOf(doc)[0]!;
      const ext = extOf(e);
      const kept = ((ext.ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          switch (name) {
            case "uid": return e.id === v;
            case "ccedit": return deepEqual(kept["/ccedit"], v as Json);
            case "key": return deepEqual(e.keys, v) || deepEqual(kept["/keys"], v);
            case "comment": return e.comment === v;
            case "content": return typeof e.content === "string" && e.content.endsWith(v as string);
            case "constant": return e.constant === v;
            case "order": return e.insertion_order === v;
            case "disable": return e.enabled === !v;
            case "keysecondary": case "selective": return recorded("lorebook.secondary-keys") || /@@(additional|exclude)_keys/.test(e.content as string);
            default: {
              const where = Object.hasOwn(ST_EXTENSION_NAMES, name) ? ST_EXTENSION_NAMES[name]! : name;
              return Object.hasOwn(ext, where) && deepEqual(ext[where], v as Json);
            }
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
      if (typeof raw.caseSensitive === "boolean" && e.case_sensitive !== raw.caseSensitive) throw new Error("case_sensitive");
    }), { numRuns: 300 });
  });
});

describe("a foreign extensions.ccedit on an entry that has another loss too", () => {
  const lost = (doc: JsonObject) => ((extOf(entriesOf(doc)[0]!).ccedit as JsonObject).original as JsonObject);
  test("a non-object ccedit is kept with the other originals and recorded", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, disable: "yes", extensions: { ccedit: "foreign" } } } });
    expect(lost(doc)).toEqual({ "/extensions/ccedit": "foreign", "/disable": "yes" });
    expect(report.changes.find((c) => c.step === "world-info" && c.path === "/data/entries/0/extensions/ccedit")).toMatchObject({ kind: "loss", before: "foreign" });
  });
  test("a non-object ccedit.original is kept with the other originals and recorded", () => {
    const { doc, report } = liftJson({ entries: { 0: { uid: 0, disable: 3, extensions: { ccedit: { original: "orig-str" } } } } });
    expect(lost(doc)).toEqual({ "/extensions/ccedit/original": "orig-str", "/disable": 3 });
    expect(report.changes.find((c) => c.step === "world-info" && c.path === "/data/entries/0/extensions/ccedit/original")).toMatchObject({ kind: "loss", before: "orig-str" });
  });
});

describe("a book with no name of its own", () => {
  const nameOf = (doc: JsonObject) => (doc.data as JsonObject).name;
  test("a top-level name wins", () => {
    expect(nameOf(liftJson({ name: "Top", originalData: { name: "Orig" }, entries: {} }, { fileName: "f.json" }).doc)).toBe("Top");
  });
  test("then originalData.name, recorded as a mechanical change", () => {
    const { doc, report } = liftJson({ originalData: { name: "Orig" }, entries: {} }, { fileName: "f.json" });
    expect(nameOf(doc)).toBe("Orig");
    expect(report.changes.find((c) => c.step === "world-info" && c.path === "/data/name")).toMatchObject({ kind: "mechanical", after: "Orig" });
  });
  test("then the file's name without its extension; a non-string originalData.name is skipped", () => {
    const { doc, report } = liftJson({ originalData: { name: 5 }, entries: {} }, { fileName: "dir/Salt Marsh.v2.json" });
    expect(nameOf(doc)).toBe("Salt Marsh.v2");
    expect(report.changes.find((c) => c.path === "/data/name" && c.kind === "mechanical")?.message).toMatch(/file name/);
  });
  test("a name that isn't text still falls back; no file name and no originalData leaves it absent", () => {
    expect(nameOf(liftJson({ name: 7, entries: {} }, { fileName: "b.json" }).doc)).toBe("b");
    expect(nameOf(liftJson({ entries: {} }).doc)).toBeUndefined();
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
