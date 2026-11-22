import { expect, test } from "vitest";
import { fingerprint, languageTag, macros, parseNumber } from "../src/text.ts";

test("fingerprint matches card_v4.py", () => {
  expect(fingerprint("")).toBe("e3b0c44298fc1c14");
  expect(fingerprint("x")).toBe("2d711642b726b044");
  expect(fingerprint("Café \t\r\nline2  ")).toBe("0621821214e87ef7");
  expect(fingerprint("Café\nline2")).toBe("0621821214e87ef7");
  expect(fingerprint(42)).toBe("e3b0c44298fc1c14");
});

test("languageTag", () => {
  expect(languageTag("EN")).toBe("en");
  expect(languageTag("zh-hant-tw")).toBe("zh-Hant-TW");
  expect(languageTag(" de-CH-1996 ")).toBe("de-CH-1996");
  expect(languageTag("en_US")).toBeNull();
  expect(languageTag("x")).toBeNull();
});

test("macros", () => {
  expect(macros("<BOT> and <Char> meet <user> by the <door> at <START>")).toBe(
    "{{char}} and {{char}} meet {{user}} by the <door> at <START>",
  );
});

test("parseNumber accepts what Python float() accepts for plain decimals", () => {
  expect(parseNumber(" 0.7 ")).toBe(0.7);
  expect(parseNumber("1e3")).toBe(1000);
  expect(parseNumber(".5")).toBe(0.5);
  expect(parseNumber("lots")).toBeUndefined();
  expect(parseNumber("")).toBeUndefined();
  expect(parseNumber("0x10")).toBeUndefined();
});
