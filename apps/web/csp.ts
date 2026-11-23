import type { Plugin } from "vite";

/** The static folder: only the page's own files, plus blob:/data: images and inline styles (Radix, CodeMirror). */
export const STATIC_CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'";

/** The offline file has no "own files": its script and styles are inline, and nothing may be fetched at all. */
export const OFFLINE_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'";

const META = /<meta http-equiv="Content-Security-Policy" content="__CCEDIT_CSP__" \/>/;

/** Fills index.html's Content-Security-Policy meta with `policy` in a build. `vite dev` drops the meta instead,
 * since its inline React refresh preamble would be blocked. */
export function csp(policy: string): Plugin {
  return {
    name: "ccedit-csp",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!META.test(html)) throw new Error("index.html has no Content-Security-Policy placeholder");
        return html.replace(META, ctx.server ? "" : `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}
