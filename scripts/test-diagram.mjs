// Diagram zoom math and export helpers (the browser behaviour is covered by check.mjs).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { math } = require(path.join(root, 'diagram-view.js'));
const Ex = require(path.join(root, 'diagram-export.js'));

// zoom stays anchored on the pointer and is clamped to 25%..400%
let v = { s: 1, x: 10, y: 20 };
const z = math.zoomAt(v, 2, 150, 90);
assert.equal(z.s, 2);
assert.ok(Math.abs((150 - z.x) / z.s - (150 - v.x) / v.s) < 1e-9 && Math.abs((90 - z.y) / z.s - (90 - v.y) / v.s) < 1e-9);
assert.equal(math.zoomAt({ s: 3.9, x: 0, y: 0 }, 5, 0, 0).s, 4);
assert.equal(math.zoomAt({ s: 0.3, x: 0, y: 0 }, 0.1, 0, 0).s, 0.25);
assert.equal(math.MIN, 0.25); assert.equal(math.MAX, 4);
// fit never enlarges past 100% and centres the content
const f = math.fit(1000, 500, 400, 300);
assert.ok(f.s < 0.4 && f.s >= 0.25 && Math.abs(f.x - (400 - 1000 * f.s) / 2) < 1e-9);
assert.equal(math.fit(100, 50, 400, 300).s, 1);
// content can't be dragged completely away
const lim = math.limit({ s: 1, x: -5000, y: 5000 }, 800, 400, 300, 300);
assert.ok(lim.x <= -800 + 48 + 1e-9 + 0 && lim.x >= 48 - 800 - 1e-9 && lim.y <= 300 - 48 + 1e-9);

// export helpers
assert.equal(Ex.fileName('png', new Date(2026, 11, 9)), 'homelab-diagram-2026-12-09.png');
assert.equal(Ex.fileName('pdf', new Date(2027, 0, 5)), 'homelab-diagram-2027-01-05.pdf');
assert.ok(Ex.pickScale(800, 400) >= 2 && Ex.pickScale(800, 400) <= 4);
assert.ok(Ex.pickScale(100, 100) === 4);
assert.ok(Ex.pickScale(30000, 10000) < 1, 'huge diagrams are scaled down to fit canvas limits');
assert.deepEqual(Object.keys(Ex.FORMATS), ['png', 'jpeg', 'svg', 'pdf']);

// the hand-written PDF is a valid one-page PDF at the diagram's size (needs poppler's pdfinfo)
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const pdf = Ex.buildPdf(new Uint8Array(jpeg), 1, 1, 612.5, 306.25, new Date(Date.UTC(2026, 11, 9)));
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-')), 'd.pdf');
fs.writeFileSync(file, pdf);
const info = execFileSync('pdfinfo', [file]).toString();
assert.match(info, /Pages:\s+1/);
assert.match(info, /Page size:\s+612\.5 x 306\.25 pts/);
assert.match(info, /Title:\s+Homelab network diagram/);
const text = pdf.toString('latin1');
assert.ok(!/https?:|\/URI/.test(text), 'no links in the PDF');
console.log('diagram tests passed');
