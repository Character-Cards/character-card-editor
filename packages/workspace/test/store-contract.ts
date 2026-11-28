import { describe, expect, test } from "vitest";
import type { Store } from "../src/store.ts";
import type { CardRecord } from "../src/types.ts";
import { storedCard } from "./fixtures.ts";

/** The behaviour every Store must have. Each test gets a fresh, empty store from `make`. */
export function storeContract(name: string, make: () => Promise<Store>): void {
  describe(`${name} (Store contract)`, () => {
    test("an empty store", async () => {
      const store = await make();
      expect(store.readOnly).toBe(false);
      expect(await store.listSummaries()).toEqual([]);
      expect(await store.getRecord("x")).toBeUndefined();
      expect(await store.getOriginal("x")).toBeUndefined();
      expect(await store.getBinaries("x")).toEqual({ assets: new Map() });
      expect(await store.getImage("x")).toBeUndefined();
      expect(await store.findBySha256("nope")).toBeUndefined();
    });

    test("getImage gives the picture only, as a copy", async () => {
      const store = await make();
      const withImage = storedCard("a", { image: true, assets: new Map(Object.entries({ "__asset:x": new Uint8Array([0, 255]) })) });
      await store.putCard(withImage);
      await store.putCard(storedCard("b", { assets: new Map(Object.entries({ "__asset:y": new Uint8Array([1]) })) }));
      const image = await store.getImage("a");
      expect(image).toBeInstanceOf(Uint8Array);
      expect(image).toEqual(withImage.binaries.image);
      image![0] = 123;
      expect(await store.getImage("a")).toEqual(withImage.binaries.image);
      expect(await store.getImage("b")).toBeUndefined();
    });

    test("putCard stores record, original and binaries; Uint8Array survives", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: new Map(Object.entries({ "embeded://assets/icon/images/a/b.png": new Uint8Array([9, 8, 7]), "__asset:x": new Uint8Array([0, 255]) })) });
      await store.putCard(card);
      expect(await store.getRecord("a")).toEqual(card.record);
      const original = await store.getOriginal("a");
      expect(original).toEqual(card.original);
      expect(original!.bytes).toBeInstanceOf(Uint8Array);
      expect(Array.from(original!.bytes)).toEqual([1, 2, 3, 250]);
      const binaries = await store.getBinaries("a");
      expect(binaries.image).toBeInstanceOf(Uint8Array);
      expect(binaries).toEqual(card.binaries);
      expect(await store.listSummaries()).toEqual([card.record.summary]);
    });

    test("returned values are copies", async () => {
      const store = await make();
      const card = storedCard("a");
      await store.putCard(card);
      card.record.summary.name = "changed after put";
      const got = await store.getRecord("a");
      got!.summary.name = "changed after get";
      expect((await store.getRecord("a"))!.summary.name).toBe("Card a");
    });

    test("findBySha256", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { sha256: "aaa" }));
      await store.putCard(storedCard("b", { sha256: "bbb" }));
      expect(await store.findBySha256("bbb")).toBe("b");
      expect(await store.findBySha256("ccc")).toBeUndefined();
    });

    test("findBySha256 with an item id: the original of that item of the file (phase 7 §2.4)", async () => {
      const store = await make();
      await store.putCard(storedCard("one", { sha256: "pkg", item: { id: "g1", label: "One" } }));
      await store.putCard(storedCard("two", { sha256: "pkg", item: { id: "g2", label: "Two" } }));
      expect(await store.findBySha256("pkg", "g2")).toBe("two");
      expect(await store.findBySha256("pkg", "g1")).toBe("one");
      expect(await store.findBySha256("pkg", "g3")).toBeUndefined();
      // Without an item id only an original without one matches.
      expect(await store.findBySha256("pkg")).toBeUndefined();
      await store.putCard(storedCard("plain", { sha256: "pkg" }));
      expect(await store.findBySha256("pkg")).toBe("plain");
    });

    test("a failing putCard leaves nothing", async () => {
      const store = await make();
      const card = storedCard("a", { image: true });
      // A function can't be cloned: the write fails part way through the card.
      (card.binaries.assets as Map<string, unknown>).set("__asset:bad", () => 1);
      await expect(store.putCard(card)).rejects.toThrow();
      expect(await store.getRecord("a")).toBeUndefined();
      expect(await store.getOriginal("a")).toBeUndefined();
      expect(await store.getBinaries("a")).toEqual({ assets: new Map() });
      expect(await store.listSummaries()).toEqual([]);
    });

    test("a failing putCard over an existing id leaves the old card intact", async () => {
      const store = await make();
      const old = storedCard("a", { image: true, assets: new Map(Object.entries({ "__asset:old": new Uint8Array([1]) })) });
      await store.putCard(old);
      const next = storedCard("a", { name: "New", sha256: "new-sha", assets: new Map(Object.entries({ "__asset:new": new Uint8Array([2]) })) });
      (next.binaries.assets as Map<string, unknown>).set("__asset:bad", () => 1);
      await expect(store.putCard(next)).rejects.toThrow();
      expect(await store.getRecord("a")).toEqual(old.record);
      expect(await store.getOriginal("a")).toEqual(old.original);
      expect(await store.getBinaries("a")).toEqual(old.binaries);
    });

    test("putCard over an existing id replaces its binaries", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, assets: new Map(Object.entries({ "__asset:old": new Uint8Array([1]) })) }));
      await store.putCard(storedCard("a", { assets: new Map(Object.entries({ "__asset:new": new Uint8Array([2]) })) }));
      expect(await store.getBinaries("a")).toEqual({ assets: new Map(Object.entries({ "__asset:new": new Uint8Array([2]) })) });
    });

    test("putCard without an original stores none, and drops the original of a card it replaces", async () => {
      const store = await make();
      const { original: _none, ...authored } = storedCard("a", { sha256: "aaa" });
      await store.putCard(authored);
      expect(await store.getRecord("a")).toEqual(authored.record);
      expect(await store.getOriginal("a")).toBeUndefined();
      await store.putCard(storedCard("b", { sha256: "bbb" }));
      const { original: _gone, ...replacement } = storedCard("b", { name: "Made here" });
      await store.putCard(replacement);
      expect((await store.getRecord("b"))?.summary.name).toBe("Made here");
      expect(await store.getOriginal("b")).toBeUndefined();
      expect(await store.findBySha256("bbb")).toBeUndefined();
    });

    test("putRecord writes only the record", async () => {
      const store = await make();
      const card = storedCard("a", { image: true });
      await store.putCard(card);
      const record: CardRecord = { ...card.record, card: { ...card.record.card, data: { name: "Renamed" } } };
      await store.putRecord(record);
      expect(await store.getRecord("a")).toEqual(record);
      expect(await store.getOriginal("a")).toEqual(card.original);
      expect(await store.getBinaries("a")).toEqual(card.binaries);
    });

    test("replaceCard replaces record and binaries and leaves the original untouched", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: new Map(Object.entries({ "__asset:x": new Uint8Array([5]) })) });
      await store.putCard(card);
      const record: CardRecord = { ...card.record, card: { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Fresh" } } };
      await store.replaceCard(record, { assets: new Map(Object.entries({ "embeded://assets/other/images/y.png": new Uint8Array([6]) })) });
      expect(await store.getRecord("a")).toEqual(record);
      expect(await store.getBinaries("a")).toEqual({ assets: new Map(Object.entries({ "embeded://assets/other/images/y.png": new Uint8Array([6]) })) });
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("putBinary writes or deletes one binary and touches nothing else", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: new Map(Object.entries({ "embeded://assets/other/images/x.png": new Uint8Array([5]) })) });
      await store.putCard(card);
      await store.putBinary("a", "embeded://assets/icon/images/y.png", new Uint8Array([7]));
      await store.putBinary("a", "image", new Uint8Array([8]));
      expect(await store.getBinaries("a")).toEqual({
        image: new Uint8Array([8]),
        assets: new Map(Object.entries({ "embeded://assets/other/images/x.png": new Uint8Array([5]), "embeded://assets/icon/images/y.png": new Uint8Array([7]) })),
      });
      expect(await store.getImage("a")).toEqual(new Uint8Array([8]));
      await store.putBinary("a", "embeded://assets/other/images/x.png", undefined);
      await store.putBinary("a", "image", undefined);
      expect(await store.getBinaries("a")).toEqual({ assets: new Map(Object.entries({ "embeded://assets/icon/images/y.png": new Uint8Array([7]) })) });
      expect(await store.getRecord("a")).toEqual(card.record);
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("putBinary stores a copy", async () => {
      const store = await make();
      await store.putCard(storedCard("a"));
      const bytes = new Uint8Array([1]);
      await store.putBinary("a", "embeded://assets/other/other/z.bin", bytes);
      bytes[0] = 9;
      expect((await store.getBinaries("a")).assets.get("embeded://assets/other/other/z.bin")).toEqual(new Uint8Array([1]));
    });

    test("remove deletes everything of those ids only", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, sha256: "aaa" }));
      await store.putCard(storedCard("b", { image: true }));
      await store.remove(["a", "missing"]);
      expect(await store.getRecord("a")).toBeUndefined();
      expect(await store.getOriginal("a")).toBeUndefined();
      expect(await store.getBinaries("a")).toEqual({ assets: new Map() });
      expect(await store.findBySha256("aaa")).toBeUndefined();
      expect((await store.listSummaries()).map((s) => s.id)).toEqual(["b"]);
      expect((await store.getBinaries("b")).image).toBeInstanceOf(Uint8Array);
    });

    test("usage() is undefined or a used/quota pair", async () => {
      const store = await make();
      const u = await store.usage();
      if (u !== undefined) {
        expect(typeof u.used).toBe("number");
        expect(typeof u.quota).toBe("number");
      }
    });
  });
}
