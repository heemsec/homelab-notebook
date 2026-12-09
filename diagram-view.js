/* Diagram zoom and pan. Pinch or Ctrl/trackpad-wheel zoom around the pointer, drag to pan, +/-/0 keys,
 * and Zoom in / Zoom out / Fit buttons with a percentage readout. Zoom is clamped to 25%..400%.
 * The diagram sits in a fixed-size viewport (overflow hidden, touch-action none), so gestures inside it
 * never scroll the page and the page never scrolls sideways. No network, no storage. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.HomelabDiagramMath = api.math; api.start(root); }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const MIN = 0.25, MAX = 4, STEP = 1.25, MARGIN = 48, DRAG = 6, READABLE = 0.7;

  /* Pure view math, tested in node. A view is {s, x, y}: screen = content * s + (x, y). */
  const math = {
    MIN, MAX,
    clamp: v => Math.min(MAX, Math.max(MIN, v)),
    zoomAt(view, factor, px, py) {
      const s = math.clamp(view.s * factor), k = s / view.s;
      return { s, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
    },
    /* Keep some of the content on screen so it can't be dragged out of reach. */
    limit(view, cw, ch, vw, vh) {
      const w = cw * view.s, h = ch * view.s;
      return {
        s: view.s,
        x: Math.min(vw - Math.min(MARGIN, w), Math.max(Math.min(MARGIN, w) - w, view.x)),
        y: Math.min(vh - Math.min(MARGIN, h), Math.max(Math.min(MARGIN, h) - h, view.y))
      };
    },
    /* Whole diagram visible and centred; never enlarged past 100%. */
    fit(cw, ch, vw, vh, pad = 16) {
      const s = math.clamp(Math.min(1, (vw - pad * 2) / cw, (vh - pad * 2) / ch));
      return { s, x: (vw - cw * s) / 2, y: Math.max(pad, (vh - ch * s) / 2) };
    }
  };

  function start(win) {
    const doc = win.document;
    if (!doc) return;
    const wrap = doc.getElementById("diagram-wrap"), stage = doc.getElementById("diagram");
    if (!wrap || !stage) return;
    const readout = doc.getElementById("dz-readout");
    const btn = { in: doc.getElementById("dz-in"), out: doc.getElementById("dz-out"), fit: doc.getElementById("dz-fit"), save: doc.getElementById("dz-save") };
    let view = { s: 1, x: 0, y: 0 }, size = { w: 0, h: 0 }, dragged = false;
    const pointers = new Map();
    let gesture = null;

    function content() {
      const svg = stage.querySelector("svg");
      if (!svg) return null;
      const vb = svg.viewBox && svg.viewBox.baseVal;
      return { w: (vb && vb.width) || Number(svg.getAttribute("width")) || 1, h: (vb && vb.height) || Number(svg.getAttribute("height")) || 1 };
    }
    function box() { return { w: wrap.clientWidth, h: wrap.clientHeight }; }
    function paint() {
      stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
      const pct = Math.round(view.s * 100);
      if (readout) readout.textContent = pct + "%";
      wrap.dataset.zoom = String(pct);
      const has = !!content();
      if (btn.in) btn.in.disabled = !has || view.s >= MAX - 1e-6;
      if (btn.out) btn.out.disabled = !has || view.s <= MIN + 1e-6;
      if (btn.fit) btn.fit.disabled = !has;
      if (btn.save) btn.save.disabled = !has;
    }
    function set(next) {
      const c = content(), v = box();
      view = c ? math.limit(next, c.w, c.h, v.w, v.h) : next;
      paint();
    }
    function fit() {
      const c = content(), v = box();
      if (!c || !v.w || !v.h) { view = { s: 1, x: 0, y: 0 }; paint(); return; }
      view = math.fit(c.w, c.h, v.w, v.h); paint();
    }
    /* What you see when the tab opens: the whole diagram if that stays readable (70%+), otherwise 70% with the
     * top of the tree centred. The Fit button always shows everything. */
    function initial() {
      const c = content(), v = box();
      if (!c || !v.w || !v.h) { fit(); return; }
      const f = math.fit(c.w, c.h, v.w, v.h);
      if (f.s >= READABLE) { view = f; paint(); return; }
      const rootX = Number(stage.dataset.rootX) || c.w / 2;
      set({ s: READABLE, x: v.w / 2 - rootX * READABLE, y: 16 });
    }
    function zoomBy(factor, px, py) {
      const v = box();
      set(math.zoomAt(view, factor, px == null ? v.w / 2 : px, py == null ? v.h / 2 : py));
    }
    const local = e => { const r = wrap.getBoundingClientRect(); return { x: e.clientX - r.left - wrap.clientLeft, y: e.clientY - r.top - wrap.clientTop }; };

    /* Wheel: only Ctrl/Cmd+wheel (also what a trackpad pinch sends) zooms. Plain scrolling scrolls the page. */
    wrap.addEventListener("wheel", e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const p = local(e), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      zoomBy(Math.exp(-e.deltaY * unit * 0.0025), p.x, p.y);
    }, { passive: false });

    wrap.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest && e.target.closest(".dz-btn")) return;
      pointers.set(e.pointerId, local(e));
      dragged = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        capture(e);
        dragged = true;
      } else if (pointers.size === 1) gesture = { start: local(e), view: { ...view }, moved: false };
    });
    function capture(e) { try { wrap.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } }
    wrap.addEventListener("pointermove", e => {
      if (!pointers.has(e.pointerId) || !gesture) return;
      const p = local(e);
      if (pointers.size >= 2 && gesture.dist) {
        pointers.set(e.pointerId, p);
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const zoomed = math.zoomAt(view, dist / gesture.dist, mid.x, mid.y);
        set({ s: zoomed.s, x: zoomed.x + (mid.x - gesture.mid.x), y: zoomed.y + (mid.y - gesture.mid.y) });
        gesture.dist = dist; gesture.mid = mid;
        e.preventDefault();
        return;
      }
      pointers.set(e.pointerId, p);
      if (!gesture.start) return;
      const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
      if (!gesture.moved && Math.hypot(dx, dy) < DRAG) return;
      if (!gesture.moved) { gesture.moved = true; dragged = true; wrap.classList.add("is-panning"); capture(e); }
      set({ s: gesture.view.s, x: gesture.view.x + dx, y: gesture.view.y + dy });
      e.preventDefault();
    });
    function end(e) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) { gesture = null; wrap.classList.remove("is-panning"); }
      else if (pointers.size === 1) { const only = [...pointers.values()][0]; gesture = { start: only, view: { ...view }, moved: true }; }
    }
    wrap.addEventListener("pointerup", end);
    wrap.addEventListener("pointercancel", end);
    wrap.addEventListener("lostpointercapture", e => { if (pointers.has(e.pointerId) && !wrap.hasPointerCapture(e.pointerId)) end(e); });
    /* A drag must not count as a click on a box. */
    wrap.addEventListener("click", e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
    wrap.addEventListener("dblclick", e => { if (e.target.closest && e.target.closest(".diagram-node")) return; const p = local(e); zoomBy(2, p.x, p.y); });

    wrap.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k === "+" || k === "=") { zoomBy(STEP); e.preventDefault(); }
      else if (k === "-" || k === "_") { zoomBy(1 / STEP); e.preventDefault(); }
      else if (k === "0") { fit(); e.preventDefault(); }
      else if (e.target === wrap && /^Arrow(Left|Right|Up|Down)$/.test(k)) {
        const d = 48;
        set({ s: view.s, x: view.x + (k === "ArrowLeft" ? d : k === "ArrowRight" ? -d : 0), y: view.y + (k === "ArrowUp" ? d : k === "ArrowDown" ? -d : 0) });
        e.preventDefault();
      }
    });
    if (btn.in) btn.in.addEventListener("click", () => zoomBy(STEP));
    if (btn.out) btn.out.addEventListener("click", () => zoomBy(1 / STEP));
    if (btn.fit) btn.fit.addEventListener("click", fit);

    /* Keep the view valid when the box changes size (rotation, window resize, sidebars). */
    if (win.ResizeObserver) {
      let last = box();
      new win.ResizeObserver(() => {
        const now = box();
        if (!now.w || (now.w === last.w && now.h === last.h)) { last = now; return; }
        if (!last.w) initial(); else set({ s: view.s, x: view.x + (now.w - last.w) / 2, y: view.y });
        last = now;
      }).observe(wrap);
    }

    const api = {
      fit, show: initial, refresh() { const c = content(); const same = c && size.w === c.w && size.h === c.h; if (c) size = c; else size = { w: 0, h: 0 }; if (!c || !same) initial(); else set(view); },
      zoomBy, get zoom() { return view.s; }, get view() { return { ...view }; }, set, MIN, MAX
    };
    win.HomelabDiagram = api;
    api.refresh();
  }
  return { math, start };
});
