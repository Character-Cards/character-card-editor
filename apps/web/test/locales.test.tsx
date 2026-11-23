import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { entryBaseHash, fingerprint, getAt, validate, type Json, type JsonObject } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { LocalesTab } from "../src/editor/locales/LocalesTab.tsx";
import { markCardOps } from "../src/editor/locales/translations.ts";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { setDeep } from "../src/editor/ops.ts";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

const BASE = {
  language: "en", description: "Old", alternate_greetings: ["Hi", "Yo"],
  localizations: {
    fr: {
      description: "Vieux", alternate_greetings: ["", "Salut"],
      meta: { origin: "author", base_hashes: { description: fingerprint("Old"), alternate_greetings: ["", fingerprint("Old yo")] } },
    },
  },
};

async function setup(data: Record<string, unknown> = BASE) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <LocalesTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("setDeep", () => {
  const card: JsonObject = { data: { localizations: { fr: { user_pov: { role: "x" } } } } };
  test("writes the leaf, or the first missing object; removal prunes down to `keep`", () => {
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], "y", 3)).toEqual([{ op: "add", path: "/data/localizations/fr/user_pov/role", value: "y" }]);
    expect(setDeep(card, ["data", "localizations", "fr", "voice", "accent"], "z", 3)).toEqual([{ op: "add", path: "/data/localizations/fr/voice", value: { accent: "z" } }]);
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], undefined, 3)).toEqual([{ op: "remove", path: "/data/localizations/fr/user_pov" }]);
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], "x", 3)).toEqual([]);
    expect(setDeep(card, ["data", "localizations", "de", "name"], undefined, 3)).toEqual([]);
    expect(tabForPath("card", "/data/localizations/fr/description")).toBe("locales");
    expect(tabForPath("card", "/data/language")).toBe("locales");
  });
});

describe("Locales tab", () => {
  test("add a locale: the tag is checked and written in its usual case", async () => {
    const { workspace, id, user } = await setup();
    const input = await screen.findByRole("textbox", { name: "New locale" });
    await user.type(input, "english!{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't a language tag/);
    await user.clear(input);
    await user.type(input, "FR{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("There is already a fr locale.");
    await user.clear(input);
    await user.type(input, "EN{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/is the base language/);
    await user.clear(input);
    await user.type(input, "pt-br");
    await user.click(screen.getByRole("button", { name: "Add locale" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/pt-BR")).toEqual({}));
    expect(await screen.findByRole("group", { name: "Locale pt-BR" })).toBeTruthy();
  });

  test("a translated field writes its locale path; emptying it removes the field but keeps the locale", async () => {
    const { workspace, id, user } = await setup({ ...BASE, localizations: { de: {} } });
    const pane = await screen.findByRole("group", { name: "Locale de" });
    await user.type(within(pane).getByRole("textbox", { name: "de Name" }), "Vee DE");
    await user.type(within(pane).getByRole("textbox", { name: "de User's role" }), "Gast");
    await user.click(within(pane).getByRole("textbox", { name: "de Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de")).toEqual({ name: "Vee DE", user_pov: { role: "Gast" } }));
    await user.clear(within(pane).getByRole("textbox", { name: "de Name" }));
    await user.clear(within(pane).getByRole("textbox", { name: "de User's role" }));
    await user.click(within(pane).getByRole("textbox", { name: "de Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de")).toEqual({}));
  });

  test("stale markers follow the base text; Mark as up to date re-hashes that field in one undoable edit", async () => {
    const { workspace, id, user } = await setup();
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    const field = () => pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/description"]')!;
    expect(within(field()).getByText("Up to date")).toBeTruthy();
    await workspace.edit(id, [{ op: "replace", path: "/data/description", value: "New" }], "Edit description");
    await waitFor(() => expect(within(field()).getByText("Out of date: the base text changed")).toBeTruthy());
    await user.click(within(field()).getByRole("button", { name: "Mark fr Description as up to date" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/description")).toBe(fingerprint("New")));
    expect(await at(workspace, id, "/data/localizations/fr/description")).toBe("Vieux");
    await waitFor(() => expect(within(field()).getByText("Up to date")).toBeTruthy());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/description")).toBe(fingerprint("Old"));
  });

  test("greetings are translated by index, with a fingerprint each", async () => {
    const { workspace, id, user } = await setup();
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    const second = pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/alternate_greetings/1"]')!;
    expect(within(second).getByText("Out of date: the base text changed")).toBeTruthy();
    await user.click(within(second).getByRole("button", { name: "Mark fr Alternate greeting 2 as up to date" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/alternate_greetings")).toEqual(["", fingerprint("Yo")]));
    typeCode("fr Alternate greeting 1", "Bonjour");
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/alternate_greetings")).toEqual(["Bonjour", "Salut"]));
    const first = pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/alternate_greetings/0"]')!;
    await waitFor(() => expect(within(first).getByText("No fingerprint: state unknown")).toBeTruthy());
  });

  test("without an origin, fingerprints can't be recorded; choosing one allows it", async () => {
    const { workspace, id, user } = await setup({ ...BASE, localizations: { de: { description: "Alt" } } });
    const pane = await screen.findByRole("group", { name: "Locale de" });
    const mark = within(pane).getByRole<HTMLButtonElement>("button", { name: "Mark de Description as up to date" });
    expect(mark.disabled).toBe(true);
    await user.selectOptions(within(pane).getByLabelText("Made by"), "machine");
    await waitFor(() => expect(mark.disabled).toBe(false));
    await user.click(mark);
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de/meta")).toEqual({ origin: "machine", base_hashes: { description: fingerprint("Old") } }));
  });

  test("remove a locale; the last one takes localizations with it; the base language is normalised", async () => {
    const { workspace, id, user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Remove locale fr" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations")).toBeUndefined());
    const lang = screen.getByRole("textbox", { name: "Base language (BCP 47)" });
    await user.clear(lang);
    await user.type(lang, "en-gb{Enter}");
    await user.click(screen.getByRole("textbox", { name: "New locale" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/language")).toBe("en-GB"));
    await workspace.undo(id);
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/localizations/fr/description")).toBe("Vieux");
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(BASE), "vee.json");
    await renderReadOnly(workspace, <LocalesTab id={id} />);
    await screen.findByRole("group", { name: "Locale fr" });
    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox")) {
      if (t.tagName === "INPUT") expect((t as HTMLInputElement).readOnly).toBe(true);
      else expect(t.getAttribute("contenteditable")).toBe("false");
    }
  });
});

describe("Entry translations", () => {
  const entry = { id: "castle", keys: ["castle"], content: "@@depth 2\n\nA castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
  const book = (localizations: unknown) => ({ character_book: { extensions: {}, entries: [{ ...entry, localizations }] } });

  test("an entry translation shows its stale state; Mark as up to date re-hashes it; add and remove", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(book({ fr: { content: "Un château.", keys: ["château"], base_hash: entryBaseHash(entry) } })), "vee.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    const user = userEvent.setup();
    const fr = await screen.findByRole("group", { name: "Translation fr" });
    expect(within(fr).getByText("Up to date")).toBeTruthy();
    // Decorators are not part of the base text: moving the entry elsewhere doesn't make the translation stale.
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/0/content", value: "@@depth 5\n\nA castle." }], "Depth");
    await new Promise((r) => setTimeout(r, 50));
    expect(within(screen.getByRole("group", { name: "Translation fr" })).getByText("Up to date")).toBeTruthy();
    await workspace.edit(id, [{ op: "add", path: "/data/character_book/entries/0/keys/-", value: "keep" }], "Add key");
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Translation fr" })).getByText("Out of date: the base text changed")).toBeTruthy());
    await user.click(within(screen.getByRole("group", { name: "Translation fr" })).getByRole("button", { name: "Mark the fr translation as up to date" }));
    const fresh = (await at(workspace, id, "/data/character_book/entries/0")) as JsonObject;
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/fr/base_hash")).toBe(entryBaseHash(fresh)));
    await user.type(screen.getByRole("textbox", { name: "New translation" }), "DE{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/de")).toEqual({}));
    typeCode("de content", "@@depth 1\nEin Schloss.");
    expect(await screen.findByText(/must not begin with decorators/)).toBeTruthy();
    await user.type(within(await screen.findByRole("group", { name: "Translation de" })).getByRole("textbox", { name: "Add to de keys" }), "Schloss{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/de/keys")).toEqual(["Schloss"]));
    await user.click(screen.getByRole("button", { name: "Remove translation fr" }));
    await user.click(screen.getByRole("button", { name: "Remove translation de" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations")).toBeUndefined());
  });
});

describe("stale agrees with the lint rule", () => {
  const stale = (data: Record<string, unknown>, entries?: unknown[]) => {
    const card = v4Card(entries ? { ...data, character_book: { extensions: {}, entries } } : data) as JsonObject;
    return validate(card, "card").filter((d) => d.rule === "stale-translation");
  };
  const wrong = "0000000000000000";

  test("a differing fingerprint is out of date even when the translation is empty", async () => {
    const data = { ...BASE, description: "Base", localizations: { fr: { meta: { origin: "author", base_hashes: { description: wrong, alternate_greetings: ["", wrong] } } } } };
    expect(stale(data).map((d) => d.path)).toEqual(["/data/localizations/fr/description", "/data/localizations/fr/alternate_greetings/1"]);
    await setup(data);
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    for (const path of ["/data/localizations/fr/description", "/data/localizations/fr/alternate_greetings/1"]) {
      expect(within(pane.querySelector<HTMLElement>(`[data-path="${path}"]`)!).getByText("Out of date: the base text changed")).toBeTruthy();
    }
  });

  test("an entry translation with no content, or only additional keys, is out of date by its hash", async () => {
    const entry = { id: "c", keys: ["castle"], content: "A castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
    const entries = [{ ...entry, localizations: { fr: { base_hash: wrong }, de: { additional_keys: ["Burg"], base_hash: wrong } } }];
    expect(stale({}, entries)).toHaveLength(2);
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ character_book: { extensions: {}, entries } }), "vee.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    for (const tag of ["fr", "de"]) expect(within(await screen.findByRole("group", { name: `Translation ${tag}` })).getByText("Out of date: the base text changed")).toBeTruthy();
  });

  test("every lint path resolves to a rendered row; other fingerprints can be removed in one undo step", async () => {
    const data = {
      ...BASE,
      localizations: { fr: { description: "V", meta: { origin: "author", base_hashes: { description: fingerprint("Old"), nickname2: wrong, "voice.pitch": wrong, alternate_greetings: ["", "", "", wrong] } } } },
    };
    const paths = stale(data).map((d) => d.path);
    expect([...paths].sort()).toEqual(["/data/localizations/fr/alternate_greetings/3", "/data/localizations/fr/nickname2", "/data/localizations/fr/voice/pitch"]);
    const { workspace, id, user } = await setup(data);
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    for (const p of paths) expect(pane.querySelector(`[data-path="${p}"]`), p).toBeTruthy();
    await user.click(within(pane).getByRole("button", { name: "Remove fingerprint fr nickname2" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/nickname2")).toBeUndefined());
    await user.click(within(pane).getByRole("button", { name: "Remove fingerprint fr alternate_greetings[3]" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/alternate_greetings")).toBeUndefined());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/alternate_greetings")).toEqual(["", "", "", wrong]);
    expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/nickname2")).toBeUndefined();
  });

  test("Mark does nothing when the fresh card has no origin", async () => {
    const { workspace, id } = await setup({ ...BASE, localizations: { de: { description: "Alt" } } });
    expect(markCardOps((await workspace.card(id))!.card, "de", "description")).toEqual([]);
  });
});

describe("a __proto__ locale", () => {
  test("renders and edits as an own property, leaving the prototype alone", async () => {
    const workspace = await openWorkspace();
    const raw = JSON.stringify(v4Card({ language: "en" })).replace('"extensions":{}', '"extensions":{},"localizations":{"__proto__":{"description":"d"}}');
    const r = await workspace.importFiles([{ name: "vee.json", bytes: new TextEncoder().encode(raw) }]);
    const id = r.imported[0]!;
    await renderWithWorkspace(workspace, <LocalesTab id={id} />);
    const user = userEvent.setup();
    const pane = await screen.findByRole("group", { name: "Locale __proto__" });
    await user.type(within(pane).getByRole("textbox", { name: "__proto__ Name" }), "N");
    await user.click(within(pane).getByRole("textbox", { name: "__proto__ Nickname" }));
    await waitFor(async () => {
      const l = (((await workspace.card(id))!.card as JsonObject).data as JsonObject).localizations as JsonObject;
      expect(Object.hasOwn(l, "__proto__")).toBe(true);
      expect(Object.getOwnPropertyDescriptor(l, "__proto__")?.value).toEqual({ description: "d", name: "N" });
      expect(Object.getPrototypeOf(l)).toBe(Object.prototype);
    });
    expect(({} as { name?: string }).name).toBeUndefined();
  });
});

describe("base language", () => {
  test("refuses a tag equal to an existing locale", async () => {
    const { workspace, id, user } = await setup();
    const lang = await screen.findByRole("textbox", { name: "Base language (BCP 47)" });
    await user.clear(lang);
    await user.type(lang, "FR");
    await user.click(screen.getByRole("textbox", { name: "New locale" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("There is already a fr locale.");
    expect(alert.closest(".field-row")).toBeNull();
    expect(alert.previousElementSibling?.getAttribute("data-path")).toBe("/data/language");
    expect(await at(workspace, id, "/data/language")).toBe("en");
  });
});
