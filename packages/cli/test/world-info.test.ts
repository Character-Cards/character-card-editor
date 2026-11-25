import { expect, test } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const fixture = fileURLToPath(new URL("../../../fixtures/world-info/saltmarsh.json", import.meta.url));

test("inspect reads SillyTavern World Info", async () => {
  const text = await cliKeeping([fixture], "inspect", fixture);
  expect(text.code).toBe(0);
  expect(text.out).toContain("form       st-world-info");
  // Four Appendix F judgements; one entry's settings are §13.4 step 6's (mechanical).
  expect(text.out).toMatch(/4 judgements/);
  const json = await cliKeeping([fixture], "inspect", "--json", fixture);
  expect(JSON.parse(json.out)[0]).toMatchObject({ file: fixture, form: "st-world-info" });
});

test("upgrade writes a V4 lorebook that validates and re-reads with nothing to change", async () => {
  const w = await workspace();
  const skipped = await cliKeeping([fixture], "upgrade", fixture, "-o", w.outDir);
  expect(skipped.code).toBe(2);
  expect(skipped.out + skipped.err).toMatch(/saltmarsh\.json: skipped, 4 judgements/);
  const r = await cliKeeping([fixture], "upgrade", fixture, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  const out = join(w.outDir, "saltmarsh.v4.json");
  const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
  expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0" });
  // The entries in key order (references/app-readers.md, ST-WI step 3).
  expect(((doc.data as JsonObject).entries as JsonObject[]).map((e) => e.id)).toEqual([0, 1, 2, 3, 4]);
  expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: "saltmarsh.json", form: "st-world-info" } });
  const again = liftFile(new Uint8Array(await readFile(out)), "saltmarsh.v4.json");
  expect(again.report.form).toBe("lorebook-v4");
  expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  const v = await cliKeeping([out], "validate", out);
  expect(v.code).toBe(0);
  expect(v.out).toContain("ok");
});

test("inspect says losses, not losss", async () => {
  const w = await workspace();
  // One loss: the entry's characterFilter, which SillyTavern's conversion leaves out (ST-WI step 16), so the singular.
  const one = join(w.inDir, "one.json");
  await writeFile(one, JSON.stringify({ entries: { 0: { uid: 0, key: ["a"], content: "A", position: 0, characterFilter: { names: ["B"] } } } }));
  const text = await cliKeeping([one], "inspect", one);
  expect(text.out).toMatch(/\b1 loss\b/);
  // Five characterFilter fields and §13.4 step 3's at-depth position field.
  const many = await cliKeeping([fixture], "inspect", fixture);
  expect(many.out).toMatch(/\b6 losses\b/);
  expect(many.out).not.toContain("losss");
  expect(text.out).not.toContain("losss");
});
