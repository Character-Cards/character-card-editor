import { liftFileItems, OUTPUT_TARGETS } from "@ccedit/core";
import type { Io } from "../io.ts";
import { convert, type ConvertCommand } from "./convert.ts";

const HELP = `ccedit upgrade <file|dir>… -o <dir> [options]

Converts cards to Card V4 and writes them as new files named <name>.<target>.<ext>. A file holding several items
(a Voxta package's characters and books) gives one output per item, named <name>.<item>.<target>.<ext>. The
input files are never written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                   Files found in a directory keep their sub-folders under <dir>; earlier
                                   ccedit outputs found there (named *.v4.*, *.v4+v31.* or *.v31.* and carrying
                                   provenance) are skipped, not read as inputs
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON). v4+v31 adds a
                                   V3.1 copy (a ccv3 chunk, or card.json) for applications that don't read V4;
                                   v31 writes V3.1 only. No chara (V2) chunk is ever written
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --format same|json|png|charx|folder
                                   container to write (default same; lorebooks are always json). folder writes
                                   <name>.v4/, a card folder; never into a folder that exists and isn't empty,
                                   whatever --force says; V4 only (no --target v31 or v4+v31)
  --decisions <file.json>          replay a decisions file from the web app before --guesses
  --image <file.png>               the picture of the one card written (a PNG; read only, never written).
                                   A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
  --guesses fail|accept|reject     cards with judgement changes left: skip them (default), keep the readings, or undo them
  --report <file.json|file.md>     write the report
  --loss-report <file.json|folder> write what the spec's conversion rules (§13) drop, keep or change, as the
                                   spec's loss report; with several inputs a folder, one <output name>.losses.json
                                   each. Always the spec's base path, even where ccedit's extras convert more.
                                   V1–V4 cards and lorebooks only
  --no-provenance                  leave out extensions.ccedit.source
  -r, --recursive                  read directories recursively (card folders found there are not read)
  --force                          replace earlier outputs (never inputs)
`;

const UPGRADE: ConvertCommand = {
  name: "upgrade",
  help: HELP,
  read: (bytes, fileName) => liftFileItems(bytes, fileName),
  // Every target: an in-place re-run must never read any earlier output as a card to upgrade.
  earlierTargets: async () => OUTPUT_TARGETS,
};

export const upgrade = (args: readonly string[], io: Io): Promise<number> => convert(UPGRADE, args, io);
