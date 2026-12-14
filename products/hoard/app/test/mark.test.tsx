import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MARK_PATHS } from "./helpers";

// H1 acceptance: the in-app mark is the Hoard icon path data, byte for byte, coloured by currentColor.
describe("H1 mark component (src/components/HoardMark.tsx, named export HoardMark)", () => {
  it("uses currentColor and no hard-coded colour", async () => {
    const { HoardMark } = await import("../src/components/HoardMark");
    const { container } = render(<HoardMark />);
    const svg = container.querySelector("svg")!;
    expect(svg).toBeTruthy();
    expect(svg.getAttribute("data-testid")).toBe("hoard-mark");
    expect(svg.outerHTML).toContain("currentColor");
    expect(svg.outerHTML).not.toMatch(/fill="#/i);
    expect(svg.outerHTML).not.toMatch(/fill:\s*#/i);
  });
  it("path data is byte-identical to design/app-icons/Hoard/black-on-transparent/hoard-icon-512.svg", async () => {
    const { HoardMark } = await import("../src/components/HoardMark");
    const { container } = render(<HoardMark />);
    const ds = Array.from(container.querySelectorAll("path")).map((p) => p.getAttribute("d"));
    expect(MARK_PATHS.length).toBeGreaterThan(0);
    expect(ds).toEqual(MARK_PATHS);
  });
});
