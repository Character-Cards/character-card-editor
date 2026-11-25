import { expect, test } from "vitest";
import { detect } from "../src/detect.ts";

test.each([
  [{ spec: "chara_card_v4", spec_version: "4.10", data: {} }, "card", "v4", [4, 10]],
  [{ spec: "chara_card_v4", spec_version: "four", data: {} }, "card", "v4", [4, 0]],
  [{ spec: "chara_card_v3", spec_version: "3.0", data: {} }, "card", "v3", [3, 0]],
  [{ spec: "chara_card_v3", spec_version: "3.0", data: { extensions: { rating: "adult" } } }, "card", "v3+3.1", [3, 0]],
  [{ spec: "chara_card_v2", spec_version: "2.0", data: {} }, "card", "v2", [2, 0]],
  [{ spec: "chara_card_v2", data: { extensions: { narration: {} } } }, "card", "v2-labelled+3.1", null],
  [{ spec: "chara_card_v3", data: { extensions: { depth_prompt: {}, talkativeness: "0.5" } } }, "card", "v3", null],
  [{ name: "Old", description: "d" }, "card", "v1", null],
  [{ name: "Old", data: { name: "New" } }, "card", "v2", null],
  [{ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [] } }, "lorebook", "lorebook-v4", [4, 0]],
  [{ spec: "lorebook_v3", data: { entries: [] } }, "lorebook", "lorebook-v3", null],
  [{ entries: [] }, "lorebook", "lorebook-v2", null],
  [{ entries: [], name: "Book" }, "lorebook", "lorebook-v2", null],
  [{ spec: "aicc_card", spec_version: "1.0", data: {} }, "card", "aicc-card", [1, 0]],
  [{ spec: "aicc_card", data: { name: "A" } }, "card", "aicc-card", null],
])("%j", (json, kind, form, version) => {
  expect(detect(json)).toEqual({ kind, form, specVersion: version });
});

test("not a card", () => {
  expect(() => detect([1])).toThrow(/not a character card/);
  expect(() => detect({ spec: "something_else" })).toThrow(/not a character card/);
});

test("an AICC file without card data", () => {
  for (const data of [undefined, null, "x", [1]]) {
    expect(() => detect({ spec: "aicc_card", spec_version: "1.0", data })).toThrow("This AICC file has no card data.");
  }
});
