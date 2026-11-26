import { describe, expect, test } from "vitest";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { textChunk } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, treeFiles, v3, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const ls = (p: string) => readdir(p).then((n) => n.sort(), () => []);

/** folders/four.v4 (a JSON card) and folders/pic.v4 (a PNG card with a picture), made by the CLI. */
async function folders() {
  const w = await workspace();
  const four = join(w.inDir, "four.json");
  await v4File(four, (d) => void (d.description = "Four's description"));
  const dir = join(w.root, "folders");
  expect((await cliKeeping([...all(w), four], "upgrade", w.files.pic, "-o", dir, "--format", "folder")).code).toBe(0);
  expect((await cliKeeping([...all(w), four], "unpack", four, "-o", dir)).code).toBe(0);
  const inputs = async () => [...all(w), four, ...(await treeFiles(dir))];
  return { w, four, dir, pic: join(dir, "pic.v4"), json: join(dir, "four.v4"), inputs };
}

describe("a card folder given as an operand is not read as card files", () => {
  test("export and upgrade refuse it and write nothing", async () => {
    const { w, json, inputs } = await folders();
    for (const command of ["export", "upgrade"]) {
      const r = await cliKeeping(await inputs(), command, json, "-o", w.outDir);
      expect(r.code).toBe(1);
      expect(r.err).toContain(`${json}: error: a card folder; use ccedit pack (or ccedit diff)`);
      expect(await ls(w.outDir)).toEqual([]);
    }
  });

  test("inspect and validate refuse it", async () => {
    const { json, inputs } = await folders();
    for (const command of ["inspect", "validate"]) {
      const r = await cliKeeping(await inputs(), command, json);
      expect(r.code).toBe(1);
      expect(r.out + r.err).toContain("a card folder; use ccedit pack (or ccedit diff)");
    }
  });

  test("-r does not search dot folders, such as a leftover temporary folder", async () => {
    const { w, four, inputs } = await folders();
    const tree = join(w.root, "tree");
    await mkdir(join(tree, ".four.v4.abc123.tmp"), { recursive: true });
    await cp(four, join(tree, ".four.v4.abc123.tmp", "left.json"));
    await cp(four, join(tree, "kept.json"));
    const r = await cliKeeping([...(await inputs()), join(tree, "kept.json")], "export", tree, "-r", "-o", w.outDir);
    expect(r.code).toBe(0);
    expect(await treeFiles(w.outDir)).toEqual([join(w.outDir, "kept.v4.json")]);
  });
});

describe("a picture is never dropped silently", () => {
  const face = () => makePng([textChunk("Comment", "face")]);

  test("unpack --image is refused where the card's own container has no place for the picture", async () => {
    const w = await workspace();
    const image = join(w.root, "face.png");
    await writeFile(image, face());
    const json = join(w.inDir, "four.json");
    // An empty assets list: no icon at all. (No list at all would mean the picture is the main icon, which a CHARX keeps.)
    await v4File(json, (d) => void (d.assets = []));
    const charxDir = join(w.root, "charx");
    expect((await cliKeeping([json], "export", json, "-o", charxDir, "--format", "charx", "--target", "v4")).code).toBe(0);
    const charx = (await treeFiles(charxDir))[0]!;
    for (const input of [json, charx]) {
      const r = await cliKeeping([json, charx, image], "unpack", input, "-o", w.outDir, "--image", image);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/failed: --image: (json|charx) output has no place|failed: --image: CHARX keeps a picture only/);
      expect(await ls(w.outDir)).toEqual([]);
    }
  });

  test("pack fails a folder whose picture.png its output container can't hold, and says --format png", async () => {
    const { w, pic, inputs } = await folders();
    const meta = join(pic, "ccedit-folder.json");
    await writeFile(meta, (await readFile(meta, "utf8")).replace('"container": "png"', '"container": "json"'));
    expect(await readFile(meta, "utf8")).toContain('"container": "json"');
    const r = await cliKeeping(await inputs(), "pack", pic, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toContain("the folder's picture.png has no place in json output; use --format png");
    expect(await ls(w.outDir)).toEqual([]);
    const png = await cliKeeping(await inputs(), "pack", pic, "-o", w.outDir, "--format", "png");
    expect(png.code).toBe(0);
  });
});

describe("a lorebook stored in a PNG", () => {
  test("upgrade --format folder leaves the picture out and reports the loss; pack and diff then agree", async () => {
    const w = await workspace();
    const src = join(w.inDir, "lbook.png");
    await writeFile(src, makePng([cardChunk("ccv3", { spec: "lorebook_v3", data: { name: "B", entries: [] } })]));
    const dir = join(w.root, "folders");
    const report = join(w.root, "r.json");
    const up = await cliKeeping([src], "upgrade", src, "-o", dir, "--format", "folder", "--report", report);
    expect(up.code).toBe(0);
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: { step: string; kind: string; path: string }[] }[] }).items;
    expect(items[0]!.changes).toContainEqual(expect.objectContaining({ step: "write.binaries", kind: "loss", path: "image" }));
    const folder = join(dir, "lbook.v4");
    expect(await ls(folder)).not.toContain("picture.png");
    const files = await treeFiles(dir);
    const packed = await cliKeeping([src, ...files], "pack", folder, "-o", w.outDir);
    expect(packed.code).toBe(0);
    const out = (await treeFiles(w.outDir))[0]!;
    expect((await cliKeeping([src, ...files, out], "diff", folder, out)).code).toBe(0);
  });

  test("unpack --image's refusal says to use upgrade or export --format png", async () => {
    const w = await workspace();
    const image = join(w.root, "face.png");
    await writeFile(image, makePng([textChunk("Comment", "face")]));
    const json = join(w.inDir, "four.json");
    await v4File(json);
    const r = await cliKeeping([json, image], "unpack", json, "-o", w.outDir, "--image", image);
    expect(r.out).toContain("json output has no place for the picture; use upgrade or export --format png");
  });
});

describe("--format folder, pack and diff keep a picture for every container", () => {
  test.each([["charx", "ccdefault"], ["apng", "apng"]])("a %s source round-trips: upgrade --format folder, pack, diff exit 0", async (kind) => {
    const w = await workspace();
    const src = join(w.inDir, "src.png");
    await writeFile(src, makePng([cardChunk("ccv3", v3({ name: "Anim" }))], { apng: kind === "apng" }));
    const dir = join(w.root, "folders");
    let input = src;
    if (kind === "charx") {
      expect((await cliKeeping([src], "upgrade", src, "-o", join(w.root, "cx"), "--format", "charx")).code).toBe(0);
      input = (await treeFiles(join(w.root, "cx")))[0]!;
    }
    expect((await cliKeeping([src, input], "upgrade", input, "-o", dir, "--format", "folder")).code).toBe(0);
    const folder = (await readdir(dir))[0]!;
    const files = await treeFiles(dir);
    expect((await cliKeeping([src, input, ...files], "pack", join(dir, folder), "-o", w.outDir)).code).toBe(0);
    const packed = (await treeFiles(w.outDir))[0]!;
    const d = await cliKeeping([src, input, packed, ...files], "diff", join(dir, folder), packed);
    expect(d.out + d.err).toBe("");
    expect(d.code).toBe(0);
  });
});
