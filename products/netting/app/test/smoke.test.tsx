// @vitest-environment jsdom
// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "../src/App";
import { createMainWindowOptions } from "../electron/main";

describe("app smoke", () => {
  it("renders the shell", () => {
    render(<App />);
    expect(screen.getByTestId("netting-shell")).toBeTruthy();
  });
  it("main window options title is Netting", () => {
    expect(createMainWindowOptions().title).toBe("Netting");
  });
});
