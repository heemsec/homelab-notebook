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
  let mode;
  let palette;
  try { mode = localStorage.getItem("homelab-notebook-theme"); } catch {}
  try { palette = localStorage.getItem(PALETTE_KEY); } catch {}
  if (mode === "system") mode = null;
  if (!["light", "dark"].includes(mode)) mode = null;
  if (!Object.hasOwn(BAR, palette)) palette = DEFAULT_PALETTE;
  function resolveMode() {
    return mode === "light" || mode === "dark" ? mode : (media.matches ? "light" : "dark");
  }
  function apply() {
    const theme = resolveMode();
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.palette = palette;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = BAR[palette][theme];
    const button = document.getElementById("theme");
    if (button) {
      const next = theme === "light" ? "dark" : "light";
      button.setAttribute("aria-label", `Switch to ${next} mode`);
      button.setAttribute("title", `Switch to ${next} mode`);
      button.setAttribute("aria-pressed", String(theme === "light"));
      const label = button.querySelector(".theme-label");
      if (label) label.textContent = theme === "light" ? "Dark mode" : "Light mode";
    }
    document.querySelectorAll('input[name="palette"]').forEach((input) => { input.checked = input.value === palette; });
  }
  function setPalette(next) {
    if (!Object.hasOwn(BAR, next)) return;
    palette = next;
    apply();
    try { localStorage.setItem(PALETTE_KEY, palette); } catch {}
  }
  window.HomelabPalette = { get: () => palette, set: setPalette, list: Object.keys(BAR), defaultPalette: DEFAULT_PALETTE };
  apply();
  media.addEventListener("change", () => { if (!mode) apply(); });
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    document.querySelectorAll('input[name="palette"]').forEach((input) => {
      input.addEventListener("change", () => { if (input.checked) setPalette(input.value); });
    });
    const button = document.getElementById("theme");
    if (!button) return;
    button.addEventListener("click", () => {
      mode = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      apply();
      try { localStorage.setItem("homelab-notebook-theme", mode); } catch {}
    });
  });
})();
