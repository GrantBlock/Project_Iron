// SPDX-License-Identifier: AGPL-3.0-only
// T14: the editor's look from the saved settings, on <html>: `--editor-fs` (the note text's size in px, live preview and Source alike)
// and `data-line-width` (narrow | normal | wide: the page card's width, editor.css). Without a settings bridge nothing is set, and
// the T5 look stands.
import type { EditorSettings } from "./schema";

export function applyEditorLook(e: Pick<EditorSettings, "fontSize" | "lineWidth">, root: HTMLElement = document.documentElement): void {
  root.style.setProperty("--editor-fs", `${e.fontSize}px`);
  root.dataset.lineWidth = e.lineWidth;
}
