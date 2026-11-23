const TYPES: Record<string, string> = {
  json: "application/json",
  png: "image/png",
  apng: "image/apng",
  charx: "application/octet-stream",
  zip: "application/zip",
};

/** The media type of a download, from its file name's extension. */
export function mediaType(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot >= 0 && TYPES[name.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
}
