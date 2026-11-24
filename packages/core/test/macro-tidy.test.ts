import { describe, expect, test } from "vitest";
import { applyMacroFixes, describeFixes, macroFixes, macroTextsOf, SILLYTAVERN_MACROS, tidyMacros } from "../src/macro-tidy.ts";
import { card, entry, withEntries } from "./helpers/lint.ts";

const fixes = (text: string, name?: string) => macroFixes(text, name).map((f) => [f.before, f.after, f.kind]);

describe("macroFixes", () => {
  test.each([
    ["{{User}} waves", [["{{User}}", "{{user}}", "case"]]],
    ["{{CHAR}}", [["{{CHAR}}", "{{char}}", "case"]]],
    ["{{ user }}", [["{{ user }}", "{{user}}", "case"]]],
    ["{{user}} and {{char}}", []],
    ["{user}", [["{user}", "{{user}}", "broken"]]],
    ["{{user}", [["{{user}", "{{user}}", "broken"]]],
    ["{user}}", [["{user}}", "{{user}}", "broken"]]],
    ["{{char]", [["{{char]", "{{char}}", "broken"]]],
    ["{{char}]", [["{{char}]", "{{char}}", "broken"]]],
    ["[[Char]]", [["[[Char]]", "{{char}}", "broken"]]],
    ["[char] stays", []],
    ["{{char_name}}", [["{{char_name}}", "{{char}}", "broken"]]],
    ["{{charName}}", [["{{charName}}", "{{char}}", "broken"]]],
    ["{{character}}", [["{{character}}", "{{char}}", "broken"]]],
    ["{{users}}", [["{{users}}", "{{user}}", "broken"]]],
    ["{{username}}", [["{{username}}", "{{user}}", "broken"]]],
    ["{{har}}", [["{{har}}", "{{char}}", "broken"]]],
    ["{{cahr}}", [["{{cahr}}", "{{char}}", "broken"]]],
    ["{{chat}}", [["{{chat}}", "{{char}}", "broken"]]],
    ["{{use}}", [["{{use}}", "{{user}}", "broken"]]],
    ["{{time}} {{date}} {{random}} {{charPrompt}} {{char_version}} {{persona}}", []],
    ["{{weather}}", []],
    ["{{{char}}}", []],
    ["`{{User}}` and ```\n{user}\n``` stay", []],
    ["`unclosed {{User}}", [["{{User}}", "{{user}}", "case"]]],
  ] as const)("%s", (text, expected) => {
    expect(fixes(text)).toEqual(expected);
  });

  test("whitespace inside the braces is allowed only for the {{…}} form", () => {
    expect(fixes("{ user }")).toEqual([]);
    expect(fixes("[[ char ]]")).toEqual([]);
    expect(fixes("{{ User }}")).toEqual([["{{ User }}", "{{user}}", "case"]]);
    expect(fixes("{user}")).toEqual([["{user}", "{{user}}", "broken"]]);
  });

  test("the card's own name written as a macro is {{char}}, unless it is a SillyTavern macro", () => {
    expect(fixes("{{Brenda}} smiles", "Brenda")).toEqual([["{{Brenda}}", "{{char}}", "broken"]]);
    expect(fixes("{{brenda}}", " brenda ")).toEqual([["{{brenda}}", "{{char}}", "broken"]]);
    expect(fixes("{{Brenda}}")).toEqual([]);
    expect(fixes("{{time}}", "Time")).toEqual([]);
  });

  test("offsets point at the spelling; fixes are in order and never overlap", () => {
    const text = "a {{User}} b {char} c";
    const f = macroFixes(text);
    expect(f.map((x) => x.at)).toEqual([2, 13]);
    for (const x of f) expect(text.slice(x.at, x.at + x.before.length)).toBe(x.before);
  });

  test("SILLYTAVERN_MACROS is lower case and holds char and user", () => {
    for (const n of SILLYTAVERN_MACROS) expect(n).toBe(n.toLowerCase());
    expect(SILLYTAVERN_MACROS.has("char") && SILLYTAVERN_MACROS.has("user") && SILLYTAVERN_MACROS.has("charprompt")).toBe(true);
    expect(SILLYTAVERN_MACROS.has("chat")).toBe(false);
  });

  test("a 200,000-character adversarial text is scanned quickly", () => {
    const nasty = "{{".repeat(30_000) + "`".repeat(30_000) + "[[a".repeat(20_000) + "{u".repeat(20_000);
    const start = performance.now();
    macroFixes(nasty);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("tidyMacros and applyMacroFixes", () => {
  test("kinds filter what is applied; other text is kept byte for byte", () => {
    const text = "Hi {{User}}, I'm {char}. ✨ {{user}}";
    expect(tidyMacros(text, undefined, ["case"]).text).toBe("Hi {{user}}, I'm {char}. ✨ {{user}}");
    expect(tidyMacros(text, undefined, ["broken"]).text).toBe("Hi {{User}}, I'm {{char}}. ✨ {{user}}");
    expect(tidyMacros(text).text).toBe("Hi {{user}}, I'm {{char}}. ✨ {{user}}");
    expect(tidyMacros("plain").fixes).toEqual([]);
    expect(applyMacroFixes(text, [])).toBe(text);
  });

  test("describeFixes lists distinct spellings, at most three, then a count", () => {
    expect(describeFixes(macroFixes("{{User}} {{User}} {{CHAR}}"))).toBe("{{User}} → {{user}}, {{CHAR}} → {{char}}");
    expect(describeFixes(macroFixes("{{User}} {{USER}} {{Char}} {{CHAR}} {{ user }}"))).toBe("{{User}} → {{user}}, {{USER}} → {{user}}, {{Char}} → {{char}}, and 2 more");
  });
});

describe("macroTextsOf", () => {
  test("card fields, greetings, depth prompt, localisations, entry content and entry localisations", () => {
    const doc = withEntries(entry({ id: "a", content: "x", localizations: { fr: { content: "y" } } }));
    Object.assign(doc.data as Record<string, unknown>, {
      description: "d", first_mes: "f", alternate_greetings: ["g0", 5], creator_notes: "not a macro text",
      depth_prompt: { prompt: "p", depth: 4 }, localizations: { de: { description: "dd" } },
    });
    // The lift gives empty-string defaults to some fields; only the texts set here are non-empty.
    expect(macroTextsOf(doc, "card").filter((t) => t.text !== "").map((t) => [t.path, t.key])).toEqual([
      ["/data/description", "description"], ["/data/first_mes", "first_mes"],
      ["/data/alternate_greetings/0", "alternate_greetings"], ["/data/depth_prompt/prompt", "depth_prompt"],
      ["/data/localizations/de/description", "description"],
      ["/data/character_book/entries/0/content", "content"],
      ["/data/character_book/entries/0/localizations/fr/content", "content"],
    ]);
    expect(macroTextsOf(card({ description: 3 }), "card").some((t) => t.path === "/data/description")).toBe(false);
  });
});
