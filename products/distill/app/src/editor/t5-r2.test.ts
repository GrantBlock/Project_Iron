// SPDX-License-Identifier: AGPL-3.0-only
// Coder's unit tests (Hrongar, T5 review r1): line separators kept on save, flush surfacing a failed save, pasted image
// extensions and asset names. The UI side is covered by e2e/t5-round2.spec.ts and e2e-electron/t5-round2.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assetFileName, imageExtension, pasteImageName } from "./assets";
import { createAutosave } from "./autosave";
import { prepareSave } from "./save";
import { eolOf, toEditorText, toFileText } from "./workspace";
import { parseNote } from "../model";

const enc = new TextEncoder();
const dec = new TextDecoder();

describe("CRLF notes keep CRLF (review r1 must-fix 3)", () => {
  const FILE = "---\r\nid: 01JF3Z8K6Q2W9X7V4T0RMB5N1E\r\ncreated: 2026-12-12T15:04:00Z\r\nupdated: 2026-12-12T15:20:11Z\r\n---\r\n# T\r\nline one\r\nline two\r\n";

  it("CRLF in, one edit, CRLF out: only the edit and `updated` change", () => {
    const body = parseNote(enc.encode(FILE)).body;
    expect(eolOf(body)).toBe("\r\n");
    const editor = toEditorText(body);
    expect(editor).toBe("# T\nline one\nline two\n");
    const edited = editor.replace("line one", "line one\nnew line");
    const plan = prepareSave({ body: toFileText(edited, eolOf(body)), current: enc.encode(FILE), fileName: "T.md", now: "2026-12-13T09:00:00.000Z" })!;
    expect(dec.decode(plan.bytes)).toBe(FILE.replace("line one\r\n", "line one\r\nnew line\r\n").replace("2026-12-12T15:20:11Z", "2026-12-13T09:00:00.000Z"));
  });

  it("the unchanged text writes nothing", () => {
    const body = parseNote(enc.encode(FILE)).body;
    expect(prepareSave({ body: toFileText(toEditorText(body), eolOf(body)), current: enc.encode(FILE), fileName: "T.md", now: "2026-12-13T09:00:00.000Z" })).toBeNull();
  });

  it("an LF note stays LF; a mixed note takes the majority (A)", () => {
    expect(eolOf("a\nb\n")).toBe("\n");
    expect(eolOf("")).toBe("\n");
    expect(eolOf("a\r\nb\r\nc\n")).toBe("\r\n");
    expect(eolOf("a\r\nb\nc\n")).toBe("\n");
    expect(toFileText("a\nb", "\n")).toBe("a\nb");
  });
});

describe("autosave flush reports a failed save (review r1 must-fix 2)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("flush rejects with the save's error and stays dirty; a later flush that works resolves clean", async () => {
    const save = vi.fn<(t: string) => Promise<void>>().mockRejectedValueOnce(new Error("io: disk full")).mockResolvedValue(undefined);
    const a = createAutosave({ initial: "a", save });
    a.change("ab");
    await expect(a.flush()).rejects.toThrow("io: disk full");
    expect(a.dirty).toBe(true);
    expect(String(a.error)).toMatch(/disk full/);
    await a.flush();
    expect(a.dirty).toBe(false);
    expect(a.error).toBeNull();
  });

  it("a timer save that fails throws nothing, and the error is kept", async () => {
    const a = createAutosave({ initial: "a", save: () => Promise.reject(new Error("io: x")), delayMs: 10 });
    a.change("ab");
    await vi.advanceTimersByTimeAsync(20);
    expect(a.dirty).toBe(true);
    expect(String(a.error)).toMatch(/io: x/);
  });
});

describe("attachment names (review r1 items 5, 8)", () => {
  const now = new Date(2026, 11, 13, 9, 12);
  it("takes the pasted image's extension from its type", () => {
    expect(pasteImageName(now, [], "image/jpeg")).toBe("paste-2026-12-13-0912.jpg");
    expect(pasteImageName(now, [], "image/webp")).toBe("paste-2026-12-13-0912.webp");
    expect(pasteImageName(now, [], "image/gif")).toBe("paste-2026-12-13-0912.gif");
    expect(pasteImageName(now, ["paste-2026-12-13-0912.jpg"], "image/jpeg")).toBe("paste-2026-12-13-0912-2.jpg");
    expect(imageExtension("image/svg+xml")).toBe("svg");
    expect(imageExtension("image/x-unknown")).toBe("png");
    expect(imageExtension(undefined)).toBe("png");
  });
  it("drops embed-breaking characters and guards Windows device names", () => {
    expect(assetFileName("a]].png", [])).toBe("a.png");
    expect(assetFileName("x#1^[2].pdf", [])).toBe("x12.pdf");
    expect(assetFileName("CON.png", [])).toBe("_CON.png");
    expect(assetFileName("nul", [])).toBe("_nul");
    expect(assetFileName("console.png", [])).toBe("console.png");
  });
});
