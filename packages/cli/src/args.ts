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

export interface UpgradeArgs {
  out: string | undefined;
  target: string;
  format: string;
  guesses: string;
  report: string | undefined;
  decisions: string | undefined;
  provenance: boolean;
  recursive: boolean;
  force: boolean;
  help: boolean;
  positionals: string[];
}

/** upgrade's options. Value checks live in the command, which words each refusal. */
export function parseUpgradeArgs(args: readonly string[]): UpgradeArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      target: { type: "string", default: "v4" },
      format: { type: "string", default: "same" },
      guesses: { type: "string", default: "fail" },
      report: { type: "string" },
      decisions: { type: "string" },
      "no-provenance": { type: "boolean" },
      recursive: { type: "boolean", short: "r" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  return {
    out: values.out, target: values.target, format: values.format, guesses: values.guesses, report: values.report,
    decisions: values.decisions, provenance: !values["no-provenance"], recursive: values.recursive ?? false,
    force: values.force ?? false, help: values.help ?? false, positionals,
  };
}
