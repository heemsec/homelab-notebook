/* Applies light/dark and the color theme before the stylesheet paints. */
(() => {
  "use strict";
  const media = matchMedia("(prefers-color-scheme: light)");
  const PALETTE_KEY = "homelab-notebook-palette";
  const DEFAULT_PALETTE = "graphite";
  // Status-bar color per palette, matching the top of the app bar.
  const BAR = {
    "graphite": { dark: "#16171A", light: "#FFFFFF" },
    "rack-green": { dark: "#0E1A14", light: "#0E1A14" },
    "amber-console": { dark: "#1A1816", light: "#1A1816" },
    "gnome": { dark: "#303030", light: "#EBEBEB" },
    "kde": { dark: "#292C30", light: "#DEE0E2" },
    "night-rack": { dark: "#0E1C31", light: "#0E1C31" },
    "classic": { dark: "#0B1628", light: "#0B1628" }
  };
  // Pro-only color themes. Pro decides; a saved Pro theme without Pro shows Graphite.
  const PRO_PALETTES = ["rack-green", "amber-console", "gnome", "kde"];
  const PRO_HINT_KEY = "homelab-notebook-pro-hint";
  let mode;
  let palette;
  let proAllowed = false;
  // Before first paint the entitlement module isn't loaded yet. On the web Pro is always locked,
  // inside the Android app the last answer from Google Play (cached by app.js) decides until Play answers again.
  try {
    proAllowed = !!window.NativeBilling && localStorage.getItem(PRO_HINT_KEY) === "1";
  } catch {}
  try { mode = localStorage.getItem("homelab-notebook-theme"); } catch {}
  try { palette = localStorage.getItem(PALETTE_KEY); } catch {}
  if (mode === "system") mode = null;
  if (!["light", "dark"].includes(mode)) mode = null;
  if (!Object.hasOwn(BAR, palette)) palette = DEFAULT_PALETTE;
  function resolveMode() {
    return mode === "light" || mode === "dark" ? mode : (media.matches ? "light" : "dark");
  }
  function isPro(name) { return PRO_PALETTES.includes(name); }
  function effective() { return isPro(palette) && !proAllowed ? DEFAULT_PALETTE : palette; }
  // Colors for the Android status bar (top) and navigation bar (bottom, under the tab bar).
  // Only the native app reads this; the web build ignores it.
  function toHex(r, g, b) { return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase(); }
  function resolve(css, over) {
    // Resolve any CSS color (including color(srgb ...)) by painting it on a 1px canvas.
    const c = document.createElement("canvas"); c.width = c.height = 1;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = over.base; g.fillRect(0, 0, 1, 1);
    g.globalAlpha = over.alpha; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  }
  function isLightColor(rgb) {
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]) > 0.4;
  }
  function bars() {
    const root = document.documentElement, shown = effective(), theme = root.dataset.theme === "light" ? "light" : "dark";
    const status = BAR[shown][theme];
    const cs = getComputedStyle(root);
    const bg = cs.getPropertyValue("--bg").trim() || status, card = cs.getPropertyValue("--card").trim() || bg;
    const base = resolve(bg, { base: "#000000", alpha: 1 });
    const nav = resolve(card, { base: toHex(base[0], base[1], base[2]), alpha: 0.92 });
    const sRgb = [1, 3, 5].map((i) => parseInt(status.slice(i, i + 2), 16));
    return { status, nav: toHex(nav[0], nav[1], nav[2]), statusLight: isLightColor(sRgb), navLight: isLightColor(nav) };
  }
  function apply() {
    const theme = resolveMode();
    const root = document.documentElement;
    const shown = effective();
    root.dataset.theme = theme;
    root.dataset.palette = shown;
    root.dataset.proThemes = proAllowed ? "unlocked" : "locked";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = BAR[shown][theme];
    try { document.dispatchEvent(new CustomEvent("homelab-palette-change")); window.dispatchEvent(new CustomEvent("homelab-palette-change")); } catch {}
    const button = document.getElementById("theme");
    if (button) {
      const next = theme === "light" ? "dark" : "light";
      button.setAttribute("aria-label", `Switch to ${next} mode`);
      button.setAttribute("title", `Switch to ${next} mode`);
      button.setAttribute("aria-pressed", String(theme === "light"));
      const label = button.querySelector(".theme-label");
      if (label) label.textContent = theme === "light" ? "Dark mode" : "Light mode";
    }
    document.querySelectorAll('input[name="palette"]').forEach((input) => { input.checked = input.value === shown; });
  }
  function setPalette(next) {
    if (!Object.hasOwn(BAR, next)) return false;
    if (isPro(next) && !proAllowed) { apply(); return false; }
    palette = next;
    apply();
    try { localStorage.setItem(PALETTE_KEY, palette); } catch {}
    return true;
  }
  function setProAllowed(value) {
    const next = value === true;
    if (next === proAllowed) return;
    proAllowed = next;
    apply();
  }
  window.HomelabPalette = {
    bars, get: () => effective(), saved: () => palette, set: setPalette, isPro, setProAllowed,
    proPalettes: PRO_PALETTES.slice(), list: Object.keys(BAR), defaultPalette: DEFAULT_PALETTE
  };
  apply();
  media.addEventListener("change", () => { if (!mode) apply(); });
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    const button = document.getElementById("theme");
    if (!button) return;
    button.addEventListener("click", () => {
      mode = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      apply();
      try { localStorage.setItem("homelab-notebook-theme", mode); } catch {}
    });
  });
})();
