import { describe, expect, test } from "vitest";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cliKeeping, workspace } from "./helpers.ts";

const PACKAGE = fileURLToPath(new URL("../../../fixtures/apps/voxta/harbour.voxpkg", import.meta.url));

describe("final-wave fixes", () => {
  test("a very deep file in a batch is reported and the next file still converts", async () => {
    const w = await workspace();
    const deep = join(w.inDir, "a-deep.json");
    const n = 5000;
    await writeFile(deep, `{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"D","extensions":{"x":${"[".repeat(n)}${"]".repeat(n)}}}}`);
    const inputs = [deep, w.files.plain];
    const inspect = await cliKeeping(inputs, "inspect", deep, w.files.plain);
    expect(inspect.out + inspect.err).toMatch(/a-deep\.json[\s\S]*nested deeper than 1000 levels/);
    expect(inspect.out + inspect.err).toContain("plain.json");
    const upgrade = await cliKeeping(inputs, "upgrade", deep, w.files.plain, "-o", w.outDir);
    expect(upgrade.out + upgrade.err).toMatch(/nested deeper than 1000 levels/);
    expect(await readdir(w.outDir)).toEqual(["plain.v4.json"]);
  });
  test("diff on a multi-item file says to upgrade first", async () => {
    const r = await cliKeeping([PACKAGE], "diff", PACKAGE, PACKAGE);
    expect(r.code).not.toBe(0);
    expect(r.out + r.err).toContain("holds 4 items; run ccedit upgrade first");
    expect(r.out + r.err).not.toContain("liftFileItems");
  });
});
