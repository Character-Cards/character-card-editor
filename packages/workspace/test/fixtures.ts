import { zlibSync } from "fflate";
import { textChunk, writeChunks, type ItemRef, type JsonObject, type PngChunk } from "@ccedit/core";
import type { CardId, CardRecord, OriginalRecord, StoredCard } from "../src/types.ts";

const encoder = new TextEncoder();
const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** A valid 1×1 RGBA PNG with `extra` chunks before IEND. */
export function makePng(extra: PngChunk[] = []): Uint8Array {
  const ihdr = new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]);
  return writeChunks([
    { type: "IHDR", data: ihdr },
    { type: "IDAT", data: zlibSync(new Uint8Array([0, 255, 0, 0, 255])) },
    ...extra,
    { type: "IEND", data: new Uint8Array() },
  ]);
}

/** A tEXt card chunk: `json` as base64 UTF-8. */
export const cardChunk = (keyword: string, json: unknown): PngChunk => textChunk(keyword, encoder.encode(JSON.stringify(json)).toBase64());

export const jsonFile = (name: string, json: unknown): { name: string; bytes: Uint8Array } => ({ name, bytes: encoder.encode(JSON.stringify(json)) });

/** A V3 card; the "nsfw" tag makes the lift add one judgement (tags-rating at /data/rating). */
export const v3Card = (data: JsonObject = {}): JsonObject => ({
  spec: "chara_card_v3",
  spec_version: "3.0",
  data: { name: "Kaylee", description: "A mechanic.", first_mes: "Hi.", tags: ["nsfw"], creator: "sam", ...data },
});

export const v3Lorebook = (): JsonObject => ({
  spec: "lorebook_v3",
  data: { name: "World", entries: [{ keys: ["ship"], content: "Serenity.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} },
});

/** A StoredCard built by hand, for store tests (no lift involved). */
export function storedCard(id: CardId, opts: { sha256?: string; name?: string; image?: boolean; assets?: ReadonlyMap<string, Uint8Array>; item?: ItemRef } = {}): StoredCard {
  const name = opts.name ?? `Card ${id}`;
  const record: CardRecord = {
    id,
    kind: "card",
    card: { spec: "chara_card_v4", spec_version: "4.0", data: { name } },
    summary: { id, kind: "card", name, creator: "", form: "v3", pending: 0, errors: 0, updatedAt: "2026-11-22T00:00:00.000Z", hasImage: opts.image ?? false },
  };
  const original: OriginalRecord = {
    fileName: `${id}.json`,
    sha256: opts.sha256 ?? `sha-${id}`,
    bytes: new Uint8Array([1, 2, 3, 250]),
    container: "json",
    form: "v3",
    specVersion: [3, 0],
    payloads: [{ location: "json-file", chosen: true, readable: true }],
    converter: "0.1.0",
    importedAt: "2026-11-22T00:00:00.000Z",
    ...(opts.item ? { item: opts.item } : {}),
  };
  return {
    record,
    original,
    binaries: { ...(opts.image ? { image: new Uint8Array([137, 80, 78, 71]) } : {}), assets: opts.assets ?? new Map() },
  };
}

/** A V2 card whose two lorebook entries carry SillyTavern positions: two judgements of one step, plus tags-rating. */
export const stCard = (): JsonObject => ({
  spec: "chara_card_v2",
  spec_version: "2.0",
  data: {
    name: "ST",
    tags: ["nsfw"],
    character_book: { entries: [{ keys: ["a"], content: "one", extensions: { position: 1 } }, { keys: ["b"], content: "two", extensions: { position: 1 } }] },
  },
});
/** A PNG card with one legacy asset chunk: binaries get the picture and "embeded://assets/emotion/images/smile.png". */
export const pngWithAsset = (data: JsonObject = {}): Uint8Array =>
  makePng([
    cardChunk("ccv3", v3Card({ assets: [{ type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" }], ...data })),
    textChunk("chara-ext-asset_:smile.png", btoa("PIX")),
  ]);
