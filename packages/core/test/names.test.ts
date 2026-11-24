import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { basename, extname } from "node:path";
import { baseNameFor, itemFileName, OUTPUT_TARGETS, outputName } from "../src/names.ts";

describe("outputName", () => {
  test.each([
    ["kaylee.png", "card", "png", "kaylee.v4.png"],
    ["x.card.json", "card", "charx", "x.card.v4.charx"],
    ["/a/b/kaylee.png", "card", "png", "kaylee.v4.png"],
    ["anim.apng", "card", "png", "anim.v4.png"],
    ["world.json", "lorebook", "json", "world.v4.json"],
    ["world.png", "lorebook", "png", "world.v4.json"],
    ["noext", "card", "json", "noext.v4.json"],
    [".hidden", "card", "json", ".hidden.v4.json"],
    ["a.", "card", "json", "a.v4.json"],
  ] as const)("%s (%s, %s) → %s", (name, kind, format, expected) => {
    expect(outputName(name, kind, format)).toBe(expected);
  });
  test("the target names the output: <base>.<target>.<ext>", () => {
    expect(OUTPUT_TARGETS).toEqual(["v4", "v4+v31", "v31"]);
    expect(outputName("kaylee.png", "card", "png", "v4+v31")).toBe("kaylee.v4+v31.png");
    expect(outputName("kaylee.charx", "card", "charx", "v31")).toBe("kaylee.v31.charx");
    expect(outputName("world.json", "lorebook", "png", "v31")).toBe("world.v31.json");
    expect(outputName("kaylee.png", "card", "png", "v4")).toBe(outputName("kaylee.png", "card", "png"));
  });

  test("the base is Node's basename(name, extname(name)), as the CLI had it", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", ".", "/", "b", " ") , maxLength: 8 }), (name) => {
        const last = name.slice(name.lastIndexOf("/") + 1);
        fc.pre(last !== "" && name.slice(-1) !== "/");
        expect(outputName(name, "card", "png")).toBe(`${basename(name, extname(name))}.v4.png`);
      }),
      { numRuns: 2000 },
    );
  });
});

describe("baseNameFor", () => {
  test.each([
    ["Kaylee", "Kaylee"],
    ["Kaylee Frye", "Kaylee-Frye"],
    ["  Dr. Who?!  ", "Dr-Who"],
    ["a...b", "a-b"],
    ["a/b\\c", "a-b-c"],
    ["../../etc/passwd", "etc-passwd"],
    ["Zoë – Ünïcode", "Zoë-Ünïcode"],
    ["東京 タワー", "東京-タワー"],
    ["Ἀχιλλεύς", "Ἀχιλλεύς"],
    ["नमस्ते दुनिया", "नमस्ते-दुनिया"], // combining marks are part of the letters
    ["Zoe\u0308", "Zoe\u0308"],
    ["R2-D2", "R2-D2"],
    ["٣ أسماء", "٣-أسماء"],
    ["", "untitled"],
    ["   ", "untitled"],
    ["!!!", "untitled"],
    ["...", "untitled"],
    ["👩‍🚀 astronaut", "astronaut"],
  ])("%j → %j", (name, expected) => {
    expect(baseNameFor(name)).toBe(expected);
  });
  test("cut to 80 characters, with no trailing - after the cut", () => {
    expect(baseNameFor("a".repeat(100))).toBe("a".repeat(80));
    expect(baseNameFor(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
    expect(baseNameFor("é".repeat(81))).toBe("é".repeat(80));
  });
  test("a first cluster of 100 marks keeps its base letter and as many marks as fit", () => {
    const out = baseNameFor(`e${"\u0301".repeat(100)} tail`);
    expect(out).toBe(`e${"\u0301".repeat(79)}`);
    expect([...out]).toHaveLength(80);
  });
  test("a decomposed Hangul syllable at the cut is not split", () => {
    const syllable = "\u1100\u1161\u11A8";
    const out = baseNameFor(`${"a".repeat(78)}${syllable}`);
    expect(out).toBe("a".repeat(78));
    expect(baseNameFor(`${"a".repeat(77)}${syllable}`)).toBe(`${"a".repeat(77)}${syllable}`);
  });
  test("a multi-code-point sequence at the cut is not split (keycap; an emoji ZWJ sequence is dropped before the cut)", () => {
    const keycap = "1\uFE0F\u20E3";
    expect(baseNameFor(`${"a".repeat(78)}${keycap}`)).toBe("a".repeat(78));
    const zwj = "\u{1F469}\u200D\u{1F680}";
    expect(baseNameFor(`${"a".repeat(79)}${zwj}b`)).toBe("a".repeat(79));
  });
  test("never contains . or / and never starts or ends with -", () => {
    fc.assert(fc.property(fc.string({ maxLength: 120 }), (name) => {
      const base = baseNameFor(name);
      expect(base).not.toMatch(/[./\\]/);
      expect(base).not.toMatch(/^-|-$/);
      expect([...base].length).toBeLessThanOrEqual(80);
      expect(base.length).toBeGreaterThan(0);
    }));
  });
  test("an output name from it: <base>.<target>.<ext>", () => {
    expect(outputName(baseNameFor("Kaylee Frye"), "card", "png")).toBe("Kaylee-Frye.v4.png");
    expect(outputName(baseNameFor("v1.2 world"), "lorebook", "json", "v31")).toBe("v1-2-world.v31.json");
  });
});

describe("itemFileName (phase 7 §2.4)", () => {
  test.each([
    ["harbour.voxpkg", "Mira", "harbour.Mira.voxpkg", "harbour.Mira.v4.charx"],
    ["harbour.zip", "Mira's memories", "harbour.Mira-s-memories.zip", "harbour.Mira-s-memories.v4.charx"],
    ["/in/harbour.voxpkg", "", "harbour.untitled.voxpkg", "harbour.untitled.v4.charx"],
    ["noext", "Mira", "noext.Mira.", "noext.Mira.v4.charx"],
    [".voxpkg", "Mira", ".voxpkg.Mira.", ".voxpkg.Mira.v4.charx"],
  ] as const)("%s, %s → %s → %s", (fileName, label, named, output) => {
    expect(itemFileName(fileName, label)).toBe(named);
    expect(outputName(itemFileName(fileName, label), "card", "charx")).toBe(output);
  });

  test("outputName keeps <base>.<slug> whole, for any file name and label", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", ".", "/", "b"), maxLength: 8 }), fc.string({ maxLength: 12 }), (fileName, label) => {
        const name = fileName.slice(fileName.lastIndexOf("/") + 1);
        const base = basename(name, extname(name));
        expect(outputName(itemFileName(fileName, label), "lorebook", "json")).toBe(`${base}.${baseNameFor(label)}.v4.json`);
      }),
    );
  });
});
