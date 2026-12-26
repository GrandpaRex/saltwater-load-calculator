# Saltwater Load Calculator

A one-screen, offline Progressive Web App for oilfield saltwater truck drivers. Enter the Top Gauge and Cut Gauge to get the recommended pull (BBL) and the expected Bottom Gauge.

- No accounts, backend, or subscriptions
- Works fully offline after the first load
- Installs on iPhone (Safari → Add to Home Screen) and Android (Chrome → Install app)
- Plain HTML/CSS/JS with no build step and no runtime dependencies

> **Load limit:** Choose the limit that matches your weight restrictions. The 140 BBL trailer volume does not by itself make a load legal for your vehicle weight.

## Project layout

```
index.html               App shell (single screen)
manifest.webmanifest     PWA manifest
sw.js                    Service worker (offline cache, versioned)
css/styles.css           Styles (dark/light, safe areas)
js/config.js             Tank calibrations, buffers, load rules  ← edit here
js/calc.js               Calculation engine (pure, no DOM)
js/app.js                UI wiring, saved preferences, SW registration
icons/                   App icons, Apple touch icon, favicon
tests/calc.test.js       Engine unit tests (node:test)
.github/workflows/       GitHub Pages deploy (runs tests first)
```

The engine (`calc.js` + `config.js`) has no DOM code, so future features can reuse it without changes to the core logic.

## Local development

Requirements: any static file server. Node 18+ is needed only for tests.

```bash
# serve (service workers need http://localhost or https)
python3 -m http.server 8080
# then open http://localhost:8080

# run unit tests
npm test
```

There is nothing to install: `npm test` uses Node's built-in test runner.

**Service worker during development:** once loaded, the app is served from cache. After editing files, bump `CACHE_VERSION` in `sw.js`, or use DevTools → Application → Service Workers → "Update on reload".

## Updating calibrations

All calibrations and rules are in `js/config.js`:

| Tank | BBL per foot | Reference |
|---|---|---|
| 210 BBL | ≈13.55 (420 ÷ 31) | 140 BBL = 10′ 4″ (field-confirmed) |
| 300–400 BBL | 20 | 140 BBL = 7 ft |
| 500 BBL | ≈32.31 (420 ÷ 13) | 140 BBL = 4′ 4″ (**provisional**; field reports 4′ 3″–4′ 4″, the larger drop is used to stay safe) |

After field confirmation of a provisional tank (500 BBL), change `barrelsPerFoot` and set `provisional: false`. That hides the in-app warning. Then run `npm test`. Update that tank's test cases as well. Bump `CACHE_VERSION` before you deploy.

## Ko-fi link

Set `SUPPORT_URL` in `js/config.js` to your Ko-fi page (e.g. `https://ko-fi.com/yourname`). A small "If you enjoy using this, buy me a Ko-fi ☕" link then shows under Clear Gauges. Leave it as `''` to hide the link. The link opens in the browser and needs signal. Nothing else in the app does.

## How it calculates

All math is done in inches at full precision. Results are rounded only for display, to the nearest ¼″.

| Pull type | Target water buffer | Minimum water buffer |
|---|---|---|
| Load Line | 24″ | 21″ (3″ tolerance allows rounding up to the next 10 BBL) |
| Bottom | 6″ | 6″ (no tolerance) |

1. `idealAvailable = (cut − target) × BBL/in` and `maximumAvailable = (cut − minimum) × BBL/in`
2. `recommended = min(round(ideal to 10), floor(maximum to 10), load limit, 140)`
3. Below 100 BBL, the app shows an insufficient-water warning and no load.
4. `pullDepth = load ÷ BBL/in`, `bottomGauge = top − pullDepth`, `endingCut = cut − pullDepth`

**Bottom pulls are exact:** no 10 BBL rounding. The load is whatever leaves exactly 6″ (for example 133.3 BBL), still capped by the load limit and the 140 BBL trailer, and still at least 100 BBL.

**No cut gauge:** some tanks can't be cut-gauged. Enter a Cut of 0′ 0″ and the pull is worked out from the Top Gauge instead, with the same buffers (2′ load line, 6″ bottom). The result is CAUTION: "OK for N BBL · no cut, from Top".

Floating-point noise is absorbed by snapping intermediate values to 1e-9, so cases like exactly 95 BBL or a maximum exactly on 140 are decided correctly. A test sweeps every ¼″ cut from 0 to 20 ft for both tanks, both pull types, and all load limits, and asserts that the minimum buffer is never broken.

**Multi-tank pulls (Tanks 1 / 2 / 3 in the header)**

You gauge one tank, and the other tanks in the pull are assumed to be the same. The load is split evenly, so every tank drops by the same amount and gives (load ÷ tanks) BBL. The 24″/21″ (Load Line) and 6″ (Bottom) buffers apply to each tank. The 100 BBL minimum and the load limit apply to the whole load.

- `available = tanks × (cut − buffer) × BBL/in`, rounded as above
- `pullDepth = load ÷ (tanks × BBL/in)`. For 140 BBL in 300–400 tanks, that's 7′ for 1 tank, 3′ 6″ for 2, 2′ 4″ for 3, and 1′ 9″ for 4. Choosing Bottom pull switches Tanks back to 1.
- Bottom Gauge, Ending Cut, and Water Left are shown for the gauged tank. Each tank's share isn't rounded, so a 3-tank 140 is 46.7 BBL each.

Example: 2 tanks, Top 7′, Cut 5′ 6″ → 140 BBL (70 × 2), Bottom Gauge 3′ 6″, Ending Cut 2′ 0″, GO.

**Status**

| Status | Meaning |
|---|---|
| GO (green) | "OK for 140 BBL": target buffer is held |
| CAUTION (amber) | Load Line pull uses the 21–24″ tolerance |
| STOP (red) | Insufficient water or invalid gauges |

Each status always shows text, not just a color.

**Input rules:** Feet must be whole numbers. Inches may be decimals (e.g. `6.25`) and must be from 0 up to, but not including, 12. Leaving inches blank counts as 0″. You can also leave feet blank and type the whole gauge in inches (e.g. `122`); it converts to 10′ 2″ when you leave the box. Negative values, non-numbers, and a Top below the Cut are rejected, and no load is shown.

Tank count, tank size, pull type, and load limit are saved on the device. Gauges are not saved.

## Deploying to GitHub Pages

1. Push this folder to a GitHub repository with `main` as the default branch.
2. In the repo, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main`, or run the workflow by hand. It runs the tests and then deploys.
4. The app will be at `https://<user>.github.io/<repo>/`.

All paths are relative, so the app works at a domain root or under a project subpath without config changes. `.nojekyll` is included.

**Releasing an update:** bump `CACHE_VERSION` in `sw.js` and push. Installed copies download the new version in the background and show an **Update ready → Reload** bar. Tapping Reload switches to the new version, and old caches are deleted.

## Installing on a phone

Do this once while you have good signal. After that, the app needs no signal at all.

**Important on iPhone:** a home-screen app keeps its own storage, separate from Safari. After adding it, **open it once from the home screen while you still have signal** so it can save itself for offline use. Then test it in airplane mode before you head out.

**iPhone / iPad (Safari)**
1. Tap the **Share** button.
2. Tap **Add to Home Screen**, then **Add**.
3. Launch it from the home screen. It opens full-screen and works offline.

**Android (Chrome)**
1. Tap the **⋮** menu.
2. Tap **Install app** (or **Add to Home screen**), then confirm.

To check offline mode, turn on airplane mode and open the app from the home screen.

Use the installed app rather than a Safari tab. Safari can clear a website's saved data after a few weeks without visits, but home-screen apps are exempt. If a phone ever loses the offline copy, open the app once with signal to restore it. Updates also download only when there's signal. Until then, the app keeps working on the version it already has.

## Desktop use (dispatch)

The same URL works in any modern desktop browser (Chrome, Edge, Safari, Firefox). On screens 860px or wider, the app switches to two columns: inputs on the left and results on the right.

- **Keyboard:** type the feet, press **Enter** to move to the next box, and results update as you type. Press **Esc** to clear the gauges.
- **Install (optional):** in Chrome or Edge, click the install icon in the address bar. The app then opens in its own window and works offline, the same as on phones.
- Tablets get the phone layout in portrait and the two-column layout in landscape.

## Scope

This is the MVP. It deliberately leaves out accounts, databases, cloud sync, and load history. Multi-tank pulls are supported for 1–3 matching tanks, gauged from one tank.
