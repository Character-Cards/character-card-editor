import { describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { link, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { guardInputs, planOutputs, SafetyError, writeFolder } from "../src/safety.ts";
import { textChunk } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, treeFiles, v3, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytes = (s: string) => new TextEncoder().encode(s);

describe("folder safety (phase 8 §4.4 item 2)", () => {
  test("a folder target that is a link to a folder holding an input refuses the whole run", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const inputs = [...all(w), four];
    await mkdir(w.outDir);
    await symlink(w.inDir, join(w.outDir, "four.v4")); // the link's target is the folder holding the input
    const r = await cliKeeping(inputs, "unpack", four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^unpack: refusing to run, nothing was written:\n.*four\.v4: is a link to a folder holding an input \(.*four\.json\)/);
    expect(await readdir(w.inDir)).toContain("four.json");
  });

  test("a folder target that is a link to some other folder is still blocked for that card only", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const elsewhere = join(w.root, "elsewhere");
    await mkdir(elsewhere);
    await mkdir(w.outDir);
    await symlink(elsewhere, join(w.outDir, "four.v4"));
    const r = await cliKeeping([...all(w), four], "unpack", four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/four\.json: failed: .*four\.v4: is a link; a folder is never written through a link/);
    expect(await readdir(elsewhere)).toEqual([]);
  });

  test("every subfolder of the temporary folder is checked before a file goes into it", async () => {
    const w = await workspace();
    const guard = await guardInputs([]);
    const [plan] = await planOutputs(guard, [{ path: join(w.outDir, "x.v4"), kind: "folder" }], false);
    // "a" is written as a file, then "a/b" needs a folder at that place.
    const files = new Map([["a", bytes("file")], ["a/b", bytes("inner")]]);
    await expect(writeFolder(plan!, files)).rejects.toThrow(SafetyError);
    await expect(writeFolder(plan!, files)).rejects.toThrow(/a\/b needs a folder where "a" is not one; nothing was written/);
    expect(await readdir(w.outDir)).toEqual([]); // no temporary folder left behind
  });

  test("a .. in an operand is resolved on the real path, not by dropping the name before it", async () => {
    const w = await workspace();
    const deep = join(w.root, "deep");
    await mkdir(join(deep, "sub"), { recursive: true });
    const report = join(deep, "report.json"); // a card, and the real place of the --report below
    await writeFile(report, JSON.stringify(v3({ name: "Report" })));
    await symlink(join(deep, "sub"), join(w.root, "lnk")); // lnk/.. is deep/, not the folder holding lnk
    const r = await cliKeeping([...all(w), report], "upgrade", w.files.plain, report, "-o", w.outDir, "--report", `${w.root}/lnk/../report.json` /* join() would drop the name before the .. */);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run, nothing was written:\n.*deep\/report\.json: is an input/);
  });

  test("a card folder reached through a link and .. is found where the system finds it", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const real = join(w.root, "four.v4");
    await mkdir(join(real, ".inner")); // the folder the link points into
    const holder = join(w.root, "holder");
    await mkdir(holder);
    await symlink(join(real, ".inner"), join(holder, "lnk"));
    await symlink(holder, join(w.root, "a")); // a is a link: "a/lnk/.." is the card folder, "a" itself is not
    const r = await cliKeeping([...all(w), ...(await treeFiles(real))], "pack", `${w.root}/a/lnk/..`, "-o", join(w.root, "packed"));
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(await readdir(join(w.root, "packed"))).toEqual(["four.json"].map((n) => n.replace(/\.json$/, ".v4.json")));
  });
});

describe("pack's read problems", () => {
  test.skipIf(process.platform === "win32")("a FIFO in a card folder is a not-a-file problem and is never opened", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const dir = join(w.root, "four.v4");
    execFileSync("mkfifo", [join(dir, "notes")]);
    const r = await cliKeeping([...all(w), ...(await treeFiles(dir))], "pack", dir, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${dir}: failed: the folder has 1 problem\n  notes: notes is neither a file nor a folder [not-a-file]\n`);
    expect(await readdir(w.root)).not.toContain("out");
  });
});

describe("--image and the order of refusals (phase 8 §4.4 item 4)", () => {
  const face = () => makePng([textChunk("Comment", "face")]);

  test("an --image reached through a link, or by a hard link, is refused as an input: no output may be the file itself", async () => {
    const w = await workspace();
    const real = join(w.outDir, "pic.v4+v31.png"); // where upgrade would write pic.png's output
    await mkdir(w.outDir);
    await writeFile(real, face());
    const viaLink = join(w.root, "face-link.png");
    const viaHard = join(w.root, "face-hard.png");
    await symlink(real, viaLink);
    await link(real, viaHard);
    for (const image of [viaLink, viaHard]) {
      const r = await cliKeeping([...all(w), real, image], "upgrade", w.files.pic, "-o", w.outDir, "--image", image, "--force");
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:\n.*pic\.v4\+v31\.png: is an input/);
    }
  });

  test("refused outputs are listed in the order of the operands", async () => {
    const w = await workspace();
    const first = await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.outDir);
    expect(first.code).toBe(0);
    const order = async (...operands: string[]) => {
      const r = await cliKeeping(all(w), "upgrade", ...operands, "-o", w.outDir);
      expect(r.code).toBe(1);
      return [...r.err.matchAll(/^.*\/(pic|plain)\.v4\+?\w*\.\w+: exists \(use --force to replace an earlier output\)$/gm)].map((m) => m[1]);
    };
    expect(await order(w.files.pic, w.files.plain)).toEqual(["pic", "plain"]);
    expect(await order(w.files.plain, w.files.pic)).toEqual(["plain", "pic"]);
  });
});
