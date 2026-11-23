import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, unpack, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, v3, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const keywords = (bytes: Uint8Array) => readChunks(bytes).flatMap((c) => readText(c)?.keyword ?? []);
const v3Rich = v3({ name: "Rich", appearance: "tall" });

describe("upgrade --target", () => {
  test("default: v4+v31 for PNG and CHARX, v4 for JSON", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.outDir);
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4+v31.png", "plain.v4.json"]);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v4+v31.png")))).toEqual(["ccv4", "ccv3"]);
    const charx = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "charx");
    expect(charx.code).toBe(0);
    expect(unpack(await bytesOf(join(w.outDir, "pic.v4+v31.charx"))).payloads.map((p) => p.location)).toEqual([
      { kind: "charx-file", path: "card_v4.json" }, { kind: "charx-file", path: "card.json" },
    ]);
  });

  test("v31: a V3.1 file with the kept V4 values, which upgrade reads back", async () => {
    const w = await workspace();
    const rich = join(w.inDir, "rich.json");
    await writeFile(rich, JSON.stringify(v3Rich));
    const r = await cliKeeping([...all(w), rich], "upgrade", rich, w.files.pic, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v31.png", "rich.v31.json"]);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v31.png")))).toEqual(["ccv3"]);
    const out = JSON.parse(await readFile(join(w.outDir, "rich.v31.json"), "utf8")) as JsonObject;
    expect(out.spec).toBe("chara_card_v3");
    const own = ((out.data as JsonObject).extensions as JsonObject).ccedit as JsonObject;
    expect(own.v4).toEqual({ "/data/appearance": "tall" });
    expect(own.source).toMatchObject({ fileName: "rich.json" });
    expect(liftFile(await bytesOf(join(w.outDir, "rich.v31.json")), "rich.v31.json").doc.data).toMatchObject({ appearance: "tall" });
  });

  test("--v4-only drop leaves out what V3.1 can't hold, and the report lists it as a loss", async () => {
    const w = await workspace();
    const rich = join(w.inDir, "rich.json");
    await writeFile(rich, JSON.stringify(v3Rich));
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), rich], "upgrade", rich, "-o", w.outDir, "--target", "v31", "--v4-only", "drop", "--report", report);
    expect(r.code).toBe(0);
    const out = JSON.parse(await readFile(join(w.outDir, "rich.v31.json"), "utf8")) as JsonObject;
    expect(((out.data as JsonObject).extensions as JsonObject).ccedit).not.toHaveProperty("v4");
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: { step: string; kind: string; path: string }[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "down.dropped").map((c) => [c.kind, c.path])).toEqual([["loss", "/data/appearance"]]);
  });

  test("v4+v31 for a JSON output fails that card only, pointing to v4 and v31", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--target", "v4+v31");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: JSON has no companion form: write the target v4 or v31/);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("a lorebook takes v31 as V3 lorebook JSON, and refuses v4+v31", async () => {
    const w = await workspace();
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ spec: "lorebook_v3", data: { name: "B", entries: [] } }));
    expect((await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--target", "v31")).code).toBe(0);
    expect(JSON.parse(await readFile(join(w.outDir, "book.v31.json"), "utf8")).spec).toBe("lorebook_v3");
    const r = await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--target", "v4+v31");
    expect(r.out).toMatch(/book\.json: failed: JSON has no companion form/);
  });
});

describe("the earlier-output rule covers every target name", () => {
  test("in-place re-runs skip *.v4+v31.* and *.v31.* outputs, and --force replaces only them", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.inDir)).code).toBe(0);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.inDir, "--target", "v31")).code).toBe(0);
    // Without --force the outputs are skipped as inputs and nothing is replaced.
    const outputs = ["pic.v4+v31.png", "plain.v4.json", "plain.v31.json"].map((n) => join(w.inDir, n));
    const plain = await cliKeeping([...all(w), ...outputs], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
    expect(plain.out.match(/skipped, an earlier ccedit output/g)).toHaveLength(3);
    expect(plain.code).toBe(1);
    expect(plain.err).toMatch(/exists \(use --force/);
    const again = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
    expect(again.code).toBe(0);
    expect(again.out.match(/skipped, an earlier ccedit output/g)).toHaveLength(3);
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4+v31.png", "plain.json", "plain.v31.json", "plain.v4.json"]);
  });

  test("a pure V3.1 earlier output is recognised by the provenance in its V3 payload", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.inDir, "--target", "v31");
    const r = await cliKeeping([...all(w), join(w.inDir, "pic.v31.png")], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.out).toMatch(/pic\.v31\.png: skipped, an earlier ccedit output/);
  });

  test("a *.v31.* name without provenance found in a directory is an input", async () => {
    const w = await workspace();
    const look = join(w.inDir, "look.v31.png");
    await writeFile(look, makePng([cardChunk("ccv3", v3({ name: "Look" }))]));
    const r = await cliKeeping([...all(w), look], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect(await readdir(w.outDir)).toContain("look.v31.v4+v31.png");
  });
});
