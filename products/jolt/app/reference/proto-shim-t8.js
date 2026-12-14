// SPDX-License-Identifier: AGPL-3.0-only
// T8 (Lydia): test ids for the prototype's Picker, loaded by reference/t8-helpers.ts for the prototype target only (the main
// proto-shim.js is not touched). Attributes only; read from the DOM at run time. Never edits design/prototype/index.html.
(function () {
  "use strict";
  var MAP = [
    [".pk", "picker"],
    ["#pkTitle", "picker-title"],
    ["#pkSrc", "picker-sources"],
    ["#pkAcc", "picker-accepts"],
    ["#pkGrid", "picker-grid"],
    ["#pkSel", "picker-selection"],
    ["#pkOk", "picker-select"],
    ["#pkCancel", "picker-cancel"],
  ];
  function set(el, id) {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  }
  function tag() {
    for (var i = 0; i < MAP.length; i++) set(document.querySelector(MAP[i][0]), MAP[i][1]);
    var cs = document.querySelectorAll("#pkGrid .card");
    for (var j = 0; j < cs.length; j++) {
      set(cs[j], "picker-card");
      set(cs[j].querySelector("b"), "picker-card-name");
      set(cs[j].querySelector("span"), "picker-card-meta");
    }
  }
  var mo = new MutationObserver(tag);
  function arm() {
    tag();
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arm);
  else arm();
})();
