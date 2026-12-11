// screens-support.js: a minimal stand-in for the design tool's `support.js` (T1, test infrastructure).
//
// The design screens in ../../design/screens/*.dc.html load `./support.js`, which is not in the repository.
// The reference harness never edits the screens: reference/fixture.ts serves them over a routed origin and
// answers the request for `support.js` with this file. It renders only what the screens use:
//   - <x-dc> ... </x-dc>: the template; <helmet> inside it is moved to <head>;
//   - <sc-if value="{{ x }}">: its children are kept when x is truthy, removed otherwise;
//   - {{ x }} in text and in attributes (aria-* get "true"/"false"; other attributes are removed when x is
//     false, null or undefined);
//   - on<event>="{{ fn }}": an event listener calling fn;
//   - <script type="text/x-dc">: `class Component extends DCLogic { state = {...}; renderVals() {...} }`;
//     setState merges into state and renders again.
// It also gives the screens the read-only test hook window.__shatter.state() (reference/HOOK.md):
//   { version: 1, view, sidebar: { left, right } } from the component's state (`view`, `left`, `right`),
//   a fresh plain object on every call.
(function () {
  "use strict";

  class DCLogic {
    constructor() {
      this.state = {};
    }
    setState(patch) {
      const next = typeof patch === "function" ? patch(this.state) : patch;
      this.state = Object.assign({}, this.state, next);
      if (typeof this.__render === "function") this.__render();
    }
    renderVals() {
      return {};
    }
  }
  window.DCLogic = DCLogic;

  const ONE = /^\s*\{\{\s*([^}]*?)\s*\}\}\s*$/;
  const ALL = /\{\{\s*([^}]*?)\s*\}\}/g;

  function lookup(vals, name) {
    if (Object.prototype.hasOwnProperty.call(vals, name)) return vals[name];
    if (name === "true") return true;
    if (name === "false") return false;
    if (name === "null") return null;
    if (/^-?\d+(\.\d+)?$/.test(name)) return Number(name);
    const quoted = /^(['"])(.*)\1$/.exec(name);
    if (quoted) return quoted[2];
    return undefined;
  }
  const text = (v) => (v === undefined || v === null || v === false ? "" : String(v));

  function bindAttributes(el, vals) {
    for (const attr of Array.from(el.attributes)) {
      if (!attr.value.includes("{{")) continue;
      const name = attr.name;
      if (name === "hint-placeholder-val") {
        el.removeAttribute(name);
        continue;
      }
      const one = ONE.exec(attr.value);
      if (name.startsWith("on")) {
        el.removeAttribute(name);
        const fn = one ? lookup(vals, one[1]) : undefined;
        if (typeof fn === "function") el.addEventListener(name.slice(2), (e) => fn(e));
        continue;
      }
      if (one) {
        const v = lookup(vals, one[1]);
        if (name.startsWith("aria-")) el.setAttribute(name, v === undefined || v === null ? "false" : String(v));
        else if (v === false || v === null || v === undefined) el.removeAttribute(name);
        else el.setAttribute(name, v === true ? "" : String(v));
      } else {
        el.setAttribute(name, attr.value.replace(ALL, (_, n) => text(lookup(vals, n))));
      }
    }
  }

  function walk(parent, vals) {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.data.includes("{{")) node.data = node.data.replace(ALL, (_, n) => text(lookup(vals, n)));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.localName === "sc-if") {
          const m = ONE.exec(node.getAttribute("value") || "");
          if (m && lookup(vals, m[1])) {
            walk(node, vals);
            node.replaceWith(...Array.from(node.childNodes));
          } else {
            node.remove();
          }
          continue;
        }
        bindAttributes(node, vals);
        walk(node.localName === "template" ? node.content : node, vals);
      }
    }
  }

  function start() {
    const host = document.querySelector("x-dc");
    if (!host) return;
    // <helmet>: stylesheets and styles for the page head.
    for (const helmet of Array.from(host.querySelectorAll("helmet"))) {
      for (const child of Array.from(helmet.children)) document.head.appendChild(child);
      helmet.remove();
    }
    const tpl = document.createElement("template");
    tpl.innerHTML = host.innerHTML;
    host.replaceChildren();
    host.style.display = "contents";

    const script = document.querySelector('script[type="text/x-dc"]');
    let Component = DCLogic;
    if (script) {
      // The screen's own logic, as the design tool runs it.
      Component = new Function("DCLogic", `${script.textContent}\nreturn Component;`)(DCLogic);
    }
    const comp = new Component();
    comp.__render = () => {
      const vals = comp.renderVals() || {};
      const frag = tpl.content.cloneNode(true);
      walk(frag, vals);
      host.replaceChildren(frag);
    };
    comp.__render();

    const hook = {
      state() {
        const s = comp.state || {};
        return JSON.parse(
          JSON.stringify({
            version: 1,
            view: typeof s.view === "string" ? s.view : "live",
            sidebar: { left: s.left === undefined ? true : !!s.left, right: s.right === undefined ? true : !!s.right },
          }),
        );
      },
    };
    window.__shatter = Object.freeze(hook);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
