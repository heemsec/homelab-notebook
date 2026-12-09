# Google Play Billing (HomeLab Notebook)

Nothing in this repo charges a card. The web build never loads the purchase UI. The Android app does, through the PlayBilling Capacitor plugin.

The Pro product id is `pro_themes` (one-time, non-consumable, $2.99). **One purchase unlocks every Pro feature** (extra labs, backups, CSV and encrypted exports, merge and re-sync, the exposure map, recovery card and health score, and the four Pro color themes): the whole app asks a single "has Pro" flag. Purchase and **Restore purchases** go through Google's official Play Billing Library (wrapped by our small PlayBilling Capacitor plugin).

Verification is on the device only. There is no server and no server URL anywhere:

1. Google Play returns the purchase JSON and its signature. The plugin checks the signature against the Play licensing public key (RSA, SHA1withRSA). Anything that doesn't verify is ignored.
2. A verified, purchased `pro_themes` that isn't acknowledged yet is acknowledged with Google Play (within Play's 3-day window; retried on every query until it sticks).
3. The plugin calls `queryPurchasesAsync` on every launch and every resume, and again on Restore. A refunded or revoked purchase is no longer returned, so Pro locks again. Only when Play can't be reached at all does the app fall back to the last state Play confirmed on this device.

**Fail safe:** if the build has no license key (or the placeholder `PLAY_LICENSE_KEY_NOT_SET`), nothing verifies. Pro stays locked, **Get Pro** is disabled ("Pro purchases aren't turned on in this build yet") and no purchase is acknowledged. Do not publish a build with the placeholder.

On the web and the installed page Pro stays locked and Settings says "Pro is available in the Android app." There is no preview switch in the UI.

## Products

| Product id | Kind | Price | What it does |
|---|---|---|---|
| `pro_themes` | Non-consumable | $2.99 in Play Console (the app shows whatever price Play returns) | Unlocks Pro on devices signed in to the same Google account. |
| `homelabnotebook_tip_small` | Consumable | Set in Play Console (suggested $0.99) | A tip. Unlocks nothing. Can be bought again. |
| `homelabnotebook_tip_medium` | Consumable | Set in Play Console (suggested $2.99) | A tip. Unlocks nothing. Can be bought again. |
| `homelabnotebook_tip_large` | Consumable | Set in Play Console (suggested $4.99) | A tip. Unlocks nothing. Can be bought again. |

Prices on the buttons are the localized strings Play returns. The app does not invent a price.

## Where it shows up

- Web and the installed page: Pro stays locked and Settings says Pro is available in the Android app. Tip buttons are not in the page.
- Android: **Get Pro** and **Restore purchases** sit with the labs. A **Leave a tip** section with the three tips is only in the Android app.

## What Pro unlocks in this app

Free: one lab, inventory, diagram, cheat sheet, share links, starter templates, the uptime checklist, copy IP/MAC, open a service URL, watts fields, watts suggestions, lab totals, the 80% breaker check, and **Price it in HomeLab Power** (one-way send is free).

Opening a received Power or Notebook link as a read-only view, or loading it as a new lab on the first lab slot, is free.

Pro: more than one lab, a full backup/restore file, CSV export, merging a received link into an existing lab, and re-sync of previously linked hosts.

Pro in Notebook does not require Pro in HomeLab Power, and the other way around. Each app gates only its own import and re-sync. See INTEROP.md.

## Play Console

Create and activate these one-time products on the HomeLab Notebook application (`io.github.heemsec.homelabnotebook`):

- `pro_themes` (non-consumable; price chosen by Nick)
- `homelabnotebook_tip_small` (consumable)
- `homelabnotebook_tip_medium` (consumable)
- `homelabnotebook_tip_large` (consumable)

The tips are consumable because the app calls `consumeAsync`. Play Console also needs a Payments merchant profile, tax information and the products created and active before any purchase can be tested.

### Where to paste the Play licensing key

Play Console > your app > Monetize > Monetization setup > **Licensing** > "Base64-encoded RSA public key". The key is never committed. `android/app/build.gradle` reads it from, in order:

1. the Gradle property: `./gradlew bundleRelease -PplayLicenseKey=MIIBIj...` (or `playLicenseKey=...` in `~/.gradle/gradle.properties`),
2. the environment variable `PLAY_LICENSE_KEY`,
3. the git-ignored local file `keys/play.properties` (`playLicenseKey=MIIBIj...`).

If none is set the build uses the placeholder `PLAY_LICENSE_KEY_NOT_SET` and prints a warning. Tip prices and Pro purchasing both need the key. The key is public, but keep it out of the repo anyway so each build says where it came from.

The plugin payload matches HomeLab Power (`getState`, `restore`, `purchase`, `billingUpdate`, `pendingTips`). Grant Pro only for a `PURCHASED` `pro_themes`, then acknowledge it. Never grant Pro for a tip. Never consume Pro. Consume a verified tip so it can be bought again.
