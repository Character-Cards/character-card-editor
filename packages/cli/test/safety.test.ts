import { describe, expect, test } from "vitest";
import { link, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { guardInputs, outputName, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
import { expectUnchanged, snapshot, workspace } from "./helpers.ts";

test("outputName", () => {
  expect(outputName("/a/b/kaylee.png", "v4", "png")).toBe("kaylee.v4.png");
  expect(outputName("x.card.json", "v4", "charx")).toBe("x.card.v4.charx");
});

describe("planOutputs refuses", () => {
  test("an input as output", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const g = await guardInputs([w.files.plain]);
    await expect(planOutputs(g, [w.files.plain], true)).rejects.toThrow(SafetyError);
    await expectUnchanged(before);
  });
  test("a symlink to an input, even with force", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const g = await guardInputs([w.files.plain]);
    const trap = join(w.root, "trap.v4.json");
    await symlink(w.files.plain, trap);
    await expect(planOutputs(g, [trap], true)).rejects.toThrow(/link to an input/);
    await expectUnchanged(before);
  });
  test("a hard link of an input, even with force", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const g = await guardInputs([w.files.plain]);
    const trap = join(w.root, "hard.v4.json");
    await link(w.files.plain, trap);
    await expect(planOutputs(g, [trap], true)).rejects.toThrow(/is an input/);
    await expectUnchanged(before);
  });
  test("duplicates and existing files without force", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "o.json");
    await expect(planOutputs(g, [out, out], false)).rejects.toThrow(/more than one/);
    await writeFile(out, "old");
    await expect(planOutputs(g, [out], false)).rejects.toThrow(/--force/);
    await expect(planOutputs(g, [out], true)).resolves.toHaveLength(1);
  });
});

test("writeOutput with force replaces a link, never its target", async () => {
  const w = await workspace();
  const before = await snapshot(Object.values(w.files));
  const g = await guardInputs(Object.values(w.files));
  const other = join(w.root, "other.txt");
  await writeFile(other, "keep me");
  const out = join(w.root, "x.v4.json");
  await symlink(other, out);
  const [planned] = await planOutputs(g, [out], true);
  await writeOutput(g, planned!, new TextEncoder().encode("new"));
  expect(await readFile(out, "utf8")).toBe("new");
  expect(await readFile(other, "utf8")).toBe("keep me");
  await expectUnchanged(before);
});
