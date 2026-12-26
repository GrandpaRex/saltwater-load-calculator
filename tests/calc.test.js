import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, parseGauge, formatFeetInches, formatBarrels, splitInches } from '../js/calc.js';
import { TANKS } from '../js/config.js';

const ft = (feet, inches = '') => ({ feet: String(feet), inches: String(inches) });

function run({ tank = '400-500', pull = 'loadline', limit = 140, top, cut }) {
  return calculate({ tankType: tank, pullType: pull, loadLimit: limit, top, cut });
}

describe('spec example cases', () => {
  const cases = [
    // tank, pull, top, cut, load, bottom (in), endingCut (in)
    ['400-500', 'loadline', ft(12), ft(9), 140, 60, 24],
    ['400-500', 'loadline', ft(12), ft(6, 9), 100, 84, 21],
    ['400-500', 'loadline', ft(12), ft(7, 4), 110, 78, 22],
    ['400-500', 'bottom', ft(10), ft(7), 130, 42, 6],
    ['400-500', 'bottom', ft(10), ft(7, 6), 140, 36, 6],
    ['210', 'loadline', ft(15), ft(12, 4), 140, 56, 24],
    ['210', 'bottom', ft(15), ft(10, 10), 140, 56, 6],
  ];

  for (const [tank, pull, top, cut, load, bottom, endingCut] of cases) {
    test(`${tank} ${pull} top ${top.feet}'${top.inches} cut ${cut.feet}'${cut.inches} → ${load}`, () => {
      const r = run({ tank, pull, top, cut });
      assert.equal(r.valid, true, r.message);
      assert.equal(r.recommendedLoad, load);
      assert.ok(Math.abs(r.bottomGauge - bottom) < 1e-9, `bottom ${r.bottomGauge}`);
      assert.ok(Math.abs(r.endingCut - endingCut) < 1e-9, `endingCut ${r.endingCut}`);
    });
  }

  test('400-500 load line top 12′ cut 6′ → insufficient', () => {
    const r = run({ top: ft(12), cut: ft(6) });
    assert.equal(r.valid, false);
    assert.equal(r.insufficient, true);
    assert.equal(r.status, 'red');
    assert.equal(r.recommendedLoad, null);
    assert.equal(r.bottomGauge, undefined);
  });
});

describe('status indicators', () => {
  test('green when target buffer is held', () => {
    const r = run({ top: ft(12), cut: ft(9) });
    assert.equal(r.status, 'green');
    assert.equal(r.message, 'OK for 140 BBL');
  });
  test('amber when load line uses tolerance', () => {
    const r = run({ top: ft(12), cut: ft(7, 4) });
    assert.equal(r.status, 'amber');
    assert.match(r.message, /tolerance/);
  });
  test('bottom pull at exactly 6″ is green, never amber', () => {
    assert.equal(run({ pull: 'bottom', top: ft(10), cut: ft(7) }).status, 'green');
  });
  test('message always carries readable text', () => {
    for (const r of [run({ top: ft(12), cut: ft(9) }), run({ top: ft(12), cut: ft(6) }), run({ top: ft(5), cut: ft(9) })]) {
      assert.ok(r.message && r.message.length > 3);
    }
  });
});

describe('load limits', () => {
  for (const limit of [100, 110, 120, 130]) {
    test(`limit ${limit} caps a 140 BBL tank`, () => {
      const r = run({ limit, top: ft(12), cut: ft(9) });
      assert.equal(r.recommendedLoad, limit);
      assert.equal(r.limitedBy, 'loadLimit');
      assert.equal(r.status, 'green');
    });
  }
  test('never exceeds 140 even with lots of water', () => {
    const r = run({ top: ft(20), cut: ft(19) });
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.limitedBy, 'trailer');
  });
  test('invalid limit rejected', () => {
    assert.equal(run({ limit: 150, top: ft(12), cut: ft(9) }).valid, false);
  });
  test('210 tank capped at 140 even with lots of water', () => {
    const r = run({ tank: '210', top: ft(20), cut: ft(18) });
    assert.equal(r.recommendedLoad, 140);
  });
});

describe('rounding boundaries', () => {
  // 400-500: 20 BBL/ft → 5/3 BBL per inch.
  test('ideal exactly x5 rounds up when minimum buffer allows (95 → 100)', () => {
    // cut 81″: ideal (57)*5/3 = 95, max (60)*5/3 = 100
    const r = run({ top: ft(12), cut: ft(6, 9) });
    assert.equal(r.recommendedLoad, 100);
    assert.ok(r.endingCut >= 21);
  });
  test('rounding up is blocked when it would break 21″ minimum', () => {
    // cut 80.5″: ideal 94.17 → rounds to 90; max (59.5)*5/3 = 99.17 → floor 90
    const r = run({ top: ft(12), cut: ft(6, 8.5) });
    assert.equal(r.insufficient, true);
  });
  test('rounds up to 110 only within tolerance', () => {
    // cut 87″: ideal 105 → 110; max 110 exactly → allowed; endingCut = 21
    const r = run({ top: ft(12), cut: ft(7, 3) });
    assert.equal(r.recommendedLoad, 110);
    assert.ok(Math.abs(r.endingCut - 21) < 1e-9);
    assert.equal(r.status, 'amber');
  });
  test('round-up that would land below 21″ is clamped down', () => {
    // cut 86.99″: ideal 104.98 → would round to 100; max 109.98 → floor 100
    // (contrast with 87″ above, where 110 is exactly at the 21″ minimum)
    const r = run({ top: ft(12), cut: ft(7, 2.99) });
    assert.equal(r.recommendedLoad, 100);
    assert.ok(r.endingCut >= 21);
  });
  test('maximum exactly on increment is allowed (floating point safety)', () => {
    // 210 tank: 140 BBL = 124″. cut 145″ → max (124)″ at 21″ = 140 exactly
    const r = run({ tank: '210', top: ft(15), cut: ft(12, 1) });
    assert.equal(r.recommendedLoad, 140);
    assert.ok(Math.abs(r.endingCut - 21) < 1e-9);
  });
  test('decimal inches do not cause float errors at the boundary', () => {
    // cut 6′ 9.0″ typed as decimals: 0.1 increments
    const r = run({ top: ft(12, '0.3'), cut: ft(6, '9.0') });
    assert.equal(r.recommendedLoad, 100);
  });
  test('bottom pull is exact: leaves exactly 6″, no 10 BBL rounding (#4)', () => {
    // cut 89.9″: (83.9)*5/3 = 139.833… BBL, ends exactly on 6″
    const r = run({ pull: 'bottom', top: ft(10), cut: ft(7, 5.9) });
    assert.ok(Math.abs(r.recommendedLoad - 139.8333333) < 1e-6, `${r.recommendedLoad}`);
    assert.ok(Math.abs(r.endingCut - 6) < 1e-9);
    assert.equal(r.status, 'green');
    assert.equal(r.message, 'OK for 139.8 BBL');
  });
  test('ending cut never below minimum buffer across a sweep', () => {
    for (const tank of Object.keys(TANKS)) {
      for (const pull of ['loadline', 'bottom']) {
        for (const limit of [100, 110, 120, 130, 140]) {
          for (let q = 0; q <= 20 * 48; q++) {
            const inches = q / 4;
            const r = calculate({
              tankType: tank, pullType: pull, loadLimit: limit,
              top: { feet: '25', inches: '0' },
              cut: { feet: String(Math.floor(inches / 12)), inches: String(inches % 12) },
            });
            if (!r.valid) continue;
            const min = pull === 'loadline' ? 21 : 6;
            assert.ok(r.endingCut >= min - 1e-9, `${tank} ${pull} cut ${inches} endingCut ${r.endingCut}`);
            assert.ok(r.recommendedLoad <= limit && r.recommendedLoad >= 100 - 1e-9);
            if (pull === 'loadline') assert.ok(r.recommendedLoad % 10 === 0);
            else if (r.limitedBy === 'water') assert.ok(Math.abs(r.endingCut - 6) < 1e-6, `${tank} cut ${inches} exact`);
          }
        }
      }
    }
  });
});

describe('outputs', () => {
  test('pull depth and remaining water', () => {
    const r = run({ top: ft(12), cut: ft(9) });
    assert.equal(r.pullDepth, 84);
    assert.equal(r.remainingWater, 40);
  });
});

describe('input validation', () => {
  test('both empty → neutral empty state, no recommendation', () => {
    const r = run({ top: ft('', ''), cut: ft('', '') });
    assert.equal(r.status, 'empty');
    assert.equal(r.valid, false);
  });
  test('one gauge empty → no recommendation', () => {
    const r = run({ top: ft(12), cut: ft('', '') });
    assert.equal(r.valid, false);
    assert.equal(r.recommendedLoad, null);
  });
  test('inches only (no feet) is total inches: top 6″ is below the cut', () => {
    const r = run({ top: ft('', 6), cut: ft(9) });
    assert.equal(r.valid, false);
    assert.equal(r.status, 'red');
  });
  test('blank inches with feet counts as 0″', () => {
    assert.equal(parseGauge('12', '').inches, 144);
  });
  test('top lower than cut rejected', () => {
    const r = run({ top: ft(8), cut: ft(9) });
    assert.equal(r.valid, false);
    assert.match(r.message, /Top Gauge cannot be lower/);
  });
  test('top equal to cut (no oil) allowed', () => {
    assert.equal(run({ top: ft(9), cut: ft(9) }).valid, true);
  });
  test('negative values rejected', () => {
    assert.equal(run({ top: ft(-12), cut: ft(9) }).valid, false);
    assert.equal(run({ top: ft(12, -1), cut: ft(9) }).valid, false);
  });
  test('inches must be < 12', () => {
    assert.equal(run({ top: ft(12, 12), cut: ft(9) }).valid, false);
    assert.equal(run({ top: ft(12, 11.75), cut: ft(9) }).valid, true);
  });
  test('nonnumeric and malformed input rejected', () => {
    for (const bad of ['abc', '1e2', '12a', '.', '1.2.3', '0x10', ' ', 'NaN', 'Infinity']) {
      const r = run({ top: ft(12, bad), cut: ft(9) });
      if (bad.trim() === '') continue; // blank inches = 0
      assert.equal(r.valid, false, `inches "${bad}" should be rejected`);
    }
    for (const bad of ['abc', '1.5', '1e1', '12 ft']) {
      assert.equal(run({ top: ft(bad), cut: ft(9) }).valid, false, `feet "${bad}" should be rejected`);
    }
  });
  test('unknown tank or pull type rejected', () => {
    assert.equal(calculate({ tankType: 'x', pullType: 'loadline', loadLimit: 140, top: ft(12), cut: ft(9) }).valid, false);
    assert.equal(calculate({ tankType: '210', pullType: 'x', loadLimit: 140, top: ft(12), cut: ft(9) }).valid, false);
  });
});

describe('formatFeetInches', () => {
  test('formats whole and fractional values', () => {
    assert.equal(formatFeetInches(60), '5′ 0″');
    assert.equal(formatFeetInches(22), '1′ 10″');
    assert.equal(formatFeetInches(6), '0′ 6″');
    assert.equal(formatFeetInches(21.5), '1′ 9½″');
    assert.equal(formatFeetInches(78), '6′ 6″');
  });
  test('carries 11.9″ into the next foot', () => {
    assert.equal(formatFeetInches(59.9), '5′ 0″');
  });
});

describe('multi-tank pulls (one tank gauged, even split)', () => {
  const pulls = (n, top, cut, opts = {}) => calculate({
    tankType: opts.tank ?? '400-500', pullType: opts.pull ?? 'loadline', loadLimit: opts.limit ?? 140,
    tankCount: n, top, cut,
  });

  test('140 BBL drops 7′ / 3′ 6″ / 2′ 4″ / 1′ 9″ for 1 / 2 / 3 / 4 tanks', () => {
    const depths = [1, 2, 3, 4].map((n) => formatFeetInches(pulls(n, ft(12), ft(9)).pullDepth));
    assert.deepEqual(depths, ['7′ 0″', '3′ 6″', '2′ 4″', '1′ 9″']);
  });
  test('4 tanks: 35 BBL each; buffers still per tank', () => {
    const r = pulls(4, ft(5), ft(3, 9)); // 21″ above 24″ × 4 tanks = 140
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.perTankLoad, 35);
    assert.ok(Math.abs(r.endingCut - 24) < 1e-9);
    assert.equal(r.status, 'green');
  });
  test('5 tanks is rejected', () => {
    assert.equal(pulls(5, ft(12), ft(9)).status, 'red');
  });
  test('2 tanks, top 7′ cut 5′ 6″: 140 BBL, 70 each, ends exactly on 24″ (GO)', () => {
    const r = pulls(2, ft(7), ft(5, 6));
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.perTankLoad, 70);
    assert.equal(r.status, 'green');
    assert.equal(formatFeetInches(r.bottomGauge), '3′ 6″');
    assert.equal(r.endingCut, 24);
    assert.equal(r.remainingWater, 40);
  });
  test('same gauge is insufficient for 1 tank', () => {
    assert.equal(pulls(1, ft(7), ft(5, 6)).insufficient, true); // 42″ above target = 70 BBL
  });
  test('3 tanks: per-tank share is not rounded', () => {
    const r = pulls(3, ft(12), ft(9));
    assert.equal(r.recommendedLoad, 140);
    assert.ok(Math.abs(r.perTankLoad - 140 / 3) < 1e-6);
    assert.equal(r.pullDepth, 28);
  });
  test('210 tanks: 140 drops 10′ 4″; 2-tank drops 5′ 2″ each', () => {
    assert.equal(formatFeetInches(pulls(1, ft(15), ft(12, 4), { tank: '210' }).pullDepth), '10′ 4″');
    assert.equal(pulls(2, ft(15), ft(12), { tank: '210' }).pullDepth, 62);
  });
  test('210 is no longer provisional', () => {
    assert.equal(TANKS['210'].provisional, false);
  });
  test('buffer tolerance applies per tank', () => {
    // cut 56″: ideal 2×(32×5/3)=106.7→110; max 2×(35×5/3)=116.7→110; ends 21.... → amber
    const r = pulls(2, ft(8), ft(4, 8));
    assert.equal(r.recommendedLoad, 110);
    assert.equal(r.status, 'amber');
    assert.ok(r.endingCut >= 21 - 1e-9);
  });
  test('bottom pull: 6″ per tank', () => {
    // cut 36″: 30″ above 6″ = 50 BBL/tank → 2 tanks 100, 3 tanks 150 → 140
    assert.equal(pulls(2, ft(5), ft(3), { pull: 'bottom' }).recommendedLoad, 100);
    const r = pulls(3, ft(5), ft(3), { pull: 'bottom' });
    assert.equal(r.recommendedLoad, 140);
    assert.ok(r.endingCut >= 6);
  });
  test('load limit applies to the whole load', () => {
    const r = pulls(3, ft(12), ft(9), { limit: 120 });
    assert.equal(r.recommendedLoad, 120);
    assert.equal(r.perTankLoad, 40);
  });
  test('invalid tank count rejected', () => {
    assert.equal(pulls(5, ft(12), ft(9)).valid, false);
    assert.equal(pulls(0, ft(12), ft(9)).valid, false);
  });
  test('sweep: ending cut never below minimum for 2 and 3 tanks', () => {
    for (const n of [2, 3, 4]) for (const pull of ['loadline', 'bottom']) for (const limit of [100, 140]) {
      for (let q = 0; q <= 15 * 48; q++) {
        const inches = q / 4;
        const r = pulls(n, ft(25), { feet: String(Math.floor(inches / 12)), inches: String(inches % 12) }, { pull, limit });
        if (!r.valid) continue;
        assert.ok(r.endingCut >= (pull === 'loadline' ? 21 : 6) - 1e-9, `n=${n} ${pull} cut ${inches}`);
        assert.ok(r.recommendedLoad >= 100 - 1e-9 && r.recommendedLoad <= limit);
        if (pull === 'loadline') assert.ok(r.recommendedLoad % 10 === 0);
      }
    }
  });
});

describe('no cut gauge (0′ 0″ cut, issue #1)', () => {
  test('load line: same pull as cut = Top, amber with warning', () => {
    const r = run({ top: ft(9), cut: ft(0, 0) });
    const ref = run({ top: ft(9), cut: ft(9) });
    assert.equal(r.valid, true, r.message);
    assert.equal(r.noCut, true);
    assert.equal(r.recommendedLoad, ref.recommendedLoad);
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.bottomGauge, 24);
    assert.equal(r.status, 'amber');
    assert.equal(r.message, 'OK for 140 BBL · no cut, from Top');
  });

  test('blank cut inches with 0 feet also counts as no cut', () => {
    const r = run({ top: ft(9), cut: ft(0) });
    assert.equal(r.noCut, true);
    assert.equal(r.recommendedLoad, 140);
  });

  test('keeps 2′ load line buffer: top 6′ 9″ → 100 BBL, ends at 21″', () => {
    const r = run({ top: ft(6, 9), cut: ft(0, 0) });
    assert.equal(r.recommendedLoad, 100);
    assert.equal(r.endingCut, 21);
    assert.equal(r.status, 'amber');
  });

  test('keeps 6″ bottom buffer: top 7′ 6″ → 140 BBL, ends at 6″', () => {
    const r = run({ pull: 'bottom', top: ft(7, 6), cut: ft(0, 0) });
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.bottomGauge, 6);
    assert.equal(r.status, 'amber');
  });

  test('not enough water from Top is still STOP', () => {
    const r = run({ top: ft(6), cut: ft(0, 0) });
    assert.equal(r.valid, false);
    assert.equal(r.insufficient, true);
    assert.equal(r.status, 'red');
  });

  test('multi-tank uses Top per tank', () => {
    const r = calculate({ tankType: '400-500', pullType: 'loadline', loadLimit: 140, tankCount: 2, top: ft(5, 6), cut: ft(0, 0) });
    assert.equal(r.recommendedLoad, 140);
    assert.equal(r.status, 'amber');
  });

  test('a real nonzero cut is unaffected', () => {
    const r = run({ top: ft(12), cut: ft(9) });
    assert.equal(r.noCut, false);
    assert.equal(r.status, 'green');
  });
});

describe('tank sizes (issues #2 and #3)', () => {
  test('400-500 key is labeled 300–400 BBL, still 20 BBL/ft', () => {
    assert.equal(TANKS['400-500'].label, '300–400 BBL');
    assert.equal(TANKS['400-500'].barrelsPerFoot, 20);
  });

  test('500 BBL is provisional', () => {
    assert.equal(TANKS['500'].provisional, true);
  });

  test('500 BBL: 140 BBL drops 4′ 4″', () => {
    const r = run({ tank: '500', top: ft(12), cut: ft(6, 4) });
    assert.equal(r.valid, true, r.message);
    assert.equal(r.recommendedLoad, 140);
    assert.ok(Math.abs(r.pullDepth - 52) < 1e-9, `drop ${r.pullDepth}`);
    assert.equal(formatFeetInches(r.pullDepth), '4′ 4″');
    assert.ok(Math.abs(r.endingCut - 24) < 1e-9);
    assert.equal(r.status, 'green');
  });

  test('500 BBL: drop stays inside the field range 4′ 3″–4′ 4″', () => {
    const r = run({ tank: '500', top: ft(15), cut: ft(10) });
    assert.ok(r.pullDepth >= 51 - 1e-9 && r.pullDepth <= 52 + 1e-9);
  });

  test('500 BBL bottom pull: cut 4′ 10″ → 140, ends at 6″', () => {
    const r = run({ tank: '500', pull: 'bottom', top: ft(10), cut: ft(4, 10) });
    assert.equal(r.recommendedLoad, 140);
    assert.ok(Math.abs(r.endingCut - 6) < 1e-9);
  });

  test('500 BBL, 2 tanks: 140 drops 2′ 2″ each', () => {
    const r = calculate({ tankType: '500', pullType: 'loadline', loadLimit: 140, tankCount: 2, top: ft(10), cut: ft(6) });
    assert.equal(r.recommendedLoad, 140);
    assert.ok(Math.abs(r.pullDepth - 26) < 1e-9);
  });
});

describe('exact bottom pull (issue #4)', () => {
  test('odd load: cut 7′ 2″ in 300–400 → 133.3 BBL, ends at 6″', () => {
    const r = run({ pull: 'bottom', top: ft(10), cut: ft(7, 2) });
    assert.equal(formatBarrels(r.recommendedLoad), '133.3');
    assert.ok(Math.abs(r.endingCut - 6) < 1e-9);
    assert.equal(r.limitedBy, 'water');
  });
  test('whole-number exact load stays whole', () => {
    const r = run({ pull: 'bottom', top: ft(10), cut: ft(7, 0.6) });
    assert.equal(formatBarrels(r.recommendedLoad), '131');
  });
  test('still capped by trailer and load limit', () => {
    assert.equal(run({ pull: 'bottom', top: ft(20), cut: ft(15) }).recommendedLoad, 140);
    assert.equal(run({ pull: 'bottom', limit: 120, top: ft(20), cut: ft(15) }).recommendedLoad, 120);
  });
  test('still needs 100 BBL: 99.x is STOP', () => {
    const r = run({ pull: 'bottom', top: ft(10), cut: ft(5, 5.9) }); // 59.9″ above 6″... → 99.8
    assert.equal(r.valid, false);
    assert.equal(r.insufficient, true);
  });
  test('exactly 100 BBL is allowed', () => {
    const r = run({ pull: 'bottom', top: ft(10), cut: ft(5, 6) }); // 60″ above 6″ = 100
    assert.equal(r.recommendedLoad, 100);
    assert.equal(r.valid, true);
  });
  test('load line still rounds to 10 BBL', () => {
    assert.equal(run({ top: ft(12), cut: ft(7, 4) }).recommendedLoad, 110);
  });
  test('formatBarrels rounds down to 0.1', () => {
    assert.equal(formatBarrels(140), '140');
    assert.equal(formatBarrels(136.66666), '136.6');
    assert.equal(formatBarrels(129.99999999999), '130');
  });
});

describe('inches-only input', () => {
  test('parseGauge: blank feet, 122 in = 122″', () => {
    const g = parseGauge('', '122');
    assert.equal(g.ok, true);
    assert.equal(g.inches, 122);
    assert.equal(g.inchesOnly, true);
  });
  test('decimal inches only: 98.5', () => {
    assert.equal(parseGauge('', '98.5').inches, 98.5);
  });
  test('inches only still rejects junk and negatives', () => {
    assert.equal(parseGauge('', 'abc').ok, false);
    assert.equal(parseGauge('', '-5').ok, false);
  });
  test('with feet entered, inches must still be under 12', () => {
    assert.equal(parseGauge('9', '14').ok, false);
  });
  test('same result as feet + inches: 156 / 116 = 13′ / 9′ 8″', () => {
    const a = run({ top: ft('', 156), cut: ft('', 116) });
    const b = run({ top: ft(13), cut: ft(9, 8) });
    assert.equal(a.recommendedLoad, b.recommendedLoad);
    assert.equal(a.bottomGauge, b.bottomGauge);
  });
  test('0 inches only on the cut is still "no cut"', () => {
    assert.equal(run({ top: ft(9), cut: ft('', 0) }).noCut, true);
  });
  test('splitInches converts for the boxes', () => {
    assert.deepEqual(splitInches(122), { feet: 10, inches: 2 });
    assert.deepEqual(splitInches(98.5), { feet: 8, inches: 2.5 });
    assert.deepEqual(splitInches(8), { feet: 0, inches: 8 });
    assert.deepEqual(splitInches(120), { feet: 10, inches: 0 });
  });
});
