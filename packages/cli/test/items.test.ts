import { expect, test } from "vitest";
import { copyFile, readdir, readFile, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "../../core/test/helpers/zip.ts";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FOLDER_META, liftFile, unpack, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, workspace } from "./helpers.ts";

// Phase 7 §2.4 in the CLI: a file holding several items (the Voxta package: two characters, two books) gives one
// output per item; single-item files of the other apps are named and recorded as before.
const at = (path: string) => fileURLToPath(new URL(`../../../fixtures/apps/${path}`, import.meta.url));
const PACKAGE = at("voxta/harbour.voxpkg");
const SINGLE = [at("agnai/character-wpp.json"), at("risu/saltmarsh-lore.json"), at("risu/tidewatch.risum")];
const ITEMS = [
  { id: "6b1d2f3e-0000-4000-8000-000000000002", label: "Mira", out: "harbour.Mira.v4+v31.charx", folder: "harbour.Mira.v4", form: "voxta-character" },
  { id: "7c2e3a4f-0000-4000-8000-000000000003", label: "Tomas", out: "harbour.Tomas.v4+v31.charx", folder: "harbour.Tomas.v4", form: "voxta-character" },
  { id: "8d3f4b5a-0000-4000-8000-000000000004", label: "Saltmarsh", out: "harbour.Saltmarsh.v4.json", folder: "harbour.Saltmarsh.v4", form: "voxta-book" },
  { id: "9e4a5c6b-0000-4000-8000-000000000005", label: "Mira's memories", out: "harbour.Mira-s-memories.v4.json", folder: "harbour.Mira-s-memories.v4", form: "voxta-book" },
];
const sourceOf = async (path: string): Promise<JsonObject> => {
  const doc = unpack(new Uint8Array(await readFile(path))).chosen.json as JsonObject;
  return ((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject;
};

test("inspect lists the items of a multi-item file; a single-item file shows as before", async () => {
  const text = await cliKeeping([PACKAGE], "inspect", PACKAGE);
  expect(text.code).toBe(0);
  expect(text.out).toContain(`${PACKAGE}\n  items      4\n  item 1     Mira (6b1d2f3e-0000-4000-8000-000000000002)\n    container  charx; payloads: voxpkg-file:`);
  for (const [n, item] of ITEMS.entries()) {
    expect(text.out).toContain(`  item ${n + 1}     ${item.label} (${item.id})\n`);
    expect(text.out).toContain(`    name       ${item.label}\n`);
  }
  expect(text.out).toContain("    form       voxta-book\n");
  const json = await cliKeeping([PACKAGE, ...SINGLE], "inspect", "--json", PACKAGE, ...SINGLE);
  const results = JSON.parse(json.out) as JsonObject[];
  expect(results.map((r) => [r.file, r.item ?? null, r.form])).toEqual([
    ...ITEMS.map((i) => [PACKAGE, { id: i.id, label: i.label }, i.form]),
    [SINGLE[0], null, "agnai-character"], [SINGLE[1], null, "risu-lorebook"], [SINGLE[2], null, "risu-module"],
  ]);
  expect(results.slice(4).every((r) => !Object.hasOwn(r, "item"))).toBe(true);
});

test("upgrade writes one output per item, named <base>.<item slug>.<target>.<ext>, its provenance naming the item", async () => {
  const w = await workspace();
  const r = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--report", join(w.root, "report.json"));
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(ITEMS.map((i) => i.out).sort());
  for (const item of ITEMS) {
    expect(r.out).toContain(`${PACKAGE} (${item.label}) → ${join(w.outDir, item.out)}`);
    const out = join(w.outDir, item.out);
    expect((await sourceOf(out)).source).toMatchObject({ fileName: "harbour.voxpkg", item: item.id, form: item.form });
    const again = liftFile(new Uint8Array(await readFile(out)), item.out);
    expect((again.doc.data as JsonObject).name).toBe(item.label);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  }
  const report = JSON.parse(await readFile(join(w.root, "report.json"), "utf8")) as { items: JsonObject[] };
  expect(report.items.map((i) => [i.input, i.item, i.status])).toEqual(ITEMS.map((i) => [PACKAGE, { id: i.id, label: i.label }, "written"]));
});

test("single-item files of each app keep their names and record no item", async () => {
  const w = await workspace();
  const r = await cliKeeping(SINGLE, "upgrade", ...SINGLE, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(["character-wpp.v4.json", "saltmarsh-lore.v4.json", "tidewatch.v4.json"]);
  for (const name of await readdir(w.outDir)) {
    const source = (await sourceOf(join(w.outDir, name))).source as JsonObject;
    expect(Object.hasOwn(source, "item")).toBe(false);
  }
  expect(r.out).not.toMatch(/\) →/);
});

test("--force replaces an item's earlier output only when its provenance names the same file and item", async () => {
  const w = await workspace();
  expect((await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir)).code).toBe(0);
  const again = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--force");
  expect(again.code).toBe(0);
  // Tomas's output name now holds Mira's card: same file, another item. It is not replaced; the rest are.
  await copyFile(join(w.outDir, ITEMS[0]!.out), join(w.outDir, ITEMS[1]!.out));
  const r = await cliKeeping([PACKAGE, join(w.outDir, ITEMS[1]!.out)], "upgrade", PACKAGE, "-o", w.outDir, "--force");
  expect(r.code).toBe(1);
  expect(r.out).toContain(`${PACKAGE} (Tomas): failed: ${join(w.outDir, ITEMS[1]!.out)} exists and is not an earlier ccedit output of harbour.voxpkg (item ${ITEMS[1]!.id}); not replaced`);
  expect(((await sourceOf(join(w.outDir, ITEMS[1]!.out))).source as JsonObject).item).toBe(ITEMS[0]!.id);
  for (const item of [ITEMS[0]!, ITEMS[2]!, ITEMS[3]!]) expect(r.out).toContain(`${PACKAGE} (${item.label}) → ${join(w.outDir, item.out)}`);
});

test("an in-place re-run skips each item's earlier output; a .voxpkg is found in a directory", async () => {
  const w = await workspace();
  const input = join(w.inDir, "harbour.voxpkg");
  await copyFile(PACKAGE, input);
  const first = await cliKeeping([...Object.values(w.files), input], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
  expect(first.code).toBe(0);
  for (const item of ITEMS) expect(first.out).toContain(`${input} (${item.label}) → ${join(w.inDir, item.out)}`);
  const second = await cliKeeping([...Object.values(w.files), input], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
  expect(second.code).toBe(0);
  for (const item of ITEMS) {
    expect(second.out).toContain(`${join(w.inDir, item.out)}: skipped, an earlier ccedit output\n`);
    expect(second.out).toContain(`${input} (${item.label}) → ${join(w.inDir, item.out)}`);
  }
});

test("--format folder writes one card folder per item, <base>.<item slug>.v4/, and pack reads each back", async () => {
  const w = await workspace();
  const r = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--format", "folder");
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(ITEMS.map((i) => i.folder).sort());
  const meta = JSON.parse(await readFile(join(w.outDir, ITEMS[0]!.folder, FOLDER_META), "utf8")) as JsonObject;
  expect(meta).toMatchObject({ kind: "card", container: "charx", source: { fileName: "harbour.voxpkg" } });
  const folders = ITEMS.map((i) => join(w.outDir, i.folder));
  const packed = await cliKeeping(await treeFiles(w.outDir), "pack", ...folders, "-o", join(w.root, "packed"));
  expect(packed.code).toBe(0);
  for (const item of ITEMS) {
    // pack names its output after the folder: the same name upgrade gives the item.
    const out = join(w.root, "packed", item.out);
    expect((liftFile(new Uint8Array(await readFile(out)), item.out).doc.data as JsonObject).name).toBe(item.label);
  }
});

test("export and unpack read V4 only: a package fails as not V4; --image takes one card, not a file of four", async () => {
  const w = await workspace();
  for (const command of ["export", "unpack"]) {
    const r = await cliKeeping([PACKAGE], command, PACKAGE, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${PACKAGE}: failed: not a V4 card; run ccedit upgrade`);
  }
  const r = await cliKeeping([PACKAGE, w.files.pic], "upgrade", PACKAGE, "-o", w.outDir, "--image", w.files.pic);
  expect(r.code).toBe(1);
  expect(r.out).toContain(`${PACKAGE}: failed: --image sets one card's picture; this file holds 4 items`);
  expect(await readdir(w.outDir).catch(() => [])).toEqual([]);
});

test("validate says a package is not V4 and holds several items; two items of one name block each other", async () => {
  const v = await cliKeeping([PACKAGE], "validate", PACKAGE);
  expect(v.code).toBe(1);
  expect(v.out).toBe(`${PACKAGE}: not a V4 file (it holds 4 items: characters and books); run ccedit upgrade first\n`);
  const w = await workspace();
  const twins = join(w.root, "twins.voxpkg");
  const character = (id: string) => strToU8(JSON.stringify({ $type: "character", Id: id, Name: "Twin" }));
  await writeFile(twins, zipSync({ "Characters/a/character.json": character("a"), "Characters/b/character.json": character("b") }));
  const r = await cliKeeping([twins], "upgrade", twins, "-o", w.outDir);
  expect(r.code).toBe(1);
  const out = join(w.outDir, "twins.Twin.v4+v31.charx");
  expect(r.out).toContain(`${twins} (Twin): failed: ${out}: more than one output would be written here (from ${twins} (Twin), ${twins} (Twin)); none of them was written`);
  expect(await readdir(w.outDir).catch(() => [])).toEqual([]);
});
