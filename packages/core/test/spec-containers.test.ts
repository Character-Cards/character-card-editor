import { describe, expect, test } from "vitest";
import { liftFile, liftJson, ReadError } from "../src/index.ts";
import { containerCases } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

/** Container cases that don't read as the spec's fixtures say today (run as test.fails). */
const KNOWN_CONTAINER_FAILURES = new Set<string>([
  "jpeg-charx",
]);

describe("spec container fixtures (fixtures/spec/containers)", () => {
  for (const c of containerCases()) {
    (KNOWN_CONTAINER_FAILURES.has(c.name) ? test.fails : test)(c.name, () => {
      if (c.reads === null) {
        let threw: unknown;
        try { liftFile(c.bytes, c.file); } catch (e) { threw = e; }
        expect(threw).toBeInstanceOf(ReadError);
        return;
      }
      const lift = liftFile(c.bytes, c.file);
      expect(withoutOwn(lift.doc)).toStrictEqual(withoutOwn(liftJson(c.cards[c.reads]).doc));
      // `via` is the chunk keyword (PNG) or the file name (CHARX); the chosen payload's location names it.
      const chosen = lift.source.payloads.find((p) => p.chosen)?.location ?? "";
      expect(chosen.endsWith(`:${c.via}`)).toBe(true);
    });
  }
});
