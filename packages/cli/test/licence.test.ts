import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "../../..");
/** sha256 of https://www.gnu.org/licenses/gpl-3.0.txt (35149 bytes). */
const GPL3_SHA256 = "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986";

async function manifests(): Promise<string[]> {
  const found = [join(root, "package.json")];
  for (const dir of ["packages", "apps"]) {
    for (const name of (await readdir(join(root, dir))).sort()) found.push(join(root, dir, name, "package.json"));
  }
  return found;
}

test("every package.json is GPL-3.0-or-later, version 0.1.0 for the packages", async () => {
  const files = await manifests();
  expect(files.length).toBe(5);
  for (const file of files) {
    const pkg = JSON.parse(await readFile(file, "utf8")) as { name: string; version?: string; license?: string };
    expect({ file, license: pkg.license }).toEqual({ file, license: "GPL-3.0-or-later" });
    if (pkg.name !== "ccedit-workspace") expect({ file, version: pkg.version }).toEqual({ file, version: "0.1.0" });
  }
});

test("LICENSE at the root and in packages/cli is the full GPL-3.0 text", async () => {
  for (const file of [join(root, "LICENSE"), join(root, "packages/cli/LICENSE")]) {
    const bytes = await readFile(file);
    expect({ file, sha256: createHash("sha256").update(bytes).digest("hex") }).toEqual({ file, sha256: GPL3_SHA256 });
  }
});
