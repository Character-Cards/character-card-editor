import { describe, expect, test } from "vitest";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cliKeeping, v3, workspace } from "./helpers.ts";

const root = join(import.meta.dirname, "../../..");
const selective = join(root, "fixtures/spec/convert/entry-selective-logic");

describe("upgrade --loss-report", () => {
  test("writes report.specLosses of the entry-selective-logic case exactly as losses.json", async () => {
    const w = await workspace();
    const input = join(selective, "input.json");
    const target = join(w.root, "losses.json");
    const r = await cliKeeping([input], "upgrade", input, "-o", w.outDir, "--loss-report", target, "--guesses", "accept");
    expect(r.code).toBe(0);
    const text = await readFile(target, "utf8");
    const expected = JSON.parse(await readFile(join(selective, "losses.json"), "utf8")) as unknown;
    expect(JSON.parse(text)).toStrictEqual(expected);
    expect(text).toBe(`${JSON.stringify(expected, null, 2)}\n`);
  });

  test("several inputs: the flag names a folder, one <output stem>.losses.json each", async () => {
    const w = await workspace();
    const folder = join(w.root, "losses");
    const r = await cliKeeping([w.files.plain, w.files.pic], "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--loss-report", folder);
    expect(r.code).toBe(0);
    expect((await readdir(folder)).sort()).toEqual(["pic.v4+v31.losses.json", "plain.v4.losses.json"]);
    expect(JSON.parse(await readFile(join(folder, "plain.v4.losses.json"), "utf8"))).toBeInstanceOf(Array);
  });

  test("an existing loss report stops the run without --force", async () => {
    const w = await workspace();
    const target = join(w.root, "l.json");
    await cliKeeping([w.files.plain], "upgrade", w.files.plain, "-o", w.outDir, "--loss-report", target);
    const without = await cliKeeping([w.files.plain], "upgrade", w.files.plain, "-o", w.outDir, "--loss-report", target);
    expect(without.code).toBe(1);
    expect(without.err).toMatch(/exists \(use --force/);
  });

  test("--force replaces a real earlier loss report, never a user's own file", async () => {
    const w = await workspace();
    const input = join(selective, "input.json");
    const target = join(w.root, "l.json");
    const args = ["upgrade", input, "-o", w.outDir, "--loss-report", target, "--guesses", "accept", "--force"];
    expect((await cliKeeping([input], ...args)).code).toBe(0);
    await writeFile(target, JSON.stringify([{ pointer: "/stale", kind: "kept", rule: "§13.4 step 6" }]));
    expect((await cliKeeping([input], ...args)).code).toBe(0);
    expect(JSON.parse(await readFile(target, "utf8"))).toStrictEqual(JSON.parse(await readFile(join(selective, "losses.json"), "utf8")));
    const mine: [string, string][] = [
      ['[{"pointer":"/a","kind":"x","rule":"y"}]', "bad kind"],
      ['[{"pointer":"a","kind":"kept","rule":"§13.4 step 6"}]', "bad pointer"],
      ['[{"pointer":"/a","kind":"kept","rule":"§13.4 step 6","extra":1}]', "extra key"],
      ['{"pointer":"/a","kind":"kept","rule":"§13.4 step 6"}', "an object"],
      ['["a"]', "another array"],
      ["[ ]", "an empty array with other whitespace"],
      ["[]\n\n", "an empty array with more after it"],
      ["\n[]", "an empty array after a newline"],
      ["[] ", "an empty array and a space"],
      ["[]x", "an empty array and other content"],
    ];
    for (const [text, why] of mine) {
      await writeFile(target, text);
      const r = await cliKeeping([input], ...args);
      expect(r.code, why).toBe(1);
      expect(await readFile(target, "utf8"), why).toBe(text);
      expect(r.err, why).not.toMatch(/delete it first/);
    }
  });

  test.each([["[]\n"], ["[]"]])("--force replaces a file that is exactly %j (an empty array holds no data)", async (text) => {
    const w = await workspace();
    const input = join(selective, "input.json");
    const target = join(w.root, "l.json");
    await writeFile(target, text);
    const args = ["upgrade", input, "-o", w.outDir, "--loss-report", target, "--guesses", "accept"];
    const without = await cliKeeping([input], ...args);
    expect(without.code).toBe(1);
    expect(await readFile(target, "utf8")).toBe(text);
    const r = await cliKeeping([input], ...args, "--force");
    expect(r.code).toBe(0);
    expect(JSON.parse(await readFile(target, "utf8"))).toStrictEqual(JSON.parse(await readFile(join(selective, "losses.json"), "utf8")));
  });

  test("a directory's sub-folders are kept under the loss report folder, as under -o", async () => {
    const w = await workspace();
    const dir = join(w.root, "deep");
    await mkdir(join(dir, "a"), { recursive: true });
    await mkdir(join(dir, "b"));
    const a = join(dir, "a", "x.json");
    const b = join(dir, "b", "x.json");
    await writeFile(a, JSON.stringify(v3({ name: "A" })));
    await writeFile(b, JSON.stringify(v3({ name: "B" })));
    const folder = join(w.root, "losses");
    const r = await cliKeeping([a, b], "upgrade", dir, "-r", "-o", w.outDir, "--loss-report", folder);
    expect(r.code, r.out + r.err).toBe(0);
    expect(JSON.parse(await readFile(join(folder, "a", "x.v4.losses.json"), "utf8"))).toBeInstanceOf(Array);
    expect(JSON.parse(await readFile(join(folder, "b", "x.v4.losses.json"), "utf8"))).toBeInstanceOf(Array);
  });

  test("several inputs with one skipped: the flag still names a folder", async () => {
    const w = await workspace();
    const folder = join(w.root, "losses");
    const r = await cliKeeping([w.files.plain, w.files.adult], "upgrade", w.files.plain, w.files.adult, "-o", w.outDir, "--loss-report", folder);
    expect(r.code).toBe(2);
    expect(await readdir(folder)).toEqual(["plain.v4.losses.json"]);
  });

  test("another application's format: no loss report, one note, the run's exit unaffected", async () => {
    const w = await workspace();
    const file = join(w.root, "wi.json");
    await writeFile(file, JSON.stringify({ entries: { "0": { uid: 0, key: ["a"], content: "x", position: 4, depth: 2, delay: 3 } } }));
    const target = join(w.root, "l.json");
    const r = await cliKeeping([file], "upgrade", file, "-o", w.outDir, "--loss-report", target, "--guesses", "accept");
    expect(r.code, r.out + r.err).toBe(0);
    expect(await readdir(w.root)).not.toContain("l.json");
    expect(r.err).toBe(`${file}: no loss report: loss reports cover V1–V4 cards and lorebooks only\n`);
  });

  test("without the flag nothing extra is written; --help lists it", async () => {
    const w = await workspace();
    await cliKeeping([w.files.plain], "upgrade", w.files.plain, "-o", w.outDir);
    expect(await readdir(w.outDir)).toEqual(["plain.v4.json"]);
    expect(await readdir(w.root)).not.toContain("losses.json");
    const help = await cliKeeping([], "upgrade", "--help");
    expect(help.out).toContain("--loss-report");
  });

  test("the extras are on: a male pov tag without user_pov is a judgement that skips the card", async () => {
    const w = await workspace();
    const file = join(w.root, "pov.json");
    await writeFile(file, JSON.stringify(v3({ name: "Pov", tags: ["male pov"] })));
    const r = await cliKeeping([file], "upgrade", file, "-o", w.outDir);
    expect(r.code).toBe(2);
    expect(r.out + r.err).toMatch(/point-of-view/i);
  });
});
