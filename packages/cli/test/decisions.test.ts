import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decisionKey, liftFile, type Decision, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const read = async (p: string) => JSON.parse(await readFile(p, "utf8")) as JsonObject;

/** The decision key of adult.json's one judgement (the NSFW tag read as rating: adult). */
async function ratingKey(path: string): Promise<string> {
  const lifted = liftFile(new Uint8Array(await readFile(path)), "adult.json");
  return decisionKey(lifted.report.changes.find((c) => c.kind === "judgement")!);
}
async function decisionsFile(root: string, decisions: Record<string, Decision>): Promise<string> {
  const path = join(root, "decisions.json");
  await writeFile(path, JSON.stringify({ tool: "ccedit", version: 1, decisions }));
  return path;
}

describe("upgrade --decisions", () => {
  test("reject and edit are replayed; the card is then written without --guesses", async () => {
    const w = await workspace();
    const key = await ratingKey(w.files.adult);
    const rejected = await decisionsFile(w.root, { [key]: { kind: "reject" } });
    const r = await cliKeeping([...all(w), rejected], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", rejected);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/1 judgements \(1 from --decisions\)/);
    expect("rating" in ((await read(join(w.outDir, "adult.v4.json"))).data as JsonObject)).toBe(false);
    const edited = await decisionsFile(w.root, { [key]: { kind: "edit", value: "mature" } });
    expect((await cliKeeping([...all(w), edited], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", edited, "--force")).code).toBe(0);
    expect(((await read(join(w.outDir, "adult.v4.json"))).data as JsonObject).rating).toBe("mature");
  });

  test("a decision that matches nothing is listed as not applied; what is left goes to --guesses", async () => {
    const w = await workspace();
    const key = await ratingKey(w.files.adult);
    const file = await decisionsFile(w.root, { [key]: { kind: "accept" }, "tags-pov/data/user_pov0000": { kind: "reject" } });
    const report = join(w.root, "r.md");
    const r = await cliKeeping([...all(w), file], "upgrade", w.inDir, "-o", w.outDir, "--decisions", file, "--report", report);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/adult\.json → .*1 judgements \(1 from --decisions\), 1 decision not applied/);
    expect(r.out).toMatch(/plain\.json → .*2 decisions not applied/);
    const md = await readFile(report, "utf8");
    expect(md).toContain("- decisions not applied: `tags-pov/data/user_pov0000`");
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"]);
  });

  test("judgements no decision covers still skip the card under --guesses fail", async () => {
    const w = await workspace();
    const file = await decisionsFile(w.root, {});
    const r = await cliKeeping([...all(w), file], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", file);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/adult\.json: skipped, 1 judgement need review/);
  });

  test.each([
    ["not JSON", "{nope", /not JSON/],
    ["another tool's file", JSON.stringify({ tool: "other", version: 1, decisions: {} }), /not a ccedit decisions file/],
    ["a later version", JSON.stringify({ tool: "ccedit", version: 2, decisions: {} }), /version 2 is not 1/],
    ["a bad decision", JSON.stringify({ tool: "ccedit", version: 1, decisions: { k: { kind: "maybe" } } }), /the decision for k is not/],
  ])("a malformed file (%s) fails the run before anything is written", async (_name, text, message) => {
    const w = await workspace();
    const file = join(w.root, "decisions.json");
    await writeFile(file, text);
    const r = await cliKeeping([...all(w), file], "upgrade", w.inDir, "-o", w.outDir, "--decisions", file, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(message);
    expect(r.err).toMatch(/nothing was written/);
    expect(await readdir(w.root)).toEqual(["decisions.json", "in"]);
  });

  test("a decisions file named like an output gets no 'earlier ccedit outputs' hint", async () => {
    const w = await workspace();
    const file = join(w.root, "old.v4.json");
    await writeFile(file, JSON.stringify({ tool: "ccedit", version: 1, decisions: {} }));
    const r = await cliKeeping([...all(w), file], "upgrade", w.files.plain, "-o", w.outDir, "--decisions", file, "--report", file);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/old\.v4\.json: is an input/);
    expect(r.err).not.toMatch(/earlier ccedit outputs/);
  });
});
