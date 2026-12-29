import * as THREE from 'three';

function makeRand(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Procedural golden-baked Italian hoagie crust texture + bump map with sesame seeds.
 */
export function createBreadCrustTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const rand = makeRand(101);

  // Rich golden-brown baked gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, '#c8833c');
  grad.addColorStop(0.35, '#d7964c');
  grad.addColorStop(0.65, '#c17b34');
  grad.addColorStop(1.0, '#9e5d24');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Organic baked crust mottling & blisters
  for (let i = 0; i < 950; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 24;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark
      ? `rgba(115, 58, 16, ${0.04 + rand() * 0.09})`
      : `rgba(246, 210, 145, ${0.04 + rand() * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    const lum = dark ? 105 : 155;
    bctx.fillStyle = `rgba(${lum},${lum},${lum},0.14)`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
    bctx.fill();
  }

  // Subtle artisan bread scoring slashes
  ctx.strokeStyle = 'rgba(235, 198, 134, 0.28)';
  ctx.lineWidth = 7;
  for (let s = 0; s < 4; s++) {
    ctx.beginPath();
    const sx = 65 + s * 115;
    ctx.moveTo(sx, 70);
    ctx.quadraticCurveTo(sx + 35, size * 0.45, sx + 55, size - 90);
    ctx.stroke();
  }

  // Subtle flour dusting
  for (let i = 0; i < 400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = `rgba(255, 246, 224, ${0.02 + rand() * 0.05})`;
    ctx.beginPath();
    ctx.arc(x, y, 2 + rand() * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Toasted sesame seeds
  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const ang = rand() * Math.PI;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = rand() > 0.25 ? '#f5e4bc' : '#e4c283';
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    bctx.save();
    bctx.translate(x, y);
    bctx.rotate(ang);
    bctx.fillStyle = '#e5e5e5';
    bctx.beginPath();
    bctx.ellipse(0, 0, 4.6, 2.3, 0, 0, Math.PI * 2);
    bctx.fill();
    bctx.restore();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/**
 * Airy soft bread crumb interior texture for inner cavity & cutaway cross-section.
 */
export function createBreadCrumbTextures() {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const rand = makeRand(202);

  ctx.fillStyle = '#f2e0be';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, size, size);

  // Air pockets / crumb pores
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.2 + rand() * 5.2;
    ctx.fillStyle = `rgba(198, 165, 118, ${0.15 + rand() * 0.25})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.55 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = `rgba(55, 55, 55, ${0.22 + rand() * 0.35})`;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Slight reddish marinara soak along edges
  const stain = ctx.createLinearGradient(0, 0, 0, size);
  stain.addColorStop(0.0, 'rgba(182, 42, 22, 0.22)');
  stain.addColorStop(0.35, 'rgba(182, 42, 22, 0.03)');
  stain.addColorStop(1.0, 'rgba(182, 42, 22, 0.0)');
  ctx.fillStyle = stain;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

/**
 * Seared Italian meatball texture with Maillard crust, herb flecks, and marinara sheen.
 */
export function createMeatballTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const rand = makeRand(303);

  ctx.fillStyle = '#6b2f1d';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#7e7e7e';
  bctx.fillRect(0, 0, size, size);

  // Coarse ground-meat sear pockets
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2 + rand() * 14;
    const pick = rand();
    if (pick < 0.45) {
      ctx.fillStyle = `rgba(62, 22, 12, ${0.15 + rand() * 0.28})`; // deep Maillard char
      bctx.fillStyle = 'rgba(42, 42, 42, 0.28)';
    } else if (pick < 0.8) {
      ctx.fillStyle = `rgba(138, 66, 40, ${0.12 + rand() * 0.22})`; // warm browned meat
      bctx.fillStyle = 'rgba(195, 195, 195, 0.26)';
    } else {
      ctx.fillStyle = `rgba(168, 34, 20, ${0.16 + rand() * 0.24})`; // marinara glaze
      bctx.fillStyle = 'rgba(145, 145, 145, 0.16)';
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.55 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    bctx.beginPath();
    bctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    bctx.fill();
  }

  // Chopped Italian parsley / oregano & garlic flecks
  for (let i = 0; i < 190; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const isGarlic = rand() < 0.25;
    ctx.fillStyle = isGarlic ? 'rgba(244, 232, 198, 0.65)' : 'rgba(54, 98, 38, 0.78)';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.fillRect(-3, -1.5, 4 + rand() * 4, 2 + rand() * 2);
    ctx.restore();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

/**
 * Warm walnut & oak butcher-block cutting board texture for the studio table.
 */
export function createWoodBoardTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rand = makeRand(404);

  const strips = 8;
  const stripH = h / strips;
  const palette = ['#463122', '#523927', '#3f2c1f', '#5a402c', '#4a3424'];

  for (let s = 0; s < strips; s++) {
    ctx.fillStyle = palette[s % palette.length];
    ctx.fillRect(0, s * stripH, w, stripH);

    // Subtle wood grain fibers
    for (let g = 0; g < 65; g++) {
      const y = s * stripH + rand() * stripH;
      ctx.strokeStyle =
        rand() > 0.5 ? `rgba(25, 14, 7, ${0.06 + rand() * 0.08})` : `rgba(145, 108, 72, ${0.05 + rand() * 0.07})`;
      ctx.lineWidth = 0.8 + rand() * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.33, y + (rand() - 0.5) * 6, w * 0.66, y + (rand() - 0.5) * 6, w, y);
      ctx.stroke();
    }

    // Strip join seam
    ctx.fillStyle = 'rgba(18, 10, 5, 0.32)';
    ctx.fillRect(0, s * stripH, w, 1.5);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.2, 1.5);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
