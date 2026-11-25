import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { liftedNotes, povTags, readPov } from "../src/lift/pov.ts";

test("readPov", () => {
  expect(readPov(["Male POV", "x"], undefined)).toEqual({ genders: ["male"] });
  expect(readPov(["any pov"], { genders: ["male"] })).toEqual({ genders: [] });
  expect(readPov(["female pov", "any pov"], { genders: ["nonbinary"], role: "r" })).toEqual({ genders: ["female", "nonbinary"], role: "r" });
  expect(readPov(["male pov"], { genders: ["male"] })).toEqual({ genders: ["male"] });
  expect(readPov(["fantasy"], undefined)).toBeUndefined();
});

test("povTags", () => {
  expect(povTags({ genders: [] })).toEqual(["any pov"]);
  expect(povTags({ genders: ["male", "female"] })).toEqual(["female pov", "male pov"]);
  expect(povTags({ role: "x" })).toEqual([]);
});

test("liftedNotes", () => {
  // packages/CHOICES.md, "`creator_notes_multilingual`": each key as it is, the text as it is; the language subtag
  // compared without regard to case; a value that is not a string, or is empty, makes no locale.
  expect(liftedNotes({ en: "Hi", DE: " Hallo ", "bad_tag!": "x", fr: "", it: 5 }, "de")).toEqual({
    locales: { en: { creator_notes: "Hi" }, "bad_tag!": { creator_notes: "x" } },
    shown: " Hallo ",
  });
  expect(liftedNotes({ en: "" }, "en")).toEqual({ locales: {}, shown: "" });
  expect(liftedNotes({ en: "Hi" }, undefined)).toEqual({ locales: { en: { creator_notes: "Hi" } }, shown: undefined });
});

test("pov.ts: no local shadows the own() helper, and liftedNotes' comment names its parameter", () => {
  const source = readFileSync(new URL("../src/lift/pov.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/\b(?:const|let|var)\s+own\b/);
  expect(source).not.toMatch(/\(`own`,/);
  expect(source).toMatch(/\(`ownLang`, the primary\s+(?:\* )?subtag/);
});
