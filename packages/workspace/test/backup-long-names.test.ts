// Phase 19 Task 4, fix round 1 (review I1): the backup zip is written from a list of members (zipEntries), not from
// fflate's Zippable object, whose keys are the member paths. V8 hashes a string longer than 16,383 characters by its
// length alone, so an object of many such paths costs their number squared: a backup of 3,000 asset URIs of 16,400
// characters took 15.9 s.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { MAX_ZIP_ENTRIES, NameMap, unzipMembers } from "@ccedit/core";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { BACKUP_MAX_EXPANDED, BackupError, backupZip, encodeKey, readBackup } from "../src/backup.ts";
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

// Fix round 2 (re-review R1): past 65,535 members the end record's 16-bit counts can't hold the count; zipSync wrote
// it mod 65,536, so a backup of 70,000 binaries restored "ok" with 4,464 of them.
describe("more members than a 16-bit count holds", () => {
  const many = (n: number): NameMap<Uint8Array> =>
    new NameMap(Array.from({ length: n }, (_, i): [string, Uint8Array] => [`embeded://assets/other/f${i}.bin`, Uint8Array.of(i & 255)]));
  it("zipEntries writes 65,536 members with ZIP64's end record, and core's reader finds every one", () => {
    const entries = Array.from({ length: 65_536 }, (_, i): [string, Uint8Array, 0] => [`m${i}`, Uint8Array.of(i & 255), 0]);
    const zip = zipEntries(entries);
    const members = unzipMembers(zip, 1e9);
    expect(members.size).toBe(65_536);
    expect(members.get("m65535")).toEqual(Uint8Array.of(255));
    // The classic end record says 0xFFFF, and the ZIP64 one (with its locator before the end record) the true count.
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint16(zip.length - 22 + 10, true)).toBe(0xffff);
    expect(view.getUint32(zip.length - 22 - 20, true)).toBe(0x07064b50);
    expect(view.getBigUint64(zip.length - 22 - 20 - 56 + 32, true)).toBe(65_536n);
    // 65,535 members stay a classic archive, as zipSync writes it.
    const classic = zipEntries(entries.slice(0, 65_535));
    expect(new DataView(classic.buffer).getUint16(classic.length - 22 + 10, true)).toBe(65_535);
    expect(unzipMembers(classic, 1e9).size).toBe(65_535);
  }, 120_000);
  it("a backup of a card with 70,000 binaries restores every one", () => {
    const back = readBackup(backupZip([storedCard("c1", { sha256: SHA, assets: many(70_000) })], "2026-11-28T00:00:00.000Z"));
    const card = back.cards[0]!;
    expect(card.ok ? card.card.binaries.assets.size : card.reason).toBe(70_000);
  }, 120_000);
  it("a backup past the reader's 100,000 members is refused when made, not written unreadable", () => {
    expect(() => backupZip([storedCard("c1", { sha256: SHA, assets: many(MAX_ZIP_ENTRIES) })], "2026-11-28T00:00:00.000Z"))
      .toThrow(new BackupError(`The backup would hold ${MAX_ZIP_ENTRIES + 3} files, more than the ${MAX_ZIP_ENTRIES} a backup can be read back with; back up fewer cards at a time.`));
  }, 120_000);
  it("a backup past the reader's 2 GiB of files is refused when made, not written unreadable", () => {
    // 2,049 binaries that share one MiB of bytes: 2,049 MiB in all, one MiB allocated.
    const mib = new Uint8Array(1024 * 1024);
    const assets = new NameMap(Array.from({ length: 2049 }, (_, i): [string, Uint8Array] => [`embeded://assets/other/f${i}.bin`, mib]));
    const t = performance.now();
    expect(() => backupZip([storedCard("c1", { sha256: SHA, assets })], "2026-11-28T00:00:00.000Z"))
      .toThrow(/^The backup would hold \d+ bytes of files, more than the 2147483648 a backup can be read back with; back up fewer cards at a time\.$/);
    // Refused before anything is zipped.
    expect(performance.now() - t).toBeLessThan(2_000);
    // The limit is readBackup's own.
    expect(BACKUP_MAX_EXPANDED).toBe(2 * 1024 * 1024 * 1024);
  }, 60_000);
  it("an export zip of more than 65,535 files is read back whole", () => {
    const zip = zipEntries(Array.from({ length: 70_000 }, (_, i): [string, Uint8Array] => [`c${i}.json`, strToU8("{}")]));
    expect(unzipMembers(zip, 1e9).size).toBe(70_000);
  }, 120_000);
});
