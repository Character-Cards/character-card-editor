import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { readChunks, readText, v4AsV3, writeCard, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { itemOutput } from "../src/export.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, jsonFile, makePng, pngWithAsset, v3Card, v3Lorebook } from "./fixtures.ts";

const WARNINGS = "/data/content_warnings";

async function setup() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card()),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River" }))]) },
    jsonFile("world.json", v3Lorebook()),
  ]);
  // A V4-only field, so the V3.1 targets have something to report.
  await ws.edit("id-1", [{ op: "add", path: WARNINGS, value: ["violence"] }], "Add warning");
  await ws.edit("id-2", [{ op: "add", path: WARNINGS, value: ["gore"] }], "Add warning");
  return ws;
}

const keywords = (png: Uint8Array): string[] => readChunks(png).map((c) => readText(c)?.keyword).filter((k): k is string => k !== undefined);

describe("exportCards", () => {
  test("target v31 names the file .v31. and writes the down-converted document", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-1"], { format: "json", target: "v31", provenance: false });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["kaylee.v31.json"]);
    const doc = JSON.parse(new TextDecoder().decode(files[0]!.bytes)) as JsonObject;
    const card = (await ws.card("id-1"))!.card;
    expect(doc).toEqual(v4AsV3(card, "card").doc);
  });

  test("v4+v31 PNG gets the companion name and both chunks", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-2"], { format: "png", target: "v4+v31", provenance: false });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["river.v4+v31.png"]);
    expect(keywords(files[0]!.bytes)).toContain("ccv4");
  });

  test("v4+v31 asked for JSON fails that card with bad-format; the others still export", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-1", "id-3"], { format: "json", target: "v4+v31", provenance: false });
    expect(failed.map((f) => f.id)).toEqual(["id-1"]);
    expect(failed[0]!.reason).toMatch(/V4|V3\.1|v4|v31/);
    // A lorebook has no companion form: with v4+v31 it is written as plain V4 JSON.
    expect(Object.keys(unzipSync(files[0]!.bytes))).toEqual(["world.v4.json"]);
  });

  test("a lorebook with target v31 is a V3.1 lorebook JSON", async () => {
    const ws = await setup();
    const { files } = await ws.exportCards(["id-3"], { format: "png", target: "v31", provenance: false });
    expect(files.map((f) => f.name)).toEqual(["world.v31.json"]);
  });

  test("exportV4 is exportCards with target v4", async () => {
    const ws = await setup();
    const a = await ws.exportV4(["id-1"], { format: "json", provenance: true });
    const b = await ws.exportCards(["id-1"], { format: "json", target: "v4", provenance: true });
    expect(a).toEqual(b);
    expect(a.files[0]!.name).toBe("kaylee.v4.json");
  });
});

describe("previewExport", () => {
  test("v4 has no down-conversion changes", async () => {
    const ws = await setup();
    expect(await ws.previewExport("id-1", { format: "json", target: "v4" })).toEqual([]);
  });

  test("v31 lists the down-conversion changes: info when kept, loss when dropped", async () => {
    const ws = await setup();
    const kept = await ws.previewExport("id-1", { format: "json", target: "v31" });
    expect(kept.find((c) => c.path === WARNINGS)?.kind).toBe("info");
    const dropped = await ws.previewExport("id-1", { format: "json", target: "v31", v4Only: "drop" });
    expect(dropped.find((c) => c.path === WARNINGS)?.kind).toBe("loss");
    expect(dropped.every((c) => c.kind === "info" || c.kind === "loss")).toBe(true);
  });

  test("the preview equals the changes v4AsV3 records for the working card (unsaved edits included)", async () => {
    const ws = await setup();
    const card = (await ws.card("id-2"))!.card;
    expect(await ws.previewExport("id-2", { format: "png", target: "v4+v31" })).toEqual(v4AsV3(card, "card").changes);
  });

  test("an unknown card throws", async () => {
    const ws = await setup();
    await expect(ws.previewExport("gone", { format: "json", target: "v31" })).rejects.toThrow(/no card gone/);
  });
});

describe("previewExport is what the export records", () => {
  test("for every format, target, provenance and v4Only on a card with assets and V4-only fields", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([{ name: "smile.png", bytes: pngWithAsset() }, jsonFile("world.json", v3Lorebook())]);
    await ws.edit("id-1", [{ op: "add", path: WARNINGS, value: ["violence"] }], "Add warning");
    for (const id of ["id-1", "id-2"]) {
      const original = (await ws.original(id))!;
      const { card } = (await ws.card(id))!;
      const binaries = await ws.binaries(id);
      const kind = id === "id-1" ? "card" : "lorebook";
      for (const format of ["json", "png", "charx"] as const) {
        for (const target of ["v4", "v4+v31", "v31"] as const) {
          for (const provenance of [true, false]) {
            for (const v4Only of ["keep", "drop"] as const) {
              const out = itemOutput(kind, format, target);
              const label = `${id} ${format} ${target} prov=${provenance} ${v4Only}`;
              let expected: unknown;
              try {
                expected = writeCard(card, binaries, out.format, {
                  target: out.target, v4Only,
                  ...(provenance ? { provenance: { sha256: original.sha256, fileName: original.fileName, form: original.form, converter: original.converter } } : {}),
                }).changes;
              } catch (e) {
                await expect(ws.previewExport(id, { format, target, provenance, v4Only }), label).rejects.toThrow((e as Error).message);
                continue;
              }
              expect(await ws.previewExport(id, { format, target, provenance, v4Only }), label).toEqual(expected);
            }
          }
        }
      }
    }
  });

  test("v4 JSON of a card with an asset records the data: URI change", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([{ name: "smile.png", bytes: pngWithAsset() }]);
    const changes = await ws.previewExport("id-1", { format: "json", target: "v4" });
    expect(changes.some((c) => c.step === "write.assets")).toBe(true);
  });
});
