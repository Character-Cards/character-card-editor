import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { liftFile, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { uniqueName } from "../src/export.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

async function setup() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card()),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River" }))]) },
    jsonFile("world.json", v3Lorebook()),
  ]);
  return ws;
}

/** extensions.ccedit.source of a V4 JSON export. */
const sourceOf = (bytes: Uint8Array): unknown => {
  const doc = JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
  return (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.source;
};

describe("exportV4", () => {
  test("one card gives one <base>.v4.<ext> file with provenance", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportV4(["id-1"], { format: "json", provenance: true });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["kaylee.v4.json"]);
    const original = (await ws.original("id-1"))!;
    expect(sourceOf(files[0]!.bytes)).toEqual({ sha256: original.sha256, fileName: "kaylee.json", form: "v3", converter: original.converter });
  });

  test("provenance off leaves it out", async () => {
    const ws = await setup();
    const { files } = await ws.exportV4(["id-1"], { format: "json", provenance: false });
    expect(sourceOf(files[0]!.bytes)).toBeUndefined();
  });

  test("a PNG export reads back as a V4 card with the unsaved edits", async () => {
    const ws = await setup();
    await ws.edit("id-2", [{ op: "replace", path: "/data/name", value: "River Tam" }], "Rename");
    const { files } = await ws.exportV4(["id-2"], { format: "png", provenance: false });
    expect(files.map((f) => f.name)).toEqual(["river.v4.png"]);
    const lifted = liftFile(files[0]!.bytes, "river.v4.png");
    expect(lifted.report.form).toBe("v4");
    expect(lifted.source.container).toBe("png");
    expect((lifted.doc.data as JsonObject).name).toBe("River Tam");
  });

  test("several cards give one zip; a card that can't be written fails alone; lorebooks stay JSON", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportV4(["id-1", "id-2", "id-3", "gone"], { format: "png", provenance: true });
    expect(files.map((f) => f.name)).toEqual(["ccedit-export.zip"]);
    expect(Object.keys(unzipSync(files[0]!.bytes)).sort()).toEqual(["river.v4.png", "world.v4.json"]);
    expect(failed.map((f) => f.id).sort()).toEqual(["gone", "id-1"]);
    expect(failed.find((f) => f.id === "id-1")?.reason).toMatch(/picture/);
  });

  test("two cards with one output name are told apart with -2", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("a.json", v3Card({ name: "Other" }))]);
    const { files } = await ws.exportV4(["id-1", "id-2"], { format: "charx", provenance: false });
    expect(Object.keys(unzipSync(files[0]!.bytes)).sort()).toEqual(["a.v4-2.charx", "a.v4.charx"]);
  });
});

test("uniqueName", () => {
  const taken = new Set<string>();
  expect([uniqueName("a.v4.png", taken), uniqueName("a.v4.png", taken), uniqueName("a.v4.png", taken), uniqueName("noext", taken), uniqueName("noext", taken)])
    .toEqual(["a.v4.png", "a.v4-2.png", "a.v4-3.png", "noext", "noext-2"]);
});
