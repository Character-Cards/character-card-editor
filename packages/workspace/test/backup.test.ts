import { describe, expect, test } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { BackupError, MANIFEST, decodeKey, encodeKey, readBackup } from "../src/backup.ts";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import type { CardId } from "../src/types.ts";
import { jsonFile, pngWithAsset, v3Card } from "./fixtures.ts";

async function filled() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  await ws.importFiles([{ name: "kaylee.png", bytes: pngWithAsset() }, jsonFile("river.json", v3Card({ name: "River" }))]);
  return ws;
}

const fresh = async (prefix = "new") => {
  let n = 0;
  return Workspace.open({ store: new MemoryStore(), uuid: () => `${prefix}-${++n}` });
};

describe("binaries key encoding", () => {
  test.each(["image", "embeded://a/b.png", "embeded://assets/emotion/images/smile.png", "__asset:x", "..", ".", "", "a%2Fb", "日本/語.png", "a\\b", "~!*'()"])(
    "%j round-trips and stays one safe segment",
    (key) => {
      const name = encodeKey(key);
      expect(decodeKey(name)).toBe(key);
      expect(name).not.toMatch(/[/\\]/);
      expect(name.endsWith(".bin")).toBe(true);
      expect(["", ".", ".."]).not.toContain(name);
    },
  );

  test("names it didn't make are refused", () => {
    expect(decodeKey("../x.bin")).toBeUndefined();
    expect(decodeKey("x.png")).toBeUndefined();
    expect(decodeKey("%E0%A4%A.bin")).toBeUndefined();
  });
});

describe("backup", () => {
  test("layout of spec §4.4", async () => {
    const ws = await filled();
    await ws.accept("id-2", "tags-rating:/data/rating");
    const { name, bytes } = await ws.backup();
    expect(name).toBe("ccedit-backup-2026-11-22.zip");
    const files = unzipSync(bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST]));
    expect(manifest).toEqual({ format: 2, created: "2026-11-22T12:00:00.000Z", cards: ["id-1", "id-2"] });
    expect(Object.keys(files).sort()).toEqual([
      "cards/id-1/binaries/embeded%3A%2F%2Fassets%2Femotion%2Fimages%2Fsmile%2Epng.bin",
      "cards/id-1/binaries/image.bin",
      "cards/id-1/card.json",
      "cards/id-1/original/kaylee.png",
      "cards/id-1/sidecar.json",
      "cards/id-2/card.json",
      "cards/id-2/original/river.json",
      "cards/id-2/sidecar.json",
      MANIFEST,
    ]);
    expect(files["cards/id-1/original/kaylee.png"]).toEqual((await ws.original("id-1"))!.bytes);
    for (const path of Object.keys(files)) expect(path.split("/")).not.toContain("..");
  });

  test("restore into an empty workspace gives the same cards", async () => {
    const ws = await filled();
    await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "Kay" }], "Rename");
    // Restore recomputes each list row; the autosave makes this side's row current too.
    await ws.flush();
    const { bytes } = await ws.backup();
    const other = await fresh();
    const result = await other.restore(bytes, async () => {
      throw new Error("no conflicts expected");
    });
    expect(result).toEqual({ imported: ["id-1", "id-2"], duplicates: [], failed: [] });
    for (const id of ["id-1", "id-2"]) {
      expect(await other.card(id)).toEqual(await ws.card(id));
      expect(await other.original(id)).toEqual(await ws.original(id));
      expect(await other.binaries(id)).toEqual(await ws.binaries(id));
    }
  });

  test("an id already here asks: replace or keep both", async () => {
    const ws = await filled();
    const { bytes } = await ws.backup();
    await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "Changed" }], "Rename");
    const asked: [CardId, string][] = [];
    const result = await ws.restore(bytes, async (id, name) => {
      asked.push([id, name]);
      return id === "id-1" ? "replace" : "keep-both";
    });
    expect(asked).toEqual([["id-1", "Kaylee"], ["id-2", "River"]]);
    expect(result.imported).toEqual(["id-1", "id-3"]);
    expect(((await ws.card("id-1"))!.card.data as { name: string }).name).toBe("Kaylee");
    expect(ws.canUndo("id-1")).toBe(false);
    expect((await ws.card("id-3"))?.summary.id).toBe("id-3");
    expect((await ws.summaries()).map((s) => s.id).sort()).toEqual(["id-1", "id-2", "id-3"]);
  });

  test("a newer format, or a file that isn't a backup, is refused", async () => {
    const ws = await fresh();
    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 3, created: "", cards: [] })) });
    await expect(ws.restore(newer, async () => "replace")).rejects.toThrow(/newer version/);
    await expect(ws.restore(new Uint8Array([1, 2, 3]), async () => "replace")).rejects.toBeInstanceOf(BackupError);
    await expect(ws.restore(zipSync({ "x.txt": strToU8("hi") }), async () => "replace")).rejects.toBeInstanceOf(BackupError);
  });

  test("one bad card fails only that card", async () => {
    const ws = await filled();
    const files = unzipSync((await ws.backup()).bytes);
    files["cards/id-1/card.json"] = strToU8("{ broken");
    files["cards/id-2/original/river.json"] = strToU8("tampered");
    const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST]));
    manifest.cards.push("../evil");
    files[MANIFEST] = strToU8(JSON.stringify(manifest));
    const other = await fresh();
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual([]);
    expect(result.failed).toEqual([
      { fileName: "cards/id-1", reason: "card.json is not JSON." },
      { fileName: "cards/id-2", reason: "The original file doesn't match its fingerprint." },
      { fileName: "cards/../evil", reason: "The card id is not a plain id." },
    ]);
    const good = unzipSync((await ws.backup()).bytes);
    good["cards/id-1/card.json"] = strToU8("{ broken");
    const partial = await (await fresh()).restore(zipSync(good), async () => "replace");
    expect(partial.imported).toEqual(["id-2"]);
    expect(partial.failed.map((f) => f.fileName)).toEqual(["cards/id-1"]);
  });

  test("restore rejects on a read-only workspace; backup still works", async () => {
    const ws = await filled();
    const { bytes } = await ws.backup();
    const store = new FlakyStore();
    store.readOnly = true;
    const frozen = await Workspace.open({ store });
    await expect(frozen.restore(bytes, async () => "replace")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    expect((await frozen.backup()).name).toMatch(/^ccedit-backup-/);
  });

  test("readBackup reports the manifest", async () => {
    const ws = await filled();
    const { manifest, cards } = readBackup((await ws.backup()).bytes);
    expect(manifest.cards).toEqual(["id-1", "id-2"]);
    expect(cards.every((c) => c.ok)).toBe(true);
  });
});

describe("restore replace and conflicts", () => {
  test("an autosave of the old copy can't survive a replace, even with a slow store", async () => {
    class SlowStore extends MemoryStore {
      override async putCard(card: Parameters<MemoryStore["putCard"]>[0]): Promise<void> {
        await super.putCard(card);
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    const store = new SlowStore();
    let n = 0;
    const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: 10 });
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const { bytes } = await ws.backup();
    await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "LocalEdit" }], "Rename");
    await ws.restore(bytes, async () => "replace");
    await new Promise((r) => setTimeout(r, 100));
    expect(((await ws.card("id-1"))!.card.data as { name: string }).name).toBe("Kaylee");
    expect(((await store.getRecord("id-1"))!.card.data as { name: string }).name).toBe("Kaylee");
  });

  test("a throwing onConflict fails only that card", async () => {
    const ws = await filled();
    const { bytes } = await ws.backup();
    const result = await ws.restore(bytes, async (id) => {
      if (id === "id-1") throw new Error("dialog closed");
      return "keep-both";
    });
    expect(result.failed).toEqual([{ fileName: "cards/id-1", reason: "Restore of this card was cancelled: dialog closed" }]);
    expect(result.imported).toEqual(["id-3"]);
  });
});

// Phase 18 final review M4: a backup is read with the core's zip reader and its limits, so the zip limits hold on every
// path.
describe("restore's zip limits", () => {
  const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
  const setU32 = (b: Uint8Array, at: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(at, v, true);
  /** The offset of each central directory header, from the end record (fflate writes no comment). */
  const centralHeaders = (zip: Uint8Array): number[] => {
    const end = zip.length - 22;
    const out: number[] = [];
    for (let at = u32(zip, end + 16), n = 0; n < new DataView(zip.buffer, zip.byteOffset).getUint16(end + 10, true); n++) {
      out.push(at);
      at += 46 + new DataView(zip.buffer, zip.byteOffset).getUint16(at + 28, true) + new DataView(zip.buffer, zip.byteOffset).getUint16(at + 30, true)
        + new DataView(zip.buffer, zip.byteOffset).getUint16(at + 32, true);
    }
    return out;
  };

  test("a backup whose declared sizes pass the expansion limit is refused before anything is inflated", async () => {
    const { bytes } = await (await filled()).backup();
    expect(() => readBackup(bytes, 100)).toThrow(BackupError);
    expect(() => readBackup(bytes, 100)).toThrow(/would expand past its limit/);
    // One member declared at almost 4 GiB: past the 2 GiB default.
    const big = bytes.slice();
    setU32(big, centralHeaders(big)[0]! + 24, 0xfffffff0);
    expect(() => readBackup(big)).toThrow(/would expand past its limit/);
    expect(readBackup(bytes).cards.every((c) => c.ok)).toBe(true);
  });

  test("a backup listing one 1 MB card 10,000 times restores in under 2 s, reading it once (re-review R2)", async () => {
    const one = await fresh("one");
    await one.importFiles([jsonFile("river.json", v3Card({ name: "River" }))]);
    const files = unzipSync((await one.backup()).bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST])) as { cards: string[] };
    const id = manifest.cards[0]!;
    const cardPath = `cards/${id}/card.json`;
    const cardFile = JSON.parse(new TextDecoder().decode(files[cardPath])) as Record<string, unknown>;
    files[cardPath] = strToU8(JSON.stringify({ ...cardFile, pad: "x".repeat(1024 * 1024) }));
    files[MANIFEST] = strToU8(JSON.stringify({ ...manifest, cards: new Array<string>(10_000).fill(id) }));
    const bytes = zipSync(files);
    const target = await fresh("target");
    const start = performance.now();
    const result = await target.restore(bytes, async () => "keep-both");
    expect(performance.now() - start).toBeLessThan(2000);
    expect(result.imported).toEqual([id]);
    expect(result.failed).toEqual([]);
    expect(readBackup(bytes).manifest.cards).toEqual([id]);
  });

  test("a member that inflates past its declared size is damage, not read whole", () => {
    // 1 MiB of zeros, deflated, declared as 10 bytes in both headers: a zip bomb's shape.
    const zip = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 2, created: "", cards: [] })), "pad.bin": new Uint8Array(1024 * 1024) }, { level: 9 });
    const central = centralHeaders(zip)[1]!;
    setU32(zip, central + 24, 10);
    setU32(zip, u32(zip, central + 42) + 22, 10);
    expect(() => readBackup(zip)).toThrow(BackupError);
    expect(() => readBackup(zip)).toThrow("This file is not a zip archive, so it is not a workspace backup.");
  });
});
