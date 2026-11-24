// The hand-built Voxta fixtures (phase 7 §7), made from the public field list (no real export was available; see
// the spec's §5). Run `node packages/core/test/helpers/voxta-fixtures.ts` to rewrite fixtures/apps/voxta/; the tests
// check the committed archives hold exactly the members this makes, in order and byte for byte (zip stores member
// times in local time, so the archive bytes themselves depend on the time zone they were made in).
import { mkdirSync, writeFileSync } from "node:fs";
import { zipSync, type Zippable } from "fflate";
import { makePng } from "./png.ts";

export const PKG = "5a0c1e2d-0000-4000-8000-000000000001";
export const MIRA = "6b1d2f3e-0000-4000-8000-000000000002";
export const TOMAS = "7c2e3a4f-0000-4000-8000-000000000003";
export const SHARED = "8d3f4b5a-0000-4000-8000-000000000004";
export const MIRA_BOOK = "9e4a5c6b-0000-4000-8000-000000000005";
export const SCENARIO = "af5b6d7c-0000-4000-8000-000000000006";
export const COLLECTION = "b06c7e8d-0000-4000-8000-000000000007";

const enc = (s: string) => new TextEncoder().encode(s);
const json = (v: unknown) => enc(`${JSON.stringify(v, null, 2)}\n`);
/** A JPEG's start and end markers around a JFIF header: enough for a file that is "a JPEG" by its bytes. */
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
export const WAV = enc("RIFF\x24\x00\x00\x00WAVEfmt ");

export const packageJson = {
  $type: "package", Id: PKG, Name: "Harbour Folk", Version: "1.0.0", Description: "Two people of Saltmarsh and what they know.",
  Creator: "ccedit fixtures", ExplicitContent: false, EntryResource: { Kind: 1, Id: MIRA }, ThumbnailResource: { Kind: 1, Id: MIRA },
  DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-04-02T08:30:15.1234567+02:00",
};

export const miraJson = {
  $type: "character", Id: MIRA, PackageId: PKG, Name: "Mira", Label: "Mira of the toll house", Version: "1.2",
  DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-04-02T08:30:15.1234567+02:00", ImportedFrom: "ccedit fixtures",
  Creator: "Fixture Maker", CreatorNotes: "Hand-built from the public field list.", Tags: ["harbour", "toll"],
  ExplicitContent: true, Culture: "en-US", Thumbnail: { RandomizedETag: "abc123", ContentType: "image/png" },
  Description: "Grey cloak, salt-stained boots. {{ char }} wears a brass key.",
  Personality: "Patient, with a dry humour.",
  Profile: "{{ char }} keeps the toll house on the causeway and knows every boat. {{ User }} is a traveller.",
  MessageExamples: "{{ user }}: Toll?\n{{ char }}: Two coppers.",
  Scenario: "High tide; {{ user }} waits at the toll house.",
  FirstMessage: "{{ char }} looks up. \"Tide's in.\"",
  AlternativeFirstMessages: ["\"Two coppers, {{ user }}.\"", "{{ if user_name }}Welcome back.{{ else }}Who goes there?{{ end }}"],
  SystemPrompt: "You are {{ char }}.", PostHistoryInstructions: "Stay in character.",
  Context: "The causeway floods twice a day.", Instructions: "Greet {{ user }} by name.",
  UserNameOverride: "Traveller", UserDescriptionOverride: "A stranger with a heavy pack.",
  TextToSpeech: [{ Voice: { label: "Mira", parameters: { VoiceBackend: "F5", Filename: "VoiceSamples/mira.wav" } }, Service: { ServiceName: "F5TTS", ServiceId: "svc-1" } }],
  Scripts: [{ Name: "index", Content: "export function trigger(e) {}" }], Augmentations: [], SystemPromptOverrideType: 0,
  ChatStyle: 1, EnableThinkingSpeech: false, NotifyUserAwayReturn: true, TimeAware: true, MaxTokens: 200, MaxSentences: 4,
  MemoryBooks: [MIRA_BOOK, SHARED], UseMemory: true, FavouriteColour: "teal",
};

export const tomasJson = {
  $type: "character", Id: TOMAS, PackageId: PKG, Name: "Tomas", Profile: "Tomas mends nets on the quay.",
  Personality: "Gruff.", FirstMessage: "Mind the nets.", Tags: ["harbour"], Culture: "harbour speak", MemoryBooks: [SHARED],
};

export const sharedBook = {
  $type: "book", Id: SHARED, PackageId: PKG, Name: "Saltmarsh", Description: "The town and its tides.", Version: "1.0",
  Creator: "ccedit fixtures", ExplicitContent: false, DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-03-02T10:00:00Z",
  Items: [
    { Id: "item-1", Keywords: ["causeway", "road"], Text: "The causeway floods at high tide; {{ user }} must wait.", Weight: 2, Deleted: false, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T10:00:00Z" },
    { Id: "item-2", Keywords: ["harbour"], Text: "The harbour silts up every spring.", Weight: 5, Deleted: false, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T10:00:00Z" },
    { Id: "item-3", Keywords: ["smugglers"], Text: "Nobody admits to knowing the smugglers.", Weight: 2, Deleted: true, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T11:00:00Z", DeletedAt: "2025-03-01T11:00:00Z" },
  ],
};

export const miraBook = {
  $type: "book", Id: MIRA_BOOK, PackageId: PKG, Name: "Mira's memories",
  Items: [{ Id: "item-4", Keywords: ["key"], Text: "{{ char }} lost the old key once.", Weight: 1 }],
};

export const scenarioJson = {
  $type: "scenario", Id: SCENARIO, Name: "Night crossing", Description: "{{ user }} must cross before the tide.",
  Roles: [{ Name: "Keeper", Description: "Keeps the toll house.", DefaultCharacterId: MIRA, EnabledOnStart: true }], MemoryBooks: [SHARED],
};

export const collectionJson = {
  $type: "collection", Id: COLLECTION, Name: "Harbour",
  Root: { Folders: [{ Name: "People", Items: [{ Resource: { Kind: 1, Id: MIRA } }, { Resource: { Kind: 1, Id: TOMAS } }], Folders: [] }] },
};

/** The members, in archive order (Tomas before Mira, so the entry character's move to the front shows). */
function members(withPackage: boolean): Zippable {
  return {
    ...(withPackage ? { "package.json": json(packageJson) } : {}),
    [`Characters/${TOMAS}/character.json`]: json(tomasJson),
    [`Characters/${TOMAS}/thumbnail.jpg`]: JPEG,
    [`Characters/${MIRA}/character.json`]: json(miraJson),
    [`Characters/${MIRA}/thumbnail.png`]: makePng(),
    [`Characters/${MIRA}/Assets/Avatars/Default/smile.png`]: makePng(),
    [`Characters/${MIRA}/Assets/VoiceSamples/mira.wav`]: WAV,
    [`Characters/${MIRA}/Assets/VoiceSamples/mira.wav.ref_text.txt`]: enc("Two coppers."),
    [`Characters/${MIRA}/Assets/Misc/old map.webp`]: enc("RIFF\x00\x00\x00\x00WEBP"),
    [`Books/${SHARED}/book.json`]: json(sharedBook),
    [`MemoryBooks/${MIRA_BOOK}/book.json`]: json(miraBook),
    [`Scenarios/${SCENARIO}/scenario.json`]: json(scenarioJson),
    [`Scenarios/${SCENARIO}/thumbnail.png`]: makePng(),
    [`Collections/${COLLECTION}/collection.json`]: json(collectionJson),
  };
}

/** A fixed date in every member, so the archives are the same bytes on every run. */
const MTIME = new Date("2025-04-02T00:00:00Z");

/** The fixture files by name: a .voxpkg with package.json, and Voxta's loose .zip export (the same, without it). */
export function voxtaFixtures(): Record<string, Uint8Array> {
  return {
    "harbour.voxpkg": zipSync(members(true), { mtime: MTIME }),
    "harbour-export.zip": zipSync(members(false), { mtime: MTIME }),
  };
}

if (import.meta.main) {
  const dir = new URL("../../../../fixtures/apps/voxta/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(voxtaFixtures())) writeFileSync(new URL(name, dir), bytes);
}
