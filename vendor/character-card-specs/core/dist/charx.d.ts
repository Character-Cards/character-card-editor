import { NameMap, NameSet } from "./names.js";
/**
 * `files` holds the files that were inflated (all of them unless `only` was given), in the archive's order; `names`
 * lists every file's path, inflated or not, once each in that order; `sizes` gives each one's declared size (its
 * stored bytes, or for a compressed file the size it declares), the largest of the files of a path. `inflate` inflates
 * named files later, from the directory already read: a damaged one is put in `failed` and the others are still
 * given. Directory entries are in none of them.
 */
export type CharxResult = {
    ok: true;
    files: NameMap<Uint8Array>;
    names: string[];
    sizes: NameMap<number>;
    inflate: (names: readonly string[]) => {
        files: NameMap<Uint8Array>;
        failed: NameSet;
    };
} | {
    ok: false;
    error: string;
};
/**
 * The `maxTotalBytes` option, or the default. Anything but a number from 0 up (NaN, a string from a failed parse)
 * throws `TypeError`: it is a mistake in the caller, and NaN would otherwise pass every size check.
 */
export declare function checkedMax(max: unknown): number;
/** A size option, or its default; anything but a number from 0 up throws `TypeError` (see `checkedMax`). */
export declare function checkedLimit(name: string, value: unknown, fallback: number): number;
/** The default limit on the bytes an archive's files hold once inflated (packages/CHOICES.md, "CHARX, size limit"). */
export declare const DEFAULT_MAX_TOTAL_BYTES: number;
export interface CharxOptions {
    /** Refuse the archive when its files hold more than this many bytes in all, by their declared sizes. */
    maxTotalBytes?: number | undefined;
    /** Inflate only these files; the others are left out of `files`. All of them count toward `maxTotalBytes`. */
    only?: readonly string[] | undefined;
}
/** The most entries an archive may hold; more is refused (CHOICES.md, "CHARX, size limit"). */
export declare const MAX_ENTRIES = 1000000;
/**
 * Reads a ZIP archive, which may follow other bytes (a JPEG, §4.3). The archive is found from its end of central
 * directory record: the bytes before it are its total size less where the central directory says it starts. So a
 * prefix that happens to hold the bytes of a local file header doesn't matter, and an archive whose offsets were
 * already adjusted for the prefix (`zip -A`) reads too. ZIP64 records are read. Directory entries are left out.
 * An archive is refused when two entries overlap (records sharing one stream would each inflate it again), when
 * a compressed entry inflates to more than its declared size, and when its files hold more than `maxTotalBytes`
 * (checked from the central directory, before anything is inflated).
 */
export declare function readCharx(bytes: Uint8Array, options?: CharxOptions): CharxResult;
/**
 * Writes a ZIP archive of stored (uncompressed) files, in the order given, with the fixed time 1980-01-01 00:00 on
 * every entry, so the same files give the same bytes in any time zone. A path is written as UTF-8, flagged as such
 * when it isn't ASCII. Throws `CardError` for a path given twice. The layout is the one fflate's `zipSync` writes
 * with `level: 0`.
 */
export declare function writeCharx(files: [string, Uint8Array][]): Uint8Array;
