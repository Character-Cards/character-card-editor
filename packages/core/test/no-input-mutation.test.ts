// Phase 17 T3: no converter changes its input. Inputs are deep-frozen (a write to one throws in strict mode) and
// compared with a structuredClone taken before.
import { describe, expect, test } from "vitest";
import { liftJson, liftFile, v4AsV3, validate, writeCard } from "../src/index.ts";

function deepFreeze<T>(x: T): T {
  if (x !== null && typeof x === "object" && !ArrayBuffer.isView(x)) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

const asset = { type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" };
const v1 = { name: "A", description: "d", personality: "p", scenario: "s", first_mes: "hi", mes_example: "e",
  data: { name: "A", description: "d", personality: "p", scenario: "s", first_mes: "hi", mes_example: "e", tags: ["x"] } };
const v2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "B", description: "d", personality: "p", scenario: "s",
  first_mes: "hi", mes_example: "e", creator_notes: "", system_prompt: "", post_history_instructions: "", alternate_greetings: ["a"],
  tags: ["t"], creator: "c", character_version: "1", extensions: { depth_prompt: { prompt: "x", depth: 4 } },
  character_book: { entries: [{ keys: ["k"], content: "c", extensions: {}, enabled: true, insertion_order: 0 }], extensions: {} } } };
const v3 = { spec: "chara_card_v3", spec_version: "3.0", data: { ...v2.data, group_only_greetings: [], assets: [asset],
  nickname: "n", creator_notes_multilingual: { en: "hi" }, source: ["s"], creation_date: 1, modification_date: 2 } };
const v4 = { spec: "chara_card_v4", spec_version: "4.0", data: { ...v3.data, assets: [asset] } };
const worldInfo = { entries: { "0": { uid: 0, key: ["k"], keysecondary: [], comment: "c", content: "body", constant: false,
  selective: false, order: 100, position: 0, disable: false } } };
const agnai = { kind: "memory", name: "book", entries: [{ name: "e", keywords: ["k"], entry: "body", priority: 1, weight: 1, enabled: true }] };

const inputs: [string, unknown][] = [["V1 with data", v1], ["V2", v2], ["V3", v3], ["V4", v4], ["World Info", worldInfo], ["Agnai book", agnai]];
describe("no converter changes its input", () => {
  test.each(inputs)("%s: lift, convert, validate and write leave a deep-frozen input unchanged", (_name, input) => {
    const before = structuredClone(input);
    const frozen = deepFreeze(structuredClone(input));
    const bytes = new TextEncoder().encode(JSON.stringify(input));
    const frozenBytes = new Uint8Array(bytes);
    const lifted = liftJson(frozen);
    liftFile(frozenBytes, "card.json");
    const doc = lifted.doc;
    const docBefore = structuredClone(doc);
    const frozenDoc = deepFreeze(structuredClone(doc));
    v4AsV3(frozenDoc, lifted.kind);
    validate(frozenDoc, lifted.kind);
    for (const format of ["json", "png", "charx"] as const) {
      for (const target of ["v4", "v4+v31", "v31"] as const) {
        try {
          writeCard(frozenDoc, format === "png" ? { assets: new Map(), image: new Uint8Array() } : { assets: new Map() }, format, { target });
        } catch (e) {
          // A refusal (no picture, a card the target can't hold) is fine; a write to a frozen object is not.
          expect(String(e)).not.toMatch(/read only|not extensible|frozen|Cannot (assign|add|delete|define)/i);
        }
      }
    }
    expect(frozen).toEqual(before);
    expect(frozenDoc).toEqual(docBefore);
    expect(frozenBytes).toEqual(bytes);
  });
});
