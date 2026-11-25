// Cross-check against the character-card-specs reference library (phase 11 §2): every input and aspect gives what the
// reference gives, except the differences listed in cross-check-known.ts. The list is strict both ways: an unlisted
// difference fails, and so does a listed one that no longer differs.
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, liftJson, unpack, unpackItems, validate, writeV4, type Json, type PayloadLocation } from "../src/index.ts";
import { accepts, apps, detect, read, toV4 } from "./helpers/reference.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { ASPECTS, KNOWN, type Aspect, type Known } from "./cross-check-known.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const decoder = new TextDecoder("utf-8"); // replaces invalid UTF-8 and removes one byte order mark

function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).sort().flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
  });
}
const NOT_INPUT = /(^|\/)(README\.md|LICENSE|SOURCE\.md|options\.json|expected\.json|losses\.json)$|\.expect\.json$/;

/** The inputs (phase 11 §2): the vendored spec fixtures, the spec's World Info and Agnai cases, and ccedit's own. */
const INPUTS: string[] = [
  ...walk("fixtures/spec/convert").filter((f) => f.endsWith("/input.json")),
  ...walk("fixtures/spec/valid"),
  ...walk("fixtures/spec/invalid"),
  ...readdirSync(join(ROOT, "fixtures/spec/containers")).sort().map((f) => `fixtures/spec/containers/${f}`).filter((f) => statSync(join(ROOT, f)).isFile()),
  ...walk("fixtures/spec/apps/st-world-info").filter((f) => f.endsWith("/input.json")),
  ...walk("fixtures/spec/apps/agnai").filter((f) => f.endsWith("/input.json")),
  ...walk("fixtures/golden/inputs"),
  ...walk("fixtures/apps"),
  ...walk("fixtures/world-info"),
].filter((f) => !NOT_INPUT.test(f));

/** f's value, or `refused` (`{ refused: true }` by default) when it throws. */
const attempt = (f: () => Json, refused: Json = { refused: true }): Json => {
  try {
    return f();
  } catch {
    return refused;
  }
};

/** A payload location's last part, the reference's `source`: "json", the chunk keyword or the CHARX file name. */
function sourceOf(location: PayloadLocation): string {
  switch (location.kind) {
    case "json-file": return "json";
    case "png-chunk": return location.keyword;
    case "charx-file": return location.path;
    case "risum": return location.path ?? "risum";
    case "voxpkg-file": return location.path;
  }
}

interface Pair { input: string; aspect: Aspect; ccedit: Json; reference: Json }
const pairs: Pair[] = [];
const add = (input: string, aspect: Aspect, ccedit: () => Json, reference: () => Json) =>
  pairs.push({ input, aspect, ccedit: attempt(ccedit), reference: attempt(reference) });

const clean = (v: unknown): Json => withoutOwn(v as Json);

for (const input of INPUTS) {
  const bytes = new Uint8Array(readFileSync(join(ROOT, input)));
  const name = basename(input);
  let parsed: unknown;
  if (name.endsWith(".json")) {
    try { parsed = JSON.parse(decoder.decode(bytes)); } catch { parsed = undefined; }
  }

  // read: both find a card or neither; the same source and the same card (as the file holds it, before lifting). A
  // file ccedit refuses (ReadError) is one with no card.
  add(input, "read", () => attempt(() => {
    const items = unpackItems(bytes);
    if (items.length !== 1) return { items: items.length };
    const lifted = liftFile(bytes, name, { extras: false });
    if (lifted.kind !== "card") return { card: null };
    const chosen = items[0]!.chosen;
    return { source: sourceOf(chosen.location), card: chosen.json as Json };
  }, { card: null }), () => {
    const r = read(bytes);
    return r.card === null ? { card: null } : { source: r.source, card: r.card as Json };
  });

  const app = /(^|\/)(st-world-info|world-info)\//.test(input) ? "st-world-info" : /\/agnai\//.test(input) ? "agnai" : null;
  if (app !== null) {
    // apps: ccedit's lift of the application's file against the reference's app reader, then toV4.
    const optionsPath = join(ROOT, input.replace(/input\.json$/, "options.json"));
    let options: { name?: unknown } | undefined;
    try { options = JSON.parse(readFileSync(optionsPath, "utf8")) as { name?: unknown }; } catch { options = undefined; }
    const ownFixture = !input.startsWith("fixtures/spec/");
    const fileName = ownFixture ? name : typeof options?.name === "string" ? `${options.name}.json` : undefined;
    const refName = ownFixture ? { name: name.replace(/\.json$/, "") } : options;
    // ccedit opens the file's bytes as liftFile does (unpack: byte order mark, UTF-8, the depth limit), and names a
    // book from `fileName` only when the case gives a name.
    add(input, "apps", () => clean(liftJson(unpack(bytes).chosen.json, { extras: false, ...(fileName === undefined ? {} : { fileName }) }).doc), () => {
      const r = app === "agnai" ? apps.readAgnai(bytes) : apps.readWorldInfo(bytes, refName as { name?: string });
      if (r.error !== undefined) return { refused: true };
      const v4 = toV4(r.card);
      return v4.error !== undefined ? { refused: true } : (v4.card as Json);
    });
    continue;
  }

  if (typeof parsed !== "object" || parsed === null) continue;
  const version = detect(parsed).cards[0]?.version ?? null;
  if (version === null) continue;

  // convert and losses: the spec's base path against toV4.
  add(input, "convert", () => clean(liftJson(parsed, { extras: false }).doc), () => {
    const r = toV4(parsed);
    return r.error !== undefined ? { refused: true } : (r.card as Json);
  });
  add(input, "losses", () => liftJson(parsed, { extras: false }).report.specLosses as unknown as Json, () => {
    const r = toV4(parsed);
    return r.error !== undefined ? { refused: true } : (r.losses as unknown as Json);
  });

  // validity: a V4 document has a schema error in ccedit exactly when the reference does not accept it.
  if (version === "v4" || version === "lorebook_v4") {
    const kind = version === "v4" ? "card" : "lorebook";
    add(input, "validity", () => ({ rejects: validate(parsed, kind).some((d) => d.rule === "schema" && d.severity === "error") }),
      () => ({ rejects: !accepts(parsed) }));
  }

  // write: each converted V4 card written as JSON, PNG and CHARX reads back in the reference as the card written;
  // a PNG has at most one chunk of each keyword.
  let lifted: ReturnType<typeof liftJson> | undefined;
  try { lifted = liftJson(parsed, { extras: false }); } catch { lifted = undefined; }
  if (lifted?.kind === "card") {
    const doc = lifted.doc;
    const written = (format: "json" | "png" | "charx") => writeV4(doc, { assets: {} }, format);
    add(input, "write", () => {
      const out: { [k: string]: Json } = {};
      for (const format of ["json", "png", "charx"] as const) out[format] = attempt(() => ({ card: clean(written(format).doc), repeatedChunks: [] }));
      return out;
    }, () => {
      const out: { [k: string]: Json } = {};
      for (const format of ["json", "png", "charx"] as const) {
        out[format] = attempt(() => {
          const bytesOut = written(format).bytes;
          const r = read(bytesOut);
          const keywords = format === "png" ? detect(bytesOut).cards.map((c) => c.source) : [];
          const repeated = [...new Set(keywords.filter((k, i) => keywords.indexOf(k) !== i))];
          return { card: r.card === null ? null : clean(r.card), repeatedChunks: repeated };
        });
      }
      return out;
    });
  }
}

/** The first place two JSON values differ (`toStrictEqual` semantics on JSON: key order does not matter). */
function firstDiff(a: unknown, b: unknown, at = ""): { pointer: string; ccedit: unknown; reference: unknown } | null {
  if (Object.is(a, b)) return null;
  const here = { pointer: at === "" ? "(root)" : at, ccedit: a, reference: b };
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return here;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return { pointer: `${at}/${i}`, ccedit: a[i], reference: b[i] };
      const d = firstDiff(a[i], b[i], `${at}/${i}`);
      if (d) return d;
    }
    return null;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(ao), ...Object.keys(bo)])].sort();
  for (const k of keys) {
    const p = `${at}/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`;
    if (!Object.hasOwn(ao, k) || !Object.hasOwn(bo, k)) return { pointer: p, ccedit: Object.hasOwn(ao, k) ? ao[k] : "(absent)", reference: Object.hasOwn(bo, k) ? bo[k] : "(absent)" };
    const d = firstDiff(ao[k], bo[k], p);
    if (d) return d;
  }
  return null;
}

const glob = (pattern: string): RegExp =>
  new RegExp(`^${pattern.split(/(\*\*|\*)/).map((s) => (s === "**" ? ".*" : s === "*" ? "[^/]*" : s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
const matchers = KNOWN.map((k) => ({ known: k, re: glob(k.input) }));
const knownFor = (p: Pair): Known | undefined => matchers.find((m) => m.known.aspect === p.aspect && m.re.test(p.input))?.known;
const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 300 ? `${s.slice(0, 300)}…` : s;
};

describe("cross-check against the character-card-specs reference library", () => {
  test("every aspect is checked on some input", () => {
    for (const aspect of ASPECTS) expect(pairs.some((p) => p.aspect === aspect), aspect).toBe(true);
  });
  test.each(pairs.map((p) => [`${p.input} [${p.aspect}]`, p] as const))("%s", (_, p) => {
    const diff = firstDiff(p.ccedit, p.reference);
    const known = knownFor(p);
    if (known && !diff) throw new Error(`${p.input} [${p.aspect}] is listed as a known difference (${known.row}: ${known.reason}) but no longer differs; remove the entry`);
    if (diff && !known) {
      throw new Error(`${p.input} [${p.aspect}] differs from the reference at ${diff.pointer}: ccedit ${show(diff.ccedit)}, reference ${show(diff.reference)}`);
    }
  });
  test("every known difference names an input and aspect that exist", () => {
    const unmatched = matchers.filter((m) => !pairs.some((p) => p.aspect === m.known.aspect && m.re.test(p.input))).map((m) => `${m.known.input} [${m.known.aspect}]`);
    expect(unmatched).toStrictEqual([]);
  });
  test("every known difference has a row and a reason", () => {
    for (const k of KNOWN) expect(k.row !== "" && k.reason !== "", `${k.input} [${k.aspect}]`).toBe(true);
  });
});
