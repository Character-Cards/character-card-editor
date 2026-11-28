import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPng, liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const fixture = (name: string) => fileURLToPath(new URL(`../../../fixtures/apps/agnai/${name}`, import.meta.url));
const wpp = fixture("character-wpp.json");
const textgen = fixture("textgen.json");
const memory = fixture("memory-book.json");
const all = ["character-wpp.json", "character-sbf.json", "character-boostyle.json", "character-attributes.json", "character-text.json", "textgen.json", "memory-book.json"].map(fixture);
const PNG = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4kGAAAAOUAXG43JsVAAAAAElFTkSuQmCC");

test("inspect names each Agnai form", async () => {
  const text = await cliKeeping(all, "inspect", wpp, textgen, memory);
  expect(text.code).toBe(0);
  expect(text.out).toContain("form       agnai-character");
  expect(text.out).toContain("form       agnai-textgen");
  expect(text.out).toContain("form       agnai-memory");
  const json = await cliKeeping(all, "inspect", "--json", ...all);
  expect((JSON.parse(json.out) as JsonObject[]).map((s) => [s.form, s.kind])).toEqual([
    ...Array(5).fill(["agnai-character", "card"]), ["agnai-textgen", "card"], ["agnai-memory", "lorebook"],
  ]);
});

test("upgrade writes each fixture as V4 that validates and re-reads with nothing to change", async () => {
  const w = await workspace();
  const r = await cliKeeping(all, "upgrade", ...all, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  for (const input of all) {
    const name = input.replace(/^.*\//, "").replace(/\.json$/, ".v4.json");
    const out = join(w.outDir, name);
    const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
    expect(doc.spec).toBe(name === "memory-book.v4.json" ? "lorebook_v4" : "chara_card_v4");
    expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: input.replace(/^.*\//, "") } });
    const again = liftFile(new Uint8Array(await readFile(out)), name);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    const v = await cliKeeping([...all, out], "validate", out);
    expect(v.code).toBe(0);
  }
});

test("upgrade without --guesses skips the memory book (one Appendix F judgement)", async () => {
  const w = await workspace();
  const r = await cliKeeping([memory], "upgrade", memory, "-o", w.outDir);
  expect(r.code).toBe(2);
  expect(r.out + r.err).toMatch(/memory-book\.json: skipped, 1 judgement/);
});

test("the data: avatar is the CHARX's main icon and the PNG's picture", async () => {
  const w = await workspace();
  const charx = await cliKeeping([wpp], "upgrade", wpp, "-o", w.outDir, "--format", "charx", "--guesses", "accept");
  expect(charx.code).toBe(0);
  const again = liftFile(new Uint8Array(await readFile(join(w.outDir, "character-wpp.v4+v31.charx"))), "character-wpp.v4+v31.charx");
  expect(again.source.payloads.map((p) => p.location)).toEqual(["charx-file:card_v4.json", "charx-file:card.json"]);
  expect(again.binaries.assets.get("embeded://assets/icon/images/main.png")).toEqual(PNG);
  expect((again.doc.data as JsonObject).assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
  const png = await cliKeeping([wpp], "upgrade", wpp, "-o", w.outDir, "--format", "png", "--guesses", "accept");
  expect(png.code).toBe(0);
  const bytes = new Uint8Array(await readFile(join(w.outDir, "character-wpp.v4+v31.png")));
  expect(isPng(bytes)).toBe(true);
  expect(((liftFile(bytes, "character-wpp.v4+v31.png").doc.data as JsonObject).assets as JsonObject[])[0]).toMatchObject({ type: "icon", name: "main", uri: "ccdefault:" });
});

test("a remote avatar: the report says it wasn't downloaded, and the output keeps its address", async () => {
  const w = await workspace();
  const boostyle = fixture("character-boostyle.json");
  const report = join(w.outDir, "report.json");
  const r = await cliKeeping([boostyle], "upgrade", boostyle, "-o", w.outDir, "--report", report);
  expect(r.code).toBe(0);
  expect(await readFile(report, "utf8")).toContain("The character's picture (https://example.invalid/ash.png) was not downloaded (ccedit makes no network requests)");
  const doc = JSON.parse(await readFile(join(w.outDir, "character-boostyle.v4.json"), "utf8")) as JsonObject;
  expect(((((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).original as JsonObject)["/avatar"]).toBe("https://example.invalid/ash.png");
});
