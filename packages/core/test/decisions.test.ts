import { describe, expect, test } from "vitest";
import {
  applyDecisions, applyGuesses, decisionKey, DecisionsFileError, liftJson, parseDecisionsFile, type JsonObject,
} from "../src/index.ts";

// Two judgements: the NSFW tag read as rating: adult, and the point-of-view tag read into user_pov.
const lifted = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "A", tags: ["NSFW", "male pov"] } });
const [rating, pov] = lifted.report.changes.filter((c) => c.kind === "judgement");
const dataOf = (doc: JsonObject) => doc.data as JsonObject;

describe("applyDecisions", () => {
  test("accept keeps, reject applies alternatives[0], edit sets the value; unmatched keys are listed", () => {
    const out = applyDecisions(lifted.doc, lifted.report, {
      [decisionKey(rating!)]: { kind: "edit", value: "mature" },
      [decisionKey(pov!)]: { kind: "reject" },
      "nothing/here": { kind: "accept" },
    });
    expect(dataOf(out.doc).rating).toBe("mature");
    expect(dataOf(out.doc).user_pov).toBeUndefined();
    expect(out.decided).toEqual([rating!.id, pov!.id]);
    expect(out.notApplied).toEqual(["nothing/here"]);
    expect(dataOf(lifted.doc).rating).toBe("adult"); // the input is not changed
  });

  test("applyGuesses leaves the decided judgements alone", () => {
    const out = applyDecisions(lifted.doc, lifted.report, { [decisionKey(rating!)]: { kind: "accept" } });
    const doc = applyGuesses(out.doc, lifted.report, "reject", new Set(out.decided));
    expect(dataOf(doc).rating).toBe("adult");
    expect(dataOf(doc).user_pov).toBeUndefined();
  });
});

describe("parseDecisionsFile", () => {
  test("a file the web app exports is read as it is", () => {
    const file = { tool: "ccedit", version: 1, decisions: { k: { kind: "edit", value: { a: 1 } }, j: { kind: "accept" } } };
    expect(parseDecisionsFile(file)).toEqual(file);
  });
  test.each([
    [null, /not a ccedit decisions file/],
    [{ tool: "ccedit", version: "1", decisions: {} }, /version "1" is not 1/],
    [{ tool: "ccedit", version: 1, decisions: [] }, /"decisions" is not an object/],
    [{ tool: "ccedit", version: 1, decisions: { k: { kind: "edit" } } }, /the decision for k is not/],
  ])("%j is refused", (json, message) => {
    expect(() => parseDecisionsFile(json)).toThrow(DecisionsFileError);
    expect(() => parseDecisionsFile(json)).toThrow(message);
  });
});
