// Generates the campaign: hand-made tutorial levels + procedurally generated levels of
// increasing difficulty, each verified solvable by the solver. Output: src/levels.json
//   npm run gen-levels
import { writeFileSync } from 'node:fs';
import { HANDMADE } from '../src/levels';
import {
  type Box, type FixtureKind, type LevelDef, type Obstacle, type Surface, type Target, type V3,
  GRID, PipeNet, World, fixtureBoxes, solveLevel, verifyLevel, wallBox,
} from '../src/logic';

const TOTAL = 24;
const snap = (m: number) => Math.round(m / GRID) * GRID;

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

type Wall = 'N' | 'S' | 'W' | 'E';
const WALLS: Wall[] = ['N', 'S', 'W', 'E'];

interface Ctx {
  r: () => number;
  size: V3;
  n: V3;
  reserved: Box[];
}
const pick = <T,>(c: Ctx, a: T[]) => a[Math.floor(c.r() * a.length)];
const range = (c: Ctx, a: number, b: number) => a + c.r() * (b - a);

function wallNormal(w: Wall): V3 {
  return w === 'N' ? [0, 0, 1] : w === 'S' ? [0, 0, -1] : w === 'W' ? [1, 0, 0] : [-1, 0, 0];
}
function wallLen(c: Ctx, w: Wall) {
  return w === 'N' || w === 'S' ? c.size[0] : c.size[2];
}
/** World point on a wall at lateral position t and height y. */
function wallPoint(c: Ctx, w: Wall, t: number, y: number): V3 {
  if (w === 'N') return [t, y, 0];
  if (w === 'S') return [t, y, c.size[2]];
  if (w === 'W') return [0, y, t];
  return [c.size[0], y, t];
}
/** Grid cell on a wall plane. */
function wallCell(c: Ctx, w: Wall, ti: number, yi: number): V3 {
  if (w === 'N') return [ti, yi, 0];
  if (w === 'S') return [ti, yi, c.n[2]];
  if (w === 'W') return [0, yi, ti];
  return [c.n[0], yi, ti];
}

function overlaps(a: Box, b: Box, m = 0.08) {
  for (let i = 0; i < 3; i++) if (a.max[i] + m <= b.min[i] || b.max[i] + m <= a.min[i]) return false;
  return true;
}
function free(c: Ctx, b: Box) {
  return !c.reserved.some((r) => overlaps(r, b));
}

/** A box against wall w: lateral [t0,t1], vertical [y0,y1], depth from the wall. */
function boxOnWall(c: Ctx, w: Wall, t0: number, t1: number, y0: number, y1: number, depth: number): Box {
  const mid = (t0 + t1) / 2;
  return wallBox(wallPoint(c, w, mid, 0), wallNormal(w), (t1 - t0) / 2, 0, depth, y0, y1);
}

function placeWallThing(c: Ctx, w: Wall, width: number, y0: number, y1: number, depth: number, hitDepth = depth) {
  const len = wallLen(c, w);
  if (width > len - 0.6) return null;
  for (let k = 0; k < 25; k++) {
    const t0 = snap(range(c, 0.3, len - width - 0.3) / 1) ;
    const vis = boxOnWall(c, w, t0, t0 + width, y0, y1, depth);
    const hit = boxOnWall(c, w, t0, t0 + width, y0, y1, hitDepth);
    if (free(c, hit)) {
      c.reserved.push(hit);
      return { vis, hit };
    }
  }
  return null;
}

function genObstacle(c: Ctx, kind: Obstacle['kind']): Obstacle | null {
  const w = pick(c, WALLS);
  const H = c.size[1];
  const ob = (vis: Box, hit: Box, wall?: Wall): Obstacle => ({ kind, box: vis, ...(hit !== vis ? { hit } : {}), ...(wall ? { wall } : {}) });
  switch (kind) {
    case 'door': {
      const p = placeWallThing(c, w, snap(range(c, 0.9, 1.1)), 0, 2.1, 0.08, 0.35);
      return p && ob(p.vis, p.hit, w);
    }
    case 'window': {
      const y0 = pick(c, [0.9, 1.0, 1.1]);
      const p = placeWallThing(c, w, snap(range(c, 1.2, 3.0)), y0, Math.min(H - 0.45, y0 + range(c, 1.0, 1.4)), 0.1, 0.3);
      return p && ob(p.vis, p.hit, w);
    }
    case 'panel': {
      const y0 = snap(range(c, 0.3, 1.2));
      const p = placeWallThing(c, w, range(c, 0.5, 0.8), y0, y0 + range(c, 0.6, 1.0), 0.22);
      return p && ob(p.vis, p.vis, w);
    }
    case 'hosebox': {
      const p = placeWallThing(c, w, 0.8, 0.8, 1.6, 0.25);
      return p && ob(p.vis, p.vis, w);
    }
    case 'shelf': {
      const y0 = range(c, 1.2, 1.5);
      const p = placeWallThing(c, w, range(c, 1.0, 1.8), y0, y0 + 0.6, 0.35);
      return p && ob(p.vis, p.vis, w);
    }
    case 'heater': {
      const y0 = range(c, 1.2, 1.4);
      const p = placeWallThing(c, w, 0.8, y0, y0 + 1.0, 0.5);
      return p && ob(p.vis, p.vis, w);
    }
    case 'cabinet': {
      const p = placeWallThing(c, w, range(c, 0.8, 1.3), 0, range(c, 1.8, 2.1), 0.55);
      return p && ob(p.vis, p.vis);
    }
    case 'washer': {
      const p = placeWallThing(c, w, 0.8, 0, 0.85, 0.65);
      return p && ob(p.vis, p.vis);
    }
    case 'column': {
      const p = placeWallThing(c, w, 0.4, 0, H, 0.4);
      return p && ob(p.vis, p.vis);
    }
    case 'duct': {
      const len = range(c, 2, Math.min(5, wallLen(c, w) - 0.6));
      const p = placeWallThing(c, w, len, H - 0.55, H - 0.1, 0.6);
      return p && ob(p.vis, p.vis);
    }
    case 'beam': {
      const alongX = c.r() < 0.5;
      const L = alongX ? c.size[0] : c.size[2];
      for (let k = 0; k < 20; k++) {
        const t = snap(range(c, 1.0, L - 1.4));
        const b: Box = alongX
          ? { min: [t, H - 0.45, 0], max: [t + 0.4, H, c.size[2]] }
          : { min: [0, H - 0.45, t], max: [c.size[0], H, t + 0.4] };
        // beams run across the room: rotate so they span the other axis
        const span: Box = alongX ? b : b;
        if (free(c, span)) {
          c.reserved.push(span);
          return { kind, box: span };
        }
      }
      return null;
    }
  }
  return null;
}

const FIXTURE_Y: Record<FixtureKind, number> = { sink: 2, tap: 3, shower: 4, washer: 4, stack: 1 };

function placePort(c: Ctx, kind: FixtureKind | 'inlet', yi: number, avoid: V3[]): { cell: V3; normal: V3; extra: Obstacle[] } | null {
  for (let k = 0; k < 40; k++) {
    const w = pick(c, WALLS);
    const len = wallLen(c, w);
    const ti = Math.round(range(c, 0.9, len - 0.9) / GRID);
    const cell = wallCell(c, w, ti, yi);
    const normal = wallNormal(w);
    const p: V3 = [cell[0] * GRID, cell[1] * GRID, cell[2] * GRID];
    if (avoid.some((a) => Math.hypot(a[0] - p[0], a[2] - p[2]) < 1.6)) continue;
    const boxes: Box[] = [wallBox(p, normal, 0.35, 0, 0.6, p[1] - 0.4, p[1] + 0.4)];
    const extra: Obstacle[] = [];
    if (kind !== 'inlet') {
      const fake = { targets: [{ cell, normal, fixture: kind }], size: c.size, mode: 'supply' } as unknown as LevelDef;
      boxes.push(...fixtureBoxes(fake));
      if (kind === 'washer') {
        const wb = wallBox(p, normal, 0.4, 0.05, 0.7, 0, 0.85);
        boxes.push(wb);
        extra.push({ kind: 'washer', box: wb });
      }
    }
    if (!boxes.every((b) => free(c, b))) continue;
    c.reserved.push(...boxes);
    return { cell, normal, extra };
  }
  return null;
}

const SUPPLY_NAMES = [
  'Phòng tắm gia đình', 'Bếp nhà hàng', 'Khu giặt là', 'Vệ sinh văn phòng', 'Phòng thay đồ',
  'Tầng hầm khách sạn', 'Phòng máy bơm', 'Dãy nhà trọ', 'Phòng rửa bệnh viện', 'Nhà xưởng may',
  'Khu vệ sinh trường học', 'Phòng thí nghiệm', 'Bếp ăn công nghiệp', 'Spa & xông hơi', 'Trạm rửa xe',
  'Nhà hàng hải sản', 'Ký túc xá', 'Hồ bơi – phòng kỹ thuật',
];
const DRAIN_NAMES = ['Thoát nước bếp', 'Thoát nước tầng hầm', 'Thoát nước phòng giặt', 'Thoát nước khách sạn'];
const WALLS4: Surface[] = ['N', 'S', 'W', 'E'];
/** Where a room of this kind lets you bury pipes: finished rooms are chased/screeded, offices have a false
 *  ceiling, plant rooms, basements, workshops and car washes keep everything on brackets. */
const CONCEAL: Record<string, Surface[]> = {
  'Phòng tắm gia đình': [...WALLS4, 'floor'],
  'Bếp nhà hàng': WALLS4,
  'Khu giặt là': WALLS4,
  'Vệ sinh văn phòng': [...WALLS4, 'ceil'],
  'Phòng thay đồ': [...WALLS4, 'floor'],
  'Dãy nhà trọ': WALLS4,
  'Phòng rửa bệnh viện': [...WALLS4, 'ceil'],
  'Khu vệ sinh trường học': [...WALLS4, 'floor'],
  'Phòng thí nghiệm': [...WALLS4, 'ceil'],
  'Bếp ăn công nghiệp': WALLS4,
  'Spa & xông hơi': [...WALLS4, 'floor', 'ceil'],
  'Nhà hàng hải sản': [...WALLS4, 'ceil'],
};
function concealNote(c: Surface[]) {
  const where = [c.some((x) => WALLS4.includes(x)) && 'âm tường', c.includes('floor') && 'âm sàn', c.includes('ceil') && 'trên trần giả']
    .filter(Boolean)
    .join(', ');
  return ` Phòng đã hoàn thiện: hãy đi ống ${where} (kéo mũi tên vào bề mặt). Ống lộ ra ngoài làm mất thẩm mỹ và bị trừ sao.`;
}

const LABELS: Record<FixtureKind, string> = { sink: 'Lavabo', tap: 'Vòi xả', shower: 'Vòi sen', washer: 'Máy giặt', stack: 'Ống đứng' };

interface Spec {
  id: number;
  d: number; // difficulty 0..1
  drain: boolean;
  targets: number;
  valves: boolean;
  meter: boolean;
  pump: boolean;
  obstacles: number;
  nameIdx: number;
}

function build(spec: Spec, seed: number): LevelDef | null {
  const r = rng(seed);
  const c: Ctx = { r, size: [0, 0, 0], n: [0, 0, 0], reserved: [] };
  const d = spec.d;
  const W = snap(spec.drain ? range(c, 4, 4.5 + d * 3) : range(c, 5 + d * 3, 6 + d * 4.5));
  const D = snap(spec.drain ? range(c, 3, 3.5 + d * 2) : range(c, 3.5 + d * 1.5, 4 + d * 3));
  const H = pick(c, spec.drain ? [2.75, 3] : [2.75, 3, 3, 3.25]);
  c.size = [W, H, D];
  c.n = [Math.round(W / GRID), Math.round(H / GRID), Math.round(D / GRID)];

  let inlet: LevelDef['inlet'];
  const targets: Target[] = [];
  const obstacles: Obstacle[] = [];
  if (spec.drain) {
    // sink waste outlet (vertical port) on one wall, soil stack against another
    const w = pick(c, WALLS);
    const len = wallLen(c, w);
    const ti = Math.round(range(c, 0.8, len - 0.8) / GRID);
    const f = wallNormal(w);
    const roomSide = wallCell(c, w, ti, 4);
    const top: V3 = [roomSide[0] + f[0], 4, roomSide[2] + f[2]];
    inlet = { cell: top, normal: [0, -1, 0], facing: f };
    const tp: V3 = [top[0] * GRID, 1.0, top[2] * GRID];
    c.reserved.push(wallBox(wallPoint(c, w, (w === 'N' || w === 'S' ? tp[0] : tp[2]), 0), f, 0.35, 0, 0.6, 0.6, 1.4));
    // stack: axis one cell off a wall, inlet facing along that wall
    for (let k = 0; k < 40 && !targets.length; k++) {
      const sw = pick(c, WALLS.filter((x) => x !== w));
      const sl = wallLen(c, sw);
      const si = Math.round(range(c, 0.75, sl - 0.75) / GRID);
      const onWall = wallCell(c, sw, si, 1);
      const sn = wallNormal(sw);
      const axis: V3 = [onWall[0] + sn[0], pick(c, [1, 2]), onWall[2] + sn[2]];
      const along: V3 = sw === 'N' || sw === 'S' ? [pick(c, [1, -1]), 0, 0] : [0, 0, pick(c, [1, -1])];
      const room: V3 = [axis[0] + along[0], axis[1], axis[2] + along[2]];
      if (room[0] < 1 || room[0] > c.n[0] - 1 || room[2] < 1 || room[2] > c.n[2] - 1) continue;
      const ap: V3 = [axis[0] * GRID, 0, axis[2] * GRID];
      if (Math.hypot(ap[0] - tp[0], ap[2] - tp[2]) < 1.8 + d * 1.5) continue;
      const sb: Box = { min: [ap[0] - 0.3, 0, ap[2] - 0.3], max: [ap[0] + 0.3, H, ap[2] + 0.3] };
      if (!free(c, sb)) continue;
      c.reserved.push(sb);
      targets.push({ cell: axis, normal: along, fixture: 'stack', label: LABELS.stack });
    }
    if (!targets.length) return null;
  } else {
    const high = d > 0.25 && r() < 0.45;
    const ip = placePort(c, 'inlet', high ? c.n[1] - 2 : 2, []);
    if (!ip) return null;
    inlet = { cell: ip.cell, normal: ip.normal };
    const avoid: V3[] = [[ip.cell[0] * GRID, 0, ip.cell[2] * GRID]];
    const kinds: FixtureKind[] = ['sink', 'tap', 'shower', 'washer'];
    for (let i = 0; i < spec.targets; i++) {
      const kind = kinds[(i + Math.floor(r() * 4)) % 4];
      const tp = placePort(c, kind, FIXTURE_Y[kind], avoid);
      if (!tp) return null;
      avoid.push([tp.cell[0] * GRID, 0, tp.cell[2] * GRID]);
      targets.push({ cell: tp.cell, normal: tp.normal, fixture: kind, label: LABELS[kind] });
      obstacles.push(...tp.extra);
    }
  }

  const pool: Obstacle['kind'][] = spec.drain
    ? ['cabinet', 'door', 'washer', 'panel', 'column', 'heater']
    : ['door', 'window', 'panel', 'cabinet', 'beam', 'shelf', 'heater', 'column', 'duct', 'hosebox', 'washer', 'window', 'beam'];
  let doors = 0;
  for (let i = 0, tries = 0; i < spec.obstacles && tries < 80; tries++) {
    const kind = pick(c, pool);
    if (kind === 'door' && doors >= 2) continue;
    const o = genObstacle(c, kind);
    if (!o) continue;
    if (kind === 'door') doors++;
    obstacles.push(o);
    i++;
  }

  const lights: [number, number][] = [];
  const nx = Math.max(1, Math.round(W / 2.6));
  const nz = D > 5 ? 2 : 1;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) lights.push([+(((i + 0.5) * W) / nx).toFixed(2), +(((j + 0.5) * D) / nz).toFixed(2)]);

  const reqs: string[] = [];
  if (spec.valves) reqs.push('mỗi nhánh tới vòi phải có van khóa riêng');
  if (spec.meter) reqs.push('lắp đồng hồ nước trên đường chính, trước mọi chạc T');
  if (spec.pump) reqs.push('áp lực đầu vào yếu — lắp bơm tăng áp trên đường chính');
  const brief = spec.drain
    ? 'Dẫn nước thải từ lavabo tới ống đứng. Không được đi lên; mỗi 2 m ngang phải hạ ống xuống.'
    : `Cấp nước cho ${spec.targets} thiết bị.` + (reqs.length ? ` Yêu cầu: ${reqs.join('; ')}.` : '');

  // number duplicate labels: "Vòi sen 1", "Vòi sen 2"
  const counts: Record<string, number> = {};
  targets.forEach((t) => (counts[t.label!] = (counts[t.label!] ?? 0) + 1));
  const seen: Record<string, number> = {};
  targets.forEach((t) => {
    if (counts[t.label!] > 1) t.label = `${t.label} ${(seen[t.label!] = (seen[t.label!] ?? 0) + 1)}`;
  });

  const lvl: LevelDef = {
    id: spec.id,
    name: spec.drain ? DRAIN_NAMES[spec.nameIdx % DRAIN_NAMES.length] : SUPPLY_NAMES[spec.nameIdx % SUPPLY_NAMES.length],
    brief,
    ...(spec.drain ? { mode: 'drain' as const } : {}),
    size: [W, H, D],
    inlet,
    targets,
    obstacles,
    lights,
    budget: { length: 999, elbows: 40 },
    pressure: { start: 9, min: -99 },
    parts: {
      tee: spec.drain ? 0 : spec.targets - 1 + (d < 0.5 && spec.targets > 1 ? 1 : 0),
      valve: spec.valves ? spec.targets + (d < 0.6 ? 1 : 0) : 0,
      meter: spec.meter ? 1 : 0,
      pump: spec.pump ? 1 : 0,
    },
    require: { valves: spec.valves, meter: spec.meter },
  };
  return lvl;
}

/** Tighten budgets and pressure around the reference solution; returns null if not a good level. */
function tune(lvl: LevelDef, spec: Spec, r: () => number): LevelDef | null {
  const loose = solveLevel(new World(lvl));
  if (!loose) return null;
  const d = spec.d;
  const slack = 1.4 - 0.3 * d;
  lvl.budget = {
    length: Math.ceil((loose.length * slack) / GRID) * GRID,
    elbows: loose.elbows + (d < 0.4 ? 3 : d < 0.75 ? 2 : 1),
  };
  if (!spec.drain) {
    // losses of the reference solution with start = 0
    lvl.pressure = { start: 0, min: -99 };
    const st = solveLevel(new World(lvl));
    if (!st) return null;
    const taps = st.net.stats().tapPressure.map((p) => p ?? 0);
    // the solver adds the required valve/meter losses; mirror that
    const extra = (lvl.require?.valves ? 0.05 : 0) + (lvl.require?.meter ? 0.1 : 0);
    const worst = Math.max(...taps.map((p) => -p)) + extra - (spec.pump ? 1.2 : 0);
    const min = +(1.0 + r() * 0.5).toFixed(1);
    const margin = Math.max(0.12, 0.7 - 0.6 * d);
    let start = +(min + worst + margin).toFixed(2);
    lvl.pressure = { start, min };
    if (spec.pump) {
      // make sure the level is NOT solvable without the pump
      for (let k = 0; k < 8; k++) {
        const noPump = { ...lvl, parts: { ...lvl.parts, pump: 0 } };
        if (!solveLevel(new World(noPump))) break;
        start = +(start - 0.15).toFixed(2);
        lvl.pressure = { start, min };
      }
    }
  } else {
    lvl.pressure = { start: 3, min: 0 };
  }
  const fin = verifyLevel(new World(lvl));
  if (!fin) return null;
  lvl.par = { length: fin.length, elbows: fin.elbows };
  if (spec.pump && solveLevel(new World({ ...lvl, parts: { ...lvl.parts, pump: 0 } }))) return null;
  return lvl;
}

function score(l: LevelDef) {
  return l.par!.elbows * 1.0 + l.par!.length * 0.45 + l.targets.length * 2 + l.obstacles.length * 0.5;
}

// ───────────────────────── campaign ─────────────────────────

const out: LevelDef[] = [];
for (const h of [...HANDMADE].sort((a, b) => a.id - b.id)) {
  const sol = verifyLevel(new World(h));
  if (!sol) throw new Error(`hand-made level ${h.id} unsolvable`);
  out.push({ ...h, par: { length: sol.length, elbows: sol.elbows, ...(h.conceal ? { exposed: sol.exposed } : {}) } });
  console.log(`✓ ${h.id} ${h.name} (hand-made) par ${sol.length} m / ${sol.elbows} co`);
}

const first = out.length + 1;
let nSupply = 0;
let nDrain = 0;
for (let id = first; id <= TOTAL; id++) {
  const d = (id - first) / (TOTAL - first);
  const drain = id % 5 === 0;
  const spec: Spec = {
    id,
    d,
    drain,
    targets: drain ? 1 : Math.min(4, 1 + Math.floor(d * 3.3 + 0.35)),
    valves: !drain && id >= 7,
    meter: !drain && id >= 12,
    pump: !drain && id >= 14 && (id % 3 !== 0 || id === TOTAL),
    obstacles: Math.round(2 + d * 7),
    nameIdx: drain ? nDrain++ : nSupply++,
  };
  const want = 13 + d * 32 + (drain ? -6 : 0);
  let best: LevelDef | null = null;
  let tried = 0;
  for (let seed = 1; seed < 400 && tried < 10; seed++) {
    const raw = build(spec, id * 1000 + seed);
    if (!raw) continue;
    const t = tune(raw, spec, rng(id * 77 + seed));
    if (!t) continue;
    tried++;
    if (!best || Math.abs(score(t) - want) < Math.abs(score(best) - want)) best = t;
  }
  if (!best) throw new Error(`could not generate level ${id}`);
  const conceal = CONCEAL[best.name];
  if (conceal) {
    // added after tuning so the layouts stay put; par is recomputed with buried routes preferred
    const c: LevelDef = { ...best, conceal, brief: best.brief + concealNote(conceal) };
    // prefer burying strongly; if that greedy route runs out of length/pressure, prefer it less
    const v = [2, 1, 0].map((k) => verifyLevel(new World(c), k)).find(Boolean);
    if (v) {
      c.par = { length: v.length, elbows: v.elbows, exposed: v.exposed };
      best = c;
    } else console.log(`  ! ${id}: no valid buried route, keeping it exposed`);
  }
  out.push(best);
  const st = [2, 1, 0].map((k) => verifyLevel(new World(best!), k)).find(Boolean)!.stats;
  console.log(
    `✓ ${id} ${best.name}${drain ? ' [drain]' : ''}: ${best.size.join('×')} m, ${best.targets.length} vòi, ${best.obstacles.length} vật cản, ` +
      `par ${best.par!.length} m/${best.par!.elbows} co${best.conceal ? `/lộ ${best.par!.exposed} m` : ''} (budget ${best.budget.length}/${best.budget.elbows}), ` +
      `P ${best.pressure.start}→min ${best.pressure.min} taps ${st.tapPressure.map((p) => p?.toFixed(2)).join(',')} ` +
      `parts ${JSON.stringify(best.parts)} score ${score(best).toFixed(1)}`,
  );
}
void PipeNet;
writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(`wrote ${out.length} levels`);
