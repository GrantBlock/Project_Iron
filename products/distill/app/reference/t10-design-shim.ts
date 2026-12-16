// SPDX-License-Identifier: AGPL-3.0-only
// The T10 test ids on the design screen `Distill.dc.html` (Lydia): the Distill menu and, in the "After" phase, the AI notes tab of `RightPanel.dc.html` with the entries
// the click produced. Added to the design's DOM at run time, never to the design files, after the T1 shim (proto-shim.js) which it leaves alone. `installT10DesignShim` is
// serialised into the page with `page.addInitScript(installT10DesignShim)` (reference/t10-fixture.ts), so its body uses nothing from this file. It adds attributes and
// nothing else and re-tags after every DOM change. Ids: reference/SPECS-T10.md.
export function installT10DesignShim(): void {
  const set = (el: Element | null | undefined, name: string, value: string) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const txt = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const style = (el: Element) => el.getAttribute("style") || "";
  const tag = () => {
    if (!document.body) return;
    // --- the Distill menu: the 320 px popover with z-index 8
    const menu = Array.from(document.querySelectorAll("div")).find((d) => /width:\s*320px/.test(style(d)) && /z-index:\s*8/.test(style(d)));
    if (menu) {
      set(menu, "data-testid", "distill-menu");
      for (const d of Array.from(menu.querySelectorAll("div"))) {
        if (d.children.length === 0 && /^(NO AI|AI) ·/.test(txt(d))) set(d, "data-testid", "distill-menu-label");
        if (/^Sends to/.test(txt(d)) && d.parentElement === menu) set(d, "data-testid", "distill-service");
        if (d.parentElement === menu && /^Distill selection/.test(txt(d))) set(d, "data-testid", "distill-item");
      }
      for (const b of Array.from(menu.querySelectorAll(":scope > button"))) set(b, "data-testid", "distill-item");
    }
    // --- the AI notes tab
    for (const d of Array.from(document.querySelectorAll("div"))) {
      if (/^Manual note\./.test(txt(d)) && /background:\s*(#E8E6E1|rgb\(232, 230, 225\))/i.test(style(d))) set(d, "data-testid", "ai-manual-note");
      if (/padding:\s*10px;\s*margin-bottom:\s*8px/.test(style(d)) && d.querySelector(":scope > div > b")) {
        set(d, "data-testid", "ai-entry");
        const head = d.firstElementChild as HTMLElement;
        set(head, "data-testid", "ai-entry-head");
        set(head.querySelector("b"), "data-testid", "ai-entry-action");
        const text = Array.from(d.children).find((c) => /white-space:\s*pre-line/.test(style(c)));
        set(text, "data-testid", "ai-entry-text");
        for (const s of Array.from(d.querySelectorAll("span"))) {
          const t = txt(s);
          if (t === "Copy") set(s, "data-testid", "ai-copy");
          if (t === "Delete") set(s, "data-testid", "ai-delete");
          if (/^Insert into/.test(t)) set(s, "data-testid", "ai-insert");
        }
      }
    }
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
