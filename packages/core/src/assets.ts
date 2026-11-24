/** Where an asset file goes in a CHARX archive (§4.3), and its media type. */
const FOLDERS: Record<string, string[]> = {
  images: ["png", "apng", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"],
  audio: ["mp3", "ogg", "wav", "flac", "m4a", "opus"],
  video: ["mp4", "webm", "mov"],
};
const MIME: Record<string, string> = {
  png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav",
  flac: "audio/flac", m4a: "audio/mp4", opus: "audio/opus", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
};

export function assetFolder(ext: unknown): string {
  const e = typeof ext === "string" ? ext.toLowerCase() : "";
  return Object.entries(FOLDERS).find(([, exts]) => exts.includes(e))?.[0] ?? "other";
}

export function mediaType(ext: unknown): string {
  const e = typeof ext === "string" ? ext.toLowerCase() : "";
  return Object.hasOwn(MIME, e) ? MIME[e]! : "application/octet-stream";
}

/** A path safe in a zip archive (§4.3: ASCII, `/` separators, no empty, `.` or `..` segments).
 * Returns "" when nothing usable is left; callers substitute a fallback name. */
export const safePath = (p: string): string =>
  p
    .replace(/[^A-Za-z0-9._/-]/g, "_")
    .split("/")
    .filter((seg) => seg !== "" && seg !== "." && seg !== "..")
    .join("/");
