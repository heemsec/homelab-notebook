/* The ONE place for the header line and the app version. Set APP_TAGLINE to "" and the line disappears. */
(function (win, doc) {
  "use strict";
  win.APP_TAGLINE = "Document your homelab in one place.";
  win.HOMELAB_NOTEBOOK_VERSION = "1.4.2";
  function fill() {
    const tag = doc.getElementById("app-tagline");
    if (tag) tag.textContent = win.APP_TAGLINE || "";
    const ver = doc.getElementById("about-version");
    if (ver) ver.textContent = win.HOMELAB_NOTEBOOK_VERSION;
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", fill); else fill();
})(window, document);
