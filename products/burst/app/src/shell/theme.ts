// SPDX-License-Identifier: AGPL-3.0-only
// The look (B01): Light or Dark from the computer's setting. A theme choice and its persistence come with Settings (B06).
import type { ThemeLook } from "./store";

export const systemLook = (): ThemeLook => {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
};

/** Put the look on <html data-app-theme>, which shell.css reads. */
export function applyTheme(look: ThemeLook, root: HTMLElement = document.documentElement): void {
  root.dataset.appTheme = look;
}
