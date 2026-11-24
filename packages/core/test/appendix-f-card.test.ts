import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { risuLicense, risuScript, stScript, parseDefaultVariables } from "../src/lift/appendix-f-card.ts";
import type { JsonObject } from "../src/json.ts";
import { applyGuesses } from "../src/lift/file.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

test.each([
  ["CC BY 4.0", "CC-BY-4.0"], ["CC BY-NC 4.0", "CC-BY-NC-4.0"], ["CC BY-SA 4.0", "CC-BY-SA-4.0"],
  ["CC BY-NC-SA 4.0", "CC-BY-NC-SA-4.0"], ["CC BY-ND 4.0", "CC-BY-ND-4.0"], ["CC BY-NC-ND 4.0", "CC-BY-NC-ND-4.0"],
  ["private", "CC-BY-NC-ND-4.0"], ["", undefined], ["All rights reserved", null],
])("risuLicense %j", (value, id) => {
  expect(risuLicense(value)).toEqual(id === undefined ? undefined : id === null ? null : { id });
});

test("parseDefaultVariables", () => {
  expect(parseDefaultVariables("hp=10\nname=Bob=extra\n=skip\nempty=\nhp=99\r\nmood=calm")).toEqual({ hp: "10", name: "Bob", mood: "calm" });
});

describe("stScript", () => {
  test("bare pattern, replacement escapes, placement and flags", () => {
    expect(stScript({ scriptName: "Tidy", findRegex: "foo", replaceString: "<{{match}}> $0 $& $$", placement: [1, 2], promptOnly: true, disabled: true, minDepth: 1, maxDepth: null, trimStrings: ["x"] })).toEqual({
      scripts: [{ name: "Tidy", find: "/foo/", replace: "<$&> $& $$& $$$", targets: ["user_input", "ai_output"], mode: "prompt", enabled: false, min_depth: 1, trim: ["x"] }],
    });
  });
  test("both flags make two scripts; slashed pattern kept", () => {
    const out = stScript({ findRegex: "/a/gi", replaceString: "b", placement: [2], markdownOnly: true, promptOnly: true });
    expect(out).toEqual({ scripts: [
      { find: "/a/gi", replace: "b", targets: ["ai_output"], mode: "display" },
      { find: "/a/gi", replace: "b", targets: ["ai_output"], mode: "prompt" },
    ] });
  });
  test("$` and $' are escaped, {{MATCH}} matches case-insensitively", () => {
    expect(stScript({ findRegex: "a", replaceString: "$` $' {{MATCH}}", placement: [1] })).toMatchObject({ scripts: [{ replace: "$$` $$' $&" }] });
  });
  test("a bare pattern that starts with a slash is not mistaken for a slashed one", () => {
    expect(stScript({ findRegex: "/path/to", placement: [1] })).toMatchObject({ scripts: [{ find: "//path/to/" }] });
  });
  test("not convertible", () => {
    expect(stScript({ findRegex: "a", placement: [3] })).toEqual({ reason: "placement 3 has no V4 target" });
    expect(stScript({ findRegex: "a", placement: [1], runOnEdit: true })).toEqual({ reason: "runOnEdit has no V4 equivalent" });
    expect(stScript({ findRegex: "a", placement: [1], substituteRegex: 1 })).toEqual({ reason: "substituteRegex has no V4 equivalent" });
    expect(stScript({ placement: [1] })).toEqual({ reason: "it has no pattern" });
  });
  test("a key or a value that would be dropped keeps the script where it is", () => {
    expect(stScript({ findRegex: "a", placement: [1], extra: 1 })).toEqual({ reason: "its key extra has no V4 equivalent" });
    expect(stScript({ findRegex: "a", placement: [1], minDepth: "2" })).toEqual({ reason: "minDepth isn't a whole number from 0" });
  });
});

describe("risuScript", () => {
  test("types, flags and replacement rules", () => {
    expect(risuScript({ comment: "c", in: "x", out: "{{data}}$n<b>", type: "editoutput", ableFlag: true, flag: "<order 1>gi z g" })).toEqual({
      scripts: [{ name: "c", find: "/x/gi", replace: "$&\n<b>\n", targets: ["ai_output"], mode: "save" }],
    });
    expect(risuScript({ in: "x", out: "a$nb{{data}}>", type: "edittrans" })).toEqual({
      scripts: [{ find: "/x/g", replace: "a\nb{{data}}>", targets: ["translation"], mode: "display" }],
    });
    expect(risuScript({ in: "x", out: "", type: "editprocess", ableFlag: true, flag: "zz" })).toEqual({
      scripts: [{ find: "/x/u", replace: "", targets: ["user_input", "ai_output"], mode: "prompt" }],
    });
  });
  test("not convertible", () => {
    expect(risuScript({ in: "x", out: "@@emo happy", type: "editoutput" })).toEqual({ reason: "@@emo is a RisuAI command" });
    expect(risuScript({ in: "x", out: "y", type: "disabled" })).toEqual({ reason: "a disabled RisuAI script records no targets" });
  });
});

describe("in liftJson", () => {
  const input = {
    spec: "chara_card_v3", spec_version: "3.0",
    data: {
      name: "R",
      extensions: {
        risuai: { license: "CC BY 4.0", defaultVariables: "hp=10", customScripts: [{ in: "a", out: "b", type: "editinput" }, { in: "c", out: "@@inject", type: "editoutput" }] },
        regex_scripts: [{ scriptName: "s", findRegex: "x", replaceString: "y", placement: [2] }],
      },
    },
  };
  test("applied", () => {
    const { doc, report } = liftJson(input);
    const data = doc.data as JsonObject;
    expect(data.license).toEqual({ id: "CC-BY-4.0" });
    expect(data.variables).toEqual({ hp: "10" });
    expect(data.scripts).toEqual([
      { name: "s", find: "/x/", replace: "y", targets: ["ai_output"], mode: "save" },
      { find: "/a/g", replace: "b", targets: ["user_input"], mode: "save" },
    ]);
    const ext = data.extensions as JsonObject;
    expect(ext.regex_scripts).toEqual([]);
    expect((ext.risuai as JsonObject).customScripts).toEqual([{ in: "c", out: "@@inject", type: "editoutput" }]);
    expect((ext.risuai as JsonObject).license).toBe("CC BY 4.0");
    expectDisjointJudgements(report);
    expect(report.changes.filter((c) => c.step === "appendix-f.scripts")).toHaveLength(1);
  });
  test("the input is not mutated", () => {
    const before = structuredClone(input);
    liftJson(input);
    expect(input).toEqual(before);
  });
  test("rejecting restores the §13 result, except mechanical variables and their derived record", () => {
    const on = liftJson(input);
    const off = liftJson(input, { appendixF: false });
    const rejected = applyGuesses(on.doc, on.report, "reject") as JsonObject;
    delete (rejected.data as JsonObject).variables;
    const ext = (rejected.data as JsonObject).extensions as JsonObject;
    expect(ext.ccedit).toEqual({ derived: ["variables"] });
    delete ext.ccedit;
    expect(rejected).toEqual(off.doc);
  });
  test("a dropped flag command is a loss, kept, and rejecting restores the §13 result", () => {
    const withFlag = { ...input, data: { ...input.data, extensions: { risuai: { customScripts: [{ in: "a", out: "b", type: "editinput", ableFlag: true, flag: "<order 1>i" }] } } } };
    const on = liftJson(withFlag);
    expect(on.report.changes.some((c) => c.kind === "loss" && c.step === "appendix-f.scripts-flag")).toBe(true);
    const original = ((((on.doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).original as JsonObject);
    expect(original["/data/extensions/risuai/customScripts/0/flag"]).toBe("<order 1>i");
    expect(on.report.changes.find((c) => c.step === "appendix-f.scripts-flag")?.path).toBe("/data/extensions/risuai/customScripts/0/flag");
    // The kept copy survives a reject (the loss stays in the report), so only ccedit differs from the §13 result.
    const rejected = applyGuesses(on.doc, on.report, "reject") as JsonObject;
    const off = liftJson(withFlag, { appendixF: false }).doc as JsonObject;
    delete (rejected.data as JsonObject & { extensions: JsonObject }).extensions.ccedit;
    expect(rejected).toEqual(off);
  });
  test("a flag RisuAI ignores (ableFlag not true) is a loss too, and a non-boolean ableFlag stays", () => {
    const mk = (script: JsonObject) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", extensions: { risuai: { customScripts: [script] } } } });
    const r = liftJson(mk({ in: "a", out: "b", type: "editinput", ableFlag: false, flag: "<order 3>i" }));
    expect(r.report.changes.some((c) => c.kind === "loss" && c.step === "appendix-f.scripts-flag" && c.before === "<order 3>i")).toBe(true);
    expect(risuScript({ in: "a", out: "b", type: "editinput", ableFlag: "true" })).toEqual({ reason: "ableFlag isn't true or false" });
  });
  test("__proto__ in defaultVariables is kept as a plain key", () => {
    const { doc } = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", extensions: { risuai: { defaultVariables: "__proto__=x\na=b" } } } });
    const v = (doc.data as JsonObject).variables as JsonObject;
    expect(Object.keys(v)).toEqual(["__proto__", "a"]);
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
  });
  test("an existing license or variables are left alone", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", license: { id: "MIT" }, variables: { k: "v" }, extensions: { risuai: { license: "CC BY 4.0", defaultVariables: "hp=10" } } } };
    const { doc, report } = liftJson(card);
    expect((doc.data as JsonObject).license).toEqual({ id: "MIT" });
    expect((doc.data as JsonObject).variables).toEqual({ k: "v" });
    expect(report.changes.filter((c) => c.step.startsWith("appendix-f.risu-"))).toEqual([]);
  });
  test("a licence with no V4 form, or a non-string one, is an info change", () => {
    for (const license of ["All rights reserved", 5]) {
      const { doc, report } = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", extensions: { risuai: { license } } } });
      expect("license" in (doc.data as JsonObject)).toBe(false);
      expect(report.changes.filter((c) => c.step === "appendix-f.risu-license").map((c) => c.kind)).toEqual(["info"]);
    }
  });
  test("when no script converts, one info change and nothing moves", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", extensions: { regex_scripts: [{ findRegex: "a", placement: [3] }], risuai: { customScripts: [{ in: "a", out: "@@emo x", type: "editoutput" }] } } } };
    const { doc, report } = liftJson(card);
    expect(report.changes.filter((c) => c.step === "appendix-f.scripts").map((c) => c.kind)).toEqual(["info"]);
    expect("scripts" in (doc.data as JsonObject)).toBe(false);
    expect(((doc.data as JsonObject).extensions as JsonObject).regex_scripts).toHaveLength(1);
  });
  test("untouched lists get no undo op", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "R", extensions: { regex_scripts: [{ findRegex: "a", placement: [3] }], risuai: { customScripts: [{ in: "a", out: "b", type: "editinput" }] } } } };
    const j = liftJson(card).report.changes.find((c) => c.kind === "judgement")!;
    expect(j.alternatives![0]!.apply.map((o) => o.path)).toEqual(["/data/scripts", "/data/extensions/risuai/customScripts"]);
  });
  test("not on V4 cards", () => {
    const { doc } = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "V", extensions: input.data.extensions } });
    expect("license" in (doc.data as JsonObject)).toBe(false);
    expect("scripts" in (doc.data as JsonObject)).toBe(false);
  });
});
