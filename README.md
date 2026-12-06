# The Grimoire — MTG Deck Builder

A browser-based deck builder and collection tracker for Magic: The Gathering, focused on Commander. Card data and images come from the [Scryfall API](https://scryfall.com/docs/api).

**Use it at [the-grimoire.app](https://the-grimoire.app)**: it works in any modern browser, installs like an app on phones and computers, and works offline. There is also a portable Windows app that updates itself: unzip `the-grimoire-portable.zip` from the [latest release](https://github.com/balogconnor-design/the-grimoire/releases/latest) and run `The Grimoire.exe`. Bugs and ideas: [open an issue](https://github.com/balogconnor-design/the-grimoire/issues/new/choose).

Everything is stored locally in your browser (IndexedDB). There's no account, no server and no sync. Use **Collection → Export & backup** to keep a copy of your data or move it to another device.

## Install

**On a computer (Windows, Mac, Linux):** open [the-grimoire.app](https://the-grimoire.app) in Chrome or Edge and click the install icon at the right of the address bar (or menu → *Install The Grimoire*). It opens in its own window and works offline. It updates itself: when a new version is out, a bar offers **Reload**.

**On Android, two choices:**
- *The web app:* open the site in Chrome → menu → *Install app* (or *Add to Home screen*).
- *The Android app (APK):* on the phone, open **https://the-grimoire.app/download** (always the newest APK, no GitHub account needed), or open the [latest release](https://github.com/balogconnor-design/the-grimoire/releases/latest) and download `the-grimoire-<version>.apk`. Open the downloaded file. The first time, Android asks to allow installs from your browser or Files app: tap **Settings**, turn on **Allow from this source**, go back and tap **Install**. If Play Protect warns about an unknown app, choose **Install anyway** (the app is open source and signed by its developer).
  - *Updating:* the app checks for new versions once a day and shows **⬆ Update available** in 🔔 (Settings → Updates turns this off). Tap it (or Settings → Updates) and **Download and install**: the app downloads the new APK and opens Android's installer; tap **Update**. The first time, Android asks you to allow The Grimoire to install apps. Your data stays. Never uninstall to update: uninstalling deletes the app's data.
  - *How in-app updates work:* `android/app/src/main/java/app/thegrimoire/ApkUpdaterPlugin.java` (an app-local Capacitor plugin, called from `src/lib/apkUpdate.ts`) downloads `the-grimoire-<version>.apk` from that version's GitHub release into the app's cache, checks it is the same app, a newer version and signed with the same key as the installed one, and only then opens the installer (`REQUEST_INSTALL_PACKAGES`). A mismatched APK (such as a pull-request debug build) is refused with a message instead of reaching Android's "App not installed".
  - *Automatic update tracking:* [Obtainium](https://github.com/ImranR98/Obtainium) can watch this repository's releases and install new APKs for you. Add the app with the URL `https://github.com/balogconnor-design/the-grimoire`.
  - Combo checks need the website; everything else works offline in the app.

**On iPhone or iPad:** open the site in Safari → Share → *Add to Home Screen*. Install it before adding anything: the home-screen app keeps its own data, separate from Safari.

**Moving your data, or keeping it safe:** each browser, installed app and phone keeps its own separate data. Make a backup with **Settings → Backup → Back up or restore… → Full backup** (or Collection → Export & backup); on a phone, choose *Save to Files* or *Drive* in the share sheet. On the other device, open the same window → **Restore**, pick the file, and choose **Merge** (keep what's there and add the backup) or **Replace** (make it an exact copy). A brand-new, empty library also offers **Restore a backup**.

## Android app (for developers)

The APK is the same Vite build inside a WebView, made with [Capacitor](https://capacitorjs.com) (`capacitor.config.ts`, project in `android/`). Nothing Android-related is built locally: `.github/workflows/android.yml` builds a debug APK on pull requests that touch the Android project, and a signed release APK when a version tag is pushed, attaching it to a GitHub Release.

- **Version:** one number, `version` in `package.json`, used by the web app (`__APP_VERSION__`), the APK (`versionName`; `versionCode` is `a*1000000 + b*10000 + c*100 + d`) and the release tag. To release: bump `package.json`, merge, then `git tag v<version> && git push origin v<version>`. The workflow refuses a tag that doesn't match.
- **Signing:** a PKCS#12 keystore (alias `grimoire`) that lives outside the repo with its owner, plus three Actions secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`. `android/app/build.gradle` reads them from the environment; `*.p12`, `*.jks` and `*.keystore` are git-ignored.
- **In the app:** `isNativeApp()` (`src/lib/device.ts`) turns off the service worker (updates come as APKs) and combo checks (the proxy only answers the website). Backups and exports are written to the app's cache with `@capacitor/filesystem` and handed to the share sheet with `@capacitor/share`. Opt-in watchlist alerts in the notification shade use `@capacitor/local-notifications`. `src/lib/updates.ts` checks the GitHub Releases API once a day and adds an inbox notice for a newer version.
- **Icons and splash:** `powershell -ExecutionPolicy Bypass -File scripts/make-android-icons.ps1` regenerates them from the logo.
- After changing web code, `npm run build && npx cap sync android` copies it into the Android project (the copied files are git-ignored; CI does this itself).

## Run it

```
npm install      # first time only
npm run dev      # opens http://localhost:5173
```

On Windows you can also double-click `Start The Grimoire.bat`, which installs dependencies if needed and opens the app.

| Command | What it does |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run build` | Static build in `dist/` |
| `npm run build:web` | Tests, then the static build (what Cloudflare Pages runs) |
| `npm run typecheck` | TypeScript check |
| `npm test` | Vitest suite (unit, storage and import tests; no network needed) |
| `npm run test:e2e` | Builds, then runs the Playwright smoke tests in Chromium, Firefox, WebKit and phone emulation (first time: `npx playwright install chromium firefox webkit`) |

> Pages and addresses: hash routes (`#/`, `#/deck/<id>`, `#/collection/<tab>`, `#/help`) are listed in one table in
> `src/lib/router.ts`. To add a page, add a `Route` variant and a pattern there, then render it in `App.tsx`.

> Internal names: the IndexedDB database and the backup file's `app` key are still `deckforge` (the project's old name). They must not be renamed, or existing data and old backups stop loading.

## Testing and CI

- **Unit tests** (`npm test`, `tests/`): Vitest with an in-memory IndexedDB.
- **Smoke tests** (`npm run test:e2e`, `e2e/`, `playwright.config.ts`): the production build served by `vite preview`, in
  desktop Chromium, Firefox and WebKit (Safari's engine) plus Android and iPhone emulation. They cover loading, saving a deck,
  card search, every collection tab, no sideways scrolling, backup → restore into a fresh browser, and working offline
  (Chromium only, the one engine Playwright can run service workers in). Scryfall is mocked with a saved card
  (`e2e/fixtures/sol-ring.json`), so no network is needed. The photo scanner test (`e2e/scan.spec.ts`) runs the real OCR
  engine on cards drawn in a canvas, under the Content-Security-Policy from `public/_headers` (added to every response,
  since `vite preview` sends none), in all five browsers.
- **GitHub Actions** (`.github/workflows/ci.yml`) runs typecheck, unit tests, build and smoke tests on every pull request and
  push to `main`. A failed run uploads the Playwright report. It uses about 5 of the 2,000 free monthly minutes per run.
- **Debug console on previews:** Cloudflare branch previews (not `main`, not local builds) include Eruda, an on-page console
  opened from a gear button, for checking errors on a phone without a computer attached.
- **Not automated:** real Safari on a Mac, real phones, and the installed app. Check those on a preview URL before merging
  anything that changes layout, storage or installing.

## Web version (Cloudflare Pages)

The same static build is hosted free on Cloudflare Pages at **https://the-grimoire.app**. There's almost no server: the browser
calls Scryfall directly and saves everything in that browser, as in the other versions.

- **Addresses:** `the-grimoire.app` is the only production address. The Pages project is `the-grimoire`, and
  its default address `the-grimoire-4rq.pages.dev` and `www.the-grimoire.app` both redirect to it (a Bulk Redirect and a Redirect Rule),
  so nobody ends up saving data on a second address. The domain's DNS is on Cloudflare.
- **Deploys:** Cloudflare builds from GitHub on every push. `main` is production; every other branch gets its own preview URL
  (`<branch>.the-grimoire-4rq.pages.dev`, not redirected). Preview URLs keep their own data, separate from production.
- **Combo proxy (the only server code):** `functions/api/combos.ts` is a Cloudflare Pages Function (free Workers tier,
  100,000 requests a day) at `POST /api/combos`. Commander Spellbook's API sends no CORS header, so the browser can't call it
  directly; the function checks the request comes from the site (or a preview/local address), allows at most 250 card names,
  forwards only the names, trims the answer and stores or logs nothing. The logic is in `shared/spellbook.ts`, which the Vite
  dev and preview servers also serve, so `npm run dev` needs no wrangler.
- **Build settings:** build command `npm run build:web` (a failing test blocks the deploy), output directory `dist`, Node version
  from `.node-version`.
- **Headers:** `public/_headers` sets the security headers (the Content-Security-Policy allows only `api.scryfall.com` and
  `*.scryfall.io`, for both images and the service worker's fetches, so a new outside source must be added there or it will be blocked). `script-src` includes `'wasm-unsafe-eval'` so the photo scanner's OCR engine can compile its WebAssembly; it allows no JavaScript `eval`. The engine's files are the app's own (`/tesseract/`, copied from `node_modules` by `vite.config.ts`), never a CDN. Built files are not given long cache lifetimes (see the comment in the file). `public/404.html` is the not-found page; having it also stops Pages from answering missing files with `index.html`. The portable
  build leaves this file out. To test it locally, run `npx wrangler pages dev dist` after a build.
- **The address must never change.** Like the portable port, saved data is tied to `https://the-grimoire.app`; moving to another
  address (including switching to `www.` or letting the domain lapse) leaves every user's data behind unless they back up and
  restore. Keep the domain on auto-renew.
- The web version, the portable app and the dev server each keep separate data; use **Export & backup** to move it between them.
- **Analytics:** Cloudflare Web Analytics (cookie-free visit counts) is switched on in the Pages project's dashboard; Cloudflare
  injects its script, which `public/_headers` allows (`static.cloudflareinsights.com`, `cloudflareinsights.com`). The Help page
  says so. Nothing about users' decks or collections is ever sent anywhere.
- **Installable app and offline (PWA):** `vite-plugin-pwa` (config in `vite.config.ts`) builds `manifest.webmanifest` and a
  service worker (`sw.js`). The service worker precaches the app so it opens offline, and caches Scryfall card images (up to 600,
  60 days) and other mana symbols as they're viewed (refreshed in the background, so a bad copy fixes itself). The six colour pips (W U B R G C) ship with the app in `public/symbols/` (copies of Scryfall's files), so they always load, offline too; a symbol that still fails to load shows as a text pip. A search that can't reach Scryfall says so with a **Try again** button. The Scryfall API is never cached, so search results and prices are always live.
  `src/components/UpdatePrompt.tsx` registers it and shows "A new version is available" with a Reload button when a deploy lands
  (it also checks hourly). The dev server never registers a service worker, and the portable build (port 47823) skips it too,
  because the launcher already works offline. To try it locally: `npm run build`, then `npx wrangler pages dev dist`.
- **Database upgrades across tabs:** `db()` in `src/lib/store.ts` handles IndexedDB's `blocking` and `blocked` events. When a
  newer version opens elsewhere and needs to upgrade, an older tab closes its connection, stops saving and shows "updated in
  another tab" with Reload (`DataSafety.tsx`). A tab that has to wait shows "Waiting for another tab" and continues once the other
  closes. Tested in `tests/db-upgrade.test.ts`.
- **Scryfall rate limits:** every Scryfall request goes through one queue in `src/lib/scryfall.ts`, at most about 9 a second. If
  Scryfall still answers 429 (too many requests), the request is retried once after its `Retry-After` wait (1 second if it gives
  none), and the queue waits too. A wait over 30 seconds fails straight away instead. Tested in `tests/scryfall-retry.test.ts`.
- **Several open tabs:** each tab keeps its own copy of the data in memory. After a save, `store.ts` names the changed stores on
  a `BroadcastChannel` ("grimoire-data") and every other tab reloads them, so no tab edits and saves over an out-of-date copy. A
  reload waits until the tab's own save in flight is done, so it never undoes it. Tested in `tests/tab-sync.test.ts` and e2e.
- **Crash screen:** `src/components/ErrorBoundary.tsx`. `App.tsx` wraps each page in one, keyed by path, so a crash shows
  "Something went wrong" with Reload and Copy error details while the header keeps working, and moving to another page clears it.
  `main.tsx` wraps the whole app in another as a last resort. `#/crash-test` throws on purpose to check it (e2e test in `smoke.spec.ts`).
- **Icons:** `public/icons/` is made from `src/assets/grimoire-logo.png` by
  `powershell -ExecutionPolicy Bypass -File scripts/make-icons.ps1`. Re-run it after changing the logo. The logo is 192×192, so the
  512px icons are enlarged; a 512px-or-larger logo would make them sharp.

## Portable (flash drive) build

Double-click `Build Portable.bat` (needs `npm install` once). It type-checks,
runs the tests, builds the app and produces:

- `Portable Build\The Grimoire\`: copy this folder to a drive and run `The Grimoire.exe`.
- `Portable Build\the-grimoire-<version>-portable.zip`: the same folder zipped for sharing (never includes a `data\` folder).

The launcher (`portable/Launcher.cs`, compiled with the csc.exe built into Windows) serves the app on `http://localhost:47823` and
opens it in an Edge/Chrome app window. That window's browser profile lives in the folder's `data\`, so saved data travels with the
drive. The port must never change, because the browser ties saved data to it. The portable app and the dev server (port 5173)
keep separate data; use **Backup** to move data between them. The `.exe` icon is made from `src/assets/grimoire-logo.png`, and its
version comes from `package.json`. Re-run the build after code changes; the `data\` folder is left alone.

**Releases and self-update.** On a version tag, the `portable` job in `.github/workflows/android.yml` runs
`build-portable.ps1 -SkipChecks` on a Windows runner. It attaches `the-grimoire-<version>-portable.zip` to the release the APK job
created, plus the same file as `the-grimoire-portable.zip`. The portable app checks GitHub once a day, as the Android app does
(`updatesInApp()` in `src/lib/device.ts`, `src/lib/updates.ts`). **Download and install** (`src/lib/portableUpdate.ts`) sends
`POST /__portable/update` to the launcher, which then:

1. downloads the zip and checks that it contains the app;
2. renames the running `.exe` and `app\` aside (Windows allows renaming a running `.exe`) and moves the new ones in;
3. answers the app, which reloads into the new version.

The new launcher runs from the next start, which also deletes the leftover `.old` files; `data\` is never touched. The request must
carry an `X-Grimoire-Update: 1` header and come from the app's own origin, so other websites can't trigger it. Copies built before
0.9.6.0 can't update themselves: replace the `.exe` and `app\` by hand once.

## Features

### Decks
- **Library:** all saved decks, filterable by status (In progress / Finished) and format, with a search for decks containing a card. Each tile has a **colour bar** under its art showing the colours the deck casts: front-face casting costs of main-deck spells only (commander included; back faces, costs in rules text and colour identity are ignored), with hybrid and Phyrexian pips counting for each colour. Bands are sized by each colour's share of the pips, with at least 15% for any colour present, in WUBRG order, blending where they meet; colorless decks get a grey bar. The tile's colour pips use the same colours (`src/lib/deckColors.ts`).
- **Add a deck to the collection:** **Add to collection** in the deck header's **⋯** menu opens a checklist of the deck's cards (main deck and sideboard, in the printing chosen in the deck, with the commander marked). Every card starts ticked; untick any you don't want, or use **Tick all** / **Untick all**. Options: only the cards you're missing (the default), skip basic lands, commit the copies to the deck, and the condition / source / date / price-paid row. It's the same flow as Collection → Add cards → From a deck, which now has the checklist too (`DeckToCollectionModal` in `src/components/AddCardsModal.tsx`).
- **New deck or import:** start empty, or **Import deck** from pasted text or a `.txt` file (Moxfield, Archidekt, MTGO and Arena formats). The deck is named after its commander, otherwise the file name. Cards come in as their default printing; change printings later in the deck.
- **Import results:** shows how many cards were added and lists any that couldn't be found, each with a button that searches for it. Two-faced and split cards (e.g. `Tony Stark // The Invincible Iron Man`, `Fire // Ice`) are matched by their full name. Archidekt exports keep their extras: `[Commander]` sets the commander, `[Sideboard]`, `[Maybeboard]` and other out-of-deck categories pick the board, and other categories (e.g. `[Ramp,Removal]`) become card tags (plain card types like `[Land]` are skipped). Color labels (`^Buy,#0066ff^`) are ignored.
- **Formats:** every Scryfall-tracked format, each with its own size, copy-limit, sideboard and legality rules.
- **Commander:** set a commander, shown with its art, with ★ on a deck row, **Set as Commander** in the card view, or by **dragging** a search result or a main-deck row onto the commander slot (it lights up while a card that can be the commander is dragged; one that can't says so). Its color identity limits search results, the basic land adder and legality checks. A new commander applies straight away: the deck search's **Identity** filter turns on and the search on screen runs again in its colors (after ★ Find a commander, that list is cleared instead). Toggling Identity or Legal re-runs the search too. While there's no commander, clicking the gold **No commander selected** banner does the same as **★ Find a commander**, and opens Card Search first if it's collapsed or hidden (the Search tab on phones). After either one, the **first card you add** (+, drag onto the deck list, or the card window, to any board) becomes the commander in the main deck. Running any other search, adding a card that can't be a commander, or leaving the deck cancels that.
- **Boards:** Main, Sideboard and Maybeboard. On desktop, drag a deck row onto another board's tab to move it there (the other tabs get a dashed outline while you drag; the commander stays put); the ⇄ menu on each row does the same anywhere. Export decklists as text.
- **Leave owned cards out of the price:** a **$** button on rows of cards you own (list, table and grid views; main deck and sideboard) leaves the copies you own out of the deck price, so it shows what's left to buy. The row's price turns green with a ✓ and the board, group, header, library tile and Metrics totals all follow. Only owned copies are left out (own 1 of 4 and 3 still count), using the same shared-pool ownership as the ✓ marks. Metrics → Price says how much of the deck you own, with **Leave out all owned cards** / **Count owned cards**. Saved with the deck.
- **Adding from search:** each result's + button (bottom-left of the card) adds to the board shown in the deck list. On desktop, drag a result onto the deck list to add it to that board, or onto a board tab to add it there; the card picture shown while dragging stays tile-sized in every browser.
- **Deck list views:** **List** (rows with a thin divider between cards), **Grid** (full card pictures, several per row in each group, with quantity and commander badges, ownership, and −/+ and price on hover; the picture also shows on hover only when tiles are narrow) or **Table** (qty, card, cost, type, up to 3 tags, price, owned, and −/+/🗑 buttons to change the quantity or remove the card; Type hides when the panel is narrow). Drag a column header's right edge to resize that column (every group's table follows; saved in this browser; double-click the edge to reset). Every view opens the card window, right-clicks into the view panel and keeps drag-to-regroup when grouped by tag. **Sort:** mana value, name, price, type, color or rarity, inside each group. View and sort are remembered in this browser.
- **Wide deck lists:** in List view, a deck list wide enough for it lays its groups out in 2 to 4 columns (each at least 430px; a group never splits across columns). **▥** in the toolbar (shown only when columns fit) switches between columns and one long list for that visit; **Settings → Decks → Columns in wide deck lists** sets the default. Once the deck list is at least 1000px wide, **⫽** at the end of the board tabs shows a second board beside Main (Main two thirds, the other one third): the Maybeboard by default, in a dashed purple card marked "Ideas · not in the deck", or the Sideboard ("Outside the main deck"); while split, the Sideboard and Maybeboard tabs choose which one is shown. The second board has compact rows (−/+, name, cost, price, ⇤ to move to Main, 🗑; click to open, hover for the art, right-click to pin). Drag a row from one board onto the other to move it (the commander stays in Main); search results dropped on either are added to that board. Split is remembered in this browser and folds back to tabs when the list gets narrower. **⤢ Focus** (end of the toolbar, desktop) hides Card Search and Metrics to their rails for the most room; **⤡** puts them back as they were.
- **Group by:** the deck list groups by Type, Tag, Mana value, **Color identity**, **Color** or **None** (a "Group by:" label beside the dropdown; None shows one list with no group headings, the commander first, in the chosen sort order). The colour groupings use guild, shard/wedge and four-colour names (Azorius, Jund, Glint-Eye…) and Five-Color; grouped by Color, lands get their own section (remembered in this browser). Grouped by tag, each card is listed once under its main tag: its first chosen Scryfall tag (in priority order), otherwise your own first chosen tag. Scryfall tag sections come first, then yours; cards with none of the chosen tags go under **Other**, and lands go under Lands unless you tagged them yourself. **Choosing sections:** the ⚙ next to the dropdown opens **Group by tags**, listing every tag in the deck with its card count and a tick box; by default the deck's most common tags (up to 18) are ticked. **Group by selected tags** applies and saves the selection for that deck in this browser; **Reset tags** goes back to the most common ones. Drag a card onto another tag it has to list it there (saved with the deck); sections for tags it doesn't have won't accept it. A **◆ Oracle tags** button beside the dropdown opens the Scryfall tag settings (below).
- **Metrics** (the right-hand panel, formerly Deck details): a requirements checklist, prices (the 10 most expensive cards), the win rate (see Win-rate tracker), collection coverage, a clickable mana curve, color split (pips, %, land sources), a mana base check (symbol share vs. source share per color) and a type breakdown. Every section folds away to its heading (click it); your open/closed choices are remembered in this browser. Starting states: **Requirements** opens by itself when the deck stops meeting them and closes once they're met; **Bracket estimate** starts folded showing "Bracket X · name" (red when over the target); **Combos** starts folded with just **Check combos** (checking opens the results; its "In this deck" and "One card away" parts fold too); **EDHREC** starts folded with just **Turn on EDHREC** (folded, it shows the salt total); **Price** always starts folded with the total in the header (opening it isn't remembered); **Mana base check** starts folded showing the symbol/land bars and percentages; **Mana producers** starts folded showing the Rocks/Dorks buttons; **Mana curve**, **Color split** and **Draw odds** start open (Color split folds to its bar and percentages). Header text on the right (e.g. "54 mana symbols") is a step larger and lighter in dark mode. the deck header shows the card count (e.g. `73/100`). Explainer text appears only under Bracket estimate, Combos, EDHREC, Color split, Mana producers and Draw odds. Spell // land MDFCs count as full mana sources but are shown separately (e.g. `29 +3 MDFC`). A **Mana producers** panel lists rocks, dorks and other mana permanents with gross and net mana, what filters convert into, and which colors they fix; click Rocks/Dorks/Other to filter the deck list. Cards named in Deck Details (mana producers, bracket flags, EDHREC salt and suggestions; not the price list) work like search results: click to open the card view, drag onto the deck list to add, and rest the pointer on them to see the art. **Hover art** (deck list and these panels, desktop only) appears after 0.4 s so moving across a list doesn't flash pictures; once one is showing, the next card swaps in straight away. It opens on whichever side of the pointer has room and never runs past the window edge. The Collection pages use the same hover art: inventory, trade binder, overview alerts and movers, and a purchased deck's lots (click still opens the lot); on the buy list, watchlist and ledger, click a card name to open the card view. **Draw odds** shows the chance of drawing at least 1–4 cards of each card type and each tag (yours and Scryfall's) **in your first 7–20 cards**, with the turn you reach that card shown beside it past the opening hand (tick On the draw if you go second). Under Land, a row per colour gives the chance of at least that many lands (or spell // land cards) that make the colour; dual lands count for each colour, so the colour rows overlap rather than splitting the Land row. It uses hypergeometric math on the library (the commander is left out) and ignores mulligans and extra draws. The settings are remembered in this browser; click a row to filter the deck list.
- **Bracket estimate (Commander formats):** the lowest Commander bracket (beta, rules as of Wizards' February 9, 2026 update) the deck's cards allow, with the reasons: Game Changers (none in Brackets 1–2, up to 3 in Bracket 3), mass land denial (Bracket 4+) and extra-turn cards (none in Bracket 1; more than 2 reads as Bracket 4). Each flagged card is listed; click a group to show those cards in the deck list. Single-target land destruction is listed for information only. Combos count once you run a combo check (see Combos). Pick a **target bracket** for the deck (saved with it and in backups) and the panel warns when the cards go over it. Game Changer flags come from Scryfall card data; extra turns and land denial use the Scryfall tags.
- **EDHREC (Commander formats, off by default):** turn it on from a deck's details to see salt scores (EDHREC's 0–4 survey score, with the deck's total, average per nonland card and saltiest cards) and the cards most often played with your commander that you don't run yet, sorted by how many of its decks play them or by synergy, each with its price (TCGplayer market, from Scryfall; "—" when Scryfall has none) and a + button to add it. The list shows 10 cards; **Show all** grows it to about 14 rows, then it scrolls in its own box (header kept on top), so the rest of Metrics stays close by. Click any card (salty or suggested) to open the card view; on desktop, drag a card by its name onto the deck list to add it. Basic lands are left out. The salt list (about 2 MB) is downloaded once a week and commander pages once a day, and both are kept in the browser. Only the commander's name is sent to EDHREC, never your deck. If EDHREC can't be reached, the panel says so and the last saved data is used.
- **Combos (Commander formats, website only):** **Check combos** sends the deck's card names (nothing else) to Commander Spellbook through The Grimoire's combo proxy and lists the combos in the deck and the most played combos one card away, each with what it does, Spellbook's rating (Exhibition, Core, Powerful, Spicy, Ruthless), how it works and a link to Spellbook. Cards open, drag and show art like everywhere else; a one-card-away combo has a button to add the missing card. The last check is saved per deck, and the panel says when the deck has changed since. Checked combos feed the bracket estimate: Powerful and Spicy count as Bracket 3, Ruthless as Bracket 4 (`COMBO_TAG_BRACKET` in `src/lib/bracket.ts`).
- **Deck notes:** the deck header's **Notes** button opens a notes window for the deck (game plan, mulligans, cuts, combo lines), saved as you type and on close; a dot on the button shows the deck has notes. Notes live in the deck (`Deck.notes`), so they travel in backups and are kept when a snapshot is restored.
- **History (changelog and snapshots):** the deck header's **History** button opens the deck's changelog and snapshots. **Changes** is recorded automatically: every card added, removed or moved between boards and every commander change, per card name and board (switching printings is not a change). Changes made within 30 minutes of each other form one session and are netted out, so adding a card and removing it again leaves nothing; board moves read as "Main → Sideboard". Imports and restores get a session of their own, labelled. The newest 300 sessions are kept, inside the deck (so they travel in backups). **Snapshots** saves a named copy of the deck's cards (all boards, commander, tags, printings) in this browser; rename one by clicking its name, **Compare** it with the deck as it is, or **Restore** it. Restoring saves the current cards as a "Before restoring …" snapshot first and keeps the deck's name, format, notes and tags. Snapshots are stored apart from the deck (`decksnaps` store), included in backups, and deleted with the deck.
- **Compare:** **Compare** in the deck header's **⋯** menu compares two lists: A and B can each be this deck as it is now, one of its snapshots, or any other deck (⇄ swaps them). Pick Main, Sideboard or Maybeboard; a table gives cards, lands, average mana value, price and commander for each side with the difference, followed by **Only in A**, **Only in B**, **Different counts** (e.g. 10 → 12) and a folded **In both**. Cards are matched by name; click one to open the card view.
- **Tags and favorites:** tag decks, tag cards within a deck, and mark favorites.
- **Card favorites:** star any card from anywhere (☆ on search results, the card view, the Favorites tab), owned or not. Every search has a ★ Favorites button, and `is:fav` matches cards favorited anywhere. Unfavoriting a card also clears the star on its collection lots and deck rows.
- **Global tags:** tag a card itself (e.g. Sol Ring: `staple`, `ramp`) from any tag dialog. Global tags follow the card into every deck, search, collection row and printing, whether or not you own it or use it yet. Search them alone with `gtag:staple`; deck-only card tags stay separate (`cardtag:`).
- **Scryfall oracle tags (automatic, opt-in):** off until you turn them on (**◆ Turn on oracle tags** in the card view's Tags panel, the deck list when grouped by tag, the tag browser and the advanced search Tags section). The same button (**◆ Oracle tags**) opens a window to turn them off again or hide tags one by one, with Show all / Hide all (`Settings.scryfallTags`, `Settings.hiddenScryfallTags`, saved in this browser and in backups; `src/components/ScryfallTagSettings.tsx`). Off or hidden tags stay attached to the cards but are ignored everywhere: not shown, not grouped or sorted by, not counted in draw odds, and `#tag` / `stag:` don't match them or send them to Scryfall. Your own tags with the same name keep working as yours. The bracket estimate is the exception: it always reads every tag (extra turns, land denial). The bundled data isn't loaded until the tags are first turned on (or the bracket estimate needs it). Once on, 40 role tags from Scryfall Tagger are attached to every card automatically: ramp, mana rock, mana dork, cost reducer, draw, draw engine, removal, artifact removal, enchantment removal, bounce, board wipe, counterspell, tutor, recursion, reanimate, protection, fog, tokens, anthem, evasion, combat trick, counters matter, typal, landfall, blink, death trigger, sac outlet, lifegain, burn, pinger, untapper, mill, self-mill, discard, graveyard hate, copy, win condition, extra turn, land destruction, mass land denial. They have their own color and a dashed border, and can't be removed; your own tags work as before. **The card lists ship with the app** (`src/data/scryfall-tags.json`, loaded as its own chunk and cached for offline use), so the app never asks Scryfall for tags. They're collected once by `node scripts/build-scryfall-tags.mjs` (about 300 searches, ~7 minutes); re-run it when new sets come out and commit the updated file. The list and its order (the priority used when grouping by tag) are in `src/lib/scryfallTagList.json`.

### Search
- **Scryfall search:** full Scryfall syntax, every Scryfall sort order, and paging, on both the main page and the deck builder.
- **Result views:** show results as **Grid** (card pictures), **List** (one compact row per card: name, mana cost, type, first Scryfall tag, price, ☆ and +) or **Details** (taller rows adding rules text, P/T or loyalty, up to 3 tags and deck count). The choice is remembered in this browser. In List and Details the card picture appears on hover, a click opens the card view, and on the deck page rows drag onto the deck list like grid tiles.
- **Popular staples / Popular lands** (deck search, Commander formats): quick searches for the most played nonland cards and nonbasic lands by Scryfall's EDHREC order, within the deck's colours and format. In the deck search, cards already in the deck (any board) are greyed out rather than hidden.
- **Advanced search:** the fields from Scryfall's advanced search page in both searches: card name, rules text, type line (include or exclude types, match all or any), colors (exactly / including / at most), commander color identity, mana cost with symbol buttons, stats (mana value, power, toughness, power + toughness, loyalty, release year) with any comparison, formats (legal / restricted / banned), games (paper, Arena, MTGO), sets (searchable by code or name) and block, rarity, Scryfall's `is:` criteria (card, layout, land cycle and printing groups; each can be required or excluded), prices in USD / EUR / tix, artist, flavor text, lore finder, language, and result options (one per card, per artwork or every printing; sort direction; include extras). A **Tags** section at the top lists Scryfall's shown tags (in their colour; a Turn on… / Manage… link opens the oracle tag settings) and every tag you've made; click tags to select them and match **All**, **Any** or **None**. **Ownership** (in my collection / not) is in the Card section; favourites are the ★ Favorites button. A badge shows how many filters are set and the full query is shown under the form.
- **Collection-aware filters:** mix in local terms such as `is:owned`, `is:fav`, `tag:ramp`, `deck:atraxa`, `qty>=2`, `paid<10` or `gain>=50`. A query with only local terms searches the cards you own or use in decks.
- **Tag search:** `#ramp` finds cards with that tag in any scope (global tags, card tags, collection tags, deck tags); `#"card draw"` for tags with spaces, `-#ramp` to exclude. It works in the main search, the deck search and the deck list filter, and mixes with Scryfall terms (`t:creature #ramp`). Scryfall tags match `#ramp` too; `stag:ramp` matches only them, by name (`mana rock`) or Scryfall name (`mana-rock`). In the main and deck searches, `#ramp`, `tag:ramp` or `stag:ramp` naming one of the 40 Scryfall tags (while it's turned on and not hidden) asks Scryfall for every card with that tag (`otag:ramp`), with your own cards that match (including through a global tag of the same name) listed first; offline, your own cards still come back. Your own tags (`#staple`, `gtag:staple`) search the cards you have. `otag:` goes straight to Scryfall (every tag); in the deck and collection filters it checks the built-in tags.
- **Tags:** a button in the main and deck searches lists every tag on your cards with a count; click one or more to show the cards under each.
- **Saved searches:** keep favorite queries, shared across the main search, deck search and collection search.
- **View panel (deck page):** right-click any card on the deck page (search tiles and rows, deck rows, Metrics, EDHREC, Combos) to show it in a **View** panel under Card Search, with everything the card window shows; the search area shrinks to make room. Unpinned, right-clicking another card replaces it. The **pin** button in the panel header pins it: from then on every card you right-click is added to the panel instead, with no limit (the count shows next to View). Dragging any card onto the panel (a search result, a deck row, a card in the panel itself) pins it too; while dragging with no panel open, a **Drop here to pin** area appears under Card Search. Pinned cards can be shown as **Card** (one at a time with ‹ › and "n of N", or ← → while the panel has focus, with everything the card window shows), **Grid** (card pictures the size of the search results), **List** or **Details** (rows with the picture on hover), sorted by **Order pinned**, mana value, name, price, type, color or rarity (view and sort remembered in this browser). Grid and List load more as you scroll. Clicking a tile or row opens it in the Card view. **✕** on a tile or row (or **✕ Remove** in the Card view) takes one card out, and so does right-clicking a card in the panel (a tile, a row, or the picture in the Card view), with **Undo** on the message that follows; unpinning keeps only the card on show; the header **✕** closes the panel and clears it. Tiles and rows drag onto the deck list and keep their +, ☆, tag and collection buttons. The header chevrons collapse the panel to its header (⌄, since it sits at the bottom of the column), expand it (⌃) or, collapsed, hide it (‹) to a small **View** rail with the card count; a new card brings it back. Expanded, collapsed or hidden is remembered in this browser; the cards are cleared when you leave the deck. On wide screens (over 1400px) **⇥** in the panel header moves it to the right column, under Metrics, and **⇤** moves it back; nothing else moves it. On the right it shares the column with Metrics (half and half), takes most of it when Metrics is collapsed and all of it when Metrics is hidden (the Metrics rail then lies flat on top), and Card Search gets the whole left column. The side is remembered in this browser; narrower screens always keep it on the left. On iPhone and iPad (no right-click), use **📌 Pin to view panel** in the card window. Elsewhere in the app right-click keeps the browser's own menu.
- **Controls stay on top (deck page, desktop):** the Card Search bar and its buttons, the View panel's tools, and the deck list's board tabs and toolbar stay pinned to the top of their panel while its contents scroll, with a thin violet line underneath. Advanced search scrolls with the results. On mid-size screens, where the deck list grows with the page, its tabs and toolbar stick under the top bar. Phones scroll normally.
- **Collapse or hide Card Search:** the chevron in the Card Search header (⌃) collapses it to just the search bar and the first row of buttons (Advanced, Saved, Tags, Favorites), giving the View panel the room; searching, Advanced or Tags opens it again (⌄). Collapsed, the ‹ chevron hides it completely: a slim rail brings it back, the deck list and Metrics widen, and a pinned card keeps the column. Two clicks from expanded to hidden; remembered in this browser (desktop only; phones use the tabs).
- **Collapse or hide Metrics:** the same chevrons in the Metrics header. ⌃ collapses it to one summary line (average mana value, price, and the bracket estimate in Commander formats, red when over your target; other formats show format requirements met) under the legal badge; click the line or ⌄ to open it again. Collapsed, › hides it to a slim rail on the right (with the legal dot) and the deck list takes the room; on mid-size screens, where Metrics sits under the deck list, the rail lies flat. Clicking the rail brings it back collapsed. Remembered in this browser (desktop only; on phones the Metrics tab shows a bar that brings it back).
- **Arrow keys in the card window:** ← and → (or the ‹ › buttons, with "n of N") move to the previous or next card in the list the window was opened from: search results stay in search results, the deck list in the deck list.
- **Card view:** art (both faces), Oracle text, legality in every format, price, and a printing/art picker. A **Tags** panel lists the card's tags (this deck's, global, Scryfall). Opened from a deck, **Also in this deck** lists, for each tag, the other main-deck cards with it; click one to switch to that card. **List under …** picks the card's main tag without dragging (handy on phones).

### Collection
- **Favorites tab:** every favorite card, whether you own a copy or not, with a filter box (name or search syntax such as `t:creature`, `#ramp`, `is:owned`).
- **Inventory:** every lot with its printing, finish, condition, quantity, purchase price, source, tags and notes. Search, filter and act on many lots at once.
  - **Columns:** the **▥ Columns** button picks which columns show (Card is always there): Print, Qty, Paid, Market, Value, Gain / loss, 7d and Status (the defaults), plus Condition, Acquired, Source, Rarity, Tags, In decks, Alerts and Notes. Remembered in this browser (`grimoire.inventoryColumns`); **Reset columns** goes back to the defaults. Sort also offers Acquired and Rarity. With the Condition or Tags column showing, those leave the card cell.
  - **Edit quantity in place:** − / + beside each lot's quantity, or type a number (Enter or leaving the box saves, Esc undoes). The lowest is 1 (delete a lot with 🗑). Fewer copies than are committed to decks shrinks the commitments to fit, as editing the lot does. Not recorded in the ledger, like other lot edits.
  - **Price alerts on lots:** a lot can alert when its market price (this printing and finish, near-mint) **drops to** or **rises to** a price you set (the lot window's 🔔 fields, or when adding a card from a search). A 🔔 on the card cell (or the Alerts column) shows which lots have one. They're checked with the watchlist alerts and straight after **↻ Refresh prices**, and land in the 🔔 inbox the same way (see Watchlist alerts and the inbox). Changing an alert price, printing or finish re-arms it.
- **Stats** (`#/collection/stats`, `src/pages/CollectionStats.tsx`): what the collection is made of, as **Cards** (copies) or **Value**: totals with the average and median card price and the most valuable card, then price bands (under $1 up to $100+, plus cards with no price), rarity, color (the card's colors, front face; multicolor and colorless rows), card type (each card counted once under its first type: Land, Creature, Planeswalker, Battle, Instant, Sorcery, Artifact, Enchantment), the mana value curve of nonland cards, finish and sets (top 10, or all). Click any row or bar to see those cards in the inventory: each uses the inventory's own search (e.g. `usd>=1 usd<5`, `r=rare`, `c:m`, `t:creature -t:land`), and `tests/collection-stats-alerts.test.ts` checks that every row's search finds exactly the cards it counts. Prices follow the Overview's condition setting.
- **Inventory search kept across tabs:** the inventory search stays put while you move between collection tabs, so jumps that set it (Overview's "All →", a status row, a Stats row) arrive filtered.
- **Add cards:** from a Scryfall search, a pasted list (which keeps set and collector number), photos, or a saved deck.
- **Scan photos:** take or choose photos of one card or a few laid out flat (upright, English cards). The app reads them on
  the device (Tesseract OCR running in the browser; the photos never leave it) and finds each card by its title and by the
  set line at the bottom ("MH3 • EN" with the collector number above it), so a card whose title bar won't read is still
  found. Each photo is read at two sizes, then the title bar and collector strip of each card are read again up close.
  **Binder pages:** tap ▦ on a photo and lay a grid over the page (drag the four corners onto the outer pocket edges, or
  move them with the arrow keys; 9-, 4- and 12-pocket presets or any rows × columns up to 5 × 5). Each pocket is
  straightened (so a page shot at a slight angle still works) and read as one card: title bar and collector strip up close,
  then the whole pocket if those weren't enough. Empty pockets are skipped and counted; cards are listed in pocket order.
  **Flatbed scanner PDFs:** choose or drop a PDF and each page (up to 40) is drawn at 300 dpi and added as a photo, so a
  page of loose cards or a binder page (with ▦) scans the same way. Images straight from a scanner (JPEG, PNG) work as
  they are. The PDF reader (pdf.js, about 2 MB) is served by the app from `/pdfjs/` and downloaded only the first time.
  Every result is a best guess shown for review next to the crop from your photo: the printing is marked **read from
  card** (set and number read), **set matches** (check the variant), **you already own** (the printing with the most
  copies in your collection) or **guessed** (Scryfall's default). Cards to check come first; confirmed ones fold away.
  Per card: quantity, finish (non-foil by default, foil-only printings set automatically, **All foil** for a foil page),
  **Change printing** (every printing with art, set, number and price; picking one offers to use that set for the other
  guessed cards, since binders are usually sorted by set), **Wrong card?** (type the name, matched offline against every
  card name) and remove. A doubtful name shows what was read and the likely cards to pick from. Condition, source, date
  and price paid apply to all of them, as for a pasted list. The first scan downloads the reader (about 7 MB, then kept
  for offline use) and Scryfall's list of card names (cached for a week).
- **Overview:** collection value over time, top gainers and losers, big price moves, price alerts, and how much of each deck you own.
- **Deck coverage:** decks match your collection by card name, so any printing you own counts. Copies are shared across decks, and you can reserve copies for one deck.
- **Buy list:** the cards your decks still need, with a cheapest-printing finder, plus your watchlist and "buy more" cards.
- **Trade binder:** cards you've marked for sale or trade, with target prices and a downloadable list.
- **Watchlist:** cards you want, with target-price alerts.
- **Prices:** refresh prices from Scryfall; each refresh saves a daily snapshot used for trends and history. To keep storage
  small, snapshots older than 90 days are merged into one per week (Monday to Sunday, dated on the week's last snapshot, keeping
  every card seen that week). `trimPriceHistory` in `collection.ts` runs after each refresh; tested in `tests/price-trim.test.ts`.

### Transactions and earnings
- **Ledger:** every purchase, sale and card-for-card trade, filterable (including a **Trades** filter) and exportable to CSV. The export follows the active filter.
- **Sales and trades:** sell one or more lots, sell a whole deck, or record a trade. Received cards take their trade value as cost basis. Cards given are valued at what came back
  (cards received plus or minus cash), never below $0. Cash in a trade stays part of the trade, not sale earnings or spend
  (tested in `tests/trade.test.ts`). The date-range filters use local dates, like the transactions.
- **Purchased decks:** record a deck you bought (e.g. a precon); its price is split across the cards so the per-card costs add up exactly to what you paid.
- **Earnings summary:** realized gain/loss by week, month, quarter or year. Trades are kept out of the earnings and shown separately (cards traded away and cards received).

### Backup and restore
- **Exports:** collection as text or CSV, purchase and sale reports, and a full JSON backup (format version 3, `src/lib/backup.ts`) of decks (with their changelogs and snapshots), collection, ledger, watchlist, price history, saved searches, notifications, win-rate game results, settings (themes included), the life tracker game in progress and its uploaded pictures (base64). Version 1 and 2 files still restore. Also in Settings → Backup. The file is prepared when the window opens, because on phones the share sheet must open straight from the tap.
- **Restore:** checks the file first and shows what it contains, including any incomplete records it will skip, then **Merge** (the default: records only in the backup are added, a record on both sides keeps whichever copy changed last, and this device's settings and game in progress stay; the preview counts what will be added and updated) or **Replace** (everything, settings included). All-or-nothing: if anything fails, nothing is changed. A brand-new, empty library also offers **Restore a backup**, for moving in from another device, browser or the installed app. Tested in `tests/backup-v2.test.ts` and e2e.
- **Back button closes windows:** the card view and every other window add a step to the browser history, so the phone's back button or gesture closes the window you're in (top one first when they stack) instead of leaving the page under it. Closing with ✕ or Escape gives the step back.
- **Phones and tablets:** backups and exports open the share sheet (Save to Files, Drive, AirDrop, email…) instead of downloading, which is more reliable there. If the share is cancelled, nothing counts as backed up, and a restore that was set to back up first doesn't go ahead.

### Keeping your data safe
- **Backup reminder:** once you have decks, a collection or a watchlist, a bar reminds you if you've never backed up or the last backup is over a month old. **Remind me in a week** snoozes it.
- **Storage protection:** the app asks the browser to protect its saved data from being cleared when the device runs low on space. The backup screen shows whether the browser granted it (Chrome and Edge decide on their own, often only for installed or frequently used sites; Firefox may ask).
- **iPhone and iPad:** in a Safari tab, a one-time bar explains installing to the home screen. Safari can clear a website's data after 7 days without a visit, and the installed app keeps its own data, separate from Safari (so install first, or back up and restore in the app).

### Reliability
- Changes that touch several kinds of data (selling, trading, buying a deck, deleting a deck, restoring) are saved in a single transaction, so a failed save never leaves things half-done.
- If a save fails, the app says so and reloads the affected data from storage, so what you see matches what is saved.

### Look
- **Settings (⚙ in the top bar, `#/settings`):** one page for Grimoire-wide settings, all kept in the one settings record in IndexedDB (`useSettings` / `setSettings` in `store.ts`). Sections: Appearance, Decks (default format for new and imported decks, columns in wide deck lists), Collection (condition-adjusted values, buy list options), Card data (EDHREC, Scryfall oracle tags), Backup and Screen (what the app sees of the screen; see Foldables below). Add a section in the `SECTIONS` list in `src/pages/SettingsPage.tsx`. View choices that the app simply remembers (list or grid, column widths, open panels) stay where they are.
- **Themes (Settings → Appearance):** presets Dark (the default), Light, Midnight, Forest, Parchment and High contrast, each set by four key colors (background, panels, text, accent). Any of the four can be changed with a color picker; `src/lib/themes.ts` works out the rest of the palette and checks WCAG AA contrast (4.5:1), warning when text would be hard to read. Text over card art uses fixed `--on-art` colors that themes never change. `public/theme-boot.js` applies the saved theme before the app loads, so there is no flash of the wrong colors. Tested in `tests/themes.test.ts`.
- **Price alerts and the inbox (🔔 in the top bar):** collection lots can alert when their price drops to or rises to a set price (see Inventory), checked in the same run and by the same rules as the watchlist (`checkLotAlerts`, `evaluateLot`). Each watched card can have a buy-at target (alert when the price drops to
  or below it), a rise-to target, and a price source: this printing, or the cheapest printing in that finish. Three alert types,
  price below, price above and new printing (matched by oracle id against the printings already known), each with a switch, plus
  an "All price alerts" switch (watchlist and collection), in both the Watchlist tab and Settings → Notifications (one setting each). Checks run only while
  the app is open: on launch and hourly, at most every 12 hours (`src/lib/alerts.ts`): `/cards/collection` for prices and
  batched `oracleid:` searches for printings. An alert fires once when its threshold is crossed and again only after the price
  crosses back; crossings are tracked even while a type is off. Notifications (IndexedDB store `notifications`, DB version 7) are
  kept 90 days; the inbox marks read / unread, marks all read, deletes and clears, and opens the card. Settings → Notifications has
  **Check now** and, under Testing, buttons that simulate a crossing (on a watched card, or on a collection lot when no watched card has that target). Tested in `tests/alerts.test.ts`, `tests/collection-stats-alerts.test.ts` and e2e.
  Opt-in **Show on this phone / browser** (Settings → Notifications, setting `systemNotifications`) also sends new watchlist
  alerts to the system notifications (`src/lib/systemNotify.ts`): `@capacitor/local-notifications` in the Android app (asks for
  Android 13's notification permission), the browser's Notification API on the website (through the service worker where the
  browser requires it, with `public/sw-notify.js` handling taps). Up to three alerts show one by one, more become one summary;
  tapping one opens the inbox. These are local notifications, not push: they only appear when a check runs, which is while the app
  is open. Update notices stay in the inbox only. Tested in `tests/systemNotify.test.ts` and e2e.
- **Life tracker (Life in the top bar, `#/life`):** for one shared phone or tablet lying in the middle of the table, or just your own (1 player: one panel; list your opponents' commanders, at setup or during the game, and each deals its own commander damage). Setup: 1–6
  players with names, starting life 20 / 30 / 40 or any number (defaults in Settings → Life tracker), commanders from your saved
  decks or a Scryfall search (two per player for partners or a background; stored by Scryfall ID, with the card's art on the
  panel), and **Who goes first?** to pick a random player. In a game, the whole screen is the table: each panel turns to face its
  seat, the left half of a panel is −1 and the right half +1, holding changes by 10, and the change since the last pause (e.g.
  "−7") shows briefly. Undo and redo cover every action, with quick taps on the same control as one step. The game is saved on
  every change (IndexedDB store `game`), so a refresh or a sleeping phone offers **Resume game**. The screen stays on during a
  game (Screen Wake Lock, where the browser has it). Each panel's ⚔ button opens its tools (inside the panel, so they face the
  player): commander damage taken from each opposing commander (partners separately; a player with no commander set still deals
  "<name>'s commander" damage), which also takes life; commander tax per commander ({2} per earlier cast); and Eliminate / Bring
  back. At 21 from one commander a warning with an **Eliminate** button appears; players are never eliminated automatically.
  The tools also have **Counters** (Poison with a warning at 10, Energy, Experience, Rad, plus custom counters by name, and the
  game-wide Monarch and Initiative markers, held by one player at a time) and **Tokens** (quick-add Treasure, Clue, Food, Blood,
  Soldier, Zombie, Spirit, Goblin and more, or any name, with optional token art from a Scryfall `t:token` search). Each token stack can carry counters (+1/+1, −1/−1 or any name) and keywords (Flying, Haste… or any), on every token in it; **Split one off** separates a single token, and new tokens of that kind start a plain stack; **Done** (or adding a counter / keyword by name) closes a stack's extras. Poison, energy
  and rad show as badges under the life total (Scryfall's Phyrexian `{H}` and energy `{E}` symbols, bundled in `public/symbols`, and ☢);
  other non-zero counters, the token count and markers show in the panel's bottom bar. The tools window fits the safe area
  (`toolsWindowStyle`), so it stays clear of the status bar in any seat direction. **Life numbers** (Settings → Life tracker, or
  ☰ → Life numbers…; settings `lifeFont` / `lifeColor`, `src/lib/lifeStyle.ts`): six typefaces and preset or custom colors for the
  life totals. The fonts (Cinzel, Orbitron, Bangers, Creepster, Press Start 2P; SIL OFL, see `public/fonts/LICENSES.txt`) are
  digit-only subsets of a few KB each, precached by the service worker so they work offline. **Background** picks each panel's look: theme colors, a solid color, a
  gradient, the commander's art (the default once a commander is set) or an uploaded picture. Pictures are shrunk to 1280 px and
  saved as JPEG in the IndexedDB `images` store (as bytes, since some WebKit builds can't store a Blob), shown dimmed with fixed
  `--on-art` text; solid colors and gradients get white or near-black text by contrast. Pictures no game uses any more are
  deleted. A **table background** (☰ → Table background…, stored in settings as `lifeTableBackground` so it carries over between games) shows behind the panels; panels without their own background turn see-through. The tools open as a full-screen window turned to face the player (rendered into `<body>`, since `position: fixed` inside the turned panel would be relative to it). Panel tools are in `src/components/LifeTools.tsx`. Game logic is pure functions in `src/lib/game.ts` (tested in
  `tests/game.test.ts`); screens in `src/pages/LifePage.tsx` and `src/components/LifeTable.tsx`.
- **Turn counter (life tracker):** the **Turn** button in the middle of the table passes the turn to the next player still in the game, starting with whoever goes first; the number is the round (turn 1 = everyone's first turn), and the player whose turn it is gets an outline and a "Their turn" badge once turns are being passed. Undo takes a pass back. A 1-player game counts your own turns. Stored in the game as `turn` (`passTurn` / `currentTurn` in `src/lib/game.ts`).
- **Win-rate tracker:** at setup each player can be given one of your decks (**Deck** under the commander, or picking a commander **From my decks**), and one player is **This is me** (the first player given a deck becomes you automatically; a deck's commander fills an empty commander slot). ☰ → **Record result…** asks **Who are you?** and your deck, then **Won / Lost / Draw**, how (won by combat damage / life loss, commander damage, poison, opponents decked, an alternate win card, a combo, opponents conceding or other; lost to life loss, commander damage, poison, decking, an opponent's alternate win, a combo, a lose-the-game card, conceding or other; a draw when everyone lost at once or from a draw card), an optional card name for the method, the turn, the number of players, the opposing commanders and notes. It's pre-filled from the table: your deck, the pod and who you faced, the turn (once turns were passed), and a loss to 10 poison, to 21 commander damage (naming the commander) or at 0 life, a win when everyone else is out (by the most common cause) and a draw when everyone is out. Recording again edits the same result. **Rematch** and **New game** offer to record a tracked game first (**Don't record** skips it); a rematch keeps who you are and the decks. Deck page → Metrics → **Win rate** shows the record and win % (draws count as their own result: wins ÷ all games), the last 10 games, the average and fastest winning turn, how the deck wins and how it loses (with the cards named most), the record by pod size and against each opposing commander, and every game (click one to edit or delete it). **+ Add result** enters a game played without the tracker, with a date. Each deck tile in the Library shows its record (e.g. "Record 7–3 · 70% won") once it has games. Results live in the IndexedDB store `gameresults` (one row per game, `game:<id>` for tracked games), are deleted with their deck and are in the backup. Stats and the pre-fill are pure functions in `src/lib/results.ts` (tested in `tests/results.test.ts`); the form and Metrics section are in `src/components/WinRate.tsx`.
- **Text:** one type scale on a 15px base (12 / 13 / 15 / 17 / 20 / 24 px), with 12px as the smallest text (`--fs-*` in `src/styles.css`), and four weights (400, 500, 600, 700). The interface font is **Inter** and the brand, the main navigation (Search & Decks, Collection, Life), page titles, deck name and big empty-state headings use **Cinzel** (`--font-display`); both are bundled (`public/fonts/`, Latin subsets, SIL OFL, see `public/fonts/LICENSES.txt`), so every platform shows the same type, offline too.
- **Deck header:** Notes, History and Export are buttons; Compare, Import, Add to collection and Delete deck… are in the **⋯** menu (`src/components/MenuButton.tsx`, a reusable menu: ↑ ↓ Home End move, Escape or a click outside closes). Delete asks to confirm in the header.
- **Foldables and near-square screens (Galaxy Z Fold inner screen):** screens 600–1100 CSS px wide with an aspect between 2:3 and 3:2 get their own layout tier (`src/lib/screen.ts` sets `<html data-layout="fold-portrait|fold-landscape">`; the rules are under "Fold layout" in `src/styles.css`). Phones, the Fold's cover screen and ordinary desktop windows don't qualify and are unchanged. Measured on a Z Fold 8: inner screen 704 × 932 upright and 932 × 704 sideways at 2.625×, cover screen 475 × 751 (phone layout). Upright, the top bar says **Decks** instead of Search & Decks so Life always fits; sideways, the deck columns stop above the taskbar (the Android app runs edge to edge). On the deck page the header shrinks to one row: Notes, History, Export and **Mark finished / Mark in progress** move into the **⋯** menu, and deck tags open from a **Tags** button. **Upright:** the Search / Deck / Metrics tabs stay, Metrics lays out in two columns, and card grids get more columns. **Sideways:** Card Search stays on the left and Deck and Metrics share the right column with their own tabs; both columns fill the screen under the top bar and scroll on their own. This tier wins over the 900px phone breakpoint, so it works whatever the phone's Screen zoom setting. Folding, unfolding and turning the phone switch layouts live. **Settings → Screen** shows the layout size, pixel density, screen pixels, orientation and tier the app sees; browsers zoom differently, so these numbers come from the app itself. Tested in `tests/screen.test.ts` and the "Fold inner screen" e2e tests.
- **Layout and controls:** every page shares one frame (`--page-max`, `--page-pad`, `--page-top` in `src/styles.css`; the deck page is full width), so edges and the backup banner line up as you switch pages; reading pages (Settings, Help, Life setup) stay narrower. Buttons, inputs, selects, chips and segmented controls share two heights (`--control-h`, `--control-h-sm`), and selects draw their own chevron. Corners use one scale (`--radius-xs` 4px, `--radius-sm` 6px, `--radius` 10px, `--radius-lg` 14px, plus pills and circles). Windows and menus fade in (off with reduced motion).
- **Icons:** one icon set, [Lucide](https://lucide.dev) (MIT), instead of emoji and Unicode symbols, so icons look the same on Windows, Android and iOS. `src/components/icons.tsx` re-exports the ones in use under app names (`TagIcon`, `TrashIcon`, `StarIcon` with `on` for filled or outlined…); import from there so each idea keeps one picture. Icons are sized in em and follow the text (`svg.lucide` in `src/styles.css`); icon-only buttons need an `aria-label`. Small typographic marks stay text: price changes (▲ ▼), sort arrows (↑ ↓) and the tag-scope markers (◆ ✦ ▣ ◈).
- **Footer:** the data notice and the fan-content disclaimer appear on the main page only.

### Help, feedback and versions
- **Help & about** (the **?** button, or `#/help`): where data lives, backups, installing, offline, privacy, feedback and credits, adjusted for the web or portable app. It shows the app version from `package.json`.
- **Feedback:** GitHub Issues with bug-report and idea templates (`.github/ISSUE_TEMPLATE/`); the bug form asks which app (web tab, installed, portable), device and version.

### Phones and tablets
- **Layout:** works down to phone width with no sideways page scrolling. The deck builder switches to Search / Deck / Details tabs; collection, ledger, buy list, binder and watchlist tables turn into one card per row with labelled values; dialogs fill the screen with the close button always in reach; advanced search is one column.
- **Touch:** text boxes use 16px text on touch screens so iPhones don't zoom in when you tap them, small buttons get bigger tap targets, and deck rows use two lines (name and price, then mana cost and row buttons) so card names stay readable.
- **Installed app:** leaves room for the notch, rounded corners and home bar.

### Install and offline (web version)
- **Install:** add The Grimoire to your home screen or desktop like an app (Chrome/Edge: the install icon in the address bar; Android: *Install app*; iPhone/iPad: Safari → Share → *Add to Home Screen*). It opens in its own window with its own icon.
- **Offline:** after the first visit the app opens without a connection, and decks, collection and ledger all work. Card images you have already viewed are kept for offline use; searching Scryfall and refreshing prices need a connection.
- **Updates:** when a new version is published, a bar offers **Reload** (or **Later**), so an update never interrupts you mid-edit.

## Code map

| Path | What it does |
|---|---|
| `src/lib/scryfall.ts` | API client: request throttling, search, collection lookup, printings, symbol images |
| `src/lib/cardLookup.ts` | Decklist/collection-list card matching (batched lookup + exact-name retry) |
| `src/lib/formats.ts` | Format definitions and deck requirements |
| `functions/api/combos.ts`, `shared/spellbook.ts` | The combo proxy (Cloudflare Pages Function) and the logic it shares with the dev server and the app |
| `src/lib/rules.ts` | MTG rules: color identity, commander eligibility, copy limits, validation, stats |
| `src/lib/actions.ts` | Deck changes, basic lands, tags, decklist import/export |
| `src/lib/deckHistory.ts`, `deckSnapshots.ts`, `src/components/DeckHistory.tsx` | Automatic deck changelog (recorded in `saveDeck`), snapshots (save, rename, restore) and deck comparison |
| `src/lib/collection.ts` | Collection lots, pricing, cost splitting, realized gain/loss, price snapshots |
| `src/lib/ledger.ts` | Trades, buying/selling decks, period summaries, CSV exports |
| `src/pages/CollectionStats.tsx` | Collection → Stats: breakdowns by price band, rarity, color, type, mana value, finish and set (`collectionStats`), each row linked to an inventory search |
| `src/lib/ownership.ts` | Matching decks against the collection, shared copy pool, buy list |
| `src/lib/query.ts`, `search.ts` | Local search syntax and mixed Scryfall + local queries |
| `src/lib/advanced.ts`, `src/components/AdvancedSearch.tsx` | Advanced search form shared by the main and deck searches, and the query it builds |
| `src/lib/scan/`, `src/components/ScanAdd.tsx` | Photo scanner: OCR in a web worker (`ocr.ts`, Tesseract.js served from `/tesseract/`, with a stall watchdog), fuzzy matching against Scryfall's card-name catalog (`names.ts`), finding cards by title and set line (`detect.ts`), binder page grids and the per-pocket perspective warp (`grid.ts`), scanner PDFs to page images (`pdf.ts`, pdf.js served from `/pdfjs/`), Scryfall lookup and printing certainty (`scan.ts`), and the photo picker / review / printing picker screens (`ScanGrid.tsx`: the binder grid editor) |
| `src/components/BulkDefaults.tsx` | Condition / source / date / price-paid row shared by the bulk add tabs |
| `src/lib/viewPanel.ts`, `src/components/ViewPanel.tsx` | Deck page view panel: right-click to show, pin several cards (Card / Grid / List / Details views, sorting, remove), collapse and hide, left or right column (wide screens), drag and drop to pin |
| `src/components/SplitBoard.tsx` | The second board beside Main on a wide deck list (compact rows, drag to move between boards, drop search results to add) |
| `src/components/DeckNotes.tsx` | Deck notes window (header Notes button), saved as you type |
| `src/lib/results.ts`, `src/components/WinRate.tsx` | Win-rate tracker: game results, stats, the result pre-filled from a life tracker game, the result form and the Metrics → Win rate section |
| `src/lib/store.ts` | IndexedDB persistence, multi-store transactions (`transact`), save-error reporting, React hooks |
| `src/lib/backup.ts` | Exports (share sheet on phones, download elsewhere), full backup, validated all-or-nothing restore, backup migrations |
| `src/pages/` | Library, deck builder, collection and ledger screens, Help & about |
| `src/lib/device.ts` | Device checks (iOS, installed app, phone share sheet, portable) and data-safety rules: backup reminder, storage protection |
| `src/components/DataSafety.tsx` | App-wide backup reminder, iPhone install hint, storage-protection request |
| `src/components/icons.tsx` | The app's icons (Lucide), under app names |
| `src/components/LabeledTable.tsx` | Table that labels each cell with its column name, so tables can stack into cards on phones |
| `src/components/UpdatePrompt.tsx` | Service worker registration (offline support) and the new-version prompt; skipped in the portable build |
| `vite.config.ts` | Build config, including the web app manifest and service worker caching rules |
| `scripts/make-icons.ps1` | Makes the web app icons in `public/icons/` from the logo |
| `src/components/` | Search, deck list, details panel, card modal, import/export, backup, transaction dialogs, etc. |
| `e2e/` | Playwright smoke tests and the Scryfall mock they use |
| `tests/` | Vitest unit, storage (fake-indexeddb), import and device/data-safety tests, with decklist fixtures |

## License

The code is released under the [MIT License](LICENSE). This covers the app's own code only, not Magic: The Gathering card names, text, symbols or artwork (see below).

## Unofficial fan content

The Grimoire is unofficial fan content. It is not affiliated with, endorsed by, or sponsored by Wizards of the Coast. Magic: The Gathering, card names, text, symbols and artwork are the property of Wizards of the Coast LLC and the artists. Card images and data are provided by Scryfall.
