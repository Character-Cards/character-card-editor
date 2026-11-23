// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_CSP, STATIC_CSP } from "../csp.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const web = join(repo, "apps", "web");
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";

/** Sources a directive may name: the page's own files, inline code and blob:/data: URLs; never a remote origin,
 * never 'unsafe-eval' (the validators are precompiled, §2). */
const ALLOWED = /^('self'|'none'|'unsafe-inline'|'(sha256|sha384|sha512)-[A-Za-z0-9+/=]+'|blob:|data:)$/;

type Policy = Map<string, string[]>;

function parse(content: string): Policy {
  const policy: Policy = new Map();
  for (const part of content.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) policy.set(name.toLowerCase(), sources);
  }
  return policy;
}

/** The page's CSP meta: its content and where it starts. */
function metaOf(html: string): { content: string; at: number } | undefined {
  const meta = /<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i.exec(html);
  if (!meta) return undefined;
  return { content: /\bcontent="([^"]*)"/i.exec(meta[0])?.[1] ?? "", at: meta.index };
}

const effective = (policy: Policy, directive: string) => policy.get(directive) ?? policy.get("default-src");

test("parse and effective fall back to default-src", () => {
  const policy = parse("default-src 'none'; script-src 'self'");
  expect(effective(policy, "connect-src")).toEqual(["'none'"]);
  expect(effective(policy, "script-src")).toEqual(["'self'"]);
});

describe("the policies of apps/web/csp.ts", () => {
  test("the static folder may fetch only its own files", () => {
    const policy = parse(STATIC_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'self'"]);
    expect(effective(policy, "script-src")).toEqual(["'self'"]);
  });
  test("the offline file may fetch nothing", () => {
    const policy = parse(OFFLINE_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'none'"]);
    expect(policy.get("default-src")).toEqual(["'none'"]);
  });
  test("Workers: the static folder's are its own files, the offline file's start from blob: URLs, and nothing else changed", () => {
    expect(effective(parse(STATIC_CSP), "worker-src")).toEqual(["'self'"]);
    expect(effective(parse(OFFLINE_CSP), "worker-src")).toEqual(["blob:"]);
    // Phase 2's policies plus the one worker-src directive each (phase 3 §5.3).
    expect(STATIC_CSP).toBe("default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'");
    expect(OFFLINE_CSP).toBe("default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; worker-src blob:");
  });
  for (const [name, csp] of [["STATIC_CSP", STATIC_CSP], ["OFFLINE_CSP", OFFLINE_CSP]] as const) {
    test(`${name} names no remote source and no 'unsafe-eval'`, () => {
      for (const [directive, sources] of parse(csp)) {
        for (const source of sources) expect(source, `${directive} ${source}`).toMatch(ALLOWED);
      }
    });
  }
});

describe("the built pages carry their policy", () => {
  const PAGES = [
    { path: join(web, "dist", "index.html"), policy: STATIC_CSP },
    { path: join(web, "dist-offline", "ccedit.html"), policy: OFFLINE_CSP },
  ];
  for (const page of PAGES) {
    test(`${relative(repo, page.path)}`, (ctx) => {
      if (!existsSync(page.path)) {
        ctx.skip(`${relative(repo, page.path)} is missing: ${MISSING}`);
        return;
      }
      const html = readFileSync(page.path, "utf8");
      const meta = metaOf(html);
      expect(meta?.content).toBe(page.policy);
      // A meta CSP governs only what comes after it.
      expect(html.slice(0, meta?.at ?? 0)).not.toMatch(/<script\b/i);
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    });
  }
});

describe("the built Workers", () => {
  test("the static folder ships the validation and pattern Workers as their own files", (ctx) => {
    const assets = join(web, "dist", "assets");
    if (!existsSync(assets)) {
      ctx.skip(`apps/web/dist is missing: ${MISSING}`);
      return;
    }
    expect(readdirSync(assets).filter((f) => /^validate\.worker-.*\.js$/.test(f))).toHaveLength(1);
    expect(readdirSync(assets).filter((f) => /^pattern\.worker-.*\.js$/.test(f))).toHaveLength(1);
  });
  test("the offline file is one file and starts its Workers from blob: URLs", (ctx) => {
    const dir = join(web, "dist-offline");
    if (!existsSync(join(dir, "ccedit.html"))) {
      ctx.skip(`dist-offline/ccedit.html is missing: ${MISSING}`);
      return;
    }
    expect(readdirSync(dir)).toEqual(["ccedit.html"]);
    const html = readFileSync(join(dir, "ccedit.html"), "utf8");
    // Checked as booleans: a failure would otherwise print the whole page.
    expect(html.includes(".createObjectURL("), "creates blob: URLs").toBe(true);
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(html.includes("ccedit-pattern"), "names the pattern Worker (the Scripts tab imports it)").toBe(true);
    expect(/(validate|pattern)\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
});
