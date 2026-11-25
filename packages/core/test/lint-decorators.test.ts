import { describe, expect, test } from "vitest";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import { parseRun, bodyText } from "../src/decorator-run.ts";
import type { JsonObject } from "../src/json.ts";
import { book, contentOf, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const rule = (id: string) => RULES.find((r) => r.id === id);

describe("decorator-after-body (warning, §9.1)", () => {
  const ID = "decorator-after-body";
  test("flags @@ lines after the text, one diagnostic per entry", () => {
    const doc = withEntries(entry({ content: "@@depth 2\n\nText\n@@role system\n@@@role user\nMore\n@@scan_depth 3" }));
    expect(found(doc, ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/content", specRef: "§9.1",
      message: '2 lines starting with @@ come after the entry\'s text ("@@role system", …), so they are text and not decorators.',
    }]);
  });
  test("a run at the start, @@@ lines and plain text are fine", () => {
    expect(found(withEntries(entry({ content: "@@depth 2\n@@@depth 3\n\nText with @@ inside\n@@@ not a decorator" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ content: "No decorators." })), ID)).toEqual([]);
  });
  test("quick fix moves the lines (and their fallbacks) to the end of the run and keeps the text", () => {
    const doc = withEntries(entry({ content: "@@depth 2\n\nText\n@@role system\n@@@role user\nMore" }));
    const fixed = fixAll(doc, ID);
    expect(contentOf(fixed)).toBe("@@depth 2\n@@role system\n@@@role user\n\nText\nMore");
    const run = parseRun(contentOf(fixed) as string);
    expect(run.lines.map((l) => l.name)).toEqual(["depth", "role"]);
    expect(run.lines[1]!.fallbacks.map((l) => l.args)).toEqual([["user"]]);
    expect(bodyText(run)).toBe("Text\nMore");
  });
  test("quick fix on an entry with no run starts one", () => {
    const fixed = fixAll(withEntries(entry({ content: "\nText\n@@activate" })), ID);
    expect(contentOf(fixed)).toBe("@@activate\n\nText");
  });
  test("quick fix never makes a moved line the active one of a repeated name: it goes after the run's own (§9.1: the first is used)", () => {
    const fixed = fixAll(withEntries(entry({ content: "@@depth 2\n@@role user\n\nText\n@@depth 4\n@@role system\nMore" })), ID);
    expect(contentOf(fixed)).toBe("@@depth 2\n@@role user\n@@depth 4\n@@role system\n\nText\nMore");
    const first = (name: string) => parseRun(contentOf(fixed) as string).lines.find((l) => l.name === name)!.args;
    expect([first("depth"), first("role")]).toEqual([["2"], ["user"]]);
    // With no run, the late lines keep their order, so the first one written is still the first one read.
    const fresh = fixAll(withEntries(entry({ content: "Text\n@@depth 4\n@@depth 5" })), ID);
    expect(parseRun(contentOf(fresh) as string).lines.map((l) => l.args)).toEqual([["4"], ["5"]]);
  });
  test("quick fix in a standalone lorebook", () => {
    const fixed = fixAll(book(entry({ content: "Text\n@@depth 1" })), ID, "lorebook");
    expect(((fixed.data as JsonObject).entries as JsonObject[])[0]!.content).toBe("@@depth 1\n\nText");
  });
});

describe("decorator-unescaped-comma (warning, §9.1)", () => {
  const ID = "decorator-unescaped-comma";
  test("an item the entry's keys show was meant as one key", () => {
    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: "@@additional_keys castle,the old, ruined tower\nText" }));
    expect(found(doc, ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/content", specRef: "§9.1",
      message: '@@additional_keys splits "the old, ruined tower" at a comma; write the comma as \\, to keep it one key.',
    }]);
  });
  test("a regular expression split at its comma, with use_regex", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/x/"], content: "@@exclude_keys /a{1,3}/i,/b/\nText" }));
    expect(found(doc, ID).map((d) => d.message)).toEqual(['@@exclude_keys splits "/a{1,3}/i" at a comma; write the comma as \\, to keep it one key.']);
  });
  test("escaped commas, ordinary lists and non-list decorators are fine", () => {
    expect(found(withEntries(entry({ keys: ["the old, ruined tower"], content: "@@additional_keys castle,the old\\, ruined tower\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ keys: ["castle"], content: "@@additional_keys castle,keep,tower\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ keys: ["a, b"], content: "@@position a, b\nT" })), ID)).toEqual([]);
    // Without use_regex the items are plain keys, so a regex-looking pair is not joined.
    expect(found(withEntries(entry({ content: "@@exclude_keys /a{1,3}/i\nT" })), ID)).toEqual([]);
  });
  test("quick fix escapes the comma and leaves the other lines as written", () => {
    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: "@@depth  2\n@@additional_keys castle, the old, ruined tower\n\nText" }));
    const fixed = fixAll(doc, ID);
    expect(contentOf(fixed)).toBe("@@depth  2\n@@additional_keys castle, the old\\, ruined tower\n\nText");
    expect(parseRun(contentOf(fixed) as string).lines[1]!.args).toEqual(["castle", "the old, ruined tower"]);
  });
  test("quick fix edits only the affected item: empty items, spacing, escapes and fallbacks elsewhere stay byte for byte", () => {
    const line = "@@additional_keys castle🐉,, keep ,the old, ruined tower , a\\\\b,x\\,y";
    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: `${line}\r\n@@@exclude_keys  moat ,the old, ruined tower\r\n\r\nText` }));
    const fixed = fixAll(doc, ID);
    expect(contentOf(fixed)).toBe(
      "@@additional_keys castle🐉,, keep ,the old\\, ruined tower , a\\\\b,x\\,y\r\n@@@exclude_keys  moat ,the old\\, ruined tower\r\n\r\nText");
    const run = parseRun(contentOf(fixed) as string);
    expect(run.lines[0]!.args).toEqual(["castle🐉", "", "keep", "the old, ruined tower", "a\\b", "x,y"]);
    expect(run.lines[0]!.fallbacks[0]!.args).toEqual(["moat", "the old, ruined tower"]);
  });
  test("quick fix of a regex item", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/x/"], content: "@@exclude_keys /a{1,3}/i,/b/\nText" }));
    expect(contentOf(fixAll(doc, ID))).toBe("@@exclude_keys /a{1\\,3}/i,/b/\nText");
  });
});

describe("decorator-unknown-no-fallback (info, §9.2)", () => {
  const ID = "decorator-unknown-no-fallback";
  test("an unknown decorator with no fallback", () => {
    expect(found(withEntries(entry({ content: "@@myapp_delay 4\n@@depth 2\nT" })), ID)).toEqual([{
      rule: ID, severity: "info", path: "/data/character_book/entries/0/content", specRef: "§9.2",
      message: "@@myapp_delay is not a V4 decorator and has no @@@ fallback; applications that don't know it ignore it.",
    }]);
  });
  test("an unknown decorator with a fallback, and known decorators, are fine", () => {
    expect(found(withEntries(entry({ content: "@@myapp_delay 4\n@@@activate_only_after 4\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ content: "@@depth 2\n@@activate\nT" })), ID)).toEqual([]);
  });
  test("no quick fix", () => {
    const doc = withEntries(entry({ content: "@@x\nT" }));
    expect(rule(ID)?.fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
});

describe("decorator-bad-value (error, §9.3)", () => {
  const ID = "decorator-bad-value";
  test("wrong shapes, fallbacks included", () => {
    const doc = withEntries(entry({ content: "@@depth two\n@@@depth\n@@activate now\n@@role narrator\n@@additional_keys\n@@is_greeting x\nT" }));
    expect(found(doc, ID).map((d) => [d.severity, d.specRef, d.message])).toEqual([
      ["error", "§9.3", "@@depth takes a whole number."],
      ["error", "§9.3", "@@depth takes a whole number."],
      ["error", "§9.3", "@@activate takes no value."],
      ["error", "§9.3", "@@role takes one of system, user, assistant."],
      ["error", "§9.3, §8.6", "@@additional_keys takes a list of keys."],
      ["error", "§9.3, §5.3", "@@is_greeting takes a whole number."],
    ]);
    expect(found(doc, ID).every((d) => d.path === "/data/character_book/entries/0/content")).toBe(true);
  });
  test("good values, open enums and unknown decorators are fine", () => {
    const doc = withEntries(entry({ content: "@@depth -1\n@@role system\n@@position myapp_top\n@@probability 150\n@@additional_keys a,b\n@@whatever x y\nT" }));
    expect(found(doc, ID)).toEqual([]);
  });
  test("no quick fix", () => {
    expect(rule(ID)?.fix).toBeUndefined();
  });
});

describe("decorator-in-translation (warning, §8.6)", () => {
  const ID = "decorator-in-translation";
  const translated = (content: string) => withEntries(entry({ keys: ["castle"], content: "@@depth 2\nBase", localizations: { fr: { content }, de: { content: "Gut" } } }));
  test("a translated content that begins with decorators", () => {
    expect(found(translated("@@depth 4\n\nTexte"), ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/localizations/fr/content", specRef: "§8.6",
      message: "The fr translation begins with decorators; they are written in the entry's own content only, and readers ignore them here.",
    }]);
  });
  test("plain translations are fine", () => {
    expect(found(translated("Texte avec @@ dedans"), ID)).toEqual([]);
  });
  test("quick fix removes the run and the empty lines after it", () => {
    const fixed = fixAll(translated("@@depth 4\n@@role user\n\nTexte"), ID);
    const loc = (((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.localizations as JsonObject;
    expect(loc).toEqual({ fr: { content: "Texte" }, de: { content: "Gut" } });
    expect(validate(fixed, "card").filter((d) => d.rule !== "greeting-empty")).toEqual([]);
  });
  test("a fixed translation never starts with a blank line", () => {
    for (const content of ["@@depth 4\n\n\nTexte", "@@depth 4\r\n\r\nTexte", "@@depth 4\n  \nTexte\n\nSuite", "@@depth 4\nTexte"]) {
      const fixed = fixAll(translated(content), ID);
      const loc = (((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.localizations as JsonObject;
      expect((loc.fr as JsonObject).content).toMatch(/^Texte/);
    }
  });
  test("no quick fix when the text after the run starts with @@: without a blank line before it a reader would drop it as decorators", () => {
    const doc = translated("@@a\n\n@@keep this text");
    const d = found(doc, ID);
    expect(d).toHaveLength(1);
    expect(quickFix(doc, "card", d[0]!)).toBeUndefined();
  });
});
