import { SandwichPhysics, PRESETS } from './physics/SandwichPhysics.js';
import { SandwichRenderer, FORCE_STYLES } from './scene/SandwichRenderer.js';
import { ForceChart } from './ui/ForceChart.js';

const canvas = document.getElementById('sim-canvas');
const labelLayer = document.getElementById('label-layer');
const chartCanvas = document.getElementById('force-chart');

const physics = new SandwichPhysics();
const renderer = new SandwichRenderer(canvas, labelLayer, physics);
const chart = new ForceChart(chartCanvas);

// Expose for live inspection/debugging
window.__SIM__ = { physics, renderer, chart };

// DOM References
const elStatusChip = document.getElementById('status-chip');
const elMetricWedge = document.getElementById('metric-wedge');
const elMetricMu = document.getElementById('metric-mu');
const elMetricPressure = document.getElementById('metric-pressure');
const elCriterionVal = document.getElementById('criterion-val');
const elCriterionFill = document.getElementById('criterion-fill');
const elSimClock = document.getElementById('sim-clock');

const btnBite = document.getElementById('btn-bite');
const btnPause = document.getElementById('btn-pause');
const btnReset = document.getElementById('btn-reset');

const sliderClosure = document.getElementById('slider-closure');
const valClosure = document.getElementById('val-closure');
const valSpeed = document.getElementById('val-speed');

const sliderBiteForce = document.getElementById('slider-bite-force');
const valBiteForce = document.getElementById('val-bite-force');
const sliderSauce = document.getElementById('slider-sauce');
const valSauce = document.getElementById('val-sauce');
const sliderCrust = document.getElementById('slider-crust');
const valCrust = document.getElementById('val-crust');
const sliderCheese = document.getElementById('slider-cheese');
const valCheese = document.getElementById('val-cheese');
const sliderBiteX = document.getElementById('slider-bite-x');
const valBiteX = document.getElementById('val-bite-x');
const toggleRearGrip = document.getElementById('toggle-rear-grip');

const toggleXray = document.getElementById('toggle-xray');
const toggleLabels = document.getElementById('toggle-labels');
const toggleJaws = document.getElementById('toggle-jaws');

const forceLegend = document.getElementById('force-legend');
const forceReadoutEls = {};

// Build clickable force legend items with live Newton readouts
const FORCE_ORDER = ['bite', 'normal', 'squeeze', 'friction', 'cheese', 'pressure', 'grip'];
const TELEMETRY_KEY_MAP = {
  bite: 'biteForceN',
  normal: 'normalForceN',
  squeeze: 'squeezeForceN',
  friction: 'frictionForceN',
  cheese: 'cheeseForceN',
  pressure: 'pressureForceN',
  grip: 'gripForceN',
};

for (const type of FORCE_ORDER) {
  const style = FORCE_STYLES[type];
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'force-item';
  item.id = `force-toggle-${type}`;
  item.title = `${style.name} (${style.symbol}) — click to toggle 3D vector layer`;
  item.setAttribute('aria-pressed', 'true');
  item.innerHTML = `
    <span class="force-item-left">
      <span class="force-swatch" style="background:${style.hex}"></span>
      <span class="force-name">${style.name}</span>
      <span class="force-sym">${style.symbol}</span>
    </span>
    <span class="force-readout" id="readout-${type}">0.0 N</span>
  `;
  item.addEventListener('click', () => {
    const next = !renderer.visibleForces[type];
    renderer.setForceVisibility(type, next);
    item.classList.toggle('off', !next);
    item.setAttribute('aria-pressed', String(next));
  });
  forceLegend.appendChild(item);
  forceReadoutEls[type] = item.querySelector(`#readout-${type}`);
}

function describeCrust(v) {
  if (v < 0.35) return `${Math.round(v * 100)}% (Brioche)`;
  if (v < 0.7) return `${Math.round(v * 100)}% (Soft Roll)`;
  return `${Math.round(v * 100)}% (Crispy)`;
}

function describeBiteX(x) {
  if (x <= -7.1) return 'Front Tip';
  if (x <= -5.2) return 'Over M1';
  return 'Between M1–M2';
}

function syncControlsFromPhysics() {
  const p = physics.params;
  sliderBiteForce.value = p.biteForce;
  valBiteForce.textContent = `${Math.round(p.biteForce)} N`;

  sliderSauce.value = p.sauceLubrication;
  valSauce.textContent = `${Math.round(p.sauceLubrication * 100)}% (μ=${physics.telemetry.muStatic.toFixed(2)})`;

  sliderCrust.value = p.crustStiffness;
  valCrust.textContent = describeCrust(p.crustStiffness);

  sliderCheese.value = p.cheeseAdhesion;
  valCheese.textContent = `${Math.round(p.cheeseAdhesion * 100)}%`;

  sliderBiteX.value = p.biteX;
  valBiteX.textContent = describeBiteX(p.biteX);

  toggleRearGrip.checked = p.rearGrip;
  valSpeed.textContent = `${p.timeScale.toFixed(2)}×`;

  document.querySelectorAll('.speed-btn').forEach((btn) => {
    const sp = parseFloat(btn.dataset.speed);
    btn.classList.toggle('active', Math.abs(sp - p.timeScale) < 0.02);
  });
}

function clearPresetHighlight() {
  document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
}

// Primary Actions
btnBite.addEventListener('click', () => {
  if (physics.telemetry.ejectedCount > 0 || physics.biteClosure > 0.7) {
    chart.reset();
  }
  physics.triggerBite();
  btnPause.textContent = 'Pause';
  btnPause.classList.remove('active');
});

btnPause.addEventListener('click', () => {
  physics.paused = !physics.paused;
  btnPause.textContent = physics.paused ? 'Resume' : 'Pause';
  btnPause.classList.toggle('active', physics.paused);
});

btnReset.addEventListener('click', () => {
  physics.reset();
  physics.paused = false;
  btnPause.textContent = 'Pause';
  btnPause.classList.remove('active');
  chart.reset();
  syncControlsFromPhysics();
});

// Manual Bite Closure Scrubber
sliderClosure.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.paused = false;
  btnPause.textContent = 'Pause';
  btnPause.classList.remove('active');
  physics.setManualClosure(v);
  valClosure.textContent = `${Math.round(v * 100)}%`;
});

// Speed Buttons
document.querySelectorAll('.speed-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const sp = parseFloat(btn.dataset.speed);
    physics.setParam('timeScale', sp);
    syncControlsFromPhysics();
  });
});

// Presets
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset;
    if (!PRESETS[key]) return;
    physics.applyPreset(key);
    physics.paused = false;
    btnPause.textContent = 'Pause';
    btnPause.classList.remove('active');
    chart.reset();
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.toggle('active', b === btn));
    syncControlsFromPhysics();
    // Immediately bite so the user watches the scenario unfold!
    physics.triggerBite();
  });
});

// Physics Sliders
sliderBiteForce.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.setParam('biteForce', v);
  valBiteForce.textContent = `${Math.round(v)} N`;
  clearPresetHighlight();
});

sliderSauce.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.setParam('sauceLubrication', v);
  valSauce.textContent = `${Math.round(v * 100)}% (μ=${physics.telemetry.muStatic.toFixed(2)})`;
  clearPresetHighlight();
});

sliderCrust.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.setParam('crustStiffness', v);
  valCrust.textContent = describeCrust(v);
  clearPresetHighlight();
});

sliderCheese.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.setParam('cheeseAdhesion', v);
  valCheese.textContent = `${Math.round(v * 100)}%`;
  clearPresetHighlight();
});

sliderBiteX.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  physics.setParam('biteX', v);
  valBiteX.textContent = describeBiteX(v);
  clearPresetHighlight();
});

toggleRearGrip.addEventListener('change', (e) => {
  physics.setParam('rearGrip', e.target.checked);
  clearPresetHighlight();
});

// Camera Presets
document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const cam = btn.dataset.cam;
    renderer.setCameraPreset(cam);
    document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

// Display Toggles
toggleXray.addEventListener('click', () => {
  const next = !renderer.xrayMode;
  renderer.setXray(next);
  toggleXray.classList.toggle('active', next);
  toggleXray.setAttribute('aria-pressed', String(next));
});

toggleLabels.addEventListener('click', () => {
  const next = !renderer.showLabels;
  renderer.showLabels = next;
  toggleLabels.classList.toggle('active', next);
  toggleLabels.setAttribute('aria-pressed', String(next));
});

toggleJaws.addEventListener('click', () => {
  const next = !renderer.showJaws;
  renderer.showJaws = next;
  toggleJaws.classList.toggle('active', next);
  toggleJaws.setAttribute('aria-pressed', String(next));
});

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'KeyB') {
    btnBite.click();
  } else if (e.code === 'Space') {
    e.preventDefault();
    btnPause.click();
  } else if (e.code === 'KeyR') {
    btnReset.click();
  } else if (e.code === 'KeyX') {
    toggleXray.click();
  } else if (e.code === 'KeyC') {
    document.getElementById('cam-cutaway').click();
  }
});

window.addEventListener('resize', () => {
  renderer.resize();
});

// Sync UI telemetry at ~30Hz to keep DOM updates ultra-snappy
let uiAccum = 0;
function updateTelemetryUI() {
  const t = physics.telemetry;
  elSimClock.textContent = `${t.time.toFixed(2)} s`;
  elMetricWedge.textContent = `${t.wedgeAngleDeg.toFixed(1)}°`;
  elMetricMu.textContent = t.muStatic.toFixed(2);
  elMetricPressure.textContent = `${t.peakPressureKpa.toFixed(1)} kPa`;

  // Sync closure slider during animated bite
  if (physics.biteMode !== 'manual') {
    sliderClosure.value = physics.biteClosure.toFixed(2);
    valClosure.textContent = `${Math.round(physics.biteClosure * 100)}%`;
  }

  // Blowout stability criterion gauge (1.0x sits at 66.7% of track)
  const ratio = t.criticalRatio;
  elCriterionVal.textContent = `${ratio.toFixed(2)}×`;
  const pct = Math.min(100, (ratio / 1.5) * 100);
  elCriterionFill.style.width = `${pct.toFixed(1)}%`;
  if (ratio >= 1.0 || t.ejectedCount > 0) {
    elCriterionFill.style.backgroundColor = '#ef4444';
  } else if (ratio >= 0.72) {
    elCriterionFill.style.backgroundColor = '#f59e0b';
  } else {
    elCriterionFill.style.backgroundColor = '#10b981';
  }

  // Status badge
  const statusMap = {
    READY: { text: 'READY', cls: '' },
    STABLE: { text: 'STABLE · STICK', cls: 'stable' },
    CRITICAL: { text: 'CRITICAL · NEAR SLIP', cls: 'critical' },
    SLIPPING: { text: 'SLIPPING!', cls: 'slipping' },
    EJECTED: { text: `BLOWOUT · ${t.ejectedCount} EJECTED`, cls: 'ejected' },
  };
  const st = statusMap[t.status] || statusMap.READY;
  elStatusChip.textContent = st.text;
  elStatusChip.className = `status-chip ${st.cls}`;

  // Per-force live Newton readouts
  for (const type of FORCE_ORDER) {
    const val = t[TELEMETRY_KEY_MAP[type]] || 0;
    forceReadoutEls[type].textContent = `${val.toFixed(1)} N`;
  }

  if (t.time > 0) {
    chart.push(t);
  }
  chart.draw(renderer.visibleForces);
}

// Initialize UI and start animation loop
syncControlsFromPhysics();
updateTelemetryUI();

let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  physics.step(dt);
  renderer.render(dt);

  uiAccum += dt;
  if (uiAccum >= 1 / 30) {
    uiAccum = 0;
    updateTelemetryUI();
  }
}

requestAnimationFrame(animate);
