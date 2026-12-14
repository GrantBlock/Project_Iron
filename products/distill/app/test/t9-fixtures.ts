// SPDX-License-Identifier: AGPL-3.0-only
// Invented clips, Frag sessions and Jolt picks for the T9 tests (Lydia). Node side only. Contract: test/T9-CONTRACT.md. Nothing real: the "secret" clip
// holds an obviously fake string, the devices are `pc-1` .. `pc-3`, the host is the fake Netting server on loopback (ISSUES 2).
import type { FakeClip, FakeFragSession } from "./fake-netting";
import { PNG_BLUE, PNG_RED } from "./t5-fixtures";
import type { FakePick } from "./fake-agent";

export { PNG_BLUE, PNG_RED };

/** The text of the clip Jolt flags as a secret. It is a made-up string, not a key. It must appear nowhere in the app. */
export const SECRET_TEXT = "FAKE-SECRET-clip-do-not-show-0000";
export const TEXT_CLIP = "Line 3 infeed: 42 ft/min @ 60 Hz, 1.5 HP gearmotor, 56C";
export const CODE_CLIP = "P0.04 = 60.0   ; max frequency, Hz\nP0.11 = 4.0    ; accel, s";
export const MD_CLIP = "## Next steps\n- Confirm drive frame\n- Send guide detail to shop\n\nSee [[Line 3 guides]] and **both** drawings.";
export const IMAGE_CAPTION = "Frag shot · infeed guide gap";
export const HOARD_CLIP = "Order 30 ft UHMW wear strip, 1/4 x 1-1/2 in";

const ago = (ms: number, now: number) => new Date(now - ms).toISOString();
const MIN = 60_000;

/** The host's clips, newest first, as the fake core lists them: 6 listable ones and one flagged secret (between the code and the markdown clip). */
export function hostClips(now = Date.now()): FakeClip[] {
  return [
    { id: "clip-text", kind: "text", text: TEXT_CLIP, app: "Collide", device: "pc-2", createdAt: ago(2 * MIN, now) },
    { id: "clip-image", kind: "image", text: IMAGE_CAPTION, mime: "image/png", dataBase64: PNG_RED.toString("base64"), app: "Frag", device: "pc-3", createdAt: ago(12 * MIN, now) },
    { id: "clip-code", kind: "code", text: CODE_CLIP, app: "Shatter", device: "pc-1", createdAt: ago(40 * MIN, now) },
    { id: "clip-secret", kind: "text", text: SECRET_TEXT, app: "Outlook", device: "pc-1", createdAt: ago(50 * MIN, now), secret: true },
    { id: "clip-md", kind: "markdown", text: MD_CLIP, app: "Collide", device: "pc-2", createdAt: ago(60 * MIN, now) },
    { id: "clip-image-2", kind: "image", text: "Second shot", mime: "image/png", dataBase64: PNG_BLUE.toString("base64"), app: "Frag", device: "pc-3", createdAt: ago(70 * MIN, now) },
    { id: "clip-hoard", kind: "text", text: HOARD_CLIP, app: "Hoard", device: "Hoard · phone", createdAt: ago(3 * 60 * MIN, now) },
  ];
}
/** Ids of the clips Distill may list, in the host's order. */
export const LISTABLE_IDS = ["clip-text", "clip-image", "clip-code", "clip-md", "clip-image-2", "clip-hoard"];
export const SECRET_ID = "clip-secret";

export const JAM_SUMMARY = [
  "Jams start at roller 14, where the side guide narrows about 3/8 in.",
  "Product yaws on the step and catches the next carton.",
  "",
  "Speed is not the cause: jams happen at 38 and 42 ft/min alike.",
].join("\n");
/** `JAM_SUMMARY` as the quote block Distill inserts: every line starts with "> " (a blank line with ">"). */
export const JAM_QUOTE = ["> Jams start at roller 14, where the side guide narrows about 3/8 in.", "> Product yaws on the step and catches the next carton.", ">", "> Speed is not the cause: jams happen at 38 and 42 ft/min alike."].join("\n");

export function fragSessions(): FakeFragSession[] {
  return [
    {
      id: "L3-jam",
      title: "Line 3 jam review",
      startedAt: "2026-12-11T14:05:00Z",
      endedAt: "2026-12-11T14:40:00Z",
      device: "pc-3",
      summary: JAM_SUMMARY,
      shots: [
        { id: "shot-1", name: "jam-shot-1.png", mime: "image/png", dataBase64: PNG_RED.toString("base64") },
        { id: "shot-2", name: "jam-shot-2.png", mime: "image/png", dataBase64: PNG_BLUE.toString("base64") },
      ],
    },
    { id: "L3-drive", title: "Drive sizing", startedAt: "2026-12-10T09:00:00Z", endedAt: "2026-12-10T09:20:00Z", device: "pc-2", summary: "Two horsepower is enough for the infeed.", shots: [] },
  ];
}

/** A Shared Jolt file and a Local one (design screen 6: files f1 and f6). */
export const PICK_SHARED: FakePick = { scope: "shared", path: "Drawings/Line 3/Line3_infeed_layout.pdf", name: "Line3_infeed_layout.pdf" };
export const PICK_LOCAL: FakePick = { scope: "local", path: "pc-1/Desktop/guide-measurements.xlsx", name: "guide-measurements.xlsx", device: "pc-1" };
/** The Markdown link each pick becomes: `[name](jolt://<scope>/<path>)`, each path segment percent-encoded (spaces as %20). */
export const LINK_SHARED = "[Line3_infeed_layout.pdf](jolt://shared/Drawings/Line%203/Line3_infeed_layout.pdf)";
export const LINK_LOCAL = "[guide-measurements.xlsx](jolt://local/pc-1/Desktop/guide-measurements.xlsx)";

/** Names the browser fake and the Electron app share: the note the integration tests work in, in "Plant Notes" (Local) and "Plant" (Shared). */
export const LOCAL_NOTE = "Line 3 guides.md";
export const SHARED_NOTE = "Handbook.md";
/** Reasons the disabled buttons give (matched, case-insensitive). */
export const NEEDS_AGENT = /agent/i;
export const NEEDS_HOST = /host/i;
