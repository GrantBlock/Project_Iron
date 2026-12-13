// SPDX-License-Identifier: AGPL-3.0-only
// The T4 test ids on the design's left sidebar (LeftNav.dc.html), added to the DOM at run time, never to the design file, after the
// T1 shim (proto-shim.js) which it leaves alone. Serialised into the page with `page.addInitScript(installT4DesignShim)`
// (reference/t4-fixture.ts), so its body uses nothing from this file. Ids: reference/SPECS-T4.md. Reads the DOM and sets attributes.
export function installT4DesignShim(): void {
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const tag = () => {
    if (!document.body) return;
    const left = document.querySelector('[data-testid="col-left"]');
    if (!left) return;
    // "New page" is the design's New note: the filled accent button (its left half; the arrow next to it is another button).
    const newPage = Array.from(left.querySelectorAll("button")).find((b) => /New page/.test(b.textContent || ""));
    set(newPage, "data-testid", "new-note");
    // "Search all notes  Ctrl K" is the design's Quick open.
    const search = Array.from(left.querySelectorAll("a")).find((a) => /Search all notes/.test(a.textContent || ""));
    set(search, "data-testid", "quick-open");
    // Notebooks = the library headers: a full-width button whose first span is the arrow, last span the badge.
    const headers = Array.from(left.querySelectorAll("button")).filter((b) => {
      const first = b.firstElementChild;
      return first && first.tagName === "SPAN" && /^[›▾]$/.test((first.textContent || "").trim());
    });
    for (const h of headers) {
      set(h, "data-testid", "library-header");
      set(h, "aria-expanded", String((h.firstElementChild!.textContent || "").trim() === "▾"));
      const badge = h.lastElementChild;
      set(badge, "data-testid", "scope-badge");
      set(h, "data-scope", /^shared$/i.test((badge?.textContent || "").trim()) ? "shared" : "local");
    }
    set(headers[0]?.parentElement, "data-testid", "library-list");
    const tags = Array.from(left.querySelectorAll("div")).find((d) => d.children.length === 0 && (d.textContent || "").trim() === "TAGS");
    set(tags, "data-testid", "tags-heading");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
