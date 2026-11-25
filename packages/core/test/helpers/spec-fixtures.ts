import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SPEC = fileURLToPath(new URL("../../../../fixtures/spec/", import.meta.url));
export const SCHEMAS = fileURLToPath(new URL("../../../../schemas/", import.meta.url));
export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
export const dirs = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

export interface ConvertCase { name: string; input: unknown; expected: unknown; losses: unknown; tolerated: boolean }
export function convertCases(): ConvertCase[] {
  const root = join(SPEC, "convert");
  return dirs(root).map((name) => ({
    name,
    input: readJson(join(root, name, "input.json")),
    expected: readJson(join(root, name, "expected.json")),
    losses: readJson(join(root, name, "losses.json")),
    tolerated: existsSync(join(root, name, "input-tolerated.md")),
  }));
}

export interface ValidityCase { version: string; file: string; valid: boolean; doc: unknown; readerAccepts: boolean }
export function validityCases(): ValidityCase[] {
  const out: ValidityCase[] = [];
  for (const valid of [true, false]) {
    const root = join(SPEC, valid ? "valid" : "invalid");
    for (const version of dirs(root)) {
      for (const file of readdirSync(join(root, version)).filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json")).sort()) {
        const expectPath = join(root, version, file.replace(/\.json$/, ".expect.json"));
        const readerAccepts = !valid && existsSync(expectPath) && (readJson(expectPath) as { reader_accepts?: boolean }).reader_accepts === true;
        out.push({ version, file, valid, doc: readJson(join(root, version, file)), readerAccepts });
      }
    }
  }
  return out;
}

/** A V4 to V3 export case (fixtures/README.md, "Export cases"). `expected` is the V3 card or `{ error }`. */
export interface ExportCase { name: string; input: unknown; expected: unknown; losses: unknown; roundtrip?: unknown; tolerated: boolean }
export function exportCases(): ExportCase[] {
  const root = join(SPEC, "export");
  return dirs(root).filter((name) => name !== "files").map((name) => {
    const dir = join(root, name);
    const roundtrip = join(dir, "roundtrip.json");
    return {
      name,
      input: readJson(join(dir, "input.json")),
      expected: readJson(join(dir, "expected.json")),
      losses: readJson(join(dir, "losses.json")),
      ...(existsSync(roundtrip) ? { roundtrip: readJson(roundtrip) } : {}),
      tolerated: existsSync(join(dir, "input-tolerated.md")),
    };
  });
}

/** A chunk of a PNG export case's picture, or of what it keeps: `{type, keyword?}`. */
export interface ChunkShape { type: string; keyword?: string }
/** What a reader finds in an export container case's file (fixtures/README.md, "Container cases" under "Export cases"). */
export interface ExportFileExpect {
  kind: "png" | "charx";
  /** The export case whose expected.json is the V3 card in the file. */
  exported?: string;
  /** The asset paths handed to the CHARX writer, in order. */
  assets?: string[];
  files?: { name: string; card?: "input" | "exported" }[];
  chunks?: { keyword: string; card: "input" | "exported" }[];
  picture?: ChunkShape[];
  kept?: ChunkShape[];
  error?: string;
}
export interface ExportFileCase { name: string; input: unknown; expect: ExportFileExpect }
export function exportFileCases(): ExportFileCase[] {
  const root = join(SPEC, "export", "files");
  return dirs(root).map((name) => ({
    name,
    input: readJson(join(root, name, "input.json")),
    expect: readJson(join(root, name, "expect.json")) as ExportFileExpect,
  }));
}

export interface ContainerCase { name: string; bytes: Uint8Array; file: string; reads: string | null; via: string | null; cards: Record<string, unknown>; basis: string }
export function containerCases(): ContainerCase[] {
  const root = join(SPEC, "containers");
  return readdirSync(root).filter((f) => f.endsWith(".expect.json")).sort().map((f) => {
    const name = f.replace(/\.expect\.json$/, "");
    // The built file: `<name>.png`, `<name>.charx`, or for a JSON container `<name>.json`.
    const file = readdirSync(root).find((g) => g.startsWith(`${name}.`) && !g.endsWith(".expect.json") && /^[^.]+$/.test(g.slice(name.length + 1)))!;
    const exp = readJson(join(root, f)) as { reads: string | null; via: string | null; basis: string };
    const recipe = readJson(join(root, "sources", `${name}.json`)) as { cards: Record<string, unknown> };
    return { name, file, bytes: new Uint8Array(readFileSync(join(root, file))), reads: exp.reads, via: exp.via, cards: recipe.cards, basis: exp.basis };
  });
}
