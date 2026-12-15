// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes for the T16 tests (Lydia). Node side only. Contract: test/T16-CONTRACT.md. The audio files are a few made-up bytes (the tests never listen to them; only the fake
// microphone's own recordings are played).
import { SHARED, LOCAL, t4Seed } from "./t4-fixtures";
import type { T4Seed } from "./t4-fake-bridge";
import { ENABLED_TEXT } from "./t10-fixtures";

export { LOCAL, SHARED };
/** A Shared manual note (no `ai:` line): T4's Handbook. */
export const SHARED_NOTE = "Handbook.md";
/** A Shared AI-enabled note. */
export const SHARED_AI_NOTE = "Voice/AI jam notes.md";
/** A Local note. */
export const LOCAL_NOTE = "Line 3 guides.md";
/** A Shared note with an earlier recording and no transcript yet. */
export const OLD_NOTE = "Voice/Earlier recording.md";
export const OLD_AUDIO = "audio-2026-12-14-0800.webm";
export const OLD_TEXT = `# Earlier recording\n\nBefore.\n\n![[${OLD_AUDIO}]]\n\nAfter.\n`;
export const assetsOf = (note: string) => note.replace(/\.md$/i, "") + ".assets";
export const AUDIO_NAME = /^audio-\d{4}-\d\d-\d\d-\d{4}(-\d+)?\.(m4a|webm|ogg)$/;
export const TRANSCRIPT_MARK = "FAKE-TRANSCRIPT";

export function t16Seed(): T4Seed {
  const s = t4Seed();
  const shared = s.libraries.find((l) => l.id === SHARED.id)!.files;
  shared[SHARED_AI_NOTE] = ENABLED_TEXT.replace(/^id: .*\n/m, "id: 01JF3Z8K6Q2W9X7V4T0RMB5A2E\n");
  shared[OLD_NOTE] = OLD_TEXT;
  shared[`${assetsOf(OLD_NOTE)}/${OLD_AUDIO}`] = { base64: Buffer.from("fake audio bytes, not a real recording").toString("base64") };
  return s;
}
