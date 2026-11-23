import { expect, test } from "vitest";
import fc from "fast-check";
import { getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, pngWithAsset, v3Card } from "./fixtures.ts";

const RATING = "tags-rating:/data/rating";

const value: fc.Arbitrary<Json> = fc.oneof(
  fc.string({ maxLength: 8 }),
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string({ maxLength: 4 }), { maxLength: 3 }),
  fc.dictionary(fc.constantFrom("x", "y"), fc.string({ maxLength: 4 }), { maxKeys: 2 }),
);

/** What a user might do; turned into ops against the card as it is at that moment. */
type Intent =
  | { t: "set"; field: "name" | "description" | "nickname"; v: string }
  | { t: "removeField"; field: "nickname" | "description" }
  | { t: "pushTag"; v: string }
  | { t: "insertTag"; at: number; v: string }
  | { t: "removeTag"; at: number }
  | { t: "setExt"; k: "a" | "b" | "c"; v: Json }
  | { t: "removeExt"; k: "a" | "b" | "c" }
  | { t: "several"; v: string }
  | { t: "reject" }
  | { t: "accept" };

const intent: fc.Arbitrary<Intent> = fc.oneof(
  fc.record({ t: fc.constant("set" as const), field: fc.constantFrom("name" as const, "description" as const, "nickname" as const), v: fc.string({ maxLength: 10 }) }),
  fc.record({ t: fc.constant("removeField" as const), field: fc.constantFrom("nickname" as const, "description" as const) }),
  fc.record({ t: fc.constant("pushTag" as const), v: fc.string({ maxLength: 6 }) }),
  fc.record({ t: fc.constant("insertTag" as const), at: fc.nat(5), v: fc.string({ maxLength: 6 }) }),
  fc.record({ t: fc.constant("removeTag" as const), at: fc.nat(5) }),
  fc.record({ t: fc.constant("setExt" as const), k: fc.constantFrom("a" as const, "b" as const, "c" as const), v: value }),
  fc.record({ t: fc.constant("removeExt" as const), k: fc.constantFrom("a" as const, "b" as const, "c" as const) }),
  fc.record({ t: fc.constant("several" as const), v: fc.string({ maxLength: 6 }) }),
  fc.constant({ t: "reject" as const }),
  fc.constant({ t: "accept" as const }),
);

const tagsOf = (card: JsonObject): Json[] => (getAt(card, "/data/tags") as Json[] | undefined) ?? [];

/** Perform one intent; returns false when it didn't apply (nothing to undo). */
async function perform(ws: Workspace, id: string, i: Intent): Promise<boolean> {
  const record = (await ws.card(id))!;
  const card = record.card;
  const ops: PatchOp[] = [];
  switch (i.t) {
    case "set":
      ops.push({ op: "add", path: pointer("data", i.field), value: i.v });
      break;
    case "removeField":
      ops.push({ op: "remove", path: pointer("data", i.field) });
      break;
    case "pushTag":
      ops.push({ op: "add", path: pointer("data", "tags", "-"), value: i.v });
      break;
    case "insertTag":
      ops.push({ op: "add", path: pointer("data", "tags", Math.min(i.at, tagsOf(card).length)), value: i.v });
      break;
    case "removeTag":
      if (!tagsOf(card).length) return false;
      ops.push({ op: "remove", path: pointer("data", "tags", i.at % tagsOf(card).length) });
      break;
    case "setExt":
      ops.push({ op: "add", path: pointer("data", "extensions", i.k), value: i.v });
      break;
    case "removeExt":
      ops.push({ op: "remove", path: pointer("data", "extensions", i.k) });
      break;
    case "several":
      ops.push(
        { op: "add", path: pointer("data", "tags", 0), value: i.v },
        { op: "add", path: pointer("data", "extensions", "a"), value: { nested: [i.v] } },
        { op: "replace", path: pointer("data", "extensions", "a", "nested", 0), value: `${i.v}!` },
        { op: "remove", path: pointer("data", "tags", 0) },
      );
      break;
    case "reject":
    case "accept":
      if (!record.upgrade?.pending.includes(RATING)) return false;
      await (i.t === "reject" ? ws.reject(id, RATING) : ws.accept(id, RATING));
      return true;
  }
  await ws.edit(id, ops, i.t);
  return true;
}

test("undoing every edit returns the imported card and sidecar; redoing them returns the edited one", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(intent, { minLength: 1, maxLength: 25 }), async (intents) => {
      const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => "c" });
      await ws.importFiles([jsonFile("k.json", v3Card())]);
      const imported = structuredClone(await ws.card("c"));
      let done = 0;
      for (const i of intents) if (await perform(ws, "c", i)) done++;
      const edited = structuredClone(await ws.card("c"));
      for (let k = 0; k < done; k++) expect(await ws.undo("c")).toBe(true);
      expect(await ws.undo("c")).toBe(false);
      const back = (await ws.card("c"))!;
      expect(back.card).toEqual(imported!.card);
      expect(back.upgrade).toEqual(imported!.upgrade);
      for (let k = 0; k < done; k++) expect(await ws.redo("c")).toBe(true);
      const again = (await ws.card("c"))!;
      expect(again.card).toEqual(edited!.card);
      expect(again.upgrade).toEqual(edited!.upgrade);
    }),
    { numRuns: 60 },
  );
});

test("backup → restore is byte-identical for originals and deep-equal for cards, sidecars and binaries", async () => {
  const cardSpec = fc.record({
    name: fc.string({ minLength: 1, maxLength: 12 }),
    description: fc.string({ maxLength: 30 }),
    png: fc.boolean(),
    fileName: fc.constantFrom("a.json", "b.png", "with space.json", "ünï.png", "x"),
    edits: fc.array(fc.string({ maxLength: 8 }), { maxLength: 3 }),
    decide: fc.constantFrom("none" as const, "accept" as const, "reject" as const, "finish" as const),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(cardSpec, { minLength: 1, maxLength: 4 }), async (specs) => {
      let n = 0;
      const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
      for (const s of specs) {
        const data = { name: s.name, description: s.description };
        const bytes = s.png ? pngWithAsset(data) : jsonFile("x", v3Card(data)).bytes;
        const { imported } = await ws.importFiles([{ name: s.fileName, bytes }]);
        const id = imported[0];
        if (!id) continue; // the same card twice is a duplicate
        for (const e of s.edits) await ws.edit(id, [{ op: "add", path: "/data/creator_notes", value: e }], "Notes");
        if (s.decide !== "none") await (s.decide === "reject" ? ws.reject(id, RATING) : ws.accept(id, RATING));
        if (s.decide === "finish") await ws.finishReview(id);
      }
      // Restore recomputes each list row; the autosave makes this side's rows current too.
      await ws.flush();
      const { bytes } = await ws.backup();
      const other = await Workspace.open({ store: new MemoryStore() });
      const result = await other.restore(bytes, async () => "replace");
      const ids = (await ws.summaries()).map((s) => s.id);
      expect(result.imported.sort()).toEqual([...ids].sort());
      expect(result.failed).toEqual([]);
      for (const id of ids) {
        const a = (await ws.original(id))!;
        const b = (await other.original(id))!;
        expect(b.bytes.length).toBe(a.bytes.length);
        expect(b.bytes.every((x, i) => x === a.bytes[i])).toBe(true);
        expect(b).toEqual(a);
        expect(await other.card(id)).toEqual(await ws.card(id));
        expect(await other.binaries(id)).toEqual(await ws.binaries(id));
      }
    }),
    { numRuns: 25 },
  );
});
