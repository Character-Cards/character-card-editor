#!/usr/bin/env node
import type { Io } from "./io.ts";
import { diffCommand } from "./commands/diff.ts";
import { inspect } from "./commands/inspect.ts";
import { pack } from "./commands/pack.ts";
import { exportCommand } from "./commands/export.ts";
import { unpack } from "./commands/unpack.ts";
import { upgrade } from "./commands/upgrade.ts";
import { validate } from "./commands/validate.ts";
import { CLI_VERSION } from "./version.ts";

const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack, pack, diff: diffCommand };

export const USAGE = `ccedit <command> [options]

Commands:
  inspect <file…>                 what a file holds
  validate <file…> [--json]       check V4 files against the schema and lint rules
  upgrade <in…> -o <dir>          convert cards to V4 (never touches the inputs)
  export <in…> -o <dir>           write V4 cards as V4 + V3.1 or V3.1 (never touches the inputs)
  unpack <in…> -o <dir>           write V4 cards as card folders (export --format folder)
  pack <folder…> -o <dir>         rebuild cards from card folders (never touches the folders)
  diff <a> <b> [--json]           compare two V4 cards or card folders (exit 0 same, 1 different, 2 error)

Run "ccedit <command> --help" for a command's options.`;

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const [command] = argv;
  if (command === "--version" || command === "-v") {
    io.out(`${CLI_VERSION}\n`);
    return 0;
  }
  if (command === undefined || command === "--help" || command === "-h") {
    io.out(`${USAGE}\n`);
    return command === undefined ? 1 : 0;
  }
  const handler = COMMANDS[command];
  if (handler) {
    try {
      return await handler(argv.slice(1), io);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === "ENOENT") {
        io.err(`${command}: no such file or directory: ${err.path ?? ""}\n`);
        return 1;
      }
      if (err.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" || err.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
        io.err(`${command}: ${err.message}\n`);
        return 1;
      }
      throw e;
    }
  }
  io.err(`Unknown command: ${command}\n${USAGE}\n`);
  return 1;
}

if (import.meta.main) {
  const code = await run(process.argv.slice(2), {
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
  });
  process.exitCode = code;
}
