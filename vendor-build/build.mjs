import { buildSync } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
const out = '../site/vendor/sentry.min.js';
mkdirSync('../site/vendor', { recursive: true });
buildSync({ entryPoints: ['entry.js'], bundle: true, minify: true, format: 'iife', target: ['es2020'], outfile: out, legalComments: 'none',
  define: { __SENTRY_DEBUG__: 'false', __SENTRY_TRACING__: 'false', __RRWEB_EXCLUDE_IFRAME__: 'true', __RRWEB_EXCLUDE_SHADOW_DOM__: 'true', __SENTRY_EXCLUDE_REPLAY_WORKER__: 'true' } });
const v = JSON.parse(readFileSync('node_modules/@sentry/browser/package.json', 'utf8')).version;
writeFileSync('../site/vendor/README.md', `# vendor/\n\n\`sentry.min.js\` is @sentry/browser ${v} (MIT licence), bundled with esbuild by \`vendor-build/build.mjs\` with only \`init\`, \`close\`, \`captureException\` and the global error handlers. It is loaded from this folder, never from a CDN, and only after the user turns on crash reports in Settings.\n`);
console.log('built', v);
