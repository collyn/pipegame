import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/800.css';
import './style.css';
import { btn, icon } from './icons';
import { isMuted, sfx, toggleMute } from './audio';
import { LEVELS, SANDBOX } from './campaign';
import {
  BIB_TAPS, GRID, PART_NAMES, PIPE_R, PipeNet, World, autoParts, dirOf, eq, partsAllowed, solve,
  type LevelDef, type PartKind, type Surface, type V3,
} from './logic';
import { FINISHES, M, setPipeFinish, type PipeFinish } from './materials';
import { buildPart, buildPipe, buildTee, disposeDeep, disposeGroup } from './pipeMesh';
import { bibSpout, buildRoom, type FixtureFx, type RoomBuild } from './room';
import { loadSurfaces } from './textures';
import { WaterFill, WaterStream } from './water';

// ───────────────────────── renderer / scene ─────────────────────────

RectAreaLightUniformsLib.init();
/** Touch-first / small-screen device: bigger hit targets, lighter post-processing. */
const TOUCH = matchMedia('(pointer: coarse)').matches;
const LOW = TOUCH || Math.min(window.innerWidth, window.innerHeight) < 600;
document.documentElement.classList.toggle('touch', TOUCH);
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
/** Render resolution cap; on phones it adapts to the measured frame rate (see `adaptResolution`). */
const MAX_DPR = Math.min(window.devicePixelRatio, 2);
let dpr = MAX_DPR;
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d10);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3530, 0.35));

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 200);

const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: LOW ? 2 : 4 }),
);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1, scale: 1.2 });
gtao.blendIntensity = 0.9;
// GTAO is the most expensive pass: skip it on phones/tablets.
if (!LOW) composer.addPass(gtao);
composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.4, 0.5, 2.2));
composer.addPass(new OutputPass());
// The supplied render target is in CSS pixels: size every pass for the device pixel ratio.
composer.setPixelRatio(dpr);
composer.setSize(window.innerWidth, window.innerHeight);

// ───────────────────────── HUD ─────────────────────────

app.insertAdjacentHTML(
  'beforeend',
  `
  <div id="loading">Đang tải vật liệu…</div>
  <div id="hud-top">
  <div class="panel" id="info">
    <div class="brand"><i class="brand-pipe"></i>PIPE<span>MASTER</span><button id="info-toggle" aria-label="Thu gọn">${icon('next')}</button></div>
    <h1 id="lvl-name"></h1>
    <p id="lvl-brief"></p>
    <p class="rule" id="lvl-rule"></p>
    <details id="help" open><summary>${icon('help')}Cách chơi</summary>
      <ul>
        ${TOUCH ? `
        <li>Kéo <b>mũi tên</b> ở đầu ống để kéo dài (chạm = +0,25 m)</li>
        <li>Chạm <b>vào ống</b>: lắp chạc T, van, đồng hồ, bơm</li>
        <li>Chạm <b>đầu ống hở</b> để chuyển nhánh</li>
        <li>1 ngón xoay · 2 ngón thu phóng / di chuyển</li>` : `
        <li>Kéo <b>mũi tên</b> ở đầu ống để kéo dài (nhấp = +0,25 m)</li>
        <li>Nhấp <b>vào ống</b>: lắp chạc T, van, đồng hồ, bơm</li>
        <li>Nhấp <b>đầu ống hở</b> để chuyển nhánh</li>
        <li>Chuột trái xoay · phải di chuyển · cuộn thu phóng</li>
        <li>Ctrl+Z hoàn tác · H gợi ý · M chọn màn · Space mở nước</li>`}
      </ul>
    </details>
  </div>
  <div class="panel" id="stats">
    <div class="stat"><label>Ống đã dùng</label><div class="bar"><i id="len-bar"></i></div><b id="len-val"></b></div>
    <div class="stat"><label>Co nối</label><div class="pips" id="elb-pips"></div><b id="elb-val"></b></div>
    <div class="stat" id="p-row"><label id="p-label">Áp lực đầu ống</label><div class="bar"><i id="p-bar"></i><em id="p-min"></em></div><b id="p-val"></b></div>
    <div id="taps"></div>
    <div id="parts"></div>
    <div id="reqs"></div>
  </div>
  </div>
  <div id="toolbar">
    <button id="btn-menu" class="gbtn sq" title="Chọn màn (M)">${btn('menu')}</button><i class="sep"></i>
    <button id="btn-undo" class="gbtn" title="Ctrl+Z">${btn('undo', 'Hoàn tác')}</button>
    <button id="btn-reset" class="gbtn" title="R">${btn('reset', 'Làm lại')}</button>
    <button id="btn-hint" class="gbtn amber" title="H">${btn('hint', 'Gợi ý')}</button>
    <span id="sandbox-tools"><label class="gsel"><select id="finish"></select></label><button id="btn-photo" class="gbtn sq" title="Chụp ảnh">${btn('camera')}</button></span>
    <i class="sep"></i><button id="btn-water" class="gbtn primary big" title="Space"></button>
    <button id="btn-mute" class="gbtn sq" title="Âm thanh"></button>
  </div>
  <div id="drag-label"></div>
  <div id="toast"></div>
  <div id="partmenu" class="hidden"></div>
  <div id="modal" class="hidden"><div class="card"><h2 id="m-title"></h2><div id="m-stars"></div><p id="m-body"></p><div class="row"><button id="m-retry" class="gbtn">${btn('reset', 'Chơi lại')}</button><button id="m-next" class="gbtn primary">${btn('next', 'Màn tiếp')}</button></div></div></div>
  <div id="menu" class="hidden"><div class="card wide"><h2>${icon('menu')}Chọn màn chơi</h2><div id="menu-grid"></div><div class="row"><button id="menu-sandbox" class="gbtn amber">${btn('wrench', 'Xưởng tự do')}</button><button id="menu-close" class="gbtn">${btn('close', 'Đóng')}</button></div></div></div>
`,
);
const $ = (id: string) => document.getElementById(id)!;

let toastTimer = 0;
function toast(msg: string, kind: 'info' | 'warn' | 'good' = 'info') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ''), 3200);
  if (kind === 'warn') sfx.error();
}

// ───────────────────────── game state ─────────────────────────

interface Flow {
  fill: WaterFill;
  start: number;
  bi: number;
  done: boolean;
}
interface Game {
  levelIndex: number; // -1 = sandbox
  level: LevelDef;
  world: World;
  net: PipeNet;
  room: RoomBuild;
  root: THREE.Group;
  pipe: THREE.Group;
  hint: THREE.Object3D | null;
  state: 'build' | 'filling' | 'done';
  flows: Flow[];
  streams: { stream: WaterStream; fx: FixtureFx; weak: boolean; t: number }[];
  T: number;
  doneT: number;
  weakTaps: number[];
}

let game: Game;
/** Saved progress: level id → best star count. Tolerates missing or corrupted storage. */
function loadProgress(): Record<number, number> {
  try {
    const v = JSON.parse(localStorage.getItem('pipemaster.stars') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
const progress = loadProgress();
const unlockAll = new URLSearchParams(location.search).has('all');
const savedFinish = localStorage.getItem('pipemaster.finish');
let finish: PipeFinish = savedFinish && savedFinish in FINISHES ? (savedFinish as PipeFinish) : 'pvc';

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = 1.45;
controls.minDistance = 1.0;
controls.maxDistance = 30;
controls.screenSpacePanning = true;

const v3 = (c: V3) => new THREE.Vector3(c[0] * GRID, c[1] * GRID, c[2] * GRID);
const vec = (d: V3) => new THREE.Vector3(...d);

const isUnlocked = (i: number) => unlockAll || i === 0 || (progress[LEVELS[i - 1].id] ?? 0) > 0;

/** Place the camera as close as possible while the room still fits on screen. */
function fitCamera(level: LevelDef) {
  const [W, H, D] = level.size;
  const center = new THREE.Vector3(W / 2, H * 0.28, D / 2);
  const portrait = camera.aspect < 0.9;
  // On a tall screen look along the room's long axis so it fills the height.
  const dir = (portrait && W > D ? new THREE.Vector3(1.0, 0.95, 0.5) : new THREE.Vector3(0.55, 0.85, 1.0)).normalize();
  // Screen area (pixels) left free by the HUD panels.
  const Wpx = window.innerWidth;
  const Hpx = window.innerHeight;
  const compact = getComputedStyle($('hud-top')).position === 'fixed';
  const wasOpen = $('info').classList.contains('open');
  $('info').classList.remove('open'); // measure the collapsed HUD; expanded info overlays the scene
  const info = $('info').getBoundingClientRect();
  const st = $('stats').getBoundingClientRect();
  $('info').classList.toggle('open', wasOpen);
  const bar = $('toolbar').getBoundingClientRect();
  let rect: { l: number; r: number; t: number; b: number };
  if (!compact) {
    rect = { l: Wpx * 0.05, r: Wpx * 0.95, t: Hpx * 0.11, b: Math.min(Hpx * 0.94, bar.top - 8) };
    camera.clearViewOffset();
  } else {
    const sideBySide = st.top < info.bottom - 4;
    rect = sideBySide
      ? { l: 4, r: st.left - 4, t: info.bottom + 4, b: bar.top - 4 }
      : { l: 4, r: Wpx - 4, t: st.bottom + 6, b: bar.top - 6 };
    // Shift the projection centre into the middle of the free area.
    camera.setViewOffset(Wpx, Hpx, Wpx / 2 - (rect.l + rect.r) / 2, Hpx / 2 - (rect.t + rect.b) / 2, Wpx, Hpx);
  }
  const pts = [
    [0, 0, 0], [W, 0, 0], [0, 0, D], [W, 0, D],
    [0, H, 0], [W, H, 0], [0, H, D],
  ].map((p) => new THREE.Vector3(...p));
  let best = 30;
  for (let dist = 30; dist > 2; dist -= 0.1) {
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const ok = pts.every((p) => {
      const q = p.clone().project(camera);
      const x = (q.x * 0.5 + 0.5) * Wpx;
      const y = (-q.y * 0.5 + 0.5) * Hpx;
      return x > rect.l && x < rect.r && y > rect.t && y < rect.b;
    });
    if (!ok) break;
    best = dist;
  }
  camera.position.copy(center).addScaledVector(dir, best);
  controls.target.copy(center);
  controls.update();
}

function loadLevel(i: number) {
  const level = i < 0 ? SANDBOX : LEVELS[i];
  if (i >= 0 && !isUnlocked(i)) return toast('Hãy hoàn thành màn trước để mở khóa.', 'warn');
  if (game) {
    stopWater();
    game.root.remove(gizmo, hoverRing);
    scene.remove(game.root);
    disposeDeep(game.root);
  }
  const world = new World(level);
  const room = buildRoom(level);
  const root = new THREE.Group();
  root.add(room.group);
  scene.add(root);
  game = {
    levelIndex: i,
    level,
    world,
    net: new PipeNet(world),
    room,
    root,
    pipe: new THREE.Group(),
    hint: null,
    state: 'build',
    flows: [],
    streams: [],
    T: 0,
    doneT: 0,
    weakTaps: [],
  };
  root.add(game.pipe, gizmo, hoverRing);
  setPipeFinish(level.mode === 'drain' ? 'pvcGray' : level.sandbox ? finish : 'pvc');

  $('lvl-name').textContent = level.sandbox ? level.name : `Màn ${level.id} · ${level.name}`;
  $('lvl-brief').textContent = level.brief;
  $('lvl-rule').textContent =
    level.mode === 'drain' ? 'Ống thoát: không đi lên, đoạn ngang tối đa 2 m.' : 'Ống phải chạy sát tường hoặc trần để bắt giá đỡ.';
  $('modal').classList.add('hidden');
  $('menu').classList.add('hidden');
  ($('sandbox-tools') as HTMLElement).style.display = level.sandbox ? '' : 'none';
  $('btn-water').innerHTML = level.mode === 'drain' ? btn('drain', 'Xả nước') : btn('water', 'Mở nước');
  $('p-label').textContent = level.mode === 'drain' ? 'Đoạn ngang hiện tại' : 'Áp lực đầu ống';
  (document.getElementById('help') as HTMLDetailsElement).open = i >= 0 && i < 2;
  $('info').classList.toggle('open', i >= 0 && i < 2);
  localStorage.setItem('pipemaster.last', String(i));
  setPipeXray(false);
  rebuild();
  fitCamera(level);
}

function renderMenu() {
  $('menu-grid').innerHTML = LEVELS.map((l, i) => {
    const st = progress[l.id] || 0;
    const locked = !isUnlocked(i);
    const tags = [
      l.mode === 'drain' ? `<i title="Thoát nước">${icon('drain')}</i>` : '',
      l.targets.length > 1 ? `<i title="Số vòi">${icon('tap')}${l.targets.length}</i>` : '',
      l.require?.valves ? `<i title="Van khóa">${icon('valve')}</i>` : '',
      l.require?.meter ? `<i title="Đồng hồ">${icon('meter')}</i>` : '',
      partsAllowed(l, 'pump') ? `<i title="Bơm">${icon('pump')}</i>` : '',
      l.conceal && !l.sandbox ? `<i title="Đi ống âm">${icon('wall')}</i>` : '',
    ].join('');
    return `<button class="mlvl ${locked ? 'locked' : ''} ${game?.levelIndex === i ? 'active' : ''}" data-i="${i}">
      <span class="num">${locked ? icon('lock') : l.id}</span><span class="nm">${l.name}</span>
      <span class="tags">${tags}</span><small class="stars">${icon('star', 'on').repeat(st)}${icon('star').repeat(3 - st)}</small></button>`;
  }).join('');
  $('menu-grid')
    .querySelectorAll<HTMLButtonElement>('button')
    .forEach((b) => (b.onclick = () => loadLevel(Number(b.dataset.i))));
}

function openMenu() {
  renderMenu();
  $('menu').classList.remove('hidden');
}

/** How far behind a surface a buried pipe's centre lies (the chase / screed depth). */
const BURY = 0.07;
/** World position of a pipe through cell c: cells on a wall / floor / ceiling plane sit behind that surface. */
function cellPos(c: V3) {
  const p = v3(c);
  const n = game.world.n;
  if (c[0] === 0) p.x -= BURY;
  if (c[0] === n[0]) p.x += BURY;
  if (c[1] === 0) p.y -= BURY;
  if (c[1] === n[1]) p.y += BURY;
  if (c[2] === 0) p.z -= BURY;
  if (c[2] === n[2]) p.z += BURY;
  return p;
}

/**
 * Pipe points from a branch's last cell to its target: into the wall / stack port; out of the wall
 * into the fixture when it arrived inside the wall; none for a bracket-mounted bib tap's hub.
 */
function targetTail(ti: number, end: V3): THREE.Vector3[] {
  const t = game.level.targets[ti];
  // arrived inside the wall: elbow out of the chase into the fixture's wall fitting
  if (eq(end, t.cell)) return [v3(t.cell).addScaledVector(vec(t.normal), 0.025)];
  return BIB_TAPS.has(t.fixture) ? [] : [cellPos(t.cell)];
}

const SURF_AXIS: Record<Surface, [number, 'min' | 'max']> = {
  W: [0, 'min'], E: [0, 'max'], floor: [1, 'min'], ceil: [1, 'max'], N: [2, 'min'], S: [2, 'max'],
};
/** Wall face rendering a surface (the dollhouse hides some walls); floor/ceiling: null. */
const faceOf = (f: Surface) => (f === 'floor' || f === 'ceil' ? null : game.room.walls['NSWE'.indexOf(f)]);
const chaseMat = new THREE.MeshStandardMaterial({ color: 0xaaa69c, roughness: 0.97 }); // fresh plaster over a wall chase
const screedMat = new THREE.MeshStandardMaterial({ color: 0x6f6b64, roughness: 0.85 }); // patched screed over a floor run
const CHASE_W = 0.14;
const roseGeo = new THREE.TorusGeometry(PIPE_R + 0.012, 0.01, 8, 28);
const hatchGeo = new THREE.BoxGeometry(0.3, 0.3, 0.008);
const hatchMat = new THREE.MeshStandardMaterial({ color: 0xd9d9d2, metalness: 0.3, roughness: 0.5 });

/** Surface plane point and inward normal of surface f at the grid position of cell c. */
function onSurface(f: Surface, c: V3) {
  const [axis, side] = SURF_AXIS[f];
  const p = v3(c);
  const nrm = new THREE.Vector3();
  nrm.setComponent(axis, side === 'min' ? 1 : -1);
  return { p, nrm, axis };
}

/**
 * Visible traces of buried pipe: a strip of fresh plaster / screed over every buried run, a cover rose
 * where an exposed pipe enters a surface. Strips on walls are tagged so they hide with their wall.
 */
function buildChases(g: THREE.Group, pts: V3[], skip: (c: V3) => boolean) {
  const w = game.world;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const axis = a[0] !== b[0] ? 0 : a[1] !== b[1] ? 1 : 2;
    const fa = w.surfacesOf(a);
    const fb = w.surfacesOf(b);
    if (fa.length && fb.length) {
      for (const f of fa.filter((x) => fb.includes(x) && SURF_AXIS[x][0] !== axis)) {
        if (f === 'ceil') continue; // above a false ceiling: nothing to see from below
        const { p, nrm } = onSurface(f, a);
        const q = onSurface(f, b).p;
        const len = p.distanceTo(q) + CHASE_W;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(CHASE_W, len, 0.002), f === 'floor' ? screedMat : chaseMat);
        strip.position.copy(p).add(q).multiplyScalar(0.5).addScaledVector(nrm, 0.003);
        // along an edge of the room the strip would be half inside the other surface: slide it out
        for (const o of fa.filter((x) => x !== f && fb.includes(x) && SURF_AXIS[x][0] !== axis)) strip.position.addScaledVector(onSurface(o, a).nrm, CHASE_W / 2 + 0.02);
        // local +Y along the run, +Z out of the surface
        const along = q.clone().sub(p).normalize();
        const x = new THREE.Vector3().crossVectors(along, nrm);
        strip.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, along, nrm));
        strip.receiveShadow = true;
        strip.userData.face = f;
        g.add(strip);
      }
    } else if (fa.length !== fb.length) {
      // an exposed pipe going into a surface: cover rose on the surface
      const c = fa.length ? a : b;
      if (skip(c)) continue;
      const f = (fa.length ? fa : fb).find((x) => SURF_AXIS[x][0] === axis);
      if (!f) continue;
      const { p, nrm } = onSurface(f, c);
      const rose = new THREE.Mesh(roseGeo, M.pvcFitting);
      rose.position.copy(p).addScaledVector(nrm, 0.006);
      rose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
      rose.userData.face = f;
      g.add(rose);
    }
  }
}

const endCapGeo = new THREE.CylinderGeometry(0.039, 0.039, 0.035, 24);
const endCapActive = new THREE.MeshStandardMaterial({ color: 0xffd84d, emissive: 0x6a5200, roughness: 0.4 });

/** Direction pointing away from the nearest wall/ceiling, perpendicular to `run`. */
function awayFromWall(c: V3, run: V3): THREE.Vector3 {
  const n = game.world.n;
  const cands: [number, V3][] = [
    [c[0], [1, 0, 0]],
    [n[0] - c[0], [-1, 0, 0]],
    [c[2], [0, 0, 1]],
    [n[2] - c[2], [0, 0, -1]],
    [n[1] - c[1], [0, -1, 0]],
  ];
  const ok = cands.filter(([, d]) => d[0] * run[0] + d[1] * run[1] + d[2] * run[2] === 0).sort((a, b) => a[0] - b[0]);
  return vec(ok[0]?.[1] ?? [0, 1, 0]);
}

function rebuild() {
  game.root.remove(game.pipe);
  disposeGroup(game.pipe);
  const g = new THREE.Group();
  const net = game.net;
  const bounds = { size: new THREE.Vector3(...game.level.size) };
  const w = game.world;
  // the inlet and the fixture ports have fittings of their own
  const ports = [w.inletWall, ...game.level.targets.map((t) => t.cell)];
  const isPort = (c: V3) => ports.some((p) => eq(p, c));
  net.branches.forEach((b, bi) => {
    const pts = b.pts.map(cellPos);
    if (b.target >= 0) pts.push(...targetTail(b.target, net.endOf(b)));
    const buried = b.pts.map((c, i) => i < b.pts.length - 1 && w.concealed(c) && w.concealed(b.pts[i + 1]));
    if (pts.length >= 2) g.add(buildPipe(pts, bounds, buried));
    if (w.conceal.size) buildChases(g, b.pts, isPort);
    if (b.parent >= 0 && b.pts.length >= 2) {
      const run = net.runDirAt(b.parent, b.pts[0]);
      if (run) g.add(buildTee(cellPos(b.pts[0]), vec(run), vec(dirOf(b.pts[0], b.pts[1]))));
    }
    if (b.target < 0 && b.pts.length >= 2) {
      const cap = new THREE.Mesh(endCapGeo, bi === net.active ? endCapActive : M.pvcFitting);
      cap.position.copy(pts[pts.length - 1]);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vec(net.lastDirOf(b)!));
      cap.scale.setScalar(1.25);
      cap.castShadow = true;
      cap.userData.endCell = net.endOf(b);
      g.add(cap);
    }
  });
  const straight = net.straightCells();
  for (const p of net.parts) {
    const s = straight.find((x) => x.cell.every((v, i) => v === p.cell[i]));
    if (!s) continue;
    const out = awayFromWall(p.cell, s.run);
    const part = buildPart(p.kind, cellPos(p.cell), vec(s.run), out);
    g.add(part);
    // a part buried in a wall / the floor is reached through an access hatch
    for (const f of w.surfacesOf(p.cell)) {
      if (f === 'ceil') continue;
      const { p: at, nrm } = onSurface(f, p.cell);
      const hatch = new THREE.Mesh(hatchGeo, hatchMat);
      hatch.position.copy(at).addScaledVector(nrm, 0.005);
      hatch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
      hatch.userData.face = f;
      hatch.receiveShadow = true;
      g.add(hatch);
    }
  }
  // bib taps: on a bracket when the pipe arrives exposed, in a wall outlet when it arrives inside the wall
  game.room.fixtures.forEach((fx, ti) => {
    if (!fx.bib) return;
    const b = net.branches.find((x) => x.target === ti);
    const inWall = b ? eq(net.endOf(b), game.level.targets[ti].cell) : w.wallTargets[ti];
    fx.bib.wall.visible = inWall;
    fx.bib.hub.visible = !inWall;
    // a pipe coming straight in from the room takes the hub's front socket: the tap turns sideways
    const n = game.level.targets[ti].normal;
    const ld = b && net.lastDirOf(b);
    fx.bib.hubHead.rotation.y = ld && eq(ld, [-n[0], -n[1], -n[2]]) ? Math.PI / 2 : 0;
    fx.spout = bibSpout(inWall ? fx.bib.wallNozzle : fx.bib.hubNozzle);
  });
  game.pipe = g;
  game.root.add(g);
  clearHint();
  updateGizmo();
  updateStats();
}

function updateStats() {
  const lvl = game.level;
  const net = game.net;
  const s = net.stats();
  const sandbox = !!lvl.sandbox;
  $('len-val').textContent = sandbox ? `${s.length.toFixed(2)} m` : `${s.length.toFixed(2)} / ${lvl.budget.length} m`;
  ($('len-bar') as HTMLElement).style.width = `${sandbox ? 0 : Math.min(100, (s.length / lvl.budget.length) * 100)}%`;
  $('elb-val').textContent = sandbox ? `${s.elbows}` : `${s.elbows} / ${lvl.budget.elbows}`;
  $('elb-pips').innerHTML = sandbox ? '' : Array.from({ length: lvl.budget.elbows }, (_, i) => `<i class="${i < s.elbows ? 'on' : ''}"></i>`).join('');
  const pb = $('p-bar') as HTMLElement;
  const pm = $('p-min') as HTMLElement;
  if (lvl.mode === 'drain') {
    $('p-val').textContent = `${s.run.toFixed(2)} / 2.00 m`;
    pb.style.width = `${Math.min(100, (s.run / 2) * 100)}%`;
    pb.className = s.run >= 2 ? 'bad' : '';
    pm.style.display = 'none';
  } else {
    const pMax = lvl.pressure.start + (partsAllowed(lvl, 'pump') ? 1.2 : 0);
    $('p-val').textContent = `${s.pressure.toFixed(2)} bar`;
    pb.style.width = `${Math.max(0, Math.min(100, (s.pressure / pMax) * 100))}%`;
    pb.className = s.pressure < lvl.pressure.min ? 'bad' : '';
    pm.style.display = '';
    pm.style.left = `${(lvl.pressure.min / pMax) * 100}%`;
    pm.title = `Tối thiểu ${lvl.pressure.min} bar`;
  }
  $('taps').innerHTML =
    lvl.mode === 'drain'
      ? ''
      : lvl.targets
          .map((t, i) => {
            const p = s.tapPressure[i];
            const ok = s.connected[i];
            const weak = ok && p !== null && p < lvl.pressure.min;
            return `<div class="tap ${ok ? (weak ? 'weak' : 'ok') : ''}"><span>${icon(ok ? (weak ? 'warn' : 'check') : 'dot')}${t.label ?? 'Vòi'}</span><b>${ok ? `${p!.toFixed(2)} bar` : ''}</b></div>`;
          })
          .join('');
  const kinds: (PartKind | 'tee')[] = ['tee', 'valve', 'meter', 'pump'];
  $('parts').innerHTML = kinds
    .filter((k) => partsAllowed(lvl, k) > 0)
    .map((k) => `<span class="chip" title="${PART_NAMES[k]}">${icon(k)}<span>${PART_NAMES[k]}</span> <b>${sandbox ? net.partsUsed(k) : net.partsLeft(k)}</b></span>`)
    .join('');
  const probs = net.problems();
  const reqs: string[] = [];
  if (lvl.require?.valves) reqs.push(`<div class="${probs.some((p) => p.includes('van khóa')) ? '' : 'ok'}">${icon('valve')}<span>Van khóa riêng cho từng vòi</span><span class="short">Van riêng</span></div>`);
  if (lvl.require?.meter) reqs.push(`<div class="${probs.some((p) => p.includes('đồng hồ')) ? '' : 'ok'}">${icon('meter')}<span>Đồng hồ nước trên đường chính</span><span class="short">Đồng hồ</span></div>`);
  if (lvl.conceal && !sandbox) {
    // aesthetics: pipe left in the room of a finished level costs stars
    const goal = lvl.par?.exposed ?? 0;
    const ok = s.exposed <= goal + 1e-6;
    reqs.push(
      `<div class="${ok ? 'ok' : ''}" title="Ống lộ ra ngoài phòng (mục tiêu 3 sao ≤ ${goal.toFixed(2)} m)">${icon('wall')}` +
        `<span>Ống lộ ${s.exposed.toFixed(2)} m · mục tiêu ≤ ${goal.toFixed(2)} m</span><span class="short">Lộ ${s.exposed.toFixed(2)} m</span></div>`,
    );
  }
  $('reqs').innerHTML = reqs.join('');
  $('btn-water').classList.toggle('ready', probs.length === 0);
}

// ───────────────────────── gizmo ─────────────────────────

const gizmo = new THREE.Group();
const AXIS_COLORS = [0xff5050, 0x55e070, 0x4f8dff];
const arrowShaft = new THREE.CylinderGeometry(0.012, 0.012, 0.26, 10).translate(0, 0.19, 0);
const arrowHead = new THREE.ConeGeometry(0.04, 0.1, 16).translate(0, 0.37, 0);
const arrowHit = TOUCH
  ? new THREE.CylinderGeometry(0.13, 0.13, 0.5, 8).translate(0, 0.25, 0)
  : new THREE.CylinderGeometry(0.06, 0.06, 0.42, 8).translate(0, 0.21, 0);
const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });

function onTop(m: THREE.Mesh) {
  m.renderOrder = 999;
  const mat = m.material as THREE.MeshBasicMaterial;
  mat.depthTest = false;
  mat.transparent = true;
  return m;
}
const handle = onTop(new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })));

function updateGizmo() {
  gizmo.traverse((o) => o.userData.mat?.dispose());
  gizmo.clear();
  const dirs = game.state === 'build' ? game.net.allowedDirs() : [];
  if (!dirs.length) {
    gizmo.visible = false;
    return;
  }
  gizmo.visible = true;
  gizmo.position.copy(v3(game.net.end));
  gizmo.add(handle);
  for (const d of dirs) {
    const axis = d[0] ? 0 : d[1] ? 1 : 2;
    const color = AXIS_COLORS[axis];
    const arrow = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
    arrow.add(onTop(new THREE.Mesh(arrowShaft, mat)), onTop(new THREE.Mesh(arrowHead, mat)));
    const hit = new THREE.Mesh(arrowHit, hitMat);
    hit.userData = { dir: d, mat, color };
    arrow.add(hit);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vec(d));
    gizmo.add(arrow);
  }
}

const ghostMat = new THREE.MeshBasicMaterial({ color: 0x6dff9a, transparent: true, opacity: 0.45, depthTest: false });
const ghost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1, 16).translate(0, 0.5, 0), ghostMat);
ghost.renderOrder = 998;
ghost.visible = false;
scene.add(ghost);

const hoverRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.055, 0.007, 8, 32),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }),
);
hoverRing.renderOrder = 997;
hoverRing.visible = false;

// ───────────────────────── input ─────────────────────────

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let hovered: THREE.Mesh | null = null;
let drag: { dir: V3; origin: THREE.Vector3; max: number; steps: number; lastSteps: number } | null = null;
let down: { x: number; y: number } | null = null;

function setMouse(e: { clientX: number; clientY: number }) {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(mouse, camera);
}

function pickArrow(): THREE.Mesh | null {
  if (!gizmo.visible) return null;
  const hits = raycaster.intersectObject(gizmo, true).filter((h) => h.object.userData.dir);
  return hits.length ? (hits[0].object as THREE.Mesh) : null;
}

/** Pipe under the mouse: an open end, or the nearest straight cell. */
function pickPipe(): { endCell?: V3; cell?: V3; run?: V3 } | null {
  let hits = raycaster.intersectObject(game.pipe, true);
  if (!hits.length && TOUCH) {
    // A fingertip is ~10 mm wide: probe a ring of rays around the touch point.
    const c = mouse.clone();
    const r = renderer.domElement.getBoundingClientRect();
    for (const rad of [12, 22]) {
      for (let k = 0; k < 8 && !hits.length; k++) {
        const a = (k / 8) * Math.PI * 2;
        raycaster.setFromCamera(new THREE.Vector2(c.x + (Math.cos(a) * rad * 2) / r.width, c.y + (Math.sin(a) * rad * 2) / r.height), camera);
        hits = raycaster.intersectObject(game.pipe, true);
      }
      if (hits.length) break;
    }
    raycaster.setFromCamera(c, camera);
  }
  if (!hits.length) return null;
  let o: THREE.Object3D | null = hits[0].object;
  while (o && o !== game.pipe) {
    if (o.userData.endCell) return { endCell: o.userData.endCell };
    o = o.parent;
  }
  const p = hits[0].point;
  let best: { cell: V3; run: V3 } | null = null;
  let bd = TOUCH ? 0.3 : 0.2;
  for (const s of game.net.straightCells()) {
    const d = v3(s.cell).distanceTo(p);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function setHover(m: THREE.Mesh | null) {
  if (hovered === m) return;
  if (hovered) (hovered.userData.mat as THREE.MeshBasicMaterial).color.setHex(hovered.userData.color);
  hovered = m;
  if (hovered) (hovered.userData.mat as THREE.MeshBasicMaterial).color.setHex(0xffe14d);
}

/** Parameter t along the axis line (origin + t·dir) closest to the mouse ray. */
function axisParam(origin: THREE.Vector3, dir: THREE.Vector3) {
  const o = raycaster.ray.origin;
  const u = raycaster.ray.direction;
  const w0 = origin.clone().sub(o);
  const b = dir.dot(u);
  const denom = 1 - b * b;
  if (denom < 1e-4) return 0;
  return (b * u.dot(w0) - dir.dot(w0)) / denom;
}

const touches = new Set<number>();
/** End a pipe drag (committed or not) and restore camera controls. */
function cancelDrag() {
  if (!drag) return;
  drag = null;
  ghost.visible = false;
  $('drag-label').style.display = 'none';
  controls.enabled = true;
  setHover(null);
}
renderer.domElement.addEventListener('pointercancel', (e) => {
  touches.delete(e.pointerId);
  cancelDrag();
  down = null;
});
renderer.domElement.addEventListener(
  'pointerdown',
  (e) => {
    closePartMenu();
    // On small screens the expanded info panel overlays the room: fold it once the player starts playing.
    if (getComputedStyle($('hud-top')).position === 'fixed') $('info').classList.remove('open');
    if (e.pointerType === 'touch') {
      touches.add(e.pointerId);
      if (touches.size > 1) {
        cancelDrag();
        down = null;
        return;
      }
    }
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY };
    if (game.state !== 'build') return;
    setMouse(e);
    const hit = pickArrow();
    if (!hit) return;
    controls.enabled = false;
    const dir = hit.userData.dir as V3;
    drag = { dir, origin: v3(game.net.end), max: game.net.maxSteps(dir), steps: 0, lastSteps: 0 };
    renderer.domElement.setPointerCapture(e.pointerId);
    renderer.domElement.style.cursor = 'grabbing';
  },
  { capture: true },
);

renderer.domElement.addEventListener('pointermove', (e) => {
  setMouse(e);
  if (!drag) {
    if (e.buttons) return;
    const a = pickArrow();
    setHover(a);
    hoverRing.visible = false;
    let cursor = a ? 'grab' : '';
    if (!a && game.state === 'build') {
      const p = pickPipe();
      if (p?.endCell) cursor = 'pointer';
      else if (p?.cell && p.run) {
        cursor = 'pointer';
        hoverRing.visible = true;
        hoverRing.position.copy(v3(p.cell));
        hoverRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec(p.run));
      }
    }
    renderer.domElement.style.cursor = cursor;
    return;
  }
  const d = vec(drag.dir);
  const t = axisParam(drag.origin, d);
  const want = Math.max(0, Math.round(t / GRID));
  drag.steps = Math.min(want, drag.max);
  if (drag.steps !== drag.lastSteps) {
    sfx.tick();
    drag.lastSteps = drag.steps;
  }
  const len = drag.steps * GRID;
  ghost.visible = drag.steps > 0;
  ghost.position.copy(drag.origin);
  ghost.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  ghost.scale.set(1, Math.max(0.001, len), 1);
  ghostMat.color.setHex(want > drag.max ? 0xffa040 : 0x6dff9a);
  const lbl = $('drag-label');
  const end = drag.origin.clone().addScaledVector(d, len).project(camera);
  lbl.style.display = 'block';
  lbl.style.left = `${(end.x * 0.5 + 0.5) * window.innerWidth}px`;
  lbl.style.top = `${(-end.y * 0.5 + 0.5) * window.innerHeight - (TOUCH ? 56 : 0)}px`;
  lbl.textContent = `+${len.toFixed(2)} m${want > drag.max ? ' · bị chặn' : ''}`;
});

renderer.domElement.addEventListener('pointerup', (e) => {
  touches.delete(e.pointerId);
  const click = !!down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < (e.pointerType === 'touch' ? 12 : 5);
  down = null;
  if (!drag) {
    if (click && game.state === 'build') handleClick(e);
    return;
  }
  let steps = drag.steps;
  if (steps === 0 && click) steps = 1;
  const before = game.net.stats().connected.filter(Boolean).length;
  if (steps > 0 && game.net.extend(drag.dir, steps)) {
    sfx.place();
    rebuild();
    const st = game.net.stats();
    if (st.connected.filter(Boolean).length > before) {
      const left = st.connected.filter((c) => !c).length;
      toast(
        left
          ? `Đã nối 1 ${game.level.mode === 'drain' ? 'điểm' : 'vòi'}! Còn ${left} — ${TOUCH ? 'chạm' : 'nhấp'} vào ống để chèn chạc T.`
          : 'Đã nối hết! Kiểm tra yêu cầu rồi mở nước.',
        'good',
      );
    }
  }
  cancelDrag();
});

function handleClick(e: PointerEvent) {
  setMouse(e);
  const p = pickPipe();
  if (!p) return;
  if (p.endCell) {
    if (game.net.selectEnd(p.endCell)) {
      sfx.tick();
      rebuild();
    }
    return;
  }
  if (p.cell) openPartMenu(p.cell, e.clientX, e.clientY);
}

function openPartMenu(cell: V3, x: number, y: number) {
  const net = game.net;
  const menu = $('partmenu');
  const part = net.partAt(cell);
  const items: { label: string; action?: () => void }[] = [];
  if (part) {
    items.push({ label: `${icon('remove')}Gỡ ${PART_NAMES[part.kind].toLowerCase()}`, action: () => net.removePart(cell) && sfx.undo() });
  } else if (net.isTeeAt(cell)) {
    items.push({ label: 'Đây là chạc T — dùng Hoàn tác để gỡ' });
  } else {
    if (partsAllowed(game.level, 'tee') > 0 && game.level.mode !== 'drain') {
      const left = net.partsLeft('tee');
      items.push({
        label: `${icon('tee')}Chạc T <em>${left}</em>`,
        action: left > 0 ? () => net.startBranch(cell) && (sfx.tee(), toast('Kéo mũi tên để đi nhánh mới.')) : undefined,
      });
    }
    for (const k of ['valve', 'meter', 'pump'] as PartKind[]) {
      if (partsAllowed(game.level, k) <= 0) continue;
      const left = net.partsLeft(k);
      items.push({ label: `${icon(k)}${PART_NAMES[k]} <em>${left}</em>`, action: left > 0 ? () => net.addPart(cell, k) && sfx.tee() : undefined });
    }
  }
  if (!items.length) return;
  menu.innerHTML = items.map((it, i) => `<button data-i="${i}" ${it.action ? '' : 'disabled'}>${it.label}</button>`).join('');
  menu.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.onclick = () => {
      const it = items[Number(b.dataset.i)];
      closePartMenu();
      if (it.action) {
        it.action();
        rebuild();
      }
    };
  });
  menu.classList.remove('hidden');
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  menu.style.left = `${THREE.MathUtils.clamp(x + 8, 8, window.innerWidth - mw - 8)}px`;
  menu.style.top = `${THREE.MathUtils.clamp(y + 8, 8, window.innerHeight - mh - 8)}px`;
}
function closePartMenu() {
  $('partmenu').classList.add('hidden');
}

function undo() {
  if (game.state !== 'build') return;
  if (game.net.undo()) {
    sfx.undo();
    rebuild();
  }
}
function reset() {
  stopWater();
  game.net.reset();
  rebuild();
}

function clearHint() {
  if (game.hint) {
    game.root.remove(game.hint);
    disposeDeep(game.hint);
    game.hint = null;
  }
}

function showHint() {
  if (game.state !== 'build') return;
  const net = game.net;
  if (net.stats().allConnected) {
    const p = net.problems();
    return toast(p.length ? p[0] : 'Đã nối hết các vòi. Mở nước thôi!');
  }
  // prefer a buried route; if that greedy route runs out of budget, prefer it less
  const sol = [2, 1, 0].map((k) => solve(net, net.branch.target >= 0, k)).find(Boolean) ?? null;
  clearHint();
  if (!sol) return toast('Không còn đường hợp lệ từ vị trí này — hãy hoàn tác vài bước.', 'warn');
  const pts = sol.pts.map(cellPos);
  pts.push(...targetTail(sol.target, sol.pts[sol.pts.length - 1]));
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: 0xffd84d, dashSize: 0.12, gapSize: 0.08, depthTest: false, transparent: true }));
  line.computeLineDistances();
  line.renderOrder = 997;
  game.hint = line;
  game.root.add(line);
  const label = game.level.targets[sol.target].label ?? 'vòi';
  toast(
    sol.parent !== null && net.branch.pts.length > 1
      ? `Gợi ý: chèn chạc T ở đầu nét vàng rồi đi ${sol.length.toFixed(2)} m tới ${label}.`
      : `Gợi ý: còn ${sol.length.toFixed(2)} m, ${sol.elbows} co tới ${label}.`,
  );
}

// ───────────────────────── water ─────────────────────────

function setPipeXray(on: boolean) {
  for (const m of [M.pvc, M.pvcFitting]) {
    m.transparent = on;
    m.opacity = on ? 0.22 : 1;
    m.depthWrite = !on;
    m.needsUpdate = true;
  }
}

const FLOW_SPEED = 2.6;

function openWater() {
  if (game.state !== 'build') return;
  const probs = game.net.problems();
  if (probs.length) return toast(probs[0], 'warn');
  const net = game.net;
  const lvl = game.level;
  const st = net.stats();
  game.state = 'filling';
  gizmo.visible = false;
  hoverRing.visible = false;
  clearHint();
  closePartMenu();
  game.T = 0;
  game.doneT = 0;
  game.weakTaps = lvl.mode === 'drain' ? [] : st.tapPressure.map((p, i) => (p !== null && p < lvl.pressure.min ? i : -1)).filter((i) => i >= 0);
  // one water column per branch, each starting when the water reaches its tee
  const starts: number[] = [];
  const speed = lvl.mode === 'drain' ? 1.3 : FLOW_SPEED;
  game.flows = [];
  net.branches.forEach((b, bi) => {
    if (b.pts.length < 2) return;
    let start = lvl.mode === 'drain' ? 0.6 : 0.8;
    if (b.parent >= 0) {
      const p = net.branches[b.parent];
      const along = (net.upstream(b.parent, b.pts[0]).len - net.upstream(b.parent, p.pts[0]).len) * GRID + (p.parent < 0 ? GRID : 0);
      start = starts[b.parent] + along / speed;
    }
    starts[bi] = start;
    const pts = b.pts.map(cellPos);
    if (b.target >= 0) pts.push(...targetTail(b.target, net.endOf(b)));
    const fill = new WaterFill(pts);
    game.root.add(fill.mesh);
    game.flows.push({ fill, start, bi, done: false });
  });
  setPipeXray(true);
  if (lvl.mode === 'drain') sfx.waterStart(0.8, true);
  else sfx.valve();
}

function stopWater() {
  if (!game) return;
  for (const f of game.flows) {
    game.root.remove(f.fill.mesh);
    f.fill.dispose();
  }
  game.flows = [];
  for (const s of game.streams) {
    game.root.remove(s.stream.group);
    disposeDeep(s.stream.group);
  }
  game.streams = [];
  for (const fx of game.room.fixtures) {
    const bf = fx.basinFill;
    if (bf) {
      (bf.material as THREE.MeshStandardMaterial).opacity = 0;
      if (bf.userData.y0 !== undefined) bf.position.y = bf.userData.y0;
    }
  }
  const db = game.room.drainBasin;
  if (db) {
    (db.material as THREE.MeshStandardMaterial).opacity = 0.75;
    if (db.userData.y0 !== undefined) db.position.y = db.userData.y0;
  }
  if (game.room.inletWheel) game.room.inletWheel.rotation.z = 0;
  if (game.room.gaugeNeedle) game.room.gaugeNeedle.rotation.z = 2.2;
  sfx.waterStop();
  setPipeXray(false);
  game.state = 'build';
  updateGizmo();
}

function finishLevel() {
  game.state = 'done';
  sfx.waterStop();
  const lvl = game.level;
  const s = game.net.stats();
  const ok = game.weakTaps.length === 0;
  let stars = 0;
  if (ok && !lvl.sandbox) {
    stars = 1;
    if (lvl.par) {
      // finished rooms also score how much pipe was left exposed
      const exp = lvl.conceal ? (lvl.par.exposed ?? 0) : Infinity;
      if (s.length <= lvl.par.length * 1.15 + 1e-6 && s.exposed <= exp + 1 + 1e-6) stars = 2;
      if (s.length <= lvl.par.length + 1e-6 && s.elbows <= lvl.par.elbows && s.exposed <= exp + 1e-6) stars = 3;
    }
    progress[lvl.id] = Math.max(progress[lvl.id] || 0, stars);
    localStorage.setItem('pipemaster.stars', JSON.stringify(progress));
  }
  if (ok) sfx.win();
  else sfx.fail();
  const drain = lvl.mode === 'drain';
  $('m-title').textContent = ok ? (drain ? 'Thoát nước thông suốt!' : 'Nước chảy rồi!') : 'Áp lực quá yếu';
  $('modal').querySelector('.card')!.classList.toggle('fail', !ok);
  $('m-stars').innerHTML = ok && !lvl.sandbox ? [0, 1, 2].map((i) => `<span class="${i < stars ? 'on' : ''}" style="--d:${i * 0.18}s">${icon('star')}</span>`).join('') : '';
  const parExp = lvl.conceal ? ` và ≤ ${(lvl.par?.exposed ?? 0).toFixed(2)} m ống lộ` : '';
  const parTxt = lvl.par ? `Mục tiêu 3 sao: ≤ ${lvl.par.length.toFixed(2)} m, ≤ ${lvl.par.elbows} co${parExp}.` : '';
  const nParts = s.tees + game.net.parts.length;
  $('m-body').innerHTML = ok
    ? `Ống: <b>${s.length.toFixed(2)} m</b>${lvl.conceal ? ` (lộ <b>${s.exposed.toFixed(2)} m</b>)` : ''} · Co nối: <b>${s.elbows}</b>${nParts ? ` · Linh kiện: <b>${nParts}</b>` : ''}<br/><small>${parTxt}</small>`
    : `Vòi ${game.weakTaps.map((i) => `<b>${lvl.targets[i].label ?? i + 1}</b>`).join(', ')} không đủ áp lực (cần ≥ ${lvl.pressure.min} bar).<br/>Rút ngắn ống, bớt co nối/chạc T, tránh leo cao${partsAllowed(lvl, 'pump') ? ' hoặc lắp bơm tăng áp trên đường chính' : ''}.`;
  const hasNext = ok && game.levelIndex >= 0 && game.levelIndex < LEVELS.length - 1;
  ($('m-next') as HTMLButtonElement).style.display = hasNext ? '' : 'none';
  $('modal').classList.remove('hidden');
}

$('m-retry').onclick = () => {
  $('modal').classList.add('hidden');
  stopWater();
};
$('m-next').onclick = () => loadLevel(game.levelIndex + 1);
$('btn-undo').onclick = undo;
$('info-toggle').onclick = () => $('info').classList.toggle('open');
$('btn-reset').onclick = reset;
$('btn-hint').onclick = showHint;
$('btn-water').onclick = openWater;
$('btn-menu').onclick = openMenu;
$('menu-close').onclick = () => $('menu').classList.add('hidden');
$('menu-sandbox').onclick = () => loadLevel(-1);
const muteBtn = $('btn-mute');
muteBtn.innerHTML = btn(isMuted() ? 'mute' : 'sound');
muteBtn.onclick = () => (muteBtn.innerHTML = btn(toggleMute() ? 'mute' : 'sound'));
const finishSel = $('finish') as HTMLSelectElement;
finishSel.innerHTML = (Object.keys(FINISHES) as PipeFinish[]).map((k) => `<option value="${k}">${FINISHES[k].label}</option>`).join('');
finishSel.value = finish;
finishSel.onchange = () => {
  finish = finishSel.value as PipeFinish;
  localStorage.setItem('pipemaster.finish', finish);
  setPipeFinish(finish);
};
let photoPending = false;
$('btn-photo').onclick = () => (photoPending = true);

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLSelectElement) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'Backspace') undo();
  else if (e.key === 'Escape') {
    closePartMenu();
    $('menu').classList.add('hidden');
  } else if (e.key.toLowerCase() === 'r') reset();
  else if (e.key.toLowerCase() === 'h') showHint();
  else if (e.key.toLowerCase() === 'm') openMenu();
  else if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (game.state === 'done') $('m-retry').click();
    else openWater();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  clearTimeout(refitTimer);
  refitTimer = window.setTimeout(() => game && fitCamera(game.level), 250);
});
let refitTimer = 0;

// ───────────────────────── loop ─────────────────────────

const timer = new THREE.Timer();
const tmp = new THREE.Vector3();

function updateWater(dt: number, t: number) {
  const lvl = game.level;
  game.T += dt;
  const T = game.T;
  if (game.room.inletWheel && game.state === 'filling') {
    const w = Math.min(1, T / 0.8);
    game.room.inletWheel.rotation.z = w * Math.PI * 3;
    game.room.gaugeNeedle!.rotation.z = 2.2 - w * (lvl.pressure.start / 4) * 4.4;
  }
  const db = game.room.drainBasin;
  if (db) {
    db.userData.y0 ??= db.position.y;
    const k = Math.min(1, T / 2.5);
    db.position.y = db.userData.y0 - k * 0.1;
    (db.material as THREE.MeshStandardMaterial).opacity = 0.75 * (1 - k);
  }
  const speed = lvl.mode === 'drain' ? 1.3 : FLOW_SPEED;
  for (const f of game.flows) {
    const p = Math.max(0, (T - f.start) * speed) / f.fill.length;
    f.fill.uniforms.uProgress.value = Math.min(1.001, p);
    f.fill.uniforms.uTime.value = t;
    if (p >= 1 && !f.done) {
      f.done = true;
      const b = game.net.branches[f.bi];
      if (b.target >= 0 && lvl.mode !== 'drain') {
        const fx = game.room.fixtures[b.target];
        const weak = game.weakTaps.includes(b.target);
        const stream = new WaterStream(fx.spout, fx.basinY, fx.spray);
        stream.start(weak);
        game.root.add(stream.group);
        game.streams.push({ stream, fx, weak, t: 0 });
        if (game.streams.length === 1) sfx.waterStart(weak ? 0.4 : 1);
        else sfx.waterLevel(Math.min(1.6, 1 + game.streams.length * 0.15));
      }
    }
  }
  if (game.flows.length && game.flows.every((f) => f.done) && game.state === 'filling') {
    setPipeXray(false);
    for (const f of game.flows) f.fill.mesh.visible = false;
    game.doneT += dt;
    if (game.doneT > (lvl.mode === 'drain' ? 0.8 : 2.6)) finishLevel();
  }
  for (const s of game.streams) {
    s.stream.update(dt, t);
    s.t += dt;
    const bf = s.fx.basinFill;
    if (bf) {
      bf.userData.y0 ??= bf.position.y;
      const mat = bf.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.min(s.weak ? 0.25 : 0.8, s.t * 0.4);
      if (!s.fx.washerDrum && s.fx.kind !== 'shower' && !s.weak) bf.position.y = bf.userData.y0 + Math.min(4, s.t) * 0.004;
    }
    if (s.fx.washerDrum && !s.weak) s.fx.washerDrum.rotation.z += dt * Math.min(6, s.t * 2);
  }
}

/**
 * Dynamic resolution for phones/tablets: drop the pixel ratio when the frame rate sags,
 * raise it back when there is headroom. Keeps the image sharp on fast devices.
 */
let perfT = 0;
let perfN = 0;
function adaptResolution(rawDt: number) {
  if (!LOW || document.hidden || rawDt > 0.5) return; // ignore the gap after a tab/app switch
  perfT += rawDt;
  perfN++;
  if (perfT < 2) return;
  const fps = perfN / perfT;
  perfT = perfN = 0;
  const next = fps < 40 ? Math.max(1, dpr - 0.25) : fps > 57 ? Math.min(MAX_DPR, dpr + 0.25) : dpr;
  if (next === dpr) return;
  dpr = next;
  renderer.setPixelRatio(dpr);
  composer.setPixelRatio(dpr);
  composer.setSize(window.innerWidth, window.innerHeight);
}

function frame() {
  timer.update();
  const rawDt = timer.getDelta();
  adaptResolution(rawDt);
  const dt = Math.min(0.05, rawDt);
  const t = timer.getElapsed();
  controls.update();

  // dollhouse: hide the walls between the camera and the room
  for (const w of game.room.walls) {
    const vis = tmp.copy(camera.position).sub(w.point).dot(w.normal) > 0;
    w.group.visible = vis;
    for (const a of w.attached) a.visible = vis;
  }
  game.room.ceiling.group.visible = camera.position.y < game.level.size[1];
  for (const o of game.pipe.children) {
    const f = o.userData.face as Surface | undefined;
    if (f) o.visible = faceOf(f)?.group.visible ?? true;
  }

  if (gizmo.visible) gizmo.scale.setScalar(THREE.MathUtils.clamp(camera.position.distanceTo(gizmo.position) * (TOUCH ? 0.21 : 0.15), 0.35, 3));
  if (hoverRing.visible) hoverRing.scale.setScalar(THREE.MathUtils.clamp(camera.position.distanceTo(hoverRing.position) * 0.15, 0.8, 2));

  const ph = (t * 0.8) % 1;
  const connected = game.net.branches.map((b) => b.target);
  game.room.fixtures.forEach((fx, i) => {
    fx.marker.visible = !connected.includes(i);
    const pulse = fx.marker.getObjectByName('pulse') as THREE.Mesh;
    pulse.scale.setScalar(1 + ph * 1.6);
    (pulse.material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.8;
  });

  if (game.state !== 'build') updateWater(dt, t);

  composer.render();
  if (photoPending) {
    photoPending = false;
    const a = document.createElement('a');
    a.href = renderer.domElement.toDataURL('image/png');
    a.download = `pipemaster-${Date.now()}.png`;
    a.click();
    toast('Đã lưu ảnh!', 'good');
  }
  requestAnimationFrame(frame);
}

// debug/test hook (dev only)
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__pm = {
    solveAll(k?: number) {
      for (let i = 0; i < 8; i++) {
        const sol = solve(game.net, game.net.branch.target >= 0, k);
        if (!sol) break;
        game.net.apply(sol);
      }
      rebuild();
      return game.net.stats();
    },
    solveOne() {
      const sol = solve(game.net, game.net.branch.target >= 0);
      if (sol) game.net.apply(sol);
      rebuild();
      return !!sol;
    },
    /** screen position of the n-th free straight cell */
    cellScreen(n: number) {
      const c = game.net.freeCells()[n];
      const p = v3(c.cell).project(camera);
      return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
    },
    autoParts() {
      autoParts(game.net);
      rebuild();
      return { probs: game.net.problems(), st: game.net.stats() };
    },
    addPart(kind: PartKind, branch = 0, nth = 1) {
      const cells = game.net.freeCells().filter((c) => c.branch === branch);
      const ok = cells.length > 0 && game.net.addPart(cells[Math.min(nth, cells.length - 1)].cell, kind);
      rebuild();
      return ok;
    },
    branches: () => game.net.branches.map((b) => ({ parent: b.parent, target: b.target, n: b.pts.length, pts: b.pts.map((p) => p.join(",")).join(" ") })),
    tapInfo: (i: number) => ({ c: v3(game.level.targets[i].cell).toArray(), n: game.level.targets[i].normal }),
    extend(d: V3, steps: number) {
      const ok = game.net.extend(d, steps);
      rebuild();
      return ok;
    },
    dirs: () => game.net.allowedDirs(),
    problems: () => game.net.problems(),
    stats: () => game.net.stats(),
    openWater,
    load: loadLevel,
    count: () => LEVELS.length,
    res: () => ({ dpr, canvas: renderer.domElement.width, rt: composer.renderTarget1.width, css: window.innerWidth }),
    mem: () => ({ ...renderer.info.memory, programs: renderer.info.programs?.length }),
    screen(d: V3, dist: number) {
      const p = v3(game.net.end).addScaledVector(vec(d), dist).project(camera);
      return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
    },
    cam(x: number, y: number, z: number, tx?: number, ty?: number, tz?: number) {
      camera.position.set(x, y, z);
      if (tx !== undefined) controls.target.set(tx, ty!, tz!);
    },
  };
}

loadSurfaces().then(() => {
  const last = Number(localStorage.getItem('pipemaster.last') ?? 0);
  const first = LEVELS.findIndex((l, i) => isUnlocked(i) && !progress[l.id]);
  const start = Number.isFinite(last) && last < LEVELS.length && (last < 0 || isUnlocked(last)) ? last : Math.max(0, first);
  loadLevel(start);
  $('loading').remove();
  frame();
});
