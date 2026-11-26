import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import type { JsonObject } from "../src/json.ts";

const P = (v: unknown): JsonObject => v as JsonObject;
const proto = (o: unknown) => (Object.hasOwn(P(o), "__proto__") ? Object.getOwnPropertyDescriptor(P(o), "__proto__")!.value : undefined);

describe("a __proto__ key survives the lift as an own property", () => {
  const v3 = JSON.parse(`{
    "spec": "chara_card_v3", "spec_version": "3.0",
    "__proto__": {"top": 1},
    "data": {
      "name": "A", "__proto__": {"field": 2},
      "extensions": {"__proto__": {"ext": 3}, "localizations": {"language": "en", "locales": {
        "__proto__": {"description": "d", "meta": {"origin": "author", "base_hashes": {"__proto__": "0123456789abcdef", "description": "0123456789abcdef"}}}
      }}},
      "character_book": {
        "__proto__": {"book": 4},
        "entries": [{"id": "e", "keys": ["k"], "content": "c", "__proto__": {"entry": 5},
          "extensions": {"localizations": {"__proto__": {"content": "x", "secondary_keys": ["y"]}}}}]
      }
    }
  }`);
  const lorebook = JSON.parse(`{"spec": "lorebook_v3", "data": {"__proto__": {"book": 6}, "entries": [{"id": "e", "keys": [], "content": "c", "__proto__": {"entry": 7}}]}}`);

  test("card", () => {
    const { doc } = liftJson(v3, { extras: false });
    const data = P(doc.data);
    expect(proto(data)).toEqual({ field: 2 });
    expect(proto(data.extensions)).toEqual({ ext: 3 });
    // `__proto__` is no language tag: the locale is dropped as V4 refuses it (CHOICES "Step 3, schema") and kept whole,
    // its own `__proto__` keys too.
    expect(data.localizations).toEqual({});
    const original = P(P(P(data.extensions).ccedit).original);
    const locale = P(original["/data/extensions/localizations/locales/__proto__"]);
    expect(locale).toEqual({ description: "d", meta: { origin: "author", base_hashes: { description: "0123456789abcdef", ["__proto__"]: "0123456789abcdef" } } });
    const hashes = P(P(locale.meta).base_hashes);
    expect(Object.getOwnPropertyDescriptor(hashes, "__proto__")!.value).toBe("0123456789abcdef");
    const book = P(data.character_book);
    expect(proto(book)).toEqual({ book: 4 });
    const entry = P((book.entries as unknown[])[0]);
    expect(proto(entry)).toEqual({ entry: 5 });
    expect(entry.localizations).toEqual({});
    const entryOriginal = P(P(P(entry.extensions).ccedit).original);
    expect(entryOriginal["/extensions/localizations/__proto__"]).toEqual({ content: "x", secondary_keys: ["y"] });
    for (const o of [data, data.extensions, locale, hashes, book, entry]) expect(Object.getPrototypeOf(o)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).field).toBeUndefined();
  });

  test("lorebook", () => {
    const { doc } = liftJson(lorebook, { extras: false });
    const data = P(doc.data);
    expect(proto(data)).toEqual({ book: 6 });
    expect(proto(P((data.entries as unknown[])[0]))).toEqual({ entry: 7 });
    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
  });
});
