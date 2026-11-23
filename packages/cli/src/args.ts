import { parseArgs } from "node:util";

export interface ReadOnlyArgs {
  json: boolean;
  recursive: boolean;
  help: boolean;
  positionals: string[];
}

/** The options inspect and validate share: `--json`, `-r`, `-h` and file/directory operands. */
export function parseReadOnlyArgs(args: readonly string[]): ReadOnlyArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { json: { type: "boolean" }, recursive: { type: "boolean", short: "r" }, help: { type: "boolean", short: "h" } },
  });
  return { json: values.json ?? false, recursive: values.recursive ?? false, help: values.help ?? false, positionals };
}
