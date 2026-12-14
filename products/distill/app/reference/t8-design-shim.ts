// SPDX-License-Identifier: AGPL-3.0-only
// The T8 test ids on the design screen 7 (Lydia): `Conflict.dc.html`, the Jolt conflict window over the editor with the Conflict tab badge, pill and
// banner. Added to the design's DOM at run time, never to the design file. `installT8DesignShim` is serialised into the page with
// `page.addInitScript(installT8DesignShim)` (reference/t8-fixture.ts), so its body uses nothing from this file. It adds attributes and nothing else;
// it re-tags after every DOM change, so the Merge… step (which the design draws in the same window) is tagged when it appears. Ids: reference/SPECS-T8.md.
export function installT8DesignShim(): void {
  const set = (el: Element | null | undefined, id: string) => {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  };
  const txt = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const byText = (root: ParentNode, sel: string, re: RegExp) => Array.from(root.querySelectorAll(sel)).find((e) => re.test(txt(e)));
  /** The innermost element (no child elements) whose text matches: a container's text starts with its first child's. */
  const leafByText = (root: ParentNode, sel: string, re: RegExp) => Array.from(root.querySelectorAll(sel)).find((e) => e.children.length === 0 && re.test(txt(e)));
  const tag = () => {
    if (!document.body) return;
    const title = byText(document, "b", /^Jolt · Conflict$/);
    if (!title) return;
    const bar = title.parentElement as HTMLElement;
    const win = bar.parentElement as HTMLElement;
    set(win, "conflict-window");
    set(bar, "conflict-titlebar");
    set(title, "conflict-title");
    set(title.nextElementSibling, "conflict-path");
    set(bar.lastElementChild, "conflict-revs");

    // Pick step.
    const grid = win.querySelector('div[style*="grid-template-columns"]');
    if (grid && grid.children.length === 2) {
      const [mine, theirs] = Array.from(grid.children);
      set(mine.firstElementChild, "conflict-mine");
      set(theirs.firstElementChild, "conflict-theirs");
      set(mine.querySelector("pre"), "conflict-mine-text");
      set(theirs.querySelector("pre"), "conflict-theirs-text");
      for (const pre of Array.from(grid.querySelectorAll("pre"))) for (const span of Array.from(pre.querySelectorAll('span[style*="display:block"]'))) set(span, "conflict-change");
    }
    const summary = byText(win, "span", /changes don't overlap/);
    set(summary, "conflict-summary");
    set(summary?.parentElement, "conflict-footer");
    const button = (re: RegExp) => byText(win, "button", re);
    set(button(/^Save as a copy$/), "conflict-copy");
    set(button(/^Merge…$/), "conflict-merge");
    set(button(/^Overwrite$/), "conflict-overwrite");

    // Merge step.
    const intro = leafByText(win, "div", /^Changes that don't overlap are already in/);
    if (intro) {
      set(intro, "conflict-merge-intro");
      set(intro.parentElement, "conflict-merge-view");
      set(intro.nextElementSibling, "conflict-merged-text");
      const box = leafByText(win, "div", /^Scope · target speed/)?.parentElement;
      set(box, "merge-overlap");
      if (box) {
        set(byText(box, "button", /^Keep mine/), "keep-mine");
        set(byText(box, "button", /^Keep theirs/), "keep-theirs");
        set(byText(box, "button", /^Keep both/), "keep-both");
        set(box.lastElementChild, "merge-overlap-preview");
      }
      set(button(/^Back$/), "conflict-back");
      set(button(/^Save merged version$/), "conflict-save-merged");
    }

    // Chrome around the window: the tab badge, the pill, the banner.
    set(byText(document, "span", /^CONFLICT$/), "tab-conflict");
    const pill = Array.from(document.querySelectorAll("div")).find((d) => /^Conflict · \d+$/.test(txt(d)) && d.children.length <= 1);
    set(pill, "sync-pill");
    const banner = Array.from(document.querySelectorAll("div")).find((d) => d.firstElementChild?.tagName === "B" && /^Conflict ·/.test(txt(d)) && /Nothing is lost until you choose/.test(txt(d)) && !d.querySelector("div[style*='position:absolute']"));
    set(banner, "conflict-banner");
  };
  const start = () => {
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
