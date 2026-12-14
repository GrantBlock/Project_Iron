// SPDX-License-Identifier: AGPL-3.0-only
// The T6 test ids on the design screen (Lydia). Added to the design's DOM at run time, never to the design file, after the T1 shim
// (proto-shim.js, Hrongar) which it leaves alone. `installT6DesignShim` is serialised into the page with
// `page.addInitScript(installT6DesignShim)` (reference/t6-fixture.ts), so its body uses nothing from this file.
// The design's right panel opens on its Clipboard tab; the shim clicks the panel's own "Info" tab once (what a user does to see
// Outline and Backlinks) and then tags the Info tab's sections. It adds attributes and nothing else. Ids: reference/SPECS-T6.md.
export function installT6DesignShim(): void {
  let clicked = false;
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const tag = () => {
    if (!document.body) return;
    const panel = document.querySelector('[data-testid="col-right"]');
    if (!panel) return;
    const info = Array.from(panel.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "Info") as HTMLButtonElement | undefined;
    if (info && !clicked) {
      clicked = true;
      info.click();
      return;
    }
    const divs = Array.from(panel.querySelectorAll("div"));
    const label = (re: RegExp) => divs.find((d) => d.children.length === 0 && re.test((d.textContent || "").trim()));
    const outline = label(/^OUTLINE$/);
    const backlinks = label(/^BACKLINKS\b/);
    set(outline, "data-testid", "section-label");
    set(backlinks, "data-testid", "section-label");
    set(outline?.nextElementSibling, "data-testid", "outline-list");
    set(backlinks?.nextElementSibling, "data-testid", "backlinks-list");
    set(panel.querySelector("pre"), "data-testid", "raw-yaml");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
