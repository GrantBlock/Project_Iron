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

// ---- T3: Lydia's additions (test/T3-CONTRACT.md sections 1 and 2), merged from test/T3-proto-shim-additions.js.txt ----
(function () {
  "use strict";
  var SECTIONS = { freq: "frequent", history: "history", shared: "shared", pc: "pc", other: "devices" };
  var SCHEME = "netting://shared/";
  var base = window.__jolt && window.__jolt.state;

  function txt(el) {
    return ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  }
  function setId(el, id) {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  }
  function pathOf(r, p) {
    return r === "shared" ? SCHEME + p : r.replace(/^dev:/, "") + ":/" + p;
  }

  function tag3() {
    var side = document.getElementById("side");
    if (side) {
      var section = "";
      for (var el = side.firstElementChild; el; el = el.nextElementSibling) {
        if (el.classList.contains("shd")) {
          var toggle = el.querySelector(".shc");
          section = SECTIONS[toggle ? toggle.getAttribute("data-sec") : ""] || "";
          setId(el, "side-section");
          el.setAttribute("data-section", section);
        } else if (el.classList.contains("nav")) {
          setId(el, "side-row");
          el.setAttribute("data-section", section);
          var label = el.querySelector(":scope > span:not([class])");
          el.setAttribute("data-name", txt(label));
          el.setAttribute("data-path", pathOf(el.getAttribute("data-r") || "", el.getAttribute("data-p") || ""));
        }
      }
    }
    setId(document.getElementById("crumb"), "address-path");
    setId(document.getElementById("aTitle"), "address-title");
    var crumb = document.getElementById("crumb");
    var tail = crumb && crumb.querySelector("i:last-child");
    setId(tail, "location-suffix");
    var cards = document.querySelectorAll("#list .card");
    for (var i = 0; i < cards.length; i++) setId(cards[i], "grid-item");
  }

  function activePath() {
    var crumb = document.getElementById("crumb");
    if (!crumb) return "";
    var b = crumb.querySelectorAll("button");
    var out = txt(b[0]);
    for (var i = 1; i < b.length; i++) out += (i > 1 ? "/" : "") + txt(b[i]);
    return out;
  }

  function sideRows(section) {
    var rows = document.querySelectorAll('#side [data-testid="side-row"][data-section="' + section + '"]');
    return Array.prototype.map.call(rows, function (r) {
      return { name: r.getAttribute("data-name") || "", path: r.getAttribute("data-path") || "", pinned: !!r.querySelector(".pinb.on") };
    });
  }

  function state() {
    tag3();
    var s = base ? base() : {};
    var sel = [];
    document.querySelectorAll('#list tr[aria-selected="true"] td:first-child').forEach(function (td) {
      sel.push(txt(td));
    });
    document.querySelectorAll('#list .card[aria-selected="true"] b').forEach(function (b) {
      sel.push(txt(b));
    });
    var grid = document.getElementById("vGrid");
    s.activePath = activePath();
    s.selection = sel;
    s.view = grid && grid.getAttribute("aria-pressed") === "true" ? "grid" : "list";
    s.frequent = sideRows("frequent");
    s.history = sideRows("history").map(function (r) {
      return { name: r.name, path: r.path };
    });
    return s;
  }

  window.__jolt = Object.freeze({ state: state });
  new MutationObserver(tag3).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tag3);
})();

// T6 (Lydia, test/T6-proto-shim-additions.js.txt, merged by the Coder): the Clipboard column ids of test/T6-CONTRACT.md
// sections 1 and 2 and state().clips, read from the prototype's DOM (#cbody) at run time.
(function () {
  "use strict";
  var base = window.__jolt && window.__jolt.state;
  var ACTIONS = { copy: "clip-action-copy", pin: "clip-action-pin", save: "clip-action-save" };

  function txt(el) {
    return ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  }
  function setAttr(el, name, value) {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  // A peer row has no body of its own ("Image · 1280 × 720 · not copied until Pull"): its kind is the text before the first dot.
  function rowKind(el) {
    var tx = el.querySelector(".tx");
    if (el.getAttribute("data-testid") === "peer-row") {
      var k = txt(tx).split(" · ")[0].toLowerCase();
      return k === "image" ? "image" : k === "code" ? "code" : "text";
    }
    return el.querySelector("img") ? "image" : tx && tx.classList.contains("code") ? "code" : "text";
  }

  function tag6() {
    var body = document.getElementById("cbody");
    if (!body) return;
    setAttr(document.getElementById("sw"), "data-testid", "clip-sync");
    setAttr(body.querySelector(".clipf"), "data-testid", "clip-filters");
    var current = "";
    for (var el = body.firstElementChild; el; el = el.nextElementSibling) {
      if (el.classList.contains("ph")) {
        // v2 headers: "Pinned · on Netting · N" (pinned), "This PC · N" + Clear (the app's Recent), "Other PCs · N" (peers).
        var head = txt(el);
        current = /^Pinned/.test(head) ? "pinned" : /^Other PCs/.test(head) ? "peers" : "recent";
        // The section element is the title text: "This PC" carries its Clear button inside the .ph, so the title span is tagged.
        var title = el.querySelector(":scope > span") || el;
        setAttr(title, "data-testid", "clip-section");
        setAttr(title, "data-section", current);
      } else if (el.classList.contains("ci") && current === "peers") {
        // Other PCs rows: a Pull button instead of a time; never a Pinned/Recent clip row (HOOK.md pins.peers).
        setAttr(el, "data-testid", "peer-row");
        setAttr(el, "data-clip-id", el.getAttribute("data-c") || "");
        setAttr(el, "data-pulled", el.querySelector('[data-ca="pull"]') ? "false" : "true");
        setAttr(el, "data-kind", rowKind(el));
      } else if (el.classList.contains("ci")) {
        setAttr(el, "data-testid", "clip-row");
        setAttr(el, "data-section", current);
        setAttr(el, "data-clip-id", el.getAttribute("data-c") || "");
        setAttr(el, "data-status", el.querySelector(".stub") ? "blocked" : "clean");
        var tx = el.querySelector(".tx");
        setAttr(el, "data-kind", rowKind(el));
        setAttr(tx, "data-testid", "clip-text");
        setAttr(el.querySelector(".meta"), "data-testid", "clip-meta");
        var acts = el.querySelectorAll("[data-ca]");
        for (var i = 0; i < acts.length; i++) {
          var id = ACTIONS[acts[i].getAttribute("data-ca")];
          if (id) {
            setAttr(acts[i], "data-testid", id);
            setAttr(acts[i], "role", "button");
          }
        }
      }
    }
  }

  function state() {
    tag6();
    var s = base ? base() : {};
    var body = document.getElementById("cbody");
    var pressed = body && body.querySelector(".clipf button[aria-pressed='true']");
    s.clips = {
      count: body ? body.querySelectorAll('[data-testid="clip-row"]').length : 0,
      filter: pressed ? txt(pressed).toLowerCase() : "all",
    };
    return s;
  }

  window.__jolt = Object.freeze({ state: state });
  new MutationObserver(tag6).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tag6);
})();

// T4 (Lydia, test/T4-proto-shim-additions.js.txt, merged by the Coder): the This PC / Other devices ids of test/T4-CONTRACT.md
// section 1 (side-toggle, data-path with the device name, data-online/data-offline, stale-banner, data-stale).
(function () {
  "use strict";
  var SECTIONS = { freq: "frequent", history: "history", shared: "shared", pc: "pc", other: "devices" };
  var base = window.__jolt && window.__jolt.state;

  function txt(el) {
    return ((el && el.textContent) || "").replace(/\s+/g, " ").trim();
  }
  function setAttr(el, name, value) {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  function tag4() {
    var side = document.getElementById("side");
    if (side) {
      var section = "";
      var pcName = "";
      var devName = "";
      var devOnline = "true";
      for (var el = side.firstElementChild; el; el = el.nextElementSibling) {
        if (el.classList.contains("shd")) {
          var toggle = el.querySelector(".shc");
          section = SECTIONS[toggle ? toggle.getAttribute("data-sec") : ""] || "";
          if (section === "pc") pcName = txt(el.querySelector(".shl")).replace(/^This PC\s*·\s*/, "");
          continue;
        }
        if (!el.classList.contains("nav")) continue;
        var chev = el.querySelector(":scope > .chev");
        if (chev && txt(chev)) {
          setAttr(chev, "data-testid", "side-toggle");
          setAttr(chev, "aria-expanded", txt(chev).indexOf("▾") >= 0 ? "true" : "false");
        }
        var r = el.getAttribute("data-r") || "";
        var p = el.getAttribute("data-p") || "";
        if (r.indexOf("dev:") !== 0) continue;
        if (section === "pc") {
          setAttr(el, "data-path", pcName + ":/" + p);
        } else if (section === "devices") {
          if (!p) {
            devName = txt(el.querySelector(":scope > span:not([class])"));
            devOnline = el.querySelector("i.dev.off") ? "false" : "true";
          }
          setAttr(el, "data-path", devName + ":/" + p);
          setAttr(el, "data-online", devOnline);
          setAttr(el, "data-offline", devOnline === "true" ? "false" : "true");
        } else if (section === "frequent" || section === "history") {
          setAttr(el, "data-path", txt(el.querySelector("small")) + ":/" + p);
        }
      }
    }
    var banner = null;
    document.querySelectorAll("#list .empty").forEach(function (e) {
      if (/last known/i.test(txt(e))) banner = e;
    });
    if (banner) setAttr(banner, "data-testid", "stale-banner");
    setAttr(document.getElementById("mainSec"), "data-stale", banner ? "true" : "false");
  }

  function state() {
    var s = base ? base() : {};
    tag4();
    return s;
  }

  window.__jolt = Object.freeze({ state: state });
  new MutationObserver(tag4).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tag4);
})();

// T7 (merged from test/T7-proto-shim-additions.js.txt, Lydia): the prototype's pin marker (.ci .meta .pin) gets
// data-testid="clip-pin-marker" (test/T7-CONTRACT.md section 1).
(function () {
  "use strict";
  function tag7() {
    var body = document.getElementById("cbody");
    if (!body) return;
    var marks = body.querySelectorAll(".ci .meta .pin");
    for (var i = 0; i < marks.length; i++) {
      if (marks[i].getAttribute("data-testid") !== "clip-pin-marker") marks[i].setAttribute("data-testid", "clip-pin-marker");
    }
  }
  var prev = window.__jolt && window.__jolt.state;
  window.__jolt = Object.freeze({
    state: function () {
      tag7();
      return prev ? prev() : {};
    },
  });
  new MutationObserver(tag7).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", tag7);
})();
