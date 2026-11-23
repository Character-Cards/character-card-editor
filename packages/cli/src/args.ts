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

export interface ConvertArgs {
  out: string | undefined;
  /** Absent: each card gets defaultTarget(format). */
  target: string | undefined;
  format: string;
  v4Only: string;
  /** upgrade only (export has no judgements). */
  guesses: string;
  decisions: string | undefined;
  /** --image: a PNG whose picture the one card written gets. */
  image: string | undefined;
  report: string | undefined;
  provenance: boolean;
  recursive: boolean;
  force: boolean;
  help: boolean;
  positionals: string[];
}

/** upgrade's and export's options; export doesn't take --guesses or --decisions (an unknown option there).
 * Value checks live in the command, which words each refusal. */
export function parseConvertArgs(args: readonly string[], command: "upgrade" | "export"): ConvertArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      target: { type: "string" },
      format: { type: "string", default: "same" },
      "v4-only": { type: "string", default: "keep" },
      ...(command === "upgrade" ? { guesses: { type: "string", default: "fail" }, decisions: { type: "string" } } as const : {}),
      image: { type: "string" },
      report: { type: "string" },
      "no-provenance": { type: "boolean" },
      recursive: { type: "boolean", short: "r" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const v = values as typeof values & { guesses?: string; decisions?: string };
  return {
    out: v.out, target: v.target, format: v.format, v4Only: v["v4-only"], guesses: v.guesses ?? "accept", decisions: v.decisions, image: v.image,
    report: v.report, provenance: !v["no-provenance"], recursive: v.recursive ?? false, force: v.force ?? false,
    help: v.help ?? false, positionals,
  };
}
