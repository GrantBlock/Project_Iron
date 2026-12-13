// SPDX-License-Identifier: AGPL-3.0-only
// The reference harness's shim for the design screen (products/netting/desktop/apps/distill/Main.dc.html, never
// edited). Loaded with page.addInitScript before the design's own scripts (reference/fixture.ts), so it defines
// window.__distill at once, reads the DOM only inside state(), and adds the test ids of reference/SPECS.md once the
// design's <dc-import> pieces have rendered (and again after every re-render, through a MutationObserver).
// The design has no behaviour for its collapse buttons; the shim wires them (ISSUES.md): a click toggles the column
// between its design width and a 44 px strip, and state().columns follows.
(function () {
  "use strict";
  var collapsed = { left: false, right: false };
  var STRIP = "44px";

  function hex(rgb) {
    var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb || "");
    if (!m) return "";
    return "#" + [m[1], m[2], m[3]].map(function (n) { return ("0" + Number(n).toString(16)).slice(-2); }).join("").toUpperCase();
  }

  function columnOf(button) {
    // The sidebar root: the button's row's parent (LeftNav root 280 px, RightPanel root 300 px).
    return button && button.parentElement ? button.parentElement.parentElement : null;
  }

  function tag() {
    if (!document.body) return;
    var leftBtn = document.querySelector('button[aria-label="Collapse sidebar"]');
    var rightBtn = document.querySelector('button[aria-label="Collapse panel"]');
    var mark = document.querySelector(".dmark");
    if (!leftBtn || !rightBtn || !mark) return;
    var left = columnOf(leftBtn);
    var right = columnOf(rightBtn);
    // The viewing area: the editor body, the sibling just before RightPanel.
    var view = right && right.previousElementSibling;
    var header = mark.parentElement;
    var set = function (el, name, value) {
      if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
    };
    set(left, "data-testid", "col-left");
    set(view, "data-testid", "col-view");
    set(right, "data-testid", "col-right");
    set(leftBtn, "data-testid", "collapse-left");
    set(rightBtn, "data-testid", "collapse-right");
    set(header, "data-testid", "app-header");
    set(mark, "data-testid", "distill-mark");
    set(leftBtn.parentElement, "data-shim-keep", "");
    set(rightBtn.parentElement, "data-shim-keep", "");
    set(leftBtn, "aria-expanded", String(!collapsed.left));
    set(rightBtn, "aria-expanded", String(!collapsed.right));
    [[left, collapsed.left], [right, collapsed.right]].forEach(function (pair) {
      if (!pair[0]) return;
      if (pair[1]) set(pair[0], "data-shim-collapsed", "");
      else if (pair[0].hasAttribute("data-shim-collapsed")) pair[0].removeAttribute("data-shim-collapsed");
    });
  }

  function addStyle() {
    if (document.getElementById("distill-proto-shim")) return;
    var style = document.createElement("style");
    style.id = "distill-proto-shim";
    style.textContent =
      "[data-shim-collapsed]{width:" + STRIP + " !important;min-width:" + STRIP + " !important;flex:none !important;overflow:hidden !important}" +
      "[data-shim-collapsed]>:not([data-shim-keep]){display:none !important}" +
      "[data-shim-collapsed]>[data-shim-keep]>:not([data-testid^=collapse-]){display:none !important}" +
      "[data-shim-collapsed]>[data-shim-keep]{justify-content:center !important;padding-left:0 !important;padding-right:0 !important}";
    (document.head || document.documentElement).appendChild(style);
  }

  document.addEventListener(
    "click",
    function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-testid=collapse-left],[data-testid=collapse-right]") : null;
      if (!t) return;
      var side = t.getAttribute("data-testid") === "collapse-left" ? "left" : "right";
      collapsed[side] = !collapsed[side];
      tag();
    },
    true,
  );

  function start() {
    addStyle();
    tag();
    new MutationObserver(tag).observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  var hook = Object.freeze({
    state: function () {
      var newPage = Array.prototype.find.call(document.querySelectorAll("button"), function (b) {
        return /New page/.test(b.textContent || "");
      });
      var tabs = [];
      return {
        version: 1,
        platform: "web",
        theme: "system",
        aura: "sage",
        accent: newPage ? hex(getComputedStyle(newPage).backgroundColor) : "",
        columns: { left: collapsed.left ? "collapsed" : "expanded", right: collapsed.right ? "collapsed" : "expanded" },
        tabs: tabs,
        activeTab: null,
        syncState: "no-host",
      };
    },
  });
  Object.defineProperty(window, "__distill", { value: hook, writable: false, configurable: false, enumerable: false });
})();
