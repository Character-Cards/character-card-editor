import { expect, test } from "vitest";
import { run } from "../src/main.ts";

function collect() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) }, out, err };
}

test("--version prints the core version", async () => {
  const c = collect();
  expect(await run(["--version"], c.io)).toBe(0);
  expect(c.out.join("")).toBe("0.1.0\n");
});

test("unknown command fails with usage", async () => {
  const c = collect();
  expect(await run(["frobnicate"], c.io)).toBe(1);
  expect(c.err.join("")).toContain("Unknown command: frobnicate");
});
