import type { BrowserContext, Request } from "@playwright/test";

/** Collect every request that leaves the app. A request is "own" if it is data:/blob:/about:, a file: URL
 * under fileRoot, or has the allowed http(s) origin. Blocks the rest and records it; with `block: false` only records
 * it (Playwright's Firefox bypasses service workers while request interception is on: e2e/pwa.spec.ts). */
export async function guardNetwork(context: BrowserContext, opts: { origin?: string; fileRoot?: string; block?: boolean }): Promise<string[]> {
  const violations: string[] = [];
  const isOwn = (u: string) => {
    if (/^(data|blob|about):/.test(u)) return true;
    if (u.startsWith("file://")) return opts.fileRoot ? u.startsWith("file://" + opts.fileRoot) : true;
    return opts.origin ? new URL(u).origin === opts.origin : false;
  };
  // context.on("request") sees every request incl. file:// ones; context.route aborts http(s) ones (it does not see file://).
  context.on("request", (r: Request) => {
    if (!isOwn(r.url())) violations.push(r.url());
  });
  if (opts.block !== false) await context.route((url) => !isOwn(url.href), (route) => route.abort("blockedbyclient"));
  return violations;
}
