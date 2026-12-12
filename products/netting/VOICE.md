# Netting core — Voice Spec (speech services and talk-through agent)

2026-12-12 · Grant (planning chat). **Status:** draft v2, part of Netting core (Run 1, Grant 2026-12-12). Netting core has no full brief in the repo yet; this file covers only its speech services and is written to drop into that brief. Lines marked (A) are assumptions until Grant answers; component picks are Draft until Grant settles the tech stack. Placeholders: Netting host `[netting-host]`, port `[netting-port]`.

## Goal

Netting core is the AI of the ecosystem. This spec adds its **speech services**: transcribing recordings, and a **voice agent** you can talk with live from Hoard. The first use is the **talk-through**: you point it at an open-issues file in Jolt, and it walks you through each issue by voice, asks the question, confirms your answer and writes it back into the file.

**Roles (Grant, 2026-12-12)**

| Part | Role in voice |
| --- | --- |
| **Netting core** | The AI: runs speech-to-text, the language model call, text-to-speech and the agent's logic on the Netting host |
| **Frag** | The use case and the storage for contextual AI: every talk-through is saved as a Frag session (audio, transcript, summary, decisions) |
| **Distill** | A user of the agent, for editing context: you write and edit the issues file in Distill; the agent's answers land in that same file |
| **Hoard** | The voice client on phone and iPad: mic, speaker, Talk through button, live captions |
| **Jolt** | Stores the issues file and the session files; normal Jolt writes and conflict window |

**Rules (Grant, 2026-12-12)**

- **Self-hosted only.** Audio never leaves the Netting host. No ElevenLabs or any other voice vendor, and no option for one.
- **All AI goes through Netting core** for every app (Grant 2026-12-12). The only exception is offline use: with no Netting host, an app may call Claude directly if the user connected it on that device; otherwise AI actions are hidden. The voice agent has no offline mode.
- **No new provider options** beyond what is already decided: the language-model step uses Netting core's configured AI service (Claude, ChatGPT or a local model, as decided for Netting); nothing else gets a provider setting until Grant chooses the tech stack.

**Success criteria (first pass)**

1. From Hoard, Talk through on an issues file starts speaking the first open issue within 3 s (A).
2. The agent starts its reply within 1.5 s of you finishing a sentence (A), and stops talking when you interrupt.
3. Every answer is confirmed aloud ("O6: Merge. Correct?") before it is written; nothing is written on a "no".
4. Answers land in an Answers section appended to the same file, through a normal Jolt write; the pasted text is never changed; Distill and every PC see them within 5 s.
5. Closing Hoard or losing signal never loses an answer that was confirmed; the session can resume at the next open issue.
6. Each session is saved as a Frag session: audio, timed transcript, summary, and the list of what was decided, deferred or flagged.
7. A recording sent for transcription (Distill T16) returns a timed transcript; the job finishes even if the sender goes offline.
8. No audio, transcript or issue text leaves the Netting host, except the text sent to the configured AI service for the language-model step (the Netting AI rule, O10 in Distill).

## Workflow (talk-through)

1. **Prepare.** Paste the open questions into a note in Distill (or any `.md` file in Jolt), straight from a Claude session or another file. No set format.
2. **Start.** In Hoard, open the file from Jolt and tap **Talk through**, then pick **Push to talk** or **Call**. Netting core extracts the issue list and confirms it with you.
3. **Walk the list.** The agent reads the first open issue and its options, listens, asks one follow-up if the answer is unclear, then confirms it in one sentence.
4. **Commands you can say at any time:** "next", "back", "skip" (left open), "come back to this" (deferred), "add a note: …", "read the options again", "stop".
5. **Write back.** On "yes", the agent adds the answer (and any note) to the file's Answers section and moves on.
6. **Finish.** At the end (or on "stop"), the agent reads a short summary: answered, deferred, still open. The Frag session is saved, and the file shows a link to it.

## Issues file (any format)

**The file has no set format** (Grant 2026-12-12): it is usually copied and pasted from a Claude session or another `.md` file, so it can be a table, numbered questions, headings, bullets or plain paragraphs. Netting core works it out:

1. **Extract.** At session start, Netting core sends the file to the AI service and gets back a list of issues: a short label, the question, and the options if the text gives any, in the file's own order. It never invents an issue or an option the text doesn't contain.
2. **Confirm the list.** The agent says (or shows) "I found 7 open questions; the first is …" and you can say "that's right", "skip number 3" or "you missed one about …" before it starts.
3. **Leave the pasted text alone.** Answers are not written into the pasted text, whose shape is unknown. They go in an **Answers** section appended at the end of the same file (A):

```markdown
## Answers (talk-through 2026-12-12 10:40)
1. **Cloud AI and Shared notes**: Same as the Netting AI; no extra gate. Note: revisit for customers.
2. **Issues file format**: Deferred.
```

- Each answer line repeats the issue's label so it reads on its own in Distill, Obsidian or a Claude session.
- A second talk-through on the same file adds a new dated Answers section and skips issues already answered there (A).
- The extracted list is kept in the session (`issues.json` in the Frag session) so a dropped call resumes on the same list.
- Writes use the Jolt contract with `If-Match`. If you edited the file on a PC during the call, writing stops, the agent tells you, and the answer stays in the session until the Jolt conflict window resolves it on a PC (A).

## Talk modes (Grant 2026-12-12)

| Mode | How you talk | How the agent answers | Use |
| --- | --- | --- | --- |
| **Push to talk** | Hold the button in Hoard, speak, release | **Text on screen**: the issue, its options, your transcribed answer and the agent's reply, like a chat | Quiet places, reviewing while reading, checking wording |
| **Call** | **Hands-free**: the mic stays open for the whole session; the agent knows when you stop talking and you can interrupt it | **Spoken**, with live captions | Driving, walking a site, hands busy |

You can switch modes mid-session; the session, its issue list and the answers carry over (A). Push to talk needs speech-to-text and the AI service only (no text-to-speech).

## Architecture

| Part | Where | Draft pick | Job |
| --- | --- | --- | --- |
| Speech service | Netting host, beside Netting core, as its own service (A) | Python service (the voice tools are Python) | Hosts everything below; one GPU, one queue |
| Speech-to-text | GPU | **NVIDIA Parakeet TDT 0.6B v3** (decided, Distill O19) | Streaming for the live agent; batch jobs for recordings |
| Turn detection | CPU | Silero VAD (A) | Knows when you stopped talking; lets you interrupt |
| Language model | Netting core's AI service | As configured for Netting (Claude, ChatGPT or local) | Reads the issue, judges the answer, chooses the next line, calls tools |
| Text-to-speech | GPU or CPU | **Kokoro-82M** (Draft) | The agent's voice; one fixed voice (A) |
| Orchestration | Speech service | **Pipecat** (Draft) | Streams audio in and out, wires the pieces, handles barge-in and tool calls |
| Transport | Hoard ↔ host over the tailnet | WebRTC (Pipecat's small WebRTC transport) (A) | Low-latency audio; HTTPS from the private CA so phones allow the mic |
| Agent logic | Speech service | Netting core code | Issue walker: state machine over the file plus the tools below |

**Agent tools** (the only actions the language model can take): `extract_issues()`, `read_issue(id)`, `next_open()`, `previous()`, `set_answer(id, text)` (after a spoken yes), `add_note(id, text)`, `defer(id)`, `summary()`, `end_session()`. No file access beyond the one issues file; no other tools in v1.

**Hardware:** the Netting host's GPU (BOXX RTX A4000, 16 GB) holds Parakeet and Kokoro with room to spare (A). A local language model is the heavy part and follows the separate local-AI decision (Nemotron, RTX 3090).

## Netting core APIs (Draft, not yet approved by Grant)

Base `https://[netting-host]:[netting-port]/v1`.

| Area | Calls |
| --- | --- |
| Status | `GET /speech/status` → `{ stt: "parakeet-tdt-0.6b-v3" \| null, tts: "kokoro-82m" \| null, agent: true \| false }` |
| Transcription | `POST /transcribe { path, language?: auto }` → `{ jobId }` · `GET /jobs/{jobId}` → `queued \| running \| done \| failed` · change-feed event `transcript.done { path, transcriptPath }` (used by Distill T16) |
| Talk-through | `POST /voice/sessions { kind: "talkthrough", path, mode: push_to_talk \| call }` → `{ sessionId, webrtcOffer }` · `POST /voice/sessions/{id}/answer` (WebRTC answer) · `POST /voice/sessions/{id}/end` · `GET /voice/sessions/{id}` → state (current issue, answered, deferred) |
| Mode switch | `POST /voice/sessions/{id}/mode { mode }` |
| Push to talk | Hoard sends each held clip on the session's WebRTC audio track with start/stop marks on the data channel; replies come back as text only (A) |
| Captions | WebRTC data channel: `{ speaker: agent \| user, text, final }` for Hoard's live captions |
| Frag record | On end, Netting core writes a Frag session through Frag's storage: `audio.opus`, `transcript.md` (timed), `summary.md`, `issues.json` (the extracted list), `decisions.json`, and a back-link to the issues file |

## Data model

```
VoiceSession   id, kind: talkthrough, mode: push_to_talk | call, issuesPath, startedAt, endedAt?, state: live | paused | ended,
               currentIssueId, answered[], deferred[], fragSessionId
IssueEntry     n, label, question, options[], sourceExcerpt, answer?, notes?, status: open | answered | deferred   // extracted, never written into the pasted text
Turn           sessionId, speaker: agent | user, text, startMs, endMs
PendingWrite   sessionId, issueId, field: answer | notes, text, confirmedAt, written: bool   // kept until the Jolt write succeeds
TranscribeJob  id, path, state, transcriptPath?, error?
```

## Build phases and task board

| ID | Task | Acceptance check | Depends on | Status |
| --- | --- | --- | --- | --- |
| V1 | Speech service scaffold on the host: GPU check, model download at install, `/speech/status` | Status reports each model; service restarts cleanly | — | Not started |
| V2 | Transcription jobs (Parakeet, ffmpeg convert, queue, change-feed event) | m4a and webm fixtures transcribe with timestamps; job survives client disconnect | V1 | Not started |
| V3 | Text-to-speech (Kokoro) | A test sentence renders under 300 ms on the host GPU (A) | V1 | Not started |
| V4 | Live pipeline: WebRTC in/out, VAD, streaming STT, LLM, TTS, barge-in (Pipecat) | Scripted test client: reply starts under 1.5 s; interrupt stops speech under 300 ms (A) | V2, V3 | Not started |
| V5 | Issue extraction and Answers writer | 20 invented fixture files in mixed shapes (tables, numbered lists, headings, Claude replies): extracted lists match the expected ones with no invented issues; writer only appends the Answers section | — | Not started |
| V6 | Talk-through agent: list confirm, issue walker, tools, confirm, commands; Push to talk (text replies) and Call (spoken) modes, mode switch | Scripted sessions in both modes answer, defer, skip and go back correctly; switching mode keeps state; no write without a yes | V4, V5 | Not started |
| V7 | Session record to Frag storage, resume | Ended session appears as a Frag session; a dropped call resumes at the next open issue with no lost confirmed answer | V6 | Not started |
| V8 | Hoard client contract + fake client for tests | Contract doc and a test client used by V4–V7; Hoard builds the real screen in its own run | V4 | Not started |
| V9 | Handoff | `HANDOFF.md` for Netting core voice matches the board | All | Not started |

Distill T16 (audio recorder) needs only V1 and V2.

## Rules for every task

- Self-hosted only: no network call carrying audio leaves the Netting host; tests assert it.
- No provider settings beyond the already-decided AI service setting.
- The agent writes nothing to a file without a spoken yes for that answer; a confirmed answer is never dropped (kept in `PendingWrite` until written).
- Licences compatible with Netting core's AGPLv3 + dual licensing; model weights are downloaded at install, not stored in the repository.
- No real issue content, customer data or voices in the repository; fixtures are invented.

## Open questions for Grant

- [x] V-O1 (Grant 2026-12-12): yes. Netting core does all AI processing for every app. With no Netting host, AI actions show only if the device is connected to Claude; otherwise they are hidden. Voice and transcription need the host, so they are unavailable offline.
- [x] V-O2 (Grant 2026-12-12): no set format; the file is pasted from a Claude session or another `.md` file. Netting core extracts the issues; answers go in an appended Answers section (A).
- [x] V-O3 (Grant 2026-12-12): both. Push to talk shows text; Call is hands-free and spoken.
- [x] V-O4 (Grant 2026-12-12): in Netting core's Run 1. Netting core's own brief (not yet written) takes V1–V9 onto its board.
