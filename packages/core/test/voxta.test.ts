import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { strToU8, unzipSync, zipSync } from "fflate";
import { isVoxtaPackage, refuseVoxtaName, setVoxtaContext, voxtaContext, voxtaItems } from "../src/container/voxpkg.ts";
import { unpack, unpackItems } from "../src/container/unpack.ts";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { liftJson } from "../src/lift/lift.ts";
import { unixSeconds, voxtaBookAsV3, voxtaCharacterAsV3 } from "../src/lift/voxta.ts";
import { detect } from "../src/detect.ts";
import { Recorder } from "../src/recorder.ts";
import { languageTag } from "../src/text.ts";
import { ReadError } from "../src/errors.ts";
import { validate } from "../src/validate/index.ts";
import { writeV4 } from "../src/write/write.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { makePng, cardChunk } from "./helpers/png.ts";
import {
  COLLECTION, JPEG, MIRA, MIRA_BOOK, SCENARIO, SHARED, TOMAS, miraJson, packageJson, sharedBook, voxtaFixtures,
} from "./helpers/voxta-fixtures.ts";

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/voxta/${name}`, import.meta.url)));
const PACKAGE = "harbour.voxpkg";
const EXPORT = "harbour-export.zip";
const membersOf = (bytes: Uint8Array) => new Map(Object.entries(unzipSync(bytes)));
const zip = (files: Record<string, unknown>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v instanceof Uint8Array ? v : strToU8(JSON.stringify(v))])));
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const voxtaOf = (holder: JsonObject) => (holder.extensions as JsonObject).voxta as JsonObject;
const codeOf = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? `${e.code}: ${e.message}` : String(e);
  }
  return "none";
};
const items = (name: string) => liftFileItems(fixture(name), name);

describe("the fixtures", () => {
  test("are what the generator makes (members, in order, byte for byte)", () => {
    for (const [name, bytes] of Object.entries(voxtaFixtures())) {
      const made = unzipSync(bytes);
      const committed = unzipSync(fixture(name));
      expect(Object.keys(committed)).toEqual(Object.keys(made));
      for (const [path, data] of Object.entries(made)) expect(committed[path], path).toEqual(data);
    }
  });
  test("the export is the package without package.json", () => {
    expect([...membersOf(fixture(EXPORT)).keys()]).toEqual([...membersOf(fixture(PACKAGE)).keys()].filter((p) => p !== "package.json"));
  });
});

describe("detection", () => {
  test("a package and the loose export are Voxta packages", () => {
    expect(isVoxtaPackage(membersOf(fixture(PACKAGE)))).toBe(true);
    expect(isVoxtaPackage(membersOf(fixture(EXPORT)))).toBe(true);
  });
  test("a root package.json of $type package is enough; another $type, books alone or broken JSON are not", () => {
    expect(isVoxtaPackage(membersOf(zip({ "package.json": { $type: "package" }, [`Books/${SHARED}/book.json`]: sharedBook })))).toBe(true);
    expect(isVoxtaPackage(membersOf(zip({ "package.json": { $type: "other" } })))).toBe(false);
    expect(isVoxtaPackage(membersOf(zip({ [`Books/${SHARED}/book.json`]: sharedBook })))).toBe(false);
    expect(isVoxtaPackage(new Map([["package.json", strToU8("{nope")]]))).toBe(false);
  });
  test("a CHARX is never a package, even with a Characters folder", () => {
    expect(isVoxtaPackage(membersOf(zip({ "card.json": { spec: "chara_card_v3", data: {} }, [`Characters/${MIRA}/character.json`]: miraJson })))).toBe(false);
    expect(isVoxtaPackage(membersOf(zip({ "card_v4.json": { spec: "chara_card_v4", data: {} }, [`Characters/${MIRA}/character.json`]: miraJson })))).toBe(false);
  });
  test("an ordinary zip reads as before: no card", () => {
    const bytes = zip({ "notes.txt": strToU8("hello"), "Characters/readme.md": strToU8("not a character") });
    expect(codeOf(() => unpackItems(bytes))).toBe(codeOf(() => unpack(bytes)));
    expect(codeOf(() => liftFile(bytes, "a.zip"))).toMatch(/^no-card/);
  });
  test("CHARX, PNG and JSON cards are single items, read exactly as unpack reads them", () => {
    const charx = zip({ "card.json": { spec: "chara_card_v3", spec_version: "3.0", data: { name: "C" } }, "assets/x.png": makePng() });
    const png = makePng([cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "P" } })]);
    const json = strToU8(JSON.stringify({ spec: "chara_card_v2", data: { name: "J" } }));
    for (const bytes of [charx, png, json]) {
      const got = unpackItems(bytes);
      expect(got).toHaveLength(1);
      expect(got[0]).toEqual({ ...unpack(bytes), item: null });
    }
    expect(liftFileItems(charx, "c.charx")).toEqual([{ ...liftFile(charx, "c.charx"), item: null }]);
  });
  test("character.json and book.json detect as the Voxta forms", () => {
    expect(detect(miraJson)).toEqual({ kind: "card", form: "voxta-character", specVersion: null });
    expect(detect(sharedBook)).toEqual({ kind: "lorebook", form: "voxta-book", specVersion: null });
  });
});

describe("items", () => {
  test("package: the entry character first, then the other characters, then the books, labelled by Name", () => {
    expect(items(PACKAGE).map((i) => i.item)).toEqual([
      { id: MIRA, label: "Mira" }, { id: TOMAS, label: "Tomas" }, { id: SHARED, label: "Saltmarsh" }, { id: MIRA_BOOK, label: "Mira's memories" },
    ]);
    expect(items(PACKAGE).map((i) => [i.kind, i.report.form])).toEqual([
      ["card", "voxta-character"], ["card", "voxta-character"], ["lorebook", "voxta-book"], ["lorebook", "voxta-book"],
    ]);
  });
  test("loose export: no package.json, so archive order; the first character holds the scenarios", () => {
    const got = items(EXPORT);
    expect(got.map((i) => i.item!.label)).toEqual(["Tomas", "Mira", "Saltmarsh", "Mira's memories"]);
    expect(Object.keys(voxtaOf(dataOf(got[0]!.doc)))).toEqual(expect.arrayContaining(["scenarios", "collections"]));
    expect(voxtaOf(dataOf(got[1]!.doc))).not.toHaveProperty("scenarios");
    expect(got.every((i) => !("package" in voxtaOf(dataOf(i.doc))))).toBe(true);
  });
  test("voxtaItems: what each item carries", () => {
    const [mira, tomas, shared, own] = voxtaItems(membersOf(fixture(PACKAGE)));
    const extra = voxtaContext(mira!.json);
    expect(mira!.path).toBe(`Characters/${MIRA}/character.json`);
    expect(extra.package).toEqual(packageJson);
    expect((extra.books as JsonObject[]).map((b) => b.Id)).toEqual([MIRA_BOOK, SHARED]);
    expect((extra.scenarios as JsonObject[]).map((s) => s.Id)).toEqual([SCENARIO]);
    expect((extra.collections as JsonObject[]).map((s) => s.Id)).toEqual([COLLECTION]);
    expect(mira!.binaries.image).toEqual(makePng());
    expect([...mira!.binaries.assets.keys()]).toEqual([
      "embeded://Assets/Avatars/Default/smile.png", "embeded://Assets/VoiceSamples/mira.wav",
      "embeded://Assets/VoiceSamples/mira.wav.ref_text.txt", "embeded://Assets/Misc/old_map.webp",
      `embeded://Scenarios/${SCENARIO}/thumbnail.png`,
    ]);
    expect(tomas!.json).not.toHaveProperty("$ccedit_voxta");
    expect(voxtaContext(tomas!.json)).toEqual({
      books: [sharedBook], bookIds: [SHARED], package: packageJson,
      assets: [{ type: "icon", uri: "embeded://thumbnail.jpg", name: "main", ext: "jpg" }],
    });
    expect(tomas!.binaries).toEqual({ assets: new Map(Object.entries({ "embeded://thumbnail.jpg": JPEG })) });
    expect(shared!.json).toEqual(sharedBook);
    expect(voxtaContext(shared!.json)).toEqual({ package: packageJson });
    expect(own!.path).toBe(`MemoryBooks/${MIRA_BOOK}/book.json`);
  });
  test("a GUID used twice gets #2; a missing Id falls back to the folder; no Name labels by id", () => {
    const got = voxtaItems(membersOf(zip({
      "Characters/a/character.json": { $type: "character", Id: "same", Name: "One" },
      "Characters/b/character.json": { $type: "character", Id: "same", Name: "Two" },
      "Characters/c/character.json": { $type: "character" },
    })));
    expect(got.map((i) => i.item)).toEqual([{ id: "same", label: "One" }, { id: "same#2", label: "Two" }, { id: "c", label: "c" }]);
  });
  test("a book-only package: the books are the items, the first holds the scenarios and stray files", () => {
    const got = voxtaItems(membersOf(zip({
      "package.json": { $type: "package", Name: "Books" },
      [`Books/${SHARED}/book.json`]: sharedBook,
      [`Scenarios/${SCENARIO}/scenario.json`]: { $type: "scenario", Id: SCENARIO },
      [`Scenarios/${SCENARIO}/thumbnail.png`]: makePng(),
    })));
    expect(got).toHaveLength(1);
    expect(voxtaContext(got[0]!.json)).toMatchObject({ scenarios: [{ Id: SCENARIO }], collections: [] });
    const { report } = liftJson(got[0]!.json);
    expect(report.changes.find((c) => c.step === "voxta-book" && /other files/.test(c.message))).toMatchObject({ kind: "info" });
  });
});

describe("character → V4 card", () => {
  const [mira, tomas] = items(PACKAGE);
  test("field by field", () => {
    const data = dataOf(mira!.doc);
    expect(data).toMatchObject({
      name: "Mira", nickname: "Mira of the toll house", character_version: "1.2",
      creation_date: 1740823200, modification_date: 1743575415, creator: "Fixture Maker",
      creator_notes: "Hand-built from the public field list.", tags: ["harbour", "toll"], language: "en-US",
      appearance: "Grey cloak, salt-stained boots. {{char}} wears a brass key.",
      personality: "Patient, with a dry humour.",
      description: "{{char}} keeps the toll house on the causeway and knows every boat. {{user}} is a traveller.",
      mes_example: "{{user}}: Toll?\n{{char}}: Two coppers.",
      scenario: "High tide; {{user}} waits at the toll house.",
      first_mes: "{{char}} looks up. \"Tide's in.\"",
      alternate_greetings: ["\"Two coppers, {{user}}.\"", "{{ if user_name }}Welcome back.{{ else }}Who goes there?{{ end }}"],
      system_prompt: "You are {{char}}.", post_history_instructions: "Stay in character.",
    });
    expect(data.rating).toBeUndefined();
    expect(validate(mira!.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  });
  test("extensions.voxta keeps every other field, the package, the scenarios and the collections", () => {
    const voxta = voxtaOf(dataOf(mira!.doc));
    const mapped = ["Name", "Label", "Profile", "Description", "Personality", "Scenario", "FirstMessage", "AlternativeFirstMessages",
      "MessageExamples", "SystemPrompt", "PostHistoryInstructions", "CreatorNotes", "Creator", "Tags", "Version", "DateCreated",
      "DateModified", "Culture"];
    const rest = Object.fromEntries(Object.entries(miraJson).filter(([k]) => !mapped.includes(k)));
    expect(voxta).toEqual({
      ...rest, package: packageJson,
      scenarios: [JSON.parse(new TextDecoder().decode(membersOf(fixture(PACKAGE)).get(`Scenarios/${SCENARIO}/scenario.json`)!))],
      collections: [JSON.parse(new TextDecoder().decode(membersOf(fixture(PACKAGE)).get(`Collections/${COLLECTION}/collection.json`)!))],
    });
    expect(voxta.Instructions).toBe("Greet {{ user }} by name."); // kept as Voxta wrote it
  });
  test("a Culture that isn't a language tag stays in extensions.voxta, with an info change", () => {
    const data = dataOf(tomas!.doc);
    expect(data.language).toBeUndefined();
    expect(voxtaOf(data).Culture).toBe("harbour speak");
    expect(tomas!.report.changes.find((c) => c.path === "/data/extensions/voxta/Culture")).toMatchObject({ kind: "info" });
  });
  test("$ccedit_voxta never reaches the output", () => {
    for (const item of items(PACKAGE)) expect(JSON.stringify(item.doc)).not.toContain("$ccedit_voxta");
  });
  test("the input is not changed", () => {
    const [first] = voxtaItems(membersOf(fixture(PACKAGE)));
    const copy = structuredClone(first!.json);
    liftJson(first!.json);
    expect(first!.json).toEqual(copy);
  });
});

describe("macros", () => {
  test("{{ char }} and {{ user }}, spaced and in any case, become {{char}} and {{user}}: one mechanical change per text", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", Profile: "{{ CHAR }} and {{user }} and {{  User}}", Scenario: "plain" });
    expect(dataOf(doc).description).toBe("{{char}} and {{user}} and {{user}}");
    const changes = report.changes.filter((c) => c.step === "voxta-character" && c.kind === "mechanical" && c.path !== "/data");
    expect(changes).toEqual([expect.objectContaining({ path: "/data/description", before: "{{ CHAR }} and {{user }} and {{  User}}", after: "{{char}} and {{user}} and {{user}}" })]);
  });
  test("other Scriban expressions are left as they are; one info change lists the texts holding them", () => {
    const [mira] = items(PACKAGE);
    const info = mira!.report.changes.filter((c) => c.step === "voxta-character" && c.kind === "info" && /Scriban/.test(c.message));
    expect(info).toHaveLength(1);
    expect(info[0]!.after).toEqual(["/data/alternate_greetings"]);
    const { report } = liftJson({ $type: "book", Id: "b", Name: "B", Items: [{ Text: "{% for x in y %}{{ x }}{% end %}" }, { Text: "{{ char }} only" }] });
    expect(report.changes.find((c) => /Scriban/.test(c.message))?.after).toEqual(["/data/entries/0/content"]);
  });
});

describe("books", () => {
  const [mira, tomas, shared] = items(PACKAGE);
  test("a character's linked books, merged in MemoryBooks order, with an info change", () => {
    const book = dataOf(mira!.doc).character_book as JsonObject;
    expect(book.name).toBe("Mira's memories + Saltmarsh");
    const entries = book.entries as JsonObject[];
    expect(entries.map((e) => [e.content, e.keys, e.enabled, e.insertion_order, voxtaOf(e).book])).toEqual([
      ["{{char}} lost the old key once.", ["key"], true, 1, MIRA_BOOK],
      ["The causeway floods at high tide; {{user}} must wait.", ["causeway", "road"], true, 2, SHARED],
      ["The harbour silts up every spring.", ["harbour"], true, 3, SHARED],
      ["Nobody admits to knowing the smugglers.", ["smugglers"], false, 2, SHARED],
    ]);
    expect((voxtaOf(book).books as JsonObject[]).map((b) => b.Name)).toEqual(["Mira's memories", "Saltmarsh"]);
    expect(mira!.report.changes.find((c) => c.path === "/data/character_book" && c.kind === "info")!.message).toMatch(/2 memory books .* merged/);
  });
  test("one linked book: its name and description, no merge change", () => {
    const book = dataOf(tomas!.doc).character_book as JsonObject;
    expect([book.name, book.description, (book.entries as JsonObject[]).length]).toEqual(["Saltmarsh", "The town and its tides.", 3]);
    expect(tomas!.report.changes.some((c) => c.path === "/data/character_book" && c.kind === "info")).toBe(false);
  });
  test("a book as its own lorebook item: entry by entry", () => {
    const data = dataOf(shared!.doc);
    expect([data.name, data.description]).toEqual(["Saltmarsh", "The town and its tides."]);
    const entries = data.entries as JsonObject[];
    expect(entries[2]).toMatchObject({ keys: ["smugglers"], content: "Nobody admits to knowing the smugglers.", enabled: false, insertion_order: 1 });
    expect(voxtaOf(entries[2]!)).toEqual({ Id: "item-3", CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T11:00:00Z", DeletedAt: "2025-03-01T11:00:00Z", weight: 2 });
    const { Items: _items, Name: _name, Description: _description, ...rest } = sharedBook;
    expect(voxtaOf(data)).toEqual({ ...rest, package: packageJson });
    expect(validate(shared!.doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
  });
  test("weight rank: the lowest weight 1, equal weights equal, no weight 0", () => {
    const { doc } = liftJson({ $type: "book", Id: "b", Items: [{ Weight: 10 }, { Weight: -1 }, {}, { Weight: 10 }, { Weight: 0.5 }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.insertion_order)).toEqual([3, 1, 0, 3, 2]);
  });
  test("a linked book missing from the package is noted; its id stays in MemoryBooks", () => {
    const { report, doc } = liftJson({ $type: "character", Id: "x", Name: "X", MemoryBooks: ["gone"] });
    expect(report.changes.find((c) => c.path === "/data/character_book")).toMatchObject({ kind: "info" });
    expect(dataOf(doc).character_book).toBeUndefined();
    expect(voxtaOf(dataOf(doc)).MemoryBooks).toEqual(["gone"]);
  });
  test("a book linked by no character is still its own item", () => {
    const got = liftFileItems(zip({ [`Characters/${TOMAS}/character.json`]: { $type: "character", Id: TOMAS, Name: "T" }, [`Books/${SHARED}/book.json`]: sharedBook }), "p.zip");
    expect(got.map((i) => [i.item!.label, i.kind])).toEqual([["T", "card"], ["Saltmarsh", "lorebook"]]);
    expect(dataOf(got[0]!.doc).character_book).toBeUndefined();
  });
});

describe("pictures and files", () => {
  const [mira, tomas] = items(PACKAGE);
  test("a PNG thumbnail is the card picture and the main icon (ccdefault:); Assets/** are embedded assets", () => {
    expect(mira!.binaries.image).toEqual(makePng());
    expect(dataOf(mira!.doc).assets).toEqual([
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "other", uri: "embeded://Assets/Avatars/Default/smile.png", name: "Assets/Avatars/Default/smile.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/VoiceSamples/mira.wav", name: "Assets/VoiceSamples/mira.wav", ext: "wav" },
      { type: "other", uri: "embeded://Assets/VoiceSamples/mira.wav.ref_text.txt", name: "Assets/VoiceSamples/mira.wav.ref_text.txt", ext: "txt" },
      { type: "other", uri: "embeded://Assets/Misc/old_map.webp", name: "Assets/Misc/old map.webp", ext: "webp" },
      { type: "other", uri: `embeded://Scenarios/${SCENARIO}/thumbnail.png`, name: `Scenarios/${SCENARIO}/thumbnail.png`, ext: "png" },
    ]);
  });
  test("a JPEG thumbnail is the icon asset embeded://thumbnail.jpg; there is no card picture", () => {
    expect(tomas!.binaries.image).toBeUndefined();
    expect(dataOf(tomas!.doc).assets).toEqual([{ type: "icon", uri: "embeded://thumbnail.jpg", name: "main", ext: "jpg" }]);
  });
  test("CHARX export carries every file; JSON export inlines the assets", () => {
    const charx = unzipSync(writeV4(mira!.doc, mira!.binaries, "charx").bytes);
    expect(Object.keys(charx).sort()).toEqual([
      "Assets/Avatars/Default/smile.png", "Assets/Misc/old_map.webp", "Assets/VoiceSamples/mira.wav",
      "Assets/VoiceSamples/mira.wav.ref_text.txt", `Scenarios/${SCENARIO}/thumbnail.png`, "assets/icon/images/main.png", "card_v4.json",
    ]);
    const json = writeV4(tomas!.doc, tomas!.binaries, "json");
    expect(((json.doc.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe(`data:image/jpeg;base64,${JPEG.toBase64()}`);
    expect(writeV4(mira!.doc, mira!.binaries, "png").bytes.length).toBeGreaterThan(0);
  });
  test("an unsafe member path is made safe for the archive; the asset's name keeps it", () => {
    const [got] = voxtaItems(membersOf(zip({
      "Characters/c/character.json": { $type: "character", Id: "c", Name: "C" },
      "Characters/c/Assets/../../evil.png": makePng(),
      "Characters/c/Assets/a b.png": makePng(),
      "Characters/c/Assets/a_b.png": makePng(),
    })));
    expect(voxtaContext(got!.json).assets).toEqual([
      { type: "other", uri: "embeded://Assets/evil.png", name: "Assets/../../evil.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/a_b.png", name: "Assets/a b.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/a_b-2.png", name: "Assets/a_b.png", ext: "png" },
    ]);
  });
  test("names that come out the same are numbered from the name, one change each, and the work is checked", () => {
    const clash = (n: number) => Array.from({ length: n }, (_, i) => `Characters/c/Assets/a${String.fromCharCode(0x100 + i)}b.png`);
    const files = (names: string[]) => Object.fromEntries([["Characters/c/character.json", { $type: "character", Id: "c", Name: "C" }], ...names.map((n) => [n, makePng()])]);
    const [few] = voxtaItems(membersOf(zip(files(clash(4)))));
    expect((voxtaContext(few!.json).assets as JsonObject[]).map((a) => a.uri)).toEqual([
      "embeded://Assets/a_b.png", "embeded://Assets/a_b-2.png", "embeded://Assets/a_b-3.png", "embeded://Assets/a_b-4.png",
    ]);
    const renames = liftJson(few!.json).report.changes.filter((c) => c.step === "voxta-character" && /already came out/.test(c.message));
    expect(renames.map((c) => [c.path, c.before, c.after])).toEqual([
      ["/data/assets/1/uri", "embeded://Assets/a_b.png", "embeded://Assets/a_b-2.png"],
      ["/data/assets/2/uri", "embeded://Assets/a_b.png", "embeded://Assets/a_b-3.png"],
      ["/data/assets/3/uri", "embeded://Assets/a_b.png", "embeded://Assets/a_b-4.png"],
    ]);
    // The timing of this work is final-wave.test.ts's (a generous bound); here only the work is checked.
    const [many] = voxtaItems(membersOf(zip(files(clash(1_000)))));
    expect([...many!.binaries.assets.keys()]).toHaveLength(1_000);
  });
  test("a thumbnail with PNG's name but not its bytes is an icon file, not the picture", () => {
    const [got] = voxtaItems(membersOf(zip({ "Characters/c/character.json": { $type: "character", Id: "c" }, "Characters/c/thumbnail.png": JPEG })));
    expect(got!.binaries).toEqual({ assets: new Map(Object.entries({ "embeded://thumbnail.png": JPEG })) });
  });
});

describe("change records", () => {
  test("one mechanical change naming what each item was read as, first", () => {
    const got = items(PACKAGE);
    expect(got.map((i) => [i.report.changes[0]!.step, i.report.changes[0]!.kind, i.report.changes[0]!.message])).toEqual([
      ["voxta-character", "mechanical", "Read as a Voxta character"],
      ["voxta-character", "mechanical", "Read as a Voxta character"],
      ["voxta-book", "mechanical", "Read as a Voxta memory book"],
      ["voxta-book", "mechanical", "Read as a Voxta memory book"],
    ]);
  });
  test("ExplicitContent: true is an info change only; the rating is never set", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", ExplicitContent: true });
    expect(dataOf(doc).rating).toBeUndefined();
    expect(voxtaOf(dataOf(doc)).ExplicitContent).toBe(true);
    expect(report.changes.filter((c) => c.path === "/data/rating")).toEqual([expect.objectContaining({ kind: "info", step: "voxta-character" })]);
    expect(liftJson({ $type: "character", Id: "x", ExplicitContent: false }).report.changes.some((c) => c.path === "/data/rating")).toBe(false);
  });
  test("the package's scenarios and collections: one info change", () => {
    const [mira] = items(PACKAGE);
    expect(mira!.report.changes.filter((c) => c.path === "/data/extensions/voxta")).toEqual([
      expect.objectContaining({ kind: "info", message: "The package's 1 scenario and 1 collection have no card equivalent; they are kept in extensions.voxta." }),
    ]);
  });
});

describe("wrong types and nulls (main §11)", () => {
  test("a wrong-typed field is read as absent, a loss, kept under extensions.ccedit.original by its source pointer", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", Profile: 7, Tags: ["a", 1], DateCreated: "yesterday", Label: null });
    const data = dataOf(doc);
    expect([data.description, data.tags, data.creation_date, data.nickname]).toEqual(["", [], undefined, undefined]);
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Profile": 7, "/Tags": ["a", 1], "/DateCreated": "yesterday" });
    expect(report.changes.filter((c) => c.step === "voxta-character" && c.kind === "loss").map((c) => c.path)).toEqual(["/data/description", "/data/tags", "/data/creation_date"]);
    expect(report.changes.find((c) => c.step === "voxta-character" && /Null fields/.test(c.message))!.message).toBe("Null fields were read as absent: Label.");
  });
  test("an item's wrong-typed field is kept on the entry; Items that aren't a list are kept on the book", () => {
    const { doc, report } = liftJson({ $type: "book", Id: "b", Items: [{ Keywords: "a,b", Text: 3, Weight: "high", Deleted: "no" }] });
    const e = (dataOf(doc).entries as JsonObject[])[0]!;
    expect(((e.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Keywords": "a,b", "/Text": 3, "/Weight": "high", "/Deleted": "no" });
    expect(report.changes.filter((c) => c.step === "voxta-book" && c.kind === "loss")).toHaveLength(4);
    const book = liftJson({ $type: "book", Id: "b", Items: "none" });
    expect(((dataOf(book.doc).extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Items": "none" });
  });
  test("an item that isn't an object is left out by the book step and kept", () => {
    const { doc } = liftJson({ $type: "book", Id: "b", Items: ["junk", { Text: "kept" }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.content)).toEqual(["kept"]);
    expect(((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/entries/0": "junk" });
  });
  test("a key that clashes with what ccedit keeps in extensions.voxta is kept as a loss", () => {
    const [first] = voxtaItems(membersOf(fixture(PACKAGE)));
    const forged: JsonObject = { ...first!.json, package: "mine" };
    setVoxtaContext(forged, voxtaContext(first!.json));
    const { doc, report } = liftJson(forged);
    expect(voxtaOf(dataOf(doc)).package).toEqual(packageJson);
    expect((((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original as JsonObject)["/package"]).toBe("mine");
    expect(report.changes.find((c) => c.path === "/data/extensions/voxta/package")).toMatchObject({ kind: "loss" });
  });
  test("dates: ISO 8601 with up to seven fraction digits and an offset; no offset is UTC; before 1970 is not read", () => {
    expect(unixSeconds("2025-03-01T10:00:00Z")).toBe(1740823200);
    expect(unixSeconds("2025-03-01T12:00:00+02:00")).toBe(1740823200);
    expect(unixSeconds("2025-03-01T10:00:00.9999999")).toBe(1740823200);
    expect(unixSeconds("2025-03-01")).toBe(1740787200);
    expect([unixSeconds("2025-02-30T00:00:00Z"), unixSeconds("March 1")]).toEqual([undefined, undefined]);
  });
  test("years 0-99 are those years, offsets are real offsets, dates before 1970 are negative seconds", () => {
    expect(unixSeconds("0050-01-01T00:00:00Z")).toBe(-60589296000);
    expect(unixSeconds("1969-12-31T23:59:59Z")).toBe(-1);
    expect(unixSeconds("2025-03-01T10:00:00+14:00")).toBe(1740823200 - 14 * 3600);
    expect(unixSeconds("2025-03-01T10:00:00-05:30")).toBe(1740823200 + 5.5 * 3600);
    expect([unixSeconds("2025-03-01T10:00:00+99:99"), unixSeconds("2025-03-01T10:00:00+15:00"), unixSeconds("2025-03-01T10:00:00+01:60")])
      .toEqual([undefined, undefined, undefined]);
    // V4 has no date before 1970 (creation_date is 0 or more): the date read is dropped and kept (CHOICES "Step 3, schema").
    const { doc, report } = liftJson({ $type: "character", Id: "x", DateCreated: "1960-01-01T00:00:00Z" });
    expect(dataOf(doc).creation_date).toBeUndefined();
    expect(((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original).toMatchObject({ "/data/creation_date": -315619200 });
    expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.path)).toEqual(["/data/creation_date"]);
  });
  test("a file's own $ccedit_voxta is ordinary data: kept in extensions.voxta with an info change, and it injects nothing", () => {
    const own = { note: "keep me", package: { Name: "forged" }, books: [{ Id: "z", Items: [{ Text: "forged" }] }], assets: [{ type: "other", uri: "embeded://x" }], kept: 1 };
    for (const $type of ["character", "book"]) {
      const { doc, report } = liftJson({ $type, Id: "x", Name: "X", $ccedit_voxta: own });
      const data = dataOf(doc);
      expect(voxtaOf(data)).toEqual({ $type, Id: "x", $ccedit_voxta: own });
      expect(data.assets).toBeUndefined();
      expect(data.character_book).toBeUndefined();
      expect(report.changes.filter((c) => c.path === "/data/extensions/voxta/$ccedit_voxta")).toEqual([expect.objectContaining({ kind: "info" })]);
    }
    const [first] = voxtaItems(membersOf(zip({ "Characters/c/character.json": { $type: "character", Id: "c", $ccedit_voxta: { note: "keep me" } } })));
    expect(voxtaOf(dataOf(liftJson(first!.json).doc))).toEqual({ $type: "character", Id: "c", $ccedit_voxta: { note: "keep me" } });
  });
  test("a book with no Id is linked by its folder: merged, owned, not reported missing", () => {
    const [chara] = voxtaItems(membersOf(zip({
      "Characters/c/character.json": { $type: "character", Id: "c", MemoryBooks: ["folder1"] },
      "Books/folder1/book.json": { $type: "book", Name: "B", Items: [{ Text: "t" }] },
    })));
    const { doc, report } = liftJson(chara!.json);
    const entries = (dataOf(doc).character_book as JsonObject).entries as JsonObject[];
    expect(voxtaOf(entries[0]!).book).toBe("folder1");
    expect(report.changes.some((c) => c.path === "/data/character_book" && /isn't hold|doesn't hold/.test(c.message))).toBe(false);
  });
});

describe("nothing lost (property)", () => {
  const value: fc.Arbitrary<Json> = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "{{ char }}", "{{ user }}", "road"), { maxLength: 4 }).map((w) => w.join(" "));
  const texts = ["Name", "Label", "Profile", "Description", "Personality", "Scenario", "FirstMessage", "MessageExamples", "SystemPrompt",
    "PostHistoryInstructions", "CreatorNotes", "Creator", "Version"];
  const FIELD: Record<string, string> = {
    Name: "name", Label: "nickname", Profile: "description", Description: "appearance", Personality: "personality", Scenario: "scenario",
    FirstMessage: "first_mes", MessageExamples: "mes_example", SystemPrompt: "system_prompt", PostHistoryInstructions: "post_history_instructions",
    CreatorNotes: "creator_notes", Creator: "creator", Version: "character_version", Tags: "tags", AlternativeFirstMessages: "alternate_greetings",
  };
  const known = fc.record({
    ...Object.fromEntries(texts.map((k) => [k, fc.oneof(words, value)])),
    Tags: fc.array(fc.constantFrom("a", "b"), { maxLength: 2 }),
    AlternativeFirstMessages: fc.array(words, { maxLength: 2 }),
    DateCreated: fc.oneof(fc.constant("2025-03-01T10:00:00Z"), value),
    Culture: fc.oneof(fc.constantFrom("en-US", "fr", "not a tag"), value),
    ExplicitContent: fc.boolean(),
  }, { requiredKeys: [] });
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !Object.hasOwn(FIELD, k) && !["DateCreated", "Culture", "$ccedit_voxta", "MemoryBooks"].includes(k)), value, { maxKeys: 3 });
  const macro = (s: string) => s.replace(/\{\{ (char|user) \}\}/g, "{{$1}}");

  test("every key of a character reaches its field, extensions.voxta or extensions.ccedit.original", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { $type: "character", ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const data = dataOf(liftJson(raw).doc);
      const voxta = voxtaOf(data);
      const kept = (((data.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (v === null && (Object.hasOwn(FIELD, name) || name === "DateCreated")) return true; // read as absent, recorded
          if (Object.hasOwn(FIELD, name)) {
            const got = data[FIELD[name]!];
            const list = name === "Tags" || name === "AlternativeFirstMessages";
            // Voxta's templates get their macros rewritten; names, notes and versions are left as they are.
            const shown = (x: string) => (["Name", "Label", "CreatorNotes", "Creator", "Version"].includes(name) ? x : macro(x));
            if (!list && typeof v === "string") return got === shown(v);
            if (list && Array.isArray(v) && v.every((x) => typeof x === "string")) return deepEqual(got, v.map((x) => shown(x as string)));
            return deepEqual(kept[`/${name}`], v);
          }
          if (name === "DateCreated") return typeof v === "string" && v.startsWith("2025") ? data.creation_date === 1740823200 : deepEqual(kept["/DateCreated"], v);
          if (name === "Culture" && typeof v === "string" && languageTag(v)) return data.language === languageTag(v);
          return Object.hasOwn(voxta, name) && deepEqual(voxta[name], v);
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });

  const item = fc.record({
    Id: fc.string(),
    Keywords: fc.oneof(fc.array(fc.constantFrom("tide", "salt"), { maxLength: 2 }), value),
    Text: fc.oneof(words, value),
    Weight: fc.oneof(fc.integer({ min: -5, max: 5 }), value),
    Deleted: fc.oneof(fc.boolean(), value),
    CreatedAt: value, LastUpdated: value, DeletedAt: value,
  }, { requiredKeys: [] });
  const itemUnknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !["Keywords", "Text", "Weight", "Deleted", "weight"].includes(k)), value, { maxKeys: 3 });

  test.each([[" "], ["\n\t"], ["  \n  "], [" a "]])("a memory book item's Text %j keeps its whitespace as the entry's content", (text) => {
    const e = (dataOf(liftJson({ $type: "book", Id: "b", Items: [{ Text: text }] }).doc).entries as JsonObject[])[0]!;
    expect(e.content).toBe(text);
  });
  test("every key of a memory book item reaches its entry field, extensions.voxta or extensions.ccedit.original", () => {
    fc.assert(fc.property(item, itemUnknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const e = (dataOf(liftJson({ $type: "book", Id: "b", Items: [raw] }).doc).entries as JsonObject[])[0]!;
      const voxta = voxtaOf(e);
      const kept = (((e.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (v === null && ["Keywords", "Text", "Weight", "Deleted"].includes(name)) return true;
          switch (name) {
            case "Keywords": return Array.isArray(v) && v.every((x) => typeof x === "string") ? deepEqual(e.keys, v) : deepEqual(kept["/Keywords"], v);
            case "Text": return typeof v === "string" ? e.content === macro(v) : deepEqual(kept["/Text"], v);
            case "Weight": return typeof v === "number" ? voxta.weight === v : deepEqual(kept["/Weight"], v);
            case "Deleted": return typeof v === "boolean" ? e.enabled === !v : deepEqual(kept["/Deleted"], v);
            default: return Object.hasOwn(voxta, name) && deepEqual(voxta[name], v);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the entry: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });
});

describe("refusals", () => {
  test(".voxpak and .vxz are refused by name, before their bytes are read", () => {
    const message = "unsupported: Voxta's .voxpak format isn't documented; export as .zip from Voxta instead";
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), "Mira.voxpak"))).toBe(message);
    expect(codeOf(() => liftFile(strToU8("anything"), "dir/MIRA.VOXPAK"))).toBe(message);
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), "old.vxz"))).toBe("unsupported: Voxta's .vxz format isn't documented; export as .zip from Voxta instead");
    expect(codeOf(() => refuseVoxtaName("harbour.voxpkg"))).toBe("none");
  });
  test("a member that isn't JSON, or a package with no character and no book", () => {
    expect(codeOf(() => liftFileItems(zip({ "Characters/c/character.json": strToU8("{nope") }), "p.zip"))).toBe("bad-json: The Voxta package's Characters/c/character.json is not JSON.");
    expect(codeOf(() => liftFileItems(zip({ "package.json": { $type: "package" } }), "p.voxpkg"))).toBe("no-card: The Voxta package holds no character and no memory book.");
  });
  test("the expansion limit applies", () => {
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), PACKAGE, { maxExpanded: 100 }))).toMatch(/^too-large/);
  });
});

describe("liftFileItems on a package", () => {
  test("one LiftedItem per item: the whole file's source, the member it was read from", () => {
    const bytes = fixture(PACKAGE);
    const got = liftFileItems(bytes, PACKAGE);
    expect(got).toHaveLength(4);
    const sha = got[0]!.source.sha256;
    for (const i of got) expect(i.source).toMatchObject({ fileName: PACKAGE, sha256: sha, container: "charx" });
    expect(got.map((i) => i.source.payloads)).toEqual([
      [{ location: `voxpkg-file:Characters/${MIRA}/character.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:Characters/${TOMAS}/character.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:Books/${SHARED}/book.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:MemoryBooks/${MIRA_BOOK}/book.json`, chosen: true, readable: true }],
    ]);
    expect(got[3]!.binaries).toEqual({ assets: new Map() });
  });
  test("liftFile refuses the package (several items) and reads a one-character export", () => {
    expect(codeOf(() => liftFile(fixture(PACKAGE), PACKAGE))).toBe("multiple: This file holds 4 items; import it with liftFileItems");
    const one = zip({ [`Characters/${TOMAS}/character.json`]: { $type: "character", Id: TOMAS, Name: "Tomas" } });
    expect(dataOf(liftFile(one, "t.zip").doc).name).toBe("Tomas");
  });
  test("each item converts on its own (voxtaCharacterAsV3 / voxtaBookAsV3 return the V3 shape)", () => {
    const rec = new Recorder();
    expect(Object.keys(voxtaCharacterAsV3({ $type: "character", Id: "x" }, rec))).toEqual(["data"]);
    expect(Object.keys(voxtaBookAsV3({ $type: "book", Id: "x" }, rec))).toEqual(["data"]);
  });
});
