/**
 * UI layer. Reads inputs, calls the engine, renders results.
 * All business logic lives in calc.js / config.js.
 */

import { calculate, parseGauge, formatFeetInches, formatBarrels, splitInches } from './calc.js';
import { TANKS, LOAD_LIMITS, TANK_COUNTS, DEFAULTS, SUPPORT_URL } from './config.js';

const STORE_KEY = 'slc.prefs.v1';
const THEME_KEY = 'slc.theme';

const $ = (id) => document.getElementById(id);
const els = {
  topFt: $('topFt'), topIn: $('topIn'), cutFt: $('cutFt'), cutIn: $('cutIn'),
  topGauge: $('topGauge'), cutGauge: $('cutGauge'),
  status: $('status'), statusLabel: $('statusLabel'), statusText: $('statusText'),
  results: document.querySelector('.results'),
  outLoad: $('outLoad'), outBottom: $('outBottom'), outEach: $('outEach'), waterLabel: $('waterLabel'), outBottomEach: $('outBottomEach'),
  outDepth: $('outDepth'), outCut: $('outCut'), outWater: $('outWater'),
  limitOpts: $('limitOpts'), calNote: $('calNote'),
  clearBtn: $('clearBtn'), themeBtn: $('themeBtn'),
  updateBar: $('updateBar'), updateBtn: $('updateBtn'),
};
const gaugeInputs = [els.topFt, els.topIn, els.cutFt, els.cutIn];

/* ---------- Preferences ---------- */

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return {
      tankType: p.tankType in TANKS ? p.tankType : DEFAULTS.tankType,
      pullType: p.pullType === 'bottom' || p.pullType === 'loadline' ? p.pullType : DEFAULTS.pullType,
      loadLimit: LOAD_LIMITS.includes(p.loadLimit) ? p.loadLimit : DEFAULTS.loadLimit,
      tankCount: TANK_COUNTS.includes(p.tankCount) ? p.tankCount : DEFAULTS.tankCount,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function savePrefs(prefs) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch { /* private mode etc. */ }
}

function readSettings() {
  return {
    tankType: document.querySelector('input[name="tank"]:checked')?.value ?? DEFAULTS.tankType,
    pullType: document.querySelector('input[name="pull"]:checked')?.value ?? DEFAULTS.pullType,
    loadLimit: Number(document.querySelector('input[name="limit"]:checked')?.value ?? DEFAULTS.loadLimit),
    tankCount: Number(document.querySelector('input[name="count"]:checked')?.value ?? DEFAULTS.tankCount),
  };
}

/* ---------- Render ---------- */

const STATUS_LABEL = { green: 'GO', amber: 'CAUTION', red: 'STOP', empty: 'READY' };

function render() {
  const settings = readSettings();
  const tank = TANKS[settings.tankType];
  els.calNote.hidden = !tank?.provisional;
  if (tank?.provisional) els.calNote.textContent = `${tank.label} calibration is provisional — confirm in the field.`;
  els.waterLabel.textContent = settings.tankCount > 1 ? 'Left / Tank' : 'Water Left';

  const r = calculate({
    ...settings,
    top: { feet: els.topFt.value, inches: els.topIn.value },
    cut: { feet: els.cutFt.value, inches: els.cutIn.value },
  });

  els.status.dataset.state = r.status;
  els.statusLabel.textContent = STATUS_LABEL[r.status] ?? '';
  els.statusText.textContent = r.message;

  els.topGauge.classList.toggle('invalid', r.errors.includes('top'));
  els.cutGauge.classList.toggle('invalid', r.errors.includes('cut'));

  if (r.valid) {
    els.results.classList.remove('dim');
    els.outLoad.textContent = formatBarrels(r.recommendedLoad);
    els.outLoad.parentElement.classList.toggle('long', els.outLoad.textContent.length > 3);
    els.outBottom.textContent = formatFeetInches(r.bottomGauge);
    els.outDepth.textContent = formatFeetInches(r.pullDepth);
    els.outCut.textContent = formatFeetInches(r.endingCut);
    els.outWater.textContent = `${Math.round(r.remainingWater)} BBL`;
    const each = formatBarrels(r.perTankLoad);
    els.outEach.textContent = `${each} BBL × ${r.tankCount} tanks`;
    els.outEach.hidden = r.tankCount === 1;
    els.outBottomEach.hidden = r.tankCount === 1;
  } else {
    els.outEach.hidden = true;
    els.outBottomEach.hidden = true;
    els.results.classList.add('dim');
    els.outLoad.textContent = r.insufficient ? '0' : '—';
    els.outLoad.parentElement.classList.remove('long');
    els.outBottom.textContent = r.insufficient ? 'N/A' : '—';
    els.outDepth.textContent = '—';
    els.outCut.textContent = '—';
    els.outWater.textContent = r.insufficient ? `${Math.round(r.startingWater)} BBL` : '—';
  }
}

/* ---------- Setup ---------- */

function buildLimitOptions() {
  els.limitOpts.innerHTML = LOAD_LIMITS
    .map((v) => `<label><input type="radio" name="limit" value="${v}"><span>${v}</span></label>`)
    .join('');
}

function applyPrefs(p) {
  document.querySelector(`input[name="tank"][value="${p.tankType}"]`).checked = true;
  document.querySelector(`input[name="pull"][value="${p.pullType}"]`).checked = true;
  document.querySelector(`input[name="limit"][value="${p.loadLimit}"]`).checked = true;
  document.querySelector(`input[name="count"][value="${p.tankCount}"]`).checked = true;
}

// Inputs go topFt, topIn, cutFt, cutIn: odd indexes are inches boxes.
function inchesOnly(i) {
  return i % 2 === 1 && gaugeInputs[i - 1].value.trim() === '';
}

function convertInchesOnly(i) {
  if (!inchesOnly(i)) return;
  const raw = gaugeInputs[i].value.trim();
  if (raw === '') return;
  const g = parseGauge('', raw);
  if (!g.ok) return;
  const { feet, inches } = splitInches(g.inches);
  gaugeInputs[i - 1].value = String(feet);
  gaugeInputs[i].value = String(inches);
  render();
}

function wireInputs() {
  gaugeInputs.forEach((input, i) => {
    input.addEventListener('input', (e) => {
      render();
      // Gauges never go past 2 digits: jump to the next box after the second
      // digit is typed. A decimal (6.5) stays put so it can be finished.
      // Inches with a blank feet box can be the whole gauge (122), so wait for 3 digits.
      const typed = !e.inputType || e.inputType.startsWith('insert');
      const digits = inchesOnly(i) ? 3 : 2;
      if (typed && new RegExp(`^\\d{${digits}}$`).test(input.value)) {
        const next = gaugeInputs[i + 1];
        if (next) next.focus(); else input.blur();
      }
    });
    // Select existing value so a new reading replaces it in one go.
    // Only if nothing has been typed since focusing (fast typists on desktop).
    input.addEventListener('focus', () => {
      const before = input.value;
      if (before === '') return;
      requestAnimationFrame(() => { if (input.value === before) input.select(); });
    });
    // Leaving an inches box with feet blank turns total inches into feet + inches.
    input.addEventListener('blur', () => convertInchesOnly(i));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const next = gaugeInputs[i + 1];
      if (next) next.focus(); else input.blur();
    });
  });

  document.querySelectorAll('.settings input[type="radio"], #countSeg input[type="radio"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      // Bottom pulls are usually one tank at a time: switching to Bottom resets
      // Tanks to 1. The driver can still pick more tanks afterwards.
      if (radio.name === 'pull' && radio.value === 'bottom') {
        document.querySelector('input[name="count"][value="1"]').checked = true;
      }
      savePrefs(readSettings());
      render();
    });
  });

  const clearGauges = () => {
    gaugeInputs.forEach((input) => { input.value = ''; });
    render();
    els.topFt.focus();
  };
  els.clearBtn.addEventListener('click', clearGauges);
  // Desktop: Esc clears the gauges and returns to Top Gauge feet.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clearGauges();
  });
}

/* ---------- Theme: auto → dark → light ---------- */

const THEMES = ['auto', 'dark', 'light'];
const THEME_ICON = { auto: '◐', dark: '●', light: '○' };

function getTheme() {
  try { return THEMES.includes(localStorage.getItem(THEME_KEY)) ? localStorage.getItem(THEME_KEY) : 'auto'; } catch { return 'auto'; }
}

function setTheme(theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  els.themeBtn.textContent = THEME_ICON[theme];
  els.themeBtn.setAttribute('aria-label', `Theme: ${theme}`);
  els.themeBtn.title = `Theme: ${theme}`;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
}

els.themeBtn.addEventListener('click', () => {
  const next = THEMES[(THEMES.indexOf(getTheme()) + 1) % THEMES.length];
  setTheme(next);
});

/* ---------- Service worker ---------- */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      // Only reload when the driver taps "Reload" on an update. The first-ever
      // install also fires controllerchange, and reloading then would wipe gauges.
      let userRequestedUpdate = false;
      const showUpdate = (worker) => {
        els.updateBar.hidden = false;
        els.updateBtn.onclick = () => {
          userRequestedUpdate = true;
          worker.postMessage({ type: 'SKIP_WAITING' });
        };
      };
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded || !userRequestedUpdate) return;
        reloaded = true;
        window.location.reload();
      });
    } catch (err) {
      console.warn('Service worker registration failed', err);
    }
  });
}

/* ---------- Install (Add to Home Screen) ---------- */

const INSTALL_HIDE_KEY = 'slc.installHidden';

function setupInstall() {
  const row = $('installRow');
  const btn = $('installBtn');
  const close = $('installClose');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let dismissed = false;
  try { dismissed = localStorage.getItem(INSTALL_HIDE_KEY) === '1'; } catch { /* ignore */ }
  if (standalone || dismissed) return;

  const hide = () => { row.hidden = true; };
  close.addEventListener('click', () => {
    hide();
    try { localStorage.setItem(INSTALL_HIDE_KEY, '1'); } catch { /* ignore */ }
  });

  // iPhone/iPad never fire beforeinstallprompt: show the manual steps instead.
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) {
    btn.textContent = 'Install: Share → Add to Home Screen';
    btn.setAttribute('aria-disabled', 'true');
    row.hidden = false;
    return;
  }

  // Desktop (mouse/trackpad) never shows the row: installing is for phones and tablets.
  if (!window.matchMedia('(pointer: coarse)').matches) return;

  // Android Chrome and Edge: offer the browser's own install prompt.
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    row.hidden = false;
  });
  btn.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    hide();
  });
  window.addEventListener('appinstalled', hide);
}

setupInstall();

if (SUPPORT_URL) {
  const link = document.getElementById('supportLink');
  link.href = SUPPORT_URL;
  link.hidden = false;
}

buildLimitOptions();
applyPrefs(loadPrefs());
setTheme(getTheme());
wireInputs();
render();
registerServiceWorker();
