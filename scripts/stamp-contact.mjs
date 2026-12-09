// The ONE place the contact address lives is site/contact.config.json. It is shown ONLY in privacy.html and terms.html
// (and the Play listing). This stamps it there and, with --check, fails if a file disagrees or if any other page shows it. Usage: node scripts/stamp-contact.mjs [--check] [extra files...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { email } = JSON.parse(fs.readFileSync(path.join(root, 'contact.config.json'), 'utf8'));
if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(email)) throw new Error('contact.config.json has no valid email');
const check = process.argv.includes('--check');
const files = ['privacy.html', 'terms.html'].map((f) => path.join(root, f)).concat(process.argv.slice(2).filter((a) => !a.startsWith('--')));
const A = /(<a data-contact href="mailto:)[^"]*(">)[^<]*(<\/a>)/g;      // links in HTML
const M = /(<!--contact-->)[^<]*(<!--\/contact-->)/g;                    // plain text in markdown
let bad = 0;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const n = s.replace(A, `$1${email}$2${email}$3`).replace(M, `$1${email}$2`);
  if (n !== s) { if (check) { console.error('out of date:', f); bad++; } else { fs.writeFileSync(f, n); console.log('stamped', f); } }
}
const found = new Set();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) found.add(m[0]);
const stray = [...found].filter((e) => e !== email);
if (stray.length) { console.error('other addresses found:', stray.join(', ')); bad++; }
// The app page, scripts and manifest must not show the address at all.
const must = ['index.html', 'app.js', 'brand.js', 'manifest.webmanifest', 'sw.js'].map((f) => path.join(root, f));
for (const f of must) if (fs.existsSync(f) && (fs.readFileSync(f, 'utf8').includes(email) || /data-contact|mailto:/.test(fs.readFileSync(f, 'utf8')))) { console.error('contact address must not appear in', path.basename(f)); bad++; }
if (bad) process.exit(1);
console.log(check ? 'contact address consistent' : 'done');
