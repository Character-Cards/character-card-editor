import { defaultTarget, detect, liftFileItems, unpack, type Target } from "@ccedit/core";
import type { Io } from "../io.ts";
import { readBytes } from "../inputs.ts";
import { CardError, chooseFormat, convert, type ConvertCommand } from "./convert.ts";

const HELP = `ccedit export <file|dir>… -o <dir> [options]

Writes V4 cards (and V4 lorebooks) to another target or container, as new files named <name>.<target>.<ext>.
Reads V4 only: a card named as an operand that isn't V4 fails ("run ccedit upgrade"). Nothing is converted beyond what a V4 reader
does. The input files are never written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                   Files found in a directory keep their sub-folders under <dir>; earlier
                                   ccedit outputs of the target being written (named <name>.<target>.<ext> and
                                   carrying provenance) are skipped, and so are cards there that aren't V4
                                   (one line each); upgrade outputs of other targets are read as inputs
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON)
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --format same|json|png|charx|folder
                                   container to write (default same; lorebooks are always json). folder writes
                                   <name>.v4/, a card folder (as ccedit unpack); never into a folder that exists
                                   and isn't empty, whatever --force says; V4 only (no --target v31 or v4+v31)
  --image <file.png>               the picture of the one card written (a PNG; read only, never written).
                                   A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out extensions.ccedit.source
  --tidy-macros yes|no             write {{User}}, {{ CHAR }} and the like as {{user}} and {{char}} (default yes;
                                   not for --format folder); the inputs are never changed
  -r, --recursive                  read directories recursively (card folders found there are not read)
  --force                          replace earlier outputs (never inputs)
`;

export const EXPORT: ConvertCommand = {
  name: "export",
  help: HELP,
  read(bytes, fileName) {
    // No V4 file holds several items: a package of characters and books is upgraded first.
    const lifts = liftFileItems(bytes, fileName);
    if (lifts.some((l) => l.report.form !== "v4" && l.report.form !== "lorebook-v4")) throw new CardError("not a V4 card; run ccedit upgrade");
    return lifts;
  },
  // Only the target this file would be written as: an upgrade's .v4. or .v4+v31. outputs are what export reads.
  async earlierTargets(path, opts): Promise<readonly Target[]> {
    if (opts.format === "folder") return []; // a folder export writes no card files
    try {
      const unpacked = unpack(await readBytes(path));
      const format = chooseFormat(opts.format, detect(unpacked.chosen.json).kind, unpacked.container);
      return [(opts.target as Target | undefined) ?? defaultTarget(format)];
    } catch {
      return []; // unreadable: not an earlier output; pass 1 reports it
    }
  },
};

export const exportCommand = (args: readonly string[], io: Io): Promise<number> => convert(EXPORT, args, io);
