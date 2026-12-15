// SPDX-License-Identifier: AGPL-3.0-only
// The T14 test ids on the design's status bar and tab bar screens (Lydia). Added to the design's DOM at run time, never to the design file.
// `installT14DesignShim` is serialised into the page with `page.addInitScript(installT14DesignShim)` (reference/t14-fixture.ts), so its body uses
// nothing from this file. The ids are listed in reference/SPECS-T14.md. It reads the design's DOM only and adds attributes.
export function installT14DesignShim(): void {
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const tag = () => {
    if (!document.body) return;
    // StatusBar.dc.html: the row that holds "UTF-8 · .md".
    const enc = Array.from(document.querySelectorAll("span")).find((s) => (s.textContent || "").trim() === "UTF-8 · .md");
    set(enc?.parentElement, "data-testid", "status-bar");
    // TabBar.dc.html: the pill is the div with a dot (an empty span) and the text "Synced" or "Conflict · 1".
    const pill = Array.from(document.querySelectorAll("div")).find((d) => /^(Synced|Conflict · \d+)$/.test((d.textContent || "").trim()) && d.querySelector(":scope > span") && !d.querySelector("div"));
    set(pill, "data-testid", "sync-pill");
    set(pill?.querySelector(":scope > span"), "data-testid", "sync-pill-dot");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
