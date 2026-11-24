import { describe, expect, test } from "vitest";
import { quickFix, RULES } from "../src/validate/index.ts";
import { book, card, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const ID = "macro-spelling";

describe("macro-spelling", () => {
  test("declares warning", () => expect(RULES.find((r) => r.id === ID)!.maxSeverity).toBe("warning"));

  test("broken is a warning, case an info, one each per text, counting the rest", () => {
    expect(found(card({ first_mes: "{user} {{User}} {{CHAR}} {char}" }), ID)).toEqual([
      { rule: ID, severity: "warning", path: "/data/first_mes", message: "{user} isn't a macro; frontends show it as written. Did you mean {{user}}? (and 1 more)" },
      { rule: ID, severity: "info", path: "/data/first_mes", message: "{{User}} works, but is usually written {{user}}. (and 1 more)" },
    ]);
    expect(found(card({ first_mes: "{{user}} and {{char}}" }), ID)).toEqual([]);
  });

  test("each quick fix rewrites its own kind only; both together leave nothing", () => {
    const doc = card({ first_mes: "{user} {{User}}" });
    const [warning, info] = found(doc, ID);
    expect(quickFix(doc, "card", warning!)).toEqual([{ op: "replace", path: "/data/first_mes", value: "{{user}} {{User}}" }]);
    expect(quickFix(doc, "card", info!)).toEqual([{ op: "replace", path: "/data/first_mes", value: "{user} {{user}}" }]);
    expect(found(fixAll(doc, ID), ID)).toEqual([]);
  });

  test("system_prompt and post_history_instructions: case only", () => {
    const doc = card({ system_prompt: "Write {user} as {{User}}.", post_history_instructions: "{char}" });
    expect(found(doc, ID).map((d) => [d.path, d.severity])).toEqual([["/data/system_prompt", "info"]]);
  });

  test("entries and lorebooks; the card name form", () => {
    const doc = withEntries(entry({ id: "a", content: "{{M}} waves" }));
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/character_book/entries/0/content", "{{M}} isn't a macro; frontends show it as written. Did you mean {{char}}?"],
    ]);
    expect(found(book(entry({ id: "b", content: "{{USER}}" })), ID, "lorebook").map((d) => d.severity)).toEqual(["info"]);
  });
});
