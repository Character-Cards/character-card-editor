import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { choosePicturePrompt, FAMILY_FALLBACK, PICTURE_FAMILIES, STANDARD_EMOTIONS, type PictureChoice } from "../src/pictures.ts";
import { refChoosePicturePrompt } from "./helpers/reference.ts";

interface Case { name: string; card: unknown; options: { family?: string; sha256?: string; emotion?: string }; expect: Record<string, unknown> }
const cases = JSON.parse(readFileSync(new URL("../../../fixtures/spec/pictures/choose.json", import.meta.url), "utf8")) as Case[];

/** The fixture's snake_case form of a choice. */
const asFixture = (c: PictureChoice) => ({
  positive: c.positive, negative: c.negative, emotion_text: c.emotionText, source: c.source, engine: c.engine,
  exact: c.exact, model: c.model, seed: c.seed, loras: c.loras, settings: c.settings,
});

describe("fixtures/spec/pictures/choose.json", () => {
  test("has 15 cases", () => expect(cases).toHaveLength(15));
  for (const c of cases) test(c.name, () => expect(asFixture(choosePicturePrompt(c.card, c.options))).toEqual(c.expect));
});

test("Appendix G and §7.5 tables", () => {
  expect(PICTURE_FAMILIES.map((f) => f.key)).toEqual(["sd1", "sd2", "sdxl", "pony", "illustrious", "noobai", "sd3", "flux1", "qwen-image", "novelai-v3", "novelai-v4"]);
  expect(Object.fromEntries(PICTURE_FAMILIES.filter((f) => f.fallback).map((f) => [f.key, f.fallback]))).toEqual(FAMILY_FALLBACK);
  expect(STANDARD_EMOTIONS).toEqual(["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving"]);
});

test("the choice never changes the card", () => {
  const card = cases[0]!.card;
  const before = JSON.stringify(card);
  const c = choosePicturePrompt(card, cases[0]!.options);
  (c.model as Record<string, unknown>).name = "changed";
  expect(JSON.stringify(card)).toBe(before);
});

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const word = fc.constantFrom("", "tall", "(tall:1.2)", "A tall woman.");
const valueish = fc.oneof(word, fc.integer({ min: -2, max: 9 }), fc.constant(null), fc.constant([]));
const hashes = fc.constantFrom(SHA, SHA.slice(0, 10).toUpperCase(), SHA.slice(0, 9), "b".repeat(64), " " + SHA + " ", "zz");
const families = fc.constantFrom("sdxl", "pony", "noobai", "illustrious", "flux1", "FLUX1", " pony ", "other");
const emotionNames = fc.constantFrom("happy", "joy", "Smile", "blush", "unknown", "", " Happy ");
const emotions = fc.dictionary(emotionNames, valueish, { maxKeys: 3 });
const model = fc.oneof(fc.record({ sha256: hashes, name: word }, { requiredKeys: [] }), word);
const lora = fc.oneof(fc.record({ name: word, weight: fc.double({ noNaN: true }) }, { requiredKeys: [] }), word);
const entry = fc.oneof(
  fc.record({
    positive: valueish, negative: valueish, emotions, model, loras: fc.oneof(fc.array(lora, { maxLength: 2 }), word),
    seed: fc.oneof(fc.integer({ min: -1, max: 10 }), fc.double({ noNaN: true }), fc.constant(2 ** 53)), steps: fc.integer(), cfg: fc.double({ noNaN: true }),
  }, { requiredKeys: [] }),
  word,
);
const pictureCard = fc.record({
  spec: fc.constant("chara_card_v4"),
  data: fc.record({
    appearance: valueish,
    picture_prompt: fc.oneof(fc.record({ positive: valueish, negative: valueish, emotions, engines: fc.dictionary(families, entry, { maxKeys: 3 }) }, { requiredKeys: [] }), word),
  }, { requiredKeys: [] }),
});
const options = fc.record({ family: families, sha256: hashes, emotion: emotionNames }, { requiredKeys: [] });

test("agrees with the reference on generated cards", () => {
  fc.assert(fc.property(pictureCard, options, (card, opts) => {
    expect(choosePicturePrompt(card, opts)).toEqual(refChoosePicturePrompt(card, opts));
  }), { numRuns: 500 });
});
