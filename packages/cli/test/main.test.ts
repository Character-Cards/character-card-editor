import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { CORE_VERSION } from "@ccedit/core";
import { run } from "../src/main.ts";
import { CLI_VERSION } from "../src/version.ts";

function collect() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) }, out, err };
}

test("--version prints the CLI package version, which equals CORE_VERSION", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  expect(CLI_VERSION).toBe(pkg.version);
  // Provenance records CORE_VERSION as the converter; --version must name the same release.
  expect(CLI_VERSION).toBe(CORE_VERSION);
  const c = collect();
  expect(await run(["--version"], c.io)).toBe(0);
  expect(c.out.join("")).toBe(`${pkg.version}\n`);
});

test("unknown command fails with usage", async () => {
  const c = collect();
  expect(await run(["frobnicate"], c.io)).toBe(1);
  expect(c.err.join("")).toContain("Unknown command: frobnicate");
});
