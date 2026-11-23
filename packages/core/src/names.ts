import type { OutputFormat, Target } from "./write/write.ts";

/** Every target an output can be written for, in the order the CLI lists them. Output names carry one. */
export const OUTPUT_TARGETS: readonly Target[] = ["v4", "v4+v31", "v31"];

/** The name an export gets (main §4, §10; phase 3 §4): `<base>.<target>.<ext>`, where `<base>` is the file name
 * without folders (`/`) and without its last extension, as Node's `basename(name, extname(name))`.
 * Callers pass a bare file name (no folders): a Windows path (with `\`) must go through `basename` first.
 * A lorebook is always `.json`; a card takes the format's extension (an `.apng` input written as PNG becomes `.png`). */
export function outputName(fileName: string, kind: "card" | "lorebook", format: OutputFormat, target: Target = "v4"): string {
  const name = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  // As extname: no extension when the last dot leads the name (".hidden", ".") or the name is "..".
  const base = dot > 0 && name !== ".." ? name.slice(0, dot) : name;
  return `${base}.${target}.${kind === "lorebook" ? "json" : format}`;
}
