// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The app never asks for write access to a file (Global Constraints): none of these may appear anywhere. */
const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "showSaveFilePicker", pattern: /showSaveFilePicker/ },
  { label: "createWritable", pattern: /createWritable/ },
  { label: "showDirectoryPicker", pattern: /showDirectoryPicker/ },
  { label: "showOpenFilePicker", pattern: /showOpenFilePicker/ },
  { label: 'mode: "readwrite"', pattern: /mode\s*:\s*["'`]readwrite["'`]/ },
];

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const web = join(repo, "apps", "web");
const SOURCES = [join(web, "src"), join(repo, "packages", "workspace", "src"), join(repo, "packages", "core", "src")];
const BUILDS = [join(web, "dist"), join(web, "dist-offline")];
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";

function filesUnder(dir: string, extensions: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, extensions);
    return extensions.test(name) ? [path] : [];
  });
}

function findings(paths: string[]): string[] {
  return paths.flatMap((path) => {
    const text = readFileSync(path, "utf8");
    return FORBIDDEN.filter((f) => f.pattern.test(text)).map((f) => `${relative(repo, path)}: ${f.label}`);
  });
}

describe("no write-back", () => {
  test("the patterns catch each forbidden call and spare IndexedDB transactions", () => {
    const hits = (code: string) => FORBIDDEN.filter((f) => f.pattern.test(code)).map((f) => f.label);
    expect(hits("await window.showSaveFilePicker({})")).toEqual(["showSaveFilePicker"]);
    expect(hits("const w = await handle.createWritable()")).toEqual(["createWritable"]);
    expect(hits("showDirectoryPicker()")).toEqual(["showDirectoryPicker"]);
    expect(hits('showOpenFilePicker({ mode: "readwrite" })')).toEqual(["showOpenFilePicker", 'mode: "readwrite"']);
    expect(hits("h.requestPermission({mode:'readwrite'})")).toEqual(['mode: "readwrite"']);
    expect(hits('db.transaction(["cards"], "readwrite")')).toEqual([]);
  });

  test("the source trees have none", () => {
    const files = SOURCES.flatMap((dir) => filesUnder(dir, /\.(ts|tsx)$/));
    expect(files.length).toBeGreaterThan(20);
    expect(findings(files)).toEqual([]);
  });

  for (const dir of BUILDS) {
    test(`the built bundle ${relative(repo, dir)} has none`, (ctx) => {
      if (!existsSync(dir)) {
        ctx.skip(`${relative(repo, dir)} is missing: ${MISSING}`);
        return;
      }
      const files = filesUnder(dir, /\.(js|mjs|html)$/);
      expect(files.length).toBeGreaterThan(0);
      expect(findings(files)).toEqual([]);
    });
  }
});
