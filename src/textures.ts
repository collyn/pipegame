import * as THREE from 'three';

// Procedural, tileable PBR textures generated on a canvas (no external assets).

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value-noise fbm, returns Float32Array in [0,1]. */
function fbm(size: number, seed: number, basePeriod: number, octaves: number, gain = 0.5): Float32Array {
  const out = new Float32Array(size * size);
  const r = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const period = basePeriod << o;
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i++) lattice[i] = r();
    const cell = size / period;
    for (let y = 0; y < size; y++) {
      const fy = y / cell;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % period) * period;
      const yb = ((y0 + 1) % period) * period;
      for (let x = 0; x < size; x++) {
        const fx = x / cell;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % period;
        const xb = (x0 + 1) % period;
        const a = lattice[ya + xa] + (lattice[ya + xb] - lattice[ya + xa]) * sx;
        const b = lattice[yb + xa] + (lattice[yb + xb] - lattice[yb + xa]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function toTexture(size: number, fill: (img: Uint8ClampedArray) => void, srgb: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.createImageData(size, size);
  fill(data.data);
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function normalFromHeight(h: Float32Array, size: number, strength: number) {
  return toTexture(
    size,
    (d) => {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const l = h[y * size + ((x - 1 + size) % size)];
          const r = h[y * size + ((x + 1) % size)];
          const u = h[((y - 1 + size) % size) * size + x];
          const b = h[((y + 1) % size) * size + x];
          let nx = (l - r) * strength;
          let ny = (b - u) * strength;
          let nz = 1;
          const len = Math.hypot(nx, ny, nz);
          nx /= len;
          ny /= len;
          nz /= len;
          const i = (y * size + x) * 4;
          d[i] = (nx * 0.5 + 0.5) * 255;
          d[i + 1] = (ny * 0.5 + 0.5) * 255;
          d[i + 2] = (nz * 0.5 + 0.5) * 255;
          d[i + 3] = 255;
        }
      }
    },
    false,
  );
}

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

interface SurfaceOpts {
  seed: number;
  color: [number, number, number]; // base sRGB 0-255
  colorVar: number; // brightness variation
  stain: number; // dark blotches amount
  pores: number; // small pits
  roughBase: number;
  roughVar: number;
  normal: number;
  joints?: number; // number of tile joints across the texture
  grime?: boolean; // darker towards bottom (v=1 → floor)
}

const SIZE = 512;

export function makeSurface(o: SurfaceOpts): PBRSet {
  const large = fbm(SIZE, o.seed, 4, 5, 0.55);
  const fine = fbm(SIZE, o.seed + 1, 32, 3, 0.5);
  const stain = fbm(SIZE, o.seed + 2, 3, 4, 0.6);
  const r = rng(o.seed + 3);
  const pores = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE * 0.004 * o.pores; i++) {
    const x = Math.floor(r() * SIZE);
    const y = Math.floor(r() * SIZE);
    const rad = 1 + r() * 2;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= rad) pores[((y + dy + SIZE) % SIZE) * SIZE + ((x + dx + SIZE) % SIZE)] = Math.max(0, 1 - d / rad);
      }
  }
  const height = new Float32Array(SIZE * SIZE);
  const joint = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      let j = 0;
      if (o.joints) {
        const cell = SIZE / o.joints;
        const dx = Math.min(x % cell, cell - (x % cell));
        const dy = Math.min(y % cell, cell - (y % cell));
        j = Math.max(0, 1 - Math.min(dx, dy) / 2.2);
      }
      joint[i] = j;
      height[i] = large[i] * 0.6 + fine[i] * 0.4 - pores[i] * 0.8 - j * 1.2;
    }

  const map = toTexture(
    SIZE,
    (d) => {
      for (let i = 0; i < SIZE * SIZE; i++) {
        const y = Math.floor(i / SIZE);
        let k = 1 + (large[i] - 0.5) * o.colorVar + (fine[i] - 0.5) * o.colorVar * 0.5;
        const st = Math.max(0, stain[i] - 0.52) * o.stain * 4;
        k -= st;
        k -= pores[i] * 0.25 + joint[i] * 0.35;
        if (o.grime) k -= Math.pow(y / SIZE, 3) * 0.12 * (0.6 + stain[i]);
        const p = i * 4;
        d[p] = o.color[0] * k;
        d[p + 1] = o.color[1] * k;
        d[p + 2] = o.color[2] * k * (1 - st * 0.15);
        d[p + 3] = 255;
      }
    },
    true,
  );
  const roughnessMap = toTexture(
    SIZE,
    (d) => {
      for (let i = 0; i < SIZE * SIZE; i++) {
        const v = Math.min(1, Math.max(0, o.roughBase + (fine[i] - 0.5) * o.roughVar + (stain[i] - 0.5) * o.roughVar + pores[i] * 0.2 + joint[i] * 0.2));
        const p = i * 4;
        d[p] = d[p + 1] = d[p + 2] = v * 255;
        d[p + 3] = 255;
      }
    },
    false,
  );
  return { map, normalMap: normalFromHeight(height, SIZE, o.normal), roughnessMap };
}

const loader = new THREE.TextureLoader();
function loadTex(url: string, srgb: boolean) {
  return new Promise<THREE.Texture>((res, rej) =>
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 8;
        res(t);
      },
      undefined,
      rej,
    ),
  );
}

/** CC0 photo-scanned textures from Poly Haven (public/textures). */
async function loadScanned(name: string): Promise<PBRSet> {
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const [map, normalMap, roughnessMap] = await Promise.all([
    loadTex(`${base}_diff.jpg`, true),
    loadTex(`${base}_nor.jpg`, false),
    loadTex(`${base}_rough.jpg`, false),
  ]);
  return { map, normalMap, roughnessMap };
}

let cache: Record<string, PBRSet> | null = null;

/** Load scanned textures, falling back to the procedural ones if they are missing. */
export async function loadSurfaces() {
  const s = surfaces();
  const pairs: [string, string][] = [
    ['plaster', 'grey_plaster'],
    ['floor', 'garage_floor'],
    ['concrete', 'concrete_wall_008'],
  ];
  await Promise.all(
    pairs.map(async ([k, name]) => {
      try {
        s[k] = await loadScanned(name);
      } catch {
        console.warn(`texture ${name} missing, using procedural`);
      }
    }),
  );
  return s;
}

export function surfaces() {
  if (cache) return cache;
  cache = <Record<string, PBRSet>>{
    concrete: makeSurface({ seed: 11, color: [148, 146, 140], colorVar: 0.3, stain: 0.35, pores: 1.2, roughBase: 0.85, roughVar: 0.2, normal: 6 }),
    floor: makeSurface({ seed: 23, color: [112, 114, 110], colorVar: 0.22, stain: 0.3, pores: 0.05, roughBase: 0.45, roughVar: 0.35, normal: 3, joints: 2 }),
    paintUpper: makeSurface({ seed: 37, color: [200, 204, 194], colorVar: 0.06, stain: 0.08, pores: 0, roughBase: 0.8, roughVar: 0.1, normal: 1.5, grime: true }),
    paintLower: makeSurface({ seed: 41, color: [96, 112, 100], colorVar: 0.08, stain: 0.12, pores: 0, roughBase: 0.55, roughVar: 0.15, normal: 1.5, grime: true }),
    plaster: makeSurface({ seed: 37, color: [235, 235, 230], colorVar: 0.06, stain: 0.08, pores: 0, roughBase: 0.8, roughVar: 0.1, normal: 1.5 }),
    metal: makeSurface({ seed: 53, color: [150, 154, 158], colorVar: 0.12, stain: 0.3, pores: 0.2, roughBase: 0.45, roughVar: 0.25, normal: 0.8 }),
  };
  return cache;
}

/** A material using a PBR set, repeated so that one tile covers `tile` metres. */
export function pbrMaterial(set: PBRSet, w: number, h: number, tile: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  const rep = (t: THREE.Texture) => {
    const c = t.clone();
    c.repeat.set(w / tile, h / tile);
    c.needsUpdate = true;
    return c;
  };
  return new THREE.MeshStandardMaterial({
    map: rep(set.map),
    normalMap: rep(set.normalMap),
    roughnessMap: rep(set.roughnessMap),
    ...extra,
  });
}

/** Small round sprite for water droplets. */
export function dropletTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(210,235,255,0.8)');
  grd.addColorStop(1, 'rgba(180,220,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Text label texture (signs, stickers). */
export function labelTexture(text: string, bg: string, fg: string, w = 256, h = 96, font = 'bold 44px sans-serif') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
