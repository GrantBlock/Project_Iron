// SPDX-License-Identifier: AGPL-3.0-only
// R2-2 (Lydia): test ids and state for prototype v2's "Open from another app" (screen 3): the orange bar `#reqBar`, dimmed files
// (`tr.na`, `.card.na`), the Open pane's foot button (`data-a="req"`). Loaded by reference/t8-helpers.ts for the prototype target
// only, after proto-shim.js (it wraps its state(); the main shim is not touched). Attributes only, read from the DOM at run time.
// Never edits design/prototype/index.html. Contract: test/R2-2-CONTRACT.md sections 3 and 4.
(function () {
  "use strict";
  function set(el, id) {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  }
  function bar() {
    var b = document.getElementById("reqBar");
    // After Open in the prototype shows the host window and leaves the bar's own `hidden` stale: look at what is on screen.
    return b && !b.hidden && b.getClientRects().length > 0 ? b : null;
  }
  function tag() {
    var b = document.getElementById("reqBar");
    set(b, "req-bar");
    if (b) {
      var spans = b.querySelectorAll(":scope > span");
      set(spans[1], "req-accepts"); // the first span is the host's initial
      set(spans[3], "req-selection"); // then the spacer
      set(document.getElementById("reqCancel"), "req-cancel");
      set(document.getElementById("reqGo"), "req-open");
    }
    set(document.querySelector('.lsf [data-a="req"]'), "open-in-host");
    var on = !!bar();
    var rows = document.querySelectorAll("#list tr[data-id], #list .card[data-id]");
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!on) {
        if (r.hasAttribute("data-accepted")) r.removeAttribute("data-accepted");
        continue;
      }
      var v = r.classList.contains("na") ? "false" : "true";
      if (r.getAttribute("data-accepted") !== v) r.setAttribute("data-accepted", v);
    }
  }
  function request() {
    var b = bar();
    if (!b) return null;
    var m = /Opened from (\S+)/.exec((b.querySelector("b") || b).textContent || "");
    var host = m ? m[1].toLowerCase() : "";
    var acc = b.querySelector('[data-testid="req-accepts"]');
    var text = ((acc && acc.textContent) || "").replace(/ · select one.*$/, "");
    return { id: "proto-" + host, host: host, mode: "pick", accepts: [text] };
  }
  var prev = window.__jolt && window.__jolt.state;
  window.__jolt = Object.freeze({
    state: function () {
      tag();
      var s = prev ? prev() : {};
      s.request = request();
      return s;
    },
  });
  var mo = new MutationObserver(tag);
  function arm() {
    tag();
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arm);
  else arm();
})();
