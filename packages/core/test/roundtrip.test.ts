import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { writeV4, type OutputFormat } from "../src/write/write.ts";
import type { JsonObject } from "../src/json.ts";
import { makePng } from "./helpers/png.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const inputs = readdirSync(root).filter((f) => f.endsWith(".json"));
const FORMATS: OutputFormat[] = ["json", "png", "charx"];

describe("lift(write(lift(x))) = what was written", () => {
  for (const file of inputs) {
    for (const format of FORMATS) {
      test(`${file} as ${format}`, () => {
        const first = liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));
        const written = writeV4(first.doc, { image: makePng(), assets: new Map() }, format);
        const again = liftFile(written.bytes, `x.${format}`);
        // written.doc differs from first.doc only where writing had to (data: URIs, the CHARX default icon).
        expect(again.doc).toEqual(written.doc);
        expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
      });
    }
  }
});

describe("with embedded assets", () => {
  for (const format of FORMATS) {
    test(format, () => {
      const first = liftJson({
        spec: "chara_card_v3",
        data: { name: "A", assets: [
          { type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" },
          { type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" },
        ] },
      });
      const icon = makePng();
      const binaries = { assets: new Map(Object.entries({ "embeded://assets/icon/images/main.png": icon, "embeded://assets/emotion/images/a.png": new Uint8Array([1, 2, 3]) })) };
      const written = writeV4(first.doc, binaries, format);
      const again = liftFile(written.bytes, `x.${format}`);
      expect(again.doc).toEqual(written.doc);
      expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    });
  }
});

test("unknown keys survive", () => {
  const key = fc.string({ minLength: 1, maxLength: 12 }).map((s) => `x_${s}`);
  const value = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null));
  fc.assert(
    fc.property(fc.dictionary(key, value), fc.dictionary(key, value), fc.dictionary(key, value), (dataExtra, entryExtra, extExtra) => {
      const input = {
        spec: "chara_card_v3",
        data: { name: "U", ...dataExtra, extensions: { ...extExtra }, character_book: { entries: [{ keys: ["a"], content: "c", ...entryExtra }] } },
      };
      const first = liftJson(input);
      const again = liftJson(JSON.parse(new TextDecoder().decode(writeV4(first.doc, { assets: new Map() }, "json").bytes)));
      const data = again.doc.data as JsonObject;
      for (const [k, v] of Object.entries(dataExtra)) expect(data[k]).toEqual(v);
      for (const [k, v] of Object.entries(extExtra)) expect((data.extensions as JsonObject)[k]).toEqual(v);
      const entry = ((data.character_book as JsonObject).entries as JsonObject[])[0]!;
      for (const [k, v] of Object.entries(entryExtra)) expect(entry[k]).toEqual(v);
    }),
  );
});
