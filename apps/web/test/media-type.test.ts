import { expect, test } from "vitest";
import { mediaType } from "../src/media-type.ts";

test("mediaType by extension", () => {
  expect(mediaType("a.v4.json")).toBe("application/json");
  expect(mediaType("a.v4.PNG")).toBe("image/png");
  expect(mediaType("a.apng")).toBe("image/apng");
  expect(mediaType("a.v4.charx")).toBe("application/octet-stream");
  expect(mediaType("ccedit-export.zip")).toBe("application/zip");
  expect(mediaType("noext")).toBe("application/octet-stream");
});
