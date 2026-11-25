import { Ajv2020 } from "ajv/dist/2020.js";
import { versionOf } from "./detect.js";
import { tooDeep, TOO_DEEP } from "./json.js";
import v1 from "./schemas/v1/card.schema.json" with { type: "json" };
import v2 from "./schemas/v2/card.schema.json" with { type: "json" };
import v3 from "./schemas/v3/card.schema.json" with { type: "json" };
import v3Lorebook from "./schemas/v3/lorebook.schema.json" with { type: "json" };
import v31 from "./schemas/v3.1/card.schema.json" with { type: "json" };
import v4 from "./schemas/v4/card.schema.json" with { type: "json" };
import v4Lorebook from "./schemas/v4/lorebook.schema.json" with { type: "json" };
const BASE = "https://schemas.local/";
const SCHEMAS = {
    "v1/card.schema.json": v1,
    "v2/card.schema.json": v2,
    "v3/card.schema.json": v3,
    "v3/lorebook.schema.json": v3Lorebook,
    "v3.1/card.schema.json": v31,
    "v4/card.schema.json": v4,
    "v4/lorebook.schema.json": v4Lorebook,
};
const PATH = {
    v1: "v1/card.schema.json",
    v2: "v2/card.schema.json",
    v3: "v3/card.schema.json",
    "v3.1": "v3.1/card.schema.json",
    v4: "v4/card.schema.json",
    lorebook_v3: "v3/lorebook.schema.json",
    lorebook_v4: "v4/lorebook.schema.json",
};
let ajv;
const compiled = new Map();
function validatorFor(path) {
    let fn = compiled.get(path);
    if (fn)
        return fn;
    if (!ajv) {
        ajv = new Ajv2020({ strict: false, allErrors: true });
        for (const [p, schema] of Object.entries(SCHEMAS))
            ajv.addSchema(schema, BASE + p);
    }
    fn = ajv.getSchema(BASE + path);
    if (!fn)
        throw new Error("schema not registered: " + path);
    compiled.set(path, fn);
    return fn;
}
const unknown = { valid: false, errors: [{ pointer: "", message: "unknown card version" }] };
/**
 * Validates a card against its version's schema (the version comes from `versionOf` when not given). A card nested
 * deeper than `MAX_DEPTH` is invalid, with the one error "nested deeper than 1000 levels" at pointer "". Never throws.
 */
export function validate(card, version) {
    try {
        if (tooDeep(card))
            return { valid: false, errors: [{ pointer: "", message: TOO_DEEP }] };
        const v = version ?? versionOf(card);
        const path = v ? PATH[v] : undefined;
        if (!path || !Object.hasOwn(PATH, v))
            return { valid: false, errors: [...unknown.errors] };
        const fn = validatorFor(path);
        if (fn(card))
            return { valid: true, errors: [] };
        return { valid: false, errors: (fn.errors ?? []).map(e => ({ pointer: e.instancePath, message: e.message ?? "invalid" })) };
    }
    catch (e) {
        return { valid: false, errors: [{ pointer: "", message: e instanceof Error ? e.message : "validation failed" }] };
    }
}
/**
 * §3.6, §7.3: a reader accepts a card that is valid, or invalid only because of an asset type `x-risu-asset`
 * (read as `inline`). With `version` the card is checked against that version's schema; without it the version
 * comes from `versionOf`, as in `validate`. A card nested deeper than `MAX_DEPTH` is not accepted. Never throws.
 */
export function accepts(card, version) {
    try {
        if (tooDeep(card))
            return false;
        const v = version ?? versionOf(card);
        if (v === null)
            return false;
        if (validate(card, v).valid)
            return true;
        if (v !== "v4")
            return false;
        const copy = structuredClone(card);
        let changed = false;
        const fix = (assets) => {
            if (!Array.isArray(assets))
                return;
            for (const a of assets)
                if (a && typeof a === "object" && a.type === "x-risu-asset") {
                    a.type = "inline";
                    changed = true;
                }
        };
        fix(copy.data?.assets);
        fix(copy.assets);
        return changed && validate(copy, "v4").valid;
    }
    catch {
        return false;
    }
}
