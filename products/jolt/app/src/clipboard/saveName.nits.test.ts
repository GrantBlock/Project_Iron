// SPDX-License-Identifier: AGPL-3.0-only
// T6 (Coder, review r1 nit 2): Save names lose zero-width and bidirectional controls, and the console devices and
// superscript device names fall back to clip-<time> like the other reserved names.
import { describe, expect, it } from "vitest";
import { saveFileName } from "./saveName";

const AT = "2026-12-13T14:05:09.123Z";
const name = (content: string) => saveFileName({ type: "text", content, capturedAt: AT });

describe("saveFileName: invisible characters and more reserved names", () => {
  it("removes zero-width and bidi controls, so a line cannot spoof an extension", () => {
    expect(name("invoice‮txt.exe")).toBe("invoicetxt.exe.txt");
    expect(name("a​b‌c‍d‎e‏f")).toBe("abcdef.txt");
    expect(name("x⁦y⁧z⁨w⁩‪‫‬‭﻿")).toBe("xyzw.txt");
    for (const ch of ["​", "‏", "‪", "‮", "⁦", "⁩", "﻿"]) {
      expect(name(`n${ch}m`)).not.toContain(ch);
    }
  });
  it("skips a line that is only invisible characters", () => {
    expect(name("​‮\n\nReal title")).toBe("Real title.txt");
    expect(name("​⁦")).toBe("clip-20261213-140509.txt");
  });
  it("refuses CONIN$, CONOUT$ and superscript device names, in any case", () => {
    for (const reserved of ["CONIN$", "conout$", "Conin$", "COM¹", "lpt³", "COM²"]) {
      expect(name(reserved), reserved).toBe("clip-20261213-140509.txt");
    }
    expect(name("CONIN$ notes")).toBe("CONIN$ notes.txt");
    expect(name("COM¹¹")).toBe("COM¹¹.txt");
  });
});
