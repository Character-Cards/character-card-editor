// Temp folders for tests, e2e and pack-smoke. They go under the repo's git-ignored `.tmp/` (on disk, not a RAM-backed
// /tmp), or under $CCEDIT_TMPDIR when that is set. The root vitest config's global teardown fails the run if any
// `ccedit-` folder made during it is left behind.
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));

/** The base folder for test temp folders, created if missing. */
export function tmpBase(): string {
  const env = process.env["CCEDIT_TMPDIR"];
  const base = env ? (isAbsolute(env) ? env : resolve(env)) : join(REPO, ".tmp");
  mkdirSync(base, { recursive: true });
  return base;
}

/** A new empty folder under {@link tmpBase}; `prefix` must start with "ccedit-". The caller removes it. */
export function makeTmp(prefix: string): string {
  if (!prefix.startsWith("ccedit-")) throw new Error(`temp prefix must start with "ccedit-": ${prefix}`);
  return mkdtempSync(join(tmpBase(), prefix));
}

/** The `ccedit-` folders now in {@link tmpBase}. */
export function cceditTmps(): string[] {
  return readdirSync(tmpBase()).filter((n) => n.startsWith("ccedit-"));
}
