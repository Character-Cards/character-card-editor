import { describe, expect, test } from "vitest";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, textChunk, type Change, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { readImageOption, withImage } from "../src/image.ts";
import { cliKeeping, v3, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const keywords = (png: Uint8Array) => readChunks(png).flatMap((c) => readText(c)?.keyword ?? []);
const exists = async (p: string) => readdir(p).then(() => true, () => false);

/** A picture told apart from makePng()'s by a "Comment" text chunk. */
const face = () => makePng([textChunk("Comment", "face")]);

async function setup() {
  const w = await workspace();
  const image = join(w.root, "face.png");
  await writeFile(image, face());
  const four = join(w.inDir, "four.json");
  await v4File(four);
  return { w, image, four, inputs: [...all(w), image, four] };
}

describe("readImageOption and withImage", () => {
  test("a PNG is read as a picture without its card and legacy asset chunks; anything else says why", async () => {
    const { w, image } = await setup();
    expect(keywords((await readImageOption(image)) as Uint8Array)).toEqual(["Comment"]);
    const card = join(w.root, "card.png");
    await writeFile(card, makePng([cardChunk("ccv3", v3({})), textChunk("chara-ext-asset_:x", "AAAA"), textChunk("Comment", "kept")]));
    expect(keywords((await readImageOption(card)) as Uint8Array)).toEqual(["Comment"]);
    expect(await readImageOption(w.files.plain)).toBe("not a PNG picture");
    const cut = join(w.root, "cut.png");
    await writeFile(cut, face().subarray(0, 20));
    expect(await readImageOption(cut)).toBe("The PNG picture is cut short.");
    expect(await readImageOption(join(w.root, "missing.png"))).toMatch(/ENOENT/);
  });

  test("the picture is held to the writer's chunk limit, not the reader's asset-chunk cap", { timeout: 60_000 }, async () => {
    const { w } = await setup();
    // 100,001 empty asset chunks: past the reader's 100,000, within the writer's 1,000,000 chunks.
    const many = join(w.root, "many.png");
    const chunk = textChunk("chara-ext-asset_:x", "");
    await writeFile(many, makePng([...new Array<typeof chunk>(100_001).fill(chunk), textChunk("Comment", "kept")]));
    expect(keywords((await readImageOption(many)) as Uint8Array)).toEqual(["Comment"]);
  });

  test("withImage sets the picture, keeps the assets, and records an info Change", () => {
    const pic = face();
    const asset = new Map([["embeded://x.png", new Uint8Array([1])]]);
    const added = withImage({ assets: asset }, pic, "face.png");
    expect(added.binaries).toEqual({ image: pic, assets: asset });
    expect(added.change).toMatchObject({ id: "cli.image:image", step: "cli.image", kind: "info", path: "image", message: "picture added from face.png" });
    const old = { image: new Uint8Array([9]), assets: new Map() };
    const replaced = withImage(old, pic, "face.png");
    expect(replaced.change.message).toBe("picture replaced from face.png");
    expect(old.image).toEqual(new Uint8Array([9])); // the binaries passed in are not changed
  });
});

describe("--image on upgrade and export", () => {
  test("a JSON V4 card exports as PNG with the picture; the Change shows in the report", async () => {
    const { w, image, four, inputs } = await setup();
    const report = join(w.root, "r.json");
    const r = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "png", "--image", image, "--report", report);
    expect(r.code).toBe(0);
    const png = await bytesOf(join(w.outDir, "four.v4+v31.png"));
    expect(keywords(png)).toEqual(["Comment", "ccv4", "ccv3"]);
    expect(liftFile(png, "four.v4+v31.png").report.form).toBe("v4");
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: Change[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "cli.image")).toEqual([
      expect.objectContaining({ kind: "info", message: "picture added from face.png" }),
    ]);
  });

  test("a card with a picture gets it replaced (upgrade, Markdown report)", async () => {
    const { w, image, inputs } = await setup();
    const report = join(w.root, "r.md");
    const r = await cliKeeping(inputs, "upgrade", w.files.pic, "-o", w.outDir, "--image", image, "--report", report);
    expect(r.code).toBe(0);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v4+v31.png")))).toEqual(["Comment", "ccv4", "ccv3"]);
    expect(await readFile(report, "utf8")).toContain("| info | cli.image | image | picture replaced from face.png |");
  });

  test("not a PNG, or missing: the run fails before anything is written", async () => {
    const { w, four, inputs } = await setup();
    const report = join(w.root, "r.json");
    const notPng = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "png", "--image", w.files.plain, "--report", report);
    expect(notPng.code).toBe(1);
    expect(notPng.err).toBe(`export: --image ${w.files.plain}: not a PNG picture; nothing was written\n`);
    const missing = join(w.root, "gone.png");
    const gone = await cliKeeping(inputs, "upgrade", w.files.pic, "-o", w.outDir, "--image", missing);
    expect(gone.code).toBe(1);
    expect(gone.err).toMatch(/^upgrade: --image .*gone\.png: ENOENT.*; nothing was written\n$/);
    expect(await exists(w.outDir)).toBe(false);
    expect(await readdir(w.root)).not.toContain("r.json");
  });

  test("more than one card to write is refused: two operands, or a directory holding two cards", async () => {
    const { w, image, four, inputs } = await setup();
    const two = await cliKeeping(inputs, "upgrade", w.files.pic, w.files.plain, "-o", w.outDir, "--image", image);
    expect(two.code).toBe(1);
    expect(two.err).toBe("upgrade: --image sets one card's picture; give one input\n");
    const dir = await cliKeeping(inputs, "export", w.inDir, "-o", w.outDir, "--format", "png", "--image", image);
    expect(dir.err).toBe("export: --image sets one card's picture; give one input\n");
    expect(await exists(w.outDir)).toBe(false);
    // A directory holding one card is one card; earlier ccedit outputs skipped there don't count.
    const one = join(w.root, "one");
    await mkdir(one);
    const only = join(one, "four.json");
    await writeFile(only, await readFile(four));
    expect((await cliKeeping([...inputs, only], "export", one, "-o", one, "--format", "png", "--image", image)).code).toBe(0);
    const again = await cliKeeping([...inputs, only], "export", one, "-o", w.outDir, "--format", "png", "--image", image);
    expect(again.out).toContain("four.v4+v31.png: skipped, an earlier ccedit output");
    expect(again.code).toBe(0);
  });

  test("the --image file is an input: no output may be it, not even with --force", async () => {
    const { w, inputs } = await setup();
    const md = join(w.root, "face.md"); // a PNG, whatever its name
    await writeFile(md, face());
    const asReport = await cliKeeping([...inputs, md], "upgrade", w.files.pic, "-o", w.outDir, "--image", md, "--report", md);
    expect(asReport.code).toBe(1);
    expect(asReport.err).toMatch(/refusing to run, nothing was written:\n.*face\.md: is an input/);
    const named = join(w.inDir, "pic.v4+v31.png");
    await writeFile(named, face());
    const asCard = await cliKeeping([...inputs, named], "upgrade", w.files.pic, "-o", w.inDir, "--image", named, "--force");
    expect(asCard.code).toBe(1);
    expect(asCard.err).toMatch(/pic\.v4\+v31\.png: is an input/);
    expect(asCard.err).not.toMatch(/earlier ccedit outputs/);
  });

  test("an output that can't hold the picture fails the card: JSON, a lorebook, CHARX without a ccdefault: icon", async () => {
    const { w, image, four, inputs } = await setup();
    const json = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--image", image);
    expect(json.code).toBe(1);
    expect(json.out).toContain("four.json: failed: --image: json output has no place for the picture; use --format png");
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ spec: "lorebook_v3", data: { entries: [] } }));
    const lore = await cliKeeping([...inputs, book], "upgrade", book, "-o", w.outDir, "--image", image);
    expect(lore.out).toContain("book.json: failed: --image: a lorebook has no picture");
    // An empty assets list says the card has no icon. (No list at all means the picture is the main icon: see below.)
    const none = join(w.inDir, "none.json");
    await v4File(none, (d) => void (d.assets = []));
    const charx = await cliKeeping([...inputs, none], "export", none, "-o", w.outDir, "--format", "charx", "--image", image);
    expect(charx.code).toBe(1);
    expect(charx.out).toContain("none.json: failed: --image: CHARX keeps a picture only as the file of an icon whose uri is ccdefault:, and this card has none; use --format png");
    expect(await exists(w.outDir)).toBe(false);
  });

  test("CHARX of a card with no assets list carries the picture as its main icon", async () => {
    const { w, image, four, inputs } = await setup();
    const r = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "charx", "--image", image);
    expect(r.code).toBe(0);
    const again = liftFile(await bytesOf(join(w.outDir, "four.v4+v31.charx")), "four.v4+v31.charx");
    expect(again.binaries.assets.get("embeded://assets/icon/images/main.png")).toEqual(await bytesOf(image));
  });

  test("CHARX with a ccdefault: icon carries the picture as that icon's file", async () => {
    const { w, image, inputs } = await setup();
    const icon = join(w.inDir, "icon.json");
    await v4File(icon, (d) => void (d.assets = [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]));
    const r = await cliKeeping([...inputs, icon], "export", icon, "-o", w.outDir, "--format", "charx", "--image", image);
    expect(r.code).toBe(0);
    const again = liftFile(await bytesOf(join(w.outDir, "icon.v4+v31.charx")), "icon.v4+v31.charx");
    const file = again.binaries.assets.get("embeded://assets/icon/images/main.png")!;
    expect(keywords(file)).toEqual(["Comment"]);
    expect(((again.doc.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe("embeded://assets/icon/images/main.png");
  });

  test("--help names --image", async () => {
    for (const command of ["upgrade", "export"]) {
      expect((await cliKeeping([], command, "--help")).out).toMatch(/--image <file\.png>/);
    }
  });
});
