/**
 * Saltwater Load Calculator — calculation engine.
 *
 * Pure functions only: no DOM, no storage. Runs in the browser and in Node
 * (for unit tests). All lengths are handled internally in inches at full
 * precision; rounding happens only for display.
 */

import { TANKS, PULL_TYPES, LOAD_LIMITS, LOAD_RULES, TANK_COUNTS } from './config.js';

/** Tolerance used to absorb binary floating-point noise in comparisons. */
const EPS = 1e-6;

/** Snap a value to 1e-9 so values like 94.99999999999 behave as 95. */
function snap(x) {
  return Math.round(x * 1e9) / 1e9;
}

const FEET_RE = /^\d+$/;
const INCHES_RE = /^(\d+(\.\d*)?|\.\d+)$/;

/**
 * Parse one gauge (feet + inches) from raw input.
 * - Feet are required and must be a whole number.
 * - Inches may be decimal (e.g. 6.5 or 6.25) and must be 0 ≤ in < 12.
 * - Blank inches with feet present count as 0 in.
 *
 * @returns {{ok:true, inches:number, empty:false} | {ok:false, empty:boolean, error:string}}
 */
export function parseGauge(feetRaw, inchesRaw, name = 'Gauge') {
  const f = feetRaw == null ? '' : String(feetRaw).trim();
  const i = inchesRaw == null ? '' : String(inchesRaw).trim();

  if (f === '' && i === '') return { ok: false, empty: true, error: `Enter ${name}` };
  if (f.startsWith('-') || i.startsWith('-')) {
    return { ok: false, empty: false, error: `${name} cannot be negative` };
  }
  // Inches only (feet blank): the inches are the whole gauge, e.g. 122 = 10′ 2″.
  if (f === '') {
    if (!INCHES_RE.test(i)) return { ok: false, empty: false, error: `${name}: inches must be a number` };
    const total = Number(i);
    if (!Number.isFinite(total)) return { ok: false, empty: false, error: `${name} is not a valid number` };
    return { ok: true, empty: false, inches: total, inchesOnly: true };
  }
  if (!FEET_RE.test(f)) return { ok: false, empty: false, error: `${name}: feet must be a whole number` };
  if (i !== '' && !INCHES_RE.test(i)) return { ok: false, empty: false, error: `${name}: inches must be a number` };

  const feet = Number(f);
  const inches = i === '' ? 0 : Number(i);
  if (!Number.isFinite(feet) || !Number.isFinite(inches)) {
    return { ok: false, empty: false, error: `${name} is not a valid number` };
  }
  if (inches >= 12) return { ok: false, empty: false, error: `${name}: inches must be less than 12` };

  return { ok: true, empty: false, inches: feet * 12 + inches };
}

/**
 * Format inches as feet and inches, rounded to the nearest 1/4 inch.
 * 60 → "5′ 0″", 22 → "1′ 10″", 6 → "0′ 6″", 21.5 → "1′ 9½″"
 */
export function formatFeetInches(totalInches) {
  if (!Number.isFinite(totalInches)) return '—';
  const quarters = Math.round(snap(Math.abs(totalInches)) * 4);
  const sign = totalInches < 0 && quarters > 0 ? '−' : '';
  const feet = Math.floor(quarters / 48);
  const remQ = quarters - feet * 48;
  const whole = Math.floor(remQ / 4);
  const frac = ['', '¼', '½', '¾'][remQ % 4];
  return `${sign}${feet}′ ${whole}${frac}″`;
}

/**
 * Split total inches into whole feet and leftover inches for the input boxes.
 * 122 → { feet: 10, inches: 2 }, 98.5 → { feet: 8, inches: 2.5 }
 */
export function splitInches(total) {
  const t = snap(total);
  const feet = Math.floor(t / 12 + EPS);
  const inches = Number(Math.max(0, snap(t - feet * 12)).toFixed(4));
  return { feet, inches };
}

/**
 * Format a load in BBL. Whole numbers stay whole; anything else is shown to
 * 0.1 BBL, rounded DOWN so the display never promises more than is there.
 * 140 → "140", 136.666… → "136.6"
 */
export function formatBarrels(bbl) {
  if (!Number.isFinite(bbl)) return '—';
  const s = snap(bbl);
  if (Number.isInteger(s)) return String(s);
  return (Math.floor(s * 10 + EPS) / 10).toFixed(1);
}

/**
 * Main calculation.
 *
 * Multi-tank pulls: the driver gauges ONE tank and the other tanks in the
 * pull are assumed to be the same. The load is split evenly, so every tank
 * drops the same depth and gives (load ÷ tankCount) barrels. Water buffers
 * apply to each tank individually.
 *
 * @param {object} input
 * @param {string} input.tankType   key of TANKS
 * @param {string} input.pullType   key of PULL_TYPES
 * @param {number} input.loadLimit  one of LOAD_LIMITS (applies to the whole load)
 * @param {number} [input.tankCount=1] one of TANK_COUNTS
 * @param {{feet:any, inches:any}} input.top  gauged tank
 * @param {{feet:any, inches:any}} input.cut  gauged tank
 */
export function calculate(input) {
  const tank = TANKS[input.tankType];
  const pull = PULL_TYPES[input.pullType];
  const loadLimit = Number(input.loadLimit);
  const n = input.tankCount == null ? 1 : Number(input.tankCount);

  const base = { valid: false, recommendedLoad: null, errors: [], tankCount: n };

  if (!tank) return { ...base, status: 'red', message: 'Unknown tank size', errors: ['tankType'] };
  if (!pull) return { ...base, status: 'red', message: 'Unknown pull type', errors: ['pullType'] };
  if (!LOAD_LIMITS.includes(loadLimit)) {
    return { ...base, status: 'red', message: 'Invalid load limit', errors: ['loadLimit'] };
  }
  if (!TANK_COUNTS.includes(n)) {
    return { ...base, status: 'red', message: 'Invalid number of tanks', errors: ['tankCount'] };
  }

  const top = parseGauge(input.top?.feet, input.top?.inches, 'Top Gauge');
  const cut = parseGauge(input.cut?.feet, input.cut?.inches, 'Cut Gauge');

  if (top.empty && cut.empty) {
    return { ...base, status: 'empty', message: 'Enter Top and Cut gauges' };
  }
  if (!top.ok || !cut.ok) {
    const errors = [];
    if (!top.ok) errors.push('top');
    if (!cut.ok) errors.push('cut');
    const message = !top.ok ? top.error : cut.error;
    // A gauge that is merely blank while the other is being typed is not an error yet.
    const status = (top.empty || cut.empty) && (top.ok || cut.ok) ? 'empty' : 'red';
    return { ...base, status, message, errors: status === 'empty' ? [] : errors };
  }

  const topInches = top.inches;
  // A 0′ 0″ cut means the tank has no readable cut gauge (issue #1). The pull is
  // then referenced from the Top Gauge with the same buffers, and flagged amber.
  const noCut = cut.inches < EPS;
  const cutInches = noCut ? topInches : cut.inches;

  if (cutInches > topInches + EPS) {
    return { ...base, status: 'red', message: 'Top Gauge cannot be lower than Cut Gauge', errors: ['top', 'cut'] };
  }

  const bpf = tank.barrelsPerFoot;
  const barrelsPerInch = bpf / 12;
  // Multiply before dividing to keep whole-number cases exact.
  const toBarrels = (inches) => snap((inches * bpf) / 12);

  const { targetBuffer, minimumBuffer } = pull;
  const { increment, minimumLoad, maximumTrailer } = LOAD_RULES;

  // Each tank can give what sits above its buffer; the load is that × tanks.
  const idealAvailable = Math.max(0, snap(n * toBarrels(cutInches - targetBuffer)));
  const maximumAvailable = Math.max(0, snap(n * toBarrels(cutInches - minimumBuffer)));

  // Exact pulls (Bottom) take every barrel above the buffer; others round to 10 BBL.
  const waterLoad = pull.exact
    ? maximumAvailable
    : Math.min(
        Math.round(snap(idealAvailable / increment)) * increment,
        Math.floor((maximumAvailable + EPS) / increment) * increment,
      );
  const recommendedLoad = Math.min(waterLoad, loadLimit, maximumTrailer);

  // What limited the load: available water, the selected load limit, or trailer size.
  let limitedBy = 'water';
  if (recommendedLoad < waterLoad) {
    limitedBy = loadLimit < maximumTrailer && recommendedLoad === loadLimit ? 'loadLimit' : 'trailer';
  }

  const startingWater = toBarrels(cutInches); // in the gauged tank
  const common = {
    tank,
    pull,
    barrelsPerInch,
    topInches,
    cutInches,
    idealAvailable,
    maximumAvailable,
    startingWater,
    limitedBy,
    noCut,
  };

  if (recommendedLoad < minimumLoad - EPS) {
    return {
      ...base,
      ...common,
      status: 'red',
      message: `Not enough water for ${minimumLoad} BBL`,
      insufficient: true,
      availableLoad: Math.max(0, recommendedLoad),
    };
  }

  const perTankLoad = snap(recommendedLoad / n);
  const pullDepth = snap((recommendedLoad * 12) / (bpf * n)); // same drop in every tank
  const bottomGauge = snap(topInches - pullDepth);
  const endingCut = snap(cutInches - pullDepth);
  const remainingWater = toBarrels(endingCut); // per tank

  // Safety net: never approve a load that breaks the minimum buffer.
  if (endingCut < minimumBuffer - EPS) {
    return { ...base, ...common, status: 'red', message: 'Calculation error: buffer violated', errors: ['calc'] };
  }

  const meetsTarget = endingCut >= targetBuffer - EPS;
  const status = meetsTarget && !noCut ? 'green' : 'amber';
  let message = `OK for ${formatBarrels(recommendedLoad)} BBL`;
  if (noCut) message += ' · no cut, from Top';
  else if (!meetsTarget) message += ` · tolerance, under ${targetBuffer}″`;

  return {
    ...base,
    ...common,
    valid: true,
    status,
    message,
    recommendedLoad,
    perTankLoad,
    pullDepth,
    bottomGauge,
    endingCut,
    remainingWater,
  };
}
