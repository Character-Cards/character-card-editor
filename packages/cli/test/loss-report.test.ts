import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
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
      ["[]", "empty"],
      ['[{"pointer":"/a","kind":"x","rule":"y"}]', "bad kind"],
      ['[{"pointer":"a","kind":"kept","rule":"§13.4 step 6"}]', "bad pointer"],
      ['[{"pointer":"/a","kind":"kept","rule":"§13.4 step 6","extra":1}]', "extra key"],
      ['{"pointer":"/a","kind":"kept","rule":"§13.4 step 6"}', "an object"],
      ['["a"]', "another array"],
    ];
    for (const [text, why] of mine) {
      await writeFile(target, text);
      const r = await cliKeeping([input], ...args);
      expect(r.code, why).toBe(1);
      expect(await readFile(target, "utf8"), why).toBe(text);
      if (why === "empty") expect(r.err).toMatch(/delete it first/);
    }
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
