import * as THREE from 'three';
import { PIPE_R } from './logic';
import { M } from './materials';

export const BEND_R = 0.085; // elbow centre-line radius

const Y = new THREE.Vector3(0, 1, 0);
const cylGeo = new THREE.CylinderGeometry(PIPE_R, PIPE_R, 1, 24, 1, true);
const collarGeo = new THREE.CylinderGeometry(PIPE_R * 1.2, PIPE_R * 1.2, 0.04, 24);
const elbowGeo = new THREE.TorusGeometry(BEND_R, PIPE_R * 1.04, 16, 20, Math.PI / 2);
const clampGeo = new THREE.TorusGeometry(PIPE_R + 0.005, 0.0065, 8, 24);
const rodGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 8);
const plateGeo = new THREE.BoxGeometry(0.06, 0.012, 0.06);

function cylinder(geo: THREE.BufferGeometry, mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize());
  m.scale.set(1, len, 1);
  return m;
}

function collar(at: THREE.Vector3, dir: THREE.Vector3) {
  const m = new THREE.Mesh(collarGeo, M.pvcFitting);
  m.position.copy(at);
  m.quaternion.setFromUnitVectors(Y, dir);
  return m;
}

export interface Bounds {
  size: THREE.Vector3; // room size (walls at 0 and size, ceiling at size.y)
}

/**
 * Build the visual pipe for a polyline of world points (axis-aligned segments).
 * Adds elbows with sockets at corners and wall brackets along straight runs
 * (none on `buried` segments, which lie inside a wall, the floor or the ceiling void).
 */
export function buildPipe(points: THREE.Vector3[], bounds: Bounds, buried: boolean[] = []) {
  const g = new THREE.Group();
  const n = points.length;
  if (n < 2) return g;
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < n - 1; i++) dirs.push(points[i + 1].clone().sub(points[i]).normalize());
  const isCorner = (i: number) => i > 0 && i < n - 1 && dirs[i - 1].dot(dirs[i]) < 0.5;

  for (let i = 0; i < n - 1; i++) {
    const a = points[i].clone();
    const b = points[i + 1].clone();
    const d = dirs[i];
    if (isCorner(i)) a.addScaledVector(d, BEND_R);
    if (isCorner(i + 1)) b.addScaledVector(d, -BEND_R);
    if (a.distanceTo(b) > 0.001) g.add(cylinder(cylGeo, M.pvc, a, b));
    if (!buried[i]) addBrackets(g, points[i], points[i + 1], d, bounds);
  }
  for (let i = 1; i < n - 1; i++) {
    const c = points[i];
    if (!isCorner(i)) {
      g.add(collar(c, dirs[i]));
      continue;
    }
    const a = dirs[i - 1];
    const b = dirs[i];
    const o = c.clone().addScaledVector(a, -BEND_R).addScaledVector(b, BEND_R);
    const X = b.clone().negate();
    const Yv = a.clone();
    const Z = new THREE.Vector3().crossVectors(X, Yv);
    const elbow = new THREE.Mesh(elbowGeo, M.pvcFitting);
    elbow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Yv, Z));
    elbow.position.copy(o);
    g.add(elbow);
    g.add(collar(c.clone().addScaledVector(a, -BEND_R - 0.012), a));
    g.add(collar(c.clone().addScaledVector(b, BEND_R + 0.012), b));
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return g;
}

function addBrackets(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, bounds: Bounds) {
  const len = a.distanceTo(b);
  if (len < 0.45) return;
  const count = Math.max(1, Math.floor(len / 1.0));
  const S = bounds.size;
  for (let k = 0; k < count; k++) {
    const p = a.clone().addScaledVector(d, (len * (k + 0.5)) / count);
    // nearest wall/ceiling perpendicular to the pipe
    let best: { dist: number; dir: THREE.Vector3 } | null = null;
    const consider = (dist: number, dir: THREE.Vector3) => {
      if (Math.abs(dir.dot(d)) > 0.5) return;
      if (!best || dist < best.dist) best = { dist, dir };
    };
    consider(p.x, new THREE.Vector3(-1, 0, 0));
    consider(S.x - p.x, new THREE.Vector3(1, 0, 0));
    consider(p.z, new THREE.Vector3(0, 0, -1));
    consider(S.z - p.z, new THREE.Vector3(0, 0, 1));
    consider(S.y - p.y, new THREE.Vector3(0, 1, 0));
    const bb = best as { dist: number; dir: THREE.Vector3 } | null;
    if (!bb || bb.dist > 0.6) continue;
    const clamp = new THREE.Mesh(clampGeo, M.galvanized);
    clamp.position.copy(p);
    clamp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
    const surf = p.clone().addScaledVector(bb.dir, bb.dist);
    const rod = cylinder(rodGeo, M.galvanized, p.clone().addScaledVector(bb.dir, PIPE_R + 0.005), surf);
    const plate = new THREE.Mesh(plateGeo, M.galvanized);
    plate.position.copy(surf).addScaledVector(bb.dir, -0.006);
    plate.quaternion.setFromUnitVectors(Y, bb.dir);
    g.add(clamp, rod, plate);
  }
}

/** Smooth centre-line curve of the pipe (for the water flow). */
export function pipeCurve(points: THREE.Vector3[]) {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const n = points.length;
  let cursor = points[0].clone();
  for (let i = 1; i < n; i++) {
    const c = points[i];
    if (i < n - 1) {
      const a = c.clone().sub(points[i - 1]).normalize();
      const b = points[i + 1].clone().sub(c).normalize();
      if (a.dot(b) < 0.5) {
        const s = c.clone().addScaledVector(a, -BEND_R);
        const e = c.clone().addScaledVector(b, BEND_R);
        if (cursor.distanceTo(s) > 1e-4) path.add(new THREE.LineCurve3(cursor, s));
        path.add(new THREE.QuadraticBezierCurve3(s, c.clone(), e));
        cursor = e;
        continue;
      }
    }
    if (cursor.distanceTo(c) > 1e-4) path.add(new THREE.LineCurve3(cursor, c.clone()));
    cursor = c.clone();
  }
  return path;
}

const teeRunGeo = new THREE.CylinderGeometry(PIPE_R * 1.22, PIPE_R * 1.22, 0.13, 24);
const teeOutGeo = new THREE.CylinderGeometry(PIPE_R * 1.2, PIPE_R * 1.2, 0.075, 24).translate(0, 0.0375, 0);

/** Tee fitting at `at`: body along the run, socket towards the branch. */
export function buildTee(at: THREE.Vector3, run: THREE.Vector3, out: THREE.Vector3) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(teeRunGeo, M.pvcFitting);
  body.position.copy(at);
  body.quaternion.setFromUnitVectors(Y, run);
  const socket = new THREE.Mesh(teeOutGeo, M.pvcFitting);
  socket.position.copy(at);
  socket.quaternion.setFromUnitVectors(Y, out);
  g.add(body, socket);
  g.traverse((o) => (o.castShadow = o.receiveShadow = true));
  return g;
}

/**
 * Inline part (valve / meter / pump) at `at` on a run along `run`; `out` points away from the wall.
 * Built in a local frame: +Y along the run, +Z = out.
 */
export function buildPart(kind: 'valve' | 'meter' | 'pump', at: THREE.Vector3, run: THREE.Vector3, out: THREE.Vector3) {
  const g = new THREE.Group();
  const z = out.clone().normalize();
  const y = run.clone().normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  g.position.copy(at);
  const R = PIPE_R;
  const add = (m: THREE.Mesh) => {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  if (kind === 'valve') {
    // brass ball valve with a red lever
    add(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.35, R * 1.35, 0.16, 6), M.brass));
    const ball = add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.7, 20, 14), M.brass));
    ball.scale.set(1, 0.8, 1);
    const stem = add(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05), M.steel));
    stem.rotation.x = Math.PI / 2;
    stem.position.z = R * 1.7 + 0.02;
    const lever = add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.012), M.redPaint));
    lever.position.set(0, 0.05, R * 1.7 + 0.045);
  } else if (kind === 'meter') {
    // blue water meter with a glass dial facing out
    add(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.25, R * 1.25, 0.2, 16), M.brass));
    const body = add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 28), new THREE.MeshStandardMaterial({ color: 0x1f5fb8, metalness: 0.4, roughness: 0.35 })));
    body.rotation.x = Math.PI / 2;
    body.position.z = 0.025;
    const dial = add(new THREE.Mesh(new THREE.CircleGeometry(0.048, 28), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.3 })));
    dial.position.z = 0.061;
    const glass = add(new THREE.Mesh(new THREE.CircleGeometry(0.05, 28), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, roughness: 0, clearcoat: 1 })));
    glass.position.z = 0.064;
    for (let i = 0; i < 5; i++) {
      const digit = add(new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.002), new THREE.MeshBasicMaterial({ color: i < 4 ? 0x111111 : 0xcc2222 })));
      digit.position.set(-0.02 + i * 0.01, 0.012, 0.0625);
    }
  } else {
    // booster pump: blue volute + grey motor sticking out, on flanges
    for (const s of [-1, 1]) {
      const fl = add(new THREE.Mesh(new THREE.CylinderGeometry(R * 2, R * 2, 0.015, 20), M.castIron));
      fl.position.y = s * 0.11;
    }
    const volute = add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 28), new THREE.MeshStandardMaterial({ color: 0x2a5fa8, metalness: 0.5, roughness: 0.4 })));
    volute.scale.set(1, 1, 1);
    const motor = add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 24), new THREE.MeshStandardMaterial({ color: 0x8d9398, metalness: 0.7, roughness: 0.4 })));
    motor.rotation.x = Math.PI / 2;
    motor.position.z = 0.15;
    for (let i = 0; i < 8; i++) {
      const fin = add(new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.13, 0.15), M.steel));
      fin.position.z = 0.15;
      fin.rotation.z = (i * Math.PI) / 8;
    }
    const box = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.06), M.castIron));
    box.position.set(0.075, 0, 0.12);
    const lamp = add(new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshStandardMaterial({ color: 0x00ff66, emissive: 0x00ff66, emissiveIntensity: 3 })));
    lamp.position.set(0.075, 0.01, 0.152);
    lamp.name = 'pumpLamp';
  }
  return g;
}

// ───────────────────────── disposal ─────────────────────────

// Pipe primitives and library materials are reused across builds and never disposed.
const SHARED_GEOS = new Set<THREE.BufferGeometry>([cylGeo, collarGeo, elbowGeo, clampGeo, rodGeo, plateGeo, teeRunGeo, teeOutGeo]);
const SHARED_MATS = new Set<unknown>(Object.values(M));

/** Free per-instance geometry (shared pipe primitives are kept). Cheap: used on every pipe edit. */
export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !SHARED_GEOS.has(m.geometry)) m.geometry.dispose();
  });
}

/** Also free materials and their textures (library materials are kept). Used when a level or effect is torn down. */
export function disposeDeep(g: THREE.Object3D) {
  disposeGroup(g);
  g.traverse((o) => {
    (o as THREE.SpotLight).shadow?.dispose(); // shadow-map render targets
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const mat of Array.isArray(mats) ? mats : [mats]) {
      if (SHARED_MATS.has(mat)) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
