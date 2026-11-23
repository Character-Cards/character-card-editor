import { expect } from "vitest";
import { applyPatch } from "../../src/patch.ts";
import type { JsonObject } from "../../src/json.ts";
import type { UpgradeReport } from "../../src/model.ts";

/** No judgement patches a path equal to, or inside, a path another judgement patches. */
export function expectDisjointJudgements(report: UpgradeReport): void {
  const owned: [string, string][] = [];
  for (const c of report.changes.filter((c) => c.kind === "judgement")) {
    for (const op of c.alternatives?.[0]?.apply ?? []) owned.push([c.id, op.path]);
  }
  for (const [id, path] of owned) {
    for (const [other, p] of owned) {
      if (id === other) continue;
      expect(path === p || path.startsWith(`${p}/`) || p.startsWith(`${path}/`), `${id} and ${other} overlap at ${path}`).toBe(false);
    }
  }
}

/** The document with every judgement rejected. */
export function rejectAll(doc: JsonObject, report: UpgradeReport): JsonObject {
  return report.changes
    .filter((c) => c.kind === "judgement")
    .reduce((d, c) => applyPatch(d, c.alternatives![0]!.apply), doc);
}
