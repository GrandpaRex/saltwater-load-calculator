/**
 * Central configuration for the Saltwater Load Calculator.
 *
 * Tank calibrations are approximate field conversions. Update them here only;
 * the engine and UI read everything from this file.
 */

export const TANKS = Object.freeze({
  '210': Object.freeze({
    label: '210 BBL',
    // Field-confirmed Dec 2026: 140 BBL drops 10′ 4″ (124″).
    barrelsPerFoot: 420 / 31, // ≈ 13.55; reference: 140 BBL = 10′ 4″
    provisional: false,
  }),
  // Key stays '400-500' so saved prefs keep working; the tanks are really 300–400 BBL (issue #2).
  '400-500': Object.freeze({
    label: '300–400 BBL',
    barrelsPerFoot: 20, // reference: 140 BBL = 7 ft
    provisional: false,
  }),
  '500': Object.freeze({
    label: '500 BBL',
    // Field report: 140 BBL drops 4′ 3″–4′ 4″. Uses the larger drop (4′ 4″ = 52″),
    // the safer side: it predicts a lower Bottom Gauge and never over-pulls.
    barrelsPerFoot: 420 / 13, // ≈ 32.31; reference: 140 BBL = 4′ 4″
    provisional: true, // requires field confirmation (issue #3)
  }),
});

/** Water buffers in inches, measured from the tank bottom. */
export const PULL_TYPES = Object.freeze({
  loadline: Object.freeze({ label: 'Load Line', targetBuffer: 24, minimumBuffer: 21 }),
  // Bottom pulls are exact: the load is whatever leaves exactly 6″, with no
  // 10 BBL rounding (issue #4). Still capped by the load limit and trailer.
  bottom: Object.freeze({ label: 'Bottom Pull', targetBuffer: 6, minimumBuffer: 6, exact: true }),
});

export const LOAD_LIMITS = Object.freeze([100, 110, 120, 130, 140]);

export const LOAD_RULES = Object.freeze({
  minimumLoad: 100, // BBL
  maximumTrailer: 140, // BBL
  increment: 10, // BBL
});

/**
 * Tanks per pull. The driver gauges one tank; the others are assumed the same.
 * The load is split evenly, so every tank drops the same depth.
 */
export const TANK_COUNTS = Object.freeze([1, 2, 3, 4]);

export const DEFAULTS = Object.freeze({
  tankCount: 1,
  tankType: '400-500',
  pullType: 'loadline',
  loadLimit: 140,
});

/**
 * Optional "Buy me a Ko-fi" link shown under the Clear Gauges button.
 * Set to your page, e.g. 'https://ko-fi.com/yourname'. Leave '' to hide it.
 */
export const SUPPORT_URL = 'https://ko-fi.com/GrandpaRex';
