// SPDX-License-Identifier: AGPL-3.0-only
// T13 review r1 must-fix 1: a phone suspends a page that is hidden and a closed tab never runs its autosave timer, so every tab is saved when
// the page is hidden (`visibilitychange` to hidden) and on `pagehide`. The app stays as it is: the page may come back.
export function onPageHidden(fn: () => void): () => void {
  const vis = () => {
    if (document.visibilityState === "hidden") fn();
  };
  document.addEventListener("visibilitychange", vis);
  window.addEventListener("pagehide", fn);
  return () => {
    document.removeEventListener("visibilitychange", vis);
    window.removeEventListener("pagehide", fn);
  };
}
