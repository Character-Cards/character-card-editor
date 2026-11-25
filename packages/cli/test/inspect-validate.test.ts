import { describe, expect, test } from "vitest";
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises";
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
  test("repeated-text and remote-image-link are reported, as warnings (exit 0)", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    const sentence = "The old lighthouse keeper counts every passing ship.";
    await v4File(four, (d) => Object.assign(d, { description: sentence, scenario: `${sentence} ![map](https://maps.example.net/m.png?id=7)` }));
    const r = await cliKeeping([four], "validate", four);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/\/data\/scenario .*This sentence also appears in description.*\[repeated-text\]/);
    expect(r.out).toMatch(/\/data\/scenario .*Shows a picture from maps\.example\.net .*\[remote-image-link\]/);
    expect(r.out).not.toContain("id=7");
    const json = JSON.parse((await cliKeeping([four], "validate", "--json", four)).out) as { diagnostics: { rule: string; severity: string }[] }[];
    expect(json[0]!.diagnostics.map((d) => [d.rule, d.severity])).toEqual([["repeated-text", "warning"], ["remote-image-link", "warning"]]);
  });
  test("greeting-holds-definitions is reported as info (exit 0)", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => Object.assign(d, { first_mes: "Hello!\nName: Ann\nAge: 21\nLikes: tea" }));
    const r = await cliKeeping([four], "validate", four);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/\/data\/first_mes .*reads like a character sheet \(3 labelled lines: Name, Age, Likes\).*\[greeting-holds-definitions\]/);
    const json = JSON.parse((await cliKeeping([four], "validate", "--json", four)).out) as { diagnostics: { rule: string; severity: string }[] }[];
    expect(json[0]!.diagnostics.map((d) => [d.rule, d.severity])).toEqual([["greeting-holds-definitions", "info"]]);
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
    expect(u.out).toMatch(/bad\.json: .*JSON/i);
  });
  test("a list decorator with a trailing or doubled comma is a warning (exit 0); only commas is still an error", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    const book = (content: string) => (d: Record<string, unknown>) => void (d.character_book = {
      extensions: {}, entries: [{ id: 1, keys: ["a"], content, enabled: true, insertion_order: 0, use_regex: false, extensions: {} }],
    });
    for (const content of ["@@exclude_keys a, b,\nbody", "@@exclude_keys a,,k\nbody"]) {
      await v4File(four, book(content));
      const r = await cliKeeping([four], "validate", four);
      expect(r.code, content).toBe(0);
      expect(r.out).toMatch(/\/data\/character_book\/entries\/0\/content .*\[decorator-empty-list-item\]/);
    }
    await v4File(four, book("@@exclude_keys ,\nbody"));
    const r = await cliKeeping([four], "validate", four);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/takes a list of keys.*\[decorator-bad-value\]/);
  });
});

describe("failures and options", () => {
  const asRoot = process.getuid?.() === 0;

  test.skipIf(asRoot)("unreadable (chmod 000) file does not stop the run", async () => {
    const w = await workspace();
    const locked = join(w.inDir, "locked.json");
    await writeFile(locked, "{}");
    await chmod(locked, 0o000);
    for (const cmd of ["inspect", "validate"]) {
      const r = await cliKeeping([w.files.plain], cmd, locked, w.files.plain);
      expect(r.code).toBe(1);
      expect(r.out).toContain("EACCES");
      expect(r.out).toContain(w.files.plain);
    }
    expect((await cliKeeping([w.files.plain], "inspect", locked, w.files.plain)).out).toContain("Plain");
  });

  test("a directory named x.json is not read as a card; the good file still prints", async () => {
    const w = await workspace();
    const odd = join(w.inDir, "x.json");
    await mkdir(odd);
    for (const cmd of ["inspect", "validate"]) {
      const r = await cliKeeping([w.files.plain], cmd, odd, w.files.plain);
      expect(r.out).toContain(w.files.plain);
      expect(r.out).not.toContain(odd);
    }
    const listed = await expandInputs([w.inDir], true);
    expect(listed).not.toContain(odd);
  });

  test("missing operand is reported, others continue", async () => {
    const w = await workspace();
    const gone = join(w.inDir, "gone.json");
    for (const cmd of ["inspect", "validate"]) {
      const r = await cliKeeping([w.files.plain], cmd, gone, w.files.plain);
      expect(r.code).toBe(1);
      expect(r.out).toContain(gone);
      expect(r.out).toContain("ENOENT");
      expect(r.out).toContain(w.files.plain);
    }
  });

  test("symlinked card files in a directory are followed, once", async () => {
    const w = await workspace();
    const other = join(w.root, "elsewhere.json");
    await writeFile(other, JSON.stringify({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Linked" } }));
    await symlink(other, join(w.inDir, "link.json"));
    await symlink(w.files.plain, join(w.inDir, "alias.json"));
    await symlink(w.inDir, join(w.inDir, "loop"));
    const files = await expandInputs([w.inDir], true);
    expect(files).toContain(join(w.inDir, "link.json"));
    expect(files.filter((f) => f.endsWith("alias.json") || f.endsWith("plain.json"))).toHaveLength(1);
    expect(files.some((f) => f.includes("/loop/"))).toBe(false);
    const r = await cliKeeping([w.files.plain, other], "inspect", w.inDir);
    expect(r.out).toContain("Linked");
  });

  test("no card files found", async () => {
    const w = await workspace();
    const empty = join(w.root, "empty");
    await mkdir(empty);
    for (const cmd of ["inspect", "validate"]) {
      const r = await cliKeeping([w.files.plain], cmd, empty);
      expect(r.code).toBe(1);
      expect(r.err).toContain("no card files found");
    }
  });

  test("validate --json, -r and a directory operand", async () => {
    const w = await workspace();
    const sub = join(w.inDir, "sub");
    await mkdir(sub);
    await v4File(join(sub, "four.json"));
    const flat = await cliKeeping(Object.values(w.files), "validate", "--json", w.inDir);
    expect(flat.code).toBe(1);
    expect(JSON.parse(flat.out)).toHaveLength(3);
    const deep = await cliKeeping(Object.values(w.files), "validate", "--json", "-r", sub);
    expect(deep.code).toBe(0);
    expect(JSON.parse(deep.out)[0]).toMatchObject({ form: "v4", diagnostics: [] });
    const rec = await cliKeeping(Object.values(w.files), "validate", "-r", w.inDir);
    expect(rec.out).toContain("four.json: ok");
  });

  test("--help, no operands, unknown option", async () => {
    const w = await workspace();
    for (const cmd of ["inspect", "validate"]) {
      const h = await cliKeeping([w.files.plain], cmd, "--help");
      expect(h.code).toBe(0);
      expect(h.out).toContain(`ccedit ${cmd}`);
      const none = await cliKeeping([w.files.plain], cmd);
      expect(none.code).toBe(1);
      expect(none.err).toContain("give at least one file");
      const bad = await cliKeeping([w.files.plain], cmd, "--nope", w.files.plain);
      expect(bad.code).toBe(1);
      expect(bad.err).toContain(`${cmd}:`);
    }
  });
});
