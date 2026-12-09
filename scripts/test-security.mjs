import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = require(path.join(root, "labs-core.js"));
const Sec = require(path.join(root, "security-core.js"));
const Lock = require(path.join(root, "app-lock.js"));
const eolTable = JSON.parse(fs.readFileSync(path.join(root, "data/eol.json"), "utf8"));
const now = Date.parse("2026-11-15T12:00:00-08:00");

// --- secrets ---
assert.equal(Sec.findSecrets("Just a normal note about the rack.").length, 0);
assert.ok(Sec.findSecrets("password=hunter2").some((h) => h.type === "password"));
assert.ok(Sec.findSecrets("-----BEGIN RSA PRIVATE KEY-----\nMIIE").some((h) => h.type === "private-key"));
assert.ok(Sec.findSecrets("Key AKIAIOSFODNN7EXAMPLE used by a bot").some((h) => h.type === "aws-key"));
assert.ok(Sec.findSecrets("ghp_abcdefghijklmnopqrstuvwxyz0123456789").some((h) => h.type === "github-token"));
assert.ok(Sec.findSecrets("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.abcdeffake").some((h) => h.type === "jwt"));
const labSecrets = {
  hosts: [{ name: "pve1", notes: "api_key=supersecretvalue", services: [{ name: "UI", notes: "ok" }] }]
};
assert.ok(Sec.scanLabForSecrets(labSecrets).some((f) => f.path.includes("notes")));

// --- crypto round-trip and wrong passphrase ---
const payload = { app: "homelab-notebook", hosts: [{ name: "pve1", idleWatts: 8 }] };
const env = await Sec.encryptPayload(payload, "correct-horse-battery", "share");
assert.equal(env.v, 1);
assert.equal(env.alg, "PBKDF2-SHA256-AES-GCM");
assert.ok(env.iter >= 310000);
assert.ok(env.salt && env.iv && env.ct);
const opened = await Sec.decryptPayload(env, "correct-horse-battery");
assert.equal(opened.hosts[0].name, "pve1");
await assert.rejects(() => Sec.decryptPayload(env, "wrong-passphrase"), /passphrase doesn’t unlock/);
await assert.rejects(() => Sec.encryptPayload(payload, "short"), /at least 8 characters/);

const token = await Core.encodeEncryptedEnvelope(env);
assert.match(token, /^e=[jz]\./);
const incoming = await Core.parseIncomingLink("#" + token);
assert.equal(incoming.kind, "encrypted");
assert.equal(incoming.envelope.alg, "PBKDF2-SHA256-AES-GCM");

// --- PIN lock ---
const pinRec = await Sec.makePinRecord("2468");
assert.equal(await Sec.verifyPin(pinRec, "2468"), true);
assert.equal(await Sec.verifyPin(pinRec, "0000"), false);
await assert.rejects(() => Sec.makePinRecord("12"), /4 to 8 digits/);
assert.equal(Lock.isEnabled(), false);

// --- exposure ---
const pve = { name: "pve1", type: "proxmox-node", services: [{ name: "Proxmox UI", port: "8006", exposure: "forward" }] };
const ssh = { name: "pi-dns", type: "pi", services: [{ name: "SSH", port: "22", exposure: "forward" }] };
const lanOnly = { name: "pve1", type: "proxmox-node", services: [{ name: "Proxmox UI", port: "8006", exposure: "lan" }] };
assert.ok(Sec.riskyExposure(pve, pve.services[0]));
assert.equal(Sec.riskyExposure(lanOnly, lanOnly.services[0]), null);
assert.ok(Sec.riskyExposure(ssh, ssh.services[0]).reasons.some((r) => /SSH/.test(r)));
const exp = Sec.labExposure({ hosts: [pve, ssh, lanOnly] });
assert.ok(exp.high >= 2);

// --- EOL / patch ---
const debian11 = Sec.eolStatus("Debian", "11", "2026-11-01", eolTable, now);
assert.equal(debian11.status, "eol");
const proxmox8 = Sec.eolStatus("Proxmox VE", "8.4", "2026-01-01", eolTable, now);
assert.equal(proxmox8.status, "eol");
assert.equal(proxmox8.stalePatch, true);
const win2016 = Sec.eolStatus("Windows Server", "2016", "2026-11-01", eolTable, now);
assert.equal(win2016.status, "near");
const ubuntu2404 = Sec.eolStatus("Ubuntu", "24.04.5 LTS", "2026-11-01", eolTable, now);
assert.equal(ubuntu2404.status, "ok");
const pihole5 = Sec.eolStatus("Pi-hole", "5", "2026-11-01", eolTable, now);
assert.equal(pihole5.status, "previous-major");
const staleOk = Sec.eolStatus("Ubuntu", "24.04", "2026-09-01", eolTable, now);
assert.equal(staleOk.status, "stale-patch");
assert.equal(staleOk.stalePatch, true);

// --- VLAN / CIDR ---
assert.equal(Sec.ipInCidr("192.168.1.10", "192.168.1.0/24"), true);
assert.equal(Sec.ipInCidr("192.168.40.10", "192.168.1.0/24"), false);
const vlanLab = {
  vlans: [
    { id: "v1", name: "LAN", subnet: "192.168.1.0/24", isMain: true },
    { id: "v40", name: "IoT", subnet: "192.168.40.0/24" }
  ],
  hosts: [
    { name: "cam-porch", type: "other", iot: true, vlan: "LAN", ip: "192.168.40.10" },
    { name: "plug", type: "other", notes: "IoT plug", vlan: "IoT", ip: "192.168.40.11" }
  ]
};
const vlanIssues = Sec.labVlanIssues(vlanLab);
assert.ok(vlanIssues.some((i) => i.kind === "iot-on-main"));
assert.ok(vlanIssues.some((i) => i.kind === "ip-outside-subnet"));
assert.equal(vlanIssues.filter((i) => i.host.name === "plug").length, 0);

// --- certs ---
const certs = Sec.labCerts({
  certs: [
    { name: "lab", domain: "lab.example", expires: "2026-11-20" },
    { name: "old", domain: "old.example", expires: "2026-10-01" },
    { name: "ok", domain: "ok.example", expires: "2027-06-01" }
  ]
}, now);
assert.equal(certs.soon, 1);
assert.equal(certs.expired, 1);

// --- DR ---
const dr = Sec.labDisaster({
  hosts: [
    { name: "nas", restoreOrder: 2, lastRestoreTest: "2026-10-01", restoreSteps: "Import config." },
    { name: "pve1", restoreOrder: 1 }
  ]
}, now);
assert.equal(dr.restorePlan[0].name, "pve1");
assert.equal(dr.untestedCount, 1);

// --- UPS runtime ---
const runtime = Sec.upsRuntime({ batteryWh: 100 }, 90);
assert.ok(Math.abs(runtime.hours - ((100 * 0.8 * 0.9) / 90)) < 1e-9);
const upsLab = {
  upsList: [{ id: "u1", name: "rack-ups", model: "Sample 1500", va: 1500, watts: 900, batteryWh: 150 }],
  hosts: [
    { id: "pve", name: "pve1", type: "proxmox-node", upsId: "u1", idleWatts: 8, loadWatts: 35, loadPct: 20, hours: 24 },
    { id: "nas", name: "tank", type: "nas", upsId: "u1", idleWatts: 35, loadWatts: 57, loadPct: 20, hours: 24 }
  ]
};
const upsRows = Sec.labUps(upsLab, Core);
assert.equal(upsRows[0].hosts.length, 2);
assert.ok(upsRows[0].hours > 0);

// --- cost per service ---
const costHost = {
  id: "pve",
  name: "pve1",
  type: "proxmox-node",
  idleWatts: 30,
  loadWatts: 30,
  loadPct: 100,
  hours: 24,
  services: [{ name: "UI", costWeight: 1 }, { name: "PBS", costWeight: 1 }]
};
const costs = Sec.serviceCosts(costHost, { rate: 0.2 }, Core);
const expectedMonth = (30 * 24 * (365 / 12) / 1000) * 0.2;
assert.ok(Math.abs(costs.total - expectedMonth) < 1e-9);
assert.ok(Math.abs(costs.shares[0].cost - expectedMonth / 2) < 1e-9);
const weighted = Sec.serviceCosts({
  ...costHost,
  services: [{ name: "UI", costWeight: 1 }, { name: "PBS", costWeight: 3 }]
}, { rate: 0.2 }, Core);
assert.ok(Math.abs(weighted.shares[1].cost - expectedMonth * 0.75) < 1e-9);

// --- waste + TOU ---
const waste = Sec.wasteFlags({
  hosts: [
    { name: "idle-box", type: "pi", idleWatts: 20, loadWatts: 25, loadPct: 2, hours: 24 },
    { name: "ok-pi", type: "pi", idleWatts: 3, loadWatts: 8, loadPct: 20, hours: 24 }
  ]
}, Core);
assert.ok(waste.some((f) => f.kind === "high-idle" && f.host.name === "idle-box"));
assert.ok(waste.some((f) => f.kind === "low-util" && f.host.name === "idle-box"));
assert.equal(waste.filter((f) => f.host.name === "ok-pi").length, 0);
assert.equal(Sec.inPeakWindow({ touEnabled: true, peakStart: 16, peakEnd: 21 }, 18), true);
assert.equal(Sec.inPeakWindow({ touEnabled: true, peakStart: 16, peakEnd: 21 }, 10), false);
assert.match(Sec.touAdvice({ touEnabled: true, peakStart: 16, peakEnd: 21 }).backup, /off-peak/);

// --- health score ---
const healthy = Sec.labHealth({
  rate: 0.2,
  hosts: [{
    name: "pve1", type: "proxmox-node", os: "Ubuntu", osVersion: "24.04", lastPatched: "2026-11-01",
    backupLocation: "NAS", lastUpdated: "2026-11-10", lastRestoreTest: "2026-11-01", restoreSteps: "Reinstall.",
    idleWatts: 8, loadWatts: 35, loadPct: 20, hours: 24,
    services: [{ name: "Proxmox UI", port: "8006", exposure: "lan" }]
  }],
  certs: [{ name: "lab", domain: "lab.example", expires: "2027-06-01" }]
}, { Core, eolTable, now });
assert.ok(healthy.score >= 90, "healthy score was " + healthy.score);
assert.equal(healthy.breakdown.length, 5);
const sick = Sec.labHealth({
  rate: 0.4,
  hosts: [{
    name: "pve1", type: "proxmox-node", os: "Proxmox VE", osVersion: "7", lastPatched: "2020-01-01",
    idleWatts: 200, loadWatts: 200, loadPct: 2, hours: 24,
    services: [{ name: "Proxmox UI", port: "8006", exposure: "forward" }]
  }],
  certs: [{ name: "old", domain: "old.example", expires: "2026-01-01" }]
}, { Core, eolTable, now });
assert.ok(sick.score < healthy.score);
assert.ok(sick.score <= 70, "sick score was " + sick.score);

// --- power sync diff ---
const syncLab = {
  hosts: [
    { id: "a", name: "pve1", type: "proxmox-node", idleWatts: 8, loadWatts: 35, lastUpdated: "2026-11-01" },
    { id: "b", name: "pi-dns", type: "pi", idleWatts: 3, loadWatts: 8 }
  ]
};
const snap = Sec.powerSyncSnapshot(syncLab, Core);
const changedLab = {
  hosts: [
    { id: "a", name: "pve1", type: "proxmox-node", idleWatts: 10, loadWatts: 40, lastUpdated: "2026-11-15" },
    { id: "c", name: "switch-8", type: "switch", idleWatts: 4, loadWatts: 8 }
  ]
};
const diff = Sec.diffPowerSync(changedLab, snap, Core);
assert.equal(diff.changed.length, 1);
assert.equal(diff.added.length, 1);
assert.equal(diff.removed.length, 1);
assert.equal(diff.total, 3);

// --- payback ---
const pay = Sec.paybackMonths(80, 20, 360, 0.2, 24);
const monthly = ((80 - 20) * 24 * (365 / 12) / 1000) * 0.2;
assert.ok(Math.abs(pay.monthlySavings - monthly) < 1e-9);
assert.ok(Math.abs(pay.months - (360 / monthly)) < 1e-9);
assert.equal(Sec.paybackMonths(20, 80, 360, 0.2, 24).months, null);

// --- #p= v2 fields survive a round trip ---
const interopLab = {
  version: 1,
  updatedAt: "2026-11-15T20:00:00.000Z",
  rate: 0.25,
  voltageMode: "120",
  voltage: 120,
  breaker: 15,
  upsList: [{ id: "u1", name: "rack-ups", model: "Sample 1500", va: 1500, watts: 900, batteryWh: 150 }],
  hosts: [
    { id: "host-pve1", name: "pve1", type: "proxmox-node", idleWatts: 8, loadWatts: 35, lastUpdated: "2026-11-10", powerLinked: true, upsId: "u1" }
  ]
};
const payloadDefault = Core.toInterop(interopLab, "Sync sample", "homelab-notebook");
assert.equal(payloadDefault.v, 1);
assert.equal(payloadDefault.devices[0].id, "host-pve1");
assert.equal(payloadDefault.devices[0].updatedAt, "2026-11-10");
assert.equal(payloadDefault.devices[0].linked, true);
assert.equal(payloadDefault.rate, 0.25);
assert.equal(payloadDefault.ups[0].batteryWh, 150);
const payloadV2 = Core.toInterop(interopLab, "Sync sample", "homelab-notebook", { v2: true });
assert.equal(payloadV2.v, 2);
assert.equal(payloadV2.devices[0].id, "host-pve1");
const upgradePayload = Core.toInterop(interopLab, "Sync sample", "homelab-notebook", {
  upgrade: { hostId: "host-pve1", name: "pve1", currentW: 13.4, newW: 8, price: 200, rate: 0.25 }
});
assert.equal(upgradePayload.upgrade.price, 200);
const pToken = await Core.encodeInterop(payloadV2);
const back = await Core.decodeInterop("#" + pToken);
assert.equal(back.v, 2);
assert.equal(back.devices[0].id, "host-pve1");
const asLab = Core.hostsFromInterop(back, []);
assert.equal(asLab.hosts[0].powerId, "host-pve1");
assert.equal(asLab.hosts[0].lastUpdated, "2026-11-10");

// compact share still round-trips new fields
const shared = await Core.encodeShare(interopLab, "Sync sample");
const openedShare = await Core.decodeShare(shared);
assert.equal(openedShare.hosts[0].upsId, "u1");
assert.equal(openedShare.rate, 0.25);
assert.equal(openedShare.upsList[0].name, "rack-ups");

console.log("security tests passed");
