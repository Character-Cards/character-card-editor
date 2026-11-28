// `pnpm pack-smoke` (phase 4 §5.4, phase 5 §8): pack the CLI as npm would publish it, install the tarball offline into
// a fresh project, and run the installed `ccedit` on a fixture PNG: inspect, upgrade, export, then unpack, diff and
// pack. Exits non-zero with a reason on the first failure. The temp folder is removed either way (a failure prints
// its reason and the command's output first). Uses no network: the package has no dependencies.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { mkdir, readdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { makeTmp } from "../packages/core/test/helpers/tmp.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const cliDir = join(root, "packages/cli");
/** §5.2's `files`, plus the package.json npm always packs. */
const EXPECTED_FILES = ["package/LICENSE", "package/README.md", "package/dist/ccedit.js", "package/dist/ccedit.js.map", "package/package.json"];

const tmp = makeTmp("ccedit-pack-smoke-");
// Removed on every exit: success, fail() and any other throw.
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
function fail(message) {
  console.error(`pack-smoke: FAILED: ${message}`);
  process.exit(1);
}
/** Runs a command; fails the smoke test unless it exits with `code`. Returns stdout. */
function run(cmd, args, cwd, code = 0) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) fail(`${cmd} ${args.join(" ")}: ${r.error.message}`);
  if (r.status !== code) fail(`${cmd} ${args.join(" ")} exited ${r.status}, expected ${code}\n${r.stdout}${r.stderr}`);
  return r.stdout;
}
const step = (m) => console.log(`pack-smoke: ${m}`);

// A 1×1 PNG carrying the golden V2 card in a `chara` tEXt chunk, the way V2 cards are stored.
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
async function fixturePng() {
  const card = await readFile(join(root, "fixtures/golden/inputs/v2-card.json"));
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    chunk("tEXt", Buffer.concat([Buffer.from("chara\0", "latin1"), Buffer.from(card.toString("base64"), "latin1")])),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
async function fingerprint(path) {
  return { sha256: createHash("sha256").update(await readFile(path)).digest("hex"), mtimeMs: (await stat(path)).mtimeMs };
}
/** Every file under `dir` with its fingerprint, sorted by path. */
async function fingerprints(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  const files = entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
  return Promise.all(files.map(async (f) => ({ f, ...(await fingerprint(f)) })));
}

// The bundle script (packages/cli/bundle.mjs) ends the file with "Bundled third-party code", then one `<name>:` block
// per package. Each package's text must sit inside its own block, not the next one's.
const footerOf = (bundleText) => bundleText.slice(bundleText.lastIndexOf("Bundled third-party code"));
/** The packages the footer has a block for, in order. */
const footerNames = (bundleText) => [...footerOf(bundleText).matchAll(/^((?:@[\w.-]+\/)?[\w.-]+):$/gm)].map((m) => m[1]);
function licenceTextPresent(bundleText, name) {
  const footer = footerOf(bundleText);
  const start = footer.indexOf(`\n${name}:\n`);
  if (start < 0) return false;
  const names = footerNames(bundleText);
  const after = names[names.indexOf(name) + 1];
  const next = after === undefined ? -1 : footer.indexOf(`\n${after}:\n`, start + 1);
  return /Permission is hereby granted/.test(footer.slice(start, next < 0 ? undefined : next));
}
/** The third-party packages whose code is in the bundle: esbuild heads each module with a comment naming its path. */
const bundledPackages = (bundleText) =>
  [...new Set([...bundleText.matchAll(/^\/\/ [^\n]*node_modules\/((?:@[^/\n]+\/)?[^/\n@][^/\n]*)\//gm)].map((m) => m[1]).filter((n) => n !== ".pnpm"))].sort();
// The core's deflate decoder is ported from character-card-specs (MIT): its notice is a legal comment the bundle keeps.
const decoderNotice = /\/\*! ccedit's deflate decoder[^\n]*\n?[^\n]*ported from character-card-specs[\s\S]*?Permission is hereby granted[\s\S]*?\*\//;
{
  const text = "Permission is hereby granted";
  const footer = (a, b) => `x\n/*! Bundled third-party code and its licences.\n\nfflate:\n\n${a}\n\n@noble/hashes:\n\n${b}\n*/`;
  if (!licenceTextPresent(footer(text, text), "fflate") || !licenceTextPresent(footer(text, text), "@noble/hashes")) fail("licence check self-test: a complete footer was rejected");
  if (licenceTextPresent(footer("MIT", text), "fflate")) fail("licence check self-test: a footer without the first text passed");
  if (licenceTextPresent(footer(text, "MIT"), "@noble/hashes")) fail("licence check self-test: a footer without the second text passed");
  if (JSON.stringify(footerNames(footer(text, text))) !== JSON.stringify(["fflate", "@noble/hashes"])) fail("licence check self-test: footer names");
  const modules = "// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/sha2.js\n// ../../node_modules/.pnpm/fflate@0.8.3/node_modules/fflate/esm/index.mjs\n";
  if (JSON.stringify(bundledPackages(modules)) !== JSON.stringify(["@noble/hashes", "fflate"])) fail("licence check self-test: bundled packages");
}

// 1. Pack (prepack bundles dist/ccedit.js); the tarball holds exactly the published files.
const packDir = join(tmp, "pack");
await mkdir(packDir);
run("pnpm", ["pack", "--pack-destination", packDir], cliDir);
const tarballs = (await readdir(packDir)).filter((n) => n.endsWith(".tgz"));
if (tarballs.length !== 1) fail(`expected one tarball, found ${JSON.stringify(tarballs)}`);
const tarball = join(packDir, tarballs[0]);
const listed = run("tar", ["-tzf", tarball], packDir).split("\n").filter(Boolean).sort();
if (JSON.stringify(listed) !== JSON.stringify(EXPECTED_FILES)) fail(`tarball files ${JSON.stringify(listed)}, expected ${JSON.stringify(EXPECTED_FILES)}`);
const packed = JSON.parse(run("tar", ["-xOzf", tarball, "package/package.json"], packDir));
if (packed.dependencies && Object.keys(packed.dependencies).length) fail(`the package has runtime dependencies: ${JSON.stringify(packed.dependencies)}`);
if (packed.license !== "GPL-3.0-or-later") fail(`license is ${packed.license}`);
// The licence text of each bundled package travels with the bundle (phase 8 §4.4), and the notice names only what the
// bundle holds (phase 18: fflate is the core's tests' only); so does the ported decoder's MIT notice.
const bundle = run("tar", ["-xOzf", tarball, "package/dist/ccedit.js"], packDir);
const bundled = bundledPackages(bundle);
const named = footerNames(bundle).toSorted();
if (JSON.stringify(named) !== JSON.stringify(bundled)) fail(`the bundle's notice names ${JSON.stringify(named)}, but it holds ${JSON.stringify(bundled)}`);
for (const name of bundled) {
  if (!licenceTextPresent(bundle, name)) fail(`the bundle does not carry the ${name} licence text`);
}
if (!decoderNotice.test(bundle)) fail("the bundle does not carry the ported deflate decoder's MIT notice");
step(`packed ${tarballs[0]}: ${listed.join(", ")}`);

// 2. Install the tarball offline into a fresh project.
const project = join(tmp, "project");
await mkdir(project);
await writeFile(join(project, "package.json"), JSON.stringify({ name: "ccedit-pack-smoke", version: "0.0.0", private: true }));
run("npm", ["install", "--offline", "--no-audit", "--no-fund", "--loglevel=error", tarball], project);
const ccedit = join(project, "node_modules/.bin/ccedit");
step("installed offline");

// 3. Run the installed bin (its shebang, not `node <file>`).
const version = run(ccedit, ["--version"], project).trim();
if (version !== packed.version) fail(`--version printed ${version}, the package is ${packed.version}`);
const work = join(tmp, "work");
await mkdir(work);
const input = join(work, "two.png");
await writeFile(input, await fixturePng());
// An old mtime, so a run that touched the input shows in the comparison below whatever the clock's resolution.
await utimes(input, new Date("2001-01-01T00:00:00Z"), new Date("2001-01-01T00:00:00Z"));
const before = await fingerprint(input);
const inspected = run(ccedit, ["inspect", input], work);
if (!/form\s+v2/.test(inspected)) fail(`inspect did not report a V2 card:\n${inspected}`);
const up = join(tmp, "up");
run(ccedit, ["upgrade", input, "-o", up, "--guesses", "accept"], work);
const upgraded = join(up, "two.v4+v31.png");
const ex = join(tmp, "ex");
run(ccedit, ["export", upgraded, "-o", ex, "--format", "json", "--target", "v4"], work);
const exported = join(ex, "two.v4+v31.v4.json");
step(`inspect, upgrade and export ran (version ${version})`);

// 4. The input is untouched; the outputs validate.
const after = await fingerprint(input);
if (JSON.stringify(after) !== JSON.stringify(before)) fail(`the input changed: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
run(ccedit, ["validate", upgraded, exported], work);
step("input unchanged (sha256 and mtime); outputs validate");

// 5. Card folders: unpack the upgraded card, compare, pack it back. Both sides leave out new provenance, so the
// repacked card must equal a direct export byte for byte (with provenance they differ only in extensions.ccedit.source:
// the folder's name and digest instead of the file's).
const upgradedBefore = await fingerprint(upgraded);
const folders = join(tmp, "folders");
run(ccedit, ["unpack", upgraded, "-o", folders], work);
const folder = join(folders, "two.v4+v31.v4");
if (JSON.stringify(await fingerprint(upgraded)) !== JSON.stringify(upgradedBefore)) fail("unpack changed its input");
run(ccedit, ["diff", upgraded, folder], work);
const folderBefore = await fingerprints(folder);
const repacked = join(tmp, "repacked");
run(ccedit, ["pack", folder, "-o", repacked, "--no-provenance"], work);
if (JSON.stringify(await fingerprints(folder)) !== JSON.stringify(folderBefore)) fail("pack changed the folder it read");
const direct = join(tmp, "direct");
run(ccedit, ["export", upgraded, "-o", direct, "--no-provenance"], work);
// pack leaves the folder's trailing ".v4" out of the name, so both outputs have the name export gives.
const name = "two.v4+v31.v4+v31.png";
const packedNames = (await readdir(repacked)).join(", ");
if (packedNames !== name) fail(`pack wrote ${packedNames}, expected ${name} (the name a direct export gives)`);
if (!(await readFile(join(repacked, name))).equals(await readFile(join(direct, name)))) fail("the repacked card differs from a direct export");
run(ccedit, ["validate", join(repacked, name)], work);
step("unpack, diff and pack ran; inputs unchanged; the repacked card has a direct export's name and bytes");

step("OK");
