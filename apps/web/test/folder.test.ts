import { describe, expect, test } from "vitest";
import { FOLDER_BATCH, folderSummary, pickFolderFiles } from "../src/list/folder.ts";

const f = (path: string) => ({ path, file: new File(["x"], path.slice(path.lastIndexOf("/") + 1)) });
const pick = (...paths: string[]) => {
  const files = paths.map(f);
  const r = pickFolderFiles(files);
  return { ...r, cards: r.cards.map((c) => paths[files.findIndex((x) => x.file === c)]) };
};

describe("pickFolderFiles", () => {
  test("takes .json, .png, .apng and .charx at any depth, any case, in path order", () => {
    const r = pick("top/b.PNG", "top/sub/deep/c.charx", "top/a.json", "top/sub/d.APng", "top/z.Json");
    expect(r.cards).toEqual(["top/a.json", "top/b.PNG", "top/sub/d.APng", "top/sub/deep/c.charx", "top/z.Json"]);
    expect(r.skipped).toBe(0);
    expect(r.cardFolders).toEqual([]);
  });

  test("other files and every path with a dot segment are skipped and counted", () => {
    const r = pick("top/a.json", "top/notes.txt", "top/.DS_Store", "top/.git/config.json", "top/sub/.hidden.png", "top/png", "top/x.json.bak");
    expect(r.cards).toEqual(["top/a.json"]);
    expect(r.skipped).toBe(6);
  });

  test("a folder holding ccedit-folder.json is skipped whole and listed once, outermost only", () => {
    const r = pick(
      "top/a.json",
      "top/chars/Aria.v4/ccedit-folder.json", "top/chars/Aria.v4/card.json", "top/chars/Aria.v4/picture.png",
      "top/chars/Aria.v4/lorebook/inner/ccedit-folder.json", "top/chars/Aria.v4/lorebook/inner/book.json",
      "top/Book.v4/ccedit-folder.json", "top/Book.v4/book.json",
      "top/chars/Aria.v4-not/card.json",
    );
    expect(r.cards).toEqual(["top/a.json", "top/chars/Aria.v4-not/card.json"]);
    expect(r.cardFolders).toEqual(["top/Book.v4", "top/chars/Aria.v4"]);
    expect(r.skipped).toBe(7);
  });

  test("a ccedit-folder.json under a dot folder or with no folder is only a skipped file", () => {
    const r = pick(".trash/x/ccedit-folder.json", ".trash/x/card.json", "ccedit-folder.json", "a.json");
    expect(r.cards).toEqual(["a.json"]);
    expect(r.cardFolders).toEqual([]);
    expect(r.skipped).toBe(3);
  });

  test("nothing given, nothing picked", () => {
    expect(pickFolderFiles([])).toEqual({ cards: [], skipped: 0, cardFolders: [] });
  });
});

describe("folderSummary", () => {
  test("the §3 sentence, with singular forms", () => {
    expect(folderSummary({ imported: 271, duplicates: 30, failed: 11, skipped: 41 }))
      .toBe("Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped");
    expect(folderSummary({ imported: 1, duplicates: 0, failed: 0, skipped: 1 }))
      .toBe("Imported 1 card; 0 already in the workspace; 0 failed; 1 other file skipped");
    expect(FOLDER_BATCH).toBe(20);
  });
  test("pictures with no card are their own part, only when there are some", () => {
    expect(folderSummary({ imported: 702, duplicates: 0, failed: 1, skipped: 3, pictures: 28 }))
      .toBe("Imported 702 cards; 0 already in the workspace; 1 failed; 3 other files skipped; 28 pictures with no card skipped");
    expect(folderSummary({ imported: 1, duplicates: 0, failed: 0, pictures: 1 }))
      .toBe("Imported 1 card; 0 already in the workspace; 0 failed; 1 picture with no card skipped");
    expect(folderSummary({ imported: 1, duplicates: 0, failed: 0, pictures: 0 }))
      .toBe("Imported 1 card; 0 already in the workspace; 0 failed");
  });
});
