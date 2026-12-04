import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { RULES } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import { card, found, scanned } from "./helpers/lint.ts";

const severity = (id: string) => RULES.find((r) => r.id === id)!.maxSeverity;
const pp = (picture_prompt: unknown) => card({ picture_prompt: picture_prompt as JsonObject });
const IDS = ["picture-top-level-syntax", "picture-engine-key", "expression-name", "lora-without-file"];

describe("picture-top-level-syntax (info)", () => {
  const ID = "picture-top-level-syntax";
  test("weights, quality and score tags and LoRA tags at the top level", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ positive: "(tall:1.2), woman", negative: "worst quality, blurry", emotions: { happy: "<lora:smile:0.8> grin", sad: "tears" } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/positive", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a weight such as (tag:1.2), which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/negative", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a quality tag, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/emotions/happy", specRef: "§5.6",
        message: "This prompt is for any picture model, but it holds a LoRA tag, which only some models read. Put that in the engine entry for the family it's written for, and keep plain words here." },
    ]);
  });
  test("each kind is found", () => {
    for (const [t, what] of [["score_9, girl", "a score tag"], ["{tall}", "a weight in { } or [ ]"], ["[tall]", "a weight in { } or [ ]"], ["1.2::tall::", "a weight such as 1.2::tag::"], ["masterpiece, girl", "a quality tag"], ["best quality", "a quality tag"]] as const) {
      expect(found(pp({ positive: t }), ID)[0]?.message, t).toContain(`holds ${what},`);
    }
  });
  test("quiet: plain words, engine prompts, {{char}} macros, not text, too long", () => {
    for (const p of [
      { positive: "tall woman, blonde ponytail, blue eyes (and a scar)" },
      { engines: { sdxl: { positive: "(tall:1.2), masterpiece" } } },
      { positive: "{{char}} smiling" },
      { positive: 5 },
      { positive: `(x:1.2) ${"a".repeat(200_001)}` },
    ]) expect(found(pp(p), ID), JSON.stringify(p).slice(0, 80)).toEqual([]);
  });
  test("a 200,000-character text is scanned in under 500 ms", () => {
    const text = scanned(`${"1".repeat(99_000)}:${"(".repeat(50_000)}${"{".repeat(50_000)}`);
    const start = performance.now();
    RULES.find((r) => r.id === ID)!.check(pp({ positive: text }), "card", {});
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("picture-engine-key (info)", () => {
  const ID = "picture-engine-key";
  test("uppercase keys and file names", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ engines: { SDXL: {}, MyModel: {}, "realvis.safetensors": {}, flux1: {} } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/SDXL", specRef: "§5.6, App. G",
        message: "Engine keys are lowercase: \"SDXL\" should be \"sdxl\", the Appendix G name." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/MyModel", specRef: "§5.6, App. G",
        message: "Engine keys are lowercase: \"MyModel\" should be \"mymodel\"." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/realvis.safetensors", specRef: "§5.6, App. G",
        message: "\"realvis.safetensors\" names a file. A key names a family of models, such as sdxl (Appendix G); the file goes in the entry's model." },
    ]);
  });
  test("quiet: Appendix G keys and lowercase keys of one's own", () => {
    expect(found(pp({ engines: { sdxl: {}, "novelai-v4": {}, "my-hosted-model": {} } }), ID)).toEqual([]);
    expect(found(pp({ engines: "x" }), ID)).toEqual([]);
  });
});

describe("expression-name (info)", () => {
  const ID = "expression-name";
  test("names outside the eight, at the top level and in an engine", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ emotions: { happy: "grin", joy: "beaming" }, engines: { sdxl: { emotions: { smug: "(smirk:1.2)" } } } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/picture_prompt/emotions/joy", specRef: "§5.6, §7.5",
        message: "\"joy\" isn't one of the eight expression names; applications read it as \"happy\" (Appendix B). Use \"happy\" unless you mean something else." },
      { rule: ID, severity: "info", path: "/data/picture_prompt/engines/sdxl/emotions/smug", specRef: "§5.6, §7.5",
        message: "\"smug\" isn't one of the eight expression names; an application that shows only those eight draws \"neutral\" for it." },
    ]);
  });
  test("a name with capitals is never found; the message suggests the lowercase form", () => {
    const doc = pp({ emotions: { Happy: "grin", Joy: "beam", Smug: "x" } });
    expect(found(doc, ID).map((d) => d.message)).toEqual([
      "\"Happy\" is never found: expression names are matched in lowercase. Use \"happy\".",
      "\"Joy\" is never found: expression names are matched in lowercase. Use \"joy\" (an Appendix B name for \"happy\").",
      "\"Smug\" is never found: expression names are matched in lowercase. Use \"smug\".",
    ]);
  });
  test("quiet: the eight", () => {
    expect(found(pp({ emotions: Object.fromEntries(["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving"].map((n) => [n, "x"])) }), ID)).toEqual([]);
  });
});

describe("lora-without-file (info)", () => {
  const ID = "lora-without-file";
  test("a weight with nothing naming the file", () => {
    expect(severity(ID)).toBe("info");
    const doc = pp({ engines: { sdxl: { loras: [{ weight: 0.8 }, { name: "Ponytail", weight: 0.6 }, "x"] } } });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "info", path: "/data/picture_prompt/engines/sdxl/loras/0", specRef: "§5.6",
      message: "This LoRA has a weight but no name, sha256 or url, so nothing says which file it is." }]);
  });
  test("quiet: no weight, or a sha256 or url", () => {
    expect(found(pp({ engines: { sdxl: { loras: [{}, { sha256: "a".repeat(64), weight: 1 }, { url: "https://x.test/l", weight: 1 }] } } }), ID)).toEqual([]);
  });
});

test("the spec's full V4 card gets no picture advice", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../fixtures/spec/valid/v4/full.json", import.meta.url), "utf8")) as JsonObject;
  for (const id of IDS) expect(found(doc, id), id).toEqual([]);
});
