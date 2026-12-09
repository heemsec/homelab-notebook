/* Save the network diagram as PNG, JPEG, SVG or PDF. Everything is built on this device:
 * the SVG is copied with its colors and fonts written into it (so it renders on its own), drawn to a canvas
 * at 2x or more for PNG/JPEG, and the PDF is a hand-written one-page file that embeds the JPEG.
 * The whole diagram is exported at fit-to-content, whatever the current zoom is. The theme's background is
 * painted in. No network, no library, no CDN. File names are homelab-diagram-YYYY-MM-DD.ext and never
 * contain lab or host names. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.HomelabDiagramExport = api; api.start(root); }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const MARGIN = 20;                    // extra space around the diagram, in diagram units
  const MIN_SCALE = 2, MAX_SCALE = 4, TARGET_LONG_SIDE = 3000, MAX_SIDE = 8192, MAX_PIXELS = 40e6;
  const FORMATS = {
    png: { mime: "image/png", ext: "png", label: "PNG" },
    jpeg: { mime: "image/jpeg", ext: "jpg", label: "JPEG" },
    svg: { mime: "image/svg+xml", ext: "svg", label: "SVG" },
    pdf: { mime: "application/pdf", ext: "pdf", label: "PDF" }
  };

  function pad(n) { return String(n).padStart(2, "0"); }
  function fileName(ext, date) {
    const d = date || new Date();
    return `homelab-diagram-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext}`;
  }
  function xmlEscape(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  /* Output size: at least 2x, up to 4x, aiming at a ~3000px long side, within canvas limits. */
  function pickScale(w, h) {
    const long = Math.max(w, h);
    let s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, TARGET_LONG_SIDE / long));
    s = Math.min(s, MAX_SIDE / long, Math.sqrt(MAX_PIXELS / (w * h)));
    return Math.max(0.25, s);
  }

  /* ---- Styles written into the SVG ------------------------------------------------------------ */
  const PROPS = ["fill", "stroke", "stroke-width", "opacity", "font-family", "font-size", "font-weight", "font-style", "letter-spacing"];
  function parseRgb(str) {
    const m = /rgba?\(([^)]+)\)/.exec(str || "");
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function solid(c, over) {
    if (!c) return over || { r: 255, g: 255, b: 255, a: 1 };
    const a = c.a == null ? 1 : c.a, b = over || { r: 255, g: 255, b: 255, a: 1 };
    return { r: Math.round(c.r * a + b.r * (1 - a)), g: Math.round(c.g * a + b.g * (1 - a)), b: Math.round(c.b * a + b.b * (1 - a)), a: 1 };
  }
  const css = c => `rgb(${c.r}, ${c.g}, ${c.b})`;

  /* The theme's diagram background, always opaque (JPEG needs that). */
  function backgroundColor(win) {
    const doc = win.document, gs = el => win.getComputedStyle(el);
    const pageBg = solid(parseRgb(gs(doc.body).backgroundColor), solid(parseRgb(gs(doc.documentElement).backgroundColor)));
    const wrap = doc.getElementById("diagram-wrap");
    return solid(parseRgb(wrap ? gs(wrap).backgroundColor : ""), pageBg);
  }

  /* Copy the live diagram, replacing every theme variable and CSS rule with literal values. */
  function buildSvg(win) {
    const doc = win.document, live = doc.querySelector("#diagram svg");
    if (!live) throw new Error("There is no diagram to save yet.");
    const vb = live.viewBox.baseVal, w = vb.width + MARGIN * 2, h = vb.height + MARGIN * 2;
    const clone = live.cloneNode(true);
    const liveEls = [live, ...live.querySelectorAll("*")], cloneEls = [clone, ...clone.querySelectorAll("*")];
    liveEls.forEach((el, i) => {
      const c = cloneEls[i], cs = win.getComputedStyle(el), style = [];
      for (const prop of PROPS) {
        let v = cs.getPropertyValue(prop);
        if (!v || v === "normal") continue;
        if ((prop === "fill" || prop === "stroke") && v !== "none") { const col = parseRgb(v); v = col ? css(solid(col, backgroundColor(win))) : v; }
        if (prop === "font-family") v = v.replace(/"/g, "'");
        style.push(`${prop}:${v}`);
      }
      for (const a of ["class", "style", "tabindex", "role", "data-id", "fill", "stroke", "id"]) if (c !== clone || a !== "role") c.removeAttribute(a);
      if (style.length && c !== clone) c.setAttribute("style", style.join(";"));
    });
    const bg = backgroundColor(win);
    const body = clone.innerHTML;
    const family = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Homelab network diagram">` +
      `<style>text{font-family:${family}}</style>` +
      `<rect width="${w}" height="${h}" fill="${css(bg)}"/><g transform="translate(${MARGIN} ${MARGIN})">${body}</g></svg>`;
    return { svg, width: w, height: h, background: bg };
  }

  /* ---- Raster ------------------------------------------------------------------------------- */
  function loadImage(win, svg) {
    return new Promise((resolve, reject) => {
      const img = new win.Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("The diagram couldn't be drawn."));
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);   // a data URL: no network, no tainted canvas
    });
  }
  function toBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("The image couldn't be created."))), mime, quality));
  }
  async function raster(win, built, mime) {
    const scale = pickScale(built.width, built.height);
    const cw = Math.max(1, Math.round(built.width * scale)), ch = Math.max(1, Math.round(built.height * scale));
    const canvas = win.document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = css(built.background);          // solid theme background (JPEG has no transparency)
    ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(await loadImage(win, built.svg), 0, 0, cw, ch);
    const blob = await toBlob(canvas, mime, mime === "image/jpeg" ? 0.93 : undefined);
    return { blob, width: cw, height: ch };
  }

  /* ---- PDF: one page, page size = diagram size, JPEG embedded ---------------------------------- */
  function buildPdf(jpegBytes, imgW, imgH, pageW, pageH, when) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let len = 0;
    const push = x => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const num = n => String(Math.round(n * 100) / 100);
    const d = when || new Date();
    const stamp = `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
    const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
    push("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << /XObject << /Im0 5 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 4 0 R >>`);
    const content = `q ${num(pageW)} 0 0 ${num(pageH)} 0 0 cm /Im0 Do Q`;
    obj(4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    offsets[5] = len;
    push(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    push(jpegBytes);
    push("\nendstream\nendobj\n");
    obj(6, `<< /Title (Homelab network diagram) /Producer (HomeLab Notebook) /CreationDate (${stamp}) >>`);
    const xref = len;
    let table = "xref\n0 7\n0000000000 65535 f \n";
    for (let i = 1; i <= 6; i++) table += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    push(table + `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  /* ---- Build one format ------------------------------------------------------------------------ */
  async function render(win, format) {
    const f = FORMATS[format];
    if (!f) throw new Error("Unknown format.");
    const built = buildSvg(win);
    if (format === "svg") return { blob: new win.Blob([built.svg], { type: f.mime }), width: built.width, height: built.height, name: fileName(f.ext) };
    if (format === "pdf") {
      const r = await raster(win, built, "image/jpeg");
      const bytes = new Uint8Array(await r.blob.arrayBuffer());
      const pdf = buildPdf(bytes, r.width, r.height, built.width * 0.75, built.height * 0.75);   // 96 px per inch -> 72 pt
      return { blob: new win.Blob([pdf], { type: f.mime }), width: r.width, height: r.height, name: fileName(f.ext) };
    }
    const r = await raster(win, built, f.mime);
    return { blob: r.blob, width: r.width, height: r.height, name: fileName(f.ext) };
  }

  /* ---- Delivering the file --------------------------------------------------------------------- */
  function toBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function deliver(win, result, mime) {
    if (win.NativeExportBinary) {                   // Android app: write to cache, open the share sheet
      const bytes = new Uint8Array(await result.blob.arrayBuffer());
      await win.NativeExportBinary(result.name, toBase64(bytes), mime);
      return "shared";
    }
    const url = win.URL.createObjectURL(result.blob);     // browser: a normal download
    const a = win.document.createElement("a");
    a.href = url; a.download = result.name; a.rel = "noopener";
    win.document.body.appendChild(a);
    a.click();
    a.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
    return "downloaded";
  }

  function start(win) {
    const doc = win.document;
    if (!doc) return;
    const saveBtn = doc.getElementById("dz-save"), menu = doc.getElementById("dz-menu");
    if (!saveBtn || !menu) return;
    const toast = m => { const t = doc.getElementById("toast"); if (!t) return; t.textContent = m; t.classList.add("show"); win.clearTimeout(toast.t); toast.t = win.setTimeout(() => t.classList.remove("show"), 3200); };
    const items = () => [...menu.querySelectorAll("[role=menuitem]")];
    function open() { menu.hidden = false; saveBtn.setAttribute("aria-expanded", "true"); const first = items()[0]; if (first) first.focus(); }
    function close(back) { menu.hidden = true; saveBtn.setAttribute("aria-expanded", "false"); if (back) saveBtn.focus(); }
    saveBtn.addEventListener("click", () => (menu.hidden ? open() : close(true)));
    saveBtn.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); if (menu.hidden) open(); } });
    menu.addEventListener("keydown", e => {
      const list = items(), i = list.indexOf(doc.activeElement);
      if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === "Tab") close(false);
    });
    doc.addEventListener("pointerdown", e => { if (!menu.hidden && !e.target.closest(".dz-save")) close(false); });
    let busy = false;
    menu.addEventListener("click", async e => {
      const item = e.target.closest("[data-save]");
      if (!item || busy) return;
      const format = item.dataset.save;
      close(true);
      busy = true;
      toast("Preparing " + FORMATS[format].label + "…");
      try {
        const result = await render(win, format);
        const how = await deliver(win, result, FORMATS[format].mime);
        toast(how === "shared" ? "Choose where to save " + result.name : "Saved " + result.name);
      } catch (err) {
        toast((err && err.message) || "Couldn't save the diagram.");
      } finally { busy = false; }
    });
    win.HomelabDiagramExportRun = (format) => render(win, format).then(async r => { await deliver(win, r, FORMATS[format].mime); return { name: r.name, width: r.width, height: r.height, size: r.blob.size }; });
  }

  return { start, fileName, pickScale, buildPdf, FORMATS, MARGIN };
});
