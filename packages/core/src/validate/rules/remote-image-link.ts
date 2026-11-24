import { dictOf, isObject, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "remote-image-link";
const TEXTS = [
  "description", "personality", "scenario", "system_prompt", "post_history_instructions", "first_mes", "mes_example", "appearance", "creator_notes",
];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
/** A text longer than this is not scanned (the same cap as repeated-text). */
const MAX_CHARS = 200_000;

/** Where text makes a frontend load a picture: a Markdown image, an HTML <img src>, a CSS url(). Group 1, 2 or 3
 * is the http(s) or protocol-relative URL. An <img> tag's body is read as quoted values and other characters, where a quote opens a
 * value only right after `=` (and spaces): `alt=it's` has a plain apostrophe. So a `>` inside quotes does not end the tag
 * and a `src=` inside quotes is not its src (phase 8 §4.1); at most 1000 of those pieces, each quoted value at most 1000 characters (the caps that keep adversarial text fast, phase 6). */
const PATTERNS = [
  /!\[[^\]\n]{0,200}\]\(\s*<?((?:https?:)?\/\/[^\s)>]+)/gi,
  /<img\b(?:[^>=]|=(?!\s*["'])|=\s*"[^"]{0,1000}"|=\s*'[^']{0,1000}'){0,1000}?(?<![\w-])src\s*=\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s>]+))/gi,
  /\burl\(\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s)]+))/gi,
];
/** The host of an http(s) or protocol-relative (//host) URL: no user, password, port, path or query. */
const HOST = /^(?:https?:)?\/\/(?:[^@/?#\s]*@)?(\[[^\]]*\]|[^:/?#\s]+)/i;

/** The hosts the text loads pictures from, each once, in order of first appearance. */
function pictureHosts(text: string): string[] {
  const found: { at: number; host: string }[] = [];
  for (const pattern of PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const url = m[1] ?? m[2] ?? m[3] ?? "";
      const host = HOST.exec(url)?.[1]?.toLowerCase();
      if (host) found.push({ at: m.index, host });
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.host))];
}

function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, unknown][] {
  const out: [string, unknown][] = [];
  const holder = (at: string[], h: JsonObject) => {
    for (const key of TEXTS) out.push([pointer(...at, key), h[key]]);
    for (const key of GREETINGS) {
      const list = h[key];
      if (Array.isArray(list)) list.forEach((g, i) => out.push([pointer(...at, key, i), g]));
    }
  };
  const data = cardData(doc, kind);
  if (data) {
    holder(["data"], data);
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holder(["data", "localizations", tag], loc);
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    out.push([`${path}/content`, entry.content]);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) out.push([`${path}${pointer("localizations", tag, "content")}`, loc.content]);
    }
  }
  return out;
}

/** Text that makes a frontend fetch a picture from the web when it is shown (spec §7): that host learns who reads
 * the card. The editor never downloads it, so there is no quick fix. */
export const remoteImageLink: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    return texts(doc, kind).flatMap(([path, text]): Diagnostic[] => {
      if (typeof text !== "string" || text.length > MAX_CHARS) return [];
      const hosts = pictureHosts(text);
      if (!hosts.length) return [];
      const message = hosts.length === 1
        ? `Shows a picture from ${hosts[0]} — the frontend fetches it when this is displayed, so ${hosts[0]} sees who reads the card`
        : `Shows pictures from ${hosts.join(", ")} — the frontend fetches them when this is displayed, so those sites see who reads the card`;
      return [{ rule: ID, severity: "warning", path, message }];
    });
  },
};
