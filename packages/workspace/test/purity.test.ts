import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !p.endsWith(".generated.ts") ? [p] : [];
  });

const FORBIDDEN = [/from\s+["']node:/, /\bprocess\./, /\bBuffer\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/];
/** Browser storage and messaging, each allowed in its own files only. */
const CONFINED: { pattern: RegExp; files: readonly string[] }[] = [
  { pattern: /\bindexedDB\b/, files: ["idb-store.ts", "open.ts"] },
  { pattern: /\bBroadcastChannel\b/, files: ["lock.ts"] },
];

/** Drop block and line comments so prose like "the window." cannot trip the checks. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const violations = (name: string, text: string): string[] => {
  const code = stripComments(text);
  return [
    ...FORBIDDEN.filter((p) => p.test(code)).map(String),
    ...CONFINED.filter((c) => !c.files.includes(name) && c.pattern.test(code)).map((c) => String(c.pattern)),
  ];
};

describe("workspace purity", () => {
  for (const file of files(src)) {
    test(file.slice(src.length), () => {
      expect(violations(basename(file), readFileSync(file, "utf8"))).toEqual([]);
    });
  }
  test("a comment mention passes", () => {
    expect(violations("x.ts", "// the window. and indexedDB\n/* BroadcastChannel */\nconst a = 1;")).toEqual([]);
  });
  test("a real use fails", () => {
    expect(violations("x.ts", "const a = process.env;")).toHaveLength(1);
    expect(violations("x.ts", 'import { x } from "node:fs";')).toHaveLength(1);
    expect(violations("x.ts", "document.title = 'x';")).toHaveLength(1);
    expect(violations("x.ts", "localStorage.clear();")).toHaveLength(1);
  });
  test("indexedDB only in idb-store.ts and open.ts, BroadcastChannel only in lock.ts", () => {
    const idb = "const r = indexedDB.open('x');";
    const bc = "const c = new BroadcastChannel('x');";
    expect(violations("idb-store.ts", idb)).toEqual([]);
    expect(violations("open.ts", idb)).toEqual([]);
    expect(violations("workspace.ts", idb)).toEqual(["/\\bindexedDB\\b/"]);
    expect(violations("lock.ts", bc)).toEqual([]);
    expect(violations("open.ts", bc)).toEqual(["/\\bBroadcastChannel\\b/"]);
  });
});
