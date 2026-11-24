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

/** Where text makes a frontend load a picture: a Markdown image, a CSS url() (regular expressions; group 1, 2 or 3 is
 * the http(s) or protocol-relative URL), and an HTML <img src> (`imgSources`, below). */
const PATTERNS = [
  /!\[[^\]\n]{0,200}\]\(\s*<?((?:https?:)?\/\/[^\s)>]+)/gi,
  /\burl\(\s*(?:"((?:https?:)?\/\/[^"]*)"|'((?:https?:)?\/\/[^']*)'|((?:https?:)?\/\/[^\s)]+))/gi,
];

/** A tag is read at most this far, a quoted value at most QUOTED characters (the caps that keep adversarial text
 * fast, phase 6 and phase 8 §4.1). */
const TAG_MAX = 2000;
const QUOTED = 1000;
const IMG = /<img\b/gi;
/** `src=`, an optional quote, then only the scheme and host (the rest of the URL is not read, so a long signed URL
 * still counts; only where `src=` starts is bounded, by the tag cap). */
const SRC = /src\s*=\s*["']?((?:https?:)?\/\/[^\s"'<>\/?#]{1,255})/iy;

/**
 * The picture URLs of the <img> tags in `text`, with where each tag starts. Tags are read one after another: a
 * quote opens a value only right after `=` (and spaces), so `alt=it's` has a plain apostrophe; a `>` inside a quoted
 * value does not end the tag and a `src=` inside one is not its src; a tag ends at its `>` (or, unread, at the cap, an
 * unclosed quote or the end of the text) and the next search starts after it, so an `<img` inside a quoted value
 * is never a start (phase 8 §4.1).
 */
function imgSources(text: string): { at: number; url: string }[] {
  const out: { at: number; url: string }[] = [];
  IMG.lastIndex = 0;
  for (let m = IMG.exec(text); m; m = IMG.exec(text)) {
    const start = m.index;
    const limit = Math.min(text.length, start + TAG_MAX);
    let i = start + 4;
    let end = -1;
    while (i < limit) {
      const c = text[i]!;
      if (c === ">") { end = i; break; }
      if (c === "=") {
        let j = i + 1;
        while (j < limit && /\s/.test(text[j]!)) j++;
        const q = text[j];
        if (q === '"' || q === "'") {
          const close = text.indexOf(q, j + 1);
          if (close < 0 || close - j - 1 > QUOTED) break; // unclosed or too long: the tag is not read
          i = close + 1;
          continue;
        }
        i++;
        continue;
      }
      if ((c === "s" || c === "S") && !/[\w-]/.test(text[i - 1] ?? "")) {
        SRC.lastIndex = i;
        const src = SRC.exec(text);
        if (src) {
          out.push({ at: start, url: src[1]! });
          end = i + src[0].length;
          break;
        }
      }
      i++;
    }
    // An unread tag is skipped to its start + 1; a read one is passed.
    IMG.lastIndex = end < 0 ? start + 1 : end;
  }
  return out;
}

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
  for (const { at, url } of imgSources(text)) {
    const host = HOST.exec(url)?.[1]?.toLowerCase();
    if (host) found.push({ at, host });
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
