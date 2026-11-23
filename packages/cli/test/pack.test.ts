import { describe, expect, test } from "vitest";
import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CORE_VERSION, folderDigest, liftFile, textChunk, unpack, type Change, type JsonObject } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, readTree, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const ls = (p: string) => readdir(p).then((n) => n.sort(), () => []);
const sourceOf = (bytes: Uint8Array) => {
  const doc = unpack(bytes).chosen.json as JsonObject;
  return (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).source;
};

/** A workspace with folders/pic.v4 (a PNG card) and folders/four.v4 (a JSON card), both unpacked by the CLI. */
async function folders() {
  const w = await workspace();
  const four = join(w.inDir, "four.json");
  await v4File(four, (d) => void (d.description = "Four's description"));
  const dir = join(w.root, "folders");
  expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", dir, "--format", "folder")).code).toBe(0);
  expect((await cliKeeping([four], "unpack", four, "-o", dir)).code).toBe(0);
  const pic = join(dir, "pic.v4");
  const json = join(dir, "four.v4");
  const inputs = async () => [...all(w), four, ...(await treeFiles(dir))];
  return { w, four, dir, pic, json, inputs };
}

describe("pack", () => {
  test("a folder packs back to what a direct upgrade writes; provenance names the folder and its digest", async () => {
    const { w, pic, inputs } = await folders();
    const direct = join(w.root, "direct");
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", direct, "--no-provenance")).code).toBe(0);
    const r = await cliKeeping(await inputs(), "pack", pic, "-o", w.outDir, "--no-provenance");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${pic} → ${join(w.outDir, "pic.v4+v31.png")}`);
    expect(await bytesOf(join(w.outDir, "pic.v4+v31.png"))).toEqual(await bytesOf(join(direct, "pic.v4+v31.png")));
    const again = await cliKeeping(await inputs(), "pack", pic, "-o", join(w.root, "prov"));
    expect(again.code).toBe(0);
    expect(sourceOf(await bytesOf(join(w.root, "prov", "pic.v4+v31.png")))).toEqual({ sha256: await folderDigest(await readTree(pic)), fileName: "pic.v4", form: "v4", converter: CORE_VERSION });
  });

  test("the output is named as a direct export: one trailing .v4 left out; a later export -r skips it as an earlier output", async () => {
    const { w, four, json, inputs } = await folders();
    const direct = join(w.root, "direct");
    expect((await cliKeeping(await inputs(), "export", four, "-o", direct)).code).toBe(0);
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(await ls(direct));
    expect(await ls(w.outDir)).toEqual(["four.v4.json"]);
    // The provenance names the folder (four.v4), whose stem is the output's: an earlier output to export.
    const again = await cliKeeping([...(await inputs()), join(w.outDir, "four.v4.json")], "export", w.outDir, "-r", "-o", w.outDir);
    expect(again.code).toBe(0);
    expect(again.out).toContain(`${join(w.outDir, "four.v4.json")}: skipped, an earlier ccedit output`);
    expect(await ls(w.outDir)).toEqual(["four.v4.json"]);
    // A hand-made folder without .v4 keeps its whole name.
    const mine = join(w.root, "mycard");
    await cp(json, mine, { recursive: true });
    expect((await cliKeeping([...(await inputs()), ...(await treeFiles(mine))], "pack", mine, "-o", w.outDir, "--target", "v31")).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["four.v4.json", "mycard.v31.json"]);
    expect(sourceOf(await bytesOf(join(w.outDir, "four.v4.json")))).toMatchObject({ fileName: "four.v4" });
  });

  test("--format same is the recorded container; --format and --target choose another", async () => {
    const { w, json, inputs } = await folders();
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--format", "charx", "--target", "v31")).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["four.v31.charx", "four.v4.json"]);
    expect(liftFile(await bytesOf(join(w.outDir, "four.v4.json")), "x.json").doc.data).toMatchObject({ description: "Four's description" });
    const bad = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--format", "folder");
    expect(bad.code).toBe(1);
    expect(bad.err).toBe("pack: --format folder is not one of same, json, png, charx\n");
  });

  test("--force replaces only an earlier output of the same folder", async () => {
    const { w, json, inputs } = await folders();
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    const out = join(w.outDir, "four.v4.json");
    const exists = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir);
    expect(exists.code).toBe(1);
    expect(exists.err).toMatch(/four\.v4\.json: exists \(use --force/);
    await writeFile(join(json, "text", "description.md"), "Changed\n");
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--force")).code).toBe(0);
    expect(liftFile(await bytesOf(out), "x.json").doc.data).toMatchObject({ description: "Changed" });
    // Folder x.v4's output name holds an earlier output whose provenance names four.v4: not replaced.
    const x = join(w.root, "other", "x.v4");
    await cp(json, x, { recursive: true });
    await writeFile(join(w.outDir, "x.v4.json"), await readFile(out));
    const refused = await cliKeeping([...(await inputs()), ...(await treeFiles(x))], "pack", x, "-o", w.outDir, "--force");
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/x\.v4\.json exists and is not an earlier ccedit output of x\.v4; not replaced/);
    expect(await readFile(join(w.outDir, "x.v4.json"))).toEqual(await readFile(out));
  });

  test("-o inside a folder being packed is refused before anything is written", async () => {
    const { w, pic, json, inputs } = await folders();
    for (const out of [join(pic, "out"), pic]) {
      const r = await cliKeeping(await inputs(), "pack", pic, json, "-o", out);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:\n.*is inside a folder being packed/);
    }
    const report = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--report", join(json, "r.json"));
    expect(report.code).toBe(1);
    expect(report.err).toMatch(/refusing to run, nothing was written:\n.*is inside a folder being packed/);
    expect(await ls(join(pic, "out"))).toEqual([]);
    expect(await ls(w.outDir)).toEqual([]);
  });

  test("a folder with problems lists every one, writes nothing for it, and the batch goes on", async () => {
    const { w, pic, json, inputs } = await folders();
    await writeFile(join(json, "notes.txt"), "stray");
    await rm(join(json, "text", "description.md"));
    const report = join(w.root, "r.md");
    const r = await cliKeeping(await inputs(), "pack", json, pic, "-o", w.outDir, "--report", report);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${json}: failed: the folder has 2 problems`);
    expect(r.out).toMatch(/ {2}card\.json: .*text\/description\.md, which is missing\. \[missing-file\]/);
    expect(r.out).toMatch(/ {2}notes\.txt: .* \[stray-file\]/);
    expect(await ls(w.outDir)).toEqual(["pic.v4+v31.png"]);
    expect(await readFile(report, "utf8")).toContain("- problem notes.txt:");
  });

  test("-r packs every card folder under a directory, keeping sub-folders; dot entries change nothing", async () => {
    const { w, dir, pic, inputs } = await folders();
    await mkdir(join(dir, "deeper"));
    await rename(join(dir, "four.v4"), join(dir, "deeper", "four.v4"));
    const before = await folderDigest(await readTree(pic));
    await mkdir(join(pic, ".git"));
    await writeFile(join(pic, ".git", "HEAD"), "ref");
    await writeFile(join(pic, ".DS_Store"), "x");
    const r = await cliKeeping(await inputs(), "pack", dir, "-r", "-o", w.outDir);
    expect(r.code).toBe(0);
    expect(await treeFiles(w.outDir)).toEqual([join(w.outDir, "deeper", "four.v4.json"), join(w.outDir, "pic.v4+v31.png")]);
    expect((sourceOf(await bytesOf(join(w.outDir, "pic.v4+v31.png"))) as JsonObject).sha256).toBe(before);
    const none = await cliKeeping(await inputs(), "pack", w.inDir, "-r", "-o", w.outDir);
    expect(none.code).toBe(1);
    expect(none.out).toMatch(/in: failed: no card folder \(holding ccedit-folder\.json\) found under it/);
  });

  test("links are never followed: a linked file inside, a linked folder given, a linked folder under -r", async () => {
    const { w, dir, pic, json, inputs } = await folders();
    const outside = join(w.root, "outside.md");
    await writeFile(outside, "secret\n");
    await rm(join(json, "text", "description.md"));
    await symlink(outside, join(json, "text", "description.md"));
    const linkedFolder = join(w.root, "linked.v4");
    await symlink(pic, linkedFolder);
    const r = await cliKeeping([...(await inputs()), outside], "pack", json, linkedFolder, "-o", w.outDir);
    expect(r.code).toBe(1);
    // The link is not read, so card.json also points to a missing file: both are listed.
    expect(r.out).toMatch(/four\.v4: failed: the folder has 2 problems\n {2}text\/description\.md: .*a link; links in a card folder are not followed .*\[link\]\n {2}card\.json: .*\[missing-file\]/);
    expect(r.out).toMatch(/linked\.v4: failed: a link; give the folder itself/);
    const dotted = await cliKeeping([...(await inputs()), outside], "pack", `${linkedFolder}/.`, "-o", w.outDir);
    expect(dotted.code).toBe(1);
    expect(dotted.out).toMatch(/failed: a link; give the folder itself/);
    expect(await ls(w.outDir)).toEqual([]);
    await symlink(pic, join(dir, "also.v4"));
    const walked = await cliKeeping([...(await inputs()), outside], "pack", dir, "-r", "-o", w.outDir);
    expect(walked.code).toBe(1);
    expect(walked.out).toMatch(/four\.v4: failed: the folder has 2 problems/); // the folder broken above
    expect(walked.out).not.toContain("also.v4");
    expect(await ls(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("--image: the picture is set or replaced; refused with two folders or where the output can't hold it", async () => {
    const { w, pic, json, inputs } = await folders();
    const image = join(w.root, "face.png");
    const face = makePng([textChunk("Comment", "face")]);
    await writeFile(image, face);
    const keep = async () => [...(await inputs()), image];
    const two = await cliKeeping(await keep(), "pack", pic, json, "-o", w.outDir, "--image", image);
    expect(two.code).toBe(1);
    expect(two.err).toBe("pack: --image sets one card's picture; give one input\n");
    const noPlace = await cliKeeping(await keep(), "pack", json, "-o", w.outDir, "--image", image);
    expect(noPlace.out).toMatch(/four\.v4: failed: --image: json output has no place for the picture; use --format png/);
    const report = join(w.root, "r.json");
    expect((await cliKeeping(await keep(), "pack", json, "-o", w.outDir, "--image", image, "--format", "png", "--report", report)).code).toBe(0);
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: Change[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "cli.image").map((c) => c.message)).toEqual(["picture added from face.png"]);
    expect(liftFile(await bytesOf(join(w.outDir, "four.v4+v31.png")), "x.png").binaries.image).toEqual(face);
    expect((await cliKeeping(await keep(), "pack", pic, "-o", w.outDir, "--image", image)).out).toContain("pic.v4+v31.png");
    expect(await ls(w.outDir)).toEqual(["four.v4+v31.png", "pic.v4+v31.png"]);
  });

  test("a lorebook folder packs as lorebook-v4 provenance, in the .json container", async () => {
    const w = await workspace();
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ spec: "lorebook_v3", data: { name: "B", entries: [] } }));
    const dir = join(w.root, "folders");
    expect((await cliKeeping([book], "upgrade", book, "-o", dir, "--format", "folder")).code).toBe(0);
    const folder = join(dir, "book.v4");
    const r = await cliKeeping([book, ...(await treeFiles(dir))], "pack", folder, "-o", w.outDir, "--format", "same");
    expect(r.code).toBe(0);
    const [name] = await ls(w.outDir);
    expect(name).toMatch(/\.json$/);
    expect(sourceOf(await bytesOf(join(w.outDir, name!)))).toMatchObject({ form: "lorebook-v4", fileName: "book.v4" });
  });
});
