// SPDX-License-Identifier: AGPL-3.0-only
// The fake transcriber for T16 (Lydia): what the fake Netting host writes when a transcription job is done. Invented timestamped text, a pure function of the audio's path.
// No model, no real audio is read. Contract: test/T16-CONTRACT.md "The fake host".
export const TRANSCRIPT_MARK = "FAKE-TRANSCRIPT";
export const FAKE_MODEL = "parakeet-tdt-0.6b-v3";
const base = (p: string) => p.split("/").pop() ?? p;
/** The text of `<audio>.transcript.md`: a heading and three timestamped lines. */
export const fakeTranscript = (audioPath: string): string =>
  `# Transcript of ${base(audioPath)}\n\n[00:00] ${TRANSCRIPT_MARK}: the guide steps in at roller fourteen.\n[00:06] ${TRANSCRIPT_MARK}: speed is not the cause, jams happen at both speeds.\n[00:13] ${TRANSCRIPT_MARK}: add a two inch lead-in before the merge.\n`;
export const transcriptPathOf = (audioPath: string): string => `${audioPath}.transcript.md`;
