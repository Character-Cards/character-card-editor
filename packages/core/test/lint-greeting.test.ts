import { describe, expect, test } from "vitest";
import { RULES } from "../src/validate/index.ts";
import { book, card, found, scanned, TEXT_CAP } from "./helpers/lint.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

const ID = "greeting-holds-definitions";
const SUGGEST_ALL = "Definitions usually belong in description, personality or appearance, and world facts in a lorebook entry.";
const prose = (chars: number): string => {
  const s = "{{char}} looks up from the counter and smiles at {{user}}, wiping her hands on a cloth. ";
  return s.repeat(Math.ceil(chars / s.length)).slice(0, chars);
};

describe("greeting-holds-definitions (info)", () => {
  test("declares info, has no quick fix", () => {
    const rule = RULES.find((r) => r.id === ID)!;
    expect(rule.maxSeverity).toBe("info");
    expect(rule.fix).toBeUndefined();
  });

  test("three labelled lines: one info on the greeting, naming them and where they could go", () => {
    const first_mes = "*She waves.* Hello there!\n\nName: Ann\nAge: 21\nHair: red, short\nLikes: tea";
    expect(found(card({ first_mes }), ID)).toEqual([{ rule: ID, severity: "info", path: "/data/first_mes",
      message: "This greeting reads like a character sheet (4 labelled lines: Name, Age, Hair, Likes). "
        + "Definitions usually belong in description, personality or appearance." }]);
  });

  test("two labelled lines are not enough; repeated labels count once", () => {
    expect(found(card({ first_mes: "Name: Ann\nAge: 21\nHi!" }), ID)).toEqual([]);
    expect(found(card({ first_mes: "Name: Ann\nName: Bo\nAge: 21\nAge: 3" }), ID)).toEqual([]);
  });

  test("bullets, bold, {{char}}'s, multi-word and full-width labels count; unknown labels and dialogue don't", () => {
    const first_mes = "- **Age:** 21\n* {{char}}'s appearance: tall\n• Eye color: green\nOccupation：baker";
    expect(found(card({ first_mes }), ID)[0]!.message).toContain("4 labelled lines: Age, {{char}}'s appearance, Eye color, Occupation");
    const chat = "{{char}}: Hello!\n{{user}}: Hi.\nNote: be nice\nTime: noon\nWeather: rain";
    expect(found(card({ first_mes: chat }), ID)).toEqual([]);
  });

  test("world labels point to a lorebook entry, scenario labels to scenario", () => {
    const first_mes = "Setting: a port town\nLocation: the docks\nScenario: a storm is coming";
    expect(found(card({ first_mes }), ID)[0]!.message).toBe("This greeting reads like a character sheet "
      + "(3 labelled lines: Setting, Location, Scenario). Definitions usually belong in scenario, and world facts in a lorebook entry.");
  });

  test("two section headings", () => {
    for (const [a, b] of [["## Appearance", "## Personality"], ["[Appearance]", "[Backstory]"], ["<Appearance>", "<World>"], ["**Appearance**", "**Personality**"]]) {
      const d = found(card({ first_mes: `${a}\nTall and thin.\n${b}\nKind.\n\nHello!` }), ID);
      expect(d, `${a} ${b}`).toHaveLength(1);
      expect(d[0]!.message).toMatch(/\(2 section headings: /);
    }
    expect(found(card({ first_mes: "## Appearance\nTall.\n\nHello!" }), ID)).toEqual([]);
    expect(found(card({ first_mes: "## Chapter one\nIt rained.\n## Chapter two\nIt stopped." }), ID)).toEqual([]);
  });

  test("PList and W++ sheets", () => {
    const plist = "Hello!\n[{{char}}'s persona: kind, shy; {{char}}'s clothes: apron, boots]";
    expect(found(card({ first_mes: plist }), ID)[0]!.message).toBe(`This greeting reads like a character sheet (a bracketed character sheet). ${SUGGEST_ALL}`);
    const wpp = '[character("Ann") { Species("human") Age("21") Likes("tea") }]\n*She smiles.*';
    expect(found(card({ first_mes: wpp }), ID)[0]!.message).toContain("(a bracketed character sheet)");
    expect(found(card({ first_mes: "*She says [quietly: yes] and leaves.*" }), ID)).toEqual([]);
    expect(found(card({ first_mes: 'She calls("Bo") twice.' }), ID)).toEqual([]);
  });

  test("over 6,000 characters on its own; 6,000 is not", () => {
    expect(found(card({ first_mes: prose(6000) }), ID)).toEqual([]);
    expect(found(card({ first_mes: prose(6001) }), ID)).toEqual([{ rule: ID, severity: "info", path: "/data/first_mes",
      message: `This greeting is 6,001 characters long; an opening message this long often holds definitions. ${SUGGEST_ALL}` }]);
  });

  test("length with another signal: both in one message", () => {
    const first_mes = `${prose(6500)}\nName: Ann\nAge: 21\nLikes: tea`;
    expect(found(card({ first_mes }), ID)[0]!.message).toBe("This greeting reads like a character sheet "
      + "(3 labelled lines: Name, Age, Likes; 6,529 characters long). Definitions usually belong in description or personality.");
  });

  test("every greeting is checked, by its own path; ordinary ones are quiet", () => {
    const sheet = "Name: Ann\nAge: 21\nLikes: tea";
    const doc = card({ first_mes: "Hello!", alternate_greetings: ["Hi.", sheet], group_only_greetings: [sheet, 7] });
    expect(found(doc, ID).map((d) => d.path)).toEqual(["/data/alternate_greetings/1", "/data/group_only_greetings/0"]);
  });

  test("other fields, lorebooks and non-text values are not checked", () => {
    const sheet = "Name: Ann\nAge: 21\nLikes: tea";
    expect(found(card({ description: sheet, first_mes: 5 }), ID)).toEqual([]);
    expect(found(book(), ID, "lorebook")).toEqual([]);
  });

  test("adversarial greetings up to the 200,000-character scan cap cost their length", { timeout: 60_000 }, () => {
    // Each pattern on its own, within the cap: the rule scans only the first 200,000 characters, so a pattern after
    // them was never read (the old single input put two of the three past it; phase 19 final re-review R2). Linear:
    // the large run (4 times the size) about 4 times the small one, where a quadratic cost is 16.
    for (const unit of ["[a: b", "(\"", "## x\n", "Name: x\n", "Age(\""]) {
      const most = Math.floor(TEXT_CAP / unit.length / 4) * 4;
      expectCostGrowth(unit, (n) => found(card({ first_mes: scanned(unit.repeat(n)) }), ID), most / 4);
    }
  });
});
