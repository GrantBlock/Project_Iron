# Netting core

2026-12-12 · Grant (Distill planning chat). **Brief: `HANDOFF.md` and `SPEC.md` (2026-12-12; Grant: "use defaults" for C1–C28 and N1–N26; board approved).** Netting core is the AI of the ecosystem and the core service of Netting OS (A), which connects all the apps (`docs/app-roadmap.md`, last in the order). A run starts only once its brief (`START.md`) is here.

- **Icon:** `design/app-icons/Netting/`, black ink: white on black `#0B0B0A` outside the app (draft). Slate `#5C7474` belongs to Distill (Grant 2026-12-12).
- **Netting OS desktop (Grant 2026-12-12):** `desktop/` runs every prototype as an app in its own window (`desktop/README.md`; `./start.sh` or `Start Netting OS.cmd`, then http://localhost:8765/). It is the prototype base for Netting OS and holds the only repo copies of the Distill and Burst designs and the Netting OS taskbar boards.
- **Speech services and talk-through voice agent:** `VOICE.md` (draft v2). Its tasks V1–V9 go on Netting core's Run 1 board; the brief, when written, takes them over (Grant 2026-12-12).

## Roles (Grant 2026-12-12)

| Part | Role |
| --- | --- |
| **Netting core** | The AI for every app: language-model calls, speech-to-text, text-to-speech, the voice agent; runs on the Netting host |
| **Frag** | The use case and storage for contextual AI: each talk-through is saved as a Frag session |
| **Distill** | Edits context (issues files, notes); a user of the voice agent |
| **Hoard** | Voice client on phone and iPad; hosts Distill |
| **Jolt** | Stores files; owns the conflict window |

## AI rule for every app (Grant 2026-12-12)

- Netting core does **all AI processing** for Collide, Shatter, Frag, Jolt, Hoard and Distill.
- With no Netting host reachable, an app shows AI actions only if that device is connected to Claude directly; otherwise AI actions are hidden.
- Voice and transcription need the host: unavailable offline.
- The AI service is the host's configured one (Claude, ChatGPT or a local model). No other provider settings until Grant picks the tech stack.

**AI endpoint.** Draft (not yet approved by Grant): `POST https://[netting-host]:[netting-port]/v1/ai/run { action, input, ... }` → streamed text, using the host's configured AI service.

## .jolt file format (Grant 2026-12-12)

Source: Jolt SPEC, ".jolt file format rev 3" (Jolt's SPEC is not in this repo yet). This section covers only what Netting core, the Netting Agent and the shared packages must do; each app's own changes go in that app's plan.

- **What .jolt is (Grant 2026-12-12):** Netting's zip format. A common folder on the Netting OS packed as one zip; it can hold any files, and Jolt opens it like a folder. Two kinds: **generic** (no manifest or no `ownerApp`; a plain `.zip` counts as generic) and **app session** (`manifest.json` with `ownerApp` `"collide"` or `"frag"`).
- **Layout (Grant 2026-12-12):** `manifest.json` (format version, id, ownerApp, sourceDevice, sessionRef, created/modified, version, primary entry, `items[]`), `content/` (the app's source files), `assets/` (photos, snips, attachments), `preview/thumb.png`. Only multi-part work is saved as .jolt (markups, sessions, notes with assets); single `.md` and `.png` files stay plain.
- **New package `@netting/jolt-format` (Grant 2026-12-12):** Apache-2.0, next to `@netting/jolt-client`. Holds the .jolt reader and writer, the manifest schema (zod) and the export renderers.
- **One package everywhere (Grant 2026-12-12):** Collide, Frag, the Netting Agent and Netting core all use `@netting/jolt-format`, so .jolt files behave the same everywhere, offline included.
- **Version history (Grant 2026-12-12):** Netting core keeps version history for .jolt files. It is needed for the conflict choice **Update** (use the newest version; the replaced one stays in history). **Merge** combines the file lists; a file changed on both PCs is kept twice as `name (pc-2).ext`.
- **Exports (Grant 2026-12-12):** every app's Copy and Save to Downloads call one Jolt function, `export(itemId, target, purpose)`. Netting core runs exports for Hoard. The default format per content type is deferred (**J-F3**): the renderers are stubs until it is decided.
- **Item model (Grant 2026-12-12):** add `format: "jolt" | "plain"` and `ownerApp`. MIME type `application/vnd.netting.jolt+zip`.

## Changelog

- 2026-12-12: OPEN 1–8 and the Netting conflicts answered with defaults (`SPEC.md` §9).
- 2026-12-12: `HANDOFF.md` and `SPEC.md` added (Netting brief: components, ownership, build order, contracts per app, data model, desktop app screens, security, install, test plan; conflicts C1–C28, OPEN N1–N26).
- 2026-12-12: Netting OS desktop prototype added in `desktop/` (Grant's doc pack).
- 2026-12-12: stub created; `VOICE.md` added; AI rule, Draft AI endpoint and roles recorded (Grant 2026-12-12).
- 2026-12-12: .jolt section added: `@netting/jolt-format`, version history, exports for Hoard, item model fields and MIME type (Grant 2026-12-12).

## OPEN

**Answered 2026-12-12 (Grant: "use defaults"):** see `SPEC.md` §9b, N26. The list below is kept as written.

1. **Name.** Is "Netting core" the same thing as Netting OS, or one service inside it? This stub assumes a part of Netting OS (A).
2. **Talk-through record as .jolt.** Frag sessions are now .jolt (`ownerApp "frag"`). Does a talk-through's Frag session (`VOICE.md`, Frag record: `audio.opus`, `transcript.md`, `summary.md`, `issues.json`, `decisions.json`) become a Frag .jolt, and which files go in `content/` and which in `assets/`?
3. **Two conflict choices.** The Jolt conflict window decided the same day has **Save as a copy, Merge, Overwrite** (overwritten version to trash); .jolt conflicts have **Update, Merge** (replaced version to history). Are these one window with different buttons for .jolt, or should one replace the other? Does "trash" and "version history" mean the same store in Netting core?
4. **Version history scope.** Netting core keeps history for .jolt files. Does it also keep history for plain files, and how many versions or how long?
5. **`@netting/jolt-client`.** It is named as an existing package but is not in this repo. Where is it defined (Jolt SPEC?), and does `@netting/jolt-format` live in Netting core's folder or Jolt's?
6. **Licence.** `@netting/jolt-format` is Apache-2.0; `VOICE.md` says Netting core is AGPLv3 + dual licensing. Confirm the shared packages are Apache-2.0 while Netting core itself stays AGPLv3.
7. **Offline exports.** Netting core runs exports for Hoard. When the host is offline, do the PC apps run exports locally with the package (A), and does Hoard hide Copy/Save for .jolt items?
8. **AI endpoint.** Approve `POST /v1/ai/run` (Draft), and its `action` list.
