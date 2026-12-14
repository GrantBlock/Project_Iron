// SPDX-License-Identifier: AGPL-3.0-only
// The T9 test ids on the design screens (Lydia): the Jolt clipboard section of the right panel (`RightPanel.dc.html`, imported by `Main.dc.html`) and the "linked" result of
// the Jolt file picker (`JoltPicker.dc.html`, after "Link file" on a Local file). Added to the design's DOM at run time, never to the design files, after the T1 shim
// (proto-shim.js) which it leaves alone. `installT9DesignShim` is serialised into the page with `page.addInitScript(installT9DesignShim)` (reference/t9-fixture.ts), so its
// body uses nothing from this file. It adds attributes and nothing else and re-tags after every DOM change. Ids: reference/SPECS-T9.md.
export function installT9DesignShim(): void {
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const txt = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const tag = () => {
    if (!document.body) return;
    // --- the clipboard section
    const title = Array.from(document.querySelectorAll("b")).find((b) => txt(b) === "Jolt clipboard");
    if (title) {
      const head = title.parentElement as HTMLElement;
      const bodyEl = head.parentElement as HTMLElement;
      set(title, "data-testid", "clips-title");
      set(title.previousElementSibling, "data-testid", "clips-mark");
      set(bodyEl, "data-testid", "clips-body");
      for (const d of Array.from(bodyEl.querySelectorAll("div"))) {
        if (d.children.length === 0 && /^(PINNED|RECENT) · \d+$/.test(txt(d))) set(d, "data-testid", "clips-group-label");
        if (d.children.length === 0 && /clips? hidden: Jolt flagged/.test(txt(d))) set(d, "data-testid", "clips-hidden-note");
      }
      for (const card of Array.from(bodyEl.querySelectorAll("button"))) {
        const text = Array.from(card.querySelectorAll("div")).find((d) => /line-clamp/.test(d.getAttribute("style") || ""));
        if (!text) continue;
        set(card, "data-testid", "clip-item");
        set(text, "data-testid", "clip-text");
        const thumb = Array.from(card.querySelectorAll("div")).find((d) => /height:\s*54px/.test(d.getAttribute("style") || ""));
        set(thumb, "data-testid", "clip-thumb");
        const meta = Array.from(card.querySelectorAll("div")).find((d) => d.querySelector(":scope > span") && /·/.test(txt(d)) && d !== text);
        set(meta, "data-testid", "clip-meta");
        set(meta?.querySelector(":scope > span"), "data-testid", "clip-dot");
        set(card, "data-kind", thumb ? "image" : /mono/i.test(text.getAttribute("style") || "") ? "code" : "text");
      }
    }
    // --- the picker's linked result
    const warn = Array.from(document.querySelectorAll("div")).find((d) => d.children.length === 0 && /^Local file on pc-\d/.test(txt(d)));
    set(warn, "data-testid", "jolt-warning");
    const uri = Array.from(document.querySelectorAll("span")).find((s) => /^jolt:\/\//.test(txt(s)) && /JetBrains|mono/i.test(s.getAttribute("style") || ""));
    if (uri && uri.parentElement && /EEF2F1/i.test(uri.parentElement.getAttribute("style") || "")) {
      set(uri.parentElement, "data-testid", "jolt-link-chip");
      set(uri, "data-testid", "jolt-link-uri");
      set(uri.previousElementSibling, "data-testid", "jolt-link-name");
    }
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
