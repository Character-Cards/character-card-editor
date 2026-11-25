import { describe, expect, test } from "vitest";
import fc from "fast-check";
import {
  bodyText, editLine, formatLine, parseRun, serializeRun, withBodyText, withLines, type DecoratorLine,
} from "../src/decorator-run.ts";

const all = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...all(l.fallbacks)]);

describe("parseRun (V4 §9.1, §9.2)", () => {
  test("known, list and unknown decorators, then the body", () => {
    const run = parseRun("@@depth 2\n@@role system\n@@additional_keys castle,keep,the old\\, ruined tower\n@@myapp_delay 4\n\nThe tower.");
    expect(run.lines.map(({ kind, name, args }) => ({ kind, name, args }))).toEqual([
      { kind: "known", name: "depth", args: ["2"] },
      { kind: "known", name: "role", args: ["system"] },
      { kind: "known", name: "additional_keys", args: ["castle", "keep", "the old, ruined tower"] },
      { kind: "unknown", name: "myapp_delay", args: ["4"] },
    ]);
    expect(run.body).toBe("\n\nThe tower.");
    expect(bodyText(run)).toBe("The tower.");
  });
  test("@@@ lines are fallbacks of the decorator before them", () => {
    const run = parseRun("@@myapp_delay 4\n@@@activate_only_after 4\n@@@activate\n@@depth 1\nText");
    expect(run.lines).toHaveLength(2);
    expect(run.lines[0]!.fallbacks.map((f) => [f.kind, f.name, f.args, f.raw])).toEqual([
      ["known", "activate_only_after", ["4"], "@@@activate_only_after 4"],
      ["known", "activate", [], "@@@activate"],
    ]);
    expect(run.lines[1]).toMatchObject({ name: "depth", fallbacks: [] });
  });
  test("a @@@ line with nothing before it is a line of its own", () => {
    const run = parseRun("@@@activate\n@@depth 1");
    expect(run.lines.map((l) => [l.name, l.raw, l.fallbacks.length])).toEqual([["activate", "@@@activate", 0], ["depth", "@@depth 1", 0]]);
  });
  test("a later @@ line after an empty line is text (§9.1)", () => {
    const run = parseRun("@@depth 2\n\n@@role system\nText");
    expect(run.lines.map((l) => l.name)).toEqual(["depth"]);
    expect(bodyText(run)).toBe("@@role system\nText");
  });
  test("malformed @@ lines stay in the run as unknown lines", () => {
    const run = parseRun("@@Bad value\n@@\n@@depth 2\nx");
    expect(run.lines.map(({ kind, name, args }) => [kind, name, args])).toEqual([
      ["unknown", "Bad", ["value"]], ["unknown", "", []], ["known", "depth", ["2"]],
    ]);
  });
  test("CRLF content: \\r stays in raw, not in the value", () => {
    const run = parseRun("@@depth 2\r\n@@activate\r\n\r\nText\r\n");
    expect(run.lines.map((l) => [l.name, l.args, l.raw])).toEqual([["depth", ["2"], "@@depth 2\r"], ["activate", [], "@@activate\r"]]);
    expect(bodyText(run)).toBe("Text\r\n");
  });
  test("no run", () => {
    expect(parseRun("Text\n@@depth 2")).toEqual({ lines: [], body: "Text\n@@depth 2" });
    expect(parseRun("")).toEqual({ lines: [], body: "" });
  });
  test("a known decorator's value is kept as written (no trimming) except list items", () => {
    expect(parseRun("@@depth  2 ").lines[0]!.args).toEqual([" 2 "]);
    // packages/CHOICES.md, "Decorators: Lists": items trimmed of spaces only; a trailing comma gives a final empty item.
    expect(parseRun("@@exclude_keys  a , b ,").lines[0]!.args).toEqual(["a", "b", ""]);
    expect(parseRun("@@exclude_keys \ta,   ").lines[0]!.args).toEqual(["\ta", ""]);
  });
});

describe("serializeRun", () => {
  test.each([
    "@@depth 2\n@@role system\n\nText",
    "@@depth 2",
    "@@depth 2\n",
    "@@depth 2\nText directly after",
    "@@additional_keys a ,  b\\,c\n@@@exclude_keys x\n\n\n  \nText",
    "@@Bad\r\n@@@\r\n\r\nx",
    "plain",
    "",
  ])("returns %j unchanged", (c) => expect(serializeRun(parseRun(c))).toBe(c));

  test("a body an editor wrote goes after an empty line", () => {
    expect(serializeRun({ lines: parseRun("@@depth 1").lines, body: "Text" })).toBe("@@depth 1\n\nText");
  });

  const pieces = fc.constantFrom(
    "@@depth 2", "@@depth", "@@role system", "@@position after_desc", "@@additional_keys castle,the old\\, tower",
    "@@additional_keys a , b", "@@exclude_keys_all x\\\\y", "@@activate", "@@@dont_activate", "@@@activate_only_after 4",
    "@@myapp_delay 4", "@@@@x", "@@@", "@@", "@@Bad name", "@@depth 2 ", "@@depth\t2", "", " ", "\t", "Text",
    "@@role user (in the body after an empty line)", "{{char}} smiles.",
  );
  const contentArb = fc.oneof(
    fc.string(),
    fc.tuple(fc.array(fc.oneof(pieces, fc.string()), { maxLength: 12 }), fc.constantFrom("\n", "\r\n")).map(([ls, eol]) => ls.join(eol)),
    fc.tuple(fc.array(pieces, { minLength: 1, maxLength: 8 }), fc.array(fc.oneof(pieces, fc.string()), { maxLength: 6 })).map(
      ([run, rest]) => `${run.join("\n")}\n\n${rest.join("\n")}`,
    ),
  );

  test("serializeRun(parseRun(c)) === c for any content", () => {
    fc.assert(fc.property(contentArb, (c) => serializeRun(parseRun(c)) === c), { numRuns: 2000 });
  });

  test("editing one line re-emits only that line", () => {
    const withRun = contentArb.filter((c) => parseRun(c).lines.length > 0);
    const argsArb = fc.array(fc.string().filter((s) => !s.includes("\n")), { maxLength: 3 });
    fc.assert(
      fc.property(withRun, fc.nat(), argsArb, (c, pick, args) => {
        const run = parseRun(c);
        const target = all(run.lines)[pick % all(run.lines).length]!;
        const swap = (lines: DecoratorLine[]): DecoratorLine[] =>
          lines.map((l) => (l === target ? { ...editLine(l, args), fallbacks: swap(l.fallbacks) } : { ...l, fallbacks: swap(l.fallbacks) }));
        const out = serializeRun({ lines: swap(run.lines), body: run.body });
        const before = c.split("\n");
        const after = out.split("\n");
        expect(after).toHaveLength(before.length);
        const index = all(run.lines).indexOf(target);
        after.forEach((line, i) => {
          if (i !== index) expect(line).toBe(before[i]);
        });
        expect(out.endsWith(run.body)).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("editLine and formatLine", () => {
  test("unchanged arguments keep the raw text", () => {
    const line = parseRun("@@additional_keys a ,  b").lines[0]!;
    expect(editLine(line, ["a", "b"])).toBe(line);
  });
  test("an edited line is written in canonical form, lists with §9.1 escapes", () => {
    const [keys, depth, unknown] = parseRun("@@additional_keys a\n@@depth 2\n@@myapp x, y").lines;
    expect(editLine(keys!, ["the old, tower", "back\\slash"]).raw).toBe("@@additional_keys the old\\, tower,back\\\\slash");
    expect(editLine(depth!, ["4"]).raw).toBe("@@depth 4");
    expect(editLine(depth!, []).raw).toBe("@@depth");
    expect(editLine(unknown!, ["x, z"]).raw).toBe("@@myapp x, z");
  });
  test("an edited fallback keeps its @@@", () => {
    const fallback = parseRun("@@myapp_delay 4\n@@@activate_only_after 4").lines[0]!.fallbacks[0]!;
    expect(editLine(fallback, ["6"]).raw).toBe("@@@activate_only_after 6");
  });
  test("the edited value reads back", () => {
    const line = editLine(parseRun("@@additional_keys a").lines[0]!, ["x, y", "z"]);
    expect(parseRun(line.raw).lines[0]!.args).toEqual(["x, y", "z"]);
  });
  test("formatLine", () => {
    expect(formatLine({ kind: "known", name: "activate", args: [], fallbacks: [] })).toBe("@@activate");
    expect(formatLine({ kind: "known", name: "exclude_keys", args: ["a,b", "c"], fallbacks: [] })).toBe("@@exclude_keys a\\,b,c");
    expect(formatLine({ kind: "unknown", name: "myapp", args: ["1"], fallbacks: [] })).toBe("@@myapp 1");
  });
});

describe("body helpers", () => {
  test("withBodyText keeps the gap after the run", () => {
    const run = parseRun("@@depth 2\n\n\nOld");
    expect(serializeRun(withBodyText(run, "New"))).toBe("@@depth 2\n\n\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2\nOld"), "New"))).toBe("@@depth 2\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2"), "New"))).toBe("@@depth 2\n\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2\n\nOld"), ""))).toBe("@@depth 2");
    expect(serializeRun(withBodyText(parseRun("Old"), "New"))).toBe("New");
  });
  test("withLines: adding the first line, removing the last", () => {
    const depth = parseRun("@@depth 1").lines;
    expect(serializeRun(withLines(parseRun("Text"), depth))).toBe("@@depth 1\n\nText");
    expect(serializeRun(withLines(parseRun("@@depth 1\n\nText"), []))).toBe("Text");
  });
});

describe("body helpers keep entry text text (§9.1) and the run's line endings", () => {
  test("removing the last line, or writing a text that starts with @@", () => {
    const a = serializeRun(withLines(parseRun("@@depth 2\n\n@@role system\nText"), []));
    expect(parseRun(a).lines).toEqual([]);
    const b = serializeRun(withBodyText(parseRun("@@depth 2\nOld"), "@@role user\nx"));
    expect(parseRun(b).lines.map((l) => l.name)).toEqual(["depth"]);
    expect(bodyText(parseRun(b))).toBe("@@role user\nx");
  });
  test("CRLF: edited and added lines are written with \\r\\n", () => {
    const run = parseRun("@@depth 2\r\n@@role system\r\n\r\nText\r\n");
    const edited = withLines(run, [editLine(run.lines[0]!, ["4"]), run.lines[1]!, ...parseRun("@@activate").lines]);
    expect(serializeRun(edited)).toBe("@@depth 4\r\n@@role system\r\n@@activate\r\n\r\nText\r\n");
    expect(serializeRun(withLines(parseRun("Text\r\nmore"), parseRun("@@depth 1").lines))).toBe("@@depth 1\r\n\r\nText\r\nmore");
    expect(serializeRun(withBodyText(parseRun("@@depth 2\r\n"), "New"))).toBe("@@depth 2\r\n\r\nNew");
  });

  const lineArb = fc.constantFrom("@@depth 2", "@@role system", "@@activate", "@@@dont_activate", "@@myapp x", "@@additional_keys a,b");
  const textArb = fc.string().filter((s) => !/^\s*\n/.test(s) && !/^[ \t]*\r?$/.test(s) && !s.startsWith("\n"));
  const contentArb = fc.tuple(fc.array(fc.oneof(lineArb, textArb, fc.constantFrom("", "@@x")), { maxLength: 8 }), fc.constantFrom("\n", "\r\n"))
    .map(([ls, eol]) => ls.join(eol));
  const linesArb = fc.array(lineArb, { maxLength: 4 }).map((ls) => parseRun(ls.join("\n")).lines);
  const view = (ls: DecoratorLine[]): unknown => ls.map((l) => [l.kind, l.name, l.args, view(l.fallbacks)]);

  test("withLines re-parses to the same lines and text", () => {
    fc.assert(fc.property(contentArb, linesArb, (c, lines) => {
      const run = parseRun(c);
      const back = parseRun(serializeRun(withLines(run, lines)));
      expect(view(back.lines)).toEqual(view(lines));
      const text = bodyText(run);
      if (lines.length > 0 && run.lines.length === 0 && /^\s*\n/.test(text)) return; // leading empty lines of bare text are not text
      expect(bodyText(back)).toBe(lines.length === 0 && text.startsWith("@@") ? `\n${text}` : text);
    }), { numRuns: 1500 });
  });
  test("withBodyText re-parses to the same lines and the new text", () => {
    fc.assert(fc.property(contentArb, fc.oneof(textArb, textArb.map((t) => `@@${t}`)), (c, text) => {
      const run = parseRun(c);
      const back = parseRun(serializeRun(withBodyText(run, text)));
      expect(view(back.lines)).toEqual(view(run.lines));
      if (run.lines.length > 0) expect(bodyText(back)).toBe(text);
    }), { numRuns: 1500 });
  });
});
