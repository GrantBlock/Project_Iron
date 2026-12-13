// SPDX-License-Identifier: AGPL-3.0-only
// The T5 test ids on the design screen (Lydia). Added to the design's DOM at run time, never to the design file, after the
// T1 shim (proto-shim.js, Hrongar) which it leaves alone. `installT5DesignShim` is serialised into the page with
// `page.addInitScript(installT5DesignShim)` (reference/t5-fixture.ts), so its body uses nothing from this file.
// The ids are listed in reference/SPECS-T5.md. It reads the design's DOM only; it adds attributes (test ids, aria-selected)
// and nothing else.
export function installT5DesignShim(): void {
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const tag = () => {
    if (!document.body) return;
    // Tab strip (TabBar.dc.html): the row that holds the tabs (<a>), the "New tab" button and the sync pill.
    const plus = document.querySelector('button[aria-label="New tab"]');
    const row = plus?.parentElement;
    if (row) {
      set(row, "data-testid", "tablist");
      const anchors = Array.from(row.querySelectorAll("a[href]"));
      for (const a of anchors) {
        const selected = (parseInt(getComputedStyle(a).fontWeight, 10) || 400) >= 600;
        set(a, "data-testid", "tab");
        set(a, "role", "tab");
        set(a, "aria-selected", String(selected));
        const last = a.lastElementChild;
        if (last && !selected && getComputedStyle(last).width === "6px") set(last, "data-testid", "tab-dirty");
        if (last && selected && (last.textContent || "").trim() === "×") set(last, "data-testid", "tab-close");
      }
    }
    // Toolbar: the ribbon row (Home, Insert, Draw, View, then the tools).
    const home = Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "Home");
    set(home?.parentElement, "data-testid", "editor-toolbar");
    // The page: the white card (680 px) that holds the title.
    const h1 = document.querySelector("h1");
    let card: Element | null = h1 ? h1.parentElement : null;
    while (card && card !== document.body) {
      const w = card.getBoundingClientRect().width;
      if (w >= 600 && w <= 720) break;
      card = card.parentElement;
    }
    if (card && card !== document.body) {
      set(card, "data-testid", "editor-page");
      set(card, "data-shim-editor", "");
    }
    // Status bar (StatusBar.dc.html): the row that holds "UTF-8 · .md".
    const enc = Array.from(document.querySelectorAll("span")).find((s) => (s.textContent || "").trim() === "UTF-8 · .md");
    set(enc?.parentElement, "data-testid", "status-bar");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
