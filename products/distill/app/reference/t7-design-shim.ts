// SPDX-License-Identifier: AGPL-3.0-only
// The T7 test ids on the design screen 2 (Lydia): `Search.dc.html`, the search palette over the editor. Added to the design's DOM at run time, never to
// the design file. `installT7DesignShim` is serialised into the page with `page.addInitScript(installT7DesignShim)` (reference/t7-fixture.ts), so its
// body uses nothing from this file. It adds attributes and nothing else, and tags again after every DOM change (the design draws its rows again on each
// keystroke). Ids: reference/SPECS-T7.md.
export function installT7DesignShim(): void {
  const set = (el: Element | null | undefined, id: string) => {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  };
  const txt = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const tag = () => {
    const input = document.getElementById("q");
    if (!input) return;
    // The design's left sidebar (LeftNav) is the collapse button's row's parent, as in the T1 shim, which needs a right panel this screen does not have.
    const leftBtn = document.querySelector('button[aria-label="Collapse sidebar"]');
    set(leftBtn?.parentElement?.parentElement, "col-left");
    const inputRow = input.parentElement as HTMLElement;
    const pal = inputRow.parentElement as HTMLElement;
    set(pal, "quick-palette");
    set(input, "quick-input");
    set(inputRow, "quick-inputrow");
    set(Array.from(inputRow.children).find((e) => e.tagName === "SPAN" && /results?/.test(txt(e))), "quick-count");
    set(inputRow.querySelector('a[aria-label="Close search"]'), "quick-esc");
    // The scrim is the palette's previous sibling with inset:0.
    set(Array.from(pal.parentElement?.children ?? []).find((e) => /inset:\s*0/.test(e.getAttribute("style") || "") && e !== pal), "quick-scrim");
    const [chipRow, list, footer] = [pal.children[1], pal.children[2], pal.lastElementChild];
    set(chipRow, "quick-chips");
    for (const b of Array.from(chipRow?.querySelectorAll("button") ?? [])) {
      set(b, "scope-chip");
      b.setAttribute("data-scope", /^All/.test(txt(b)) ? "all" : /^Shared/.test(txt(b)) ? "shared" : "local");
    }
    set(list, "quick-list");
    for (const a of Array.from(list?.querySelectorAll("a[href]") ?? [])) {
      set(a, "quick-row");
      const title = a.querySelector('span[style*="font-size:14px"]');
      set(title, "result-title");
      set(title?.querySelector("span"), "result-badge");
      set(a.querySelector('span[style*="font-size:13px"]'), "result-snippet");
      set(a.querySelector("mark"), "result-mark");
      set(Array.from(a.querySelectorAll("span")).filter((s) => /JetBrains/.test(s.getAttribute("style") || "") && s.children.length === 0).pop(), "result-path");
    }
    set(Array.from(list?.querySelectorAll("div") ?? []).find((d) => /No notes match/.test(txt(d))), "search-empty");
    set(footer, "quick-footer");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
