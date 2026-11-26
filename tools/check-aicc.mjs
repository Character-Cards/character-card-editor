// Local check, not run by tests or CI: `node tools/check-aicc.mjs <folder>` runs the built CLI's `upgrade` over every
// *.aicc.png in the folder (into a temp directory, accepting judgements), prints one line per file and a total, and exits 1 if any failed.
// Build first: `pnpm build`.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: node tools/check-aicc.mjs <folder>");
  process.exit(2);
}
const cli = new URL("../packages/cli/dist/ccedit.js", import.meta.url).pathname;
const files = readdirSync(folder).filter((f) => /\.aicc\.png$/i.test(f)).sort();
const tmp = mkdtempSync(join(tmpdir(), "ccedit-aicc-"));
let ok = 0;
let failed = 0;
try {
  for (const [i, file] of files.entries()) {
    const out = join(tmp, String(i));
    mkdirSync(out);
    const r = spawnSync(process.execPath, [cli, "upgrade", join(folder, file), "--guesses", "accept", "-o", out], { encoding: "utf8" });
    if (r.status === 0) {
      ok++;
      console.log(`ok      ${file}`);
    } else {
      failed++;
      const why = (r.stderr || r.stdout || r.error?.message || `exit ${r.status}`).trim().split("\n")[0];
      console.log(`FAILED  ${file}: ${why}`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`${ok} ok, ${failed} failed`);
process.exit(failed > 0 || files.length === 0 ? 1 : 0);
