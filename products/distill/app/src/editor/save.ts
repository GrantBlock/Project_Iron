// SPDX-License-Identifier: AGPL-3.0-only
// What an autosave writes (T5): pure, no disk. The editor holds the note's body only; the front matter is kept by setBody
// and stamped by stampForSave (T2).
import { fileNameFor, newId, parseNote, setBody, stampForSave, titleOf } from "../model";

export interface SavePlan { bytes: Uint8Array; fileName: string }

const enc = new TextEncoder();

export function prepareSave(input: {
  body: string;
  current: Uint8Array | null;
  fileName: string | null;
  now: string;
  makeId?: () => string;
}): SavePlan | null {
  const makeId = input.makeId ?? (() => newId());
  if (input.current === null) {
    if (input.body === "") return null;
    // Stamp an empty note first, then set the body, so a body that starts with "---" is never read as front matter.
    const note = setBody(stampForSave(parseNote(enc.encode("")), input.now, makeId), input.body);
    return { bytes: note.raw.slice(), fileName: input.fileName ?? fileNameFor(titleOf(note, "Untitled.md")) + ".md" };
  }
  const note = parseNote(input.current);
  if (note.body === input.body) return null;
  const next = stampForSave(setBody(note, input.body), input.now, makeId);
  return { bytes: next.raw.slice(), fileName: input.fileName ?? fileNameFor(titleOf(next, "Untitled.md")) + ".md" };
}
