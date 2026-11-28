// Phase 19 Task 4, fix round 1 (review I2): `ccedit diff` keeps the files' paths in a NameMap and a NameSet. A plain
// Map of many paths longer than 16,383 characters costs their number squared (V8 hashes such a string by its length
// alone): two CHARX of 3,000 such asset names took 10.5 s to compare.
import { afterAll, describe, expect, it } from "vitest";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { storedZip } from "../../core/src/container/zip-write.ts";
import { makeTmp } from "../../core/test/helpers/tmp.ts";
import { diffCommand } from "../src/commands/diff.ts";

const dir = makeTmp("ccedit-diff-long-");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const LENGTH = 16_400;
const longPaths = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => "assets/other/" + "k".repeat(LENGTH - 25) + String(i).padStart(8, "0") + ".png");
const card = new TextEncoder().encode(JSON.stringify({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "a" } }));
/** A V4 CHARX of `n` long-named files; `changed` gets other bytes. */
function charx(name: string, n: number, changed = -1): string {
  const path = join(dir, name);
  writeFileSync(path, storedZip([["card_v4.json", card], ...longPaths(n).map((p, i): [string, Uint8Array] => [p, Uint8Array.of(i === changed ? 9 : 1)])]));
  return path;
}
async function run(a: string, b: string): Promise<{ code: number; out: string }> {
  let out = "";
  const code = await diffCommand([a, b, "--json"], { out: (t) => void (out += t), err: () => {} });
  return { code, out };
}
async function best(f: () => Promise<unknown>): Promise<number> {
  let least = Infinity;
  for (let r = 0; r < 3; r++) {
    const t = performance.now();
    await f();
    least = Math.min(least, performance.now() - t);
  }
  return least;
}

describe("ccedit diff of long asset names", () => {
  it("compares two CHARX of 3,000 names of 16,400 characters in linear time (was 10.5 s), and finds the changed file", async () => {
    const [s1, s2] = [charx("s1.charx", 375), charx("s2.charx", 375)];
    const [b1, b2] = [charx("b1.charx", 3000), charx("b2.charx", 3000, 1234)];
    const tSmall = await best(() => run(s1, s2));
    const tBig = await best(() => run(b1, b2));
    // A guard against a collapse only; the ratio is the check (8 times the names: quadratic is 64 times the small run,
    // linear 8; the old plain Map measured 8.4 times at 4 times the names, so 16 here catches it with room).
    expect(tBig).toBeLessThan(15_000);
    expect(tBig).toBeLessThan(16 * tSmall + 200);
    const { code, out } = await run(b1, b2);
    expect(code).toBe(1);
    expect((JSON.parse(out) as { files: unknown }).files).toEqual([{ path: `assets/${longPaths(3000)[1234]!}`, change: "changed" }]);
    expect((await run(s1, s2)).code).toBe(0);
  }, 180_000);
});
