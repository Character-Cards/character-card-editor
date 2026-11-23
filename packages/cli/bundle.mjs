// Bundles the CLI and the core it uses into one dependency-free file, dist/ccedit.js (+ .map), the only code the npm
// package ships (phase 4 §5.1). `tsc -b` stays the type-check and still emits dist/main.js for running from the
// repository. The core is bundled from its source, so the bundle never depends on core's tsc output being current.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// The bundle carries fflate and @noble/hashes (both MIT): their notices go at the end of the file.
const notices = await Promise.all(
  [["fflate", "../core/node_modules/fflate/LICENSE"], ["@noble/hashes", "../core/node_modules/@noble/hashes/LICENSE"]].map(
    async ([name, path]) => `${name}:\n\n${(await readFile(here(path), "utf8")).trim()}`,
  ),
);

await build({
  entryPoints: [here("./src/main.ts")],
  outfile: here("./dist/ccedit.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  alias: { "@ccedit/core": here("../core/src/index.ts") },
  footer: { js: `/*! Bundled third-party code and its licences.\n\n${notices.join("\n\n").replaceAll("*/", "* /")}\n*/` },
  logLevel: "warning",
});
