/* Pure security, cost, UPS, health, crypto, and Power-sync helpers. No DOM. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NotebookSecurity = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PBKDF2_ITERS = 310000;
  const NEAR_EOL_DAYS = 90;
  const STALE_PATCH_DAYS = 30;
  const CERT_WARN_DAYS = 14;
  const MONTH_DAYS = 365 / 12;
  const UPS_EFFICIENCY = 0.9;
  const UPS_USABLE = 0.8;

  const EXPOSURE_LABELS = {
    lan: "LAN only",
    forward: "Port forward",
    proxy: "Reverse proxy",
    tunnel: "Tunnel",
    vpn: "VPN only"
  };

  function finite(v) {
    if (v == null || (typeof v === "string" && v.trim() === "")) return null;
    const n = typeof v === "number" ? v : Number(String(v ?? "").trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }

  function parseDate(value) {
    const s = String(value || "").trim();
    if (!s) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : null;
  }

  function daysBetween(from, to) {
    return (to - from) / 86400000;
  }

  function shannon(s) {
    if (!s) return 0;
    const freq = new Map();
    for (const ch of s) freq.set(ch, (freq.get(ch) || 0) + 1);
    let h = 0;
    for (const c of freq.values()) {
      const p = c / s.length;
      h -= p * Math.log2(p);
    }
    return h;
  }

  function looksLikeUuid(s) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
  }

  function looksLikeUrl(s) {
    return /^(https?|smb|ssh|ftp):\/\//i.test(s);
  }

  function looksLikeIpOrMac(s) {
    return /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/.test(s) ||
      /^(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}$/i.test(s) ||
      /^(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(s);
  }

  const SECRET_RULES = [
    { type: "password", re: /(?:password|passwd|pwd)\s*[:=]\s*\S+/i, message: "This looks like a password written out." },
    { type: "private-key", re: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/, message: "This looks like a private key block." },
    { type: "aws-key", re: /\bAKIA[0-9A-Z]{16}\b/, message: "This looks like an AWS access key." },
    { type: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/, message: "This looks like a GitHub token." },
    { type: "gitlab-token", re: /\bglpat-[A-Za-z0-9_\-]{20,}\b/, message: "This looks like a GitLab token." },
    { type: "slack-token", re: /\bxox[baprs]-/i, message: "This looks like a Slack token." },
    { type: "stripe-key", re: /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/, message: "This looks like a Stripe secret key." },
    { type: "google-api", re: /\bAIza[0-9A-Za-z\-_]{20,}\b/, message: "This looks like a Google API key." },
    { type: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, message: "This looks like a JWT." },
    { type: "generic-secret", re: /(?:api[_-]?key|secret|access[_-]?token|auth[_-]?token|bearer)\s*[:=]\s*\S+/i, message: "This looks like an API key or token." }
  ];

  function findSecrets(text) {
    const raw = String(text ?? "");
    if (!raw.trim()) return [];
    const hits = [];
    const seen = new Set();
    for (const rule of SECRET_RULES) {
      if (rule.re.test(raw) && !seen.has(rule.type)) {
        seen.add(rule.type);
        hits.push({ type: rule.type, message: rule.message });
      }
    }
    const tokens = raw.split(/\s+/);
    for (const token of tokens) {
      const t = token.trim();
      if (t.length < 32 || looksLikeUuid(t) || looksLikeUrl(t) || looksLikeIpOrMac(t)) continue;
      if (/^[0-9a-f]{32,64}$/i.test(t) && t.length <= 64) {
        // hex hashes are often document IDs; only flag very long mixed secrets below
      }
      const entropy = shannon(t);
      if (t.length >= 32 && entropy >= 3.5 && !seen.has("high-entropy:" + t.slice(0, 8))) {
        seen.add("high-entropy:" + t.slice(0, 8));
        hits.push({ type: "high-entropy", message: "This looks like a long random password or key." });
        break;
      }
    }
    return hits;
  }

  function collectLabText(lab) {
    const rows = [];
    const push = (path, value) => {
      const s = String(value ?? "");
      if (s) rows.push({ path, value: s });
    };
    for (const h of (lab && lab.hosts) || []) {
      ["name", "notes", "ip", "mac", "vlan", "backupLocation", "credentialsLocation", "os", "osVersion", "restoreSteps"].forEach((k) => push("host." + (h.name || h.id) + "." + k, h[k]));
      for (const s of h.services || []) {
        ["name", "url", "notes", "port"].forEach((k) => push("service." + (h.name || "") + "." + (s.name || "") + "." + k, s[k]));
      }
    }
    for (const v of (lab && lab.vlans) || []) {
      ["name", "subnet", "policy"].forEach((k) => push("vlan." + (v.name || v.id) + "." + k, v[k]));
    }
    for (const u of (lab && lab.upsList) || []) {
      ["name", "model"].forEach((k) => push("ups." + (u.name || u.id) + "." + k, u[k]));
    }
    for (const c of (lab && lab.certs) || []) {
      ["name", "domain"].forEach((k) => push("cert." + (c.name || c.id) + "." + k, c[k]));
    }
    return rows;
  }

  function scanLabForSecrets(lab) {
    const findings = [];
    for (const row of collectLabText(lab)) {
      const hits = findSecrets(row.value);
      if (hits.length) findings.push({ path: row.path, hits });
    }
    return findings;
  }

  function b64url(bytes) {
    let str = "";
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    arr.forEach((b) => { str += String.fromCharCode(b); });
    const btoaFn = typeof btoa === "function" ? btoa : (s) => Buffer.from(s, "binary").toString("base64");
    return btoaFn(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromB64url(text) {
    const pad = text.length % 4 === 0 ? "" : "=".repeat(4 - (text.length % 4));
    const atobFn = typeof atob === "function" ? atob : (s) => Buffer.from(s, "base64").toString("binary");
    const bin = atobFn(String(text).replace(/-/g, "+").replace(/_/g, "/") + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomBytes(n) {
    const out = new Uint8Array(n);
    (globalThis.crypto || require("node:crypto").webcrypto).getRandomValues(out);
    return out;
  }

  function subtle() {
    const c = globalThis.crypto || (typeof require === "function" ? require("node:crypto").webcrypto : null);
    if (!c || !c.subtle) throw new Error("WebCrypto isn’t available here.");
    return c.subtle;
  }

  async function deriveKey(passphrase, salt, iter) {
    const enc = new TextEncoder();
    const material = await subtle().importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey(
      { name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptPayload(obj, passphrase, kind) {
    const pass = String(passphrase || "");
    if (pass.length < 8) throw new Error("Use a passphrase of at least 8 characters.");
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(pass, salt, PBKDF2_ITERS);
    const plain = new TextEncoder().encode(JSON.stringify(obj));
    const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, plain));
    return {
      v: 1,
      app: "homelab-notebook",
      kind: kind || "share",
      alg: "PBKDF2-SHA256-AES-GCM",
      iter: PBKDF2_ITERS,
      salt: b64url(salt),
      iv: b64url(iv),
      ct: b64url(ct)
    };
  }

  async function decryptPayload(envelope, passphrase) {
    if (!envelope || envelope.v !== 1 || envelope.alg !== "PBKDF2-SHA256-AES-GCM") {
      throw new Error("This isn’t an encrypted HomeLab Notebook file.");
    }
    const iter = Number(envelope.iter);
    if (!Number.isFinite(iter) || iter < 310000) throw new Error("That file uses too few key-stretching rounds.");
    try {
      const key = await deriveKey(String(passphrase || ""), fromB64url(envelope.salt), iter);
      const pt = await subtle().decrypt({ name: "AES-GCM", iv: fromB64url(envelope.iv) }, key, fromB64url(envelope.ct));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch (err) {
      if (err && /too few key-stretching|isn’t an encrypted/.test(err.message || "")) throw err;
      throw new Error("That passphrase doesn’t unlock this file.");
    }
  }

  function isPublicExposure(exposure) {
    return exposure === "forward" || exposure === "proxy";
  }

  function servicePort(service) {
    const p = String((service && service.port) || "").trim();
    if (/^\d+$/.test(p)) return Number(p);
    const url = String((service && service.url) || "");
    const m = url.match(/:(\d+)/);
    return m ? Number(m[1]) : null;
  }

  function riskyExposure(host, service) {
    const exposure = (service && service.exposure) || "lan";
    if (exposure === "lan" || exposure === "vpn") return null;
    const publicish = exposure === "forward" || exposure === "proxy" || exposure === "tunnel";
    if (!publicish) return null;
    const port = servicePort(service);
    const name = `${(service && service.name) || ""} ${(service && service.url) || ""} ${(service && service.notes) || ""}`.toLowerCase();
    const type = (host && host.type) || "";
    const reasons = [];
    if (port === 8006 || /proxmox/.test(name) || (type === "proxmox-node" && (port === 8006 || /ui|admin/.test(name)))) {
      reasons.push("Proxmox UI (8006) is reachable from outside the LAN.");
    }
    if (port === 22 || /^ssh\b/.test(name.trim()) || /\bssh\b/.test(name)) {
      reasons.push("SSH (22) is reachable from outside the LAN.");
    }
    if (port === 3389 || /\brdp\b/.test(name)) {
      reasons.push("RDP (3389) is reachable from outside the LAN.");
    }
    if (port === 2375 || /docker api/.test(name)) {
      reasons.push("The Docker API (2375) is reachable from outside the LAN.");
    }
    const dbPorts = { 3306: "MySQL/MariaDB", 5432: "PostgreSQL", 27017: "MongoDB", 6379: "Redis", 1433: "SQL Server", 1521: "Oracle", 9200: "Elasticsearch", 5984: "CouchDB" };
    if (port && dbPorts[port]) reasons.push(`${dbPorts[port]} (${port}) is reachable from outside the LAN.`);
    if (port === 445 || port === 139) reasons.push("SMB is reachable from outside the LAN.");
    if (port === 5900 || /vnc/.test(name)) reasons.push("VNC is reachable from outside the LAN.");
    if (port === 6443 || /kubernetes|kube-apiserver/.test(name)) reasons.push("A Kubernetes API is reachable from outside the LAN.");
    const isNasAdmin = type === "nas" && (port === 80 || port === 443 || /web ui|admin/.test(name));
    if (isNasAdmin) reasons.push("A NAS admin UI is reachable from outside the LAN.");
    const isPiholeAdmin = (type === "pi" || /pi-?hole/.test(name) || /pi-?hole/.test((host && host.name) || "")) &&
      (port === 80 || port === 443 || /admin/.test(name) || /\/admin/.test((service && service.url) || ""));
    if (isPiholeAdmin && exposure !== "proxy") reasons.push("Pi-hole admin is reachable without a reverse proxy in front of it.");
    if (isPiholeAdmin && exposure === "proxy") reasons.push("Pi-hole admin is on a reverse proxy. Confirm it isn’t public by accident.");
    const isHa = /home assistant|homeassistant/.test(name) || /home assistant|haos/.test((host && host.name) || "") || port === 8123;
    if (isHa && exposure !== "proxy" && exposure !== "tunnel" && exposure !== "vpn") {
      reasons.push("Home Assistant is reachable without a reverse proxy in front of it.");
    }
    if (!reasons.length && exposure === "forward" && port && [80, 443, 8080, 8443].indexOf(port) === -1) {
      reasons.push("This port is forwarded and may be public.");
    }
    if (!reasons.length) return null;
    return { host, service, exposure, port, reasons, severity: exposure === "forward" ? "high" : "medium" };
  }

  function labExposure(lab) {
    const findings = [];
    for (const host of (lab && lab.hosts) || []) {
      for (const service of host.services || []) {
        const risk = riskyExposure(host, service);
        if (risk) findings.push(risk);
      }
    }
    return {
      findings,
      high: findings.filter((f) => f.severity === "high").length,
      medium: findings.filter((f) => f.severity === "medium").length,
      publicServices: ((lab && lab.hosts) || []).reduce((n, h) => n + (h.services || []).filter((s) => isPublicExposure(s.exposure) || s.exposure === "tunnel").length, 0)
    };
  }

  function normalizeOs(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function matchEol(os, version, table) {
    if (!os) return null;
    const products = (table && table.products) || [];
    const osNorm = normalizeOs(os);
    const ver = String(version || "").trim();
    const product = products.find((p) => p.id === osNorm || (p.aliases || []).some((a) => osNorm === a || osNorm.includes(a))) ||
      products.find((p) => osNorm.includes(p.name.toLowerCase()));
    if (!product) return { product: null, cycle: null, status: "unknown" };
    const verLow = ver.toLowerCase();
    let cycle = null;
    const sorted = (product.cycles || []).slice().sort((a, b) => String(b.cycle).localeCompare(String(a.cycle), undefined, { numeric: true }));
    for (const c of sorted) {
      const code = (c.codename || "").toLowerCase();
      if (ver === c.cycle || verLow.startsWith(c.cycle) || (code && verLow.includes(code.split(" ")[0]))) {
        cycle = c;
        break;
      }
      // "Debian 12.5" / "Proxmox 8.4" / "Ubuntu 24.04.5"
      const major = ver.match(/^(\d+(?:\.\d+)?)/);
      if (major && (major[1] === c.cycle || major[1].startsWith(c.cycle + ".") || c.cycle.startsWith(major[1] + "."))) {
        cycle = c;
        break;
      }
    }
    if (!cycle && ver) return { product, cycle: null, status: "unknown" };
    if (!cycle) return { product, cycle: null, status: "unknown" };
    return { product, cycle, status: "matched" };
  }

  function eolStatus(os, version, lastPatched, table, now) {
    const when = now || Date.now();
    const match = matchEol(os, version, table);
    const patched = parseDate(lastPatched);
    const stalePatch = !patched || daysBetween(patched, when) > STALE_PATCH_DAYS;
    if (!match || match.status === "unknown") {
      return { status: os ? "unknown" : "missing", stalePatch, match, eolDate: null, daysToEol: null };
    }
    const cycle = match.cycle;
    if (cycle.previousMajor) {
      return { status: "previous-major", stalePatch, match, eolDate: null, daysToEol: null };
    }
    if (cycle.ended) {
      return { status: "eol", stalePatch, match, eolDate: cycle.eol || null, daysToEol: -1 };
    }
    if (!cycle.eol) {
      return { status: stalePatch ? "stale-patch" : "ok", stalePatch, match, eolDate: null, daysToEol: null };
    }
    const end = parseDate(cycle.eol);
    if (end == null) return { status: stalePatch ? "stale-patch" : "ok", stalePatch, match, eolDate: cycle.eol, daysToEol: null };
    const days = daysBetween(when, end);
    if (days < 0) return { status: "eol", stalePatch, match, eolDate: cycle.eol, daysToEol: days };
    if (days <= NEAR_EOL_DAYS) return { status: "near", stalePatch, match, eolDate: cycle.eol, daysToEol: days };
    return { status: stalePatch ? "stale-patch" : "ok", stalePatch, match, eolDate: cycle.eol, daysToEol: days };
  }

  function labPatchStatus(lab, table, now) {
    const hosts = ((lab && lab.hosts) || []).map((host) => ({
      host,
      ...eolStatus(host.os, host.osVersion, host.lastPatched, table, now)
    }));
    return {
      hosts,
      eol: hosts.filter((h) => h.status === "eol" || h.status === "previous-major").length,
      near: hosts.filter((h) => h.status === "near").length,
      stalePatch: hosts.filter((h) => h.stalePatch).length,
      unknown: hosts.filter((h) => h.status === "unknown" || h.status === "missing").length
    };
  }

  function ipv4ToInt(ip) {
    const m = String(ip || "").trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const parts = m.slice(1).map(Number);
    if (parts.some((n) => n > 255)) return null;
    return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
  }

  function parseCidr(subnet) {
    const s = String(subnet || "").trim();
    const m = s.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
    if (!m) return null;
    const ip = ipv4ToInt(m[1]);
    const bits = Number(m[2]);
    if (ip == null || bits < 0 || bits > 32) return null;
    const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
    return { ip, bits, mask, network: ip & mask };
  }

  function ipInCidr(ip, subnet) {
    const addr = ipv4ToInt(ip);
    const cidr = typeof subnet === "string" ? parseCidr(subnet) : subnet;
    if (addr == null || !cidr) return null;
    return (addr & cidr.mask) === cidr.network;
  }

  function isMainVlan(vlan, list) {
    if (!vlan) return false;
    if (vlan.isMain) return true;
    const name = String(vlan.name || vlan.id || "").toLowerCase();
    return name === "1" || name === "vlan 1" || name === "lan" || name === "main" || name === "main lan";
  }

  function isIotHost(host) {
    if (host && host.iot === true) return true;
    return /\biot\b/i.test(`${(host && host.name) || ""} ${(host && host.notes) || ""} ${(host && host.vlan) || ""}`);
  }

  function findVlan(lab, host) {
    const list = (lab && lab.vlans) || [];
    const tag = String((host && host.vlan) || "").trim().toLowerCase();
    if (!tag) return null;
    return list.find((v) => String(v.name || "").toLowerCase() === tag || String(v.id || "").toLowerCase() === tag) || null;
  }

  function labVlanIssues(lab) {
    const vlans = (lab && lab.vlans) || [];
    const main = vlans.find((v) => isMainVlan(v, vlans)) || vlans.find((v) => String(v.name) === "1");
    const issues = [];
    for (const host of (lab && lab.hosts) || []) {
      const vlan = findVlan(lab, host);
      if (isIotHost(host) && (!host.vlan || (main && vlan && vlan.id === main.id) || String(host.vlan) === "1" || /^(lan|main)$/i.test(host.vlan))) {
        issues.push({ kind: "iot-on-main", host, message: `${host.name || "A host"} looks like IoT gear on the main LAN.` });
      }
      if (vlan && vlan.subnet && host.ip) {
        const inside = ipInCidr(host.ip, vlan.subnet);
        if (inside === false) {
          issues.push({ kind: "ip-outside-subnet", host, vlan, message: `${host.name || "A host"} has IP ${host.ip}, which is outside ${vlan.name} (${vlan.subnet}).` });
        }
      }
    }
    return issues;
  }

  function labCerts(lab, now) {
    const when = now || Date.now();
    const items = ((lab && lab.certs) || []).map((cert) => {
      const exp = parseDate(cert.expires);
      let status = "ok";
      let days = null;
      if (exp == null) status = "missing";
      else {
        days = daysBetween(when, exp);
        if (days < 0) status = "expired";
        else if (days <= CERT_WARN_DAYS) status = "soon";
      }
      return { cert, status, days };
    });
    return {
      items,
      expired: items.filter((i) => i.status === "expired").length,
      soon: items.filter((i) => i.status === "soon").length
    };
  }

  function labDisaster(lab, now) {
    const when = now || Date.now();
    const hosts = (lab && lab.hosts) || [];
    const untested = hosts.filter((h) => !parseDate(h.lastRestoreTest));
    const missingSteps = hosts.filter((h) => !String(h.restoreSteps || "").trim());
    const restorePlan = hosts.slice().sort((a, b) => (finite(a.restoreOrder) ?? 999) - (finite(b.restoreOrder) ?? 999) || String(a.name).localeCompare(String(b.name)));
    const shutdownPlan = hosts.slice().sort((a, b) => (finite(a.shutdownOrder) ?? 999) - (finite(b.shutdownOrder) ?? 999) || String(a.name).localeCompare(String(b.name)));
    return { untested, missingSteps, restorePlan, shutdownPlan, untestedCount: untested.length };
  }

  function wattsAverage(host, Core) {
    if (Core && Core.wattsOf) {
      const w = Core.wattsOf(host);
      return w ? w.average : null;
    }
    const idle = finite(host && host.idleWatts);
    if (idle == null) return null;
    const load = finite(host.loadWatts);
    const pct = finite(host.loadPct) ?? 20;
    const high = load == null ? idle : load;
    return idle + (high - idle) * (pct / 100);
  }

  function upsRuntime(ups, loadWatts, opts) {
    const eff = (opts && opts.efficiency) ?? UPS_EFFICIENCY;
    const usable = (opts && opts.usable) ?? UPS_USABLE;
    const wh = finite(ups && ups.batteryWh);
    const load = finite(loadWatts);
    if (wh == null || !load || load <= 0) return { hours: null, load: load || 0, capacity: (wh || 0) * usable * eff };
    const capacity = wh * usable * eff;
    return { hours: capacity / load, load, capacity };
  }

  function labUps(lab, Core) {
    const list = (lab && lab.upsList) || [];
    return list.map((ups) => {
      const hosts = ((lab && lab.hosts) || []).filter((h) => h.upsId === ups.id);
      const load = hosts.reduce((sum, h) => sum + (wattsAverage(h, Core) || 0), 0);
      return { ups, hosts, ...upsRuntime(ups, load) };
    });
  }

  function labRate(lab) {
    return finite(lab && lab.rate) ?? 0.2;
  }

  function hostMonthlyKwh(host, Core) {
    const w = wattsAverage(host, Core);
    if (w == null) return null;
    const hours = finite(host.hours) ?? 24;
    return (w * hours * MONTH_DAYS) / 1000;
  }

  function hostMonthlyCost(host, lab, Core) {
    const kwh = hostMonthlyKwh(host, Core);
    if (kwh == null) return null;
    return kwh * labRate(lab);
  }

  function serviceCosts(host, lab, Core) {
    const total = hostMonthlyCost(host, lab, Core);
    const services = host.services || [];
    const guests = ((lab && lab.hosts) || []).filter((h) => h.parentId === host.id);
    const shares = [
      ...services.map((s) => ({ kind: "service", item: s, name: s.name, weight: finite(s.costWeight) ?? 1 })),
      ...guests.map((g) => ({ kind: "guest", item: g, name: g.name, weight: finite(g.costWeight) ?? 1 }))
    ];
    const weightSum = shares.reduce((s, x) => s + x.weight, 0);
    if (total == null) return { total: null, shares: shares.map((x) => ({ ...x, cost: null })) };
    if (!shares.length) return { total, shares: [] };
    const denom = weightSum || shares.length;
    return {
      total,
      shares: shares.map((x) => ({ ...x, cost: total * ((weightSum ? x.weight : 1) / denom) }))
    };
  }

  function labCosts(lab, Core) {
    const hosts = ((lab && lab.hosts) || []).filter((h) => !h.parentId || wattsAverage(h, Core) != null);
    let month = 0;
    const rows = [];
    for (const host of (lab && lab.hosts) || []) {
      const costs = serviceCosts(host, lab, Core);
      rows.push({ host, ...costs });
      if (costs.total != null && (!(host.type === "vm" || host.type === "lxc") || !host.parentId)) month += costs.total;
    }
    return { month, rate: labRate(lab), rows };
  }

  function inPeakWindow(lab, hour) {
    if (!lab || !lab.touEnabled) return false;
    const start = finite(lab.peakStart) ?? 16;
    const end = finite(lab.peakEnd) ?? 21;
    const h = finite(hour);
    if (h == null) return false;
    if (start === end) return false;
    if (start < end) return h >= start && h < end;
    return h >= start || h < end;
  }

  function touAdvice(lab) {
    const start = finite(lab && lab.peakStart) ?? 16;
    const end = finite(lab && lab.peakEnd) ?? 21;
    if (!lab || !lab.touEnabled) {
      return { enabled: false, heavy: "Any time — no peak window is set.", backup: "Any time — no peak window is set." };
    }
    const off = `${formatHour(end)}–${formatHour(start)}`;
    return {
      enabled: true,
      peak: `${formatHour(start)}–${formatHour(end)}`,
      off,
      heavy: `Run heavy jobs in the off-peak window (${off}).`,
      backup: `Schedule backups in the off-peak window (${off}).`
    };
  }

  function formatHour(h) {
    const n = ((Number(h) % 24) + 24) % 24;
    const hh = Math.floor(n);
    const mm = Math.round((n - hh) * 60);
    const ampm = hh >= 12 ? "PM" : "AM";
    const hr = ((hh + 11) % 12) + 1;
    return mm ? `${hr}:${String(mm).padStart(2, "0")} ${ampm}` : `${hr} ${ampm}`;
  }

  function wasteFlags(lab, Core) {
    const flags = [];
    const typeWatts = (Core && Core.TYPE_WATTS) || {};
    for (const host of (lab && lab.hosts) || []) {
      if (host.type === "vm" || host.type === "lxc") continue;
      const idle = finite(host.idleWatts);
      const expected = typeWatts[host.type];
      if (idle != null && expected && idle > expected.idle * 2 && idle > 15) {
        flags.push({ kind: "high-idle", host, message: `${host.name || "A host"} idles at ${idle} W, high for a ${host.type}.` });
      }
      const pct = finite(host.loadPct);
      const hours = finite(host.hours);
      if ((pct != null && pct <= 5) || (hours != null && hours <= 4)) {
        flags.push({ kind: "low-util", host, message: `${host.name || "A host"} looks lightly used. You might be able to move its jobs to another machine.` });
      }
    }
    return flags;
  }

  function paybackMonths(currentAvgWatts, replacementWatts, price, rate, hours) {
    const cur = finite(currentAvgWatts);
    const next = finite(replacementWatts);
    const p = finite(price);
    const r = finite(rate) ?? 0.2;
    const hrs = finite(hours) ?? 24;
    if (cur == null || next == null || p == null) return { months: null, monthlySavings: null };
    const save = ((cur - next) * hrs * MONTH_DAYS / 1000) * r;
    if (save <= 0) return { months: null, monthlySavings: save };
    return { months: p / save, monthlySavings: save };
  }

  function powerSyncSnapshot(lab, Core) {
    const hosts = ((lab && lab.hosts) || []).filter((h) => h.type !== "vm" && h.type !== "lxc");
    return hosts.map((h) => {
      const w = Core && Core.wattsOf ? Core.wattsOf(h) : null;
      return {
        id: h.id,
        name: h.name,
        type: h.type,
        idle: w ? w.idle : finite(h.idleWatts),
        load: w ? w.load : finite(h.loadWatts),
        updatedAt: h.lastUpdated || ""
      };
    });
  }

  function diffPowerSync(lab, lastSnapshot, Core) {
    const now = powerSyncSnapshot(lab, Core);
    const prev = Array.isArray(lastSnapshot) ? lastSnapshot : [];
    const byPrev = new Map(prev.map((d) => [d.id, d]));
    const byNow = new Map(now.map((d) => [d.id, d]));
    const added = now.filter((d) => !byPrev.has(d.id));
    const removed = prev.filter((d) => !byNow.has(d.id));
    const changed = now.filter((d) => {
      const p = byPrev.get(d.id);
      if (!p) return false;
      return p.name !== d.name || p.type !== d.type || p.idle !== d.idle || p.load !== d.load;
    });
    return { now, added, removed, changed, total: added.length + removed.length + changed.length };
  }

  function scorePart(max, deductions) {
    return Math.max(0, max - deductions);
  }

  function labHealth(lab, opts) {
    const Core = opts && opts.Core;
    const table = opts && opts.eolTable;
    const now = (opts && opts.now) || Date.now();
    const exposure = labExposure(lab);
    const patch = labPatchStatus(lab, table, now);
    const certs = labCerts(lab, now);
    const disaster = labDisaster(lab, now);
    const uptime = Core && Core.labUptime ? Core.labUptime(lab, now) : { stale: 0, backupMissing: 0 };
    const costs = labCosts(lab, Core);
    const waste = wasteFlags(lab, Core);
    const vlan = labVlanIssues(lab);
    const hostCount = Math.max(1, ((lab && lab.hosts) || []).length);

    const exposureScore = scorePart(25, exposure.high * 8 + exposure.medium * 3);
    const patchScore = scorePart(25, patch.eol * 8 + patch.near * 4 + Math.min(12, patch.stalePatch * 2));
    const backupScore = scorePart(20, Math.min(12, (uptime.backupMissing || 0) * 2) + Math.min(8, disaster.untestedCount));
    const expiryScore = scorePart(15, certs.expired * 6 + certs.soon * 3);
    const costScore = scorePart(15, Math.min(8, waste.length * 2) + (costs.month > 50 ? 4 : costs.month > 25 ? 2 : 0) + Math.min(3, vlan.length));
    const score = Math.round(exposureScore + patchScore + backupScore + expiryScore + costScore);
    return {
      score: Math.max(0, Math.min(100, score)),
      breakdown: [
        { key: "exposure", label: "Exposure", score: exposureScore, max: 25, notes: exposure.high + exposure.medium ? `${exposure.high + exposure.medium} public risk${exposure.high + exposure.medium === 1 ? "" : "s"}` : "No flagged public exposures" },
        { key: "patch", label: "Patch / EOL", score: patchScore, max: 25, notes: patch.eol || patch.near || patch.stalePatch ? `${patch.eol} EOL, ${patch.near} near EOL, ${patch.stalePatch} stale patches` : "No EOL or stale-patch flags" },
        { key: "backup", label: "Backup / restore", score: backupScore, max: 20, notes: `${uptime.backupMissing || 0} missing backups, ${disaster.untestedCount} never tested` },
        { key: "expiry", label: "Certificates", score: expiryScore, max: 15, notes: certs.expired || certs.soon ? `${certs.expired} expired, ${certs.soon} within 14 days` : "No expiring certificates" },
        { key: "cost", label: "Cost / waste", score: costScore, max: 15, notes: `~$${costs.month.toFixed(2)}/mo, ${waste.length} waste flag${waste.length === 1 ? "" : "s"}` }
      ],
      exposure,
      patch,
      certs,
      disaster,
      costs,
      waste,
      vlan,
      hostCount
    };
  }

  async function pinBits(pin, salt, iter) {
    const enc = new TextEncoder();
    const material = await subtle().importKey("raw", enc.encode(String(pin || "")), "PBKDF2", false, ["deriveBits"]);
    return subtle().deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, material, 256);
  }

  async function makePinRecord(pin) {
    if (!/^\d{4,8}$/.test(String(pin || ""))) throw new Error("Use a PIN of 4 to 8 digits.");
    const salt = randomBytes(16);
    const iter = PBKDF2_ITERS;
    const bits = new Uint8Array(await pinBits(pin, salt, iter));
    return { v: 1, salt: b64url(salt), iter, hash: b64url(bits) };
  }

  async function verifyPin(record, pin) {
    if (!record || !record.hash || !record.salt) return false;
    const bits = new Uint8Array(await pinBits(pin, fromB64url(record.salt), record.iter || PBKDF2_ITERS));
    const expect = fromB64url(record.hash);
    if (bits.length !== expect.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expect[i];
    return diff === 0;
  }

  return {
    PBKDF2_ITERS,
    NEAR_EOL_DAYS,
    STALE_PATCH_DAYS,
    CERT_WARN_DAYS,
    UPS_EFFICIENCY,
    UPS_USABLE,
    EXPOSURE_LABELS,
    findSecrets,
    scanLabForSecrets,
    encryptPayload,
    decryptPayload,
    isPublicExposure,
    riskyExposure,
    labExposure,
    matchEol,
    eolStatus,
    labPatchStatus,
    parseCidr,
    ipInCidr,
    isIotHost,
    labVlanIssues,
    labCerts,
    labDisaster,
    upsRuntime,
    labUps,
    labRate,
    hostMonthlyCost,
    serviceCosts,
    labCosts,
    inPeakWindow,
    touAdvice,
    wasteFlags,
    paybackMonths,
    powerSyncSnapshot,
    diffPowerSync,
    labHealth,
    makePinRecord,
    verifyPin,
    formatHour
  };
});
