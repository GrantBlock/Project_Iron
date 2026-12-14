/* Netting OS · DC-lite runtime
   Renders design-canvas ".dc.html" artboards (x-dc markup + DCLogic class) as live pages,
   so the canvas prototypes run as apps inside Netting OS.
   Supports: {{holes}}, <sc-for>, <sc-if>, <dc-import>, <helmet>, JSX-style events, setState,
   lifecycle, this.toast(). Links between artboards are ordinary page navigation. */
(function () {
  'use strict';
  var hide = document.createElement('style');
  hide.textContent = 'x-dc{display:none!important}';
  document.head.appendChild(hide);

  var here = document.currentScript && document.currentScript.src;
  var base = here ? here.replace(/[^/]*$/, '') : '../../os/';
  var BLOBS = window.DC_BLOBS || {};

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  var ready = new Promise(function (r) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r();
  });
  var libs = window.React ? Promise.resolve() :
    loadScript(base + 'vendor/react.production.min.js').then(function () { return loadScript(base + 'vendor/react-dom.production.min.js'); });

  function blobs(s) {
    return typeof s === 'string' && s.indexOf('/_blob/') >= 0
      ? s.replace(/\/_blob\/([a-f0-9]+)/g, function (m, id) { return BLOBS[id] || m; }) : s;
  }

  /* ---------- template compile ---------- */
  var EVENTS = {};
  ['Click','DoubleClick','ContextMenu','Change','Input','Submit','KeyDown','KeyUp','KeyPress','Focus','Blur',
   'MouseEnter','MouseLeave','MouseDown','MouseUp','MouseMove','MouseOver','MouseOut','Wheel','Scroll',
   'PointerDown','PointerUp','PointerMove','PointerEnter','PointerLeave','PointerCancel',
   'DragStart','Drag','DragEnd','DragOver','DragEnter','DragLeave','Drop',
   'TouchStart','TouchEnd','TouchMove','Load','Error','Paste','Copy','Cut','Toggle'].forEach(function (e) {
    EVENTS['on' + e.toLowerCase()] = 'on' + e;
  });
  EVENTS.ondblclick = 'onDoubleClick';
  var PROPS = { 'class': 'className', 'for': 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength',
    minlength: 'minLength', colspan: 'colSpan', rowspan: 'rowSpan', autocomplete: 'autoComplete', autofocus: 'autoFocus',
    defaultchecked: 'defaultChecked', defaultvalue: 'defaultValue', contenteditable: 'contentEditable',
    spellcheck: 'spellCheck', srcset: 'srcSet', inputmode: 'inputMode', enterkeyhint: 'enterKeyHint', novalidate: 'noValidate',
    accesskey: 'accessKey', datetime: 'dateTime', crossorigin: 'crossOrigin', 'xlink:href': 'xlinkHref', 'xml:space': 'xmlSpace',
    referrerpolicy: 'referrerPolicy', allowfullscreen: 'allowFullScreen', frameborder: 'frameBorder', 'accept-charset': 'acceptCharset',
    'http-equiv': 'httpEquiv' };
  function propName(n) {
    if (PROPS[n]) return PROPS[n];
    if (EVENTS[n]) return EVENTS[n];
    if (/^(data|aria)-/.test(n)) return n;
    if (n.indexOf(':') >= 0) return null; // xmlns:foo and friends
    if (n.indexOf('-') > 0) return n.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
    return n;
  }

  function compileNode(node) {
    if (node.nodeType === 3) {
      var t = node.nodeValue;
      if (!/\S/.test(t) && /\n/.test(t)) return null;
      return { t: 'text', v: t };
    }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    var attrs = {};
    for (var i = 0; i < node.attributes.length; i++) attrs[node.attributes[i].name] = node.attributes[i].value;
    if (tag === 'helmet') return { t: 'helmet', html: node.innerHTML };
    var kids = compileKids(node.nodeName === 'TEMPLATE' ? node.content : node);
    if (tag === 'sc-for') return { t: 'for', list: attrs.list, as: attrs.as || 'item', kids: kids };
    if (tag === 'sc-if') return { t: 'if', value: attrs.value, kids: kids };
    if (tag === 'dc-import') return { t: 'import', name: attrs.name, attrs: attrs };
    return { t: 'el', tag: node.namespaceURI === 'http://www.w3.org/2000/svg' ? node.nodeName : tag, attrs: attrs, kids: kids };
  }
  function compileKids(node) {
    var out = [];
    node.childNodes.forEach(function (c) { var k = compileNode(c); if (k) out.push(k); });
    return out;
  }

  /* ---------- holes ---------- */
  var HOLE = /\{\{\s*([\s\S]*?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([\s\S]*?)\s*\}\}\s*$/;
  function lookup(expr, scope) {
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (expr === 'undefined' || expr === '') return undefined;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (/^(['"]).*\1$/.test(expr)) return expr.slice(1, -1);
    var parts = expr.split('.');
    var v = scope[parts[0]];
    for (var i = 1; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function value(raw, scope) {
    if (raw == null) return raw;
    var m = WHOLE.exec(raw);
    if (m && raw.indexOf('{{', 2) < 0) return lookup(m[1], scope);
    if (raw.indexOf('{{') < 0) return raw;
    return raw.replace(HOLE, function (x, e) { var v = lookup(e, scope); return v == null ? '' : String(v); });
  }

  function styleObj(str) {
    var o = {}; str = blobs(str);
    var depth = 0, cur = '', parts = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === '(') depth++; else if (ch === ')') depth--;
      if (ch === ';' && depth <= 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    parts.forEach(function (p) {
      var k = p.indexOf(':'); if (k < 0) return;
      var name = p.slice(0, k).trim(), val = p.slice(k + 1).trim();
      if (!name || val === '') return;
      if (name.indexOf('--') !== 0) {
        name = name.toLowerCase().replace(/^-ms-/, 'ms-').replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
      }
      var imp = /\s*!important\s*$/i;
      o[name] = val.replace(imp, '');
    });
    return o;
  }

  /* ---------- render ---------- */
  var h;
  function renderKids(kids, scope, ctx) {
    var out = [];
    for (var i = 0; i < kids.length; i++) {
      var r = renderNode(kids[i], scope, ctx, i);
      if (r == null || r === false) continue;
      out.push(r);
    }
    return out;
  }
  var FORM = { input: 1, textarea: 1, select: 1 };
  function renderNode(n, scope, ctx, key) {
    switch (n.t) {
      case 'text': {
        var tv = value(n.v, scope);
        return tv == null || tv === false || tv === true ? null : (typeof tv === 'object' ? tv : String(tv));
      }
      case 'helmet': ctx.helmet(n.html); return null;
      case 'if': return value(n.value, scope) ? h(React.Fragment, { key: key }, renderKids(n.kids, scope, ctx)) : null;
      case 'for': {
        var list = value(n.list, scope);
        if (!list || !list.length) return null;
        var items = [];
        for (var i = 0; i < list.length; i++) {
          var sc = Object.create(scope);
          sc[n.as] = list[i]; sc.$index = i;
          items.push(h(React.Fragment, { key: i }, renderKids(n.kids, sc, ctx)));
        }
        return h(React.Fragment, { key: key }, items);
      }
      case 'import': {
        var props = { key: key };
        Object.keys(n.attrs).forEach(function (a) {
          if (a === 'name' || a.indexOf('hint-') === 0) return;
          var pn = a.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
          props[pn] = value(n.attrs[a], scope);
        });
        return h(Importer, { key: key, name: n.name, hint: n.attrs['hint-size'], props: props });
      }
      default: {
        var p = { key: key }, hasHandler = false;
        Object.keys(n.attrs).forEach(function (a) {
          var pn = propName(a); if (!pn) return;
          var v = value(n.attrs[a], scope);
          if (pn === 'style') { if (typeof v === 'string') v = styleObj(v); }
          else if (typeof v === 'string') v = blobs(v);
          if (/^on[A-Z]/.test(pn)) { if (typeof v !== 'function') return; if (pn === 'onChange' || pn === 'onInput') hasHandler = true; }
          p[pn] = v;
        });
        if (FORM[n.tag] && !hasHandler) {
          if ('value' in p) { p.defaultValue = p.value; delete p.value; }
          if ('checked' in p) { p.defaultChecked = p.checked; delete p.checked; }
        }
        if (n.tag === 'textarea' && n.kids.length && !('defaultValue' in p) && !('value' in p)) {
          p.defaultValue = n.kids.map(function (k) { return k.t === 'text' ? value(k.v, scope) : ''; }).join('');
          return h('textarea', p);
        }
        var kids = renderKids(n.kids, scope, ctx);
        return h.apply(null, [n.tag, p].concat(kids));
      }
    }
  }

  /* ---------- components ---------- */
  var helmets = {};
  function addHelmet(html) {
    if (helmets[html]) return; helmets[html] = 1;
    var tmp = document.createElement('div');
    tmp.innerHTML = blobs(html);
    Array.prototype.slice.call(tmp.childNodes).forEach(function (c) {
      if (c.nodeType !== 1) return;
      if (c.localName === 'script') return;
      document.head.appendChild(c);
    });
  }

  var defs = {};
  function define(doc, name) {
    var xdc = doc.querySelector('x-dc');
    var script = doc.querySelector('script[data-dc-script]');
    var tpl = xdc ? compileKids(xdc) : [];
    var propsDecl = {};
    try { propsDecl = JSON.parse((script && script.getAttribute('data-props')) || '{}'); } catch (e) { /* ignore */ }
    var defaults = {};
    Object.keys(propsDecl).forEach(function (k) { if (k[0] !== '$' && propsDecl[k] && 'default' in propsDecl[k]) defaults[k] = propsDecl[k]['default']; });
    var Cls;
    try {
      Cls = new Function('DCLogic', 'React', (script ? script.textContent : 'class Component extends DCLogic { renderVals(){ return {}; } }') + '\n;return Component;')(DCLogic, React);
    } catch (e) {
      console.error('[dc] ' + name + ':', e);
      Cls = class extends DCLogic { renderVals() { return {}; } };
      tpl = [{ t: 'el', tag: 'pre', attrs: { style: 'color:#c00;padding:16px;white-space:pre-wrap' }, kids: [{ t: 'text', v: 'Script error in ' + name + ': ' + e.message }] }];
    }
    var W = class extends Cls {};
    W.prototype.__tpl = tpl;
    W.defaultProps = defaults;
    W.displayName = name;
    return W;
  }
  function load(name) {
    if (!defs[name]) {
      defs[name] = fetch(name + '.dc.html').then(function (r) {
        if (!r.ok) throw new Error(name + '.dc.html: ' + r.status);
        return r.text();
      }).then(function (txt) {
        var doc = new DOMParser().parseFromString(txt, 'text/html');
        var C = define(doc, name); defs[name].C = C; return C;
      });
    }
    return defs[name];
  }

  var DCLogic, Importer, Boundary;
  function setup() {
    h = React.createElement;
    DCLogic = class extends React.Component {
      constructor(p) { super(p); if (!this.state) this.state = {}; }
      toast(msg) { toast(msg); }
      renderVals() { return {}; }
      render() {
        var vals = this.renderVals() || {};
        var scope = Object.assign({ props: this.props, state: this.state }, vals);
        var kids = renderKids(this.__tpl || [], scope, { helmet: addHelmet });
        return kids.length === 1 ? kids[0] : h(React.Fragment, null, kids);
      }
    };
    Importer = class extends React.Component {
      constructor(p) { super(p); var d = defs[p.name]; this.state = { C: d && d.C, err: null }; }
      componentDidMount() {
        var self = this;
        if (!this.state.C) load(this.props.name).then(function (C) { self.setState({ C: C }); }, function (e) { self.setState({ err: e.message }); });
      }
      render() {
        var C = this.state.C;
        if (C) return h(Boundary, { name: this.props.name }, h(C, this.props.props));
        var hs = (this.props.hint || '').split(',');
        return h('div', { style: { width: (hs[0] || '100%').trim(), height: (hs[1] || 'auto').trim(), display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', font: '12px system-ui' } }, this.state.err || '');
      }
    };
    Boundary = class extends React.Component {
      constructor(p) { super(p); this.state = { err: null }; }
      static getDerivedStateFromError(e) { return { err: e }; }
      componentDidCatch(e) { console.error('[dc] ' + this.props.name, e); }
      render() {
        if (this.state.err) return h('pre', { style: { color: '#b00', background: '#fff3f3', padding: '12px', margin: 0, font: '12px/1.4 ui-monospace,monospace', whiteSpace: 'pre-wrap' } }, this.props.name + ': ' + (this.state.err && this.state.err.message));
        return this.props.children;
      }
    };
  }

  var toastEl, toastT;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;max-width:80vw;padding:10px 16px;border-radius:10px;background:#0B0B0A;color:#F3F2EF;font:500 13px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3);transition:opacity .2s;pointer-events:none';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg); toastEl.style.opacity = '1';
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.opacity = '0'; }, 2600);
  }

  Promise.all([libs, ready]).then(function () {
    setup();
    var name = (location.pathname.split('/').pop() || 'Main.dc.html').replace(/\.dc\.html$/, '');
    var C = define(document, name);
    defs[name] = Promise.resolve(C); defs[name].C = C;
    var xdc = document.querySelector('x-dc');
    var root = document.createElement('div'); root.id = 'dc-root';
    if (xdc) xdc.parentNode.replaceChild(root, xdc); else document.body.appendChild(root);
    ReactDOM.createRoot(root).render(h(Boundary, { name: name }, h(C, {})));
    try { parent.postMessage({ netting: 'page', title: document.title, file: location.pathname.split('/').pop() }, '*'); } catch (e) { /* ignore */ }
  }).catch(function (e) {
    document.body.insertAdjacentHTML('beforeend', '<pre style="color:#b00;padding:16px">' + String(e.message).replace(/</g, '&lt;') + '</pre>');
  });
})();
