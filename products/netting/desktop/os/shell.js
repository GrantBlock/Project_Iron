/* Netting OS desktop shell: windows, taskbar, launcher. Apps come from os/apps.js. */
{
  const APPS = window.NETTING_APPS || [];
  const byId = Object.fromEntries(APPS.map(a => [a.id, a]));
  const KEY = 'netting-os-v1';
  const $ = s => document.querySelector(s);
  const desk = $('#desk'), wins = $('#windows'), shield = $('#shield');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = {
    fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    reload: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    min: '<path d="M5 12h14"/>',
    max: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
    restore: '<rect x="4" y="8" width="12" height="12" rx="2"/><path d="M8 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  const svg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  /* ---------- state ---------- */
  let st = { wins: {}, z: 1 };
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.wins) st = s; } catch (e) { /* storage may be off */ }
  for (const id of Object.keys(st.wins)) if (!byId[id]) delete st.wins[id];
  let saveT;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } }, 150); };
  const area = () => ({ w: desk.clientWidth, h: desk.clientHeight });
  const els = {};

  /* ---------- windows ---------- */
  function place(app) {
    const A = area(), n = Object.keys(st.wins).length;
    const w = Math.min(app.size?.[0] || 1100, A.w - 40), h = Math.min(app.size?.[1] || 740, A.h - 24);
    return { x: Math.max(8, Math.min(A.w - w - 8, 120 + n * 36)), y: Math.max(8, Math.min(A.h - h - 8, 16 + n * 30)), w, h };
  }
  function open(id, screen) {
    const app = byId[id]; if (!app) return;
    let w = st.wins[id];
    if (!w) { w = st.wins[id] = Object.assign(place(app), { screen: 0, fit: true, max: false, min: false }); }
    if (screen != null && screen !== w.screen) { w.screen = screen; if (els[id]) load(id); }
    w.min = false;
    if (!els[id]) build(id);
    focus(id);
  }
  function build(id) {
    const app = byId[id];
    const el = document.createElement('section');
    el.className = 'win'; el.dataset.app = id; el.setAttribute('aria-label', app.name);
    el.innerHTML = `<header class="wbar"><img src="${esc(app.icon)}" alt=""><span class="wname">${esc(app.name)}</span><span class="wtitle"></span>
      <select aria-label="Screen"></select>
      <button type="button" class="wbtn" data-act="fit" title="Fit the design to the window">${svg('fit')}</button>
      <button type="button" class="wbtn" data-act="reload" title="Reload">${svg('reload')}</button>
      <button type="button" class="wbtn" data-act="min" title="Minimize">${svg('min')}</button>
      <button type="button" class="wbtn" data-act="max" title="Maximize">${svg('max')}</button>
      <button type="button" class="wbtn x" data-act="close" title="Close">${svg('close')}</button></header>
      <div class="wbody"><iframe title="${esc(app.name)}"></iframe><div class="wload"><img src="${esc(app.icon)}" alt="">Opening ${esc(app.name)}</div></div>
      <i class="grip n"></i><i class="grip e"></i><i class="grip s"></i><i class="grip w"></i><i class="grip se"></i><i class="grip sw"></i>`;
    const sel = el.querySelector('select');
    sel.innerHTML = app.screens.map((s, i) => `<option value="${i}">${esc(s.title)}</option>`).join('');
    sel.hidden = app.screens.length < 2;
    sel.addEventListener('change', () => { st.wins[id].screen = +sel.value; load(id); save(); });
    el.querySelector('.wbar').addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      ({ fit: () => { st.wins[id].fit = !st.wins[id].fit; layout(id); save(); },
         reload: () => load(id), min: () => minimize(id), max: () => toggleMax(id), close: () => close(id) })[b.dataset.act]();
    });
    el.querySelector('.wbar').addEventListener('dblclick', e => { if (!e.target.closest('button,select')) toggleMax(id); });
    el.addEventListener('pointerdown', () => focus(id), true);
    drag(el, id);
    const fr = el.querySelector('iframe');
    fr.addEventListener('load', () => loaded(id));
    wins.appendChild(el);
    els[id] = { el, fr, sel, body: el.querySelector('.wbody'), title: el.querySelector('.wtitle'), loader: el.querySelector('.wload') };
    load(id); apply(id);
  }
  function screenOf(id) { const a = byId[id]; return a.screens[st.wins[id].screen] || a.screens[0]; }
  function load(id) {
    const E = els[id], s = screenOf(id);
    E.sel.value = String(st.wins[id].screen);
    E.loader.style.opacity = '1';
    E.title.textContent = s.title;
    E.fr.src = s.url;
    layout(id);
  }
  function loaded(id) {
    const E = els[id]; if (!E) return;
    E.loader.style.opacity = '0';
    try {
      const doc = E.fr.contentDocument;
      doc.addEventListener('pointerdown', () => focus(id), true);
      const file = decodeURIComponent(E.fr.contentWindow.location.pathname);
      const app = byId[id], i = app.screens.findIndex(s => file.endsWith(s.url.split('?')[0]));
      if (i >= 0 && i !== st.wins[id].screen) { st.wins[id].screen = i; E.sel.value = String(i); save(); layout(id); }
      E.title.textContent = (i >= 0 ? app.screens[i].title : doc.title) || doc.title;
    } catch (e) { /* cross-origin page: keep the screen title */ }
  }
  function apply(id) {
    const w = st.wins[id], E = els[id]; if (!E) return;
    E.el.classList.toggle('max', w.max); E.el.classList.toggle('min', w.min);
    Object.assign(E.el.style, { zIndex: String(w.z || 1), left: w.x + 'px', top: w.y + 'px', width: w.w + 'px', height: w.h + 'px' });
    E.el.querySelector('[data-act=max]').innerHTML = svg(w.max ? 'restore' : 'max');
    layout(id);
  }
  function layout(id) {
    const E = els[id], w = st.wins[id]; if (!E) return;
    const s = screenOf(id), app = byId[id], phone = app.device === 'phone';
    const sized = !!(s.w && s.h);
    const fitBtn = E.el.querySelector('[data-act=fit]');
    fitBtn.hidden = !sized || phone; fitBtn.classList.toggle('on', w.fit);
    E.body.classList.toggle('phone', phone);
    E.body.classList.toggle('fit', sized && w.fit && !phone);
    const fs = E.fr.style;
    if (!sized || (!w.fit && !phone)) { Object.assign(fs, { width: '100%', height: '100%', left: '0', top: '0', transform: '', borderRadius: '' }); return; }
    const bw = E.body.clientWidth, bh = E.body.clientHeight; if (!bw || !bh) return;
    if (phone) {
      const k = Math.min(1, (bw - 24) / s.w, (bh - 24) / s.h);
      Object.assign(fs, { width: s.w + 'px', height: s.h + 'px', left: (bw - s.w * k) / 2 + 'px', top: (bh - s.h * k) / 2 + 'px', transform: `scale(${k})`, borderRadius: '44px' });
      return;
    }
    const k = Math.min(1, bw / s.w, bh / s.h);
    Object.assign(fs, { width: bw / k + 'px', height: bh / k + 'px', left: '0', top: '0', transform: `scale(${k})`, borderRadius: '' });
  }
  function focus(id) {
    const w = st.wins[id]; if (!w || !els[id]) return;
    if (!els[id].el.classList.contains('front') || w.z !== st.z) { w.z = ++st.z; els[id].el.style.zIndex = w.z; }
    for (const k in els) els[k].el.classList.toggle('front', k === id && !st.wins[k].min);
    apply(id); tasks(); save();
  }
  function frontmost() {
    return Object.keys(els).filter(k => !st.wins[k].min).sort((a, b) => st.wins[b].z - st.wins[a].z)[0];
  }
  function minimize(id) {
    st.wins[id].min = true; apply(id); els[id].el.classList.remove('front');
    const f = frontmost(); if (f) focus(f); else { tasks(); save(); }
  }
  function toggleMax(id) { st.wins[id].max = !st.wins[id].max; apply(id); save(); }
  function close(id) {
    if (!els[id]) return;
    els[id].el.remove(); delete els[id]; delete st.wins[id];
    const f = frontmost(); if (f) focus(f); else { tasks(); save(); }
  }

  /* ---------- drag and resize ---------- */
  function drag(el, id) {
    el.addEventListener('pointerdown', e => {
      const grip = e.target.closest('.grip');
      const bar = !grip && e.target.closest('.wbar');
      if ((!grip && !bar) || e.button !== 0 || e.target.closest('button,select')) return;
      const w = st.wins[id], A = area();
      if (bar && w.max) { // pull a maximized window back to its normal size under the pointer
        const r = e.clientX / A.w; w.max = false; w.x = Math.round(e.clientX - w.w * r); w.y = 0; apply(id);
      }
      const dir = grip ? grip.className.replace('grip ', '') : 'move';
      const x0 = e.clientX, y0 = e.clientY, s0 = { x: w.x, y: w.y, w: w.w, h: w.h };
      shield.hidden = false; shield.style.cursor = getComputedStyle(grip || bar).cursor;
      e.preventDefault();
      const mv = ev => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0, MW = 360, MH = 220;
        if (dir === 'move') { w.x = Math.round(Math.min(A.w - 80, Math.max(80 - w.w, s0.x + dx))); w.y = Math.round(Math.min(A.h - 38, Math.max(0, s0.y + dy))); }
        else {
          if (dir.includes('e')) w.w = Math.max(MW, s0.w + dx);
          if (dir.includes('s')) w.h = Math.max(MH, s0.h + dy);
          if (dir.includes('w')) { const nw = Math.max(MW, s0.w - dx); w.x = s0.x + s0.w - nw; w.w = nw; }
          if (dir === 'n') { const nh = Math.max(MH, s0.h - dy); w.y = Math.max(0, s0.y + s0.h - nh); w.h = nh; }
        }
        apply(id);
      };
      const up = () => { shield.hidden = true; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  addEventListener('resize', () => { for (const k in els) layout(k); });
  // A click inside an app's page moves focus into its frame: bring that window forward.
  addEventListener('blur', () => setTimeout(() => {
    const f = document.activeElement;
    if (f && f.tagName === 'IFRAME') { const s = f.closest('.win'); if (s) focus(s.dataset.app); }
  }));

  /* ---------- taskbar, icons, launcher ---------- */
  const ordered = () => [...APPS.filter(a => a.group === 'core'), ...APPS.filter(a => a.group !== 'core')];
  function tasks() {
    const front = frontmost();
    let html = '', prev = null;
    for (const a of ordered()) {
      if (prev && prev !== a.group) html += '<span class="task sep" aria-hidden="true"></span>';
      prev = a.group;
      const w = st.wins[a.id];
      const cls = ['task', w ? 'open' : '', w && !w.min && a.id === front ? 'front' : ''].join(' ');
      html += `<button type="button" class="${cls}" data-app="${a.id}" title="${esc(a.name)}" aria-label="${esc(a.name)}${w ? ' (open)' : ''}"><img src="${esc(a.icon)}" alt=""><span></span></button>`;
    }
    $('#tasks').innerHTML = html;
  }
  $('#tasks').addEventListener('click', e => {
    const b = e.target.closest('.task[data-app]'); if (!b) return;
    const id = b.dataset.app, w = st.wins[id];
    if (!w) open(id);
    else if (!w.min && id === frontmost()) minimize(id);
    else open(id);
  });
  $('#icons').innerHTML = ordered().map(a => `<li><button type="button" data-app="${a.id}"><img src="${esc(a.icon)}" alt="">${esc(a.name)}</button></li>`).join('');
  $('#icons').addEventListener('click', e => { const b = e.target.closest('[data-app]'); if (b) open(b.dataset.app); });

  const L = $('#launcher'), start = $('#start'), find = $('#find');
  function results() {
    const q = find.value.trim().toLowerCase();
    let html = '', grp = null;
    for (const a of ordered()) {
      const hit = s => !q || s.toLowerCase().includes(q);
      const scr = a.screens.map((s, i) => [s, i]).filter(([s]) => hit(s.title) || hit(a.name) || hit(a.about));
      if (!scr.length) continue;
      if (grp !== a.group) { html += `<div class="lgroup">${a.group === 'core' ? 'NETTING APPS' : 'MORE PROTOTYPES'}</div>`; grp = a.group; }
      html += `<div class="lapp"><img src="${esc(a.icon)}" alt=""><button type="button" class="open" data-app="${a.id}">${esc(a.name)}</button><p>${esc(a.about)}</p>` +
        (a.screens.length > 1 ? `<div class="lscreens">${scr.map(([s, i]) => `<button type="button" data-app="${a.id}" data-screen="${i}">${esc(s.title)}</button>`).join('')}</div>` : '') + '</div>';
    }
    $('#results').innerHTML = html || '<p style="padding:8px;color:#A9ADA7">Nothing matches.</p>';
  }
  function launcher(show) {
    L.hidden = !show; start.setAttribute('aria-expanded', String(show));
    if (show) { find.value = ''; results(); find.focus(); }
  }
  start.addEventListener('click', () => launcher(L.hidden));
  find.addEventListener('input', results);
  find.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = $('#results [data-app]'); if (b) b.click(); } });
  $('#results').addEventListener('click', e => {
    const b = e.target.closest('[data-app]'); if (!b) return;
    launcher(false); open(b.dataset.app, b.dataset.screen != null ? +b.dataset.screen : null);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !L.hidden) { launcher(false); start.focus(); } });
  addEventListener('pointerdown', e => { if (!L.hidden && !L.contains(e.target) && e.target !== start) launcher(false); });
  $('#tile').addEventListener('click', () => {
    const ids = Object.keys(els).filter(k => !st.wins[k].min); if (!ids.length) return;
    const A = area(), cols = Math.ceil(Math.sqrt(ids.length)), rows = Math.ceil(ids.length / cols), g = 6;
    ids.forEach((k, i) => { const w = st.wins[k], c = i % cols, r = Math.floor(i / cols);
      Object.assign(w, { max: false, x: g + c * (A.w - g) / cols, y: g + r * (A.h - g) / rows, w: (A.w - g) / cols - g, h: (A.h - g) / rows - g }); apply(k); });
    launcher(false); save();
  });
  $('#closeall').addEventListener('click', () => { Object.keys(els).forEach(close); launcher(false); });
  $('#reset').addEventListener('click', () => { Object.keys(els).forEach(close); st = { wins: {}, z: 1 }; launcher(false); first(); });

  /* ---------- messages from apps (the Netting hub opens apps) ---------- */
  addEventListener('message', e => {
    const d = e.data; if (!d || typeof d !== 'object') return;
    if (d.netting === 'open' && byId[d.app]) open(d.app, Number.isInteger(d.screen) ? d.screen : null);
  });

  /* ---------- clock ---------- */
  function tick() {
    const n = new Date();
    $('#clock').textContent = n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('#date').textContent = n.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  tick(); setInterval(tick, 15000);

  /* ---------- start ---------- */
  function first() {
    const A = area();
    st.wins.shatter = { x: 132, y: 14, w: Math.min(1180, A.w - 150), h: Math.min(760, A.h - 28), screen: 0, fit: true, max: false, min: false, z: 1 };
    st.wins.netting = { x: Math.max(8, A.w - 820), y: Math.max(8, A.h - 610), w: Math.min(780, A.w - 16), h: Math.min(590, A.h - 16), screen: 0, fit: true, max: false, min: false, z: 2 };
    st.z = 2;
    build('shatter'); build('netting'); focus('netting');
  }
  const hash = location.hash.slice(1);
  const ids = Object.keys(st.wins).sort((a, b) => st.wins[a].z - st.wins[b].z);
  if (ids.length) { ids.forEach(build); const f = frontmost(); if (f) focus(f); else tasks(); }
  else first();
  if (byId[hash]) open(hash);
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (byId[h]) open(h); });
  tasks();
}
