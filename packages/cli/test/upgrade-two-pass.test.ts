import { beforeEach, expect, test, vi } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cliKeeping, workspace } from "./helpers.ts";

// What each path's reads return: the real bytes, except where a test says a later read sees something else.
// The files on disk are never touched (cliKeeping checks that).
const reads = new Map<string, number>();
const changeOnRead = new Map<string, number>();

vi.mock("../src/inputs.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/inputs.ts")>();
  return {
    ...real,
    readBytes: async (path: string) => {
      const n = (reads.get(path) ?? 0) + 1;
      reads.set(path, n);
      const bytes = await real.readBytes(path);
      if (changeOnRead.get(path) === n) bytes[bytes.length - 2] = 0x20; // a space before the closing brace
      return bytes;
    },
  };
});

beforeEach(() => {
  reads.clear();
  changeOnRead.clear();
});

test("the write pass re-reads each card; a skipped card is read once", async () => {
  const w = await workspace();
  const r = await cliKeeping(Object.values(w.files), "upgrade", w.inDir, "-o", w.outDir);
  expect(r.code).toBe(2);
  expect(Object.fromEntries(reads)).toEqual({ [w.files.adult]: 1, [w.files.pic]: 2, [w.files.plain]: 2 });
});

test("an input that changed between the passes fails that card only; the report is as before", async () => {
  const w = await workspace();
  changeOnRead.set(w.files.plain, 2);
  const report = join(w.root, "report.json");
  const r = await cliKeeping(Object.values(w.files), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--report", report);
  expect(r.code).toBe(1);
  expect(r.out).toContain(`${w.files.plain}: failed: input changed during the run; not written`);
  expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.png"]);
  const items = (JSON.parse(await readFile(report, "utf8")) as { items: { input: string; status: string; changes: unknown[] }[] }).items;
  expect(items.map((i) => [i.input, i.status])).toEqual([[w.files.plain, "failed"], [w.files.pic, "written"]]);
  expect(items[1]!.changes.length).toBeGreaterThan(0);
});
