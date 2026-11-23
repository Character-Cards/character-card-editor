import { describe, expect, test } from "vitest";
import { chmod, link, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, v3, workspace } from "./helpers.ts";

const read = async (p: string) => JSON.parse(await readFile(p, "utf8")) as JsonObject;
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

describe("upgrade", () => {
  test("default: judgements skip the card (exit 2)", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir);
    expect(r.code).toBe(2);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4.png", "plain.v4.json"]);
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
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4.png", "plain.json", "plain.v4.json"]);
  });

  test("a symlink trap refuses the whole run", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir); // creates out/
    const trap = join(w.outDir, "plain.v4.json");
    await symlink(w.files.plain, trap);
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept", "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run, nothing was written/);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4.png", "plain.v4.json"]);
  });

  test("a hard-link trap refuses the whole run", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir);
    await link(w.files.plain, join(w.outDir, "plain.v4.json"));
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/refusing to run/);
  });

  test("two inputs mapping to one output refuse the run", async () => {
    const w = await workspace();
    const other = join(w.root, "in2");
    await mkdir(other);
    await writeFile(join(other, "plain.json"), await readFile(w.files.plain));
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, join(other, "plain.json"), "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/more than one output/);
    expect(await readdir(w.root)).not.toContain("out");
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

  test("not yet available options", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--target", "v31")).err).toMatch(/not available yet/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--decisions", "d.json")).err).toMatch(/not available yet/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain)).code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
  });

  test("one bad file doesn't stop the rest", async () => {
    const w = await workspace();
    const bad = join(w.inDir, "bad.json");
    await writeFile(bad, "{nope");
    const r = await cliKeeping([...all(w), bad], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4.png", "plain.v4.json"]);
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
    expect(await readdir(w.outDir)).toEqual(["pic.v4.png"]);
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
    await link(join(w.root, "pic.v4.charx"), charx);
    const r = await cliKeeping([...all(w), apng, book, charx], "upgrade", apng, book, charx, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["anim.v4.png", "book.v4.json", "box.v4.charx"]);
    const forced = await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--format", "png", "--force");
    expect(forced.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["anim.v4.png", "book.v4.json", "box.v4.charx"]);
  });

  test("--force never replaces a same-named file that isn't an earlier ccedit output", async () => {
    const w = await workspace();
    await mkdir(w.outDir);
    await writeFile(join(w.outDir, "plain.v4.json"), "mine");
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--force");
    expect(r.code).toBe(1);
    expect(r.out + r.err).toMatch(/not an earlier ccedit output/);
    expect(await readFile(join(w.outDir, "plain.v4.json"), "utf8")).toBe("mine");
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4.png", "plain.v4.json"]);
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

  test("re-running in place explains that earlier outputs are among the inputs", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/earlier \.v4 outputs/);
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
