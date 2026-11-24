// Vitest global setup: fails the run if a test leaves a `ccedit-` temp folder behind in the test temp base
// (packages/core/test/helpers/tmp.ts). Leftovers are removed and named.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { cceditTmps, tmpBase } from "../packages/core/test/helpers/tmp.ts";

export default function setup(): () => void {
  const before = new Set(cceditTmps());
  return () => {
    const leaked = cceditTmps().filter((n) => !before.has(n));
    for (const n of leaked) rmSync(join(tmpBase(), n), { recursive: true, force: true });
    if (leaked.length > 0) throw new Error(`tests left ${leaked.length} temp folder(s) in ${tmpBase()}: ${leaked.join(", ")}`);
  };
}
