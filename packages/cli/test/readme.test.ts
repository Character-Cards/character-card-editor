import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "../../..");

test("README lines are 120 characters or fewer (phase 8 §4.5)", async () => {
  for (const file of ["README.md", "packages/cli/README.md"]) {
    const long = (await readFile(join(root, file), "utf8")).split("\n").flatMap((line, n) => ([...line].length > 120 ? [`${file}:${n + 1} (${[...line].length})`] : []));
    expect(long).toEqual([]);
  }
});
