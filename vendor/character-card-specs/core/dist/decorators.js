/**
 * Removes spaces (U+0020 only) from both ends, as Python's `str.strip(" ")` does. Index loops, not `/^ +| +$/g`:
 * that regex is tried at every position of a long run of spaces and is quadratic on one not at the end.
 */
export function trimSpaces(s) {
    let a = 0, b = s.length;
    while (a < b && s.charCodeAt(a) === 32)
        a++;
    while (b > a && s.charCodeAt(b - 1) === 32)
        b--;
    return s.slice(a, b);
}
/** Reads one line as a decorator, or returns null when it doesn't start with `@@`. */
export function parseLine(line) {
    if (!line.startsWith("@@"))
        return null;
    let at = 0;
    while (line[at] === "@")
        at++;
    const body = line.slice(at);
    const space = body.indexOf(" ");
    return space < 0
        ? { name: body, value: "", fallback: at - 2 }
        : { name: body.slice(0, space), value: body.slice(space + 1), fallback: at - 2 };
}
/** Writes one decorator line: `@@name` with no value, `@@name value` otherwise. */
export function formatLine(d) {
    return "@".repeat(2 + d.fallback) + d.name + (d.value === "" ? "" : " " + d.value);
}
/**
 * §13.4 step 8: "A converter takes as decorators the lines starting with `@@` before the first other line that
 * isn't empty, and writes them as one run at the start (§9.1). Empty lines before the first of them and between
 * them are dropped; what follows the last of them is kept as it was."
 *
 * `rest` is the text after the line end of the last decorator line. With no decorators, it is `content`
 * unchanged.
 */
export function parseRun(content) {
    const lines = [];
    let pos = 0, restStart = 0;
    while (pos <= content.length) {
        const nl = content.indexOf("\n", pos);
        const end = nl < 0 ? content.length : nl;
        let line = content.slice(pos, end);
        if (line.endsWith("\r"))
            line = line.slice(0, -1);
        const next = nl < 0 ? content.length + 1 : nl + 1;
        if (line === "") {
            if (nl < 0)
                break;
            pos = next;
            continue;
        }
        const d = parseLine(line);
        if (d === null)
            break;
        lines.push(d);
        restStart = Math.min(next, content.length);
        pos = next;
    }
    return lines.length === 0 ? { lines, rest: content } : { lines, rest: content.slice(restStart) };
}
/** The inverse of `parseRun` for what the converter writes: the run's lines, then the rest. */
export function formatRun(lines, rest) {
    if (lines.length === 0)
        return rest;
    const run = lines.map(formatLine).join("\n");
    return rest === "" ? run : run + "\n" + rest;
}
/**
 * §9.1: a list value is strings separated by commas, where `\,` is a comma inside an item and `\\` a
 * backslash; spaces around an item are not part of it. Any other backslash is kept as it is. An empty value, or
 * one of spaces only, is an empty list.
 */
export function splitList(value) {
    const items = [];
    if (/^ *$/.test(value))
        return items;
    let raw = "";
    const flush = () => { items.push(unescapeItem(trimSpaces(raw))); raw = ""; };
    for (let i = 0; i < value.length; i++) {
        const c = value[i];
        if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) {
            raw += c + value[i + 1];
            i++;
            continue;
        }
        if (c === ",") {
            flush();
            continue;
        }
        raw += c;
    }
    flush();
    return items;
}
function unescapeItem(raw) {
    return raw.replace(/\\([,\\])/g, "$1");
}
/** §13.4 step 5: each comma inside a key is written `\,` and each backslash `\\`; joined with `,` and no space. */
export function joinList(items) {
    return items.map(s => s.replace(/\\/g, "\\\\").replace(/,/g, "\\,")).join(",");
}
