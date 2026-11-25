#!/usr/bin/env node
// Copy the schemas (schemas/v1 .. v4), fixtures/ and the licence from a character-card-specs checkout into schemas/ and
// fixtures/spec/, the built reference libraries into vendor/character-card-specs/, and generate the TS modules core uses: the schemas (schemas.generated.ts) and their validators precompiled by Ajv standalone
// (validators.generated.ts).
// Usage: node tools/vendor-specs.mjs [--specs <dir>] | [<dir>]
// The checkout is found from --specs, else env CCEDIT_SPECS, else ../character-card-specs.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const args = process.argv.slice(2);
const flag = args.indexOf("--specs");
const positional = args.find((a, i) => !a.startsWith("--") && (flag < 0 || i !== flag + 1));
const specs = resolve((flag >= 0 ? args[flag + 1] : undefined) ?? positional ?? process.env.CCEDIT_SPECS ?? "../character-card-specs");
const root = fileURLToPath(new URL("..", import.meta.url));
// The $ids sit side by side so the lorebook's relative "card.schema.json#/$defs/Lorebook" resolves to the card schema.
const IDS = {
  "card.schema.json": "https://ccedit.invalid/schemas/v4/card.schema.json",
  "lorebook.schema.json": "https://ccedit.invalid/schemas/v4/lorebook.schema.json",
};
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

const parsed = {};
for (const [name, id] of Object.entries(IDS)) parsed[name] = { $id: id, ...JSON.parse(readFileSync(join(root, "schemas/v4", name), "utf8")) };
const body = (name) => JSON.stringify(parsed[name], null, 2);
writeFileSync(
  join(root, "packages/core/src/validate/schemas.generated.ts"),
  `// Generated by tools/vendor-specs.mjs from character-card-specs ${commit}. Do not edit.\n` +
    `export const CARD_SCHEMA_ID = ${JSON.stringify(IDS["card.schema.json"])};\n` +
    `export const cardSchema: Record<string, unknown> = ${body("card.schema.json")};\n\n` +
    `export const lorebookSchema: Record<string, unknown> = ${body("lorebook.schema.json")};\n`,
);

// Precompiled validators, with the options schema.ts used to compile at run time. Ajv's `esm` output still loads its
// runtime helpers with require(); point those at core's own ajv-runtime.ts, and refuse any other helper.
const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
ajv.addSchema(parsed["card.schema.json"]);
ajv.addSchema(parsed["lorebook.schema.json"]);
let code = standaloneCode(ajv, { card: IDS["card.schema.json"], lorebook: IDS["lorebook.schema.json"] });
const HELPERS = new Set(["ucs2length", "equal"]);
code = code.replace(/const (\w+) = require\("ajv\/dist\/runtime\/(\w+)"\)\.default;/g, (_, local, helper) => {
  if (!HELPERS.has(helper)) throw new Error(`Ajv wants runtime helper ${helper}; add it to ajv-runtime.ts`);
  return `const ${local} = __rt.${helper};`;
});
if (/\brequire\(/.test(code)) throw new Error("Ajv's output still calls require()");
if (!code.includes("export const card = ") || !code.includes("export const lorebook = ")) throw new Error("Ajv's output lacks the card or lorebook export");
code = code
  .replace(/^"use strict";/, "")
  .replace("export const card = ", "const card_ = ")
  .replace("export const lorebook = ", "const lorebook_ = ");
writeFileSync(
  join(root, "packages/core/src/validate/validators.generated.ts"),
  `// @ts-nocheck\n// Generated by tools/vendor-specs.mjs (Ajv standalone) from character-card-specs ${commit}. Do not edit.\n` +
    `import * as __rt from "./ajv-runtime.ts";\n` +
    `import type { Validator } from "./ajv-runtime.ts";\n` +
    `${code}\n` +
    `export const card: Validator = card_;\n` +
    `export const lorebook: Validator = lorebook_;\n`,
);
console.log(`schemas, fixtures, reference libraries and validators from character-card-specs ${commit}`);
