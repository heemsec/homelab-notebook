# vendor/

`sentry.min.js` is @sentry/browser 10.78.0 (MIT licence), bundled with esbuild by `vendor-build/build.mjs` with only `init`, `close`, `captureException` and the global error handlers. It is loaded from this folder, never from a CDN, and only after the user turns on crash reports in Settings.
