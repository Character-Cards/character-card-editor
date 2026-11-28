import { describe, expect, test } from "vitest";
import { link, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { authoredProvenance, blankCard, writeV4 } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const emptyDecisions = JSON.stringify({ tool: "ccedit", version: 1, decisions: {} });

describe("the --decisions file is an input", () => {
  test.each(["direct", "symlink", "hard link"])("--report aimed at it (%s), with and without --force, refuses the run", async (how) => {
    const w = await workspace();
    const d = join(w.root, "rd.json");
    await writeFile(d, emptyDecisions);
    let target = d;
    if (how !== "direct") {
      target = join(w.root, "alias.json");
      await (how === "symlink" ? symlink(d, target) : link(d, target));
    }
    for (const force of [[], ["--force"]]) {
      const r = await cliKeeping([...all(w), d], "upgrade", w.files.plain, "-o", w.outDir, "--decisions", d, "--report", target, ...force);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:\n.*(is an input|link to an input)/);
      expect(await readFile(d, "utf8")).toBe(emptyDecisions);
      expect((await readdir(w.root)).filter((n) => n === "out")).toEqual([]);
    }
  });

  test("a report-shaped decisions file is not replaced by --report --force", async () => {
    const w = await workspace();
    const d = join(w.root, "rd.json");
    const text = JSON.stringify({ tool: "ccedit", version: 1, decisions: {}, items: [] });
    await writeFile(d, text);
    const r = await cliKeeping([...all(w), d], "upgrade", w.files.plain, "-o", w.outDir, "--decisions", d, "--report", d, "--force");
    expect(r.code).toBe(1);
    expect(await readFile(d, "utf8")).toBe(text);
  });

  test("a leading BOM in the decisions file is ignored", async () => {
    const w = await workspace();
    const d = join(w.root, "d.json");
    await writeFile(d, `﻿${emptyDecisions}`);
    const r = await cliKeeping([...all(w), d], "upgrade", w.files.plain, "-o", w.outDir, "--decisions", d);
    expect(r.code).toBe(0);
  });

  test("a skipped card says how many decisions were not applied", async () => {
    const w = await workspace();
    const d = join(w.root, "d.json");
    await writeFile(d, JSON.stringify({ tool: "ccedit", version: 1, decisions: { nothing: { kind: "accept" } } }));
    const r = await cliKeeping([...all(w), d], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", d);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/adult\.json: skipped, 1 judgement need review, 1 decision not applied/);
  });
});

describe("--force and the skip rule need the provenance to name the input", () => {
  const crafted = async (w: Awaited<ReturnType<typeof workspace>>, name: string, from: string) => {
    // A ccedit output made from `from`, saved under another name.
    await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.root, "--no-provenance");
    const text = JSON.parse(await readFile(join(w.root, "plain.v4.json"), "utf8"));
    text.data.extensions = { ...(text.data.extensions ?? {}), ccedit: { source: { fileName: from } } };
    await writeFile(join(w.inDir, name), JSON.stringify(text));
  };

  test("--force does not replace an earlier-looking file whose provenance names another input", async () => {
    const w = await workspace();
    await crafted(w, "plain.v4.json", "other.json");
    const keep = await readFile(join(w.inDir, "plain.v4.json"), "utf8");
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.inDir, "--force");
    expect(r.out).toMatch(/not an earlier ccedit output of plain\.json; not replaced/);
    expect(await readFile(join(w.inDir, "plain.v4.json"), "utf8")).toBe(keep);
    expect(r.code).toBe(1);
  });

  test("--force replaces one whose provenance names the input", async () => {
    const w = await workspace();
    await crafted(w, "plain.v4.json", "plain.json");
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.inDir, "--force");
    expect(r.code).toBe(0);
  });

  test("--force never replaces a document made in the editor (provenance with an origin and no fileName)", async () => {
    const w = await workspace();
    const authored = join(w.inDir, "plain.v4.json");
    await writeFile(authored, writeV4(blankCard(), { assets: new Map() }, "json", { provenance: authoredProvenance("new", "v4") }).bytes);
    const keep = await readFile(authored, "utf8");
    const r = await cliKeeping([...all(w), authored], "upgrade", w.files.plain, "-o", w.inDir, "--force");
    expect(r.out).toMatch(/not an earlier ccedit output of plain\.json; not replaced/);
    expect(await readFile(authored, "utf8")).toBe(keep);
    expect(r.code).toBe(1);
  });

  test("in a directory, such a file is an input, not skipped", async () => {
    const w = await workspace();
    await crafted(w, "zz.v31.json", "other.json");
    const r = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.out).not.toMatch(/zz\.v31\.json: skipped, an earlier/);
    expect(await readdir(w.outDir)).toContain("zz.v31.v4.json");
  });
});
