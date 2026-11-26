/** §3 folder import: which files of a picked or dropped folder are read as cards. Pure: paths in, choice out. */

/** Files are read and imported this many at a time, so memory stays bounded. */
export const FOLDER_BATCH = 20;

/** A phase 5 card folder holds this file; its whole subtree is skipped (pack it with `ccedit pack`). */
const CARD_FOLDER_META = "ccedit-folder.json";
/** Card files, RisuAI modules and Voxta packages (phase 7). A folder's other .zip files are not read as cards. */
const CARD_FILE = /\.(json|png|apng|charx|risum|voxpkg)$/i;

export interface FolderPick { cards: File[]; skipped: number; cardFolders: string[] }

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The card files among `files` (paths relative to the picked folder, "/"-separated), in path order. Skipped and
 * counted in `skipped`: every other file (ccedit-folder.json included), every path with a segment starting with "." and every file under a card
 * folder (a folder holding ccedit-folder.json), each such folder listed once in `cardFolders` (outermost only).
 */
export function pickFolderFiles(files: readonly { path: string; file: File }[]): FolderPick {
  const segmentsOf = (path: string) => path.split("/").filter((s) => s !== "");
  const visible = files.filter((f) => !segmentsOf(f.path).some((s) => s.startsWith(".")));
  const metaFolders = visible
    .map((f) => segmentsOf(f.path))
    .filter((s) => s.length > 1 && s[s.length - 1] === CARD_FOLDER_META)
    .map((s) => s.slice(0, -1).join("/"))
    .sort(byPath);
  const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);
  const cardFolders = metaFolders.filter((folder, i) => !metaFolders.slice(0, i).some((outer) => inside(folder, outer)));
  const isCard = (path: string) => {
    const s = segmentsOf(path);
    return CARD_FILE.test(path) && s[s.length - 1] !== CARD_FOLDER_META && !cardFolders.some((folder) => inside(s.join("/"), folder));
  };
  const cards = visible
    .filter((f) => isCard(f.path))
    .sort((a, b) => byPath(a.path, b.path));
  return { cards: cards.map((f) => f.file), skipped: files.length - cards.length, cardFolders };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Imported 271 cards; 30 already in the workspace; 11 failed; 41 other files skipped" (§3). Picked or dropped loose
 * files skip nothing, so with no `skipped` that part is left out; "; 28 pictures with no card skipped" is added only
 * when there are some (artwork, SillyTavern sprites). */
export function folderSummary(t: { imported: number; duplicates: number; failed: number; skipped?: number; pictures?: number }): string {
  const skipped = t.skipped === undefined ? "" : `; ${count(t.skipped, "other file", "other files")} skipped`;
  const pictures = t.pictures ? `; ${count(t.pictures, "picture", "pictures")} with no card skipped` : "";
  return `Imported ${count(t.imported, "card", "cards")}; ${t.duplicates} already in the workspace; ${t.failed} failed${skipped}${pictures}`;
}
