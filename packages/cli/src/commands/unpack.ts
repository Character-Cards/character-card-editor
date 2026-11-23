import type { Io } from "../io.ts";
import { convert } from "./convert.ts";
import { EXPORT } from "./export.ts";

const HELP = `ccedit unpack <file|dir>… -o <dir> [options]

Writes each V4 card or lorebook as a card folder <name>.v4/ (export --format folder): prose as Markdown, one folder
per lorebook entry, the picture and embedded files as themselves. "ccedit pack" rebuilds the card from it exactly.
Reads V4 only: a card that isn't V4 fails ("run ccedit upgrade"). The input files are never written, replaced,
renamed or deleted, and a folder that exists and isn't empty is never replaced.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder)
  --image <file.png>               the picture of the one card written (a PNG; read only, never written)
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out the source file's name and sha256 from ccedit-folder.json
  -r, --recursive                  read directories recursively (card folders found there are not read)
  --force                          replace an earlier report (never a folder, never an input)
`;

export const unpack = (args: readonly string[], io: Io): Promise<number> => convert({ ...EXPORT, name: "unpack", help: HELP }, args, io);
