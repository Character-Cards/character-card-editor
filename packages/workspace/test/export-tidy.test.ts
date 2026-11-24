import { expect, test } from "vitest";
import { liftJson } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, v3Card } from "./fixtures.ts";

test("tidyMacros: the file is tidied, the preview lists it, the stored card is not", async () => {
  const doc = liftJson(v3Card()).doc;
  (doc.data as Record<string, unknown>).first_mes = "Hi {{User}}";
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([jsonFile("four.json", doc)]);
  const id = "id-1";
  const preview = await ws.previewExport(id, { format: "json", target: "v4", tidyMacros: true });
  expect(preview.some((c) => c.step === "write.tidy-macros" && c.path === "/data/first_mes")).toBe(true);
  const r = await ws.exportCards([id], { format: "json", target: "v4", provenance: false, tidyMacros: true });
  expect(JSON.parse(new TextDecoder().decode(r.files[0]!.bytes)).data.first_mes).toBe("Hi {{user}}");
  expect(((await ws.card(id))!.card.data as Record<string, unknown>).first_mes).toBe("Hi {{User}}");
  const off = await ws.exportCards([id], { format: "json", target: "v4", provenance: false });
  expect(JSON.parse(new TextDecoder().decode(off.files[0]!.bytes)).data.first_mes).toBe("Hi {{User}}");
});
