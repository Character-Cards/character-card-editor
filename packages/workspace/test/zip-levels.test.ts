import { expect, test } from "vitest";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, jsonFile, makePng, pngWithAsset, v3Card } from "./fixtures.ts";

/** Each entry's compression method from the zip's central directory (0 stored, 8 deflated). */
function methods(zip: Uint8Array): Record<string, number> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: Record<string, number> = {};
  for (let i = 0; i + 46 <= zip.length; i++) {
    if (view.getUint32(i, true) !== 0x02014b50) continue;
    const method = view.getUint16(i + 10, true);
    const nameLength = view.getUint16(i + 28, true);
    out[new TextDecoder().decode(zip.subarray(i + 46, i + 46 + nameLength))] = method;
    i += 45 + nameLength;
  }
  return out;
}

async function filled() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([{ name: "kaylee.png", bytes: pngWithAsset() }, jsonFile("river.json", v3Card({ name: "River" }))]);
  return ws;
}

test("a backup stores PNG originals, pictures and assets (level 0) and deflates JSON", async () => {
  const ws = await filled();
  const m = methods((await ws.backup()).bytes);
  const names = Object.keys(m);
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) {
    const binary = name.includes("/binaries/") || name.endsWith("/original/kaylee.png");
    expect([name, m[name]]).toEqual([name, binary ? 0 : 8]);
  }
  expect(names.some((n) => n.includes("/binaries/"))).toBe(true);
  expect(m["cards/id-2/original/river.json"]).toBe(8);
});

test("an export zip stores PNG files and deflates JSON ones", async () => {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([
    { name: "a.png", bytes: makePng([cardChunk("ccv3", v3Card())]) },
    { name: "b.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "B" }))]) },
  ]);
  const png = methods((await ws.exportV4(["id-1", "id-2"], { format: "png", provenance: true })).files[0]!.bytes);
  expect(png).toEqual({ "a.v4.png": 0, "b.v4.png": 0 });
  const json = methods((await ws.exportV4(["id-1", "id-2"], { format: "json", provenance: true })).files[0]!.bytes);
  expect(json).toEqual({ "a.v4.json": 8, "b.v4.json": 8 });
});
