import { describe, expect, test } from "vitest";
import type { Json } from "@ccedit/core";
import { freshKey, objectOf, pairsOf, renamed, settingsOf, withSettings } from "../src/editor/pairs.ts";
import { readSetting, showSetting } from "../src/editor/settings-value.ts";
import { atIndex, atItem, setKey, writerFromEdit, type Build } from "../src/editor/writer.ts";

describe("pairs", () => {
  test("objectOf, renamed, freshKey", () => {
    expect(objectOf([])).toBeUndefined();
    expect(objectOf(renamed(pairsOf({ a: 1, b: 2 }), 0, "c"))).toEqual({ c: 1, b: 2 });
    expect(Object.keys(objectOf(renamed(pairsOf({ a: 1, b: 2 }), 0, "c"))!)).toEqual(["c", "b"]);
    expect(freshKey("setting", [])).toBe("setting");
    expect(freshKey("setting", ["setting", "setting_2"])).toBe("setting_3");
    expect(Object.keys(objectOf([["__proto__", 1]])!)).toEqual(["__proto__"]);
  });
  test("withSettings keeps reserved keys in place", () => {
    const entry = { steps: 6, positive: "p", cfg: 1.5, seed: 3 };
    const reserved = new Set(["positive", "seed"]);
    expect(settingsOf(entry, reserved)).toEqual([["steps", 6], ["cfg", 1.5]]);
    expect(Object.entries(withSettings(entry, reserved, [["sampler", "euler"], ["cfg", 2]]))).toEqual([["sampler", "euler"], ["positive", "p"], ["cfg", 2], ["seed", 3]]);
    expect(Object.entries(withSettings(entry, reserved, [["cfg", 2]]))).toEqual([["cfg", 2], ["positive", "p"], ["seed", 3]]);
    expect(Object.entries(withSettings(entry, reserved, [["a", 1], ["b", 2], ["c", 3]]))).toEqual([["a", 1], ["positive", "p"], ["b", 2], ["seed", 3], ["c", 3]]);
  });
});

describe("setting values", () => {
  test("auto mode reads numbers and booleans; anything else is text", () => {
    expect(readSetting("6", "auto")).toEqual({ ok: true, value: 6 });
    expect(readSetting(" 1.5 ", "auto")).toEqual({ ok: true, value: 1.5 });
    expect(readSetting("-2e3", "auto")).toEqual({ ok: true, value: -2000 });
    expect(readSetting(".5", "auto")).toEqual({ ok: true, value: 0.5 });
    expect(readSetting("+1", "auto")).toEqual({ ok: true, value: 1 });
    expect(readSetting("true", "auto")).toEqual({ ok: true, value: true });
    expect(readSetting("0x10", "auto")).toEqual({ ok: true, value: "0x10" });
    expect(readSetting("", "auto")).toEqual({ ok: true, value: "" });
    expect(readSetting("5", "text")).toEqual({ ok: true, value: "5" });
    expect(readSetting("[1,2]", "json")).toEqual({ ok: true, value: [1, 2] });
    expect(readSetting("{", "json")).toEqual({ ok: false, problem: "Not valid JSON." });
  });
  test("showSetting", () => {
    expect(showSetting(6)).toEqual({ text: "6", mode: "auto" });
    expect(showSetting("euler")).toEqual({ text: "euler", mode: "auto" });
    expect(showSetting("5")).toEqual({ text: "5", mode: "text" });
    expect(showSetting("false")).toEqual({ text: "false", mode: "text" });
    expect(showSetting({ a: 1 })).toEqual({ text: "{\"a\":1}", mode: "json" });
    expect(showSetting(null)).toEqual({ text: "null", mode: "json" });
  });
});

describe("writer", () => {
  /** A writer over one in-memory value, for testing the lens alone. */
  function memory(start: Json | undefined) {
    const box = { value: start };
    const root = writerFromEdit("/data/x", async (build: Build) => { box.value = build(box.value); }, async (a) => { await a(); return true; });
    return { box, root };
  }
  test("setKey updates in place and prunes an emptied object", () => {
    expect(Object.keys(setKey({ a: 1, b: 2 }, "a", () => 3)!)).toEqual(["a", "b"]);
    expect(setKey({ a: 1 }, "a", () => undefined)).toBeUndefined();
    expect(setKey("not an object", "a", () => 1)).toEqual({ a: 1 });
    expect(setKey({}, "a", () => undefined)).toEqual({});
    expect(setKey("x", "a", () => undefined)).toBe("x");
  });
  test("at() composes and prunes up the chain", async () => {
    const { box, root } = memory({ engines: { sdxl: { model: { name: "M" } } }, positive: "p" });
    await root.at("engines").at("sdxl").at("model").at("name").edit(() => undefined, "x");
    expect(box.value).toEqual({ positive: "p" });
    expect(root.at("engines").at("a/b").path).toBe("/data/x/engines/a~1b");
  });
  test("atIndex finds the entry by position and keeps it as {} when emptied", async () => {
    const { box, root } = memory({ engines: { a: { positive: "p" }, b: {} } });
    const engines = root.at("engines");
    const first = atIndex(engines, 0, "a");
    await engines.edit((fresh) => objectOf(renamed(pairsOf(fresh), 0, "z")), "rename");
    await first.at("positive").edit(() => undefined, "clear");
    expect(box.value).toEqual({ engines: { z: {}, b: {} } });
  });
  test("atItem edits one list item and keeps it as {}", async () => {
    const { box, root } = memory({ loras: [{ name: "a" }, "x"] });
    await atItem(root.at("loras"), 0).at("name").edit(() => undefined, "clear");
    expect(box.value).toEqual({ loras: [{}, "x"] });
    await atItem(root.at("loras"), 5).at("name").edit(() => "n", "nothing there");
    expect(box.value).toEqual({ loras: [{}, "x"] });
  });
});
