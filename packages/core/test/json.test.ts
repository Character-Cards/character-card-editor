import { describe, expect, test } from "vitest";
import { deepEqual, indexedNulls, pyTruthy, withoutNulls } from "../src/json.ts";

describe("withoutNulls", () => {
  test("drops nulls at any depth but not inside extensions", () => {
    expect(withoutNulls({ a: null, b: [1, null, { c: null, d: 2 }], extensions: { x: null } })).toEqual({
      b: [1, { d: 2 }],
      extensions: { x: null },
    });
  });
  test("keeps a null extensions key itself", () => {
    expect(withoutNulls({ extensions: null })).toEqual({ extensions: null });
  });
});

describe("indexedNulls", () => {
  test("greetings and their hashes keep their indexes", () => {
    expect(
      indexedNulls({
        fr: { alternate_greetings: [null, "b"], meta: { base_hashes: { alternate_greetings: [null, "h"], name: null } } },
        de: "not an object",
      }),
    ).toEqual({
      fr: { alternate_greetings: ["", "b"], meta: { base_hashes: { alternate_greetings: ["", "h"], name: null } } },
      de: "not an object",
    });
  });
  test("non-objects pass through", () => {
    expect(indexedNulls(undefined)).toBeUndefined();
    expect(indexedNulls("x")).toBe("x");
  });
});

test("pyTruthy", () => {
  for (const v of [null, undefined, false, 0, "", [], {}]) expect(pyTruthy(v)).toBe(false);
  for (const v of [true, 1, "a", [0], { a: 1 }]) expect(pyTruthy(v)).toBe(true);
});

test("deepEqual ignores key order", () => {
  expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
  expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
  expect(deepEqual([1], [1, 2])).toBe(false);
});
