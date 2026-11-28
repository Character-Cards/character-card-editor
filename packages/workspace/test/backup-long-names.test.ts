// Phase 19 Task 4, fix round 1 (review I1): the backup zip is written from a list of members (zipEntries), not from
// fflate's Zippable object, whose keys are the member paths. V8 hashes a string longer than 16,383 characters by its
// length alone, so an object of many such paths costs their number squared: a backup of 3,000 asset URIs of 16,400
// characters took 15.9 s.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { NameMap } from "@ccedit/core";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { backupZip, encodeKey, readBackup } from "../src/backup.ts";
import { assetKey, referenced, releasedFiles, withAssetFiles } from "../src/asset-files.ts";
import { zipEntries } from "../src/zip.ts";
import { storedCard } from "./fixtures.ts";

const LENGTH = 16_400;
const longUris = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => "embeded://assets/other/" + "k".repeat(LENGTH - 35) + String(i).padStart(8, "0") + ".png");
/** A stored card whose original (the fixture's four bytes) has its true fingerprint, as readBackup checks. */
const SHA = bytesToHex(sha256(new Uint8Array([1, 2, 3, 250])));
const cardOf = (n: number) => storedCard("c1", { sha256: SHA, assets: new NameMap(longUris(n).map((u, i): [string, Uint8Array] => [u, Uint8Array.of(i & 255)])) });
const best = (f: () => unknown): number => {
  let least = Infinity;
  for (let r = 0; r < 3; r++) {
    const t = performance.now();
    f();
    least = Math.min(least, performance.now() - t);
  }
  return least;
};

describe("zipEntries writes what zipSync writes", () => {
  it("the same bytes for stored and deflated members, ASCII and UTF-8 names, at one date", () => {
    const mtime = new Date(2026, 10, 28, 13, 45, 31);
    const text = strToU8(`${JSON.stringify({ a: "x".repeat(300) }, null, 2)}\n`);
    const object: Zippable = {
      "ccedit-backup.json": text,
      "cards/c1/original/é card.png": [Uint8Array.of(1, 2, 3), { level: 0 }],
      "cards/c1/binaries/a.bin": [new Uint8Array(0), { level: 0 }],
      "cards/c1/card.json": text.slice(3),
    };
    const ours = zipEntries([
      ["ccedit-backup.json", text], ["cards/c1/original/é card.png", Uint8Array.of(1, 2, 3), 0], ["cards/c1/binaries/a.bin", new Uint8Array(0), 0],
      ["cards/c1/card.json", text.slice(3)],
    ], mtime);
    expect(ours).toStrictEqual(zipSync(object, { mtime }));
  });
  it("refuses a name too long for a ZIP archive, and a date it can't hold", () => {
    expect(() => zipEntries([["x".repeat(65_536), new Uint8Array(0)]])).toThrow("too long for a ZIP archive");
    expect(() => zipEntries([["a", new Uint8Array(0)]], new Date(1979, 0, 1))).toThrow("1980 to 2099");
  });
});

describe("long asset URIs in the workspace", () => {
  it("a backup of 3,000 URIs of 16,400 characters is written in linear time (was 15.9 s), and reads back", () => {
    const small = cardOf(750);
    const big = cardOf(3000);
    const tSmall = best(() => backupZip([small], "2026-11-28T00:00:00.000Z"));
    const tBig = best(() => backupZip([big], "2026-11-28T00:00:00.000Z"));
    // A guard against a collapse only; the ratio is the check (quadratic: 16 times the small run, linear: 4).
    expect(tBig).toBeLessThan(10_000);
    expect(tBig).toBeLessThan(8 * tSmall + 100);
    const back = readBackup(backupZip([big], "2026-11-28T00:00:00.000Z"));
    const card = back.cards[0]!;
    expect(card.ok ? "ok" : card.reason).toBe("ok");
    const assets = card.ok ? card.card.binaries.assets : new Map();
    expect([...assets.keys()].sort()).toEqual(longUris(3000).sort());
    expect(assets.get(longUris(3000)[2999]!)).toEqual(Uint8Array.of(2999 & 255));
    expect(encodeKey(longUris(1)[0]!).length).toBeGreaterThan(LENGTH);
  }, 120_000);
  it("the asset file helpers keep long URIs in name sets: linear, as many as given", () => {
    const run = (n: number) => {
      const uris = longUris(n);
      const card = { spec: "chara_card_v4", spec_version: "4.0", data: { name: "a", assets: uris.map((uri) => ({ type: "other", uri, name: "n", ext: "png" })) } };
      const record = { ...storedCard("c1").record, card, assetFiles: uris };
      const used = referenced(card);
      const all = withAssetFiles(record, ...uris);
      const released = releasedFiles(record);
      const key = assetKey("other", "k".repeat(LENGTH - 35), "png", used);
      return { used: used.size, all: all.length, released: released.length, key };
    };
    const tSmall = best(() => run(750));
    const tBig = best(() => run(3000));
    expect(tBig).toBeLessThan(10_000);
    expect(tBig).toBeLessThan(8 * tSmall + 100);
    expect(run(3000)).toEqual({ used: 3000, all: 3000, released: 0, key: `embeded://assets/other/images/${"k".repeat(LENGTH - 35)}.png` });
  }, 120_000);
});
