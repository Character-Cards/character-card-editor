// Phase 18 Task 2: the reference's item limits and loss budget (packages/CHOICES.md, "Conversion, item limits" and
// "Loss reports"; character-card-specs cbab27a). A converter, a World Info and an Agnai import refuse a lorebook of more
// than 50,000 entries or more than 50,000 assets, before the depth and the numbers that aren't finite are looked at; a
// conversion whose loss report would pass 1,000,000 items or 16,000,000 characters of pointers is refused. Each refusal
// carries the reference's own text.
import { describe, expect, test } from "vitest";
import { appendixD, liftFile, liftJson, ReadError, Recorder, type Json, type JsonObject } from "../src/index.ts";
import { MAX_ASSETS, MAX_LOREBOOK_ENTRIES, TOO_MANY_ASSETS, TOO_MANY_ENTRIES } from "../src/container/safe.ts";
import { MAX_CHANGES, MAX_CHANGE_PATH_CHARS, MAX_LOSSES, MAX_LOSS_POINTER_CHARS, TOO_MANY_LOSSES } from "../src/recorder.ts";
import { apps, read, toV3, toV4 } from "./helpers/reference.ts";
import { fnv1a, fnvCollisions } from "./helpers/fnv-collisions.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

const REF_ENTRIES = "more than 50000 lorebook entries";
const REF_ASSETS = "more than 50000 assets";
const REF_LOSSES = "more than 1000000 losses, or more than 16000000 characters of loss pointers";
/** ccedit's own text past the change counter (it names repair notes, not losses). */
const REF_CHANGES = "more than 2000000 repair notes, or more than 32000000 characters of their pointers";

/** The ReadError `run` throws (fails when it throws none). */
function refusal(run: () => unknown): ReadError {
  try {
    run();
  } catch (e) {
    if (e instanceof ReadError) return e;
    throw e;
  }
  throw new Error("expected a ReadError");
}
const timed = <T>(run: () => T): { value: T; ms: number } => {
  const t = performance.now();
  const value = run();
  return { value, ms: performance.now() - t };
};

const list = (n: number, item: Json = 0): Json[] => new Array<Json>(n).fill(item);
const v3 = (data: JsonObject, spec_version = "3.0"): JsonObject => ({ spec: "chara_card_v3", spec_version, data: { name: "n", ...data } });
const v2 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "n", ...data } });
/** A value nested `depth` levels deep. */
const deep = (depth: number): Json => {
  let v: Json = 0;
  for (let i = 0; i < depth; i++) v = [v];
  return v;
};

describe("Conversion, item limits", () => {
  test("the numbers and texts are the reference's", () => {
    expect([MAX_LOREBOOK_ENTRIES, MAX_ASSETS]).toStrictEqual([50_000, 50_000]);
    expect([TOO_MANY_ENTRIES, TOO_MANY_ASSETS]).toStrictEqual([REF_ENTRIES, REF_ASSETS]);
  });
  const over = MAX_LOREBOOK_ENTRIES + 1;
  const cases: [string, JsonObject, string][] = [
    ["a V2 card's lorebook", v2({ character_book: { entries: list(over) } }), REF_ENTRIES],
    ["a V3 card's lorebook, null items counted", v3({ character_book: { entries: list(over, null) } }), REF_ENTRIES],
    ["a 3.1 card's assets", v3({ assets: list(MAX_ASSETS + 1, {}) }, "3.1"), REF_ASSETS],
    ["a V1 card with data", { name: "n", data: { name: "n", character_book: { entries: list(over) } } }, REF_ENTRIES],
    ["a lorebook_v3 file", { spec: "lorebook_v3", data: { entries: list(over) } }, REF_ENTRIES],
    ["entries looked at first", v3({ character_book: { entries: list(over) }, assets: list(MAX_ASSETS + 1) }), REF_ENTRIES],
  ];
  for (const [name, input, message] of cases) {
    test(`${name}: refused with the reference's text, in under a second`, () => {
      expect(toV4(input).error).toBe(message);
      const { value, ms } = timed(() => refusal(() => liftJson(input, { extras: false })));
      expect(value.message).toBe(message);
      expect(value.code).toBe("too-large");
      expect(ms).toBeLessThan(1000);
      expect(refusal(() => liftJson(input)).message).toBe(message);
    });
  }
  test("at the limit a card is converted", () => {
    const input = v3({ character_book: { entries: list(MAX_LOREBOOK_ENTRIES, null) }, assets: list(MAX_ASSETS, null) });
    expect(toV4(input).error).toBeUndefined();
    expect(() => liftJson(input, { extras: false })).not.toThrow();
  });
  test("the limits come before the numbers that aren't finite and the depth", () => {
    const input = v3({ character_book: { entries: list(MAX_LOREBOOK_ENTRIES + 1) }, extensions: { bad: list(1001, Number.NaN), deep: deep(1100) } });
    expect(toV4(input).error).toBe(REF_ENTRIES);
    expect(refusal(() => liftJson(input, { extras: false })).message).toBe(REF_ENTRIES);
    // As JSON text the depth is measured on the text, before it is parsed (phase 18 Task 5; RESULT.audit5 M10): the
    // reference's read finds no card in it, and ccedit refuses it as too deep, before the limits.
    const text = JSON.stringify(v3({ character_book: { entries: list(MAX_LOREBOOK_ENTRIES + 1) }, extensions: { deep: deep(1100), n: 1 } })).replace('"n":1', '"n":1e400');
    const bytes = new TextEncoder().encode(text);
    expect(read(bytes).card).toBeNull();
    expect(refusal(() => liftFile(bytes, "c.json")).message).toBe("The file's JSON is nested deeper than 1000 levels.");
    // Not as deep, the limit still comes first.
    const shallow = text.replace(JSON.stringify(deep(1100)), JSON.stringify(deep(900)));
    expect(refusal(() => liftFile(new TextEncoder().encode(shallow), "c.json")).message).toBe(REF_ENTRIES);
  });
  test("a card whose spec is a number that isn't finite is a V1 card, and is held to the limits", () => {
    const input = { spec: Number.POSITIVE_INFINITY, name: "n", data: { name: "n", character_book: { entries: list(MAX_LOREBOOK_ENTRIES + 1) } } };
    expect(toV4(input).error).toBe(REF_ENTRIES);
    expect(refusal(() => liftJson(input, { extras: false })).message).toBe(REF_ENTRIES);
  });
  test("a V4 card is read as it is, past the limits too (toV4 returns it as it is)", () => {
    const input = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "n", assets: list(MAX_ASSETS + 1, null) } };
    expect(toV4(input).error).toBeUndefined();
    expect(() => liftJson(input, { extras: false })).not.toThrow();
  });
  test("appendixD refuses a V1 or V2 card past them, as toV3 does; a V3 card is returned as it is", () => {
    const input = v2({ assets: list(MAX_ASSETS + 1) });
    expect(toV3(input).error).toBe(REF_ASSETS);
    expect(refusal(() => appendixD(input)).message).toBe(REF_ASSETS);
    const third = v3({ assets: list(MAX_ASSETS + 1, null) });
    expect(toV3(third).error).toBeUndefined();
    expect(() => appendixD(third)).not.toThrow();
  });
  test("World Info and Agnai: past 50,000 entries refused before the numbers that aren't finite", () => {
    const entries: JsonObject = {};
    for (let i = 0; i <= MAX_LOREBOOK_ENTRIES; i++) entries[String(i)] = 0;
    const wi = { entries, extra: list(1001, Number.NaN) };
    expect(apps.readWorldInfo(wi).error).toBe(REF_ENTRIES);
    const t = timed(() => refusal(() => liftJson(wi)));
    expect(t.value.message).toBe(REF_ENTRIES);
    expect(t.ms).toBeLessThan(1000);
    const agnai = { kind: "character", name: "n", persona: {}, greeting: "", scenario: "", sampleChat: "",
      characterBook: { entries: list(MAX_LOREBOOK_ENTRIES + 1) }, extra: list(1001, Number.NaN) };
    expect(apps.readAgnai(agnai).error).toBe(REF_ENTRIES);
    expect(refusal(() => liftJson(agnai)).message).toBe(REF_ENTRIES);
  });
});

describe("Loss reports: the budget", () => {
  test("the numbers and the text are the reference's", () => {
    expect([MAX_LOSSES, MAX_LOSS_POINTER_CHARS, TOO_MANY_LOSSES]).toStrictEqual([1_000_000, 16_000_000, REF_LOSSES]);
  });
  test("more than 1,000,000 losses refuse the conversion, extras on or off, as toV4", { timeout: 300_000 }, () => {
    // Top-level keys of a V3 card, each dropped by §13.2 step 1: pointers of 3 to 6 characters, so the count is
    // what passes the budget.
    const input: JsonObject = v3({});
    for (let i = 0; i <= MAX_LOSSES; i++) input[`k${i.toString(36)}`] = 0;
    const ref = toV4(input);
    expect(ref.error).toBe(REF_LOSSES);
    for (const extras of [false, true]) {
      const e = refusal(() => liftJson(structuredClone(input), { extras }));
      expect(e.message).toBe(REF_LOSSES);
      expect(e.code).toBe("too-large");
    }
  });
  // The refusal above runs at the budget's size, 1,000,000 losses, so it can't be timed against a smaller run that is
  // refused too. The cost of recording losses is checked here instead, within the budget: 62,500 dropped keys against
  // 250,000 (phase 19 final fix wave: the refusal timed out at 60 s in full runs at a load of 5 to 12).
  test("recording losses toward the budget costs their number", { timeout: 300_000 }, () => {
    const inputs = new Map([62_500, 250_000].map((n) => {
      const input: JsonObject = v3({});
      for (let i = 0; i < n; i++) input[`k${i.toString(36)}`] = 0;
      return [n, input];
    }));
    let losses = 0;
    expectCostGrowth("liftJson", (n) => { losses = liftJson(inputs.get(n)!, { extras: false }).report.specLosses.length; }, 62_500);
    expect(losses).toBe(250_000);
  });
  test("within the budget the conversion goes through, as toV4", { timeout: 300_000 }, () => {
    // 900,000 pointers of about 17 characters: within both numbers.
    const input = v3({ tags: list(900_000, 0) });
    expect(toV4(input).error).toBeUndefined();
    expect(liftJson(input, { extras: false }).report.specLosses).toHaveLength(900_000);
  });
  test("more than 16,000,000 characters of pointers refuse it, as toV4", () => {
    const input = { ...v3({}), ["k".repeat(MAX_LOSS_POINTER_CHARS)]: 1 };
    expect(toV4(input).error).toBe(REF_LOSSES);
    expect(refusal(() => liftJson(input, { extras: false })).message).toBe(REF_LOSSES);
  });
  test("World Info past the budget is refused with the reference's text", () => {
    const wi = { entries: {}, ["k".repeat(MAX_LOSS_POINTER_CHARS)]: 1 };
    expect(apps.readWorldInfo(wi).error).toBe(REF_LOSSES);
    // The reference's losses are counted under the spec budget, extras on or off; the change counter's limits are
    // twice that, so it was the change counter that refused this before (the final fix wave).
    for (const extras of [false, true]) expect(refusal(() => liftJson(wi, { extras })).message).toBe(REF_LOSSES);
  });
  test("an Agnai character past the budget is refused with the reference's text, extras on or off", () => {
    const agnai = { kind: "character", name: "n", persona: {}, greeting: "", scenario: "", sampleChat: "", ["k".repeat(MAX_LOSS_POINTER_CHARS)]: 1 };
    expect(apps.readAgnai(agnai).error).toBe(REF_LOSSES);
    for (const extras of [false, true]) expect(refusal(() => liftJson(agnai, { extras })).message).toBe(REF_LOSSES);
    // Inside its book, at the reference's pointer (/characterBook/entries/0/<key>): 16,000,000 characters with it.
    const key = "k".repeat(MAX_LOSS_POINTER_CHARS - "/characterBook/entries/0/".length + 1);
    const booked = { kind: "character", name: "n", persona: {}, greeting: "", scenario: "", sampleChat: "", characterBook: { kind: "memory", name: "b", entries: [{ [key]: 1 }] } };
    expect(apps.readAgnai(booked).error).toBe(REF_LOSSES);
    for (const extras of [false, true]) expect(refusal(() => liftJson(booked, { extras })).message).toBe(REF_LOSSES);
    const fits = { ...booked, characterBook: { kind: "memory", name: "b", entries: [{ [key.slice(1)]: 1 }] } };
    expect(apps.readAgnai(fits).error).toBeUndefined();
    for (const extras of [false, true]) expect(() => liftJson(fits, { extras })).not.toThrow();
  });
  test("the recorder refuses on the add that passes the budget, counting each loss once", () => {
    const rec = new Recorder({ budget: true });
    for (let i = 0; i < 3; i++) rec.specLoss("/a", "dropped", "§2.3");
    expect(rec.sortedSpecLosses()).toHaveLength(1);
    const big = new Recorder({ budget: true });
    for (let i = 0; i < MAX_LOSSES; i++) big.specLoss(`/${i}`, "dropped", "§2.3");
    big.specLoss("/0", "dropped", "§2.3");
    expect(() => big.specLoss("/x", "dropped", "§2.3")).toThrow(REF_LOSSES);
  });
  test("with extras on, the repair notes have a count of their own, under twice the spec budget's limits", { timeout: 300_000 }, () => {
    expect([MAX_CHANGES, MAX_CHANGE_PATH_CHARS]).toStrictEqual([2_000_000, 32_000_000]);
    const note = (i: number) => ({ step: "lossless", kind: "mechanical" as const, path: `/${i}`, before: 0, after: 1, specRef: "§2.3", message: "m" });
    const on = new Recorder({ budget: true, countChanges: true });
    // A value reported both ways counts once in each: 1,000,000 losses and 2,000,000 changes are within the budget.
    for (let i = 0; i < MAX_LOSSES; i++) {
      on.specLoss(`/${i}`, "dropped", "§2.3");
      on.add(note(i));
    }
    expect(() => on.specLoss("/x", "dropped", "§2.3")).toThrow(REF_LOSSES);
    for (let i = MAX_LOSSES; i < MAX_CHANGES; i++) on.add(note(i));
    expect(() => on.add(note(-1))).toThrow(REF_CHANGES);
    // The characters: 32,000,000 of change paths are within it, one more is not.
    const chars = new Recorder({ budget: true, countChanges: true });
    const long = "/" + "x".repeat(MAX_LOSS_POINTER_CHARS - 1);
    chars.add({ ...note(0), path: long });
    chars.add({ ...note(0), path: long });
    expect(() => chars.add({ ...note(0), path: "/" })).toThrow(REF_CHANGES);
    // Extras off, only the spec losses count, as the reference's report.
    const off = new Recorder({ budget: true });
    for (let i = 0; i <= MAX_LOSSES; i++) off.add(note(i));
    expect(() => off.specLoss("/x", "dropped", "§2.3")).not.toThrow();
    // A change paired with a counted spec loss isn't counted again, whatever its path's length.
    const paired = new Recorder({ budget: true, countChanges: true });
    paired.add({ ...note(0), path: long }, { paired: true });
    paired.add({ ...note(0), path: long }, { paired: true });
    paired.add({ ...note(0), path: long }, { paired: true });
    expect(() => paired.add({ ...note(0), path: long })).not.toThrow();
  });
  // The re-review's R1 probe: short keys near the 8 MiB card cap, each a dropped value (one spec loss at its short
  // pointer) whose kept-original change has a path about 35 characters longer.
  const nearCap = (kind: "wi" | "agnai"): Uint8Array => {
    const json: JsonObject = kind === "wi"
      ? { entries: { 0: { uid: 0, key: ["k"], content: "c" } } }
      : { kind: "character", name: "a", persona: { kind: "text", attributes: { text: ["p"] } }, greeting: "", scenario: "", sampleChat: "", description: "" };
    for (let i = 0; i < 900_000; i++) json[i.toString(36)] = 1;
    return new TextEncoder().encode(JSON.stringify(json));
  };
  for (const kind of ["wi", "agnai"] as const) {
    test(`${kind === "wi" ? "World Info" : "an Agnai character"} of 900,000 dropped keys near 8 MiB: accepted by the reference, extras off and extras on`, { timeout: 300_000 }, () => {
      const bytes = nearCap(kind);
      expect(bytes.length).toBeLessThan(8 * 1024 * 1024);
      const ref = kind === "wi" ? apps.readWorldInfo(bytes) : apps.readAgnai(bytes);
      expect(ref.error).toBeUndefined();
      for (const extras of [false, true]) {
        const lifted = liftFile(bytes, "x.json", { extras });
        expect(lifted.report.changes.reduce((n, c) => n + c.path.length, 0)).toBeGreaterThan(MAX_CHANGE_PATH_CHARS);
      }
    });
  }
  test("extras on accepts a card extras off accepts, though each loss is also a repair note", { timeout: 300_000 }, () => {
    // 600,000 top-level keys: each a spec loss (§13.2 step 1) and a change. Counted together they passed 1,000,000.
    const input: JsonObject = v3({});
    for (let i = 0; i < 600_000; i++) input[`k${i.toString(36)}`] = 0;
    expect(toV4(input).error).toBeUndefined();
    expect(liftJson(input, { extras: false }).report.specLosses).toHaveLength(600_000);
    const on = liftJson(input);
    expect(on.report.specLosses).toHaveLength(600_000);
    expect(on.report.changes.length).toBeGreaterThan(600_000);
  });
  test("at the budget's edge: a V2 card with 999,999 extra keys is accepted with extras on and off", { timeout: 300_000 }, () => {
    // Each key is a spec loss and a change; the label and the "V2 read as V3" note pair with none, so the changes pass
    // 1,000,000 (the final review's I1 probe).
    const input: JsonObject = v2({});
    for (let i = 0; i < 999_999; i++) input[`k${i.toString(36)}`] = 0;
    expect(toV4(input).error).toBeUndefined();
    expect(liftJson(input, { extras: false }).report.specLosses).toHaveLength(999_999);
    const on = liftJson(input);
    expect(on.report.specLosses).toHaveLength(999_999);
    expect(on.report.changes.length).toBeGreaterThan(MAX_LOSSES);
  });
  test("pointers of one long length cost no more than their characters: nothing is keyed on their text", () => {
    // V8 hashes a string past 16,383 characters by its length alone, so a Map or Set keyed on such pointers of one
    // length compared each new one with all the others (the reference's RESULT.audit6 H1).
    const n = 2000;
    const len = 17_000;
    const rec = new Recorder();
    const base = "/" + "x".repeat(len - 8);
    const { ms } = timed(() => {
      for (let i = 0; i < n; i++) {
        const p = base + String(i).padStart(7, "0");
        rec.specLoss(p, "dropped", "§2.3");
        rec.add({ step: "schema", kind: "loss", path: p, before: 0, after: undefined, specRef: "§2.3", message: "m" });
      }
      expect(rec.sortedSpecLosses()).toHaveLength(n);
    });
    expect(rec.changes.every((c) => !c.id.includes("#"))).toBe(true);
    // The Map and Set this replaced took about 5 s here (1.1 s at 900 pointers, growing as their number squared); the
    // runs and hashed ids take a fraction of a second. (No budget: 2,000 such pointers pass its 16,000,000 characters.)
    expect(ms).toBeLessThan(2000);
  });
  test("change ids stay as before: step:path, then #2, #3", () => {
    const rec = new Recorder();
    const c = { step: "s", kind: "info" as const, path: "/p", before: undefined, after: undefined, specRef: "", message: "m" };
    expect([rec.add(c).id, rec.add(c).id, rec.add({ ...c, path: "/q" }).id, rec.add(c).id]).toStrictEqual(["s:/p", "s:/p#2", "s:/q", "s:/p#3"]);
    const long = { ...c, path: `/${"y".repeat(20_000)}` };
    expect([rec.add(long).id, rec.add(long).id]).toStrictEqual([`s:${long.path}`, `s:${long.path}#2`]);
  });
});

describe("change ids on paths that share a hash (fix round 1)", () => {
  // The change id of a V2 card's extra top-level key k is "unknown-keys:/k" (keepTopLevel), so the author picks it.
  const PREFIX = "unknown-keys:/";
  const withKeys = (keys: readonly string[]): JsonObject => {
    const input = v2({});
    for (const k of keys) input[k] = 0;
    return input;
  };
  test("65,536 short paths with one FNV-1a hash: liftJson extras off and on, each under 2 s", { timeout: 300_000 }, () => {
    const keys = fnvCollisions(PREFIX, 16);
    expect(keys).toHaveLength(65_536);
    expect(new Set(keys.slice(0, 64).map((k) => fnv1a(PREFIX + k))).size).toBe(1);
    const input = withKeys(keys);
    for (const extras of [false, true]) {
      const { value, ms } = timed(() => liftJson(input, { extras }));
      expect(value.report.specLosses).toHaveLength(65_536);
      expect(value.report.changes.filter((c) => c.step === "unknown-keys" && c.kind === "loss")).toHaveLength(65_536);
      expect(ms).toBeLessThan(2000);
    }
  });
  test("512 long paths (past 16,383 characters) with one FNV-1a hash: liftJson extras off and on, each under 2 s", { timeout: 300_000 }, () => {
    const long = "x".repeat(16_400);
    const keys = fnvCollisions(PREFIX + long, 9).map((k) => long + k);
    expect(new Set(keys.slice(0, 8).map((k) => fnv1a(PREFIX + k))).size).toBe(1);
    const input = withKeys(keys);
    for (const extras of [false, true]) {
      const { value, ms } = timed(() => liftJson(input, { extras }));
      expect(value.report.specLosses).toHaveLength(512);
      expect(value.report.changes.every((c) => !c.id.includes("#"))).toBe(true);
      expect(ms).toBeLessThan(2000);
    }
  });
});

describe("item limits, by the form detect reads (fix round 1)", () => {
  const entries = (): JsonObject => {
    const out: JsonObject = {};
    for (let i = 0; i <= MAX_LOREBOOK_ENTRIES; i++) out[String(i)] = 0;
    return out;
  };
  const text = (v: Json): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
  test("a V1 card with a characterBook key is no Agnai character: converted, as toV4 converts it", () => {
    const input = { name: "n", description: "d", characterBook: { entries: list(MAX_LOREBOOK_ENTRIES + 1) } };
    expect(toV4(input).error).toBeUndefined();
    expect(() => liftJson(input, { extras: false })).not.toThrow();
  });
  test("World Info and Agnai as JSON text: the depth is measured before the entries are counted, as the app readers do", () => {
    const wi: JsonObject = { entries: entries(), extra: deep(1100) };
    const agnai: JsonObject = { kind: "character", name: "n", persona: {}, greeting: "", scenario: "", sampleChat: "",
      characterBook: { entries: list(MAX_LOREBOOK_ENTRIES + 1) }, extra: deep(1100) };
    const readers: [JsonObject, (input: Uint8Array) => { error?: string }][] = [[wi, apps.readWorldInfo], [agnai, apps.readAgnai]];
    for (const [input, read] of readers) {
      const ref = read(text(input));
      expect(ref.error).toBeDefined();
      expect(ref.error).not.toBe(REF_ENTRIES);
      const e = refusal(() => liftFile(text(input), "x.json"));
      expect(e.code).toBe("bad-json");
      expect(e.message).toContain("nested deeper");
      // Not too deep: the entry limit.
      const shallow = { ...input, extra: 0 };
      expect(read(text(shallow)).error).toBe(REF_ENTRIES);
      expect(refusal(() => liftFile(text(shallow), "x.json")).message).toBe(REF_ENTRIES);
    }
  });
});
