import { describe, expect, test } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { CORE_VERSION, getAt, validate, type JsonObject } from "@ccedit/core";
import { MANIFEST } from "../src/backup.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { originOf } from "../src/types.ts";
import { ExtractError, NoOriginalError, NotEditorError, ReadOnlyWorkspaceError, Workspace, type WorkspaceEvent } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, v3Card } from "./fixtures.ts";

const NOW = "2026-11-23T12:00:00.000Z";

async function open(store: MemoryStore = new MemoryStore(), prefix = "id") {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `${prefix}-${++n}`, now: () => NOW, autosaveMs: 10 });
  return { ws, store };
}

const dataOf = (card: JsonObject | undefined): JsonObject => (card?.data ?? {}) as JsonObject;

/** A V4 card whose book carries everything extraction must keep: a name, entry ids, decorators, book-level
 * localizations and extensions on the book and on an entry. */
const withBook = (book: JsonObject | undefined, name = "Kaylee"): JsonObject => ({
  spec: "chara_card_v4",
  spec_version: "4.0",
  data: {
    name, creator: "sam", character_version: "1", tags: [], description: "A mechanic.", personality: "", scenario: "",
    mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [],
    group_only_greetings: [], creator_notes: "", extensions: {},
    ...(book ? { character_book: book } : {}),
  },
});

const BOOK: JsonObject = {
  name: "Serenity",
  description: "The ship.",
  localizations: { fr: { name: "Sérénité", description: "Le vaisseau." } },
  extensions: { "x-tool": { keep: [1, 2] } },
  entries: [
    { id: "e-1", keys: ["engine"], use_regex: false, enabled: true, content: "@@depth 2\nThe engine hums.", insertion_order: 0, extensions: { "x-tool": "entry" } },
    { id: "e-2", keys: ["captain"], use_regex: false, enabled: false, content: "Mal.", insertion_order: 1, extensions: {} },
  ],
};

describe("createBlank", () => {
  test("a blank card: origin new, form v4, no original, no binaries, no sidecar; it validates", async () => {
    const { ws, store } = await open();
    const events: WorkspaceEvent[] = [];
    ws.on((e) => events.push(e));
    const id = await ws.createBlank("card");
    expect(id).toBe("id-1");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("card");
    expect(record.origin).toBe("new");
    expect(record.upgrade).toBeUndefined();
    expect(record.card.spec).toBe("chara_card_v4");
    expect(validate(record.card, "card").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ id, kind: "card", name: "", form: "v4", origin: "new", pending: 0, errors: 0, hasImage: false, updatedAt: NOW });
    expect(await store.getOriginal(id)).toBeUndefined();
    expect(await store.getBinaries(id)).toEqual({ assets: new Map() });
    expect((await store.getRecord(id))?.origin).toBe("new");
    expect((await ws.summaries()).map((s) => [s.id, s.origin])).toEqual([[id, "new"]]);
    expect(events).toContainEqual({ type: "listChanged" });
  });

  test("a blank lorebook: kind lorebook, form lorebook-v4", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("lorebook");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("lorebook");
    expect(record.card.spec).toBe("lorebook_v4");
    expect(validate(record.card, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ kind: "lorebook", form: "lorebook-v4", origin: "new" });
  });

  test("edits, undo and redo work; after a reload the card is read back with its origin", async () => {
    const { ws, store } = await open();
    const id = await ws.createBlank("card");
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Zoe" }], "Rename");
    expect(await ws.undo(id)).toBe(true);
    expect(await ws.redo(id)).toBe(true);
    await ws.flush();
    expect(dataOf((await store.getRecord(id))?.card).name).toBe("Zoe");
    await ws.reload();
    expect((await ws.summaries())[0]).toMatchObject({ id, name: "Zoe", origin: "new", form: "v4" });
    expect((await ws.card(id))?.origin).toBe("new");
  });

  test("refused on a read-only workspace and when this tab is no longer the editor; nothing is stored", async () => {
    const flaky = new FlakyStore();
    flaky.readOnly = true;
    const { ws } = await open(flaky);
    await expect(ws.createBlank("card")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    const other = await open();
    other.ws.setWriteCheck(() => false);
    await expect(other.ws.createBlank("lorebook")).rejects.toBeInstanceOf(NotEditorError);
    expect(await other.store.listSummaries()).toEqual([]);
    expect(await other.ws.summaries()).toEqual([]);
  });

  test("a read-only workspace leaves the store, the list and the events unchanged", async () => {
    const flaky = new FlakyStore();
    const { ws } = await open(flaky);
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    flaky.readOnly = true;
    const events: WorkspaceEvent[] = [];
    ws.on((e) => events.push(e));
    const stored = await flaky.listSummaries();
    await expect(ws.createBlank("card")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.createBlank("lorebook")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.extractLorebook(source!)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    expect(await flaky.listSummaries()).toEqual(stored);
    expect((await ws.summaries()).map((s) => s.id)).toEqual([source]);
    expect(events).toEqual([]);
  });

  test("original, download, reset and re-upgrade throw NoOriginalError", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("card");
    await expect(ws.original(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.downloadOriginal(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.reset(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.reupgrade(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.takeReupgrade(id, [])).rejects.toBeInstanceOf(NoOriginalError);
    expect(new NoOriginalError().message).toBe("This card was made in the editor, so it has no original file.");
  });

  test("an imported card reads as imported: no origin field is stored, originOf says imported", async () => {
    const { ws } = await open();
    const [id] = (await ws.importFiles([jsonFile("k.json", v3Card())])).imported;
    const record = (await ws.card(id!))!;
    expect(record.origin).toBeUndefined();
    expect(record.summary.origin).toBeUndefined();
    expect(originOf(record)).toBe("imported");
    expect(originOf(record.summary)).toBe("imported");
    expect(originOf({ origin: "extracted" })).toBe("extracted");
  });
});

describe("extractLorebook", () => {
  test("copies the book exactly into a new lorebook; the source card is unchanged and gets no undo step", async () => {
    const { ws, store } = await open();
    const [source] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const before = structuredClone((await ws.card(source!))!.card);
    const id = await ws.extractLorebook(source!);
    expect(id).toBe("id-2");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("lorebook");
    expect(record.origin).toBe("extracted");
    expect(record.extractedFrom).toEqual({ id: source, name: "Kaylee" });
    expect(record.card).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: BOOK });
    expect(validate(record.card, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ kind: "lorebook", name: "Serenity", form: "lorebook-v4", origin: "extracted", hasImage: false });
    expect(await store.getOriginal(id)).toBeUndefined();
    expect((await ws.card(source!))!.card).toEqual(before);
    expect(ws.canUndo(source!)).toBe(false);
    expect(ws.unsaved()).not.toContain(source);
    // A copy: editing the lorebook leaves the card's book alone.
    await ws.edit(id, [{ op: "replace", path: "/data/entries/0/content", value: "Changed." }], "Edit");
    expect(getAt((await ws.card(source!))!.card, "/data/character_book/entries/0/content")).toBe("@@depth 2\nThe engine hums.");
  });

  test("a book without a name is named after the card", async () => {
    const { ws } = await open();
    const { name: _name, ...unnamed } = BOOK;
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(unnamed, "River"))])).imported;
    const id = await ws.extractLorebook(source!);
    expect(dataOf((await ws.card(id))!.card).name).toBe("River lorebook");
    expect((await ws.card(id))!.summary.name).toBe("River lorebook");
    const [blank] = (await ws.importFiles([jsonFile("b.json", withBook({ ...unnamed, name: "" }, ""))])).imported;
    expect(dataOf((await ws.card(await ws.extractLorebook(blank!)))!.card).name).toBe("Lorebook");
  });

  test("no book, no entries, or a lorebook: ExtractError with the reason; nothing is created", async () => {
    const { ws } = await open();
    const { imported } = await ws.importFiles([
      jsonFile("none.json", withBook(undefined, "None")),
      jsonFile("empty.json", withBook({ ...BOOK, entries: [] }, "Empty")),
    ]);
    const book = await ws.createBlank("lorebook");
    const reason = (p: Promise<unknown>) => p.then(() => "resolved", (e: unknown) => (e instanceof ExtractError ? e.reason : String(e)));
    expect(await reason(ws.extractLorebook(imported[0]!))).toBe("no-book");
    expect(await reason(ws.extractLorebook(imported[1]!))).toBe("no-entries");
    expect(await reason(ws.extractLorebook(book))).toBe("no-book");
    // `entries` that is not an array is the same as none.
    const odd = (await ws.importFiles([jsonFile("odd.json", withBook({ ...BOOK, entries: "not a list" }, "Odd"))])).imported;
    expect(await reason(ws.extractLorebook(odd[0]!))).toBe("no-entries");
    expect(new ExtractError("no-book").message).toBe("This card has no lorebook to extract.");
    expect(new ExtractError("no-entries").message).toBe("This card's lorebook has no entries to extract.");
    expect((await ws.summaries()).length).toBe(4);
  });

  test("refused read-only and when this tab is no longer the editor", async () => {
    const { ws, store } = await open();
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    ws.setWriteCheck(() => false);
    await expect(ws.extractLorebook(source!)).rejects.toBeInstanceOf(NotEditorError);
    expect((await store.listSummaries()).length).toBe(1);
    const flaky = new FlakyStore();
    const ro = await open(flaky);
    const [other] = (await ro.ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    flaky.readOnly = true;
    await expect(ro.ws.extractLorebook(other!)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  });

  test("runs after the source card's queued operations: an edit made before it is part of the copy", async () => {
    const { ws } = await open();
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    const adding = ws.addAsset(source!, { name: "a.png", bytes: new Uint8Array([1]), type: "emotion" });
    await ws.edit(source!, [{ op: "replace", path: "/data/character_book/entries/1/content", value: "Malcolm." }], "Edit");
    const id = await ws.extractLorebook(source!);
    await adding;
    expect(getAt((await ws.card(id))!.card, "/data/entries/1/content")).toBe("Malcolm.");
    await ws.remove([source!]);
    await expect(ws.extractLorebook(source!)).rejects.toThrow(/no card/);
  });
});

describe("backup format 2", () => {
  async function mixed() {
    const { ws } = await open();
    const [imported] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const blank = await ws.createBlank("card");
    await ws.edit(blank, [{ op: "replace", path: "/data/name", value: "Zoe" }], "Rename");
    const extracted = await ws.extractLorebook(imported!);
    await ws.flush();
    return { ws, imported: imported!, blank, extracted };
  }

  test("authored records are backed up without an original and restore with their origin", async () => {
    const { ws, imported, blank, extracted } = await mixed();
    const { bytes } = await ws.backup();
    const files = unzipSync(bytes);
    expect(JSON.parse(strFromU8(files[MANIFEST]!)).format).toBe(2);
    expect(Object.keys(files).filter((p) => p.startsWith(`cards/${blank}/`))).toEqual([`cards/${blank}/card.json`]);
    const cardFile = JSON.parse(strFromU8(files[`cards/${extracted}/card.json`]!));
    expect(cardFile.original).toBeUndefined();
    expect(cardFile.record.origin).toBe("extracted");
    expect(cardFile.record.extractedFrom).toEqual({ id: imported, name: "Kaylee" });
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(bytes, async () => "keep-both");
    expect(result).toEqual({ imported: [imported, extracted, blank], duplicates: [], failed: [] });
    for (const id of [imported, blank, extracted]) expect(await other.card(id)).toEqual(await ws.card(id));
    expect((await other.summaries()).map((s) => [s.name, s.origin ?? "imported", s.form])).toEqual([
      ["Kaylee", "imported", "v4"],
      ["Serenity", "extracted", "lorebook-v4"],
      ["Zoe", "new", "v4"],
    ]);
    await expect(other.original(blank)).rejects.toBeInstanceOf(NoOriginalError);
    expect((await other.original(imported))?.fileName).toBe("kaylee.json");
    // Keep both: an authored card restored under a new id stays authored.
    const again = await other.restore(bytes, async () => "keep-both");
    expect(again.failed).toEqual([]);
    expect((await other.card(again.imported[2]!))?.origin).toBe("new");
  });

  test("a format 1 backup still restores; its records read as imported", async () => {
    const { ws } = await open();
    await ws.importFiles([jsonFile("kaylee.json", v3Card())]);
    const files = unzipSync((await ws.backup()).bytes);
    const manifest = JSON.parse(strFromU8(files[MANIFEST]!));
    files[MANIFEST] = strToU8(JSON.stringify({ ...manifest, format: 1 }));
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.failed).toEqual([]);
    const record = (await other.card("id-1"))!;
    expect(originOf(record)).toBe("imported");
    expect((await other.original("id-1"))?.fileName).toBe("kaylee.json");
  });

  test("a format 1 backup ignores a record's origin: it reads as imported, original and all", async () => {
    const { ws } = await open();
    await ws.importFiles([jsonFile("kaylee.json", v3Card())]);
    const files = unzipSync((await ws.backup()).bytes);
    files[MANIFEST] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files[MANIFEST]!)), format: 1 }));
    const cardFile = JSON.parse(strFromU8(files["cards/id-1/card.json"]!));
    cardFile.record.origin = "new";
    files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.failed).toEqual([]);
    const record = (await other.card("id-1"))!;
    expect(record.origin).toBeUndefined();
    expect(originOf(record)).toBe("imported");
    expect((await other.original("id-1"))?.fileName).toBe("kaylee.json");
  });

  test("extractedFrom is accepted only on an extracted record; any other card fails with a reason", async () => {
    const { ws, imported, blank, extracted } = await mixed();
    const files = unzipSync((await ws.backup()).bytes);
    const edit = (id: string, change: (f: { record: JsonObject }) => void) => {
      const f = JSON.parse(strFromU8(files[`cards/${id}/card.json`]!));
      change(f);
      files[`cards/${id}/card.json`] = strToU8(JSON.stringify(f));
    };
    edit(imported, (f) => { f.record.extractedFrom = { id: "x", name: "X" }; });
    edit(blank, (f) => { f.record.extractedFrom = { id: "x", name: "X" }; });
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual([extracted]);
    expect(result.failed).toEqual([
      { fileName: `cards/${imported}`, reason: "card.json has an extractedFrom, but the card wasn't extracted." },
      { fileName: `cards/${blank}`, reason: "card.json has an extractedFrom, but the card wasn't extracted." },
    ]);
  });

  test("a newer format is refused with the newer-version message", async () => {
    const { ws } = await open();
    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 3, created: "", cards: [] })) });
    await expect(ws.restore(newer, async () => "replace")).rejects.toThrow("This backup was made by a newer version of the editor (format 3); this one reads format 2.");
  });

  test("origin and original must agree; a bad origin fails only that card", async () => {
    const { ws, imported, blank, extracted } = await mixed();
    const files = unzipSync((await ws.backup()).bytes);
    const edit = (id: string, change: (f: { record: JsonObject; original?: JsonObject }) => void) => {
      const f = JSON.parse(strFromU8(files[`cards/${id}/card.json`]!));
      change(f);
      files[`cards/${id}/card.json`] = strToU8(JSON.stringify(f));
    };
    edit(imported, (f) => { f.record.origin = "new"; });
    edit(blank, (f) => { f.record.origin = "imported"; });
    edit(extracted, (f) => { f.record.extractedFrom = { id: 3 }; });
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual([]);
    expect(result.failed).toEqual([
      { fileName: `cards/${imported}`, reason: "card.json has an original, but the card was made in the editor." },
      { fileName: `cards/${extracted}`, reason: "card.json has an extractedFrom that isn't an id and a name." },
      { fileName: `cards/${blank}`, reason: "card.json has no original file name or fingerprint." },
    ]);
    edit(imported, (f) => { f.record.origin = "copied"; });
    expect((await other.restore(zipSync(files), async () => "replace")).failed[0]).toEqual({ fileName: `cards/${imported}`, reason: 'card.json has an unknown origin "copied".' });
  });
});

describe("export of authored records", () => {
  test("the name comes from the card's name; provenance records origin and no file name", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("card");
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Sir Reginald / the 3rd" }], "Rename");
    const { files, failed } = await ws.exportCards([id], { format: "json", target: "v4", provenance: true });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["Sir-Reginald-the-3rd.v4.json"]);
    const written = JSON.parse(strFromU8(files[0]!.bytes));
    expect(written.data.extensions.ccedit.source).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
    const v31 = await ws.exportCards([id], { format: "json", target: "v31", provenance: false });
    expect(v31.files.map((f) => f.name)).toEqual(["Sir-Reginald-the-3rd.v31.json"]);
  });

  test("an unnamed card is 'untitled'; two of them in one zip are told apart as usual", async () => {
    const { ws } = await open();
    const a = await ws.createBlank("card");
    const b = await ws.createBlank("card");
    expect((await ws.exportCards([a], { format: "json", target: "v4", provenance: false })).files[0]!.name).toBe("untitled.v4.json");
    const zip = await ws.exportCards([a, b], { format: "json", target: "v4", provenance: false });
    expect(Object.keys(unzipSync(zip.files[0]!.bytes)).sort()).toEqual(["untitled.v4-2.json", "untitled.v4.json"]);
  });

  test("an extracted lorebook exports as JSON with origin extracted; previewExport works without an original", async () => {
    const { ws } = await open();
    const [source] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const id = await ws.extractLorebook(source!);
    const { files } = await ws.exportCards([id], { format: "png", target: "v4", provenance: true });
    expect(files.map((f) => f.name)).toEqual(["Serenity.v4.json"]);
    expect(JSON.parse(strFromU8(files[0]!.bytes)).data.extensions.ccedit.source).toEqual({ origin: "extracted", form: "lorebook-v4", converter: CORE_VERSION });
    const changes = await ws.previewExport(id, { format: "json", target: "v4", provenance: true });
    expect(changes.map((c) => c.kind)).not.toContain("loss");
    // An imported card still takes its name from the original's file name.
    expect((await ws.exportCards([source!], { format: "json", target: "v4", provenance: false })).files[0]!.name).toBe("kaylee.v4.json");
  });
});
