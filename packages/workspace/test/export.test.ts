import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { liftFile, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { exportCards, uniqueName, type ExportItem } from "../src/export.ts";
import { cardChunk, jsonFile, makePng, storedCard, v3Card, v3Lorebook } from "./fixtures.ts";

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

// Phase 19 final review M2: the multi-card export kept its output names in a Set. An original's file name isn't
// length-capped (a crafted backup's card.json), and a Set hashes a name longer than 16,383 characters by its length
// alone, so 3,000 such names cost their number squared (5.4 s, where 750 took 0.2 s). They are kept in a name set.
test("exportCards is linear in long original file names", () => {
  const card = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "a" } };
  const itemsOf = (n: number): ExportItem[] => {
    // Fresh strings each run: V8 keeps what it learns about a string it compared.
    const names: string[] = JSON.parse(JSON.stringify(Array.from({ length: n }, (_, i) => `${"k".repeat(16_392)}${String(i).padStart(8, "0")}.json`)));
    const { original, binaries } = storedCard("c1");
    return names.map((fileName, i) => ({ id: `c${i}`, name: "a", kind: "card", card, binaries, original: { ...original!, fileName } }));
  };
  const run = (n: number): number => {
    const items = itemsOf(n);
    const t = performance.now();
    // One requested: the files themselves, not zipped, so the names are what is measured beside the writes.
    const { files, failed } = exportCards(items, 1, { format: "json", provenance: false });
    const took = performance.now() - t;
    expect([files.length, failed.length]).toEqual([n, 0]);
    return took;
  };
  const best = (n: number): number => Math.min(run(n), run(n), run(n));
  const tSmall = best(750);
  const tBig = best(3000);
  // A guard against a collapse only; the ratio is the check (quadratic: 16 times the small run, linear: 4).
  expect(tBig).toBeLessThan(10_000);
  expect(tBig).toBeLessThan(8 * tSmall + 50);
  // Names given twice still get -2.
  const twice = itemsOf(1);
  const { files } = exportCards([...twice, { ...twice[0]!, id: "c9" }], 1, { format: "json", provenance: false });
  expect(files.map((f) => f.name.slice(16_392))).toEqual(["00000000.v4.json", "00000000.v4-2.json"]);
}, 120_000);
