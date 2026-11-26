#!/usr/bin/env node
// Copy the schemas (schemas/v1 .. v4), fixtures/ and the licence from a character-card-specs checkout into schemas/ and
// fixtures/spec/, the built reference libraries into vendor/character-card-specs/, and generate the TS modules core uses: the schemas (schemas.generated.ts), their validators precompiled by Ajv standalone
// (validators.generated.ts) and the parts the lift checks values against (v4-parts.generated.ts), by tools/gen-validators.mjs.
// Usage: node tools/vendor-specs.mjs [--specs <dir>] | [<dir>]
// The checkout is found from --specs, else env CCEDIT_SPECS, else ../character-card-specs.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateValidators } from "./gen-validators.mjs";

const args = process.argv.slice(2);
const flag = args.indexOf("--specs");
const positional = args.find((a, i) => !a.startsWith("--") && (flag < 0 || i !== flag + 1));
const specs = resolve((flag >= 0 ? args[flag + 1] : undefined) ?? positional ?? process.env.CCEDIT_SPECS ?? "../character-card-specs");
const root = fileURLToPath(new URL("..", import.meta.url));
mkdirSync(join(root, "packages/core/src/validate"), { recursive: true });
const commit = execFileSync("git", ["-C", specs, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();

// Schemas v1..v4, and the fixtures, replaced wholesale.
const VERSIONS = ["v1", "v2", "v3", "v3.1", "v4"];
for (const v of VERSIONS) {
  const dest = join(root, "schemas", v);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const f of readdirSync(join(specs, "schemas", v)).filter((f) => f.endsWith(".json"))) cpSync(join(specs, "schemas", v, f), join(dest, f));
}
for (const stale of ["card.schema.json", "lorebook.schema.json"]) rmSync(join(root, "schemas", stale), { force: true });
const fixtures = join(root, "fixtures/spec");
rmSync(fixtures, { recursive: true, force: true });
cpSync(join(specs, "fixtures"), fixtures, { recursive: true, filter: (src) => !src.split(/[\\/]/).includes("__pycache__") });
cpSync(join(specs, "LICENSE"), join(root, "schemas/LICENSE"));
cpSync(join(specs, "LICENSE"), join(fixtures, "LICENSE"));
for (const [dir, base] of [["schemas", "schemas/"], ["fixtures/spec", "fixtures/"]]) {
  writeFileSync(
    join(root, dir, "SOURCE.md"),
    `# Source\n\nCopied from \`${base}\` in the character-card-specs repository at commit \`${commit}\` by \`pnpm vendor-specs\`. MIT (LICENSE here). Do not edit by hand; run the script again.\n`,
  );
}

// The reference libraries (packages/ts/core, packages/ts/app-readers, packages/ts/v3-export), as a test-only build: dist/ (which carries the
// schemas it imports), package.json and the licence. Built in the specs checkout, never here: it is read only.
const LIBS = ["core", "app-readers", "v3-export"];
for (const name of LIBS) {
  const src = join(specs, "packages/ts", name);
  if (!existsSync(join(src, "dist/index.js"))) throw new Error(`run \`npm run build\` in ${src} first`);
}
const vendor = join(root, "vendor/character-card-specs");
rmSync(vendor, { recursive: true, force: true });
for (const name of LIBS) {
  const src = join(specs, "packages/ts", name);
  const dest = join(vendor, name);
  mkdirSync(dest, { recursive: true });
  cpSync(join(src, "dist"), join(dest, "dist"), { recursive: true });
  cpSync(join(src, "package.json"), join(dest, "package.json"));
  cpSync(join(specs, "LICENSE"), join(dest, "LICENSE"));
}
// Every copied file with its sha256, so that a re-copy from another build of the same commit shows up as a diff.
const files = (dir, rel = "") =>
  readdirSync(join(dir, rel), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((d) => (d.isDirectory() ? files(dir, `${rel}${d.name}/`) : [`${rel}${d.name}`]));
const hashes = LIBS.flatMap((name) => files(join(vendor, name)).map((f) => `${name}/${f}`))
  .map((f) => `| \`${f}\` | \`${createHash("sha256").update(readFileSync(join(vendor, f))).digest("hex")}\` |`);
writeFileSync(
  join(vendor, "SOURCE.md"),
  `# Source\n\n\`core/\`, \`app-readers/\` and \`v3-export/\` hold the \`dist/\` of \`packages/ts/core/\`, \`packages/ts/app-readers/\` and \`packages/ts/v3-export/\` built from commit \`${commit}\` of the character-card-specs repository (\`dist/\` is built from \`src/\`, not kept in that repository), with their \`package.json\` and the repository's LICENSE, copied by \`pnpm vendor-specs\`. MIT (LICENSE in each). A test-only build: tests import it by relative path; it is not a workspace package and not bundled. Do not edit by hand; run the script again.\n\n` +
    `## Files\n\n| File | sha256 |\n|---|---|\n${hashes.join("\n")}\n`,
);

generateValidators(root, commit);
console.log(`schemas, fixtures, reference libraries and validators from character-card-specs ${commit}`);
