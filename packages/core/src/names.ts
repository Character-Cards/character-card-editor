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

/** Characters an output base keeps: letters and digits of any script, each with the combining marks after it. A
 * mark with no letter or digit before it stands alone and is not kept. */
const KEPT = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
let graphemes: Intl.Segmenter | undefined;
const MAX_BASE = 80;

/** An output base from a card's name (phase 4 §2.5): letters and digits (any script) kept with their combining
 * marks; every other run of characters becomes one "-"; leading and trailing "-" trimmed; cut to 80 characters (code
 * points), only between whole grapheme clusters (phase 8 §4.1), except that a first cluster over 80 code points keeps
 * its base character and the marks that fit; "" becomes "untitled". Never contains "." or "/", so
 * outputName(baseNameFor(name), …) keeps the whole base. Grapheme boundaries follow the engine's Unicode/ICU version, so
 * the CLI (Node) and a browser may cut a long name in some scripts at a slightly different place. */
export function baseNameFor(name: string): string {
  const joined = (name.match(KEPT) ?? []).join("-");
  let kept = "";
  let count = 0;
  for (const { segment } of (graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" })).segment(joined)) {
    const points = [...segment];
    if (count + points.length > MAX_BASE) {
      // Never drop the first cluster to nothing: keep its base character and as many marks as fit.
      if (count === 0) kept = points.slice(0, MAX_BASE).join("");
      break;
    }
    kept += segment;
    count += points.length;
  }
  const cut = kept.replace(/-+$/, "");
  return cut === "" ? "untitled" : cut;
}

/** The file name an item of a multi-item file (phase 7 §2.4) is named by: `<base>.<slug>.<ext>`, the slug
 * baseNameFor(label), so outputName gives `<base>.<slug>.<target>.<ext>`. `<base>` and `<ext>` split the bare name as
 * outputName does; a name without an extension gets a trailing "." (outputName then keeps `<base>.<slug>` whole). */
export function itemFileName(fileName: string, label: string): string {
  const name = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const split = dot > 0 && name !== "..";
  return `${split ? name.slice(0, dot) : name}.${baseNameFor(label)}${split ? name.slice(dot) : "."}`;
}
