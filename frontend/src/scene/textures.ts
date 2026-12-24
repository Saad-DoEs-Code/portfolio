import * as THREE from 'three';

let glowCache: THREE.Texture | null = null;

/** Soft radial gradient used for star sprites, the sun corona and engine exhaust. */
export function glowTexture(): THREE.Texture {
  if (glowCache) return glowCache;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  glowCache = tex;
  return tex;
}

let burstCache: THREE.Texture | null = null;

/** A soft glow with thin rays, for the glare of the sun in the camera. */
export function starburstTexture(): THREE.Texture {
  if (burstCache) return burstCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.08, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.13;
    const len = c * (i % 3 === 0 ? 0.98 : 0.6);
    const ray = ctx.createLinearGradient(c, c, c + Math.cos(a) * len, c + Math.sin(a) * len);
    ray.addColorStop(0, 'rgba(255,255,255,0.5)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = ray;
    ctx.lineWidth = i % 3 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  burstCache = tex;
  return tex;
}

let ringCache: THREE.Texture | null = null;

/** A thin soft ring, for the halo ghost of a lens flare. */
export function ringTexture(): THREE.Texture {
  if (ringCache) return ringCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, c * 0.6, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ringCache = tex;
  return tex;
}

let platesCache: THREE.Texture | null = null;

/**
 * Hull plating: panels of slightly different shades with dark seams and rivet rows. Used as a bump
 * and roughness map on high quality so metal reads as built, not moulded. Grey, so the paint colour
 * comes from the material.
 */
export function hullPlatesTexture(): THREE.Texture {
  if (platesCache) return platesCache;
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#9a9a9a';
  ctx.fillRect(0, 0, w, h);
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const y0 = (r / rows) * h;
    let x = -rand() * 60;
    while (x < w) {
      const pw = 50 + rand() * 90;
      const shade = 140 + Math.floor(rand() * 40);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x + 1, y0 + 1, pw - 2, h / rows - 2);
      // rivets along the panel's top edge
      ctx.fillStyle = 'rgba(70,70,70,0.9)';
      for (let rx = x + 6; rx < x + pw - 4; rx += 9) ctx.fillRect(rx, y0 + 4, 1.5, 1.5);
      x += pw;
    }
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(0, y0, w, 1.5);
  }
  // fine streaks of wear
  ctx.globalAlpha = 0.08;
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000';
    ctx.fillRect(rand() * w, rand() * h, 20 + rand() * 60, 1);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  platesCache = tex;
  return tex;
}

let solarCache: THREE.Texture | null = null;

/** Solar array: a grid of dark blue cells with silver gaps. */
export function solarCellsTexture(): THREE.Texture {
  if (solarCache) return solarCache;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b8bcc8';
  ctx.fillRect(0, 0, w, h);
  const cols = 16;
  const rowsN = 8;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rowsN; j++) {
      const g = ctx.createLinearGradient(0, 0, w / cols, h / rowsN);
      g.addColorStop(0, '#1b2f72');
      g.addColorStop(1, '#0d1840');
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate((i * w) / cols + 1, (j * h) / rowsN + 1);
      ctx.fillRect(0, 0, w / cols - 2, h / rowsN - 2);
      ctx.restore();
    }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  solarCache = tex;
  return tex;
}
