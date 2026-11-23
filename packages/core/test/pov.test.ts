import { expect, test } from "vitest";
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
  expect(liftedNotes({ en: "Hi", de: " Hallo ", "bad_tag!": "x", fr: "" }, "de")).toEqual({
    locales: { en: { creator_notes: "Hi" } },
    shown: "Hallo",
  });
});
