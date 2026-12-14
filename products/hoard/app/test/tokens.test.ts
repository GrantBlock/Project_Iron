import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appFile } from "./helpers";

// H1 acceptance: tokens (src/design/tokens.css). Names are in TEST-CONTRACT.md.
const css = readFileSync(appFile("src", "design", "tokens.css"), "utf8");
const decl = (name: string) => new RegExp(`${name}\\s*:\\s*([^;]+);`, "i").exec(css)?.[1].trim().toLowerCase();

describe("H1 tokens", () => {
  it("accent is antique gold #9A7420", () => {
    expect(decl("--accent")).toBe("#9a7420");
  });
  it("bright accent for text and focus on dark is #d6b25e", () => {
    expect(decl("--accent-bright")).toBe("#d6b25e");
  });
  it("graphite surfaces and text colours from the design board", () => {
    expect(decl("--surface-page")).toBe("#141416");
    expect(decl("--surface-app")).toBe("#1e1e20");
    expect(decl("--surface-raised")).toBe("#29292c");
    expect(decl("--text")).toBe("#ececed");
    expect(decl("--text-muted")).toBe("#9d9da3");
  });
  it("light theme follows prefers-color-scheme", () => {
    expect(css).toMatch(/prefers-color-scheme\s*:\s*light/);
  });
  it("references no remote url (fonts and icons are bundled)", () => {
    expect(css).not.toMatch(/https?:\/\//i);
  });
});
