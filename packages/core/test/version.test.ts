import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { CORE_VERSION } from "../src/index.ts";

test("CORE_VERSION matches package.json", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  expect(CORE_VERSION).toBe(pkg.version);
});
