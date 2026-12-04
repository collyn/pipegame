// Pure game logic: grid, collision, pipe network (branches with tees), pressure, solver.
// No three.js imports so it can run in Node (scripts/check-levels.ts).

export const GRID = 0.25; // metres per grid step
export const PIPE_R = 0.032; // pipe outer radius (m)
export const CLEAR = PIPE_R + 0.015; // clearance from obstacles
export const K_LEN = 0.06; // bar lost per metre of pipe
export const K_ELBOW = 0.1; // bar lost per elbow
export const K_TEE = 0.15; // bar lost through the side outlet of a tee
export const K_HEIGHT = 0.098; // bar per metre of rise
export const K_VALVE = 0.05; // bar lost through a valve
export const K_METER = 0.1; // bar lost through a water meter
export const PUMP_BOOST = 1.2; // bar added by a booster pump
export const DRAIN_RUN = 8; // drain: max horizontal cells (2 m) before the pipe must drop
/** Solver: extra cost of an exposed cell where it could have been buried, in half cells (2 = an exposed cell costs double). */
export const EXPOSED_COST = 2;

export type V3 = [number, number, number];
export interface Box {
  min: V3;
  max: V3;
}

export type ObstacleKind =
  | 'cabinet' | 'door' | 'window' | 'beam' | 'panel' | 'duct'
  | 'heater' | 'washer' | 'shelf' | 'hosebox' | 'column' | 'toilet' | 'mirror';

export interface Obstacle {
  kind: ObstacleKind;
  box: Box; // visual box (m)
  hit?: Box; // collision box, defaults to box
  wall?: 'N' | 'S' | 'E' | 'W';
}

export interface Port {
  cell: V3; // grid cell on the wall plane (or the cell above, for a vertical port)
  normal: V3; // unit axis vector pointing from `cell` into the room
}

/** Room surfaces a pipe may be buried in: chased walls, floor screed, the void above a false ceiling. */
export type Surface = 'N' | 'S' | 'W' | 'E' | 'floor' | 'ceil';
export const SURFACE_NAMES: Record<Surface, string> = { N: 'tường', S: 'tường', W: 'tường', E: 'tường', floor: 'sàn', ceil: 'trần' };

export type FixtureKind = 'sink' | 'tap' | 'washer' | 'shower' | 'stack';
export interface Target extends Port {
  fixture: FixtureKind;
  label?: string;
}

export type PartKind = 'valve' | 'meter' | 'pump';
export interface Part {
  cell: V3;
  kind: PartKind;
}
export const PART_NAMES: Record<PartKind | 'tee', string> = {
  tee: 'Chạc T',
  valve: 'Van khóa',
  meter: 'Đồng hồ nước',
  pump: 'Bơm tăng áp',
};

export interface LevelDef {
  id: number;
  name: string;
  brief: string;
  mode?: 'supply' | 'drain'; // default supply
  sandbox?: boolean;
  size: V3; // metres, multiples of GRID
  /** For drain levels the inlet is a sink's waste outlet: `facing` is the wall normal of that sink. */
  inlet: Port & { facing?: V3 };
  targets: Target[];
  obstacles: Obstacle[];
  lights: [number, number][]; // ceiling light (x, z) positions
  budget: { length: number; elbows: number };
  pressure: { start: number; min: number };
  /** inventory of placeable parts (tee defaults to targets-1+1) */
  parts?: Partial<Record<PartKind | 'tee', number>>;
  require?: { valves?: boolean; meter?: boolean };
  /** surfaces pipes may run inside (default: none — every pipe is exposed on brackets) */
  conceal?: Surface[];
  /** reference solution (filled by scripts/gen-levels.ts) */
  par?: { length: number; elbows: number; exposed?: number };
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const eq = (a: V3, b: V3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
export const key = (a: V3) => `${a[0]},${a[1]},${a[2]}`;
export const toWorld = (c: V3): V3 => scale(c, GRID);
export const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const isVertical = (d: V3) => d[1] !== 0;


export const DIRS: V3[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];
const UP: V3 = [0, 1, 0];

export function dirOf(a: V3, b: V3): V3 {
  const d = sub(b, a);
  return [Math.sign(d[0]), Math.sign(d[1]), Math.sign(d[2])];
}
const manhattan = (a: V3, b: V3) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

/** Box against a wall: ±half laterally, [out0,out1] away from the wall, [y0,y1] vertically. */
export function wallBox(p: V3, n: V3, half: number, out0: number, out1: number, y0: number, y1: number): Box {
  const min: V3 = [0, y0, 0];
  const max: V3 = [0, y1, 0];
  for (const i of [0, 2]) {
    if (n[i]) {
      const a = p[i] + n[i] * out0;
      const b = p[i] + n[i] * out1;
      min[i] = Math.min(a, b);
      max[i] = Math.max(a, b);
    } else {
      min[i] = p[i] - half;
      max[i] = p[i] + half;
    }
  }
  return { min, max };
}

/** Fixtures fed by a bracket-mounted bib tap: the pipe ends in the tap's hub one cell off the wall. */
export const BIB_TAPS: ReadonlySet<FixtureKind> = new Set(['tap', 'washer']);

/** Collision boxes of fixtures (sink basins, buckets, soil stacks, shower heads...). */
export function fixtureBoxes(level: LevelDef): Box[] {
  const out: Box[] = [];
  for (const t of level.targets) {
    const p = toWorld(t.cell);
    if (t.fixture === 'sink') out.push(wallBox(p, t.normal, 0.3, 0, 0.52, p[1] + 0.18, p[1] + 0.42));
    if (t.fixture === 'tap') out.push(wallBox(p, t.normal, 0.18, 0.12, 0.48, 0, 0.32));
    // the tap body sticks out of its hub, so no pipe can come straight in from the room side
    if (BIB_TAPS.has(t.fixture)) out.push(wallBox(p, t.normal, 0.05, 0.3, 0.42, p[1] - 0.15, p[1] + 0.1));
    if (t.fixture === 'shower') out.push(wallBox(p, t.normal, 0.12, 0, 0.42, p[1] + 0.12, p[1] + 1.25));
    if (t.fixture === 'stack') {
      // vertical soil stack, the port cell sits on its axis
      const r = 0.07;
      out.push({ min: [p[0] - r, 0, p[2] - r], max: [p[0] + r, level.size[1], p[2] + r] });
    }
  }
  if (level.mode === 'drain' && level.inlet.facing) {
    // the sink whose waste we are draining
    const f = level.inlet.facing;
    const p = toWorld(level.inlet.cell);
    const wall: V3 = [f[0] > 0 ? 0 : f[0] < 0 ? level.size[0] : p[0], p[1], f[2] > 0 ? 0 : f[2] < 0 ? level.size[2] : p[2]];
    out.push(wallBox(wall, f, 0.3, 0, 0.55, p[1] + 0.02, p[1] + 0.3));
  }
  return out;
}

export class World {
  readonly n: V3;
  readonly boxes: Box[];
  readonly inletCell: V3;
  readonly inletWall: V3;
  readonly targetCells: V3[];
  readonly drain: boolean;
  readonly conceal: ReadonlySet<Surface>;
  /** The main line starts with a fixed stub into the room (false when it may leave the inlet inside the wall). */
  readonly inletStub: boolean;

  constructor(readonly level: LevelDef) {
    this.n = scale(level.size, 1 / GRID).map(Math.round) as V3;
    this.boxes = [...level.obstacles.map((o) => o.hit ?? o.box), ...fixtureBoxes(level)];
    this.inletWall = level.inlet.cell;
    this.inletCell = add(level.inlet.cell, level.inlet.normal);
    this.targetCells = level.targets.map((t) => add(t.cell, t.normal));
    this.drain = level.mode === 'drain';
    this.conceal = new Set(level.conceal ?? []);
    const inSurf = this.surfacesOf(level.inlet.cell);
    this.inletStub = !inSurf.length || !inSurf.every((f) => this.conceal.has(f));
    this.wallTargets = level.targets.map((t) => {
      const f = this.surfacesOf(t.cell);
      return t.fixture !== 'stack' && f.length > 0 && f.every((x) => this.conceal.has(x));
    });
  }
  /** Per target: can the pipe reach its wall port from inside the wall? */
  readonly wallTargets: boolean[];

  /** Surfaces whose plane the cell lies on (empty for a room cell). */
  surfacesOf(c: V3): Surface[] {
    const n = this.n;
    const out: Surface[] = [];
    if (c[0] === 0) out.push('W');
    if (c[0] === n[0]) out.push('E');
    if (c[2] === 0) out.push('N');
    if (c[2] === n[2]) out.push('S');
    if (c[1] === 0) out.push('floor');
    if (c[1] === n[1]) out.push('ceil');
    return out;
  }
  /** Is the cell buried in a wall / the floor / the ceiling void? */
  concealed(c: V3) {
    return this.surfacesOf(c).length > 0;
  }

  targetAt(c: V3) {
    const i = this.targetCells.findIndex((t) => eq(t, c));
    if (i >= 0 || !this.conceal.size) return i;
    return this.level.targets.findIndex((t, k) => this.wallTargets[k] && eq(t.cell, c));
  }

  inBounds(c: V3) {
    const n = this.n;
    for (let i = 0; i < 3; i++) if (c[i] < 0 || c[i] > n[i]) return false;
    const surf = this.surfacesOf(c);
    if (!surf.length) return true;
    return surf.every((f) => this.conceal.has(f));
  }

  /** Pipes must run against a wall or the ceiling (there is something to fix the brackets to), or inside one. */
  supported(c: V3) {
    const n = this.n;
    return c[0] <= 1 || c[0] >= n[0] - 1 || c[2] <= 1 || c[2] >= n[2] - 1 || c[1] >= n[1] - 1 || c[1] === 0;
  }

  pointBlocked(p: V3) {
    for (const b of this.boxes) {
      if (
        p[0] > b.min[0] - CLEAR && p[0] < b.max[0] + CLEAR &&
        p[1] > b.min[1] - CLEAR && p[1] < b.max[1] + CLEAR &&
        p[2] > b.min[2] - CLEAR && p[2] < b.max[2] + CLEAR
      )
        return true;
    }
    return false;
  }

  /**
   * Nobody chases a wall just to come out at a fixture a hand's width away: an exposed pipe may not
   * dive into a surface within 2 cells (50 cm) of a fixture's wall port. It connects to the fixture
   * from the room side instead (bracket hub / stub into the wall).
   */
  private diveNearPort(a: V3, b: V3) {
    if (this.concealed(a) || !this.concealed(b)) return false;
    return this.level.targets.some((t, i) => this.wallTargets[i] && !eq(t.cell, b) && manhattan(t.cell, b) <= 2);
  }

  /** Is the one-cell move from a to b free of obstacles (ignores occupancy)? */
  stepFree(a: V3, b: V3) {
    if (!this.inBounds(b)) return false;
    if (this.targetAt(b) < 0 && !this.supported(b)) return false;
    if (this.conceal.size && this.diveNearPort(a, b)) return false;
    const wa = toWorld(a);
    const wb = toWorld(b);
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      if (this.pointBlocked([wa[0] + (wb[0] - wa[0]) * t, wa[1] + (wb[1] - wa[1]) * t, wa[2] + (wb[2] - wa[2]) * t]))
        return false;
    }
    return true;
  }
}

export function pressureFor(world: World, lengthM: number, elbows: number, tees: number, endCell: V3, extra = 0) {
  const { start } = world.level.pressure;
  const rise = (endCell[1] - world.inletCell[1]) * GRID;
  return start - K_LEN * lengthM - K_ELBOW * elbows - K_TEE * tees - K_HEIGHT * rise + extra;
}

export function partsAllowed(level: LevelDef, kind: PartKind | 'tee') {
  if (level.sandbox) return 99;
  const p = level.parts?.[kind];
  if (p !== undefined) return p;
  if (kind === 'tee') return level.mode === 'drain' ? 0 : Math.max(0, level.targets.length - 1 + (level.targets.length > 1 ? 1 : 0));
  return 0;
}

export interface Branch {
  /** Main branch: [inletWall, inletCell, ...]. Child branch: [teeCell, ...]. */
  pts: V3[];
  parent: number; // -1 for the main branch
  target: number; // index of the connected target, -1 if open
}

interface Upstream {
  len: number; // cells from the inlet
  elb: number;
  tees: number;
  valves: number;
  meters: number;
  pumps: number;
}
const extraOf = (u: Upstream) => u.pumps * PUMP_BOOST - u.valves * K_VALVE - u.meters * K_METER;

export interface Stats {
  length: number; // metres placed by the player (whole network)
  elbows: number;
  tees: number;
  pressure: number; // bar at the active end
  exposed: number; // metres of pipe left in the room (only scored where it could be buried)
  connected: boolean[]; // per target
  allConnected: boolean;
  openEnds: number;
  run: number; // drain: horizontal metres since the last drop at the active end
  tapPressure: (number | null)[]; // per target, when connected
}

/** The player's pipe network. */
export class PipeNet {
  branches: Branch[];
  parts: Part[] = [];
  active = 0;
  private history: { branches: Branch[]; parts: Part[]; active: number }[] = [];

  constructor(readonly world: World) {
    this.branches = [this.mainBranch()];
  }

  private mainBranch(): Branch {
    const w = this.world;
    return { pts: w.inletStub ? [w.inletWall, w.inletCell] : [w.inletWall], parent: -1, target: -1 };
  }
  /** Index of the first segment the player laid (the main line's fixed inlet stub is not counted). */
  private firstSeg(b: Branch) {
    return b.parent < 0 && this.world.inletStub ? 1 : 0;
  }

  private snapshot() {
    return {
      branches: this.branches.map((b) => ({ ...b, pts: b.pts.map((p) => [...p] as V3) })),
      parts: this.parts.map((p) => ({ ...p, cell: [...p.cell] as V3 })),
      active: this.active,
    };
  }
  private save() {
    this.history.push(this.snapshot());
    if (this.history.length > 200) this.history.shift();
  }

  get branch() {
    return this.branches[this.active];
  }
  endOf(b: Branch): V3 {
    return b.pts[b.pts.length - 1];
  }
  get end(): V3 {
    return this.endOf(this.branch);
  }
  /** Last direction of a branch, or null for an empty child branch. */
  lastDirOf(b: Branch): V3 | null {
    if (b.pts.length < 2) return null;
    return dirOf(b.pts[b.pts.length - 2], this.endOf(b));
  }
  get lastDir() {
    return this.lastDirOf(this.branch);
  }
  get canBranch() {
    return !this.world.drain && this.partsLeft('tee') > 0;
  }
  partsUsed(kind: PartKind | 'tee') {
    return kind === 'tee' ? this.branches.length - 1 : this.parts.filter((p) => p.kind === kind).length;
  }
  partsLeft(kind: PartKind | 'tee') {
    return partsAllowed(this.world.level, kind) - this.partsUsed(kind);
  }

  /** All cells covered by the network (plus target wall cells). */
  occupied(): Set<string> {
    const s = new Set<string>();
    for (const b of this.branches) {
      for (let i = 0; i < b.pts.length - 1; i++) {
        const d = dirOf(b.pts[i], b.pts[i + 1]);
        let c = b.pts[i];
        s.add(key(c));
        while (!eq(c, b.pts[i + 1])) {
          c = add(c, d);
          s.add(key(c));
        }
      }
      s.add(key(this.endOf(b)));
    }
    for (const t of this.world.level.targets) s.add(key(t.cell));
    return s;
  }

  private lenOf(b: Branch) {
    let n = 0;
    for (let i = this.firstSeg(b); i < b.pts.length - 1; i++) n += manhattan(b.pts[i], b.pts[i + 1]);
    return n;
  }
  /** Cells of a branch left exposed in the room (each step counts where it lands). */
  private exposedOf(b: Branch) {
    let n = 0;
    for (let i = this.firstSeg(b); i < b.pts.length - 1; i++) {
      const d = dirOf(b.pts[i], b.pts[i + 1]);
      for (let c = b.pts[i]; !eq(c, b.pts[i + 1]); ) {
        c = add(c, d);
        if (!this.world.concealed(c)) n++;
      }
    }
    return n;
  }
  totalExposed() {
    return this.branches.reduce((s, b) => s + this.exposedOf(b), 0);
  }
  private turnAt(b: Branch, i: number) {
    // is pts[i] an elbow? (needs a previous segment; the tee start of a child is not an elbow)
    if (i <= 0 || i >= b.pts.length - 1) return false;
    return !eq(dirOf(b.pts[i - 1], b.pts[i]), dirOf(b.pts[i], b.pts[i + 1]));
  }
  private endElbow(b: Branch) {
    if (b.target < 0) return 0;
    const t = this.world.level.targets[b.target];
    const ld = this.lastDirOf(b);
    return ld && !eq(ld, neg(t.normal)) ? 1 : 0;
  }
  private elbowsOf(b: Branch) {
    let e = 0;
    for (let i = 1; i < b.pts.length - 1; i++) if (this.turnAt(b, i)) e++;
    return e + this.endElbow(b);
  }

  totalLength() {
    return this.branches.reduce((s, b) => s + this.lenOf(b), 0);
  }
  totalElbows() {
    return this.branches.reduce((s, b) => s + this.elbowsOf(b), 0);
  }

  /** Length / elbows / tees from the inlet to cell c lying on branch bi. */
  upstream(bi: number, c: V3): Upstream {
    const b = this.branches[bi];
    let len = 0;
    let elb = 0;
    const cnt = { valve: 0, meter: 0, pump: 0 };
    const countParts = (a: V3, z: V3, inclEnd: boolean) => {
      for (const p of this.parts) if (onSegment(p.cell, a, z) && (inclEnd || !eq(p.cell, z))) cnt[p.kind]++;
    };
    const from = this.firstSeg(b);
    for (let i = 0; i < b.pts.length - 1; i++) {
      const a = b.pts[i];
      const z = b.pts[i + 1];
      if (i > 0 && this.turnAt(b, i)) elb++;
      if (onSegment(c, a, z)) {
        if (i >= from) len += manhattan(a, c);
        countParts(a, c, false);
        break;
      }
      if (i >= from) len += manhattan(a, z);
      countParts(a, z, true);
    }
    if (eq(c, this.endOf(b))) elb += this.endElbow(b);
    const own: Upstream = { len, elb, tees: 0, valves: cnt.valve, meters: cnt.meter, pumps: cnt.pump };
    if (b.parent < 0) return own;
    const up = this.upstream(b.parent, b.pts[0]);
    return {
      len: up.len + len,
      elb: up.elb + elb,
      tees: up.tees + 1,
      valves: up.valves + own.valves,
      meters: up.meters + own.meters,
      pumps: up.pumps + own.pumps,
    };
  }

  pressureAt(bi: number, c: V3) {
    const u = this.upstream(bi, c);
    return pressureFor(this.world, u.len * GRID, u.elb, u.tees, c, extraOf(u));
  }

  /** Cells strictly inside straight runs (where tees and inline parts can go). */
  straightCells(): { cell: V3; branch: number; run: V3 }[] {
    const out: { cell: V3; branch: number; run: V3 }[] = [];
    this.branches.forEach((b, bi) => {
      for (let i = 0; i < b.pts.length - 1; i++) {
        if (i < this.firstSeg(b)) continue; // inlet stub
        const d = dirOf(b.pts[i], b.pts[i + 1]);
        let c = add(b.pts[i], d);
        while (!eq(c, b.pts[i + 1])) {
          out.push({ cell: c, branch: bi, run: d });
          c = add(c, d);
        }
      }
    });
    return out;
  }
  private teeCells() {
    return new Set(this.branches.filter((b) => b.parent >= 0).map((b) => key(b.pts[0])));
  }
  partAt(c: V3) {
    return this.parts.find((p) => eq(p.cell, c));
  }
  isTeeAt(c: V3) {
    return this.teeCells().has(key(c));
  }
  /** Free straight cells: no tee, no part. */
  freeCells() {
    const tees = this.teeCells();
    return this.straightCells().filter((s) => !tees.has(key(s.cell)) && !this.partAt(s.cell));
  }
  addPart(cell: V3, kind: PartKind) {
    if (this.partsLeft(kind) <= 0) return false;
    if (!this.freeCells().some((s) => eq(s.cell, cell))) return false;
    this.save();
    this.parts.push({ cell, kind });
    return true;
  }
  removePart(cell: V3) {
    const i = this.parts.findIndex((p) => eq(p.cell, cell));
    if (i < 0) return false;
    this.save();
    this.parts.splice(i, 1);
    return true;
  }

  /** Problems that prevent opening the water (empty = ok). */
  problems(): string[] {
    const out: string[] = [];
    const st = this.stats();
    const lvl = this.world.level;
    const missing = st.connected.filter((c) => !c).length;
    if (missing) out.push(`Còn ${missing} ${lvl.mode === 'drain' ? 'điểm thoát' : 'vòi'} chưa được nối.`);
    if (st.openEnds) out.push(`Còn ${st.openEnds} đầu ống hở — nước sẽ rò ra sàn!`);
    if (st.elbows > lvl.budget.elbows) out.push(`Quá số co nối cho phép (${st.elbows}/${lvl.budget.elbows}).`);
    if (lvl.require?.valves) {
      this.branches.forEach((b) => {
        if (b.target < 0) return;
        const has = this.parts.some((p) => p.kind === 'valve' && b.pts.some((_, i) => i < b.pts.length - 1 && onSegment(p.cell, b.pts[i], b.pts[i + 1])));
        if (!has) out.push(`Nhánh tới "${lvl.targets[b.target].label ?? 'vòi'}" chưa có van khóa riêng.`);
      });
    }
    if (lvl.require?.meter) {
      const meters = this.parts.filter((p) => p.kind === 'meter' && this.branchOf(p.cell) === 0);
      const tees = this.branches.filter((b) => b.parent === 0).map((b) => this.upstream(0, b.pts[0]).len);
      const ok = meters.some((m) => tees.every((t) => this.upstream(0, m.cell).len < t));
      if (!ok) out.push('Cần lắp đồng hồ nước trên đường ống chính, trước mọi chạc T.');
    }
    return out;
  }

  branchOf(c: V3) {
    return this.branches.findIndex((b) => b.pts.some((_, i) => i < b.pts.length - 1 && onSegment(c, b.pts[i], b.pts[i + 1])));
  }

  /** Horizontal cells since the last downward segment (drain rule). */
  runOf(b: Branch) {
    let run = 0;
    for (let i = b.pts.length - 1; i > 0; i--) {
      const d = dirOf(b.pts[i - 1], b.pts[i]);
      if (isVertical(d)) break;
      run += manhattan(b.pts[i - 1], b.pts[i]);
    }
    return run;
  }

  stats(): Stats {
    const connected = this.world.level.targets.map((_, i) => this.branches.some((b) => b.target === i));
    const tapPressure = this.world.level.targets.map((_, i) => {
      const bi = this.branches.findIndex((b) => b.target === i);
      return bi < 0 ? null : this.pressureAt(bi, this.endOf(this.branches[bi]));
    });
    return {
      length: this.totalLength() * GRID,
      elbows: this.totalElbows(),
      exposed: this.totalExposed() * GRID,
      tees: this.branches.length - 1,
      pressure: this.pressureAt(this.active, this.end),
      connected,
      allConnected: connected.every(Boolean),
      openEnds: this.branches.filter((b) => b.target < 0 && (b.parent < 0 || b.pts.length > 1)).length,
      run: this.runOf(this.branch) * GRID,
      tapPressure,
    };
  }

  /** Directions in which the active branch may grow. */
  allowedDirs(): V3[] {
    const b = this.branch;
    if (b.target >= 0) return [];
    const ld = this.lastDirOf(b);
    let cands: V3[];
    if (!ld && b.parent < 0) {
      cands = DIRS; // main line leaving the inlet inside the wall
    } else if (!ld) {
      const run = this.runDirAt(b.parent, b.pts[0]);
      cands = DIRS.filter((d) => run && dot(d, run) === 0);
    } else {
      const turnsLeft = this.world.level.budget.elbows - this.totalElbows();
      cands = DIRS.filter((d) => !eq(d, neg(ld)) && (eq(d, ld) || turnsLeft > 0));
    }
    if (this.world.drain) cands = cands.filter((d) => !eq(d, UP));
    return cands.filter((d) => this.maxSteps(d) > 0);
  }

  /** Direction of the straight run of branch bi passing through c (c must be strictly inside a segment). */
  runDirAt(bi: number, c: V3): V3 | null {
    const b = this.branches[bi];
    if (!b) return null;
    for (let i = 0; i < b.pts.length - 1; i++) {
      if (onSegment(c, b.pts[i], b.pts[i + 1]) && !eq(c, b.pts[i]) && !eq(c, b.pts[i + 1])) return dirOf(b.pts[i], b.pts[i + 1]);
    }
    return null;
  }

  /** How far the active branch can grow in direction d. */
  maxSteps(d: V3): number {
    const b = this.branch;
    if (this.world.drain && eq(d, UP)) return 0;
    const occ = this.occupied();
    let budgetCells = Math.floor(this.world.level.budget.length / GRID + 1e-6) - this.totalLength();
    if (this.world.drain && !isVertical(d)) budgetCells = Math.min(budgetCells, DRAIN_RUN - this.runOf(b));
    let c = this.endOf(b);
    let k = 0;
    while (k < budgetCells) {
      const nx = add(c, d);
      const ti = this.world.targetAt(nx);
      const free = ti >= 0 ? !this.branches.some((o) => o.target === ti) : !occ.has(key(nx));
      if (!free || !this.world.stepFree(c, nx)) break;
      k++;
      c = nx;
      if (ti >= 0) break;
    }
    return k;
  }

  extend(d: V3, steps: number) {
    steps = Math.min(steps, this.maxSteps(d));
    if (steps <= 0) return false;
    this.save();
    const b = this.branch;
    const nEnd = add(this.endOf(b), scale(d, steps));
    const ld = this.lastDirOf(b);
    const canMerge = ld && eq(d, ld) && b.pts.length > this.firstSeg(b) + 1;
    if (canMerge) b.pts[b.pts.length - 1] = nEnd;
    else b.pts.push(nEnd);
    const ti = this.world.targetAt(nEnd);
    if (ti >= 0) {
      b.target = ti;
      // jump to another open end, if any
      const open = this.branches.findIndex((o) => o.target < 0 && o.pts.length > 1);
      if (open >= 0) this.active = open;
    }
    return true;
  }

  /** Cells where a tee can be inserted. */
  teeCandidates() {
    return this.canBranch ? this.freeCells() : [];
  }

  startBranch(cell: V3) {
    const cand = this.teeCandidates().find((t) => eq(t.cell, cell));
    if (!cand) return false;
    this.save();
    this.dropEmpty();
    const parent = this.branches.findIndex((b) => b.pts.some((_, i) => i < b.pts.length - 1 && onSegment(cell, b.pts[i], b.pts[i + 1])));
    this.branches.push({ pts: [cell], parent: parent >= 0 ? parent : cand.branch, target: -1 });
    this.active = this.branches.length - 1;
    return true;
  }

  /** Make the branch whose open end is at `cell` active. */
  selectEnd(cell: V3) {
    const i = this.branches.findIndex((b) => b.target < 0 && eq(this.endOf(b), cell));
    if (i < 0 || i === this.active) return false;
    this.dropEmpty();
    this.active = this.branches.findIndex((b) => b.target < 0 && eq(this.endOf(b), cell));
    return true;
  }

  /** Remove child branches that have no pipe yet (except none). */
  private dropEmpty() {
    const keep = this.branches.map((b) => b.parent < 0 || b.pts.length > 1);
    if (keep.every(Boolean)) return;
    const remap: number[] = [];
    let k = 0;
    keep.forEach((ok, i) => (remap[i] = ok ? k++ : -1));
    this.branches = this.branches.filter((_, i) => keep[i]).map((b) => ({ ...b, parent: b.parent < 0 ? -1 : remap[b.parent] }));
    this.active = Math.max(0, remap[this.active] ?? 0);
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return false;
    this.branches = prev.branches;
    this.parts = prev.parts;
    this.active = prev.active;
    return true;
  }

  reset() {
    this.history = [];
    this.branches = [this.mainBranch()];
    this.parts = [];
    this.active = 0;
  }

  /** Apply a solver result (dev/hint). */
  apply(sol: Solution) {
    this.save();
    if (sol.parent === null) {
      const b = this.branch;
      b.pts.push(...sol.pts.slice(1));
      b.target = sol.target;
    } else {
      this.dropEmpty();
      this.branches.push({ pts: sol.pts, parent: sol.parent, target: sol.target });
    }
    const open = this.branches.findIndex((o) => o.target < 0 && (o.pts.length > 1 || o.parent >= 0));
    this.active = open >= 0 ? open : this.branches.length - 1;
  }
}

function onSegment(c: V3, a: V3, b: V3) {
  for (let i = 0; i < 3; i++) {
    if (a[i] === b[i]) {
      if (c[i] !== a[i]) return false;
    } else if (c[i] < Math.min(a[i], b[i]) || c[i] > Math.max(a[i], b[i])) return false;
  }
  return true;
}

export interface Solution {
  pts: V3[]; // corner cells from the start (end of active branch, or the tee cell) to the target
  parent: number | null; // null = continues the active branch, else a new branch off `parent`
  target: number;
  length: number; // metres added
  elbows: number; // elbows added (incl. the elbow into the tap)
  pressure: number;
}

interface Source {
  cell: V3;
  dir: number; // index into DIRS of the direction the pipe is travelling
  up: Upstream; // upstream stats at the source
  parent: number | null;
  firstStep: boolean; // tee sources must make their first step in `dir`
}

/**
 * Shortest valid route from the active end (or, if it is closed/empty, from any tee position)
 * to any unconnected target, respecting length/elbow budgets, pressure and drain rules.
 * Dijkstra over (cell, direction, elbowsUsed, drainRun); cost = total network length, plus
 * EXPOSED_COST per exposed cell in levels where pipes could be buried.
 */
export function solve(net: PipeNet, fromTees = false, exposedCost = EXPOSED_COST): Solution | null {
  const w = net.world;
  const lvl = w.level;
  const occ = net.occupied();
  const baseLen = net.totalLength();
  const baseElb = net.totalElbows();
  const maxE = lvl.budget.elbows;
  const maxLen = Math.floor(lvl.budget.length / GRID + 1e-6);
  const open = lvl.targets.map((_, i) => !net.branches.some((b) => b.target === i));
  if (!open.some(Boolean)) return null;

  const sources: Source[] = [];
  const b = net.branch;
  const ld = net.lastDirOf(b);
  if (!fromTees && b.target < 0 && ld) {
    sources.push({ cell: net.end, dir: DIRS.findIndex((d) => eq(d, ld)), up: net.upstream(net.active, net.end), parent: null, firstStep: false });
  } else if (!fromTees && b.target < 0 && !ld && b.parent < 0) {
    const up = net.upstream(0, b.pts[0]);
    DIRS.forEach((_, di) => sources.push({ cell: b.pts[0], dir: di, up, parent: null, firstStep: true }));
  } else if (!fromTees && b.target < 0 && !ld) {
    const run = net.runDirAt(b.parent, b.pts[0]);
    const up = net.upstream(b.parent, b.pts[0]);
    DIRS.forEach((d, di) => {
      if (run && dot(d, run) === 0) sources.push({ cell: b.pts[0], dir: di, up: { ...up, tees: up.tees + 1 }, parent: b.parent, firstStep: true });
    });
  } else {
    // keep room on the main line, before any tee, for the parts that must sit there (meter, pump)
    const reserve =
      (lvl.require?.meter && !net.parts.some((p) => p.kind === 'meter') ? 1 : 0) +
      (net.partsLeft('pump') > 0 && !net.parts.some((p) => p.kind === 'pump') ? 1 : 0);
    const mainLens = net.straightCells().filter((x) => x.branch === 0).map((x) => net.upstream(0, x.cell).len);
    const mainTees = net.branches.filter((b) => b.parent === 0).map((b) => net.upstream(0, b.pts[0]).len);
    const firstTee = mainTees.length ? Math.min(...mainTees) : Infinity;
    const roomBefore = (L: number) => mainLens.filter((l) => l < L).length >= reserve;
    for (const t of net.teeCandidates()) {
      if (reserve > 0) {
        if (t.branch === 0 && !roomBefore(net.upstream(0, t.cell).len)) continue;
        if (t.branch !== 0 && !roomBefore(firstTee)) continue;
      }
      const up = net.upstream(t.branch, t.cell);
      DIRS.forEach((d, di) => {
        if (dot(d, t.run) === 0) sources.push({ cell: t.cell, dir: di, up: { ...up, tees: up.tees + 1 }, parent: t.branch, firstStep: true });
      });
    }
  }
  if (!sources.length) return null;
  // parts the player is expected to add along the way
  const pumpsLeft = net.partsLeft('pump');
  const assumedExtra = (u: Upstream) =>
    extraOf(u) +
    (u.pumps === 0 && pumpsLeft > 0 ? PUMP_BOOST : 0) -
    (lvl.require?.meter && u.meters === 0 ? K_METER : 0) -
    (lvl.require?.valves ? K_VALVE : 0);

  const [nx, ny, nz] = w.n;
  const nE = maxE + 1;
  const R = w.drain ? DRAIN_RUN + 1 : 1;
  const cellsN = (nx + 1) * (ny + 1) * (nz + 1);
  const size = cellsN * 6 * nE * R;
  const idx = (c: V3, d: number, e: number, r: number) =>
    (((((c[0] * (ny + 1) + c[1]) * (nz + 1) + c[2]) * 6 + d) * nE + e) * R) + r;
  const decode = (s: number): [V3, number, number, number] => {
    const r = s % R;
    s = (s - r) / R;
    const e = s % nE;
    s = (s - e) / nE;
    const d = s % 6;
    s = (s - d) / 6;
    const z = s % (nz + 1);
    s = (s - z) / (nz + 1);
    const y = s % (ny + 1);
    const x = (s - y) / (ny + 1);
    return [[x, y, z], d, e, r];
  };
  const dist = new Int32Array(size).fill(1 << 30);
  const lenAt = new Int32Array(size); // network length (cells) along the best path to each state
  // cost in half cells: 2 per cell, plus exposedCost where the cell is left in the room of a finished level
  const stepCost = (c: V3) => 2 + (w.conceal.size && !w.concealed(c) ? exposedCost : 0);
  const prev = new Int32Array(size).fill(-1);
  const src = new Int16Array(size).fill(-1);
  const heap = new MinHeap();

  const initRun = w.drain ? net.runOf(b) : 0;
  sources.forEach((s, si) => {
    if (s.firstStep) {
      const nc = add(s.cell, DIRS[s.dir]);
      if (occ.has(key(nc)) && w.targetAt(nc) < 0) return;
      if (!w.stepFree(s.cell, nc) || baseLen + 1 > maxLen) return;
      if (w.drain && DIRS[s.dir][1] > 0) return;
      const st = idx(nc, s.dir, baseElb, 0);
      const c1 = 2 * baseLen + stepCost(nc);
      if (c1 < dist[st]) {
        dist[st] = c1;
        lenAt[st] = baseLen + 1;
        src[st] = si;
        heap.push(c1, st);
      }
    } else {
      const st = idx(s.cell, s.dir, Math.min(baseElb, maxE), Math.min(initRun, R - 1));
      dist[st] = 2 * baseLen;
      lenAt[st] = baseLen;
      src[st] = si;
      heap.push(2 * baseLen, st);
    }
  });

  let best: { s: number; cost: number; len: number; elb: number; p: number; t: number } | null = null;
  while (heap.size) {
    const [cost, s] = heap.pop();
    if (cost > dist[s]) continue;
    const [c, di, e, r] = decode(s);
    const ti = w.targetAt(c);
    if (ti >= 0) {
      if (!open[ti]) continue;
      const into = neg(lvl.targets[ti].normal);
      const elb = e + (eq(DIRS[di], into) ? 0 : 1);
      if (elb > maxE) continue;
      const so = sources[src[s]];
      const newLen = lenAt[s] - baseLen;
      const newElb = elb - baseElb;
      const p = pressureFor(w, (so.up.len + newLen) * GRID, so.up.elb + newElb, so.up.tees, c, assumedExtra(so.up));
      if (!w.drain && p < lvl.pressure.min) continue;
      if (!best || cost < best.cost || (cost === best.cost && elb < best.elb)) best = { s, cost, len: lenAt[s], elb, p, t: ti };
      continue;
    }
    if (best && cost > best.cost) break;
    for (let nd = 0; nd < 6; nd++) {
      const D = DIRS[nd];
      if (eq(D, neg(DIRS[di]))) continue;
      if (w.drain && D[1] > 0) continue;
      const ne = e + (nd === di ? 0 : 1);
      if (ne > maxE) continue;
      const nr = isVertical(D) ? 0 : r + 1;
      if (nr >= R && w.drain) continue;
      if (lenAt[s] + 1 > maxLen) continue;
      const nc = add(c, D);
      if (occ.has(key(nc)) && w.targetAt(nc) < 0) continue;
      if (!w.stepFree(c, nc)) continue;
      const ns = idx(nc, nd, ne, w.drain ? nr : 0);
      const nCost = cost + stepCost(nc);
      if (nCost < dist[ns]) {
        dist[ns] = nCost;
        lenAt[ns] = lenAt[s] + 1;
        prev[ns] = s;
        src[ns] = src[s];
        heap.push(nCost, ns);
      }
    }
  }
  if (!best) return null;
  const so = sources[src[best.s]];
  const cells: V3[] = [];
  for (let s = best.s; s !== -1; s = prev[s]) cells.push(decode(s)[0]);
  if (so.firstStep) cells.push(so.cell);
  cells.reverse();
  const pts: V3[] = [cells[0]];
  for (let i = 1; i < cells.length - 1; i++) {
    if (!eq(dirOf(cells[i - 1], cells[i]), dirOf(cells[i], cells[i + 1]))) pts.push(cells[i]);
  }
  if (cells.length > 1) pts.push(cells[cells.length - 1]);
  return {
    pts,
    parent: so.parent,
    target: best.t,
    length: (best.len - baseLen) * GRID,
    elbows: best.elb - baseElb,
    pressure: best.p,
  };
}

/** Greedy full solution of a level (used for par / star rating and level checks). */
export function solveLevel(world: World, exposedCost = EXPOSED_COST): { length: number; elbows: number; exposed: number; net: PipeNet } | null {
  const net = new PipeNet(world);
  for (let i = 0; i < world.level.targets.length; i++) {
    const sol = solve(net, i > 0, exposedCost);
    if (!sol) return null;
    net.apply(sol);
  }
  return { length: net.totalLength() * GRID, elbows: net.totalElbows(), exposed: net.totalExposed() * GRID, net };
}

class MinHeap {
  private c: number[] = [];
  private s: number[] = [];
  get size() {
    return this.c.length;
  }
  push(cost: number, state: number) {
    const c = this.c;
    const s = this.s;
    c.push(cost);
    s.push(state);
    let i = c.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= c[i]) break;
      [c[p], c[i]] = [c[i], c[p]];
      [s[p], s[i]] = [s[i], s[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const c = this.c;
    const s = this.s;
    const top: [number, number] = [c[0], s[0]];
    const lc = c.pop()!;
    const ls = s.pop()!;
    if (c.length) {
      c[0] = lc;
      s[0] = ls;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < c.length && c[l] < c[m]) m = l;
        if (r < c.length && c[r] < c[m]) m = r;
        if (m === i) break;
        [c[m], c[i]] = [c[i], c[m]];
        [s[m], s[i]] = [s[i], s[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Place the required parts on a finished network the "obvious" way (pump & meter first on the main line, a valve near each tap). */
export function autoParts(net: PipeNet) {
  const lvl = net.world.level;
  const firstMain = () =>
    net
      .freeCells()
      .filter((c) => c.branch === 0)
      .sort((a, b) => net.upstream(0, a.cell).len - net.upstream(0, b.cell).len)[0];
  if (partsAllowed(lvl, 'pump') > 0) {
    const c = firstMain();
    if (c) net.addPart(c.cell, 'pump');
  }
  if (lvl.require?.meter) {
    const c = firstMain();
    if (c) net.addPart(c.cell, 'meter');
  }
  if (lvl.require?.valves)
    net.branches.forEach((b, i) => {
      if (b.target < 0) return;
      const c = net.freeCells().filter((x) => x.branch === i);
      if (c.length) net.addPart(c[c.length - 1].cell, 'valve');
    });
}

/** Full verification: solved, parts placed, no problems, every tap has enough pressure. */
export function verifyLevel(world: World, exposedCost = EXPOSED_COST) {
  const sol = solveLevel(world, exposedCost);
  if (!sol) return null;
  autoParts(sol.net);
  const st = sol.net.stats();
  const lvl = world.level;
  const ok =
    sol.net.problems().length === 0 &&
    (lvl.mode === 'drain' || st.tapPressure.every((p) => p !== null && p >= lvl.pressure.min - 1e-9));
  return ok ? { ...sol, stats: st } : null;
}
