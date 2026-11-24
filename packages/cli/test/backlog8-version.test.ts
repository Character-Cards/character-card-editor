import { describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const cliDir = fileURLToPath(new URL("..", import.meta.url));

describe("--version is defined at bundle time (phase 8 §4.4 item 1)", () => {
  test("version.ts carries no version number of its own", async () => {
    const source = await readFile(new URL("../src/version.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/\d+\.\d+\.\d+/);
  });

  test("the bundle prints package.json's version and ends with both licence texts", async () => {
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    execFileSync(process.execPath, ["bundle.mjs"], { cwd: cliDir });
    const bundle = fileURLToPath(new URL("../dist/ccedit.js", import.meta.url));
    expect(execFileSync(process.execPath, [bundle, "--version"], { encoding: "utf8" })).toBe(`${pkg.version}\n`);
    const text = await readFile(bundle, "utf8");
    expect(text).toMatch(/\nfflate:\n\nMIT License/);
    expect(text).toMatch(/\n@noble\/hashes:\n\nThe MIT License \(MIT\)/);
  });
});
