import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const names = ["no-original", "original-unchanged", "original-edited", "original-broken"];
const all = names.map((n) => fileURLToPath(new URL(`../../../fixtures/apps/aicc/${n}.aicc.png`, import.meta.url)));

test("inspect names each AICC fixture's form", async () => {
  for (const f of all) {
    const r = await cliKeeping(all, "inspect", f);
    expect(r.code).toBe(0);
    expect(r.out).toContain("form       aicc-card");
  }
});

test.each(names)("upgrade writes %s as a V4 card that validates", async (name) => {
  const w = await workspace();
  const r = await cliKeeping(all, "upgrade", all[names.indexOf(name)]!, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  const out = join(w.outDir, `${name}.aicc.v4+v31.png`);
  const lifted = liftFile(new Uint8Array(await readFile(out)), "out.png");
  expect(lifted.doc.spec).toBe("chara_card_v4");
  expect(lifted.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  const v = await cliKeeping([...all, out], "validate", out);
  expect(v.code).toBe(0);
});
