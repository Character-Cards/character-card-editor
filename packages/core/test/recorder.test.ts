import { expect, test } from "vitest";
import { Recorder, keepOriginal } from "../src/recorder.ts";
import type { JsonObject } from "../src/json.ts";

test("ids are step:path, numbered on repeats", () => {
  const rec = new Recorder();
  const base = { kind: "info", before: undefined, after: undefined, specRef: "§2.3", message: "m" } as const;
  expect(rec.add({ ...base, step: "nulls", path: "/data" }).id).toBe("nulls:/data");
  expect(rec.add({ ...base, step: "nulls", path: "/data" }).id).toBe("nulls:/data#2");
  expect(rec.add({ ...base, step: "nulls", path: "/data/x" }).id).toBe("nulls:/data/x");
  expect(rec.changes).toHaveLength(3);
});

test("keepOriginal creates extensions.ccedit.original", () => {
  const holder: JsonObject = { name: "x" };
  keepOriginal(holder, "/secondary_keys", ["a"]);
  keepOriginal(holder, "/selective", false);
  expect(holder).toEqual({
    name: "x",
    extensions: { ccedit: { original: { "/secondary_keys": ["a"], "/selective": false } } },
  });
});
