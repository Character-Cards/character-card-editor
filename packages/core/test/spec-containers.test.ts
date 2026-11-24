import { describe, expect, test } from "vitest";
import { liftFile, liftJson, ReadError } from "../src/index.ts";
import { containerCases, type ContainerCase } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

/** Container cases that don't read as the spec's fixtures say today (run as test.fails), with the exact failure
 * each shows. */
const KNOWN_CONTAINER_FAILURES = new Map<string, RegExp>([
  ["jpeg-charx", /not JSON, a PNG picture or a CHARX archive/],
]);

/** Run a known-failing case so that test.fails holds only while this exact failure remains: any other outcome
 * (passing, or failing differently) returns normally, which test.fails reports as a failure. */
function expectKnownFailure(name: string, body: () => void): void {
  const want = KNOWN_CONTAINER_FAILURES.get(name)!;
  try {
    body();
  } catch (e) {
    if (e instanceof ReadError && want.test(e.message)) throw e;
  }
}

function check(c: ContainerCase): void {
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
}

describe("spec container fixtures (fixtures/spec/containers)", () => {
  for (const c of containerCases()) {
    if (KNOWN_CONTAINER_FAILURES.has(c.name)) test.fails(c.name, () => expectKnownFailure(c.name, () => check(c)));
    else test(c.name, () => check(c));
  }
});
