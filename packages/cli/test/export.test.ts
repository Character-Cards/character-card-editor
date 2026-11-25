import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, type JsonObject } from "@ccedit/core";
import { cliKeeping, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));

describe("export", () => {
  test("writes a V4 card to another target and container; the input is untouched", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.appearance = "tall"));
    const r = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(0);
    const out = JSON.parse(await readFile(join(w.outDir, "four.v31.json"), "utf8")) as JsonObject;
    expect(out.spec).toBe("chara_card_v3");
    expect((((out.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).v4).toEqual({ "/data/appearance": "tall" });
    const png = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--format", "png");
    expect(png.code).toBe(1); // a JSON card has no picture for PNG output
    expect(png.out).toMatch(/four\.json: failed: PNG output needs a picture/);
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--format", "charx")).code).toBe(0);
    const again = liftFile(await bytesOf(join(w.outDir, "four.v4+v31.charx")), "four.v4+v31.charx");
    expect(again.report.form).toBe("v4");
    expect((again.doc.data as JsonObject).appearance).toBe("tall");
  });

  test("--tidy-macros: yes by default, no leaves the text, other values are refused", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.first_mes = "Hi {{User}} {user}"));
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v4")).code).toBe(0);
    const tidied = JSON.parse(await readFile(join(w.outDir, "four.v4.json"), "utf8")) as JsonObject;
    expect((tidied.data as JsonObject).first_mes).toBe("Hi {{user}} {user}");
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v4", "--tidy-macros", "no", "--force")).code).toBe(0);
    const kept = JSON.parse(await readFile(join(w.outDir, "four.v4.json"), "utf8")) as JsonObject;
    expect((kept.data as JsonObject).first_mes).toBe("Hi {{User}} {user}");
    const bad = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--tidy-macros", "maybe");
    expect(bad.code).toBe(1);
    expect(bad.out + bad.err).toMatch(/--tidy-macros maybe is not one of yes, no/);
  });

  test("upgrade and unpack don't take --tidy-macros", async () => {
    const w = await workspace();
    for (const command of ["upgrade", "unpack"]) {
      const r = await cliKeeping(all(w), command, w.files.plain, "-o", w.outDir, "--tidy-macros", "no");
      expect(r.code, command).toBe(1);
      expect(r.out + r.err, command).toMatch(/tidy-macros/);
    }
  });

  test("a card that isn't V4 fails that card only; the run goes on", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.root); // pic.v4+v31.png: a V4 picture
    const pic = join(w.root, "pic.v4+v31.png");
    const r = await cliKeeping([...all(w), pic], "export", w.files.plain, pic, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: not a V4 card; run ccedit upgrade/);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.v31.png"]);
    const v3 = readChunks(await bytesOf(join(w.outDir, "pic.v4+v31.v31.png"))).flatMap((c) => readText(c)?.keyword ?? []);
    expect(v3).toEqual(["ccv3"]);
  });

  test("never overwrites: an output that would be an input refuses the run; an existing output needs --force", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const twin = join(w.inDir, "four.v31.json");
    await writeFile(twin, "mine");
    const refused = await cliKeeping([...all(w), four, twin], "export", four, twin, "-o", w.inDir, "--target", "v31");
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/refusing to run, nothing was written:\n.*four\.v31\.json: is an input/);
    const exists = await cliKeeping([...all(w), four, twin], "export", four, "-o", w.inDir, "--target", "v31");
    expect(exists.err).toMatch(/exists \(use --force/);
    const forced = await cliKeeping([...all(w), four, twin], "export", four, "-o", w.inDir, "--target", "v31", "--force");
    expect(forced.out).toMatch(/not an earlier ccedit output of four\.json; not replaced/);
    expect(await readFile(twin, "utf8")).toBe("mine");
  });

  test("in a folder: an upgrade's outputs are inputs, cards that aren't V4 are skipped (one line, exit 0)", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept")).code).toBe(0);
    const upgraded = ["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"].map((n) => join(w.inDir, n));
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), ...upgraded], "export", w.inDir, "-o", w.outDir, "--target", "v31", "--report", report);
    expect(r.code).toBe(0);
    for (const f of all(w)) expect(r.out).toContain(`${f}: skipped, not a V4 card; run ccedit upgrade`);
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.v31.json", "pic.v4+v31.v31.png", "plain.v4.v31.json"]);
    const json = JSON.parse(await readFile(report, "utf8")) as { items: unknown[]; skippedNotV4: string[] };
    expect(json.items).toHaveLength(3);
    expect(json.skippedNotV4.sort()).toEqual([...all(w)].sort());
  });

  test("in place: only earlier outputs of the target being written are skipped; --force replaces only them", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const md = join(w.root, "r.md");
    expect((await cliKeeping([...all(w), four], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md)).code).toBe(0);
    expect(await readFile(md, "utf8")).toMatch(/^# ccedit export report\n[\s\S]*## Skipped: not V4 cards/);
    const earlier = join(w.inDir, "four.v31.json");
    // Without --force the earlier output is skipped as an input, and the run stops at the existing output.
    const again = await cliKeeping([...all(w), four, earlier], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md);
    expect(again.out).toMatch(/four\.v31\.json: skipped, an earlier ccedit output/);
    expect(again.err).toMatch(/exists \(use --force/);
    const forced = await cliKeeping([...all(w), four], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md, "--force");
    expect(forced.code).toBe(0);
    expect(forced.out).toMatch(/four\.v31\.json: skipped, an earlier ccedit output/);
    // Another target: four.v31.json is not V4, so it is skipped as such; four.json is written as four.v4.json.
    const v4 = await cliKeeping([...all(w), four, earlier], "export", w.inDir, "-o", w.outDir, "--target", "v4");
    expect(v4.out).toMatch(/four\.v31\.json: skipped, not a V4 card/);
    expect(await readdir(w.outDir)).toEqual(["four.v4.json"]);
  });

  test("export takes no --guesses or --decisions", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "export", w.files.plain, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/export: Unknown option '--guesses'/);
  });
});

describe("export --report lists the spec losses of the V3.1 card", () => {
  test("the main-icon renames are in the JSON and Markdown reports", async () => {
    const w = await workspace();
    const four = join(w.inDir, "icons.json");
    await v4File(four, (data) => {
      data.assets = [
        { type: "icon", uri: "ccdefault:", name: "portrait", ext: "png" },
        { type: "icon", uri: "ccdefault:", name: "portrait-fr", ext: "png", lang: "fr", variant_of: "portrait" },
      ];
    });
    const json = join(w.root, "r.json");
    const md = join(w.root, "r.md");
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v31", "--report", json)).code).toBe(0);
    const report = JSON.parse(await readFile(json, "utf8")) as { items: { exportSpecLosses: { pointer: string; kind: string }[] }[] };
    expect(report.items[0]!.exportSpecLosses.map((l) => [l.pointer, l.kind])).toStrictEqual([
      ["/data/assets/0/name", "changed"], ["/data/assets/1/variant_of", "changed"],
    ]);
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v31", "--report", md, "--force")).code).toBe(0);
    expect(await readFile(md, "utf8")).toMatch(/spec loss changed \/data\/assets\/0\/name/);
  });
});
