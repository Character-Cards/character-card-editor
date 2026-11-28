import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { clone, deepEqual, dictOf, isObject, languageTag, mediaType, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { ASSET_FILE_LIMIT, assetsOf, type CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { PictureDialog } from "../picture/PictureDialog.tsx";
import { SelectInput, TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";

const ASSETS = pointer("data", "assets");
/** V4 §7.3. */
export const ASSET_TYPES = ["icon", "background", "user_icon", "emotion", "inline", "other"] as const;
const RATINGS = [
  { value: "", label: "The card's rating" },
  { value: "general", label: "General" },
  { value: "mature", label: "Mature" },
  { value: "adult", label: "Adult" },
];

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const isVariant = (a: JsonObject): boolean => typeof a.lang === "string" && typeof a.variant_of === "string";
const hasList = (card: JsonObject): boolean => Array.isArray(dictOf(card.data).assets);

/** The op that makes data.assets `list`: one op, so a move or a new main icon is one undo step. */
const listOps = (card: JsonObject, list: JsonObject[]): PatchOp[] =>
  hasList(card) && deepEqual(dictOf(card.data).assets, list) ? [] : [{ op: "add", path: ASSETS, value: list }];

/** Ops that set `key` of asset `index` (undefined removes it). A card without a list gets one first (V4 §7.1's
 * default icon, changed). */
export function assetFieldOps(card: JsonObject, index: number, key: string, value: Json | undefined): PatchOp[] {
  const assets = assetsOf(card);
  const asset = assets[index];
  if (!asset) return [];
  if (!hasList(card)) {
    const next = clone(assets);
    if (value === undefined) delete next[index]![key];
    else next[index]![key] = value;
    return listOps(card, next);
  }
  const path = pointer("data", "assets", index, key);
  if (value === undefined) return Object.hasOwn(asset, key) ? [{ op: "remove", path }] : [];
  return deepEqual(asset[key], value) ? [] : [{ op: "add", path, value }];
}

/** Asset `from` moved to `to`. */
export function moveAssetOps(card: JsonObject, from: number, to: number): PatchOp[] {
  const list = clone(assetsOf(card));
  if (from === to || from >= list.length || to < 0 || to >= list.length) return [];
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item!);
  return listOps(card, list);
}

/**
 * V4 §7.4: make icon `index` the main icon. It is named `main`; another icon named `main` (not a language variant)
 * takes a free name (`icon`, `icon-2`, …); language variants follow the names they were variants of.
 */
export function mainIconOps(card: JsonObject, index: number): PatchOp[] {
  const assets = assetsOf(card);
  const target = assets[index];
  if (!target || target.type !== "icon" || isVariant(target)) return [];
  const names = new Set(assets.filter((a) => a.type === "icon").map((a) => text(a.name)));
  const renamed = new Map<string, string>();
  const next = clone(assets);
  assets.forEach((a, i) => {
    if (i === index || a.type !== "icon" || isVariant(a) || a.name !== "main") return;
    let name = "icon";
    for (let n = 2; names.has(name); n++) name = `icon-${n}`;
    names.add(name);
    renamed.set("main", name);
    next[i]!.name = name;
  });
  const oldName = text(target.name);
  next[index]!.name = "main";
  assets.forEach((a, i) => {
    if (a.type !== "icon" || !isVariant(a)) return;
    if (a.variant_of === "main" && renamed.has("main")) next[i]!.variant_of = renamed.get("main")!;
    else if (a.variant_of === oldName && oldName !== "main") next[i]!.variant_of = "main";
  });
  return listOps(card, next);
}

/** The main icon (V4 §7.4): the one named main, or the only icon (variants not counted). */
function mainIndex(assets: readonly JsonObject[]): number {
  const icons = assets.map((a, i) => ({ a, i })).filter(({ a }) => a.type === "icon" && !isVariant(a));
  if (icons.length === 1) return icons[0]!.i;
  return icons.find(({ a }) => a.name === "main")?.i ?? -1;
}

/** A data: URI's bytes (base64 or percent-encoded); undefined when it can't be read. */
function dataBytes(uri: string): Uint8Array | undefined {
  const comma = uri.indexOf(",");
  if (comma < 0) return undefined;
  try {
    const body = decodeURIComponent(uri.slice(comma + 1));
    return /;base64$/i.test(uri.slice(0, comma)) ? Uint8Array.fromBase64(body.replace(/\s+/g, "")) : new TextEncoder().encode(body);
  } catch {
    return undefined;
  }
}

interface Preview { url: string; bytes: Uint8Array | undefined; type: string }

/** Previews: a blob URL per asset that is a picture whose file the workspace has (data: pictures as they are; web
 * URLs are never loaded), with its bytes for the full-size view. Read again when the assets' files or the picture
 * change, not on every edit. */
function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number): (Preview | undefined)[] {
  const workspace = useWorkspace();
  const [urls, setUrls] = useState<(Preview | undefined)[]>([]);
  const key = assets.map((a) => `${text(a.type)}|${text(a.uri)}|${text(a.ext)}`).join("\n");
  const current = useRef(assets);
  current.current = assets;
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    if (typeof URL.createObjectURL !== "function") return;
    void workspace.binaries(id).then((binaries) => {
      if (!live) return;
      setUrls(current.current.map((a) => {
        const uri = text(a.uri);
        if (uri.startsWith("data:image/")) return { url: uri, bytes: dataBytes(uri), type: /^data:([^;,]+)/.exec(uri)?.[1] ?? "" };
        const picture = uri === "ccdefault:" && a.type === "icon";
        const type = picture ? "image/png" : mediaType(a.ext);
        if (!type.startsWith("image/")) return undefined;
        const file = picture ? binaries.image : binaries.assets.get(uri);
        if (!file) return undefined;
        const url = URL.createObjectURL(new Blob([file as Uint8Array<ArrayBuffer>], { type }));
        made.push(url);
        return { url, bytes: file, type };
      }));
    }, () => undefined);
    return () => {
      live = false;
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [workspace, id, key, imageRev]);
  return urls;
}

/** Read a picked file, refusing one over the 512 MiB limit before reading it. */
async function readPicked(file: File): Promise<Uint8Array> {
  if (file.size > ASSET_FILE_LIMIT) throw new Error(`${file.name} is larger than 512 MiB, so it wasn't added. The card is unchanged.`);
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (e) {
    throw new Error(`${file.name} couldn't be read, so the card is unchanged: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function AssetRow({ id, index, count, asset, preview, main, readOnly, onNote }: {
  onNote: (note: string) => void; id: CardId; index: number; count: number; asset: JsonObject; preview: Preview | undefined; main: boolean; readOnly: boolean;
}) {
  const workspace = useWorkspace();
  const [viewing, setViewing] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  // The picture went away (an undo, a removed file): the dialog closes and does not reopen when it comes back.
  const hasBytes = preview?.bytes !== undefined;
  useEffect(() => { if (!hasBytes) setViewing(false); }, [hasBytes]);
  const commitPlain = useFreshEdit(id);
  const commit: typeof commitPlain = (build, label) => { onNote(""); return commitPlain(build, label); };
  const { error, run: runPlain } = useRun();
  // Any asset action clears the extension note; a replace sets it again when it finishes.
  const run: typeof runPlain = (fn) => { onNote(""); return runPlain(fn); };
  const p = (...rest: (string | number)[]) => pointer("data", "assets", index, ...rest);
  const set = (key: string, label: string) => (v: string) => commit((card) => assetFieldOps(card, index, key, v === "" ? undefined : v), label);
  const setRequired = (key: string, label: string) => (v: string) => commit((card) => assetFieldOps(card, index, key, v), label);
  const setLicense = (part: "id" | "url") => (v: string) => commit((card) => {
    const now = { ...dictOf(assetsOf(card)[index]?.license) };
    if (v === "") delete now[part];
    else now[part] = v;
    return assetFieldOps(card, index, "license", Object.keys(now).length ? now : undefined);
  }, "Edit asset licence");
  const type = text(asset.type);
  const name = text(asset.name) || `Asset ${index + 1}`;
  const lang = text(asset.lang);
  const ext = text(asset.ext);
  const license = dictOf(asset.license);
  const typeOptions = [...(ASSET_TYPES.includes(type as (typeof ASSET_TYPES)[number]) ? [] : [{ value: type, label: type || "(none)" }]),
    ...ASSET_TYPES.map((t) => ({ value: t, label: t }))];
  const replace = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void run(async () => { onNote((await workspace.replaceAssetFile(id, index, await readPicked(file))).map((c) => c.message).join(" ")); });
  };
  const uri = text(asset.uri);
  return (
    <li className="asset-row" role="group" aria-label={`${name} (${type || "asset"})`} data-path={p()}>
      <div className="asset-preview">
        {preview === undefined ? <span className="hint">{uri.startsWith("https://") || uri.startsWith("http://") ? "A file on the web (not loaded)" : "No preview"}</span>
          : preview.bytes === undefined ? <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
          : (
            <button type="button" className="picture-open" aria-label={`View ${name} full size`} onClick={(e) => { setOpener(e.currentTarget); setViewing(true); }}>
              <img src={preview.url} alt={text(asset.alt) || name} width={96} height={96} />
            </button>
          )}
        {preview?.bytes !== undefined && (
          <PictureDialog open={viewing} onOpenChange={setViewing} opener={opener} bytes={preview.bytes} type={preview.type} label={`${name} (${type || "asset"})`} />
        )}
      </div>
      <div className="asset-fields">
        {main && <p className="badge">Main icon</p>}
        {error && <p role="alert">{error}</p>}
        <SelectInput label="Type" path={p("type")} value={type} options={typeOptions} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => assetFieldOps(card, index, "type", v), "Set asset type"))} />
        <TextInput label="Name" path={p("name")} value={text(asset.name)} readOnly={readOnly} onCommit={setRequired("name", "Rename asset")} />
        <TextInput label="Extension" path={p("ext")} value={ext} readOnly={readOnly} onCommit={(v) => setRequired("ext", "Set asset extension")(v.toLowerCase())} />
        {ext !== "" && !/^[a-z0-9]+$/.test(ext) && <p className="inline-error">An extension is lowercase letters and digits, without the dot.</p>}
        <p className="field" data-path={p("uri")}><span className="field-label">File</span> <code>{uri.startsWith("data:") ? "data: (inline)" : uri}</code></p>
        <TextInput label="Language (BCP 47)" path={p("lang")} value={lang} readOnly={readOnly}
          onCommit={(v) => set("lang", "Set asset language")(v === "" ? "" : (languageTag(v) ?? v))} />
        {lang !== "" && languageTag(lang) === null && <p className="inline-error">"{lang}" isn't a language tag (such as en or zh-Hant).</p>}
        <TextInput label="Variant of (asset name)" path={p("variant_of")} value={text(asset.variant_of)} readOnly={readOnly} onCommit={set("variant_of", "Set variant of")} />
        <TextInput label="Alt text" path={p("alt")} value={text(asset.alt)} readOnly={readOnly} onCommit={set("alt", "Edit alt text")} />
        <SelectInput label="Rating" path={p("rating")} value={text(asset.rating)} options={RATINGS} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => assetFieldOps(card, index, "rating", v === "" ? undefined : v), "Set asset rating"))} />
        <TextInput label="Credit" path={p("credit")} value={text(asset.credit)} readOnly={readOnly} onCommit={set("credit", "Edit credit")} />
        <TextInput label="Licence (SPDX id)" path={p("license", "id")} value={text(license.id)} readOnly={readOnly} onCommit={setLicense("id")} />
        <TextInput label="Licence URL" path={p("license", "url")} value={text(license.url)} readOnly={readOnly} onCommit={setLicense("url")} />
        <div className="tab-actions">
          <button type="button" disabled={readOnly || index === 0} onClick={() => void run(() => commit((card) => moveAssetOps(card, index, index - 1), "Move asset"))}>Move up</button>
          <button type="button" disabled={readOnly || index === count - 1} onClick={() => void run(() => commit((card) => moveAssetOps(card, index, index + 1), "Move asset"))}>Move down</button>
          {type === "icon" && !main && !isVariant(asset) && (
            <button type="button" disabled={readOnly} onClick={() => void run(() => commit((card) => mainIconOps(card, index), "Set main icon"))}>Set as main icon</button>
          )}
          <label className={`button${readOnly ? " disabled" : ""}`}>
            Replace file…
            <input type="file" className="visually-hidden" aria-label={`Replace the file of ${name}`} disabled={readOnly} onChange={replace} />
          </label>
          <button type="button" disabled={readOnly} onClick={() => void run(() => workspace.removeAsset(id, index))}>Remove</button>
        </div>
        {isObject(asset.localizations) && <p className="hint">Translated alt texts are edited in Raw JSON.</p>}
      </div>
    </li>
  );
}

/** Spec §5.1 Assets (V4 §7): per asset a preview, its fields, replace, remove, reorder and "set as main icon"; add
 * picks a file that becomes an embedded binary. Removed files stay in the workspace until an export leaves them out. */
export function AssetsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const [newType, setNewType] = useState<string>("other");
  const [note, setNote] = useState("");
  const assets = record ? assetsOf(record.card) : [];
  const previews = usePreviews(id, assets, record?.summary.imageRev ?? 0);
  if (!record) return <p role="status">Loading…</p>;
  const main = mainIndex(assets);
  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setNote("");
    if (file) void run(async () => workspace.addAsset(id, { name: file.name, bytes: await readPicked(file), type: newType }));
  };
  return (
    <div className="assets-tab" data-path={ASSETS}>
      {!hasList(record.card) && <p className="hint">This card has no assets list, which means the default icon (V4 §7.1).</p>}
      {error && <p role="alert">{error}</p>}
      {note !== "" && <p role="status" className="hint">{note}</p>}
      {assets.length === 0 ? <p className="empty">No assets.</p> : (
        <ul className="asset-rows">
          {assets.map((a, i) => <AssetRow key={`${text(a.uri)}#${i}`} onNote={setNote} id={id} index={i} count={assets.length} asset={a} preview={previews[i]} main={i === main} readOnly={readOnly} />)}
        </ul>
      )}
      <div className="field-row">
        <SelectInput label="Type of the new asset" path={ASSETS} value={newType} options={ASSET_TYPES.map((t) => ({ value: t, label: t }))}
          readOnly={readOnly} onChange={(v) => setNewType(v)} />
        <label className={`button${readOnly ? " disabled" : ""}`}>
          Add a file…
          <input type="file" className="visually-hidden" aria-label="Add a file as an asset" disabled={readOnly} onChange={add} />
        </label>
      </div>
      <p className="hint">Files up to 512 MiB. A removed asset's file stays in the workspace (undo brings it back) and is left out of the next export.</p>
    </div>
  );
}
