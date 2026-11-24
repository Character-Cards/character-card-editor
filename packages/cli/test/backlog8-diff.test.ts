import { describe, expect, test, vi } from "vitest";
import { mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unpackCard, writeV4, type Binaries, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, v4File, workspace } from "./helpers.ts";

const state = vi.hoisted(() => ({ boom: false }));
vi.mock("@ccedit/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@ccedit/core")>();
  return { ...real, packFolder: (...args: Parameters<typeof real.packFolder>) => { if (state.boom) throw new RangeError("packFolder blew up"); return real.packFolder(...args); } };
});

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

async function writeTree(dir: string, files: Map<string, Uint8Array>) {
  for (const [path, data] of files) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), data);
  }
}
const cardWithAssets = (): JsonObject => ({
  spec: "chara_card_v4", spec_version: "4.0",
  data: { name: "A", assets: [{ type: "emotion", uri: "embeded://emotion/a.png", name: "a", ext: "png" }, { type: "x", uri: "__asset:old", name: "old", ext: "png" }] },
});
const assets = (a: number, b: number): Binaries => ({ assets: { "embeded://emotion/a.png": new Uint8Array([a]), "__asset:old": new Uint8Array([b]) } });

describe("diff (phase 8 §4.4 items 3 and 4)", () => {
  test("a value is cut at 80 code points, never inside a surrogate pair", async () => {
    const w = await workspace();
    const a = join(w.root, "a.json");
    const b = join(w.root, "b.json");
    await v4File(a, (d) => void (d.description = "😀".repeat(100)));
    await v4File(b);
    const r = await cliKeeping([...all(w), a, b], "diff", a, b);
    expect(r).toEqual({ code: 1, out: `~ /data/description: "${"😀".repeat(78)}… → ""\n`, err: "" });
  });

  test("embedded files compare by sha256 under assets/ and assets/__asset/", async () => {
    const w = await workspace();
    const [left, right] = [join(w.root, "left"), join(w.root, "right")];
    await writeTree(left, unpackCard(cardWithAssets(), "card", assets(1, 2), { container: "charx" }));
    await writeTree(right, unpackCard(cardWithAssets(), "card", assets(1, 2), { container: "charx" }));
    const inputs = async () => [...all(w), ...(await treeFiles(left)), ...(await treeFiles(right))];
    expect(await cliKeeping(await inputs(), "diff", left, right)).toEqual({ code: 0, out: "", err: "" });
    await writeTree(right, unpackCard(cardWithAssets(), "card", assets(9, 8), { container: "charx" }));
    const r = await cliKeeping(await inputs(), "diff", left, right);
    expect(r).toEqual({ code: 1, out: "~ assets/__asset/old (contents differ)\n~ assets/emotion/a.png (contents differ)\n", err: "" });
    expect(JSON.parse((await cliKeeping(await inputs(), "diff", left, right, "--json")).out).files).toEqual([
      { path: "assets/__asset/old", change: "changed" }, { path: "assets/emotion/a.png", change: "changed" },
    ]);
  });

  test("two lorebooks match their entries by id: a changed, a removed and an added entry", async () => {
    const w = await workspace();
    const book = (entries: JsonObject[]): Uint8Array =>
      writeV4({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } }, { assets: {} }, "json").bytes;
    const entry = (id: string, content: string): JsonObject => ({ id, keys: ["k"], content, enabled: true, insertion_order: 0, extensions: {} });
    const [a, b] = [join(w.root, "a.json"), join(w.root, "b.json")];
    await writeFile(a, book([entry("a", "A"), entry("b", "B"), entry("c", "C")]));
    await writeFile(b, book([entry("n", "N"), entry("a", "A"), entry("c", "C2")]));
    const r = await cliKeeping([...all(w), a, b], "diff", a, b);
    expect(r.code).toBe(1);
    const lines = r.out.trimEnd().split("\n");
    expect(lines[0]).toBe('~ /data/entries/2/content: "C" → "C2"');
    expect(lines[1]).toMatch(/^- \/data\/entries\/1: \{"id":"b",/);
    expect(lines[2]).toMatch(/^\+ \/data\/entries\/0: \{"id":"n",/);
    expect(lines).toHaveLength(3);
  });

  test("a folder's read problems are listed once, before packing is tried", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    const dir = join(w.root, "four.v4");
    const card = join(dir, "card.json");
    await symlink(four, join(w.root, "elsewhere.json"));
    await (await import("node:fs/promises")).rm(card);
    await symlink(four, card); // a link where card.json should be: one problem, and packing would add "missing card.json"
    const r = await cliKeeping([...all(w), four], "diff", four, dir);
    expect(r.code).toBe(2);
    const lines = r.err.trimEnd().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/four\.v4: card\.json: card\.json is a link; .*\[link\]$/);
  });

  test("anything packFolder throws other than a FolderError is exit 2 with its message", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    expect((await cliKeeping(all(w), "unpack", four, "-o", w.root)).code).toBe(0);
    state.boom = true;
    try {
      const r = await cliKeeping([...all(w), four], "diff", four, join(w.root, "four.v4"));
      expect(r).toEqual({ code: 2, out: "", err: `diff: ${join(w.root, "four.v4")}: packFolder blew up\n` });
    } finally {
      state.boom = false;
    }
    expect(await readdir(w.root)).toContain("four.v4");
  });
});
