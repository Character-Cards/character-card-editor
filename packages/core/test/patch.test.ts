import { describe, expect, test } from "vitest";
import { PatchError, applyPatch, getAt, pointer, setOrRemove } from "../src/patch.ts";

describe("pointer", () => {
  test("escapes ~ and /", () => expect(pointer("data", "a/b", "c~d", 3)).toBe("/data/a~1b/c~0d/3"));
});

describe("applyPatch", () => {
  const doc = { data: { name: "A", tags: ["x", "y"], ext: { "a/b": 1 } } };
  test("add, replace, remove without mutating", () => {
    const out = applyPatch(doc, [
      { op: "add", path: "/data/rating", value: "adult" },
      { op: "replace", path: "/data/name", value: "B" },
      { op: "remove", path: "/data/tags/0" },
      { op: "add", path: "/data/tags/-", value: "z" },
      { op: "remove", path: "/data/ext/a~1b" },
      { op: "remove", path: "/data/missing" },
    ]);
    expect(out).toEqual({ data: { name: "B", tags: ["y", "z"], ext: {}, rating: "adult" } });
    expect(doc.data.name).toBe("A");
  });
  test("replace of a missing key throws", () => {
    expect(() => applyPatch(doc, [{ op: "replace", path: "/data/nope", value: 1 }])).toThrow(/does not exist/);
  });
  test("prototype keys are never walked or set", () => {
    for (const op of ["add", "replace"] as const) {
      expect(() => applyPatch({}, [{ op, path: "/__proto__/x", value: 1 }])).toThrow(PatchError);
      expect(() => applyPatch({}, [{ op, path: "/__proto__", value: { x: 1 } }])).toThrow(PatchError);
    }
    expect(() => applyPatch({}, [{ op: "add", path: "/constructor/prototype/x", value: 1 }])).toThrow(PatchError);
    expect(({} as any).x).toBeUndefined();
    const target = {};
    try {
      applyPatch(target, [{ op: "add", path: "/__proto__", value: { x: 1 } }]);
    } catch {}
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
  });
  test("getAt and setOrRemove", () => {
    expect(getAt(doc, "/data/tags/1")).toBe("y");
    expect(getAt(doc, "/data/none")).toBeUndefined();
    expect(setOrRemove("/data/x", undefined)).toEqual({ op: "remove", path: "/data/x" });
    expect(setOrRemove("/data/x", 2)).toEqual({ op: "add", path: "/data/x", value: 2 });
  });
});
