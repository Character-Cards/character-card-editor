import { expect, test } from "vitest";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, workspace } from "./helpers.ts";

const at = (name: string) => fileURLToPath(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url));
const FIXTURES = [
  { name: "saltmarsh-lore.json", form: "risu-lorebook", container: "json", payload: "json-file", out: "saltmarsh-lore.v4.json", title: "saltmarsh-lore" },
  { name: "harbour-rules.json", form: "risu-module", container: "json", payload: "json-file", out: "harbour-rules.v4.json", title: "Harbour rules" },
  { name: "tidewatch.risum", form: "risu-module", container: "risum", payload: "risum", out: "tidewatch.v4.json", title: "Tidewatch harbour" },
  { name: "tidewatch.module.charx", form: "risu-module", container: "charx", payload: "risum:module.risum", out: "tidewatch.module.v4.json", title: "Tidewatch tides" },
];

for (const f of FIXTURES) {
  test(`inspect reads ${f.name} as ${f.form}`, async () => {
    const file = at(f.name);
    const text = await cliKeeping([file], "inspect", file);
    expect(text.code).toBe(0);
    expect(text.out).toContain(`form       ${f.form}`);
    expect(text.out).toContain(`container  ${f.container}; payloads: ${f.payload} (chosen)`);
    const json = await cliKeeping([file], "inspect", "--json", file);
    expect(JSON.parse(json.out)[0]).toMatchObject({ file, form: f.form, container: f.container });
  });

  test(`upgrade writes ${f.name} as a V4 lorebook that validates and re-reads with nothing to change`, async () => {
    const file = at(f.name);
    const w = await workspace();
    const r = await cliKeeping([file], "upgrade", file, "-o", w.outDir);
    expect(r.code).toBe(0);
    const out = join(w.outDir, f.out);
    const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
    expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0", data: { name: f.title } });
    expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: f.name, form: f.form } });
    const again = liftFile(new Uint8Array(await readFile(out)), f.out);
    expect(again.report.form).toBe("lorebook-v4");
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    const v = await cliKeeping([out], "validate", out);
    expect(v.code).toBe(0);
  });
}

test("upgrade keeps a .risum's asset files in the output as data URIs", async () => {
  const file = at("tidewatch.risum");
  const w = await workspace();
  expect((await cliKeeping([file], "upgrade", file, "-o", w.outDir)).code).toBe(0);
  const doc = JSON.parse(await readFile(join(w.outDir, "tidewatch.v4.json"), "utf8")) as JsonObject;
  const assets = (((doc.data as JsonObject).extensions as JsonObject).risuai as JsonObject).assets as string[][];
  expect(assets.map((a) => [a[0], a[1]!.slice(0, a[1]!.indexOf(",") + 1), a[2]])).toEqual([
    ["lamp.png", "data:image/png;base64,", "png"], ["bell.mp3", "data:audio/mpeg;base64,", "mp3"],
  ]);
});

test("a damaged .risum fails with RisuAI's message; the batch goes on", async () => {
  const w = await workspace();
  const bytes = new Uint8Array(await readFile(at("tidewatch.risum")));
  const bad = join(w.root, "broken.risum");
  await writeFile(bad, bytes.subarray(0, 50));
  const good = at("saltmarsh-lore.json");
  const r = await cliKeeping([bad, good], "upgrade", bad, good, "-o", w.outDir);
  expect(r.code).not.toBe(0);
  expect(r.out + r.err).toContain("That RisuAI module is damaged.");
  expect(JSON.parse(await readFile(join(w.outDir, "saltmarsh-lore.v4.json"), "utf8"))).toMatchObject({ spec: "lorebook_v4" });
});

test("a directory of inputs picks up .risum files", async () => {
  const w = await workspace();
  const dir = join(w.root, "risu");
  await mkdir(dir);
  await copyFile(at("tidewatch.risum"), join(dir, "tidewatch.risum"));
  const r = await cliKeeping([join(dir, "tidewatch.risum")], "inspect", "--json", dir);
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out)).toEqual([expect.objectContaining({ form: "risu-module", container: "risum" })]);
});

test("upgrade --format folder records a .risum's lorebook as a JSON container, and pack writes it back", async () => {
  const file = at("tidewatch.risum");
  const w = await workspace();
  expect((await cliKeeping([file], "upgrade", file, "-o", w.outDir, "--format", "folder")).code).toBe(0);
  const folder = join(w.outDir, "tidewatch.v4");
  expect(JSON.parse(await readFile(join(folder, "ccedit-folder.json"), "utf8"))).toMatchObject({ kind: "lorebook", container: "json" });
  const packed = join(w.root, "packed");
  const r = await cliKeeping(await treeFiles(folder), "pack", folder, "-o", packed);
  expect(r.code).toBe(0);
  expect(JSON.parse(await readFile(join(packed, "tidewatch.v4.json"), "utf8"))).toMatchObject({ spec: "lorebook_v4", data: { name: "Tidewatch harbour" } });
});
