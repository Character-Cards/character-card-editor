import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { risuEntries, risuLorebookAsV2 } from "../src/lift/risu-lorebook.ts";
import { risuModuleAsV2 } from "../src/lift/risu-module.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { BELL, LAMP } from "./helpers/risu-fixtures.ts";

const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url)));
const jsonOf = (name: string): JsonObject => JSON.parse(new TextDecoder().decode(bytesOf(name))) as JsonObject;
const entriesOf = (doc: JsonObject) => (doc.data as JsonObject).entries as JsonObject[];
const extOf = (e: JsonObject) => e.extensions as JsonObject;
const keptOf = (holder: JsonObject) => (((holder.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
const F = "\uf000folder:1";

describe("detect", () => {
  test("the fixtures detect as risu-lorebook and risu-module, kind lorebook", () => {
    expect(detect(jsonOf("saltmarsh-lore.json"))).toEqual({ kind: "lorebook", form: "risu-lorebook", specVersion: null });
    expect(detect(jsonOf("harbour-rules.json"))).toEqual({ kind: "lorebook", form: "risu-module", specVersion: null });
  });
});

describe("risuLorebookAsV2: the lorebook file, field by field", () => {
  const read = () => {
    const rec = new Recorder();
    return { book: risuLorebookAsV2(jsonOf("saltmarsh-lore.json"), rec, "saltmarsh-lore.json"), rec };
  };
  test("the book: named after the file, the file's own fields in extensions.risuai", () => {
    const { book } = read();
    expect(book.name).toBe("saltmarsh-lore");
    expect(book.extensions).toEqual({ risuai: { type: "risu", ver: 1 } });
    expect((book.entries as JsonObject[]).length).toBe(6);
  });
  test("each entry as RisuAI's V3 export writes it", () => {
    const rows = read().book.entries as JsonObject[];
    expect(rows[0]).toEqual({
      keys: [F], secondary_keys: [], comment: "Places", content: "", insertion_order: 100, constant: false, selective: false,
      use_regex: false, enabled: true, extensions: { risu_mode: "folder", risu_folder: "Places" },
    });
    expect(rows[1]).toEqual({
      case_sensitive: false, keys: ["harbour", "quay"], secondary_keys: [], comment: "Harbour",
      content: "The harbour silts up every spring; only flat-bottomed boats reach the quay.", insertion_order: 100, constant: false,
      selective: false, use_regex: false, id: "harbour", enabled: true,
      extensions: { risu_case_sensitive: false, risu_mode: "normal", risu_folder: "Places" },
    });
    expect(rows[2]).toMatchObject({
      case_sensitive: true, keys: ["lighthouse"], secondary_keys: ["storm", "gale"], selective: true, insertion_order: 90, id: "lighthouse",
      extensions: { risu_case_sensitive: true, risu_mode: "multiple", risu_folder: "Places", risu_activationPercent: 50 },
    });
    expect(rows[3]).toMatchObject({ id: "lighthouse", extensions: { risu_mode: "child", risu_child_of: "lighthouse" } });
    expect(rows[4]).toMatchObject({ keys: [], constant: true, content: "@@end\nHigh tide is at noon.", extensions: { risu_mode: "constant" } });
    expect(rows[4]).not.toHaveProperty("loreCache");
    expect(rows[5]).toMatchObject({ keys: ["/smuggl(er|ing)/i"], use_regex: true, constant: true, extensions: { risu_mode: "normal", bookVersion: 2 } });
  });
  test("the change records: read as, named, folders, the cache", () => {
    expect(read().rec.changes).toEqual([
      { id: "risu-lorebook:/data", step: "risu-lorebook", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4", message: "Read as a RisuAI lorebook" },
      { id: "risu-lorebook:/data/name", step: "risu-lorebook", kind: "mechanical", path: "/data/name", before: undefined, after: "saltmarsh-lore", specRef: "§4",
        message: "A RisuAI lorebook file has no name; it is named from the file name." },
      { id: "risu-lorebook:/data/entries", step: "risu-lorebook", kind: "info", path: "/data/entries", before: undefined, after: undefined, specRef: "§4",
        message: "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder." },
      { id: "risu-lorebook:/data/entries/4", step: "risu-lorebook", kind: "info", path: "/data/entries/4", before: { key: "tide", data: ["High tide is at noon."] },
        after: undefined, specRef: "§4", message: "This RisuAI entry's loreCache (a cache RisuAI rebuilds) was dropped." },
    ]);
  });
  test("no file name: no name", () => {
    expect(risuLorebookAsV2({ type: "risu", ver: 1, data: [] }, new Recorder())).toEqual({ entries: [], extensions: { risuai: { type: "risu", ver: 1 } } });
  });
  test("the input is not changed", () => {
    const input = jsonOf("saltmarsh-lore.json");
    const copy = structuredClone(input);
    risuLorebookAsV2(input, new Recorder(), "x.json");
    expect(input).toEqual(copy);
  });
});

describe("risuEntries: wrong types and odd entries", () => {
  const one = (e: Json, rows: Json[] = [e]) => {
    const rec = new Recorder();
    const holder: JsonObject = { entries: [] };
    const out = risuEntries(rows, holder, "/data", "/data/entries", "risu-lorebook", rec);
    return { out, holder, rec };
  };
  test("a field of the wrong type is read as absent, a loss kept in the entry's extensions.ccedit.original", () => {
    const { out, rec } = one({ key: 5, content: ["x"], alwaysActive: "yes", insertorder: "10", useRegex: 1 });
    expect(out[0]).toEqual({
      enabled: true,
      extensions: { ccedit: { original: { "/key": 5, "/content": ["x"], "/alwaysActive": "yes", "/insertorder": "10", "/useRegex": 1 } } },
    });
    expect(rec.changes.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["loss", "/data/entries/0", "This RisuAI entry's key wasn't text and was read as none; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's content wasn't text and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's alwaysActive wasn't a boolean and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's insertorder wasn't a number and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's useRegex wasn't a boolean and was read as absent; it is kept in extensions.ccedit.original."],
    ]);
  });
  test("extentions that isn't an object, and a reserved ccedit, are kept as losses", () => {
    const a = one({ content: "a", extentions: "odd" });
    expect(keptOf(a.out[0]!)).toEqual({ "/extentions": "odd" });
    const b = one({ content: "b", ccedit: 1, extentions: { ccedit: 2, risu_x: 3 } });
    expect(keptOf(b.out[0]!)).toEqual({ "/ccedit": 1, "/extentions/ccedit": 2 });
    expect(extOf(b.out[0]!).risu_x).toBe(3);
    expect(b.rec.changes.every((c) => c.kind === "loss")).toBe(true);
  });
  test("an extentions value an entry field replaces is kept under its own pointer", () => {
    const { out } = one({ content: "a", mode: "normal", extentions: { risu_mode: "old" } });
    expect(extOf(out[0]!).risu_mode).toBe("normal");
    expect(keptOf(out[0]!)).toEqual({ "/extentions/risu_mode": "old" });
  });
  test("an entry that isn't an object is left out, kept in the book's extensions.ccedit.original", () => {
    const { out, holder, rec } = one(null, [{ content: "a" }, "stray", 3]);
    expect(out).toHaveLength(1);
    expect(keptOf(holder)).toEqual({ "/data/1": "stray", "/data/2": 3 });
    expect(rec.changes).toEqual([expect.objectContaining({ kind: "loss", path: "/data/entries", before: ["stray", 3] })]);
  });
  test("folders: the plain folder: prefix, a nameless folder, a member of an unknown folder", () => {
    const { out } = one(null, [
      { key: "folder:a", mode: "normal", comment: "  " },
      { key: "x", folder: "folder:a" },
      { key: "y", folder: "folder:missing" },
    ]);
    expect(out.map((e) => extOf(e).risu_folder)).toEqual(["Folder", "Folder", "folder:missing"]);
  });
  test("a child with no id names no parent", () => {
    expect(extOf(one({ content: "c", mode: "child" }).out[0]!)).toEqual({ risu_mode: "child" });
  });
});

describe("risuModuleAsV2: the module, field by field", () => {
  test("a flat JSON module: name, description, entries; the rest in extensions.risuai", () => {
    const rec = new Recorder();
    const book = risuModuleAsV2(jsonOf("harbour-rules.json"), rec, "harbour-rules.json");
    expect(book).toMatchObject({ name: "Harbour rules", description: "House rules for scenes in the harbour." });
    expect((book.entries as JsonObject[]).map((e) => e.comment)).toEqual(["Toll house"]);
    expect(book.extensions).toEqual({ risuai: {
      type: "risuModule", id: "0b9c2f9e-5b0a-4c39-9a51-7f4c1d2e3a10",
      regex: [{ comment: "Quiet asides", in: "\\(\\((.+?)\\)\\)", out: "<i>$1</i>", type: "editdisplay", ableFlag: false }],
      trigger: [], lowLevelAccess: false, hideIcon: true, assets: [["harbour-map.png", "", "png"]],
    } });
    expect(rec.changes.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data", "Read as a RisuAI module"],
      ["info", "/data/extensions/risuai", "The module's id, regex, trigger, lowLevelAccess, hideIcon are kept in extensions.risuai; ccedit doesn't use them."],
    ]);
  });
  test("a .risum: its asset files kept as data URIs, with their count and size", () => {
    const { doc, report } = liftFile(bytesOf("tidewatch.risum"), "tidewatch.risum");
    const risuai = (((doc.data as JsonObject).extensions as JsonObject).risuai) as JsonObject;
    expect(risuai.assets).toEqual([
      ["lamp.png", `data:image/png;base64,${LAMP.toBase64()}`, "png"],
      ["bell.mp3", `data:audio/mpeg;base64,${BELL.toBase64()}`, "mp3"],
    ]);
    expect(Object.keys(risuai)).toEqual(["type", "id", "regex", "trigger", "cjs", "lowLevelAccess", "hideIcon", "namespace", "assets"]);
    const mine = report.changes.filter((c) => c.step === "risu-module");
    expect(mine.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data", "Read as a RisuAI module"],
      ["info", "/data/entries", "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder."],
      ["info", "/data/extensions/risuai", "The module's id, regex, trigger, cjs, lowLevelAccess, hideIcon, namespace are kept in extensions.risuai; ccedit doesn't use them."],
      ["info", "/data/extensions/risuai/assets", `2 asset files are kept in extensions.risuai.assets as data URIs (${LAMP.length + BELL.length} bytes in all).`],
    ]);
  });
  test("a module CHARX: toggles and mcp kept too", () => {
    const { doc } = liftFile(bytesOf("tidewatch.module.charx"), "tidewatch.module.charx");
    expect((doc.data as JsonObject).name).toBe("Tidewatch tides");
    expect(((doc.data as JsonObject).extensions as JsonObject).risuai).toEqual({ type: "risuModule", id: "c3b0e7f4-9a51-4f0a-b1d2-5e8c6a7d9f12", toggles: "", mcp: { url: "" } });
  });
  test("wrong types: name, description and lorebook kept as losses; a nameless module is named from the file", () => {
    const rec = new Recorder();
    const book = risuModuleAsV2({ type: "risuModule", module: { name: 3, description: false, lorebook: { a: 1 } }, extra: "x" }, rec, "dir/odd.risum");
    expect(book).toEqual({
      name: "odd", entries: [],
      extensions: { risuai: { type: "risuModule" }, ccedit: { original: { "/extra": "x", "/module/name": 3, "/module/description": false, "/module/lorebook": { a: 1 } } } },
    });
    expect(rec.changes.map((c) => [c.kind, c.path])).toEqual([
      ["mechanical", "/data"], ["loss", "/data"], ["loss", "/data/name"], ["loss", "/data/description"],
      ["mechanical", "/data/name"], ["loss", "/data/entries"],
    ]);
  });
});

describe("the lifted fixtures", () => {
  for (const name of ["saltmarsh-lore.json", "harbour-rules.json", "tidewatch.risum", "tidewatch.module.charx"]) {
    test(`${name}: a valid V4 lorebook whose first change names what it was read as`, () => {
      const { kind, doc, report } = liftFile(bytesOf(name), name);
      expect(kind).toBe("lorebook");
      expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0" });
      expect(report.form).toBe(name === "saltmarsh-lore.json" ? "risu-lorebook" : "risu-module");
      expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
      expect(report.changes[0]).toMatchObject({ kind: "mechanical", path: "/data", message: name === "saltmarsh-lore.json" ? "Read as a RisuAI lorebook" : "Read as a RisuAI module" });
      expect(report.changes.filter((c) => c.kind === "judgement")).toEqual([]);
    });
  }
  test("the lorebook: the existing steps take over (ids, @@end, second keys)", () => {
    const { doc, report } = liftJson(jsonOf("saltmarsh-lore.json"), { fileName: "saltmarsh-lore.json" });
    const entries = entriesOf(doc);
    // §13.4 step 2: a new id is the entry's place in the list (or the first free number above it).
    expect(entries.map((e) => e.id)).toEqual([0, "harbour", "lighthouse", 3, 4, 5]);
    expect(entries[2]!.content).toBe("@@additional_keys storm,gale\nThe lighthouse keeper is {{char}}'s aunt.");
    expect(entries[4]!.content).toBe("@@depth 0\nHigh tide is at noon.");
    expect(report.changes).toContainEqual(expect.objectContaining({ step: "lorebook.ids", path: "/data/entries/3/id", before: "lighthouse", after: 3,
      message: "An earlier entry has this id, so the entry was given a new one." }));
    expect(extOf(entries[3]!).risu_child_of).toBe("lighthouse");
  });
  test("a module's own type key is kept, not written over risuai.type", () => {
    const { doc, report } = liftJson({ type: "risuModule", module: { name: "M", type: "custom", lorebook: [] } });
    const risuai = ((doc.data as JsonObject).extensions as JsonObject).risuai as JsonObject;
    expect(risuai.type).toBe("risuModule");
    expect(keptOf(doc.data as JsonObject)).toEqual({ "/module/type": "custom" });
    expect(report.changes.some((c) => c.step === "risu-module" && c.kind === "loss" && c.message.includes("type"))).toBe(true);
  });
  test("a child entry sharing an earlier entry's id is renamed, and the rename is recorded", () => {
    const entry = (id: string, mode: string) => ({ key: "k", secondkey: "", comment: id === "a" && mode === "child" ? "Kid" : "Parent", content: "c", mode, insertorder: 1, alwaysActive: false, selective: false, id });
    const { doc, report } = liftJson({ type: "risu", ver: 1, data: [entry("a", "normal"), entry("a", "child")] });
    const ids = entriesOf(doc).map((e) => e.id);
    expect(ids[0]).toBe("a");
    expect(ids[1]).not.toBe(ids[0]);
    expect(extOf(entriesOf(doc)[1]!).risu_child_of).toBe("a");
    expect(report.changes.filter((c) => c.step === "lorebook.ids").length).toBeGreaterThan(0);
  });
  test("re-reading the output changes nothing but provenance", () => {
    const { doc } = liftFile(bytesOf("tidewatch.risum"), "tidewatch.risum");
    const again = liftJson(doc);
    expect(again.report.form).toBe("lorebook-v4");
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  });
});

describe("nothing lost (property)", () => {
  const value = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "road", "tower"), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
  const known = fc.record({
    key: fc.oneof(fc.string(), value),
    secondkey: fc.oneof(fc.string(), value),
    comment: fc.oneof(fc.string(), value),
    content: words,
    alwaysActive: fc.oneof(fc.boolean(), value),
    insertorder: fc.oneof(fc.integer(), value),
    selective: fc.oneof(fc.boolean(), value),
    useRegex: fc.oneof(fc.boolean(), value),
    mode: fc.oneof(fc.constantFrom("normal", "constant", "multiple", "child"), value),
    activationPercent: value,
    folder: value,
    id: fc.oneof(fc.string(), fc.integer()),
    loreCache: value,
    extentions: fc.oneof(fc.record({ risu_case_sensitive: fc.boolean(), x_own: value }, { requiredKeys: [] }), value),
  }, { requiredKeys: [] });
  const RESERVED = new Set(["key", "secondkey", "comment", "content", "alwaysActive", "insertorder", "selective", "useRegex", "mode",
    "activationPercent", "folder", "id", "loreCache", "extentions", "ccedit", "x_own"]);
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !RESERVED.has(k) && !k.startsWith("risu_")), value, { maxKeys: 3 });
  const isFolderKey = (v: unknown) => typeof v === "string" && (v.startsWith("\uf000folder:") || v.startsWith("folder:"));

  test("every key of a RisuAI entry reaches the V4 book, an extensions entry, or a recorded change", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc, report } = liftJson({ type: "risu", ver: 1, data: [raw] });
      const e = entriesOf(doc)[0]!;
      const ext = extOf(e);
      const kept = keptOf(e);
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      const folder = raw.mode === "folder" || isFolderKey(raw.key);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (Object.hasOwn(kept, `/${name}`) && deepEqual(kept[`/${name}`], v as Json)) return true;
          switch (name) {
            case "key": return deepEqual(e.keys, (v as string).split(",").map((s) => s.trim()).filter(Boolean));
            case "comment": return e.comment === v;
            case "content": return typeof e.content === "string" && e.content.endsWith(v as string);
            case "alwaysActive": return e.constant === (v === true || raw.mode === "constant");
            case "insertorder": return e.insertion_order === v;
            // §13.4 step 4 turns use_regex off when a key isn't /pattern/flags (a recorded change).
            case "useRegex": return e.use_regex === v || recorded("lorebook.use-regex");
            case "secondkey": case "selective": return recorded("lorebook.secondary-keys") || /@@additional_keys/.test(e.content as string);
            case "id": return e.id === v || recorded("lorebook.ids");
            case "loreCache": return recorded("risu-lorebook");
            case "mode": return deepEqual(ext.risu_mode, v as Json);
            case "activationPercent": return deepEqual(ext.risu_activationPercent, v as Json);
            case "folder": return folder ? deepEqual(kept["/folder"], v as Json) || deepEqual(ext.risu_folder, v as Json) : deepEqual(ext.risu_folder, v as Json);
            case "extentions": return Object.entries(v as JsonObject).every(([x, y]) => deepEqual(ext[x], y) || deepEqual(kept[`/extentions/${x}`], y));
            default: return Object.hasOwn(ext, name) && deepEqual(ext[name], v as Json);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });

  test("every key of a module reaches the book, extensions.risuai or a recorded loss", () => {
    const moduleKeys = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => k !== "type" && k !== "module"), value, { maxKeys: 5 });
    fc.assert(fc.property(moduleKeys, fc.boolean(), (m, wrapped) => {
      const module: JsonObject = {};
      for (const [name, v] of Object.entries(m)) Object.defineProperty(module, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc } = liftJson(wrapped ? { type: "risuModule", module } : { type: "risuModule", ...module });
      const data = doc.data as JsonObject;
      const risuai = (data.extensions as JsonObject).risuai as JsonObject;
      const kept = keptOf(data);
      const at = (k: string) => (wrapped ? `/module/${k.replaceAll("~", "~0").replaceAll("/", "~1")}` : `/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`);
      for (const [name, v] of Object.entries(module)) {
        const reached = name === "name" || name === "description" ? data[name] === v || deepEqual(kept[at(name)], v)
          : name === "lorebook" ? Array.isArray(v) || deepEqual(kept[at(name)], v)
          : Object.hasOwn(risuai, name) && deepEqual(risuai[name], v);
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });
});
