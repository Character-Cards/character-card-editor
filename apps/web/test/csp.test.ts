// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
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
