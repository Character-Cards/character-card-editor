// Bundles the CLI and the core it uses into one dependency-free file, dist/ccedit.js (+ .map), the only code the npm
// package ships (phase 4 §5.1). `tsc -b` stays the type-check and still emits dist/main.js for running from the
// repository. The core is bundled from its source, so the bundle never depends on core's tsc output being current.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// The bundle carries @noble/hashes (MIT), the one third-party package the core uses at run time: its notice goes at the
// end of the file, found through package resolution from the core package, wherever the package manager put it. fflate
// is only the core's tests' (phase 18). The core's deflate decoder, ported from character-card-specs (MIT), carries its
// notice as a legal comment (/*!), which esbuild keeps at the end of the bundle.
const requireFromCore = createRequire(here("../core/package.json"));
/** The licence text of an installed package: the LICENSE beside the package.json that names it, found from its entry. */
async function licenceOf(name) {
  let dir = dirname(requireFromCore.resolve(name));
  for (;;) {
    let named = false;
    try {
      named = JSON.parse(await readFile(join(dir, "package.json"), "utf8")).name === name;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (named) {
      // The package is found: a missing LICENSE is an error here, not a reason to climb to another package.
      const file = join(dir, "LICENSE");
      try {
        return (await readFile(file, "utf8")).trim();
      } catch (e) {
        if (e.code === "ENOENT") throw new Error(`no LICENSE file for ${name} at ${file}`);
        throw e;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`${name}: no package.json naming it above its entry file`);
    dir = parent;
  }
}
const notices = await Promise.all(["@noble/hashes"].map(async (name) => `${name}:\n\n${await licenceOf(name)}`));
// --version: the package's own version, defined into the bundle (src/version.ts is not a bump point).
const { version } = JSON.parse(await readFile(here("./package.json"), "utf8"));

await build({
  entryPoints: [here("./src/main.ts")],
  outfile: here("./dist/ccedit.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  // Legal comments (/*!), the ported decoder's MIT notice among them, at the end of the file.
  legalComments: "eof",
  define: { __CCEDIT_VERSION__: JSON.stringify(version) },
  alias: { "@ccedit/core": here("../core/src/index.ts") },
  footer: { js: `/*! Bundled third-party code and its licences.\n\n${notices.join("\n\n").replaceAll("*/", "* /")}\n*/` },
  logLevel: "warning",
});
