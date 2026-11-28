import { describe, expect, test } from "vitest";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blankLorebook, textChunk, writeV4 } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

/** A V4 JSON card (description "Old"), a V4 PNG card upgraded from pic.png, and both unpacked under folders/. */
async function setup() {
  const w = await workspace();
  const four = join(w.inDir, "four.json");
  await v4File(four, (d) => void (d.description = "Old"));
  expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.root)).code).toBe(0);
  const png = join(w.root, "pic.v4+v31.png");
  const dir = join(w.root, "folders");
  expect((await cliKeeping([four, png], "unpack", four, png, "-o", dir)).code).toBe(0);
  const inputs = async () => [...all(w), four, png, ...(await treeFiles(dir))];
  return { w, four, png, json: join(dir, "four.v4"), pic: join(dir, "pic.v4+v31.v4"), inputs };
}

describe("diff", () => {
  test("a card and the folder unpacked from it are the same: exit 0, nothing printed; --json says so", async () => {
    const { w, four, json, png, pic, inputs } = await setup();
    const before = await readdir(w.root);
    const r = await cliKeeping(await inputs(), "diff", four, json);
    expect(r).toEqual({ code: 0, out: "", err: "" });
    expect((await cliKeeping(await inputs(), "diff", pic, png)).code).toBe(0);
    const j = await cliKeeping(await inputs(), "diff", four, four, "--json");
    expect(JSON.parse(j.out)).toEqual({ same: true, entries: [], files: [] });
    expect(await readdir(w.root)).toEqual(before); // diff writes nothing
  });

  test("differences in fields and in files, one line each; exit 1", async () => {
    const { four, json, png, pic, inputs } = await setup();
    await writeFile(join(json, "text", "description.md"), "New\n");
    await writeFile(join(json, "text", "scenario.md"), `${"x".repeat(100)}\n`);
    const r = await cliKeeping(await inputs(), "diff", four, json);
    expect(r.code).toBe(1);
    expect(r.out).toBe(`~ /data/description: "Old" → "New"\n~ /data/scenario: "" → "${"x".repeat(78)}…\n`);
    await writeFile(join(pic, "picture.png"), makePng([textChunk("Comment", "other")]));
    const pictures = await cliKeeping(await inputs(), "diff", png, pic);
    expect(pictures.out).toBe("~ picture.png (contents differ)\n");
    await rm(join(pic, "picture.png"));
    expect((await cliKeeping(await inputs(), "diff", png, pic)).out).toBe("- picture.png\n");
    expect((await cliKeeping(await inputs(), "diff", pic, png)).out).toBe("+ picture.png\n");
  });

  test("--json lists entries and files; added and removed keys", async () => {
    const { four, json, inputs } = await setup();
    const card = JSON.parse(await readFile(join(json, "card.json"), "utf8")) as { data: Record<string, unknown> };
    card.data.nickname = "Kay";
    delete card.data.tags;
    await writeFile(join(json, "card.json"), JSON.stringify(card));
    const r = await cliKeeping(await inputs(), "diff", four, json, "--json");
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toEqual({
      same: false,
      entries: [{ path: "/data/tags", before: [] }, { path: "/data/nickname", after: "Kay" }],
      files: [],
    });
    const text = await cliKeeping(await inputs(), "diff", four, json);
    expect(text.out).toBe(`- /data/tags: []\n+ /data/nickname: "Kay"\n`);
  });

  test("a card and a lorebook are different, in one line", async () => {
    const { w, four, inputs } = await setup();
    const book = join(w.root, "book.json");
    await writeFile(book, writeV4(blankLorebook(), { assets: new Map() }, "json").bytes);
    const r = await cliKeeping([...(await inputs()), book], "diff", four, book);
    expect(r).toEqual({ code: 1, out: "~ kind: card → lorebook\n", err: "" });
    expect(JSON.parse((await cliKeeping([...(await inputs()), book], "diff", book, four, "--json")).out)).toEqual({
      same: false, entries: [{ path: "", before: "lorebook", after: "card" }], files: [],
    });
  });

  test("errors exit 2 with every problem: not V4, missing, folder problems, wrong operands", async () => {
    const { w, four, json, inputs } = await setup();
    const notV4 = await cliKeeping(await inputs(), "diff", w.files.plain, four);
    expect(notV4).toEqual({ code: 2, out: "", err: `diff: ${w.files.plain}: not a V4 card; run ccedit upgrade\n` });
    expect((await cliKeeping(await inputs(), "diff", four, join(w.root, "missing.json"))).code).toBe(2);
    await writeFile(join(json, "stray.txt"), "x");
    const folder = await cliKeeping(await inputs(), "diff", four, json, "--json");
    expect(folder.code).toBe(2);
    expect(folder.out).toBe("");
    expect(folder.err).toMatch(/four\.v4: stray\.txt: .*\[stray-file\]/);
    expect((await cliKeeping(await inputs(), "diff", w.inDir, four)).err).toMatch(/in: not a card folder \(no ccedit-folder\.json\)/);
    expect((await cliKeeping(await inputs(), "diff", four)).code).toBe(2);
    expect((await cliKeeping(await inputs(), "diff", four, four, "--nope")).code).toBe(2);
    expect((await cliKeeping(await inputs(), "diff", "--help")).code).toBe(0);
  });
});
