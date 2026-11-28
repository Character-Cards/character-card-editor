#!/usr/bin/env node
// Generate the TS modules core validates with, from the V4 schemas vendored in schemas/v4: the schemas
// (schemas.generated.ts), their validators precompiled by Ajv standalone (validators.generated.ts), and a yes-or-no
// validator for each part of the card schema the lift checks a value against (v4-parts.generated.ts, phase 15: the
// reference's `v4Valid`, packages/CHOICES.md "Step 3, schema").
// Usage: node tools/gen-validators.mjs <commit>   (tools/vendor-specs.mjs runs it after copying the schemas)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

// The $ids sit side by side so the lorebook's relative "card.schema.json#/$defs/Lorebook" resolves to the card schema.
export const IDS = {
  "card.schema.json": "https://ccedit.invalid/schemas/v4/card.schema.json",
  "lorebook.schema.json": "https://ccedit.invalid/schemas/v4/lorebook.schema.json",
};
/** The definitions whose fields the lift checks one by one (CHOICES "Step 3, schema"). */
const FIELDS_OF = ["CardData", "Asset", "Lorebook", "LorebookEntry"];
/** The other definitions the lift checks a value against whole (phase 16: only the parts the code uses are generated;
 * the others, such as Rating or Script, are reached through their fields' parts and need none of their own). */
const WHOLE = ["LanguageTag", "Localization"];
const HELPERS = new Set(["ucs2length", "equal"]);

/** The most UTF-16 units of a language tag (packages/CHOICES.md, "Validation, patterns"), as core's pattern.ts. */
const MAX_LANGUAGE_TAG = 255;
/**
 * Ajv's `code.regExp` (phase 18): the generated code tests each `pattern` with core's `schemaRegExp` (ajv-runtime.ts),
 * which this mirrors at generation time. For the LanguageTag pattern a text longer than MAX_LANGUAGE_TAG doesn't match
 * and the pattern is not run on it (the reference's validate.ts). Ajv keys one compiled value by `toString()`, so the
 * tag's differs from the plain expression's.
 */
function regExpFor(tagPattern) {
  const fn = (pattern, flags) => {
    const re = new RegExp(pattern, flags);
    if (pattern !== tagPattern) return re;
    return { test: (s) => s.length <= MAX_LANGUAGE_TAG && re.test(s), toString: () => `language tag ${String(re)}` };
  };
  return Object.assign(fn, { code: "__rt.schemaRegExp" });
}

const BASE = "https://ccedit.invalid/schemas/v4/";
for (const [name, id] of Object.entries(IDS)) if (id !== BASE + name) throw new Error(`the $id of ${name} is not under ${BASE}`);
/** Notes, the only keywords the schemas hold beside a `$ref`. */
const ANNOTATIONS = new Set(["description", "title", "$comment"]);

/**
 * The schema `name` with each `$ref` replaced by a copy of what it names, and so on down, without its `$defs`, `$id`
 * and `$schema` (the reference's `inlined`, character-card-specs 70658ea validate.ts, RESULT.audit7 V1). Ajv compiles
 * a `$ref` to a schema that holds a `$ref` of its own as a function, and with allErrors joins what each call reports
 * to the errors so far with `concat`, which copies them all: 19,900 `{}` entries, a 60 KB card under the 20,000-value
 * limit, took 3 to 4 s. With nothing left to call, every error is pushed onto one list; the errors and their order
 * are the same. `parsed` holds each schema by file name.
 */
export function inlined(parsed, name) {
  const at = (file, pointer) => {
    let node = parsed[file];
    for (const token of pointer.split("/").slice(1)) {
      const key = token.replace(/~1/g, "/").replace(/~0/g, "~");
      if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) throw new Error(`no schema at ${file}#${pointer}`);
      node = node[key];
    }
    if (node === undefined) throw new Error(`no schema at ${file}#${pointer}`);
    return node;
  };
  const open = new Set();
  const copy = (node, file, top) => {
    if (Array.isArray(node)) return node.map((x) => copy(x, file, false));
    if (typeof node !== "object" || node === null) return node;
    if (typeof node.$ref === "string") {
      // Beside a `$ref` the schemas hold notes only; a keyword there would need an `allOf`, and a change of order.
      for (const k of Object.keys(node)) if (k !== "$ref" && !ANNOTATIONS.has(k)) throw new Error(`a keyword beside $ref in ${file}: ${k}`);
      const url = new URL(node.$ref, BASE + file);
      const target = url.href.slice(BASE.length, url.href.length - url.hash.length);
      const pointer = decodeURIComponent(url.hash.slice(1));
      const key = `${target}#${pointer}`;
      if (!url.href.startsWith(BASE) || !Object.hasOwn(parsed, target) || open.has(key)) throw new Error(`a $ref that can't be inlined in ${file}: ${node.$ref}`);
      open.add(key);
      const out = copy(at(target, pointer), target, pointer === "");
      open.delete(key);
      return out;
    }
    const out = {};
    // `$defs` is a keyword only at the top of a schema: a field named `$defs` under `properties` is kept.
    for (const k of Object.keys(node)) if (!(top && (k === "$defs" || k === "$id" || k === "$schema"))) out[k] = copy(node[k], file, false);
    return out;
  };
  return copy(parsed[name], name, true);
}

/** Ajv's standalone output as a TS module body: its runtime helpers from core's ajv-runtime.ts, no require(). */
function standalone(ajv, exports) {
  let code = standaloneCode(ajv, exports);
  code = code.replace(/const (\w+) = require\("ajv\/dist\/runtime\/(\w+)"\)\.default;/g, (_, local, helper) => {
    if (!HELPERS.has(helper)) throw new Error(`Ajv wants runtime helper ${helper}; add it to ajv-runtime.ts`);
    return `const ${local} = __rt.${helper};`;
  });
  if (/\brequire\(/.test(code)) throw new Error("Ajv's output still calls require()");
  return code.replace(/^"use strict";/, "");
}

/** `write(path, text)` defaults to writing the file; a test passes its own to get the text without touching the files. */
export function generateValidators(root, commit, write = writeFileSync) {
  const parsed = {};
  for (const [name, id] of Object.entries(IDS)) parsed[name] = { $id: id, ...JSON.parse(readFileSync(join(root, "schemas/v4", name), "utf8")) };
  const body = (name) => JSON.stringify(parsed[name], null, 2);
  write(
    join(root, "packages/core/src/validate/schemas.generated.ts"),
    `// Generated by tools/gen-validators.mjs from character-card-specs ${commit}. Do not edit.\n` +
      `export const CARD_SCHEMA_ID = ${JSON.stringify(IDS["card.schema.json"])};\n` +
      `export const cardSchema: Record<string, unknown> = ${body("card.schema.json")};\n\n` +
      `export const lorebookSchema: Record<string, unknown> = ${body("lorebook.schema.json")};\n`,
  );

  // Precompiled validators, with the options schema.ts used to compile at run time. Ajv's `esm` output still loads its
  // runtime helpers with require(); point those at core's own ajv-runtime.ts, and refuse any other helper.
  // Each pattern is tested by core's schemaRegExp (ajv-runtime.ts), which caps the language tag's length.
  const regExp = regExpFor(parsed["card.schema.json"].$defs.LanguageTag.pattern);
  // The full-errors instance is given the schemas inlined (`inlined`), so collecting every error costs their number.
  const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true, regExp } });
  for (const [name, id] of Object.entries(IDS)) ajv.addSchema(inlined(parsed, name), id);
  let code = standalone(ajv, { card: IDS["card.schema.json"], lorebook: IDS["lorebook.schema.json"] });
  if (!code.includes("export const card = ") || !code.includes("export const lorebook = ")) throw new Error("Ajv's output lacks the card or lorebook export");
  code = code.replace("export const card = ", "const card_ = ").replace("export const lorebook = ", "const lorebook_ = ");
  write(
    join(root, "packages/core/src/validate/validators.generated.ts"),
    `// @ts-nocheck\n// Generated by tools/gen-validators.mjs (Ajv standalone) from character-card-specs ${commit}. Do not edit.\n` +
      `import * as __rt from "./ajv-runtime.ts";\n` +
      `import type { Validator } from "./ajv-runtime.ts";\n` +
      `${code}\n` +
      `export const card: Validator = card_;\n` +
      `export const lorebook: Validator = lorebook_;\n`,
  );

  // The parts, each a yes or no that stops at the first error (no allErrors: collecting every error of a list costs
  // its length squared, character-card-specs RESULT.audit3 B2). Keyed by the pointer into the card schema.
  const card = parsed["card.schema.json"];
  const pointers = ["#", ...[...WHOLE, ...FIELDS_OF].map((d) => `#/$defs/${d}`)];
  for (const d of [...WHOLE, ...FIELDS_OF]) if (!card.$defs[d]) throw new Error(`the card schema has no definition ${d}`);
  for (const d of FIELDS_OF) for (const f of Object.keys(card.$defs[d].properties)) pointers.push(`#/$defs/${d}/properties/${f}`);
  const fast = new Ajv2020({ allErrors: false, strict: false, code: { source: true, esm: true, regExp } });
  fast.addSchema(parsed["card.schema.json"]);
  fast.addSchema(parsed["lorebook.schema.json"]);
  const names = Object.fromEntries(pointers.map((p, i) => [`p${i}`, IDS["card.schema.json"] + p]));
  names.lorebookFile = IDS["lorebook.schema.json"];
  let parts = standalone(fast, names);
  for (const n of Object.keys(names)) {
    if (!parts.includes(`export const ${n} = `)) throw new Error(`Ajv's output lacks the ${n} export`);
    parts = parts.replace(`export const ${n} = `, `const ${n}_ = `);
  }
  write(
    join(root, "packages/core/src/validate/v4-parts.generated.ts"),
    `// @ts-nocheck\n// Generated by tools/gen-validators.mjs (Ajv standalone) from character-card-specs ${commit}. Do not edit.\n` +
      `import * as __rt from "./ajv-runtime.ts";\n` +
      `import type { Validator } from "./ajv-runtime.ts";\n` +
      `${parts}\n` +
      `/** A yes-or-no validator for each part of the V4 card schema, by its pointer into card.schema.json. */\n` +
      `export const V4_PARTS: Readonly<Record<string, Validator>> = {\n` +
      pointers.map((p, i) => `  ${JSON.stringify(p)}: p${i}_,\n`).join("") +
      `};\n` +
      `/** The lorebook file schema (lorebook.schema.json), stopping at the first error. */\n` +
      `export const lorebookFile: Validator = lorebookFile_;\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const commit = process.argv[2];
  if (!commit) throw new Error("usage: node tools/gen-validators.mjs <commit>");
  generateValidators(fileURLToPath(new URL("..", import.meta.url)), commit);
  console.log(`validators from the schemas of character-card-specs ${commit}`);
}
