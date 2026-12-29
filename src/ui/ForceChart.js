import { FORCE_STYLES } from '../scene/SandwichRenderer.js';

const SERIES = [
  { key: 'biteForceN', type: 'bite' },
  { key: 'squeezeForceN', type: 'squeeze' },
  { key: 'frictionForceN', type: 'friction' },
  { key: 'cheeseForceN', type: 'cheese' },
  { key: 'pressureForceN', type: 'pressure' },
  { key: 'gripForceN', type: 'grip' },
];

export class ForceChart {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.maxSamples = 180;
    this.history = [];
    this.lastSampleTime = -1;
  }

  reset() {
    this.history = [];
    this.lastSampleTime = -1;
    this.draw({ bite: true, squeeze: true, friction: true, cheese: true, pressure: true, grip: true });
  }

  push(telemetry) {
    if (telemetry.time === this.lastSampleTime && this.history.length > 0) return;
    this.lastSampleTime = telemetry.time;
    this.history.push({
      biteForceN: telemetry.biteForceN,
      squeezeForceN: telemetry.squeezeForceN,
      frictionForceN: telemetry.frictionForceN,
      cheeseForceN: telemetry.cheeseForceN,
      pressureForceN: telemetry.pressureForceN,
      gripForceN: telemetry.gripForceN,
    });
    if (this.history.length > this.maxSamples) {
      this.history.shift();
    }
  }

  draw(visibleForces) {
    const canvas = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 96;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal scale guides
    const padL = 32;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Auto-scale Y max cleanly (minimum 40 N, smoothly scales up to 160 N)
    let peak = 40;
    for (const pt of this.history) {
      for (const s of SERIES) {
        if (!visibleForces[s.type]) continue;
        if (pt[s.key] > peak) peak = pt[s.key];
      }
    }
    const yMax = Math.ceil(peak / 20) * 20;

    ctx.strokeStyle = 'rgba(245, 232, 215, 0.08)';
    ctx.fillStyle = 'rgba(182, 168, 152, 0.65)';
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.lineWidth = 1;

    for (let g = 0; g <= 2; g++) {
      const frac = g / 2;
      const y = padT + plotH * (1 - frac);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      const val = Math.round(yMax * frac);
      ctx.fillText(`${val}N`, 2, y + 3);
    }

    if (this.history.length < 2) {
      ctx.fillStyle = 'rgba(182, 168, 152, 0.45)';
      ctx.font = '500 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('Press Bite to record live force waveforms', padL + 12, padT + plotH * 0.55);
      ctx.restore();
      return;
    }

    // Draw each visible force series
    for (const s of SERIES) {
      if (!visibleForces[s.type]) continue;
      const hex = FORCE_STYLES[s.type].hex;
      ctx.strokeStyle = hex;
      ctx.lineWidth = s.type === 'squeeze' || s.type === 'bite' ? 2.0 : 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();

      for (let i = 0; i < this.history.length; i++) {
        const x = padL + (i / (this.maxSamples - 1)) * plotW;
        const val = this.history[i][s.key];
        const y = padT + plotH * (1 - Math.min(1, val / yMax));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}
