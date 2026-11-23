import { describe, expect, test } from "vitest";
import type { Change, JsonObject } from "@ccedit/core";
import { whereKept } from "../src/panels/kept.ts";

const change = (path: string, before: unknown): Change =>
  ({ id: "c", step: "s", kind: "loss", path, before, after: undefined, specRef: "", message: "" }) as Change;

describe("whereKept", () => {
  test("two string-boolean fields keep their own keys (the holder-relative key wins over the equal value)", () => {
    const card = {
      data: {
        character_book: {
          entries: [{ extensions: { ccedit: { original: { "/use_regex": "false", "/enabled": "false" } } } }],
        },
      },
    } as unknown as JsonObject;
    const base = "/data/character_book/entries/0";
    expect(whereKept(card, "card", change(`${base}/enabled`, "false"))?.key).toBe("/enabled");
    expect(whereKept(card, "card", change(`${base}/use_regex`, "false"))?.key).toBe("/use_regex");
  });

  test("the card's map is keyed by the source root; a value that is nowhere is not found", () => {
    const card = { data: { extensions: { ccedit: { original: { "/a": 1, "/b": 1 } } } } } as unknown as JsonObject;
    expect(whereKept(card, "card", change("/b", 1))?.key).toBe("/b");
    expect(whereKept(card, "card", change("/c", 2))).toBeUndefined();
  });
});
