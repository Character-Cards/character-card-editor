import { readFile } from "node:fs/promises";
import {
  isPng, planCard, readPng, readText, writeChunks, type Binaries, type Change, type JsonObject, type OutputFormat, type Target,
} from "@ccedit/core";
import { readFailure } from "./inputs.ts";

/** Text chunks a PNG input's picture doesn't keep (unpack takes them out): card data and legacy asset files. */
const CARD_DATA = (keyword: string) => ["ccv4", "ccv3", "chara"].includes(keyword) || keyword.startsWith("chara-ext-asset_:");

/** Reads and checks an --image file (PNG signature). Returns its bytes, or a string saying why it can't be used.
 * The picture is kept as a PNG input's is: card and legacy asset chunks, and bytes after IEND, are left out. It is read
 * with the writer's limit (1,000,000 chunks of any kind), not the reader's caps on card and asset chunks: the writer it
 * feeds takes such a picture and removes those chunks. */
export async function readImageOption(path: string): Promise<Uint8Array | string> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
  if (!isPng(bytes)) return "not a PNG picture";
  try {
    return writeChunks(readPng(bytes, "picture").chunks.filter((c) => !CARD_DATA(readText(c)?.keyword ?? "")));
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
}

/** The card's binaries with the picture set, and the info Change recording it
 * ("picture added from <name>" / "picture replaced from <name>", step "cli.image", kind "info"). */
export function withImage(binaries: Binaries, bytes: Uint8Array, fileName: string): { binaries: Binaries; change: Change } {
  const had = binaries.image !== undefined;
  return {
    binaries: { ...binaries, image: bytes },
    change: {
      id: "cli.image:image", step: "cli.image", kind: "info", path: "image",
      before: had ? `${binaries.image!.length} bytes` : undefined, after: `${fileName} (${bytes.length} bytes)`, specRef: "phase 5 §6",
      message: `picture ${had ? "replaced" : "added"} from ${fileName}`,
    },
  };
}

/** Why the --image picture can't go into this card as written in `format`, or undefined. A lorebook has no picture;
 * JSON, and a CHARX without a ccdefault: icon, have no place for one (the writer would record it as a loss).
 * Throws what planCard throws (WriteError). */
export function pictureRefusal(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, format: OutputFormat, target: Target): string | undefined {
  if (kind === "lorebook") return "--image: a lorebook has no picture";
  const { changes } = planCard(doc, binaries, format, { target });
  if (!changes.some((c) => c.step === "write.binaries" && c.path === "image")) return undefined;
  return format === "charx"
    ? "--image: CHARX keeps a picture only as the file of an icon whose uri is ccdefault:, and this card has none; use --format png"
    : `--image: ${format} output has no place for the picture; use --format png`;
}
