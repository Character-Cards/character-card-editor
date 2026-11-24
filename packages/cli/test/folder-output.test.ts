import { describe, expect, test } from "vitest";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FOLDER_META, liftFile, packFolder, textChunk, type JsonObject } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, readTree, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const ls = (p: string) => readdir(p).then((n) => n.sort(), () => []);

describe("--format folder and unpack", () => {
  test("upgrade --format folder writes <base>.v4/ that packs back to the upgraded card, picture included", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${w.files.pic} → ${join(w.outDir, "pic.v4")}`);
    expect(await ls(w.outDir)).toEqual(["pic.v4"]); // no temporary folder left behind
    const dir = join(w.outDir, "pic.v4");
    const lifted = liftFile(await bytesOf(w.files.pic), "pic.png");
    const meta = JSON.parse(await readFile(join(dir, FOLDER_META), "utf8")) as JsonObject;
    expect(meta).toEqual({ format: 1, kind: "card", container: "png", source: { fileName: "pic.png", sha256: lifted.source.sha256 } });
    const packed = packFolder(await readTree(dir));
    expect(packed.doc).toEqual(lifted.doc);
    expect(packed.binaries.image).toEqual(lifted.binaries.image);
  });

  test("export --format folder and unpack write the same folder; --no-provenance leaves out source", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.description = "line one\nline two"));
    const inputs = [...all(w), four];
    expect((await cliKeeping(inputs, "export", four, "-o", join(w.root, "a"), "--format", "folder")).code).toBe(0);
    expect((await cliKeeping(inputs, "unpack", four, "-o", join(w.root, "b"))).code).toBe(0);
    const a = await readTree(join(w.root, "a", "four.v4"));
    expect(a).toEqual(await readTree(join(w.root, "b", "four.v4")));
    expect(new TextDecoder().decode(a.get("text/description.md"))).toBe("line one\nline two\n");
    expect(JSON.parse(new TextDecoder().decode(a.get(FOLDER_META))).container).toBe("json");
    expect((await cliKeeping(inputs, "unpack", four, "-o", join(w.root, "c"), "--no-provenance")).code).toBe(0);
    expect(JSON.parse(await readFile(join(w.root, "c", "four.v4", FOLDER_META), "utf8"))).toEqual({ format: 1, kind: "card", container: "json" });
  });

  test("unpack refuses a card that isn't V4 and goes on; unpack has no --format", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const r = await cliKeeping([...all(w), four], "unpack", w.files.plain, four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: not a V4 card; run ccedit upgrade/);
    expect(await ls(w.outDir)).toEqual(["four.v4"]);
    const bad = await cliKeeping([...all(w), four], "unpack", four, "-o", w.outDir, "--format", "png");
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/unpack: .*--format/);
  });

  test("a V3.1 target is refused before anything is written", async () => {
    const w = await workspace();
    for (const target of ["v31", "v4+v31"]) {
      const r = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder", "--target", target, "--report", join(w.outDir, "r.json"));
      expect(r.code).toBe(1);
      expect(r.err).toBe("upgrade: a folder holds V4; pack it with --target to write V3.1\n");
    }
    expect(await ls(w.outDir)).toEqual([]);
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder", "--target", "v4")).code).toBe(0);
  });

  test("a non-empty folder target is refused for that card, even with --force; an empty one is replaced", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const inputs = [...all(w), four];
    await mkdir(join(w.outDir, "pic.v4"), { recursive: true });
    await writeFile(join(w.outDir, "pic.v4", "notes.txt"), "mine");
    await mkdir(join(w.outDir, "four.v4"));
    const r = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "folder", "--force");
    expect(r.code).toBe(0);
    expect(await ls(join(w.outDir, "four.v4"))).toContain("card.json");
    const up = await cliKeeping(inputs, "upgrade", w.files.pic, w.files.plain, "-o", w.outDir, "--format", "folder", "--force");
    expect(up.code).toBe(1);
    expect(up.out).toMatch(/pic\.png: failed: .*pic\.v4: exists and is not empty; a folder is never replaced/);
    expect(up.out).toContain(`${w.files.plain} → ${join(w.outDir, "plain.v4")}`);
    expect(await ls(join(w.outDir, "pic.v4"))).toEqual(["notes.txt"]);
    expect(await readFile(join(w.outDir, "pic.v4", "notes.txt"), "utf8")).toBe("mine");
  });

  test("never through a link, never onto an input, nothing written inside a folder output", async () => {
    const w = await workspace();
    const elsewhere = join(w.root, "elsewhere");
    await mkdir(elsewhere);
    await mkdir(w.outDir);
    await symlink(elsewhere, join(w.outDir, "pic.v4"));
    const linked = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder");
    expect(linked.code).toBe(1);
    expect(linked.out).toMatch(/pic\.v4: is a link; a folder is never written through a link/);
    expect(await ls(elsewhere)).toEqual([]);
    // An input named so that its folder output would be the input itself.
    const named = join(w.inDir, "odd.v4");
    await v4File(named);
    const onto = await cliKeeping([...all(w), named], "export", named, "-o", w.inDir, "--format", "folder");
    expect(onto.code).toBe(1);
    expect(onto.err).toMatch(/refusing to run, nothing was written:\n.*odd\.v4: is an input/);
    const inside = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--format", "folder", "--report", join(w.outDir, "plain.v4", "r.json"));
    expect(inside.code).toBe(1);
    expect(inside.err).toMatch(/r\.json: is inside the folder .*plain\.v4 that this run writes/);
    expect(await ls(w.outDir)).toEqual(["pic.v4"]);
  });

  test("a card a folder can't hold exactly fails with every problem listed; the batch goes on", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.extensions = { x: { $file: "a" }, y: { $file: "b" } }));
    const good = join(w.inDir, "good.json");
    await v4File(good);
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), four, good], "unpack", four, good, "-o", w.outDir, "--report", report);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/four\.json: failed: can't be written as a folder \(2 problems\)\n  \/data\/extensions\/x: .* \[bad-marker\]\n  \/data\/extensions\/y: /);
    expect(await ls(w.outDir)).toEqual(["good.v4"]);
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { problems?: { code: string }[] }[] }).items;
    expect(items[0]!.problems?.map((p) => p.code)).toEqual(["bad-marker", "bad-marker"]);
  });

  test("--image goes into picture.png (of a card whose own container is a PNG)", async () => {
    const w = await workspace();
    const image = join(w.root, "face.png");
    const face = makePng([textChunk("Comment", "face")]);
    await writeFile(image, face);
    const r = await cliKeeping([...all(w), image], "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder", "--image", image);
    expect(r.code).toBe(0);
    expect(await bytesOf(join(w.outDir, "pic.v4", "picture.png"))).toEqual(face);
  });

  test("-r does not read the files of a card folder as cards", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.inDir, "--format", "folder")).code).toBe(0);
    const folder = await treeFiles(join(w.inDir, "pic.v4"));
    const r = await cliKeeping([...all(w), ...folder], "upgrade", w.inDir, "-r", "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"]);
  });
});
