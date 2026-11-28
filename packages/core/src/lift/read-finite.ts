import { Recorder } from "../recorder.ts";
import { ReadError } from "../errors.ts";
import { finiteCopy, keptText, TOO_MANY_NON_FINITE } from "../finite.ts";

/** packages/CHOICES.md, "Conversion, numbers": each number that is not finite (NaN, an infinity; JSON `1e400`) is
 * read as absent, as `null` is, and reported dropped at its own pointer by §2.3; an array keeps its places. More
 * than 1,000, or pointers to them past 1,000,000 characters, refuse the input (ReadError). The pointers point
 * into the input. Shared by the lift (toV4) and appendixD (toV3), which both read the numbers first. */
export function readFinite(json: unknown, rec: Recorder): { json: unknown; found: [string, number][] } {
  const found: [string, number][] = [];
  const read = finiteCopy(json, (at, n) => found.push([at, n]));
  if (read === undefined) throw new ReadError("bad-json", `The file's JSON holds ${TOO_MANY_NON_FINITE}, so it was not read.`);
  for (const [at, n] of found) {
    rec.specLoss(at, "dropped", "§2.3");
    rec.add({ step: "lift.not-finite", kind: "loss", path: at, before: keptText(n), after: null, specRef: "§2.3",
      message: `A number that is not finite (${keptText(n)}) has no JSON form and was read as absent; it is kept in extensions.ccedit.original as the text ${JSON.stringify(keptText(n))}.` }, { paired: true });
  }
  return { json: read, found };
}
