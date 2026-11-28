import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { makeTmp } from "../../core/test/helpers/tmp.ts";
import { join, relative, sep } from "node:path";
import { rmSync } from "node:fs";
import { afterAll, expect } from "vitest";
import { liftJson, writeV4 } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { run } from "../src/main.ts";

export async function cli(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (t) => void out.push(t), err: (t) => void err.push(t) });
  return { code, out: out.join(""), err: err.join("") };
}

export const v3 = (data: Record<string, unknown>) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", ...data } });

/** Every workspace() root made in this test file; removed after the file's tests. */
const roots: string[] = [];
afterAll(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** A temp dir with in/plain.json (no judgements), in/adult.json (one judgement) and in/pic.png (ccv3 chunk). */
export async function workspace() {
  const root = makeTmp("ccedit-test-");
  roots.push(root);
  const inDir = join(root, "in");
  await mkdir(inDir);
  const files = {
    plain: join(inDir, "plain.json"),
    adult: join(inDir, "adult.json"),
    pic: join(inDir, "pic.png"),
  };
  await writeFile(files.plain, JSON.stringify(v3({ name: "Plain", description: "<BOT> hi" })));
  await writeFile(files.adult, JSON.stringify(v3({ name: "Adult", tags: ["NSFW"] })));
  await writeFile(files.pic, makePng([cardChunk("ccv3", v3({ name: "Pic" }))]));
  return { root, inDir, outDir: join(root, "out"), files };
}

export async function v4File(path: string, mutate: (data: Record<string, unknown>) => void = () => {}) {
  const { doc } = liftJson(v3({ name: "Four", first_mes: "Hi." }));
  mutate(doc.data as Record<string, unknown>);
  await writeFile(path, writeV4(doc, { assets: new Map() }, "json").bytes);
}

export async function snapshot(paths: string[]) {
  return Promise.all(paths.map(async (p) => ({ p, sha: createHash("sha256").update(await readFile(p)).digest("hex"), mtime: (await stat(p)).mtimeMs })));
}

export async function expectUnchanged(before: Awaited<ReturnType<typeof snapshot>>) {
  expect(await snapshot(before.map((b) => b.p))).toEqual(before);
}

/** Runs the CLI and asserts every listed input file (sha256 + mtime) is unchanged afterwards. Use in every CLI test. */
export async function cliKeeping(inputs: string[], ...argv: string[]) {
  const before = await snapshot(inputs);
  const result = await cli(...argv);
  await expectUnchanged(before);
  return result;
}

/** Every regular file under `dir` (recursively), as paths: a folder's files, for cliKeeping. */
export async function treeFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
}

/** A folder as FolderFiles (relative POSIX paths to bytes), for comparing with core's packFolder/unpackCard. */
export async function readTree(dir: string): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const p of await treeFiles(dir)) files.set(relative(dir, p).split(sep).join("/"), new Uint8Array(await readFile(p)));
  return files;
}
