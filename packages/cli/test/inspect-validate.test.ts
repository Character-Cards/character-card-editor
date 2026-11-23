import { describe, expect, test } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expandInputs } from "../src/inputs.ts";
import { cliKeeping, v4File, workspace } from "./helpers.ts";

describe("expandInputs", () => {
  test("files, directories, recursion, no duplicates", async () => {
    const w = await workspace();
    await mkdir(join(w.inDir, "sub"));
    await writeFile(join(w.inDir, "sub", "deep.json"), "{}");
    await writeFile(join(w.inDir, "notes.txt"), "x");
    expect(await expandInputs([w.inDir], false)).toEqual([w.files.adult, w.files.pic, w.files.plain]);
    expect(await expandInputs([w.inDir], true)).toContain(join(w.inDir, "sub", "deep.json"));
    expect(await expandInputs([w.files.plain, w.inDir], false)).toHaveLength(3);
  });
});

describe("inspect", () => {
  test("text and json", async () => {
    const w = await workspace();
    const all = Object.values(w.files);
    const text = await cliKeeping(all, "inspect", w.files.pic, w.files.adult);
    expect(text.code).toBe(0);
    expect(text.out).toContain("png-chunk:ccv3 (chosen)");
    expect(text.out).toContain("form       v3 (spec_version 3.0)");
    expect(text.out).toMatch(/1 judgement/);
    const json = await cliKeeping(all, "inspect", "--json", w.files.plain);
    expect(JSON.parse(json.out)[0]).toMatchObject({ file: w.files.plain, form: "v3", name: "Plain" });
  });
  test("unreadable file", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cliKeeping([bad, w.files.plain], "inspect", bad, w.files.plain);
    expect(r.code).toBe(1);
    expect(r.out).toContain("error:");
    expect(r.out).toContain("Plain");
  });
});

describe("validate", () => {
  test("clean V4 file", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const r = await cliKeeping([four], "validate", four);
    expect(r.code).toBe(0);
    expect(r.out).toContain("ok");
  });
  test("invalid V4 file", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.rating = "spicy"));
    const r = await cliKeeping([four], "validate", four);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/\/data\/rating .*\[schema\]/);
  });
  test("non-V4 and unreadable", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cliKeeping([w.files.plain, bad], "validate", w.files.plain);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/not a V4 file .*ccedit upgrade/);
    const u = await cliKeeping([bad], "validate", bad);
    expect(u.code).toBe(1);
    expect(u.out).toContain(`${bad}: `);
    expect(u.out).not.toContain("not a V4 file");
  });
});
