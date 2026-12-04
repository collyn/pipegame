import * as THREE from 'three';
import { type Box, type FixtureKind, type LevelDef, type Obstacle, type Target, type V3, GRID, PIPE_R, toWorld } from './logic';
import { M } from './materials';
import { labelTexture, pbrMaterial, surfaces } from './textures';

export interface WallFace {
  group: THREE.Group;
  normal: THREE.Vector3; // into the room
  point: THREE.Vector3;
  attached: THREE.Object3D[]; // wall-mounted decor hidden together with the wall
}

export interface FixtureFx {
  kind: FixtureKind;
  /** Where water comes out of the fixture and where it lands. */
  spout: THREE.Vector3;
  basinY: number;
  spray: boolean; // shower head instead of a single stream
  basinFill?: THREE.Mesh; // water surface in sink / bucket / washer porthole
  washerDrum?: THREE.Object3D;
  marker: THREE.Group;
  /** bib taps: the bracket and the in-wall mounting, shown depending on how the pipe arrives */
  bib?: { hub: THREE.Object3D; wall: THREE.Object3D; hubHead: THREE.Object3D; hubNozzle: THREE.Object3D; wallNozzle: THREE.Object3D };
}

export interface RoomBuild {
  group: THREE.Group;
  walls: WallFace[];
  ceiling: WallFace;
  inletWheel?: THREE.Object3D;
  gaugeNeedle?: THREE.Object3D;
  fixtures: FixtureFx[];
  /** drain levels: the water in the source sink */
  drainBasin?: THREE.Mesh;
}

const v = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

function boxMesh(min: V3, max: V3, mat: THREE.Material, cast = true) {
  const s = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const m = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2]), mat);
  m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}

/** Outward normal (horizontal) of the face of a box that faces into the room. */
function frontOf(b: Box, size: V3): V3 {
  const touches: { axis: 0 | 2; sign: number; extent: number }[] = [];
  for (const axis of [0, 2] as const) {
    const ext = b.max[axis] - b.min[axis];
    if (b.min[axis] <= 0.001) touches.push({ axis, sign: 1, extent: ext });
    if (b.max[axis] >= size[axis] - 0.001) touches.push({ axis, sign: -1, extent: ext });
  }
  if (touches.length) {
    touches.sort((a, c) => a.extent - c.extent);
    const t = touches[0];
    return t.axis === 0 ? [t.sign, 0, 0] : [0, 0, t.sign];
  }
  const cx = (b.min[0] + b.max[0]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  return b.max[0] - b.min[0] < b.max[2] - b.min[2] ? [Math.sign(size[0] / 2 - cx) || 1, 0, 0] : [0, 0, Math.sign(size[2] / 2 - cz) || 1];
}

/**
 * Local frame for a wall-mounted item: returns a group positioned on the
 * front face centre, with +Z pointing out of the face and +X along the face.
 */
function faceFrame(b: Box, n: V3) {
  const g = new THREE.Group();
  const c = v([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
  if (n[0] > 0) c.x = b.max[0];
  if (n[0] < 0) c.x = b.min[0];
  if (n[2] > 0) c.z = b.max[2];
  if (n[2] < 0) c.z = b.min[2];
  g.position.copy(c);
  g.lookAt(c.clone().add(v(n)));
  const width = n[0] !== 0 ? b.max[2] - b.min[2] : b.max[0] - b.min[0];
  const depth = n[0] !== 0 ? b.max[0] - b.min[0] : b.max[2] - b.min[2];
  return { g, width, height: b.max[1] - b.min[1], depth };
}

// ───────────────────────── shell ─────────────────────────

function buildShell(level: LevelDef, root: THREE.Group) {
  const [W, H, D] = level.size;
  const S = surfaces();
  const walls: WallFace[] = [];
  const band = 1.1;

  const wallDefs: { len: number; pos: THREE.Vector3; rotY: number; normal: THREE.Vector3 }[] = [
    { len: W, pos: new THREE.Vector3(W / 2, 0, 0), rotY: 0, normal: new THREE.Vector3(0, 0, 1) },
    { len: W, pos: new THREE.Vector3(W / 2, 0, D), rotY: Math.PI, normal: new THREE.Vector3(0, 0, -1) },
    { len: D, pos: new THREE.Vector3(0, 0, D / 2), rotY: Math.PI / 2, normal: new THREE.Vector3(1, 0, 0) },
    { len: D, pos: new THREE.Vector3(W, 0, D / 2), rotY: -Math.PI / 2, normal: new THREE.Vector3(-1, 0, 0) },
  ];
  for (const wd of wallDefs) {
    const g = new THREE.Group();
    g.position.copy(wd.pos);
    g.rotation.y = wd.rotY;
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(wd.len, H - band), pbrMaterial(S.plaster, wd.len, H - band, 2.5, { color: 0xe4e4dc }));
    upper.position.y = band + (H - band) / 2;
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(wd.len, band), pbrMaterial(S.plaster, wd.len, band, 2.5, { color: 0x86a08e, roughness: 0.75 }));
    lower.position.y = band / 2;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(wd.len, 0.03, 0.012), M.skirting);
    rail.position.set(0, band, 0.006);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(wd.len, 0.1, 0.015), M.skirting);
    skirt.position.set(0, 0.05, 0.0075);
    for (const m of [upper, lower, rail, skirt]) {
      m.receiveShadow = true;
      g.add(m);
    }
    root.add(g);
    walls.push({ group: g, normal: wd.normal, point: wd.pos.clone().setY(H / 2), attached: [] });
  }

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), pbrMaterial(S.floor, W, D, 3, { envMapIntensity: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(W / 2, 0, D / 2);
  floor.receiveShadow = true;
  root.add(floor);

  // yellow safety line along the floor
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd9a821, roughness: 0.6 });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(W - 1.2, 0.08), lineMat);
  line.rotation.x = -Math.PI / 2;
  line.position.set(W / 2, 0.002, D - 0.6);
  line.receiveShadow = true;
  root.add(line);

  // slab under the room, so the dollhouse cut looks solid
  const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.3, D + 0.3), new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.9 }));
  slab.position.set(W / 2, -0.151, D / 2);
  root.add(slab);

  const ceilG = new THREE.Group();
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), pbrMaterial(S.concrete, W, D, 2.5));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(W / 2, H, D / 2);
  ceil.receiveShadow = true;
  ceilG.add(ceil);
  root.add(ceilG);

  return { walls, ceiling: { group: ceilG, normal: new THREE.Vector3(0, -1, 0), point: new THREE.Vector3(W / 2, H, D / 2), attached: [] } };
}

// ───────────────────────── lights ─────────────────────────

function buildLights(level: LevelDef, root: THREE.Group) {
  const H = level.size[1];
  for (const [x, z] of level.lights) {
    const fixture = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.06, 0.24), M.lampHousing);
    housing.position.y = -0.03;
    fixture.add(housing);
    for (const dz of [-0.05, 0.05]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.15, 10), M.lampTube);
      tube.rotation.z = Math.PI / 2;
      tube.position.set(0, -0.075, dz);
      fixture.add(tube);
    }
    for (const dx of [-0.55, 0.55]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12), M.steel);
      rod.position.set(dx, 0.03, 0);
      fixture.add(rod);
    }
    fixture.position.set(x, H - 0.09, z);
    root.add(fixture);

    const spot = new THREE.SpotLight(0xfff6ea, 22, 0, Math.PI / 2.3, 0.9, 1.6);
    spot.position.set(x, H - 0.2, z);
    spot.target.position.set(x, 0, z);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0004;
    spot.shadow.normalBias = 0.02;
    spot.shadow.camera.near = 0.1;
    root.add(spot, spot.target);

    const area = new THREE.RectAreaLight(0xeef4ff, 5, 1.2, 0.2);
    area.position.set(x, H - 0.16, z);
    area.lookAt(x, 0, z);
    root.add(area);
  }
}

// ───────────────────────── obstacles ─────────────────────────

function buildObstacle(o: Obstacle, level: LevelDef): THREE.Object3D {
  const b = o.box;
  const S = surfaces();
  const n = frontOf(b, level.size);
  const g = new THREE.Group();
  switch (o.kind) {
    case 'beam':
    case 'column': {
      const s = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      const big = Math.max(...s);
      g.add(boxMesh(b.min, b.max, pbrMaterial(S.concrete, big, 1, 2.5)));
      return g;
    }
    case 'duct': {
      g.add(boxMesh(b.min, b.max, M.galvanized));
      const len = b.max[0] - b.min[0];
      for (let x = b.min[0] + 0.5; x < b.max[0]; x += 1.0) {
        g.add(boxMesh([x - 0.02, b.min[1] - 0.012, b.min[2] - 0.012], [x + 0.02, b.max[1] + 0.012, b.max[2] + 0.012], M.galvanized));
      }
      // hangers to the ceiling
      for (let x = b.min[0] + 1; x < b.min[0] + len; x += 2) {
        for (const z of [b.min[2] + 0.04, b.max[2] - 0.04]) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, level.size[1] - b.max[1]), M.steel);
          rod.position.set(x, (level.size[1] + b.max[1]) / 2, z);
          g.add(rod);
        }
      }
      return shadowed(g);
    }
    case 'cabinet': {
      g.add(boxMesh(b.min, b.max, M.lockerPaint));
      const f = faceFrame(b, n);
      for (let i = 1; i < 3; i++) {
        const groove = new THREE.Mesh(new THREE.BoxGeometry(0.008, f.height - 0.06, 0.004), M.frameDark);
        groove.position.set(-f.width / 2 + (f.width / 3) * i, 0, 0.002);
        f.g.add(groove);
      }
      for (let i = 0; i < 3; i++) {
        const cx = -f.width / 2 + (f.width / 3) * (i + 0.5);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.025), M.chrome);
        handle.position.set(cx + f.width / 6 - 0.05, 0.05, 0.012);
        f.g.add(handle);
        for (let k = 0; k < 4; k++) {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(f.width / 3 - 0.12, 0.012, 0.004), M.frameDark);
          vent.position.set(cx, f.height / 2 - 0.15 - k * 0.035, 0.002);
          f.g.add(vent);
        }
      }
      g.add(f.g);
      return shadowed(g);
    }
    case 'door': {
      const f = faceFrame(b, n);
      const fw = 0.06;
      const frameL = new THREE.Mesh(new THREE.BoxGeometry(fw, f.height, 0.1), M.frameDark);
      frameL.position.set(-f.width / 2 + fw / 2, 0, 0);
      const frameR = frameL.clone();
      frameR.position.x = f.width / 2 - fw / 2;
      const frameT = new THREE.Mesh(new THREE.BoxGeometry(f.width, fw, 0.1), M.frameDark);
      frameT.position.set(0, f.height / 2 - fw / 2, 0);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(f.width - fw * 2, f.height - fw, 0.045), M.doorPaint);
      slab.position.set(0, -fw / 2, 0.0);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.05), M.darkGlass);
      win.position.set(0, 0.35, 0.002);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, f.width * 0.6), M.chrome);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, -0.05, 0.06);
      const kick = new THREE.Mesh(new THREE.BoxGeometry(f.width - fw * 2, 0.25, 0.05), M.aluminium);
      kick.position.set(0, -f.height / 2 + 0.15, 0.002);
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.14, 0.04),
        new THREE.MeshStandardMaterial({ map: labelTexture('LỐI RA', '#0d7a3b', '#ffffff'), emissive: 0xffffff, emissiveMap: labelTexture('LỐI RA', '#0d7a3b', '#ffffff'), emissiveIntensity: 1.4 }),
      );
      sign.position.set(0, f.height / 2 + 0.16, 0.02);
      f.g.add(frameL, frameR, frameT, slab, win, bar, kick, sign);
      g.add(f.g);
      return shadowed(g);
    }
    case 'window': {
      const f = faceFrame(b, n);
      const backlight = new THREE.Mesh(
        new THREE.PlaneGeometry(f.width - 0.1, f.height - 0.1),
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xcfe6ee, emissiveIntensity: 1.3 }),
      );
      backlight.position.z = -f.depth + 0.003;
      const fw = 0.06;
      const parts: THREE.Mesh[] = [backlight];
      const mk = (w: number, h: number, x: number, y: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, f.depth), M.aluminium);
        m.position.set(x, y, -f.depth / 2);
        parts.push(m);
      };
      mk(f.width, fw, 0, f.height / 2 - fw / 2);
      mk(f.width, fw, 0, -f.height / 2 + fw / 2);
      mk(fw, f.height, -f.width / 2 + fw / 2, 0);
      mk(fw, f.height, f.width / 2 - fw / 2, 0);
      const panes = Math.max(2, Math.round(f.width / 1.2));
      for (let i = 1; i < panes; i++) mk(0.04, f.height, -f.width / 2 + (f.width / panes) * i, 0);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(f.width - 0.1, f.height - 0.1), M.glass);
      glass.position.z = -f.depth / 2;
      parts.push(glass);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(f.width + 0.1, 0.04, f.depth + 0.12), pbrMaterial(S.concrete, 2, 1, 2));
      sill.position.set(0, -f.height / 2 - 0.02, 0.06);
      parts.push(sill);
      f.g.add(...parts);
      g.add(f.g);
      shadowed(g);
      glass.castShadow = false;
      backlight.castShadow = false;
      return g;
    }
    case 'panel': {
      g.add(boxMesh(b.min, b.max, new THREE.MeshStandardMaterial({ color: 0x9ea3a2, metalness: 0.4, roughness: 0.45 })));
      const f = faceFrame(b, n);
      const lbl = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.09),
        new THREE.MeshStandardMaterial({ map: labelTexture('⚡ NGUY HIỂM', '#f2c218', '#111', 256, 96, 'bold 34px sans-serif'), roughness: 0.5 }),
      );
      lbl.position.set(0, f.height / 2 - 0.12, 0.003);
      const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.02, 12), M.chrome);
      lock.rotation.x = Math.PI / 2;
      lock.position.set(f.width / 2 - 0.08, 0, 0.01);
      const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, level.size[1] - b.max[1]), M.galvanized);
      conduit.position.set(0, (level.size[1] - b.max[1]) / 2 + f.height / 2, -f.depth / 2 + 0.04);
      f.g.add(lbl, lock, conduit);
      g.add(f.g);
      return shadowed(g);
    }
    case 'hosebox': {
      g.add(boxMesh(b.min, b.max, M.redPaint));
      const f = faceFrame(b, n);
      const lbl = new THREE.Mesh(
        new THREE.PlaneGeometry(f.width * 0.8, 0.1),
        new THREE.MeshStandardMaterial({ map: labelTexture('VÒI CHỮA CHÁY', '#b3221c', '#fff', 512, 96, 'bold 42px sans-serif') }),
      );
      lbl.position.set(0, f.height / 2 - 0.1, 0.003);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(f.width * 0.7, f.height * 0.5), M.darkGlass);
      win.position.set(0, -0.06, 0.003);
      f.g.add(lbl, win);
      g.add(f.g);
      return shadowed(g);
    }
    case 'heater': {
      const cx = (b.min[0] + b.max[0]) / 2;
      const cz = (b.min[2] + b.max[2]) / 2;
      const h = b.max[1] - b.min[1];
      const r = Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2 - 0.01;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r, 8, 24), M.whiteAppliance);
      body.position.set(cx, b.min[1] + h / 2, cz);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.35, 0.012, 8, 24), M.chrome);
      ring.position.set(cx + n[0] * r, b.min[1] + h * 0.6, cz + n[2] * r);
      ring.lookAt(ring.position.clone().add(v(n)));
      const dial = new THREE.Mesh(new THREE.CircleGeometry(r * 0.33, 24), new THREE.MeshStandardMaterial({ color: 0x1f8fd6, roughness: 0.3 }));
      dial.position.copy(ring.position).addScaledVector(v(n), 0.002);
      dial.lookAt(dial.position.clone().add(v(n)));
      g.add(body, ring, dial);
      for (const dx of [-0.07, 0.07]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3), dx < 0 ? M.redPaint : M.chrome);
        const off = new THREE.Vector3(n[2] !== 0 ? dx : 0, 0, n[0] !== 0 ? dx : 0);
        p.position.set(cx + off.x, b.min[1] - 0.05, cz + off.z);
        g.add(p);
      }
      return shadowed(g);
    }
    case 'washer': {
      g.add(boxMesh(b.min, b.max, M.whiteAppliance));
      const f = faceFrame(b, n);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 12, 40), M.chrome);
      ring.position.set(0, -0.05, 0.015);
      const door = new THREE.Mesh(new THREE.CircleGeometry(0.19, 40), M.darkGlass);
      door.position.set(0, -0.05, 0.03);
      const drum = new THREE.Group();
      const drumBack = new THREE.Mesh(new THREE.CircleGeometry(0.18, 32), new THREE.MeshStandardMaterial({ color: 0x8d9296, metalness: 0.9, roughness: 0.35 }));
      drum.add(drumBack);
      for (let i = 0; i < 3; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.02), M.steel);
        fin.position.set(Math.cos((i * 2 * Math.PI) / 3) * 0.1, Math.sin((i * 2 * Math.PI) / 3) * 0.1, 0.01);
        fin.rotation.z = (i * 2 * Math.PI) / 3 + Math.PI / 2;
        drum.add(fin);
      }
      drum.position.set(0, -0.05, 0.008);
      drum.name = 'drum';
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(0.18, 32),
        new THREE.MeshStandardMaterial({ color: 0x4aa8e8, transparent: true, opacity: 0, roughness: 0.1, emissive: 0x0d3e66, emissiveIntensity: 0.6 }),
      );
      water.position.set(0, -0.05, 0.02);
      water.name = 'water';
      const panel = new THREE.Mesh(new THREE.BoxGeometry(f.width - 0.04, 0.1, 0.01), new THREE.MeshStandardMaterial({ color: 0xd8d8d6, roughness: 0.4 }));
      panel.position.set(0, f.height / 2 - 0.07, 0.005);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 24), M.chrome);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(f.width / 2 - 0.12, f.height / 2 - 0.07, 0.015);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.04), new THREE.MeshStandardMaterial({ color: 0x000, emissive: 0x39d3ff, emissiveIntensity: 1.5 }));
      screen.position.set(-0.05, f.height / 2 - 0.07, 0.011);
      f.g.add(ring, door, drum, water, panel, knob, screen);
      g.add(f.g);
      return shadowed(g);
    }
    case 'mirror': {
      const f = faceFrame(b, n);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(f.width - 0.04, f.height - 0.04), new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 0.9, roughness: 0.05, envMapIntensity: 2.5 }));
      glass.position.z = 0.001;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(f.width, f.height, 0.02), M.aluminium);
      frame.position.z = -0.01;
      f.g.add(frame, glass);
      g.add(f.g);
      return g;
    }
    case 'toilet': {
      const f = faceFrame(b, n);
      // f.g: +Z out of the wall, origin at the front face centre → move origin back to the wall
      const root = new THREE.Group();
      root.position.set(0, -f.height / 2, -f.depth);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(f.width * 0.9, 0.38, 0.18), M.ceramic);
      tank.position.set(0, 0.62, 0.1);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(f.width * 0.94, 0.03, 0.2), M.ceramic);
      lid.position.set(0, 0.82, 0.1);
      const bowlProf = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.12, 0.0), new THREE.Vector2(0.15, 0.2), new THREE.Vector2(0.2, 0.38), new THREE.Vector2(0.19, 0.4), new THREE.Vector2(0.0, 0.4)];
      const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProf, 32), M.ceramic);
      bowl.scale.set(1, 1, 1.35);
      bowl.position.set(0, 0, 0.42);
      const seat = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 10, 32), M.ceramic);
      seat.rotation.x = Math.PI / 2;
      seat.scale.set(1, 1.3, 1);
      seat.position.set(0, 0.415, 0.43);
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 16), M.chrome);
      btn.position.set(0, 0.84, 0.1);
      root.add(tank, lid, bowl, seat, btn);
      f.g.add(root);
      g.add(f.g);
      return shadowed(g);
    }
    case 'shelf': {
      const s = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      for (let i = 0; i < 3; i++) {
        const y = b.min[1] + (s[1] / 2) * i;
        g.add(boxMesh([b.min[0], y, b.min[2]], [b.max[0], y + 0.025, b.max[2]], M.wood));
      }
      const f = faceFrame(b, n);
      const colors = [0x2a7fd4, 0xe8e8e8, 0xf07a1a, 0x5bbf4a, 0xd43a6a];
      for (let i = 0; i < 6; i++) {
        const h = 0.18 + (i % 3) * 0.05;
        const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, h, 16), M.plastic(colors[i % colors.length]));
        bottle.position.set(-f.width / 2 + 0.12 + i * ((f.width - 0.24) / 5), -f.height / 2 + 0.025 + h / 2 + (i >= 3 ? f.height / 2 : 0), -f.depth / 2 + 0.15);
        f.g.add(bottle);
      }
      g.add(f.g);
      return shadowed(g);
    }
  }
  return g;
}

// ───────────────────────── inlet & fixtures ─────────────────────────

function buildInlet(level: LevelDef, root: THREE.Group) {
  const wall = v(toWorld(level.inlet.cell));
  const n = v(level.inlet.normal);
  const g = new THREE.Group();
  g.position.copy(wall);
  g.lookAt(wall.clone().add(n)); // local +Z = out of the wall
  // wall flange
  const flange = new THREE.Mesh(new THREE.CylinderGeometry(PIPE_R * 2.2, PIPE_R * 2.2, 0.02, 32), M.castIron);
  flange.rotation.x = Math.PI / 2;
  flange.position.z = 0.01;
  // gate valve body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(PIPE_R * 1.6, PIPE_R * 1.6, 0.09, 24), M.castIron);
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.12;
  const bonnet = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.1, 16), M.castIron);
  // bonnet points up when the pipe is horizontal, sideways when vertical
  const up = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const upLocal = up.clone().applyQuaternion(g.quaternion.clone().invert());
  bonnet.position.set(0, 0, 0.12).addScaledVector(upLocal, 0.08);
  bonnet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), upLocal);
  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.009, 10, 36), M.redPaint);
  wheel.add(rim);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15), M.redPaint);
    spoke.rotation.z = (i * Math.PI) / 4;
    wheel.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 12), M.redPaint);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  const wheelHolder = new THREE.Group();
  wheelHolder.position.set(0, 0, 0.12).addScaledVector(upLocal, 0.14);
  wheelHolder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), upLocal);
  wheelHolder.add(wheel);
  // pressure gauge on a small riser
  const gauge = new THREE.Group();
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.07), M.brass);
  riser.position.y = 0.035;
  const caseM = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.025, 32), M.chrome);
  caseM.rotation.x = Math.PI / 2;
  caseM.position.y = 0.11;
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.04, 32),
    new THREE.MeshStandardMaterial({ map: labelTexture('bar', '#f4f4f0', '#333', 128, 128, '22px sans-serif'), roughness: 0.3 }),
  );
  face.position.set(0, 0.11, 0.0131);
  const needle = new THREE.Group();
  const nm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.034, 0.002), M.redPaint);
  nm.position.y = 0.015;
  needle.add(nm);
  needle.position.set(0, 0.11, 0.015);
  needle.rotation.z = 2.2;
  gauge.add(riser, caseM, face, needle);
  gauge.position.set(0, 0, 0.2);
  gauge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), upLocal);
  // sign on the wall
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.1),
    new THREE.MeshStandardMaterial({ map: labelTexture('VAN TỔNG', '#1d4f91', '#fff', 256, 80, 'bold 38px sans-serif'), roughness: 0.4 }),
  );
  sign.position.set(0, 0, 0.004).addScaledVector(upLocal, 0.33);
  g.add(flange, body, bonnet, wheelHolder, gauge, sign);
  root.add(shadowed(g));
  return { wheel, needle };
}

interface FixtureOpts {
  noSupply?: boolean; // drain source sink: no angle valve / hose
}

/** Wall-mounted sink. Group origin on the wall at the supply point, +Z out, +Y up. */
function buildSink(g: THREE.Group, opts: FixtureOpts) {
  const top = 0.42;
  const prof = [
    new THREE.Vector2(0.0, 0.2),
    new THREE.Vector2(0.05, 0.19),
    new THREE.Vector2(0.17, 0.215),
    new THREE.Vector2(0.24, 0.27),
    new THREE.Vector2(0.27, 0.36),
    new THREE.Vector2(0.28, top),
    new THREE.Vector2(0.265, top + 0.005),
    new THREE.Vector2(0.25, 0.39),
    new THREE.Vector2(0.22, 0.3),
    new THREE.Vector2(0.15, 0.25),
    new THREE.Vector2(0.04, 0.235),
    new THREE.Vector2(0.0, 0.235),
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), M.ceramic);
  bowl.scale.set(1, 1, 0.85);
  bowl.position.set(0, 0, 0.27);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.06), M.ceramic);
  back.position.set(0, 0.33, 0.03);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.08), M.ceramic);
  deck.position.set(0, top - 0.005, 0.06);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.17, 20), M.chrome);
  col.position.set(0, top + 0.085, 0.07);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.16, 16), M.chrome);
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, top + 0.16, 0.14);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.03, 16), M.chrome);
  nozzle.position.set(0, top + 0.145, 0.215);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.09), M.chrome);
  lever.position.set(0, top + 0.18, 0.04);
  lever.rotation.x = -0.4;
  g.add(bowl, back, deck, col, neck, nozzle, lever);
  if (!opts.noSupply) {
    // drain trap (the U-bend from the reference video)
    const trapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.2, 0.27),
      new THREE.Vector3(0, 0.125, 0.27),
      new THREE.Vector3(0, 0.092, 0.235),
      new THREE.Vector3(0, 0.12, 0.175),
      new THREE.Vector3(0, 0.155, 0.1),
      new THREE.Vector3(0, 0.155, 0.0),
    ]);
    // (kept above the supply pipe, which runs into the wall at y = 0)
    const trap = new THREE.Mesh(new THREE.TubeGeometry(trapCurve, 40, 0.016, 12), M.chrome);
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.058, 0.06),
      new THREE.Vector3(0.045, 0.095, 0.07),
      new THREE.Vector3(0.08, 0.18, 0.09),
      new THREE.Vector3(0.04, 0.32, 0.09),
      new THREE.Vector3(0, top, 0.075),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 30, 0.006, 8), M.steel);
    g.add(trap, hose);
  } else {
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 16), M.chrome);
    tail.position.set(0, 0.17, 0.27);
    g.add(tail);
  }
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.2, 32),
    new THREE.MeshPhysicalMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0, roughness: 0.02, clearcoat: 1 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.scale.set(1, 0.85, 1);
  water.position.set(0, 0.25, 0.27);
  g.add(water);
  return { water, spoutLocal: new THREE.Vector3(0, top + 0.13, 0.215), basinLocalY: 0.24 };
}

function angleValve(g: THREE.Group) {
  const escutcheon = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.01, 24), M.chrome);
  escutcheon.rotation.x = Math.PI / 2;
  escutcheon.position.z = 0.005;
  const valve = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), M.chrome);
  valve.position.z = 0.06;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.012), M.chrome);
  handle.position.set(0, 0, 0.095);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04), M.chrome);
  stem.rotation.x = Math.PI / 2;
  stem.position.z = 0.08;
  g.add(escutcheon, valve, handle, stem);
}

/** Chrome angle valve clamped on the supply pipe's end, outlet up for the tap hose. */
function supplyValve(g: THREE.Group) {
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 32), M.chrome);
  rose.rotation.x = Math.PI / 2;
  rose.position.z = 0.005;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.075, 24), M.chrome);
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.055;
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.018, 6), M.chrome);
  nut.rotation.x = Math.PI / 2;
  nut.position.z = 0.1;
  const outlet = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.03, 16), M.chrome);
  outlet.position.set(0, 0.048, 0.06);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 12), M.chrome);
  spindle.rotation.z = Math.PI / 2;
  spindle.position.set(-0.052, 0, 0.055);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 6), M.chrome);
  knob.rotation.z = Math.PI / 2;
  knob.position.set(-0.07, 0, 0.055);
  g.add(rose, body, nut, outlet, spindle, knob);
}

function makeMarker(at: THREE.Vector3, n: THREE.Vector3) {
  const marker = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x3fe0ff, transparent: true, opacity: 0.85, depthTest: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 8, 40), ringMat);
  marker.add(ring);
  const ring2 = ring.clone();
  ring2.material = ringMat.clone();
  ring2.name = 'pulse';
  marker.add(ring2);
  marker.position.copy(at);
  marker.lookAt(at.clone().add(n));
  ring.renderOrder = ring2.renderOrder = 10;
  return marker;
}

/**
 * Brass bib tap in the fixture frame (origin on the wall at the port, +Z into the room).
 * 'hub': on a galvanized bracket one cell out, the supply pipe ends in its hub.
 * 'wall': screwed into a wall outlet through a rose, on an extension long enough to reach the bucket.
 * The washer valve has a short hose outlet instead of a spout, with the hose to the machine.
 */
function bibTap(washer: boolean, mount: 'hub' | 'wall', wallY: number) {
  const g = new THREE.Group();
  // the tap itself, pivoting about the hub's vertical axis (it turns sideways when the pipe comes in from the front)
  const head = new THREE.Group();
  const hz = mount === 'hub' ? GRID : 0.1; // where the tap body starts
  head.position.z = hz;
  g.add(head);
  const H = (o: THREE.Object3D) => (o.position.z -= hz, head.add(o), o);
  if (mount === 'hub') {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.012), M.galvanized);
    plate.position.z = 0.006;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, hz - 0.03), M.galvanized);
    arm.position.set(0, -0.045, (hz - 0.03) / 2);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05, 0.03), M.galvanized);
    strut.position.set(0, -0.025, hz - 0.03);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.043, 24, 16), M.brass);
    ball.position.z = hz;
    g.add(plate, arm, strut, ball);
  } else {
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 28), M.chrome);
    rose.rotation.x = Math.PI / 2;
    rose.position.z = 0.005;
    const nipple = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, hz, 16), M.brass);
    nipple.rotation.x = Math.PI / 2;
    nipple.position.z = hz / 2;
    g.add(rose, nipple);
  }
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.08, 20), M.brass);
  body.rotation.x = Math.PI / 2;
  body.position.z = hz + 0.06;
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.018, 6), M.brass);
  nut.rotation.x = Math.PI / 2;
  nut.position.z = hz + 0.03;
  const bonnet = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.03, 6), M.brass);
  bonnet.position.set(0, 0.04, hz + 0.07);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.025, 10), M.steel);
  spindle.position.set(0, 0.065, hz + 0.07);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.013, 0.016), washer ? M.plastic(0x1d5fb4) : M.redPaint);
  lever.position.set(0.03, 0.078, hz + 0.07);
  [body, nut, bonnet, spindle, lever].forEach(H);
  const tip = washer ? new THREE.Vector3(0, -0.075, hz + 0.08) : new THREE.Vector3(0, -0.13, hz + 0.115);
  const spoutCurve = washer
    ? new THREE.LineCurve3(new THREE.Vector3(0, -0.01, hz + 0.08), tip)
    : new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.01, hz + 0.08),
        new THREE.Vector3(0, -0.07, hz + 0.085),
        new THREE.Vector3(0, -0.1, hz + 0.105),
        tip,
      ]);
  const spout = new THREE.Mesh(new THREE.TubeGeometry(spoutCurve, 16, 0.015, 14), M.brass);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 16), M.brass);
  nozzle.position.copy(tip);
  spout.position.z = 0;
  spout.geometry.translate(0, 0, -hz);
  head.add(spout);
  H(nozzle);
  if (washer) {
    // fill hose down behind the machine
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, tip.y - 0.01, tip.z),
      new THREE.Vector3(0, -0.16, tip.z - 0.02),
      new THREE.Vector3(0.05, -0.22, 0.12),
      new THREE.Vector3(0.02, -0.15 - (wallY - 0.85), 0.06),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 30, 0.012, 10).translate(0, 0, -hz), new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.6 }));
    head.add(hose);
  }
  return { group: g, head, nozzle };
}

/** Where the water leaves a bib tap's nozzle (world). */
export function bibSpout(nozzle: THREE.Object3D) {
  nozzle.updateWorldMatrix(true, false);
  return nozzle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -0.012, 0));
}

function buildFixture(level: LevelDef, t: Target, root: THREE.Group, washerDrums: THREE.Object3D[]): FixtureFx {
  const wall = v(toWorld(t.cell));
  const n = v(t.normal);
  const roomCell = v(toWorld([t.cell[0] + t.normal[0], t.cell[1] + t.normal[1], t.cell[2] + t.normal[2]]));
  const g = new THREE.Group();
  g.position.copy(wall);
  g.lookAt(wall.clone().add(n)); // local +Z out of the wall, +Y up (walls are vertical)
  root.add(g);
  g.updateMatrixWorld(true);
  const toWorldPt = (x: number, y: number, z: number) => g.localToWorld(new THREE.Vector3(x, y, z));
  const fx: FixtureFx = { kind: t.fixture, spout: new THREE.Vector3(), basinY: 0, spray: false, marker: makeMarker(roomCell, n) };
  root.add(fx.marker);

  if (t.fixture === 'stack') {
    // Ø110 soil stack from floor to ceiling with a side inlet facing the room
    const H = level.size[1];
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, H, 32), M.pvcGray);
    stack.position.set(wall.x, H / 2, wall.z);
    root.add(stack);
    for (const y of [0.05, wall.y - 0.12, wall.y + 0.12, H - 0.05]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.07, 32), M.pvcGray);
      c.position.set(wall.x, y, wall.z);
      root.add(c);
    }
    const inlet = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.13, 24), M.pvcGray);
    inlet.position.set(0, 0, 0.1);
    inlet.rotation.x = Math.PI / 2;
    g.add(inlet);
    // clamp brackets to the nearest wall
    const lbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.07),
      new THREE.MeshStandardMaterial({ map: labelTexture('THOÁT', '#5a6066', '#fff', 192, 64, 'bold 34px sans-serif') }),
    );
    lbl.position.set(0, 0.5, 0.058);
    g.add(lbl);
    shadowed(root);
    fx.basinY = 0;
    return fx;
  }

  if (t.fixture === 'shower') angleValve(g);

  if (t.fixture === 'sink') {
    supplyValve(g);
    const s = buildSink(g, {});
    fx.spout = toWorldPt(s.spoutLocal.x, s.spoutLocal.y, s.spoutLocal.z);
    fx.basinY = toWorldPt(0, s.basinLocalY, 0).y;
    fx.basinFill = s.water;
  } else if (t.fixture === 'shower') {
    const mixer = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.06), M.chrome);
    mixer.position.set(0, 0.12, 0.05);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 20), M.chrome);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(0.05, 0.12, 0.09);
    const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.05, 16), M.chrome);
    riser.position.set(0, 0.7, 0.05);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.3, 16), M.chrome);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(0, 1.22, 0.2);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), M.chrome);
    elbow.position.set(0, 1.22, 0.05);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.025, 32), M.chrome);
    head.position.set(0, 1.2, 0.35);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.095, 32), new THREE.MeshStandardMaterial({ color: 0x30353a, metalness: 0.6, roughness: 0.4 }));
    face.rotation.x = Math.PI / 2;
    face.position.set(0, 1.187, 0.35);
    const pipeUp = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 12), M.chrome);
    pipeUp.position.set(0, 0.06, 0.05);
    g.add(mixer, knob, riser, arm, elbow, head, face, pipeUp);
    // floor drain grate under the head
    const gp = toWorldPt(0, 0, 0.35);
    const grate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.004, 0.16), M.steel);
    grate.position.set(gp.x, 0.002, gp.z);
    grate.receiveShadow = true;
    root.add(grate);
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 40),
      new THREE.MeshPhysicalMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0, roughness: 0.02, clearcoat: 1, metalness: 0.2 }),
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(gp.x, 0.004, gp.z);
    root.add(puddle);
    fx.spout = toWorldPt(0, 1.18, 0.35);
    fx.basinY = 0.01;
    fx.spray = true;
    fx.basinFill = puddle;
  } else {
    // Bib tap, in two mountings: on a wall bracket one cell out when the supply arrives exposed
    // (the pipe ends in the tap's hub), or screwed into a wall outlet when it arrives inside the wall.
    const washer = t.fixture === 'washer';
    const hub = bibTap(washer, 'hub', wall.y);
    const onWall = bibTap(washer, 'wall', wall.y);
    g.add(hub.group, onWall.group);
    fx.bib = { hub: hub.group, wall: onWall.group, hubHead: hub.head, hubNozzle: hub.nozzle, wallNozzle: onWall.nozzle };
    fx.spout = bibSpout(hub.nozzle);
    if (t.fixture === 'tap') {
      const bucketProf = [new THREE.Vector2(0, 0), new THREE.Vector2(0.13, 0), new THREE.Vector2(0.16, 0.3), new THREE.Vector2(0.155, 0.3), new THREE.Vector2(0.125, 0.01), new THREE.Vector2(0, 0.01)];
      const bucket = new THREE.Mesh(new THREE.LatheGeometry(bucketProf, 32), new THREE.MeshStandardMaterial({ color: 0x2c6fb8, roughness: 0.5, side: THREE.DoubleSide }));
      const bp = toWorldPt(0, 0, GRID + 0.08); // under the spout
      bucket.position.set(bp.x, 0, bp.z);
      root.add(shadowed(bucket));
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(0.14, 32),
        new THREE.MeshPhysicalMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0, roughness: 0.02, clearcoat: 1 }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.set(bp.x, 0.02, bp.z);
      root.add(water);
      fx.basinY = 0.04;
      fx.basinFill = water;
    } else {
      let nearest: THREE.Object3D | undefined;
      let best = Infinity;
      for (const d of washerDrums) {
        const dd = d.getWorldPosition(new THREE.Vector3()).distanceTo(wall);
        if (dd < best) {
          best = dd;
          nearest = d;
        }
      }
      fx.washerDrum = nearest;
      fx.basinY = 0.9;
      if (nearest) fx.basinFill = nearest.parent!.getObjectByName('water') as THREE.Mesh;
    }
  }
  shadowed(g);
  return fx;
}

/** Drain levels: the sink whose waste outlet is the inlet (vertical port). */
function buildDrainSource(level: LevelDef, root: THREE.Group) {
  const f = level.inlet.facing!;
  const top = v(toWorld(level.inlet.cell)); // top of the waste stub
  const wall = new THREE.Vector3(f[0] > 0 ? 0 : f[0] < 0 ? level.size[0] : top.x, 0, f[2] > 0 ? 0 : f[2] < 0 ? level.size[2] : top.z);
  const g = new THREE.Group();
  g.position.set(wall.x, top.y - 0.19, wall.z);
  g.lookAt(g.position.clone().add(v(f)));
  root.add(g);
  const s = buildSink(g, { noSupply: true });
  const mat = s.water.material as THREE.MeshPhysicalMaterial;
  mat.opacity = 0.75;
  s.water.position.y = 0.36;
  // a cold-water angle valve and hose so the sink looks plumbed
  const supply = new THREE.Group();
  supply.position.set(0.18, 0.12, 0);
  angleValve(supply);
  g.add(supply);
  shadowed(g);
  return s.water;
}

export function buildRoom(level: LevelDef): RoomBuild {
  const group = new THREE.Group();
  const { walls, ceiling } = buildShell(level, group);
  buildLights(level, group);
  const drums: THREE.Object3D[] = [];
  for (const o of level.obstacles) {
    const obj = buildObstacle(o, level);
    obj.traverse((c) => c.name === 'drum' && drums.push(c));
    group.add(obj);
    if (o.wall) walls['NSWE'.indexOf(o.wall)].attached.push(obj);
  }
  const res: RoomBuild = { group, walls, ceiling, fixtures: [] };
  if (level.mode === 'drain') res.drainBasin = buildDrainSource(level, group);
  else {
    const inlet = buildInlet(level, group);
    res.inletWheel = inlet.wheel;
    res.gaugeNeedle = inlet.needle;
  }
  res.fixtures = level.targets.map((t) => buildFixture(level, t, group, drums));
  return res;
}
