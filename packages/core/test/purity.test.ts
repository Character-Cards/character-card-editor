import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !p.endsWith(".generated.ts") ? [p] : [];
  });

// Ajv is a build tool only: core runs the validators tools/vendor-schemas.mjs precompiled (validators.generated.ts).
const FORBIDDEN = [/from\s+["']node:/, /\bprocess\./, /\bBuffer\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/, /from\s+["']ajv/];

/** Drop block and line comments so prose like "V4 document." cannot trip the checks. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const violations = (text: string): string[] =>
  FORBIDDEN.filter((p) => p.test(stripComments(text))).map(String);

describe("core purity", () => {
  for (const file of files(src)) {
    test(file.slice(src.length), () => {
      expect(violations(readFileSync(file, "utf8"))).toEqual([]);
    });
  }

  test("covers folder/", () => {
    expect(files(src).map((f) => f.slice(src.length).replaceAll("\\", "/"))).toContain("folder/index.ts");
  });

  test("a comment mention passes", () => {
    expect(violations("// V4 document. uses process. and Buffer\n/* window.x */\nconst a = 1;")).toEqual([]);
  });

  test("a real use fails", () => {
    expect(violations("const a = process.env;")).toHaveLength(1);
    expect(violations('import { x } from "node:fs";')).toHaveLength(1);
    expect(violations("const b = Buffer.from([]);")).toHaveLength(1);
    expect(violations('import { Ajv2020 } from "ajv/dist/2020.js";')).toHaveLength(1);
  });
});
