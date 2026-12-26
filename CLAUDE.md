# Saltwater Load Calculator: handoff for Claude

This is an offline PWA for oilfield saltwater truck drivers, and dispatch also uses it on desktop. The driver enters one tank's Top and Cut gauges, and the app shows the recommended pull in BBL and the expected Bottom Gauge. It is plain HTML, CSS and JS: no framework, no build step, and no runtime dependencies. It is hosted on GitHub Pages.

The README has the user-facing details (install steps, deployment, the calculation summary). This file covers what you need in order to change the code safely.

## Ground rules from the owner

- **Never commit and push to `main`.** Work on a branch.
- **Never commit or push without explicit approval.** Show the diff and ask first.
- Keep answers short. The owner wants an "OK for 140 BBL", not an essay, both in the app's UI text and in chat.

## Layout

```
index.html            One-screen shell: header (title, Tanks 1/2/3/4, theme), gauges, results, settings, Clear, Install row, Ko-fi link
css/styles.css        All styles. Phone first; 600–859px is tablet portrait; ≥860px is the two-column desktop layout
js/config.js          SINGLE SOURCE for calibrations, buffers, load rules, tank counts, defaults, SUPPORT_URL
js/calc.js            Pure engine (no DOM): parseGauge, formatFeetInches, calculate
js/app.js             UI wiring, localStorage prefs, theme, keyboard, SW registration and update bar
sw.js                 Service worker: precache list and CACHE_VERSION
manifest.webmanifest  PWA manifest (no orientation lock on purpose, so tablets can rotate)
icons/                PNG icons (192, 512, maskable 512, apple-touch 180) and favicon.svg
tests/calc.test.js    node:test suite (80 tests)
.github/workflows/deploy.yml  Runs tests, then deploys to Pages on push to main
```

Keep the engine separate from the UI. `calc.js` and `config.js` must never touch the DOM.

## Business rules (as decided with the owner)

- **Tanks:** 210 BBL = 420/31 ≈ 13.55 BBL/ft (field-confirmed Dec 2026: 140 BBL drops 10′ 4″). 300–400 BBL = 20 BBL/ft; its key is still `400-500` so saved prefs keep working (it was mislabeled 400–500, issue #2). 500 BBL = 420/13 ≈ 32.31 BBL/ft (**provisional**, issue #3): the field says 140 BBL drops 4′ 3″–4′ 4″, and the larger drop is used because it's the safe side. Provisional tanks show "<label> calibration is provisional" until `provisional: false` is set in config.
- **Pull types:** **Load Line** (internal key `loadline`; formerly "Normal") has a 24″ target and a 21″ minimum. The 3″ tolerance exists only so the load can round up to the next 10 BBL. **Bottom** has 6″ for both target and minimum, with no tolerance, and is **exact** (`exact: true`, issue #4): no 10 BBL rounding, so the load leaves exactly 6″ (e.g. 133.3 BBL). Loads show whole, or to 0.1 BBL rounded down (`formatBarrels`); a decimal load shrinks a little (`.long`) so BBL fits.
- **Load:** 10 BBL increments for Load Line (Bottom is exact), 100 BBL minimum, 140 BBL trailer max, and never more than the selected load limit (100–140). The algorithm is round(ideal), then capped by floor(max at minimum buffer), then capped by the limit and by 140. Below 100 the result is "Not enough water for 100 BBL" and no load is recommended.
- **Multi-tank (1/2/3/4):** the driver **gauges only one tank**. The other tanks are assumed identical. The load is split evenly and every tank drops the same depth: available = tanks × (cut − buffer) × BBL/in, and pullDepth = load ÷ (tanks × BBL/in). The buffers apply **per tank**. The 100 minimum and the load limit apply to the **whole load**. Each tank's share is not rounded (a 3-tank 140 is 46.7 each). Bottom Gauge, Ending Cut and Water Left are shown for the gauged tank. Check: for 140 BBL in a 300–400 tank, the drop is 7′, 3′ 6″, 2′ 4″ or 1′ 9″ for 1, 2, 3 or 4 tanks. Picking **Bottom** pull resets Tanks to 1 (bottom pulls are usually one tank); the driver can change it after. Below 360px the tank buttons narrow to 34px so "SW Load" fits.
- **Status:** green = GO "OK for N BBL". Amber = CAUTION "OK for N BBL · tolerance, under 24″". Red = STOP (not enough water, or invalid input). The status always includes text, never color alone.
- **Inputs:** feet must be whole numbers. Inches may be decimals, with 0 ≤ in < 12. Blank inches count as 0. **Inches only** (feet blank) means total inches: 122 = 10′ 2″, any size, decimals OK. Leaving that inches box converts it into feet + inches (`splitInches`). With feet entered, inches must still be under 12. Negative values, non-numbers, and a Top lower than the Cut are rejected.
- **Display:** values are rounded to the nearest ¼″ for display only. Internal math keeps full precision, and intermediate values are snapped to 1e-9 so boundaries like exactly 95 or exactly 140 decide correctly.
- **Saved:** tank count, tank size, pull type and load limit persist in localStorage (`slc.prefs.v1`). Gauges are never saved. The theme (auto/dark/light) is stored in `slc.theme`.
- **No cut gauge (issue #1):** a Cut of 0′ 0″ (or 0 with blank inches) means the tank has no readable cut. `calculate` then uses the Top as the cut, keeps the same buffers, sets `noCut: true`, and returns amber "OK for N BBL · no cut, from Top". Not enough water is still red.

## UI constraints

- **Everything must fit on one phone screen with no scrolling, down to 320×568.** Re-check that after any UI change, including with Tanks set to 2.
- No graphics, charts, animations or menus. The style is high contrast and industrial. Inputs are bordered "wells"; outputs are filled panels.
- The Recommended Pull and Bottom Gauge stay the two big side-by-side numbers.
- The Install row shows only on phones and tablets (iOS, or `pointer: coarse`), never on desktop, per the owner.
- Gauges come first, then results, then settings. This keeps the results visible above the phone keyboard.
- Keyboard: Enter moves to the next gauge field, and Esc clears the gauges. Typing a second digit also jumps to the next field (gauges never exceed 2 digits, per the owner); the last field blurs so the keyboard closes. A value with a decimal point does not auto-advance. In an inches box whose feet box is blank, auto-advance waits for 3 digits (it may be a total like 122); 2 digits wait for Enter or a tap.

## Gotchas (bugs already fixed; don't reintroduce them)

1. **SW first-install reload:** `controllerchange` also fires on the very first install. The app reloads **only** after the user taps "Reload" on the update bar (`userRequestedUpdate` flag in app.js). Reloading on first install wiped any gauges already typed.
2. **Select-on-focus:** the field contents get selected only if the field already had a value when focused and is unchanged one frame later. A plain `rAF(select)` let fast typists overwrite their first digit.
3. **Narrow screens:** below 480px the header shows "SW Load" (the full title collides with the "Tanks" label on large iPhones); at ≤400px the visible "Tanks" label is hidden too. Segmented buttons use `nowrap`.
4. **Tanks label on iPhone:** iOS Safari draws a fieldset `<legend>` above the 1/2/3 buttons and ignores `float`. The header's legend is screen-reader only; the visible label is the `.tanks-label` span beside the buttons.
5. **Installed iPhone header blur:** iOS blurs the strip just below the status bar in the home-screen app. When installed (`display-mode: standalone`, <860px), the header gets an extra 24px of top padding, paid for by the Install row being hidden. Keep that rule last in styles.css.

## Releasing

1. Make the change and run `npm test` (Node 18+, no installs needed).
2. **Bump `CACHE_VERSION` in `sw.js`** (currently `v1.7.0`). Without the bump, installed phones keep the old version. If you add a new asset file, add it to `ASSETS` in `sw.js` and to the copy step in `deploy.yml`.
3. Serve locally with `python3 -m http.server 8080` and check phone (375×667, 320×568), tablet and desktop widths, plus airplane-mode offline.
4. Get the owner's approval, then commit on a branch. The workflow deploys after merge to `main`.

## Open items

- **Ko-fi link:** `SUPPORT_URL` is `https://ko-fi.com/GrandpaRex`. The link is hidden on screens under 700px tall (SE-size phones) because there's no room for it there.
- **Pre-existing overflow at unusual heights:** with Tanks 2 and the Install row showing, 375×548 (iPhone SE in Safari with toolbars) overflows by ~22px and 375×621 by ~11px. Not yet fixed; the spec sizes (320×568, 375×667) fit.
- **500 BBL calibration** is still provisional and awaiting field confirmation (210 was confirmed Dec 2026). When one is confirmed, update `barrelsPerFoot` and its test cases, and set `provisional: false`.
- **Real devices:** the owner confirmed on an iPhone (Dec 2026) that Add to Home Screen and offline launch work. **Android is not yet tested**: check the Install button, safe areas, the numeric keyboard and offline launch.
- **Not in scope yet:** accounts, a backend, sync, and load history.
