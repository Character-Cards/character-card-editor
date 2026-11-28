// Phase 18 Task 2: seeded V1 and V2 cards with values of every kind in the places the reference's V3 schema pass
// (character-card-specs v3.ts, v3SchemaPass) and toV4 look at, for comparing ccedit with the reference on cards no
// fixture holds. Deterministic: the same seed gives the same cards.
import type { Json, JsonObject } from "../../src/json.ts";

/** mulberry32: a small seeded generator of numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEXTS = ["name", "description", "personality", "scenario", "first_mes", "mes_example", "creator_notes",
  "system_prompt", "post_history_instructions", "creator", "character_version"];

export function cardGenerator(seed: number) {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const chance = (p: number) => r() < p;
  const scalar = (): Json => pick<Json>(["", "x", "en", "main", 0, 1.5, true, false, null, [], {}, ["a"], { a: 1 }]);
  const str = (): Json => (chance(0.8) ? pick(["", "a", "text"]) : scalar());
  const list = (strings: boolean): Json => {
    if (!chance(0.85)) return scalar();
    const n = Math.floor(r() * 4);
    return Array.from({ length: n }, () => (strings && chance(0.7) ? pick(["a", "b", ""]) : scalar()));
  };
  const maybe = (o: JsonObject, k: string, make: () => Json, p = 0.5) => {
    if (chance(p)) o[k] = make();
  };
  const asset = (): Json => {
    if (chance(0.15)) return scalar();
    const a: JsonObject = {};
    maybe(a, "type", () => (chance(0.8) ? pick(["icon", "icon", "background", "emotion", "x-risu-asset", ""]) : scalar()), 0.95);
    maybe(a, "uri", () => (chance(0.85) ? pick(["ccdefault:", "embeded://a.png", "https://x/y.png"]) : scalar()), 0.95);
    maybe(a, "name", () => (chance(0.85) ? pick(["main", "main", "main2", "other", ""]) : scalar()), 0.95);
    maybe(a, "ext", () => (chance(0.8) ? pick(["png", "jpg", "PNG", "a.b", ""]) : scalar()), 0.95);
    maybe(a, "alt", () => str(), 0.2);
    return a;
  };
  const entry = (): Json => {
    if (chance(0.1)) return scalar();
    const e: JsonObject = {};
    maybe(e, "keys", () => list(true), 0.8);
    maybe(e, "content", str, 0.8);
    maybe(e, "extensions", () => (chance(0.85) ? {} : scalar()), 0.7);
    maybe(e, "enabled", () => (chance(0.8) ? chance(0.5) : scalar()), 0.6);
    maybe(e, "insertion_order", () => (chance(0.8) ? Math.floor(r() * 5) : scalar()), 0.6);
    maybe(e, "use_regex", () => (chance(0.8) ? chance(0.5) : scalar()), 0.5);
    for (const k of ["case_sensitive", "selective", "constant"]) maybe(e, k, () => (chance(0.7) ? chance(0.5) : scalar()), 0.2);
    for (const k of ["name", "comment"]) maybe(e, k, str, 0.2);
    maybe(e, "priority", () => (chance(0.7) ? 3 : scalar()), 0.2);
    maybe(e, "id", () => (chance(0.7) ? pick<Json>([1, 2, "a", ""]) : scalar()), 0.4);
    maybe(e, "position", () => (chance(0.7) ? pick(["before_char", "after_char", "top"]) : scalar()), 0.2);
    maybe(e, "secondary_keys", () => (chance(0.7) ? list(true) : scalar()), 0.3);
    return e;
  };
  const book = (): Json => {
    if (chance(0.1)) return scalar();
    const b: JsonObject = {};
    maybe(b, "extensions", () => (chance(0.85) ? {} : scalar()), 0.6);
    maybe(b, "entries", () => (chance(0.9) ? Array.from({ length: Math.floor(r() * 4) }, entry) : scalar()), 0.8);
    for (const k of ["name", "description"]) maybe(b, k, str, 0.3);
    for (const k of ["scan_depth", "token_budget"]) maybe(b, k, () => (chance(0.7) ? 5 : scalar()), 0.2);
    maybe(b, "recursive_scanning", () => (chance(0.7) ? true : scalar()), 0.2);
    return b;
  };
  const notes = (): Json => {
    if (chance(0.15)) return scalar();
    const o: JsonObject = {};
    for (const k of ["fr", "de", "french", "EN", "x1"]) maybe(o, k, () => (chance(0.7) ? pick(["Notes.", ""]) : scalar()), 0.4);
    return o;
  };
  const data = (): JsonObject => {
    const d: JsonObject = {};
    for (const k of TEXTS) maybe(d, k, str, 0.85);
    maybe(d, "extensions", () => {
      if (!chance(0.85)) return scalar();
      const ext: JsonObject = {};
      maybe(ext, "asset_info", () => Array.from({ length: Math.floor(r() * 3) }, () => (chance(0.9)
        ? { type: pick(["icon", "background", "emotion"]), name: pick(["main", "other", "main2"]), variant_of: pick<Json>(["main", "main2", "other", 3]),
          ...(chance(0.4) ? { lang: pick<Json>(["en", "not a tag", "en_US", 5, `en${"-a".repeat(127)}`]) } : {}) }
        : scalar())), 0.3);
      maybe(ext, "localizations", () => (chance(0.8)
        ? { language: pick<Json>(["en", "en-US", "bad tag", 3]), locales: chance(0.8) ? { fr: { name: "x" }, "bad key": { name: "y" } } : scalar() }
        : scalar()), 0.15);
      return ext;
    }, 0.85);
    for (const k of ["alternate_greetings", "tags", "group_only_greetings"]) maybe(d, k, () => list(true), 0.8);
    maybe(d, "nickname", str, 0.2);
    maybe(d, "creator_notes_multilingual", notes, 0.3);
    maybe(d, "source", () => list(true), 0.2);
    for (const k of ["creation_date", "modification_date"]) maybe(d, k, () => (chance(0.6) ? 1700000000 : scalar()), 0.2);
    maybe(d, "assets", () => (chance(0.9) ? Array.from({ length: Math.floor(r() * 5) }, asset) : scalar()), 0.5);
    maybe(d, "character_book", book, 0.6);
    maybe(d, "localizations", () => (chance(0.5) ? { de: { name: "z" } } : scalar()), 0.1);
    return d;
  };
  /** A V2 card, a V1 card with data, a V1 card, or (for toV4) a V3 or 3.1 card. */
  return (): JsonObject => {
    const kind = r();
    if (kind < 0.1) return { spec: "chara_card_v3", spec_version: chance(0.5) ? "3.1" : "3.0", data: data() };
    if (kind < 0.6) return { spec: "chara_card_v2", spec_version: "2.0", data: data() };
    if (kind < 0.85) {
      const d = data();
      // A V1 file with data has a top-level name (the reference's versionOf reads "name" as the V1 mark).
      const top: JsonObject = { name: chance(0.8) ? (d.name ?? "") : scalar(), data: d };
      if (chance(0.5)) top.description = chance(0.7) ? (d.description ?? "") : scalar();
      return top;
    }
    const v1: JsonObject = {};
    for (const k of ["name", "description", "personality", "scenario", "first_mes", "mes_example"]) maybe(v1, k, str, 0.85);
    if (!Object.hasOwn(v1, "name")) v1.name = "n";
    return v1;
  };
}
