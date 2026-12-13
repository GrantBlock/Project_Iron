// SPDX-License-Identifier: AGPL-3.0-only
// The prototype's stand-in for the app's window.__jolt hook (T1; SPECS.md "What state() must return on the prototype").
// Injected by fixture.ts with page.addInitScript before the prototype's own scripts and before its DOM exists, so:
//   - window.__jolt is defined at once; state() reads the DOM only when it is called;
//   - the test ids of SPECS.md are added to the prototype's nodes when they appear and again after every re-render
//     (a MutationObserver on the document), never by editing design/prototype/index.html.
// It reports what the prototype really shows and never fakes a value the prototype does not have (ISSUES 5).
(function () {
  "use strict";

  /** [selector, test id] pairs from SPECS.md. */
  var IDS = [
    [".tbar", "titlebar"],
    ["#pane", "col-open"],
    ["#side", "col-sidebar"],
    ["#mainSec", "col-files"],
    ["#cpane", "col-clipboard"],
    ['.pcol[data-col="pv"]', "collapse-open"],
    ['.pcol[data-col="cb"]', "collapse-clipboard"],
  ];

  function tag() {
    for (var i = 0; i < IDS.length; i++) {
      var el = document.querySelector(IDS[i][0]);
      if (el && el.getAttribute("data-testid") !== IDS[i][1]) el.setAttribute("data-testid", IDS[i][1]);
    }
    // The mark in the title bar: the svg the prototype draws inside .tbar .appicon (one element only).
    var mark = document.querySelector(".tbar .appicon svg");
    if (mark && mark.getAttribute("data-testid") !== "jolt-mark") mark.setAttribute("data-testid", "jolt-mark");
  }

  /** "#e25822" / " #E25822 " / "rgb(226, 88, 34)" as #RRGGBB upper case; anything else as it is. */
  function hex(value) {
    var v = String(value || "").trim();
    var m = /^#([0-9a-f]{6})$/i.exec(v);
    if (m) return "#" + m[1].toUpperCase();
    m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    if (m) return ("#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
    m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v);
    if (m) {
      return (
        "#" +
        [m[1], m[2], m[3]]
          .map(function (n) {
            return ("0" + Number(n).toString(16)).slice(-2);
          })
          .join("")
          .toUpperCase()
      );
    }
    return v;
  }

  function columnState(sel) {
    var el = document.querySelector(sel);
    return el && el.classList.contains("col") ? "collapsed" : "expanded";
  }

  function state() {
    tag();
    var root = document.documentElement;
    // The prototype has data-theme="light" | "dark" on <html> or none (it then follows the computer: "system").
    // It has no Aura grounds, so aura is "" (ISSUES 5).
    var theme = root.getAttribute("data-theme") || "system";
    var tabs = [];
    var active = -1;
    var nodes = document.querySelectorAll('#ftabs [role="tab"]');
    for (var i = 0; i < nodes.length; i++) {
      var t = nodes[i];
      var name = t.querySelector("span:not(.ti)");
      var idx = Number(t.getAttribute("data-t"));
      tabs.push({ id: idx, title: (name ? name.textContent : t.textContent || "").trim(), path: t.getAttribute("title") || "" });
      if (t.getAttribute("aria-selected") === "true") active = idx;
    }
    return {
      version: 1,
      theme: theme,
      aura: "",
      accent: hex(getComputedStyle(root).getPropertyValue("--acc")),
      columns: { open: columnState("#pane"), clipboard: columnState("#cpane") },
      tabs: tabs,
      activeTab: active,
    };
  }

  window.__jolt = Object.freeze({ state: state });

  new MutationObserver(tag).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tag);
})();
