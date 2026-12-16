// SPDX-License-Identifier: AGPL-3.0-only
// R2-6 (Lydia): test ids for the prototype's conflict window, loaded by reference/r26-helpers.ts for the prototype target only
// (proto-shim.js and proto-shim-t8.js are not touched). Attributes only; read from the DOM at run time. Never edits design/prototype/index.html.
(function () {
  "use strict";
  function set(el, id) {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  }
  function tag() {
    var dlg = document.querySelector("#dlg .dlg");
    if (!dlg || !dlg.querySelector(".vers2")) return;
    set(dlg.querySelector("h2"), "conflict-title");
    set(dlg.querySelector(":scope > p"), "conflict-line");
    set(dlg.querySelector(".dlgb .g"), "conflict-note");
    var cols = dlg.querySelectorAll(".vers2 > div");
    for (var i = 0; i < cols.length; i++) {
      set(cols[i], i === 0 ? "conflict-mine" : "conflict-theirs");
      var vh = cols[i].querySelector(".vh");
      if (vh && vh.getAttribute("data-field") !== "head") vh.setAttribute("data-field", "head");
    }
  }
  var mo = new MutationObserver(tag);
  function arm() {
    tag();
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.documentElement) arm();
  else document.addEventListener("DOMContentLoaded", arm);
})();
