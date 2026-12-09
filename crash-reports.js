/* Opt-in crash reports (Sentry). OFF by default.
 *
 * While the switch in Settings is off this file does nothing: it makes no network request,
 * loads no SDK and reads no configuration. Only after the user turns it on does it
 *   1. read sentry.config.json from this app's own files (untracked build config holding the DSN),
 *   2. load the bundled SDK from vendor/sentry.min.js (never a CDN),
 *   3. start Sentry with replay, tracing, performance, breadcrumbs and PII all off.
 * Turning the switch off closes the client, so nothing more is sent.
 *
 * What leaves the device: error type, a scrubbed error message, a stack trace (file name, line,
 * column, function name), the app version and the platform ("web" or "android").
 * Never sent: lab names, hosts, IPs, notes, URLs or query strings, share links, user info. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.HomelabCrash = api; api.start(root); }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const FLAG = "homelab-notebook-crash-reports";
  const MAX_MESSAGE = 300, MAX_FRAMES = 40, MAX_SENSITIVE = 2000;

  /* https://PUBLICKEY@host/PROJECT, https only. */
  function parseDsn(dsn) {
    if (typeof dsn !== "string" || !dsn.trim()) return null;
    let u;
    try { u = new URL(dsn.trim()); } catch (e) { return null; }
    if (u.protocol !== "https:" || !u.username) return null;
    const project = u.pathname.split("/").filter(Boolean).pop();
    return project && /^\d+$/.test(project) ? { key: u.username, host: u.host, project } : null;
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  /* Remove anything that could carry lab data: known lab strings, URLs (and their queries), share
   * hashes, emails, IP and MAC addresses, host names, quoted text. */
  function cleanText(text, sensitive) {
    let out = String(text == null ? "" : text);
    const known = (sensitive || []).filter(x => typeof x === "string" && x.trim().length >= 3)
      .map(x => x.trim()).sort((a, b) => b.length - a.length).slice(0, MAX_SENSITIVE);
    for (const k of known) out = out.replace(new RegExp(escapeRe(k), "gi"), "[lab]");
    return out
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
      .replace(/#[pqsb]?=?[A-Za-z0-9_\-+/=%.]{12,}/g, "#[hash]")
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
      .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "[mac]")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/\d{1,2})?\b/g, "[ip]")
      .replace(/\b(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}\b/gi, "[ip]")
      .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|lan|home|internal|localdomain|com|net|org|io|dev|app|me|us)\b/gi, "[host]")
      .replace(/"[^"]{1,200}"|'[^']{1,200}'|`[^`]{1,200}`/g, "'[text]'")
      .replace(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);
  }
  function baseName(file) {
    const clean = String(file || "").split(/[?#]/)[0];
    return clean.slice(clean.lastIndexOf("/") + 1) || "<unknown>";
  }
  function fnName(f) { return String(f || "<anonymous>").replace(/[^\w$.<>\s]/g, "").slice(0, 80); }

  /* Sentry beforeSend: rebuild the event from an allow-list so nothing extra can ride along. Returns
   * null (drop) for anything that is not an error with an exception. */
  function scrub(event, sensitive) {
    if (!event || !event.exception || !Array.isArray(event.exception.values)) return null;
    const tags = event.tags || {};
    const values = event.exception.values.map(v => {
      const out = { type: cleanText(v && v.type, sensitive).slice(0, 60), value: cleanText(v && v.value, sensitive) };
      if (v && v.stacktrace && Array.isArray(v.stacktrace.frames)) {
        out.stacktrace = { frames: v.stacktrace.frames.slice(-MAX_FRAMES).map(f => ({
          function: fnName(f.function), filename: baseName(f.filename || f.abs_path), lineno: Number(f.lineno) || 0, colno: Number(f.colno) || 0
        })) };
      }
      return out;
    });
    return {
      event_id: event.event_id,
      timestamp: event.timestamp,
      platform: "javascript",
      level: "error",
      release: String(event.release || ""),
      tags: { app_version: String(tags.app_version || ""), platform: tags.platform === "android" ? "android" : "web" },
      exception: { values }
    };
  }

  function create(env) {
    const win = env.win || {};
    const storage = env.storage || (() => { try { return win.localStorage; } catch (e) { return null; } })();
    let on = false, ready = null, sdk = null, lastError = "";
    const sensitive = () => { try { return (env.sensitive && env.sensitive()) || []; } catch (e) { return []; } };

    function flag() { try { return !!storage && storage.getItem(FLAG) === "true"; } catch (e) { return false; } }
    function setFlag(v) { try { if (storage) { if (v) storage.setItem(FLAG, "true"); else storage.removeItem(FLAG); } } catch (e) { /* ignore */ } }

    async function boot() {
      const cfg = await env.readConfig();                 // same-origin sentry.config.json, only after opt-in
      const dsn = cfg && typeof cfg.dsn === "string" ? cfg.dsn.trim() : "";
      if (!parseDsn(dsn)) throw new Error("not-configured");
      if (!(win.HomelabSentrySDK)) await env.loadScript("vendor/sentry.min.js");   // bundled copy, never a CDN
      sdk = win.HomelabSentrySDK;
      if (!sdk) throw new Error("sdk-missing");
      sdk.init({
        dsn,
        release: "homelab-notebook@" + (env.version || "unknown"),
        defaultIntegrations: false,
        integrations: [sdk.globalHandlersIntegration({ onerror: true, onunhandledrejection: true })],
        sendDefaultPii: false,
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        sendClientReports: false,
        maxBreadcrumbs: 0,
        beforeBreadcrumb: () => null,
        initialScope: { tags: { app_version: String(env.version || ""), platform: env.platform || "web" } },
        beforeSend: event => (on ? scrub(event, sensitive()) : null)
      });
    }

    /* Turn reporting on. Resolves { ok, reason }. Leaves the switch off if there's nowhere to send. */
    async function enable() {
      on = true; setFlag(true);
      try {
        if (!ready) ready = boot();
        await ready;
        return { ok: true };
      } catch (e) {
        ready = null; on = false; setFlag(false);
        lastError = e && e.message === "not-configured" ? "not-configured" : "failed";
        return { ok: false, reason: lastError };
      }
    }
    async function disable() {
      on = false; setFlag(false);
      const had = ready; ready = null;
      if (had && sdk) { try { await sdk.close(0); } catch (e) { /* ignore */ } }
      return { ok: true };
    }
    /* On every load: only do anything if the user already opted in. */
    function resume() { return flag() ? enable() : Promise.resolve({ ok: false, reason: "off" }); }
    return { enable, disable, resume, enabled: () => on, saved: flag, FLAG };
  }

  /* Browser wiring: Settings toggle plus the one-time resume. */
  function start(win) {
    const doc = win.document;
    if (!doc) return;
    const app = create({
      win,
      version: win.HOMELAB_NOTEBOOK_VERSION || "1.4.2",
      platform: win.NativeBilling ? "android" : "web",
      sensitive: () => (win.HomelabLabStrings ? win.HomelabLabStrings() : []),
      readConfig: async () => {
        const res = await win.fetch("sentry.config.json", { cache: "no-store", credentials: "omit" });
        if (!res.ok) throw new Error("not-configured");
        return res.json();
      },
      loadScript: src => new Promise((resolve, reject) => {
        const s = doc.createElement("script");
        s.src = src; s.async = true;
        s.onload = resolve; s.onerror = () => reject(new Error("sdk-missing"));
        doc.head.appendChild(s);
      })
    });
    win.HomelabCrashReports = app;
    const wire = () => {
      const box = doc.getElementById("crash-reports"), note = doc.getElementById("crash-status");
      if (box) {
        box.checked = app.saved();
        box.addEventListener("change", async () => {
          note.textContent = "";
          if (box.checked) {
            const r = await app.enable();
            box.checked = r.ok;
            note.textContent = r.ok ? "Crash reports are on." : r.reason === "not-configured"
              ? "This copy of the app has no crash-report destination, so nothing is sent." : "Couldn’t start crash reports. Nothing is sent.";
          } else {
            await app.disable();
            note.textContent = "Crash reports are off.";
          }
        });
      }
      if (app.saved()) app.resume().then(r => { if (box && !r.ok) { box.checked = false; } });
    };
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", wire); else wire();
  }

  return { create, scrub, cleanText, parseDsn, start, FLAG };
});
