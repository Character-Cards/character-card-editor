import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import { book, card, entry, found, scanned, TEXT_CAP, withEntries } from "./helpers/lint.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

const rule = (id: string) => RULES.find((r) => r.id === id)!;
/** Eight words, a sentence of its own. */
const S8 = "The old lighthouse keeper counts every passing ship.";
const S8b = "Salt wind carries the smell of tar across town.";

describe("repeated-text (warning)", () => {
  const ID = "repeated-text";
  test("a sentence of 8 words in two fields: one warning on the later field, naming the earlier", () => {
    const doc = card({ description: `Intro here. ${S8}`, scenario: `${S8} Something else entirely.` });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/scenario",
      message: "This sentence also appears in description: “The old lighthouse keeper counts every passing ship.”" }]);
  });
  test("7 words is not reported; 8 is", () => {
    expect(found(card({ description: "One two three four five six seven.", personality: "One two three four five six seven." }), ID)).toEqual([]);
    expect(found(card({ description: "One two three four five six seven eight.", personality: "One two three four five six seven eight." }), ID)).toHaveLength(1);
  });
  test("normalised: case, punctuation and runs of whitespace; {{char}} and {{user}} kept", () => {
    const a = "{{char}} smiles at {{user}}, then pours the tea slowly.";
    const b = "{{CHAR}}   SMILES at {{user}} -- then pours the tea, slowly!";
    expect(found(card({ description: a, first_mes: b }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
    // {{char}} and {{user}} are not the same word, nor are they the bare words.
    expect(found(card({ description: a, first_mes: a.replace("{{user}}", "{{char}}") }), ID)).toEqual([]);
    expect(found(card({ description: a, first_mes: a.replace("{{char}}", "char") }), ID)).toEqual([]);
  });
  test("sentences split at . ! ? and line breaks", () => {
    const doc = card({ description: `Short one!\n${S8}\nAnother short?`, mes_example: `<START>\n${S8}` });
    expect(found(doc, ID).map((d) => d.path)).toEqual(["/data/mes_example"]);
  });
  test("greetings: each one a place, named by its index", () => {
    const doc = card({ first_mes: "Hello.", alternate_greetings: ["Hi.", S8], group_only_greetings: [S8] });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/group_only_greetings/0",
      message: `This sentence also appears in alternate_greetings[1]: “${S8}”` }]);
  });
  test("a field and a lorebook entry's content (its decorators left aside); entries are not compared with each other", () => {
    const doc = withEntries(entry({ id: "a", content: `@@depth 2\n\n${S8}` }), entry({ id: "b", content: S8 }));
    expect(found(doc, ID)).toEqual([]);
    (doc.data as Record<string, unknown>).description = S8;
    expect(found(doc, ID).map((d) => d.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/1/content"]);
  });
  test("one diagnostic per place pair, citing the first repeat and counting the others", () => {
    const third = "Every evening the fishermen mend their nets on the quay.";
    const doc = card({ description: `${S8} ${S8b} ${third}`, personality: `${third} ${S8b} ${S8}` , scenario: S8 });
    const d = found(doc, ID);
    expect(d.map((x) => [x.path, x.message])).toEqual([
      ["/data/personality", `This sentence also appears in description: “Every evening the fishermen mend their nets on the quay.” (and 2 more repeated sentences)`],
      ["/data/scenario", `This sentence also appears in description: “${S8}”`],
      ["/data/scenario", `This sentence also appears in personality: “${S8}”`],
    ]);
  });
  test("a long sentence is cut at 60 characters in the message", () => {
    const long = "This particular sentence is clearly much longer than sixty characters in total length.";
    const [d] = found(card({ description: long, scenario: long }), ID);
    expect(d!.message).toBe(`This sentence also appears in description: “${long.slice(0, 60)}…”`);
  });
  test("the same sentence twice in one field, creator_notes, translations and non-text values are not checked", () => {
    expect(found(card({ description: `${S8} ${S8}` }), ID)).toEqual([]);
    expect(found(card({ description: S8, creator_notes: S8 }), ID)).toEqual([]);
    expect(found(card({ description: S8, localizations: { fr: { description: S8, scenario: S8 } } }), ID)).toEqual([]);
    expect(found(card({ description: S8, alternate_greetings: [5, null] as never }), ID)).toEqual([]);
  });
  test("a field over 200,000 characters is not checked", () => {
    const filler = "word ".repeat(40_000); // 200,000 characters
    expect(found(card({ description: S8, scenario: `${S8}\n${filler}` }), ID)).toEqual([]);
    expect(found(card({ description: S8, scenario: `${S8}\n${filler.slice(0, 199_000)}` }), ID)).toHaveLength(1);
  });
  test("a standalone lorebook has no fields to compare", () => {
    expect(found(book(entry({ id: "a", content: S8 }), entry({ id: "b", content: S8 })), ID, "lorebook")).toEqual([]);
  });
  test("no quick fix", () => {
    const doc = card({ description: S8, scenario: S8 });
    expect(rule(ID).fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
});

describe("remote-image-link (warning)", () => {
  const ID = "remote-image-link";
  const message = (host: string) => `Shows a picture from ${host} — the frontend fetches it when this is displayed, so ${host} sees who reads the card`;
  test("a Markdown image", () => {
    expect(found(card({ description: "Look: ![a cat](https://img.example.com/cat.png?user=42&t=9)" }), ID)).toEqual([
      { rule: ID, severity: "warning", path: "/data/description", message: message("img.example.com") },
    ]);
    expect(found(card({ description: "![x]( http://plain.example.org/a.gif )" }), ID).map((d) => d.message)).toEqual([message("plain.example.org")]);
  });
  test("an HTML <img>: any quoting, any case", () => {
    for (const html of [
      `<img src="https://a.example/x.png">`,
      `<img alt='x' src='https://a.example/x.png'/>`,
      `<IMG SRC=https://a.example/x.png>`,
      `<img\n  class="big"\n  src = "HTTPS://A.EXAMPLE/x.png" >`,
    ]) expect(found(card({ first_mes: html }), ID).map((d) => d.message), html).toEqual([message("a.example")]);
  });
  test("a CSS url()", () => {
    for (const css of [`<div style="background: url(https://bg.example/b.jpg)">`, `<style>.x{background-image:url('http://bg.example/b.jpg')}</style>`, `url( "https://bg.example/b.jpg" )`]) {
      expect(found(card({ scenario: css }), ID).map((d) => d.message), css).toEqual([message("bg.example")]);
    }
  });
  test("data:, embeded://, ccdefault: and relative paths are not reported; nor are plain links", () => {
    const text = [
      "![a](data:image/png;base64,AAAA)", `<img src="embeded://assets/icon/images/a.png">`, "![b](ccdefault:)",
      "![c](images/c.png)", `<img src="/local/d.png">`, "url(./e.png)", "[a link](https://example.com/page)", "https://example.com/f.png",
    ].join("\n");
    expect(found(card({ description: text }), ID)).toEqual([]);
  });
  test("each host once per field, in order; the message names hosts only, never the path or query", () => {
    const [d] = found(card({ description: "![a](https://one.example/a.png?secret=1) ![b](https://two.example/b.png) <img src=\"https://user:pw@one.example:8080/c.png\">" }), ID);
    expect(d!.message).toBe("Shows pictures from one.example, two.example — the frontend fetches them when this is displayed, so those sites see who reads the card");
    expect(d!.message).not.toMatch(/secret|a\.png|user|pw|8080/);
  });
  test("every place: fields, creator_notes, greetings, entries, and translations of each", () => {
    const img = "![x](https://h.example/x.png)";
    const doc = withEntries(entry({ id: "a", content: `@@depth 1\n\n${img}`, localizations: { fr: { content: img } } }));
    Object.assign(doc.data as object, {
      description: img, personality: img, scenario: img, system_prompt: img, post_history_instructions: img, first_mes: img,
      mes_example: img, appearance: img, creator_notes: img, alternate_greetings: ["hi", img], group_only_greetings: [img],
      localizations: { de: { description: img, creator_notes: img, alternate_greetings: [img] } },
    });
    expect(found(doc, ID).map((d) => d.path)).toEqual([
      "/data/description", "/data/personality", "/data/scenario", "/data/system_prompt", "/data/post_history_instructions",
      "/data/first_mes", "/data/mes_example", "/data/appearance", "/data/creator_notes",
      "/data/alternate_greetings/1", "/data/group_only_greetings/0",
      "/data/localizations/de/description", "/data/localizations/de/creator_notes", "/data/localizations/de/alternate_greetings/0",
      "/data/character_book/entries/0/content", "/data/character_book/entries/0/localizations/fr/content",
    ]);
  });
  test("a standalone lorebook's entries", () => {
    expect(found(book(entry({ content: `<img src="https://h.example/x.png">` })), ID, "lorebook").map((d) => d.path)).toEqual(["/data/entries/0/content"]);
  });
  test("no quick fix", () => {
    const doc = card({ description: "![x](https://h.example/x.png)" });
    expect(rule(ID).fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
  test("adversarial 200 KB inputs cost their length", { timeout: 60_000 }, () => {
    // Linear: the large run (4 times the size) about 4 times the small one, where a quadratic cost is 16 (phase 19
    // final fix wave: the bare bound failed in full runs at a load of 5 to 12).
    // The rule skips a text over 200,000 characters: each input is the most repeats it still checks.
    for (const unit of ["![", "<img ", "<img src="]) {
      const most = Math.floor(TEXT_CAP / unit.length / 4) * 4;
      expectCostGrowth(unit, (n) => found(card({ description: scanned(unit.repeat(n)) }), ID), most / 4);
    }
  });
  test("a text over 200,000 characters is not checked", () => {
    const img = `<img src="https://h.example/x.png">`;
    expect(found(card({ description: `${img}${" ".repeat(200_000)}` }), ID)).toEqual([]);
    expect(found(card({ description: `${img}${" ".repeat(199_000)}` }), ID)).toHaveLength(1);
  });
  test("protocol-relative URLs are fetched too: Markdown image, <img src> and url()", () => {
    for (const text of ["![x](//cdn.example/x.png)", `<img src="//cdn.example/x.png">`, "background: url(//cdn.example/x.png)", "a { background: url('//CDN.example:8080/x.png') }"]) {
      expect(found(card({ description: text }), ID).map((d) => d.message), text).toEqual([message("cdn.example")]);
    }
    expect(found(card({ description: "![x](/local/x.png) and a [link](//cdn.example/page)" }), ID)).toEqual([]);
  });
  test("data-src (lazy loading) is not a picture the frontend fetches", () => {
    expect(found(card({ description: `<img data-src="https://h.example/x.png">` }), ID)).toEqual([]);
    expect(found(card({ description: `<img data-src="https://a.example/x.png" src="https://b.example/y.png">` }), ID).map((d) => d.message))
      .toEqual([message("b.example")]);
  });
});

describe("repeated-text at scale", () => {
  const ID = "repeated-text";
  test("20,000 lorebook entries are compared with fields, not with each other, in linear time", { retry: 2 }, () => {
    // One sentence each keeps the card under the 2,000,000-character budget (phase 8 §4.1), so every entry is checked.
    const entries = Array.from({ length: 20_000 }, (_, i) =>
      entry({ id: i, content: `Entry ${i} sentence has quite a few distinct words in it.` }));
    entries[19_999] = entry({ id: 19_999, content: `${S8} ${S8b} Nothing else here at all today.` });
    const doc = card({ description: `${S8} ${S8b}`, character_book: { extensions: {}, entries } });
    const t = Date.now();
    const out = rule(ID).check(doc, "card", {});
    expect(Date.now() - t).toBeLessThan(1500);
    expect(out).toHaveLength(1);
    expect(out[0]!.message).toBe(`This sentence also appears in description: “${S8}” (and 1 more repeated sentence)`);
  });
});
