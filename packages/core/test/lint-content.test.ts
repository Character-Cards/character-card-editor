import { describe, expect, test } from "vitest";
import { applyPatch } from "../src/patch.ts";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import { cardBaseHash, entryBaseHash, entryBaseText } from "../src/base-hash.ts";
import { fingerprint } from "../src/text.ts";
import type { JsonObject } from "../src/json.ts";
import { book, card, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const rule = (id: string) => RULES.find((r) => r.id === id);
const icon = (name: string, extra: JsonObject = {}): JsonObject => ({ type: "icon", uri: "ccdefault:", name, ext: "png", ...extra });

describe("stale-translation (warning, §6.5, §8.6)", () => {
  const ID = "stale-translation";
  test("entry base text: content without its decorators, then each key on a line", () => {
    const e = entry({ content: "@@depth 2\n\nThe tower.", keys: ["tower", "keep"] });
    expect(entryBaseText(e)).toBe("The tower.\ntower\nkeep");
    expect(entryBaseHash(e)).toBe(fingerprint("The tower.\ntower\nkeep"));
  });
  test("an entry translation whose base_hash no longer matches", () => {
    const e = entry({ content: "The tower.", keys: ["tower"] });
    const doc = withEntries({ ...e, localizations: { fr: { content: "La tour.", base_hash: entryBaseHash({ ...e, content: "Old." }) } } });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/character_book/entries/0/localizations/fr", specRef: "§6.5, §8.6",
      message: "The fr translation of this entry was made from an older text." }]);
  });
  test("an up-to-date entry translation, one with no hash, and a decorator change are fine", () => {
    const e = entry({ content: "@@depth 2\nThe tower.", keys: ["tower"] });
    const hash = entryBaseHash(e);
    const doc = withEntries({ ...e, content: "@@depth 5\n@@role user\n\nThe tower.", localizations: { fr: { content: "La tour.", base_hash: hash }, de: { content: "Der Turm." } } });
    expect(found(doc, ID)).toEqual([]);
  });
  test("card locales: a field, a dotted field and one greeting by index", () => {
    const doc = card({
      description: "Now.", user_pov: { role: "A guard" }, alternate_greetings: ["Hi", "Hello"],
      localizations: { fr: {
        description: "Maintenant.", alternate_greetings: ["", "Salut"],
        meta: { origin: "author", base_hashes: {
          description: fingerprint("Before."), "user_pov.role": fingerprint("A thief"),
          alternate_greetings: ["", fingerprint("Hey")],
        } },
      } },
    });
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/localizations/fr/description", "The fr translation of description was made from an older text."],
      ["/data/localizations/fr/user_pov/role", "The fr translation of user_pov.role was made from an older text."],
      ["/data/localizations/fr/alternate_greetings/1", "The fr translation of alternate_greetings[1] was made from an older text."],
    ]);
  });
  test("card locales that are up to date", () => {
    const data: JsonObject = { description: "Now.", alternate_greetings: ["Hi", "Hello"] };
    const doc = card({ ...data, localizations: { fr: { meta: { origin: "machine", base_hashes: {
      description: cardBaseHash(data, "description"), alternate_greetings: cardBaseHash(data, "alternate_greetings"),
    } } } } });
    expect(found(doc, ID)).toEqual([]);
  });
  test("no quick fix (mark as up to date is an editor action)", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("legacy-placeholder (warning, §13.2)", () => {
  const ID = "legacy-placeholder";
  const doc = () => card({
    description: "<BOT> waves at <user>.", first_mes: "Hi {{user}}", alternate_greetings: ["Hey", "<Char> nods"],
    depth_prompt: { prompt: "Stay <bot>.", depth: 4, role: "system" }, creator_notes: "<BOT> in notes is not a macro text",
    localizations: { fr: { description: "<BOT> salue" } },
    character_book: { extensions: {}, entries: [entry({ keys: ["castle"], content: "<USER> enters", localizations: { de: { content: "<user> kommt" } } })] },
  });
  test("every macro text that still has <BOT>, <CHAR> or <USER>", () => {
    expect(found(doc(), ID).map((d) => d.path)).toEqual([
      "/data/description", "/data/alternate_greetings/1", "/data/depth_prompt/prompt", "/data/localizations/fr/description",
      "/data/character_book/entries/0/content", "/data/character_book/entries/0/localizations/de/content",
    ]);
  });
  test("other angle brackets and {{char}} are fine", () => {
    expect(found(card({ description: "<b>bold</b> {{char}} <botany>" }), ID)).toEqual([]);
  });
  test("quick fix rewrites them as the upgrade does", () => {
    const fixed = fixAll(doc(), ID);
    const data = fixed.data as JsonObject;
    expect(data.description).toBe("{{char}} waves at {{user}}.");
    expect(data.alternate_greetings).toEqual(["Hey", "{{char}} nods"]);
    expect((data.depth_prompt as JsonObject).prompt).toBe("Stay {{char}}.");
    expect(data.creator_notes).toBe("<BOT> in notes is not a macro text");
    expect(validate(fixed, "card")).toEqual([]);
  });
  test("lorebook entries", () => {
    expect(found(book(entry({ content: "<bot>" })), ID, "lorebook").map((d) => d.path)).toEqual(["/data/entries/0/content"]);
  });
});

describe("duplicate-standard-extension (info, §3.5)", () => {
  const ID = "duplicate-standard-extension";
  test("a standard value repeated in extensions", () => {
    const doc = card({ rating: "mature", talkativeness: 0.5, extensions: { rating: "mature", talkativeness: "0.5", depth_prompt: { prompt: "x", depth: 1 } } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/extensions/rating", specRef: "§3.5",
        message: "extensions.rating repeats the card's rating field; only the field counts, and the two copies can come to disagree." },
      { rule: ID, severity: "info", path: "/data/extensions/talkativeness", specRef: "§3.5",
        message: "extensions.talkativeness repeats the card's talkativeness field; only the field counts, and the two copies can come to disagree." },
    ]);
  });
  test("a different value, or no field, is another application's data", () => {
    expect(found(card({ rating: "adult", extensions: { rating: "mature", narration: { person: "first" } } }), ID)).toEqual([]);
  });
  test("quick fix removes the copy from extensions", () => {
    const fixed = fixAll(card({ rating: "mature", extensions: { rating: "mature", keep: 1 } }), ID);
    expect((fixed.data as JsonObject).extensions).toEqual({ keep: 1 });
    expect((fixed.data as JsonObject).rating).toBe("mature");
  });
});

describe("main-icon-count (error, §7.4)", () => {
  const ID = "main-icon-count";
  test("two icons and none named main; two named main; two main backgrounds", () => {
    expect(found(card({ assets: [icon("a"), icon("b")] }), ID).map((d) => [d.severity, d.path, d.message])).toEqual([
      ["error", "/data/assets", 'The card has 2 icons and none is named "main"; exactly one must be.'],
    ]);
    expect(found(card({ assets: [icon("main"), icon("main")] }), ID).map((d) => d.message)).toEqual(['The card has 2 icons named "main"; exactly one must be.']);
    const bg = (name: string): JsonObject => ({ type: "background", uri: "ccdefault:", name, ext: "png" });
    expect(found(card({ assets: [bg("main"), bg("main")] }), ID).map((d) => d.message)).toEqual(['The card has 2 backgrounds named "main"; at most one may be.']);
  });
  test("one icon whatever its name, one main among several, and language variants not counted", () => {
    expect(found(card({ assets: [icon("portrait")] }), ID)).toEqual([]);
    expect(found(card({ assets: [icon("main"), icon("alt")] }), ID)).toEqual([]);
    expect(found(card({ assets: [icon("main"), icon("main", { lang: "fr", variant_of: "main" })] }), ID)).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("asset-rating-exceeds-card (warning, §7.8)", () => {
  const ID = "asset-rating-exceeds-card";
  test("an asset rated above the card, and a rated asset on an unrated card", () => {
    expect(found(card({ rating: "general", assets: [icon("main"), icon("x", { rating: "adult" })] }), ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/assets/1/rating", specRef: "§7.8",
      message: "This asset is rated adult, above the card's rating (general); readers treat the card as adult.",
    }]);
    expect(found(card({ assets: [icon("main", { rating: "general" })] }), ID).map((d) => d.message))
      .toEqual(["This asset is rated general, above the card, which has no rating; readers treat the card as general."]);
  });
  test("assets at or below the card's rating are fine", () => {
    expect(found(card({ rating: "mature", assets: [icon("main", { rating: "mature" }), icon("x", { rating: "general" })] }), ID)).toEqual([]);
  });
  test("quick fix raises the card's rating to its highest asset's", () => {
    const fixed = fixAll(card({ rating: "general", assets: [icon("main", { rating: "mature" }), icon("x", { rating: "adult" })] }), ID);
    expect((fixed.data as JsonObject).rating).toBe("adult");
  });
});

describe("inline-missing-alt (info, §7.8, §10.3)", () => {
  const ID = "inline-missing-alt";
  const inline = (extra: JsonObject = {}): JsonObject => ({ type: "inline", uri: "embeded://assets/other/image/smile.png", name: "smile", ext: "png", ...extra });
  test("an inline asset without alt text", () => {
    expect(found(card({ assets: [icon("main"), inline(), inline({ alt: "  " })] }), ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/assets/1/alt", specRef: "§7.8, §10.3", message: 'The inline asset "smile" has no alt text, so {{asset::smile}} adds nothing to the prompt.' },
      { rule: ID, severity: "info", path: "/data/assets/2/alt", specRef: "§7.8, §10.3", message: 'The inline asset "smile" has no alt text, so {{asset::smile}} adds nothing to the prompt.' },
    ]);
  });
  test("an inline asset with alt text, and other types, are fine", () => {
    expect(found(card({ assets: [icon("main"), inline({ alt: "A smile" })] }), ID)).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("script-pattern-invalid (error, §11)", () => {
  const ID = "script-pattern-invalid";
  const script = (find: string): JsonObject => ({ find, replace: "", targets: ["ai_output"], mode: "display" });
  test("not /pattern/flags, a bad pattern, bad flags", () => {
    const doc = card({ scripts: [script("plain"), script("/a(/"), script("/a/q"), script("/ok/gi")] });
    expect(found(doc, ID).map((d) => [d.severity, d.path, d.message.split(":")[0]])).toEqual([
      ["error", "/data/scripts/0/find", "This script's find is not a valid /pattern/flags"],
      ["error", "/data/scripts/1/find", "This script's find is not a valid /pattern/flags"],
      ["error", "/data/scripts/2/find", "This script's find is not a valid /pattern/flags"],
    ]);
    expect(found(doc, ID)[0]!.message).toBe("This script's find is not a valid /pattern/flags: It is not written as /pattern/flags.");
  });
  test("valid patterns, slashes inside included", () => {
    expect(found(card({ scripts: [script("/\\[sold: \\d+\\]/g"), script("/a\\/b/u"), script("/(?<n>x)/v")] }), ID)).toEqual([]);
  });
  test("a catastrophic pattern compiles quickly: the core never runs it", { retry: 2 }, () => {
    const started = performance.now();
    expect(found(card({ scripts: [script("/^(a+)+$/")] }), ID)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("regex-key-invalid (error, §8.3)", () => {
  const ID = "regex-key-invalid";
  test("a regex entry's keys and its locales' keys must compile", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/ok/i", "/bad(/", "plain"], localizations: { fr: { keys: ["/[/"] } } }));
    expect(found(doc, ID).map((d) => [d.severity, d.path])).toEqual([
      ["error", "/data/character_book/entries/0/keys/1"],
      ["error", "/data/character_book/entries/0/keys/2"],
      ["error", "/data/character_book/entries/0/localizations/fr/keys/0"],
    ]);
  });
  test("plain-key entries are not checked", () => {
    expect(found(withEntries(entry({ keys: ["/bad(/"] })), ID)).toEqual([]);
    expect(found(book(entry({ use_regex: true, keys: ["/dragon|wyrm/i"] })), ID, "lorebook")).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("unresolved-judgement (warning) and validate's pending option", () => {
  const ID = "unresolved-judgement";
  test("one warning per pending change, at the change's path", () => {
    const d = found(card(), ID, "card", { pending: ["tags-rating:/data/rating", "appendix-f.scripts:/data/scripts", "appendix-f.scripts:/data/scripts#2"] });
    expect(d).toEqual([
      { rule: ID, severity: "warning", path: "/data/rating", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (tags-rating:/data/rating); accept, reject or edit it in Review." },
      { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts); accept, reject or edit it in Review." },
      { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts#2); accept, reject or edit it in Review." },
    ]);
  });
  test("a real trailing #number in the path is kept; the Recorder's repeat suffix (#2 and up) is dropped when another pending change of the step names the base", () => {
    const doc = card({ variables: { "hp#1": "1", "turn#3": "x" } });
    const paths = (pending: string[]) => found(doc, ID, "card", { pending }).map((d) => d.path);
    // phase 8 §4.1: a lone missing path ending #n may be a deleted key, so it points at the object that held it
    expect(paths(["v:/data/variables/hp#1", "v:/data/variables/turn#3", "v:/data/variables/turn#3#2", "v:/data/scripts#2", "v:/data/tags#10"]))
      .toEqual(["/data/variables/hp#1", "/data/variables/turn#3", "/data/variables/turn#3", "/data", "/data"]);
    expect(paths(["v:/data/tags#2", "v:/data/tags#10"])).toEqual(["/data/tags", "/data/tags"]);
  });
  test("an id without a path points at the whole document (\"\"), not at the key \"\" (\"/\")", () => {
    expect(found(card(), ID, "card", { pending: ["step-only", "step:", "step:#2"] }).map((d) => d.path)).toEqual(["", "", ""]);
  });
  test("without pending (the CLI, a finished review) there is none", () => {
    expect(found(card(), ID)).toEqual([]);
    expect(found(card(), ID, "card", { pending: [] })).toEqual([]);
  });
  test("pending changes add warnings only, so error counts are unchanged", () => {
    const doc = card();
    const errors = (pending: string[]) => validate(doc, "card", { pending }).filter((d) => d.severity === "error").length;
    expect(errors(["tags-rating:/data/rating"])).toBe(errors([]));
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

test("every quick fix leaves a schema-valid document", () => {
  const doc = card({
    description: "<BOT>", rating: "general", extensions: { rating: "general" },
    assets: [icon("main", { rating: "mature" })],
    character_book: { extensions: {}, entries: [entry({ content: "Text\n@@depth 1", localizations: { fr: { content: "@@depth 1\nX" } } })] },
  });
  let next = doc;
  for (const d of validate(doc, "card")) {
    const ops = quickFix(next, "card", d);
    if (ops) next = applyPatch(next, ops);
  }
  expect(validate(next, "card").filter((d) => d.rule === "schema")).toEqual([]);
  expect(validate(next, "card").filter((d) => quickFix(next, "card", d))).toEqual([]);
});
