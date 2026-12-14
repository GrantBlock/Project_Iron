// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { Clip } from "../contract";
import { SAVE_FOLDER, canSaveToShared, saveFileName } from "./saveName";

// T6 acceptance (Lydia, written before the code): Save to Shared turns a clip into a file (ticket T6 item 3, A): the name comes
// from the first line of the text, else `clip-<time>.txt` / `.png`; always a safe single file name. Contract: test/T6-CONTRACT.md
// section 5 "src/clipboard/saveName.ts". Synthetic data only.

type In = Pick<Clip, "type" | "content" | "capturedAt">;
const AT = "2026-12-13T14:05:09.123Z";
const text = (content: string | undefined, type: Clip["type"] = "text"): In => ({ type, content, capturedAt: AT });
const name = (c: In, taken?: Iterable<string>): string => saveFileName(c, taken);

describe("SAVE_FOLDER", () => {
  it("is /Inbox in Shared (A: the prototype's 'Saved to Shared / Inbox')", () => {
    expect(SAVE_FOLDER).toBe("/Inbox");
  });
});

describe("saveFileName: from the first line", () => {
  it("uses the first line of a text clip and .txt", () => {
    expect(name(text("Pump curve notes\nsecond line"))).toBe("Pump curve notes.txt");
  });
  it("uses .md for a markdown clip and drops the heading marks", () => {
    expect(name(text("# Picker rules\n- Collide Recent", "markdown"))).toBe("Picker rules.md");
    expect(name(text("### Deep heading", "markdown"))).toBe("Deep heading.md");
  });
  it("keeps a # in a plain text clip (only markdown headings lose it)", () => {
    expect(name(text("# not a heading"))).toBe("# not a heading.txt");
    expect(name(text("Jolt flame #E25822"))).toBe("Jolt flame #E25822.txt");
  });
  it("skips blank lines and trims the line", () => {
    expect(name(text("\n\n  Hello  \nworld"))).toBe("Hello.txt");
    expect(name(text("\r\nWindows line\r\nnext"))).toBe("Windows line.txt");
  });
  it("replaces characters Windows forbids with a space and squeezes spaces", () => {
    expect(name(text("tailscale up --login-server https://netting.home:443"))).toBe("tailscale up --login-server https netting.home 443.txt");
    expect(name(text('a<b>c|d"e*f?g'))).toBe("a b c d e f g.txt");
    expect(name(text("tab\there\u0001x"))).toBe("tab here x.txt");
  });
  it("never lets a path through: no separators, no leading dots", () => {
    expect(name(text("../../etc/passwd"))).toBe("etc passwd.txt");
    expect(name(text("C:\\Users\\x\\file"))).toBe("C Users x file.txt");
    expect(name(text("/absolute/path"))).toBe("absolute path.txt");
  });
  it("trims dots and spaces from both ends of the name part", () => {
    expect(name(text("...hidden..."))).toBe("hidden.txt");
    expect(name(text("name. . "))).toBe("name.txt");
  });
  it("cuts a long first line to 60 characters and trims again", () => {
    expect(name(text("a".repeat(100)))).toBe(`${"a".repeat(60)}.txt`);
    const cutAtSpace = `${"b".repeat(59)} ${"c".repeat(30)}`;
    expect(name(text(cutAtSpace))).toBe(`${"b".repeat(59)}.txt`);
  });
  it("keeps non-ASCII letters", () => {
    expect(name(text("Prüfung Größe"))).toBe("Prüfung Größe.txt");
  });
  it("code uses .txt too (its first line, with * replaced)", () => {
    expect(name(text("SELECT * FROM jobs;"))).toBe("SELECT FROM jobs;.txt");
  });
});

describe("saveFileName: the fallback clip-<time>", () => {
  it("uses the capture time in UTC, as clip-YYYYMMDD-HHmmss, with .txt for text", () => {
    expect(name(text(""))).toBe("clip-20261213-140509.txt");
    expect(name(text("   \n\t "))).toBe("clip-20261213-140509.txt");
    expect(name(text(undefined))).toBe("clip-20261213-140509.txt");
  });
  it("uses .md for markdown and .png for images and snips", () => {
    expect(name(text("", "markdown"))).toBe("clip-20261213-140509.md");
    expect(name({ type: "image", capturedAt: AT })).toBe("clip-20261213-140509.png");
    expect(name({ type: "snip", capturedAt: AT })).toBe("clip-20261213-140509.png");
  });
  it("an image is always named by time, even if it carries text", () => {
    expect(name({ type: "image", content: "ignored", capturedAt: AT })).toBe("clip-20261213-140509.png");
  });
  it("reads an offset date as UTC", () => {
    expect(name({ type: "image", capturedAt: "2026-12-13T23:05:09+09:00" })).toBe("clip-20261213-140509.png");
  });
  it("falls back when the first line is only forbidden characters or dots", () => {
    expect(name(text("///"))).toBe("clip-20261213-140509.txt");
    expect(name(text(".."))).toBe("clip-20261213-140509.txt");
  });
  it("falls back for a Windows reserved name, in any case, but not for a longer word", () => {
    for (const reserved of ["CON", "con", "PRN", "AUX", "NUL", "COM1", "com9", "LPT1", "lpt9"]) {
      expect(name(text(reserved)), reserved).toBe("clip-20261213-140509.txt");
    }
    expect(name(text("console log"))).toBe("console log.txt");
    expect(name(text("COM10"))).toBe("COM10.txt");
  });
  it("does not throw for a date it cannot read", () => {
    expect(name({ type: "image", capturedAt: "not a date" })).toMatch(/^clip-[A-Za-z0-9-]+\.png$/);
  });
});

describe("saveFileName: a name that is taken", () => {
  it("adds (2), (3)… before the extension", () => {
    expect(name(text("Pump curve notes\nx"), ["Pump curve notes.txt"])).toBe("Pump curve notes (2).txt");
    expect(name(text("Pump curve notes\nx"), new Set(["Pump curve notes.txt", "Pump curve notes (2).txt"]))).toBe("Pump curve notes (3).txt");
  });
  it("compares names without regard to case (Windows)", () => {
    expect(name(text("Pump curve notes"), ["PUMP CURVE NOTES.TXT"])).toBe("Pump curve notes (2).txt");
  });
  it("applies to the time name too", () => {
    expect(name({ type: "image", capturedAt: AT }, ["clip-20261213-140509.png"])).toBe("clip-20261213-140509 (2).png");
  });
  it("ignores names that are not the same (other extension, other stem)", () => {
    expect(name(text("Pump curve notes"), ["Pump curve notes.md", "Pump curve.txt"])).toBe("Pump curve notes.txt");
  });
  it("accepts any iterable of names", () => {
    function* taken() {
      yield "x.txt";
    }
    expect(name(text("x"), taken())).toBe("x (2).txt");
  });
});

describe("saveFileName: always a safe single file name", () => {
  const nasty = ["", " ", "..", "...", "/", "\\", "a/b", "a\\b", "CON", "nul.txt", "x".repeat(500), "\u0000\u0001", "<>:\"/\\|?*", "  . . ", "a\nb", "\uD83D\uDE00 smile", "%2e%2e%2f", "~/secret", "$(whoami)", "a;b&c"];
  it("has no separator, no forbidden character, no control character, no leading or trailing dot or space, and is not empty", () => {
    for (const input of nasty) {
      for (const type of ["text", "markdown"] as const) {
        const out = name(text(input, type));
        // eslint-disable-next-line no-control-regex
        expect(out, JSON.stringify(input)).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
        expect(out, JSON.stringify(input)).not.toMatch(/^[ .]|[ .]$/);
        expect(out.length, JSON.stringify(input)).toBeGreaterThan(3);
        expect(out.length, JSON.stringify(input)).toBeLessThanOrEqual(60 + ".txt".length + " (2)".length);
        expect(out, JSON.stringify(input)).toMatch(type === "markdown" ? /\.md$/ : /\.txt$/);
      }
    }
  });
});

describe("canSaveToShared", () => {
  const base = { id: "c1", deviceId: "dev-1", sourceApp: "other-app", capturedAt: AT, preview: "", size: 1, sha256: "0" } as const;
  const clean = (o: object): Clip => ({ ...base, filter: { status: "clean" }, ...o }) as Clip;
  it("is true for clean text and markdown with content, images and snips", () => {
    expect(canSaveToShared(clean({ type: "text", content: "x" }))).toBe(true);
    expect(canSaveToShared(clean({ type: "markdown", content: "# x" }))).toBe(true);
    expect(canSaveToShared(clean({ type: "image", blobRef: "b1" }))).toBe(true);
    expect(canSaveToShared(clean({ type: "snip", blobRef: "b2" }))).toBe(true);
  });
  it("is false for a file clip (A: not in Run 1) and for a text clip with no content", () => {
    expect(canSaveToShared(clean({ type: "file", blobRef: "b3" }))).toBe(false);
    expect(canSaveToShared(clean({ type: "text" }))).toBe(false);
  });
  it("is false for every masked or blocked clip, whatever it carries", () => {
    for (const status of ["masked", "blocked"] as const) {
      for (const type of ["text", "markdown", "image", "snip"] as const) {
        expect(canSaveToShared({ ...base, type, content: "x", filter: { status, reason: "secret-pattern" } } as Clip), `${status} ${type}`).toBe(false);
      }
    }
  });
  it("fails closed on an unknown status", () => {
    expect(canSaveToShared({ ...base, type: "text", content: "x", filter: { status: "strange" } } as unknown as Clip)).toBe(false);
  });
});
