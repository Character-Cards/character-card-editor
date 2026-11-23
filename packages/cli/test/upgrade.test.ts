import { describe, expect, test } from "vitest";
import { chmod, link, mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, snapshot, v3, v4File, workspace } from "./helpers.ts";

const read = async (p: string) => JSON.parse(await readFile(p, "utf8")) as JsonObject;
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

describe("upgrade", () => {
  test("default: judgements skip the card (exit 2)", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir);
    expect(r.code).toBe(2);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4+v31.png", "plain.v4.json"]);
    expect(r.out + r.err).toMatch(/adult\.json: skipped, 1 judgement/);
  });

  test("accept and reject", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.adult, "-o", w.outDir, "--guesses", "accept")).code).toBe(0);
    const accepted = await read(join(w.outDir, "adult.v4.json"));
    expect(dataOf(accepted).rating).toBe("adult");
    expect((dataOf(accepted).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: "adult.json", form: "v3", converter: "0.1.0" } });
    expect((await cliKeeping(all(w), "upgrade", w.files.adult, "-o", w.outDir, "--guesses", "reject", "--force")).code).toBe(0);
    expect("rating" in dataOf(await read(join(w.outDir, "adult.v4.json")))).toBe(false);
  });

  test("outputs re-read as V4 with nothing left to change", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    for (const name of await readdir(w.outDir)) {
      const again = liftFile(new Uint8Array(await readFile(join(w.outDir, name))), name);
      expect(again.report.form).toBe("v4");
      expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    }
  });

  test("writing beside the inputs is allowed and leaves them alone", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept")).code).toBe(0);
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4+v31.png", "plain.json", "plain.v4.json"]);
  });

  test("a symlink trap refuses the whole run", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir); // creates out/
    const trap = join(w.outDir, "plain.v4.json");
    await symlink(w.files.plain, trap);
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept", "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run, nothing was written/);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4+v31.png", "plain.v4.json"]);
  });

  test("a hard-link trap refuses the whole run", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir);
    await link(w.files.plain, join(w.outDir, "plain.v4.json"));
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run/);
  });

  test("two file operands mapping to one output fail only those two cards", async () => {
    const w = await workspace();
    const other = join(w.root, "in2");
    await mkdir(other);
    const twin = join(other, "plain.json");
    await writeFile(twin, await readFile(w.files.plain));
    const r = await cliKeeping([...all(w), twin], "upgrade", w.files.plain, twin, w.files.pic, "-o", w.outDir);
    expect(r.code).toBe(1);
    const collided = r.out.split("\n").filter((l) => /more than one output/.test(l));
    expect(collided).toHaveLength(2);
    for (const line of collided) expect(line).toContain(`from ${w.files.plain}, ${twin}`);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("directory operands keep their sub-folders under -o, so duplicate names don't collide", async () => {
    const w = await workspace();
    const lib = join(w.root, "lib");
    const a = join(lib, "a", "Alice.json");
    const b = join(lib, "b", "Alice.json");
    const top = join(lib, "Top.json");
    await mkdir(join(lib, "a"), { recursive: true });
    await mkdir(join(lib, "b"));
    await writeFile(a, JSON.stringify(v3({ name: "A" })));
    await writeFile(b, JSON.stringify(v3({ name: "B" })));
    await writeFile(top, JSON.stringify(v3({ name: "T" })));
    const r = await cliKeeping([...all(w), a, b, top], "upgrade", "-r", lib, w.files.plain, "-o", w.outDir);
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir, { recursive: true })).sort()).toEqual(["Top.v4.json", "a", "a/Alice.v4.json", "b", "b/Alice.v4.json", "plain.v4.json"]);
    expect(dataOf(await read(join(w.outDir, "a", "Alice.v4.json"))).name).toBe("A");
    expect(dataOf(await read(join(w.outDir, "b", "Alice.v4.json"))).name).toBe("B");
  });

  test("a collision left after mirroring fails only the colliding cards, naming both inputs", async () => {
    const w = await workspace();
    const pic = join(w.inDir, "plain.png");
    await writeFile(pic, makePng([cardChunk("ccv3", v3({ name: "P" }))]));
    const r = await cliKeeping([...all(w), pic], "upgrade", w.inDir, "-o", w.outDir, "--format", "json", "--guesses", "accept");
    expect(r.code).toBe(1);
    const lines = r.out.split("\n");
    for (const input of [w.files.plain, pic]) {
      const line = lines.find((l) => l.startsWith(`${input}: failed: `));
      expect(line).toContain(`more than one output would be written here (from ${w.files.plain}, ${pic})`);
    }
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4.json"]);
  });

  test("mirrored folders are checked too, and a refused run creates none of them", async () => {
    const w = await workspace();
    const sub = join(w.inDir, "sub");
    await mkdir(sub);
    const deep = join(sub, "deep.json");
    await writeFile(deep, JSON.stringify(v3({ name: "D" })));
    const refused = await cliKeeping([...all(w), deep], "upgrade", "-r", w.inDir, "-o", w.outDir, "--report", deep);
    expect(refused.code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
    await mkdir(join(w.outDir, "sub"), { recursive: true });
    await symlink(deep, join(w.outDir, "sub", "deep.v4.json"));
    const trapped = await cliKeeping([...all(w), deep], "upgrade", "-r", w.inDir, "-o", w.outDir, "--force", "--guesses", "accept");
    expect(trapped.code).toBe(1);
    expect(trapped.err).toMatch(/refusing to run.*\n.*sub\/deep\.v4\.json: is a link to an input/);
    expect(await readdir(w.outDir, { recursive: true })).toEqual(["sub", "sub/deep.v4.json"]);
  });

  test("existing outputs need --force", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir)).code).toBe(1);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--force")).code).toBe(0);
  });

  test("report", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--report", w.files.plain)).code).toBe(1);
    const report = join(w.outDir, "report.json");
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--report", report, "--force")).code).toBe(0);
    const parsed = await read(report);
    expect((parsed.items as JsonObject[])[0]).toMatchObject({ input: w.files.plain, status: "written", form: "v3" });
    const md = join(w.outDir, "report.md");
    await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--report", md, "--force");
    expect(await readFile(md, "utf8")).toContain("| kind | step | path | message |");
  });

  test("option values are checked before anything is read or written", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--target", "v5")).err).toMatch(/--target v5 is not one of v4, v4\+v31, v31/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--v4-only", "lose")).err).toMatch(/--v4-only lose is not one of keep, drop/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--decisions", join(w.root, "d.json"))).err).toMatch(/--decisions .*d\.json: .*no such file.*nothing was written/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain)).code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
  });

  test("one bad file doesn't stop the rest", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cliKeeping([...all(w), bad], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"]);
  });

  test("a missing operand is reported and the rest are still written", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", join(w.root, "nope.json"), w.files.plain, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.err + r.out).toMatch(/nope\.json/);
    expect(await readdir(w.outDir)).toEqual(["plain.v4.json"]);
  });

  test("no card files found", async () => {
    const w = await workspace();
    const empty = join(w.root, "empty");
    await mkdir(empty);
    const r = await cliKeeping(all(w), "upgrade", empty, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/no card files found/);
  });

  test("a WriteError on one card is reported, the others are still written (exit 1)", async () => {
    const w = await workspace();
    // plain.json has no picture, so PNG output is a WriteError ("no-image"); pic.png can be written as PNG.
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--format", "png");
    expect(r.code).toBe(1);
    expect(r.out + r.err).toMatch(/plain\.json: failed: .*picture/);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("an unwritable output folder is a per-card failure, not a crash (exit 1)", async () => {
    const w = await workspace();
    await mkdir(w.outDir);
    await chmod(w.outDir, 0o500);
    try {
      const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir);
      // Running as root ignores directory modes; then the write simply succeeds.
      if (process.getuid?.() !== 0) {
        expect(r.code).toBe(1);
        expect(r.out + r.err).toMatch(/plain\.json: failed/);
      }
    } finally {
      await chmod(w.outDir, 0o700);
    }
  });

  test("--format json for a picture; --no-provenance", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "json", "--no-provenance")).code).toBe(0);
    const doc = await read(join(w.outDir, "pic.v4.json"));
    expect((dataOf(doc).extensions as JsonObject).ccedit).toBeUndefined();
  });

  test("output names: APNG keeps .png, lorebooks are always .json, CHARX keeps .charx", async () => {
    const w = await workspace();
    const apng = join(w.inDir, "anim.png");
    await writeFile(apng, makePng([cardChunk("ccv3", v3({ name: "Anim" }))], { apng: true }));
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ name: "Book", entries: [] }));
    await cliKeeping([...all(w), apng, book], "upgrade", w.files.pic, "-o", w.root, "--format", "charx");
    const charx = join(w.inDir, "box.charx");
    await link(join(w.root, "pic.v4+v31.charx"), charx);
    const r = await cliKeeping([...all(w), apng, book, charx], "upgrade", apng, book, charx, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["anim.v4+v31.png", "book.v4.json", "box.v4+v31.charx"]);
    const forced = await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--format", "png", "--force");
    expect(forced.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["anim.v4+v31.png", "book.v4.json", "box.v4+v31.charx"]);
  });

  test("--force never replaces a same-named file that isn't an earlier ccedit output", async () => {
    const w = await workspace();
    await mkdir(w.outDir);
    await writeFile(join(w.outDir, "plain.v4.json"), "mine");
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--force");
    expect(r.code).toBe(1);
    expect(r.out + r.err).toMatch(/not an earlier ccedit output/);
    expect(await readFile(join(w.outDir, "plain.v4.json"), "utf8")).toBe("mine");
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4+v31.png", "plain.v4.json"]);
  });

  test("a refused run creates no directories", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", join(w.root, "a", "b"), "--report", w.files.plain);
    expect(r.code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
  });

  test("-o naming an existing file is a clean refusal", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.files.plain);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/not a directory/);
  });

  test("re-running in place skips earlier outputs, and --force replaces only them", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept")).code).toBe(0);
    const outputs = ["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"].map((n) => join(w.inDir, n));
    const inodes = async () => Promise.all(outputs.map(async (p) => (await stat(p)).ino));
    const first = await snapshot(outputs);
    const firstInodes = await inodes();
    const again = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
    expect(again.code).toBe(1);
    expect(again.out).toMatch(/plain\.v4\.json: skipped, an earlier ccedit output/);
    expect(again.err).toMatch(/refusing to run, nothing was written:[\s\S]*plain\.v4\.json: exists \(use --force/);
    const forced = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
    expect(forced.code).toBe(0);
    expect(forced.out.match(/skipped, an earlier ccedit output/g)).toHaveLength(3);
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4+v31.png", "plain.json", "plain.v4.json"]);
    const second = await snapshot(outputs);
    expect(second.map((s) => s.sha)).toEqual(first.map((s) => s.sha)); // same bytes ...
    for (const [i, ino] of (await inodes()).entries()) expect(ino).not.toBe(firstInodes[i]); // ... in new files
  });

  test("an earlier output named as a file operand stays an input and is protected", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.inDir);
    const earlier = join(w.inDir, "plain.v4.json");
    const r = await cliKeeping([...all(w), earlier], "upgrade", w.files.plain, earlier, "-o", w.inDir, "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/plain\.v4\.json: is an input/);
    expect(r.err).toMatch(/Some inputs are earlier ccedit outputs/);
  });

  describe("a file operand inside a directory operand is always an input, whatever the order", () => {
    const setup = async () => {
      const w = await workspace();
      const p1 = join(w.root, "p1");
      await mkdir(p1);
      const alice = join(p1, "Alice.json");
      await writeFile(alice, JSON.stringify(v3({ name: "Alice" })));
      await cliKeeping([...all(w), alice], "upgrade", alice, "-o", p1); // p1/Alice.v4.json, an earlier output
      const earlier = join(p1, "Alice.v4.json");
      return { w, p1, alice, earlier };
    };
    const identity = async (p: string) => {
      const s = await stat(p);
      return { ino: s.ino, mtime: s.mtimeMs };
    };
    test("directory first, then the file itself", async () => {
      const { w, p1, alice, earlier } = await setup();
      const before = await identity(earlier);
      const r = await cliKeeping([...all(w), alice, earlier], "upgrade", p1, earlier, "-o", p1, "--force");
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:[\s\S]*Alice\.v4\.json: is an input/);
      expect(r.out).not.toMatch(/skipped/);
      expect(await identity(earlier)).toEqual(before);
    });
    test("directory first, then a symlink to the file", async () => {
      const { w, p1, alice, earlier } = await setup();
      const viaLink = join(w.root, "elsewhere.v4.json");
      await symlink(earlier, viaLink);
      const before = await identity(earlier);
      const r = await cliKeeping([...all(w), alice, earlier], "upgrade", p1, viaLink, "-o", p1, "--force");
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:[\s\S]*Alice\.v4\.json: is an input/);
      expect(await identity(earlier)).toEqual(before);
    });
  });

  test("nothing left to upgrade still writes the requested report", async () => {
    const w = await workspace();
    const done = join(w.root, "done");
    await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", done);
    const outputs = [join(done, "pic.v4+v31.png"), join(done, "plain.v4.json")];
    const report = join(w.root, "report.json");
    const r = await cliKeeping([...all(w), ...outputs], "upgrade", done, "-o", done, "--report", report);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/nothing to upgrade/);
    expect(await read(report)).toMatchObject({ tool: "ccedit", items: [], skippedEarlierOutputs: outputs });
    const md = join(w.root, "report.md");
    await cliKeeping([...all(w), ...outputs], "upgrade", done, "-o", done, "--report", md);
    expect(await readFile(md, "utf8")).toMatch(/Nothing was upgraded[\s\S]*Skipped: earlier ccedit outputs[\s\S]*plain\.v4\.json/);
  });

  test("a renamed earlier output (provenance, but not a .v4. name) found in a directory is upgraded as an input", async () => {
    const w = await workspace();
    const lib = join(w.root, "lib");
    await mkdir(lib);
    const bob = join(lib, "Bob.json");
    await v4File(bob, (data) => {
      data.name = "Bob";
      data.extensions = { ccedit: { source: { fileName: "old.json", form: "v3" } } };
    });
    const r = await cliKeeping([...all(w), bob], "upgrade", lib, "-o", lib);
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/skipped/);
    expect(r.out).toContain(`${bob} → `);
    expect((await readdir(lib)).sort()).toEqual(["Bob.json", "Bob.v4.json"]);
    const own = (dataOf(await read(join(lib, "Bob.v4.json"))).extensions as JsonObject).ccedit as JsonObject;
    expect(own.source).toMatchObject({ fileName: "Bob.json", form: "v4" });
  });

  test("a .v4. name without provenance found in a directory is an input: upgraded, and protected as one", async () => {
    const w = await workspace();
    const lib = join(w.root, "lib");
    await mkdir(lib);
    const named = join(lib, "Bob.v4.json");
    await v4File(named, (data) => {
      data.name = "Named";
    });
    const alone = await cliKeeping([...all(w), named], "upgrade", lib, "-o", lib);
    expect(alone.code).toBe(0);
    expect(alone.out).not.toMatch(/skipped/);
    expect((await readdir(lib)).sort()).toEqual(["Bob.v4.json", "Bob.v4.v4.json"]);
    // Bob.json's output name is Bob.v4.json, which is an input here: the whole run is refused.
    const bob = join(lib, "Bob.json");
    await writeFile(bob, JSON.stringify(v3({ name: "Bob" })));
    const refused = await cliKeeping([...all(w), named, bob], "upgrade", lib, "-o", lib, "--force");
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/refusing to run, nothing was written:[\s\S]*Bob\.v4\.json: is an input/);
    expect((await readdir(lib)).sort()).toEqual(["Bob.json", "Bob.v4.json", "Bob.v4.v4.json"]);
  });

  test("a failed write leaves no temp files behind", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir);
    await chmod(w.outDir, 0o500);
    try {
      const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--force");
      expect(r.code).toBe(1);
    } finally {
      await chmod(w.outDir, 0o700);
    }
    expect(await readdir(w.outDir)).toEqual(["plain.v4.json"]);
  });
});
