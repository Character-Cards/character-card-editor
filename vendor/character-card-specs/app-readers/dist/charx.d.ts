export type CharxResult = {
    ok: true;
    files: Map<string, Uint8Array>;
} | {
    ok: false;
    error: string;
};
/**
 * Reads a ZIP archive, which may follow other bytes (a JPEG, §4.3). The archive is found from its end of central
 * directory record: the bytes before it are its total size less where the central directory says it starts. So a
 * prefix that happens to hold the bytes of a local file header doesn't matter, and an archive whose offsets were
 * already adjusted for the prefix (`zip -A`) reads too. ZIP64 records are read. Directory entries are left out.
 * An archive is refused when two entries overlap (records sharing one stream would each inflate it again), and when
 * a compressed entry inflates to more than its declared size.
 */
export declare function readCharx(bytes: Uint8Array): CharxResult;
