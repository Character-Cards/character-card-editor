/**
 * Builds the binary RisuAI fixtures in fixtures/apps/risu/: `tidewatch.risum` (a module with two asset files) and
 * `tidewatch.module.charx` (a module CHARX holding a module.risum). Run `node packages/core/test/helpers/risu-fixtures.ts`
 * after changing it; packages/core/test/risum.test.ts checks the committed files match.
 */
import { writeFileSync } from "node:fs";
import { zipSync } from "fflate";
import { writeRisum } from "./risum.ts";
import { makePng } from "./png.ts";

/** A tiny stand-in for an MP3: an ID3 header and a few bytes. */
export const BELL = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0x44, 0x00]);
export const LAMP = makePng();

export const MODULE = {
  name: "Tidewatch harbour",
  description: "The harbour of Tidewatch, its lamp and its bell.",
  id: "6f1d3c2a-0d6e-4c41-8a7e-2b9f5e1c7d40",
  lorebook: [
    { key: "\uf000folder:1", secondkey: "", comment: "The harbour", content: "", mode: "folder", insertorder: 100, alwaysActive: false, selective: false },
    { key: "lamp, lighthouse", secondkey: "", comment: "The lamp", content: "The lamp turns every nine seconds.", mode: "normal",
      insertorder: 100, alwaysActive: false, selective: false, useRegex: false, extentions: { risu_case_sensitive: false }, folder: "\uf000folder:1", id: "lamp" },
    { key: "bell", secondkey: "", comment: "The bell", content: "The fog bell rings when {{user}} cannot see the quay.", mode: "constant",
      insertorder: 50, alwaysActive: false, selective: false, useRegex: false, activationPercent: 80 },
  ],
  regex: [{ comment: "Bold names", in: "\\*\\*(.+?)\\*\\*", out: "<b>$1</b>", type: "editdisplay", ableFlag: false }],
  trigger: [{ comment: "", type: "start", conditions: [], effect: [] }],
  cjs: "",
  lowLevelAccess: false,
  hideIcon: false,
  namespace: "tidewatch",
  assets: [["lamp.png", "", "png"], ["bell.mp3", "", "mp3"]],
};

/** A smaller module for the module CHARX: one entry, no assets. */
export const CHARX_MODULE = {
  name: "Tidewatch tides",
  description: "When the tide comes in.",
  id: "c3b0e7f4-9a51-4f0a-b1d2-5e8c6a7d9f12",
  lorebook: [{ key: "tide", secondkey: "", comment: "Tides", content: "High tide is at noon.", mode: "normal", insertorder: 100, alwaysActive: false, selective: false }],
  toggles: "",
  mcp: { url: "" },
};

/** The fixture files by name. Zip times are fixed, so the bytes are the same on every run. */
export function buildFixtures(): Record<string, Uint8Array> {
  const mtime = new Date("2026-11-23T00:00:00Z");
  return {
    "tidewatch.risum": writeRisum(MODULE, [LAMP, BELL]),
    "tidewatch.module.charx": zipSync({ "module.risum": [writeRisum(CHARX_MODULE), { mtime }] }, { mtime }),
  };
}

if (import.meta.main) {
  for (const [name, bytes] of Object.entries(buildFixtures())) writeFileSync(new URL(`../../../../fixtures/apps/risu/${name}`, import.meta.url), bytes);
}
