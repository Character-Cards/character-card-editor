// Cross-check against the character-card-specs reference library (phase 11 §2): every input and aspect gives what the
// reference gives, except the differences listed in cross-check-known.ts. The list is strict both ways: an unlisted
// difference fails, and so does a listed one that no longer differs.
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, liftJson, readsDirectly, unpack, unpackItems, v4AsV3, validate, writeCard, writeV4, type Json, type JsonObject, type PayloadLocation } from "../src/index.ts";
import { accepts, apps, detect, exportV3, read, toV4, writeCharxWithV3, writePngWithV3 } from "./helpers/reference.ts";
import { assetBytes, observeWrite } from "./helpers/export-files.ts";
import { makePng } from "./helpers/png.ts";
import { withoutOwn } from "./helpers/without-own.ts";
import { firstDiff } from "./helpers/first-diff.ts";
import { ASPECTS, KNOWN, type Aspect, type Known } from "./cross-check-known.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PICTURE = makePng();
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

/** A side's value when it refuses: ccedit throws (ReadError, WriteError), the reference returns `{ error }`. */
const REFUSED: Json = { refused: true };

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

/**
 * Whether a fixture's expectation is a refusal: an invalid card or book, a container that `reads: null`, or an app
 * case whose expected.json is `{ "error": ... }`.
 */
function expectsRefusal(input: string): boolean {
  if (input.startsWith("fixtures/spec/invalid/")) return true;
  const container = /^fixtures\/spec\/containers\/([^/]+?)\.[^./]+$/.exec(input);
  if (container) {
    try {
      return (JSON.parse(readFileSync(join(ROOT, `fixtures/spec/containers/${container[1]}.expect.json`), "utf8")) as { reads?: unknown }).reads === null;
    } catch {
      return false;
    }
  }
  if (input.startsWith("fixtures/spec/apps/") && input.endsWith("/input.json")) {
    try {
      const expected = JSON.parse(readFileSync(join(ROOT, input.replace(/input\.json$/, "expected.json")), "utf8")) as Record<string, unknown>;
      return Object.hasOwn(expected, "error");
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * One input and aspect. `bothRefused`: ccedit threw and the reference refused too (for `read`, found no card). Both
 * refusing counts as agreeing only when `refusalExpected`: the reference's refusal is its `{ error }` result, or the
 * fixture expects a refusal. A throw from ccedit's writeV4 is never expected.
 */
interface Pair { input: string; aspect: Aspect; ccedit: Json; reference: Json; bothRefused: boolean; refusalExpected: boolean }
const pairs: Pair[] = [];
/** `cceditRefused` is ccedit's value when it throws ({ card: null } for read, so a refusal reads as no card). */
function add(input: string, aspect: Aspect, ccedit: () => Json, reference: () => Json, cceditRefused: Json = REFUSED): void {
  let c: Json;
  let cRefused = false;
  try { c = ccedit(); } catch { c = cceditRefused; cRefused = true; }
  let r: Json;
  try { r = reference(); } catch { r = { threw: true }; }
  // For read, the reference refuses by finding no card; elsewhere by its `{ error }` result (mapped to REFUSED).
  const rRefused = aspect === "read" ? isCard(r) === false : firstDiff(r, REFUSED) === null;
  const refusalExpected = aspect === "write" ? false : aspect === "read" ? expectsRefusal(input) : rRefused || expectsRefusal(input);
  pairs.push({ input, aspect, ccedit: c, reference: r, bothRefused: cRefused && rRefused, refusalExpected });
}
const isCard = (v: Json): boolean => !(typeof v === "object" && v !== null && !Array.isArray(v) && v.card === null);

const clean = (v: unknown): Json => withoutOwn(v as Json);
/** The `embeded://` paths of a V4 card's assets, each once, in order: the files the export aspect's CHARX gets. */
function embeddedPaths(doc: JsonObject): string[] {
  const data = doc.data;
  const assets = typeof data === "object" && data !== null && !Array.isArray(data) && Array.isArray(data.assets) ? data.assets : [];
  return [...new Set(assets.flatMap((a) => {
    const uri = typeof a === "object" && a !== null && !Array.isArray(a) ? a.uri : undefined;
    return typeof uri === "string" && uri.startsWith("embeded://") ? [uri.slice("embeded://".length)] : [];
  }))];
}
/** A write's observed value with a refusal (ccedit's WriteError, the reference's CardError) as REFUSED. */
const refusedAs = (v: Json): Json => (typeof v === "object" && v !== null && !Array.isArray(v) && Object.hasOwn(v, "error") ? REFUSED : v);

/** ccedit's info change for a chosen payload whose invalid UTF-8 was replaced (packages/CHOICES.md, "Warnings"). */
const isUtf8Info = (c: { kind: string; message: string }): boolean => c.kind === "info" && c.message.includes("not valid UTF-8");
/** ccedit's note for a PNG whose empty end chunk has a wrong checksum (CHOICES "PNG, damage"). */
const isEndCrcInfo = (c: { kind: string; message: string }): boolean => c.kind === "info" && c.message.includes("end chunk (IEND) has a wrong checksum");
/** The reference's warnings, one per CHOICES "Warnings" kind. */
const REF_UTF8 = "invalid UTF-8 replaced";
const REF_END_CRC = "PNG end chunk has a wrong checksum";

/** The read aspect, ccedit's side. `lift` is liftFile, or a stand-in in the test that shows the comparison can fail. */
function cceditRead(bytes: Uint8Array, name: string, lift: typeof liftFile = liftFile): Json {
  const items = unpackItems(bytes);
  if (items.length !== 1) return { items: items.length };
  const lifted = lift(bytes, name, { extras: false });
  if (lifted.kind !== "card") return { card: null };
  const chosen = items[0]!.chosen;
  return { source: sourceOf(chosen.location), card: chosen.json as Json, utf8Replaced: lifted.report.changes.some(isUtf8Info),
    endCrcWrong: lifted.report.changes.some(isEndCrcInfo) };
}

/** The read aspect, the reference's side: its `warnings` (present only with a card) are the invalid-UTF-8 ones and
 * the wrong end-chunk checksum; each is compared on its own. */
function referenceRead(bytes: Uint8Array): Json {
  const r = read(bytes);
  return r.card === null ? { card: null } : { source: r.source, card: r.card as Json, utf8Replaced: (r.warnings ?? []).some((w) => w.startsWith(REF_UTF8)),
    endCrcWrong: (r.warnings ?? []).includes(REF_END_CRC) };
}

for (const input of INPUTS) {
  const bytes = new Uint8Array(readFileSync(join(ROOT, input)));
  const name = basename(input);
  let parsed: unknown;
  if (name.endsWith(".json")) {
    try { parsed = JSON.parse(decoder.decode(bytes)); } catch { parsed = undefined; }
  }

  // read: both find a card or neither; the same source and the same card (as the file holds it, before lifting); and
  // ccedit's invalid-UTF-8 info change exactly when the reference's read warns. A file ccedit refuses (ReadError) is
  // one with no card.
  add(input, "read", () => cceditRead(bytes, name), () => referenceRead(bytes), { card: null });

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
    // book from `fileName` only when the case gives a name. A file ccedit reads as a card or lorebook of the spec's own
    // (a core form) is one no importer of an application took: ccedit refuses it as an application's file, as the
    // reference's detectApp hands such a file to the core.
    add(input, "apps", () => {
      const lifted = liftJson(unpack(bytes).chosen.json, { extras: false, ...(fileName === undefined ? {} : { fileName }) });
      return readsDirectly(lifted.report.form) ? REFUSED : clean(lifted.doc);
    }, () => {
      const r = app === "agnai" ? apps.readAgnai(bytes) : apps.readWorldInfo(bytes, refName as { name?: string });
      if (r.error !== undefined) return REFUSED;
      const v4 = toV4(r.card);
      return v4.error !== undefined ? REFUSED : (v4.card as Json);
    });
    continue;
  }

  if (typeof parsed !== "object" || parsed === null) continue;
  const version = detect(parsed).cards[0]?.version ?? null;
  if (version === null) continue;

  // convert and losses: the spec's base path against toV4.
  add(input, "convert", () => clean(liftJson(parsed, { extras: false }).doc), () => {
    const r = toV4(parsed);
    return r.error !== undefined ? REFUSED : (r.card as Json);
  });
  add(input, "losses", () => liftJson(parsed, { extras: false }).report.specLosses as unknown as Json, () => {
    const r = toV4(parsed);
    return r.error !== undefined ? REFUSED : (r.losses as unknown as Json);
  });

  // validity: a V4 document has a schema error in ccedit exactly when the reference does not accept it.
  if (version === "v4" || version === "lorebook_v4") {
    const kind = version === "v4" ? "card" : "lorebook";
    add(input, "validity", () => ({ rejects: validate(parsed, kind).some((d) => d.rule === "schema" && d.severity === "error") }),
      () => ({ rejects: !accepts(parsed) }));
  }

  // write: each converted V4 card written as JSON, PNG and CHARX reads back in the reference as the card written;
  // a PNG has at most one chunk of each keyword. A throw from writeV4 refuses the pair on both sides, which is never
  // expected, so it is a difference.
  let lifted: ReturnType<typeof liftJson> | undefined;
  try { lifted = liftJson(parsed, { extras: false }); } catch { lifted = undefined; }
  if (lifted?.kind === "card") {
    const doc = lifted.doc;
    // PNG output needs a picture: a plain one, with no chunks of its own.
    const written = (format: "json" | "png" | "charx") => writeV4(doc, { assets: new Map(), image: PICTURE }, format);
    add(input, "write", () => {
      const out: { [k: string]: Json } = {};
      for (const format of ["json", "png", "charx"] as const) out[format] = { card: clean(written(format).doc), repeatedChunks: [] };
      return out;
    }, () => {
      const out: { [k: string]: Json } = {};
      for (const format of ["json", "png", "charx"] as const) {
        let bytesOut: Uint8Array;
        try { bytesOut = written(format).bytes; } catch { return REFUSED; }
        const r = read(bytesOut);
        const keywords = format === "png" ? detect(bytesOut).cards.map((c) => c.source) : [];
        const repeated = [...new Set(keywords.filter((k, i) => keywords.indexOf(k) !== i))];
        out[format] = { card: r.card === null ? null : clean(r.card), repeatedChunks: repeated };
      }
      return out;
    });

    // export: ccedit's V3 export (extras off) against the reference's exportV3, the card and the loss report; and its
    // PNG and CHARX with both cards (writeCard, target v4+v31) against writePngWithV3 and writeCharxWithV3, as the
    // reference's reader finds them (helpers/export-files.ts). The PNG's picture is the plain one; the CHARX gets a
    // file for each `embeded://` asset. A write either side refuses is REFUSED.
    const paths = embeddedPaths(doc);
    const files = new Map(paths.map((path) => [`embeded://${path}`, assetBytes(path)]));
    add(input, "export", () => {
      let card: Json = REFUSED;
      let losses: Json = REFUSED;
      try {
        const r = v4AsV3(doc, "card", { extras: false });
        card = clean(r.doc);
        losses = r.specLosses as unknown as Json;
      } catch { /* refused: REFUSED on both */ }
      return {
        card, losses,
        png: refusedAs(observeWrite("png", () => writeCard(doc, { assets: new Map(), image: PICTURE }, "png", { target: "v4+v31", extras: false }).bytes)),
        charx: refusedAs(observeWrite("charx", () => writeCard(doc, { assets: files }, "charx", { target: "v4+v31", extras: false }).bytes)),
      };
    }, () => {
      const r = exportV3(doc);
      return {
        card: r.error !== undefined ? REFUSED : clean(r.card),
        losses: r.error !== undefined ? REFUSED : (r.losses as unknown as Json),
        png: refusedAs(observeWrite("png", () => writePngWithV3(doc as never, PICTURE))),
        charx: refusedAs(observeWrite("charx", () => writeCharxWithV3(doc as never, paths.map((path) => ({ path, bytes: assetBytes(path) }))))),
      };
    });
  }
}

const glob = (pattern: string): RegExp =>
  new RegExp(`^${pattern.split(/(\*\*|\*)/).map((s) => (s === "**" ? ".*" : s === "*" ? "[^/]*" : s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
const matchers = KNOWN.map((k) => ({ known: k, re: glob(k.input) }));
const knownFor = (p: Pair): Known | undefined => matchers.find((m) => m.known.aspect === p.aspect && m.re.test(p.input))?.known;
const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 300 ? `${s.slice(0, 300)}…` : s;
};

/** The pointer a both-refused pair reports, in a failure and in a known entry. */
const BOTH_REFUSED = "(both refused)";
/** A read value without its invalid-UTF-8 report, which utf8Difference checks on its own. */
const withoutUtf8 = (v: Json): Json => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || !Object.hasOwn(v, "utf8Replaced")) return v;
  const { utf8Replaced: _, ...rest } = v;
  return rest;
};
function differenceOf(p: Pair): { pointer: string; ccedit: unknown; reference: unknown } | null {
  if (p.bothRefused) return p.refusalExpected ? null : { pointer: BOTH_REFUSED, ccedit: p.ccedit, reference: p.reference };
  return p.aspect === "read" ? firstDiff(withoutUtf8(p.ccedit), withoutUtf8(p.reference)) : firstDiff(p.ccedit, p.reference);
}
const utf8Of = (v: Json): boolean | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.utf8Replaced === "boolean" ? v.utf8Replaced : undefined;
/** The read aspect's invalid-UTF-8 check (packages/CHOICES.md, "Warnings"), apart from the card: when both sides
 * read a card, ccedit's info change is there exactly when the reference warns. No known entry excuses it, so a listed
 * `/card` difference can't hide a mismatch here. */
function utf8Difference(p: Pair): string | null {
  if (p.aspect !== "read") return null;
  const c = utf8Of(p.ccedit);
  const r = utf8Of(p.reference);
  if (c === undefined || r === undefined || c === r) return null;
  return `${p.input} [read] differs from the reference in its invalid-UTF-8 report: ccedit ${c}, reference ${r}`;
}
const pointersOf = (k: Known): string[] => (Array.isArray(k.pointer) ? k.pointer : [k.pointer]);
/** Why the pair fails the cross-check, or null when it passes. */
function problemOf(p: Pair): string | null {
  const utf8 = utf8Difference(p);
  if (utf8) return utf8;
  const diff = differenceOf(p);
  const known = knownFor(p);
  if (known && !diff) return `${p.input} [${p.aspect}] is listed as a known difference (${known.row}: ${known.reason}) but no longer differs; remove the entry`;
  const found = diff ? `${diff.pointer}: ccedit ${show(diff.ccedit)}, reference ${show(diff.reference)}` : "";
  if (diff && !known) return `${p.input} [${p.aspect}] differs from the reference at ${found}`;
  if (diff && known && !pointersOf(known).includes(diff.pointer)) {
    return `${p.input} [${p.aspect}] is listed (${known.row}) at ${pointersOf(known).join(", ")} but first differs at ${found}`;
  }
  return null;
}

describe("cross-check against the character-card-specs reference library", () => {
  // The test's name carries the count of pairs where both sides refused, per aspect (shown with --reporter=verbose).
  const refusals: Record<string, { both: number; unexpected: number }> = {};
  for (const p of pairs.filter((q) => q.bothRefused)) {
    const c = (refusals[p.aspect] ??= { both: 0, unexpected: 0 });
    c.both++;
    if (!p.refusalExpected) c.unexpected++;
  }
  test(`both sides refused, per aspect: ${JSON.stringify(refusals)}`, () => {
    // A refusal on both sides that the fixture doesn't expect passes only as a known entry at "(both refused)": per
    // aspect, the unexpected count is the number of pairs such an entry covers.
    for (const [aspect, c] of Object.entries(refusals)) {
      const listed = pairs.filter((p) => p.aspect === aspect && p.bothRefused && pointersOf(knownFor(p) ?? { pointer: [] } as unknown as Known).includes(BOTH_REFUSED));
      expect(c.unexpected, aspect).toBe(listed.filter((p) => !p.refusalExpected).length);
    }
  });
  test("every aspect is checked on some input", () => {
    for (const aspect of ASPECTS) expect(pairs.some((p) => p.aspect === aspect), aspect).toBe(true);
  });
  test.each(pairs.map((p) => [`${p.input} [${p.aspect}]`, p] as const))("%s", (_, p) => {
    const problem = problemOf(p);
    if (problem) throw new Error(problem);
  });
  test("the read aspect compares the wrong end-chunk checksum report on its own, and it is not vacuous", () => {
    const bytesOf = (f: string) => new Uint8Array(readFileSync(join(ROOT, f)));
    const bad = bytesOf("fixtures/spec/containers/png-iend-bad-crc.png");
    // Both sides report it, and neither mistakes it for invalid UTF-8.
    expect(cceditRead(bad, "b.png")).toMatchObject({ endCrcWrong: true, utf8Replaced: false });
    expect(referenceRead(bad)).toMatchObject({ endCrcWrong: true, utf8Replaced: false });
    const good = bytesOf("fixtures/spec/containers/png-ccv3-only.png");
    expect(cceditRead(good, "g.png")).toMatchObject({ endCrcWrong: false });
    expect(referenceRead(good)).toMatchObject({ endCrcWrong: false });
  });
  test("the read aspect compares the invalid-UTF-8 report, and that comparison can fail", () => {
    const damaged = "fixtures/spec/containers/json-invalid-utf8.json";
    const clean = "fixtures/spec/containers/json-bom-one.json";
    const bytesOf = (f: string) => new Uint8Array(readFileSync(join(ROOT, f)));
    // Both sides report the damaged file and neither the clean one, so the comparison is not vacuous.
    expect(cceditRead(bytesOf(damaged), "d.json")).toMatchObject({ utf8Replaced: true });
    expect(referenceRead(bytesOf(damaged))).toMatchObject({ utf8Replaced: true });
    expect(firstDiff(cceditRead(bytesOf(clean), "c.json"), referenceRead(bytesOf(clean)))).toBeNull();
    expect(referenceRead(bytesOf(clean))).toMatchObject({ utf8Replaced: false });
    // A ccedit that dropped the info change, or reported one for a clean file, differs at /utf8Replaced.
    const dropping: typeof liftFile = (b, n, o) => {
      const r = liftFile(b, n, o);
      return { ...r, report: { ...r.report, changes: r.report.changes.filter((c) => !isUtf8Info(c)) } };
    };
    const adding: typeof liftFile = (b, n, o) => {
      const r = liftFile(b, n, o);
      return { ...r, report: { ...r.report, changes: [...r.report.changes, { ...r.report.changes[0]!, kind: "info", message: "Some bytes were not valid UTF-8 and were replaced with U+FFFD (invalid UTF-8 replaced in json)." }] } };
    };
    const pair = (input: string, ccedit: Json, reference: Json): Pair => ({ input, aspect: "read", ccedit, reference, bothRefused: false, refusalExpected: false });
    expect(problemOf(pair(damaged, cceditRead(bytesOf(damaged), "d.json", dropping), referenceRead(bytesOf(damaged))))).toMatch(/invalid-UTF-8 report: ccedit false, reference true/);
    expect(problemOf(pair(clean, cceditRead(bytesOf(clean), "c.json", adding), referenceRead(bytesOf(clean))))).toMatch(/invalid-UTF-8 report: ccedit true, reference false/);
    expect(problemOf(pair(damaged, cceditRead(bytesOf(damaged), "d.json"), referenceRead(bytesOf(damaged))))).toBeNull();
  });
  test("a listed /card difference doesn't hide an invalid-UTF-8 mismatch", () => {
    // fixtures/apps/agnai/textgen.json [read] is a known difference at /card.
    const input = "fixtures/apps/agnai/textgen.json";
    expect(knownFor({ input, aspect: "read" } as Pair)?.pointer).toBe("/card");
    const p: Pair = { input, aspect: "read", bothRefused: false, refusalExpected: false,
      ccedit: { source: "json", card: ["A"], utf8Replaced: true }, reference: { source: "json", card: { name: "B" }, utf8Replaced: false } };
    expect(problemOf(p)).toMatch(/invalid-UTF-8 report: ccedit true, reference false/);
    expect(problemOf({ ...p, reference: { ...(p.reference as JsonObject), utf8Replaced: true } })).toBeNull();
  });
  test("every known difference names an input and aspect that exist", () => {
    const unmatched = matchers.filter((m) => !pairs.some((p) => p.aspect === m.known.aspect && m.re.test(p.input))).map((m) => `${m.known.input} [${m.known.aspect}]`);
    expect(unmatched).toStrictEqual([]);
  });
  test("every known difference has a row and a reason", () => {
    for (const k of KNOWN) expect(k.row !== "" && k.reason !== "", `${k.input} [${k.aspect}]`).toBe(true);
  });
});
