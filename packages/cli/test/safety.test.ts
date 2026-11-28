import { describe, expect, test } from "vitest";
import { constants } from "node:fs";
import { chmod, copyFile, link, mkdir, readdir, readFile, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { authoredProvenance, blankCard, outputName, writeV4 } from "@ccedit/core";
import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, writeOutput } from "../src/safety.ts";
import { expectUnchanged, snapshot, workspace } from "./helpers.ts";

test("outputName (core) names upgrade's outputs", () => {
  expect(outputName("kaylee.png", "card", "png")).toBe("kaylee.v4.png");
  expect(outputName("x.card.json", "card", "charx")).toBe("x.card.v4.charx");
  expect(outputName("world.json", "lorebook", "json")).toBe("world.v4.json");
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
    await writeFile(out, "old");
    await expect(planOutputs(g, [out], false)).rejects.toThrow(/--force/);
    await expect(planOutputs(g, [out], true)).resolves.toHaveLength(1);
  });
});

/** A file that counts as an earlier ccedit output (has extensions.ccedit.source). */
const earlier = (name = "Old") => JSON.stringify({ spec: "chara_card_v4", spec_version: "4.0", data: { name, extensions: { ccedit: { source: { fileName: "x.json" } } } } });
const bytes = (t: string) => new TextEncoder().encode(t);
const temps = async (dir: string) => (await readdir(dir)).filter((n) => n.endsWith(".tmp"));

test("writeOutput with force replaces a link to an earlier output, never its target", async () => {
  const w = await workspace();
  const before = await snapshot(Object.values(w.files));
  const g = await guardInputs(Object.values(w.files));
  const other = join(w.root, "other.json");
  await writeFile(other, earlier());
  const out = join(w.root, "x.v4.json");
  await symlink(other, out);
  const [planned] = await planOutputs(g, [out], true);
  await writeOutput(g, planned!, bytes("new"));
  expect(await readFile(out, "utf8")).toBe("new");
  expect(await readFile(other, "utf8")).toBe(earlier());
  expect(await temps(w.root)).toEqual([]);
  await expectUnchanged(before);
});

describe("--force replaces only earlier ccedit outputs", () => {
  test("an unrelated file at the path is blocked, not replaced", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    await writeFile(out, "keep me");
    const [planned] = await planOutputs(g, [out], true);
    expect(planned!.blocked).toMatch(/not an earlier ccedit output/);
    await expect(writeOutput(g, planned!, bytes("new"))).rejects.toThrow(SafetyError);
    expect(await readFile(out, "utf8")).toBe("keep me");
  });
  test("a card without provenance is blocked; one with it is replaceable", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const a = join(w.root, "a.v4.json");
    const b = join(w.root, "b.v4.json");
    await writeFile(a, JSON.stringify({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A" } }));
    await writeFile(b, earlier());
    const [pa, pb] = await planOutputs(g, [a, b], true);
    expect(pa!.blocked).toBeDefined();
    expect(pb!.replaces).toBeDefined();
  });
  test("a document made in the editor (authored provenance, no fileName) is never an earlier output of any input", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "plain.v4.json");
    await writeFile(out, writeV4(blankCard(), { assets: new Map() }, "json", { provenance: authoredProvenance("new", "v4") }).bytes);
    const keep = await readFile(out);
    expect(await isEarlierOutput(out, "card")).toBe(false);
    expect(await isEarlierOutput(out, "card", "plain.json")).toBe(false);
    expect(await isEarlierOutput(out, "card", (name) => name === undefined || typeof name !== "string")).toBe(false);
    const [plain] = await planOutputs(g, [out], true);
    const [named] = await planOutputs(g, [{ path: out, kind: "card", from: w.files.plain, source: "plain.json" }], true);
    expect(plain!.blocked).toMatch(/not an earlier ccedit output/);
    expect(named!.blocked).toMatch(/not an earlier ccedit output of plain\.json; not replaced/);
    await expect(writeOutput(g, named!, bytes("new"))).rejects.toThrow(SafetyError);
    expect(await readFile(out)).toEqual(keep);
  });
});

describe("writeOutput re-checks at write time", () => {
  test("a symlink planted after planning is not followed or replaced (no force)", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    await symlink(w.files.plain, out);
    await expect(writeOutput(g, planned!, bytes("new"))).rejects.toThrow(SafetyError);
    expect(await temps(w.root)).toEqual([]);
    expect(await readFile(w.files.plain, "utf8")).not.toBe("new");
  });
  test("an unrelated file planted after planning is not replaced (no force)", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    await writeFile(out, "planted");
    await expect(writeOutput(g, planned!, bytes("new"))).rejects.toThrow(/appeared after/);
    expect(await readFile(out, "utf8")).toBe("planted");
  });
  test("with force, a file swapped after planning is not replaced and the temp file is removed", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    await writeFile(out, earlier());
    const [planned] = await planOutputs(g, [out], true);
    await unlink(out);
    await writeFile(out, "swapped");
    await expect(writeOutput(g, planned!, bytes("new"))).rejects.toThrow(/changed after/);
    expect(await readFile(out, "utf8")).toBe("swapped");
    expect(await temps(w.root)).toEqual([]);
  });
  test("a failed forced write leaves the earlier output intact", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    await writeFile(out, earlier("Old"));
    const [planned] = await planOutputs(g, [out], true);
    await chmod(w.root, 0o500); // the temp file can't be created
    try {
      await expect(writeOutput(g, planned!, bytes("new"))).rejects.toThrow();
    } finally {
      await chmod(w.root, 0o700);
    }
    expect(await readFile(out, "utf8")).toBe(earlier("Old"));
    expect(await temps(w.root)).toEqual([]);
  });
});

test("two targets on one path block both, naming each, without refusing the rest", async () => {
  const w = await workspace();
  const g = await guardInputs([w.files.plain]);
  const out = join(w.root, "o.v4.json");
  const other = join(w.root, "p.v4.json");
  const plans = await planOutputs(g, [{ path: out, kind: "card", from: "a/x.json" }, { path: other, kind: "card", from: "y.json" }, { path: join(w.root, ".", "o.v4.json"), kind: "card", from: "b/x.json" }], false);
  expect(plans[0]!.blocked).toMatch(/more than one output.*a\/x\.json, b\/x\.json/);
  expect(plans[2]!.blocked).toBe(plans[0]!.blocked);
  expect(plans[1]!.blocked).toBeUndefined();
  await expect(writeOutput(g, plans[0]!, bytes("new"))).rejects.toThrow(SafetyError);
  expect(await readdir(w.root)).toEqual(["in"]);
});

test("a collision never hides an input: it still refuses the whole run", async () => {
  const w = await workspace();
  const g = await guardInputs([w.files.plain]);
  await expect(planOutputs(g, [w.files.plain, w.files.plain], true)).rejects.toThrow(/is an input/);
});

test("planning creates no directories", async () => {
  const w = await workspace();
  const g = await guardInputs([w.files.plain]);
  const deep = join(w.root, "new", "deeper", "x.v4.json");
  const [planned] = await planOutputs(g, [deep], false);
  expect(planned!.path).toContain("deeper");
  expect(await readdir(w.root)).toEqual(["in"]);
});

describe("filesystems without hard links", () => {
  const errno = (code: string) => Object.assign(new Error(`${code}: operation failed`), { code });
  const noLinks = (copy?: (a: string, b: string) => Promise<void>) => ({
    link: async () => {
      throw errno("EPERM");
    },
    copyExclusive: copy ?? (async (a: string, b: string) => copyFile(a, b, constants.COPYFILE_EXCL)),
  });
  test("a failed link falls back to an exclusive copy; the temp file is removed", async () => {
    const w = await workspace();
    const before = await snapshot(Object.values(w.files));
    const g = await guardInputs(Object.values(w.files));
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    await writeOutput(g, planned!, bytes("new"), noLinks());
    expect(await readFile(out, "utf8")).toBe("new");
    expect(await temps(w.root)).toEqual([]);
    await expectUnchanged(before);
  });
  test("the copy is exclusive: a file that appears is not replaced", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    const racing = noLinks(async (a, b) => {
      await writeFile(b, "planted"); // appears between the check and the copy
      await copyFile(a, b, constants.COPYFILE_EXCL);
    });
    await expect(writeOutput(g, planned!, bytes("new"), racing)).rejects.toThrow(/appeared after/);
    expect(await readFile(out, "utf8")).toBe("planted");
    expect(await temps(w.root)).toEqual([]);
  });
  test("when neither works, the message says so and nothing is written", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    const neither = noLinks(async () => {
      throw errno("ENOTSUP");
    });
    await expect(writeOutput(g, planned!, bytes("new"), neither)).rejects.toThrow(/neither hard links nor exclusive creation/);
    expect((await readdir(w.root)).sort()).toEqual(["in"]);
  });
  test("other link errors are not papered over by a copy", async () => {
    const w = await workspace();
    const g = await guardInputs([w.files.plain]);
    const out = join(w.root, "x.v4.json");
    const [planned] = await planOutputs(g, [out], false);
    let copied = false;
    const ops = {
      link: async () => {
        throw errno("EACCES");
      },
      copyExclusive: async () => {
        copied = true;
      },
    };
    await expect(writeOutput(g, planned!, bytes("new"), ops)).rejects.toThrow(/EACCES/);
    expect(copied).toBe(false);
    expect((await readdir(w.root)).sort()).toEqual(["in"]);
  });
});

test("guardInputs reports a vanished input instead of throwing", async () => {
  const w = await workspace();
  const g = await guardInputs([w.files.plain, join(w.root, "gone.json")]);
  expect(g.inputs).toHaveLength(1);
  expect(g.problems.map((p) => p.path)).toEqual([join(w.root, "gone.json")]);
});

test("writeFolder: a target that appears (non-empty) after planning is refused and no temporary sibling is left", async () => {
  const w = await workspace();
  const guard = await guardInputs([]);
  const target = join(w.outDir, "card.v4");
  const [plan] = await planOutputs(guard, [{ path: target, kind: "folder", from: "x" }], false);
  await mkdir(target, { recursive: true });
  await writeFile(join(target, "mine.txt"), "mine");
  await expect(writeFolder(plan!, new Map([["card.json", new Uint8Array([123, 125])]]))).rejects.toThrow(/appeared after the run was checked/);
  expect(await readdir(w.outDir)).toEqual(["card.v4"]);
  expect(await readdir(target)).toEqual(["mine.txt"]);
});
