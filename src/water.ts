import * as THREE from 'three';
import { PIPE_R } from './logic';
import { pipeCurve } from './pipeMesh';
import { dropletTexture } from './textures';

/** Water column that fills the pipe progressively (seen through x-rayed pipes). */
export class WaterFill {
  mesh: THREE.Mesh;
  uniforms = { uProgress: { value: 0 }, uTime: { value: 0 } };
  length: number;

  constructor(points: THREE.Vector3[]) {
    const curve = pipeCurve(points);
    this.length = curve.getLength();
    const geo = new THREE.TubeGeometry(curve, Math.max(40, Math.ceil(this.length * 60)), PIPE_R * 0.78, 12, false);
    // arc-length coordinate along the tube: TubeGeometry samples uniformly by arc length
    const uv = geo.getAttribute('uv');
    const along = new Float32Array(uv.count);
    for (let i = 0; i < uv.count; i++) along[i] = uv.getX(i);
    geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2b8cff,
      emissive: 0x0b4aa8,
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0,
    });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uProgress = this.uniforms.uProgress;
      sh.uniforms.uTime = this.uniforms.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlong;\nvarying float vAlong;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = aAlong;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uProgress;\nuniform float uTime;\nvarying float vAlong;')
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
          if (vAlong > uProgress) discard;
          float stripe = 0.5 + 0.5 * sin((vAlong * ${(this.length * 14).toFixed(2)}) - uTime * 9.0);
          float front = smoothstep(uProgress - 0.02, uProgress, vAlong);
          gl_FragColor.rgb += vec3(0.08, 0.16, 0.3) * stripe + vec3(0.6, 0.8, 1.0) * front;`,
        );
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = 5;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Falling water from a spout: a glossy stream plus droplets and splashes. */
export class WaterStream {
  group = new THREE.Group();
  private stream: THREE.Mesh;
  private points: THREE.Points;
  private vel: Float32Array;
  private life: Float32Array;
  private strength = 0;
  private target = 0;
  weak = false;

  constructor(
    private spout: THREE.Vector3,
    private floorY: number,
    private spray = false,
  ) {
    const h = Math.max(0.05, spout.y - floorY);
    const sg = new THREE.CylinderGeometry(0.007, 0.009, h, 12, 8, true);
    sg.translate(0, -h / 2, 0);
    this.stream = new THREE.Mesh(
      sg,
      new THREE.MeshPhysicalMaterial({ color: 0xcfe9ff, roughness: 0.02, transparent: true, opacity: 0.0, clearcoat: 1, emissive: 0x335577, emissiveIntensity: 0.4 }),
    );
    this.stream.position.copy(spout);
    this.group.add(this.stream);

    const N = spray ? 700 : 260;
    const pos = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N).map(() => -Math.random());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.018, map: dropletTexture(), transparent: true, depthWrite: false, color: 0xdaf0ff, opacity: 0.9 }),
    );
    this.points.frustumCulled = false;
    this.group.add(this.points);
    for (let i = 0; i < N; i++) pos[i * 3 + 1] = -1000;
  }

  start(weak: boolean) {
    this.weak = weak;
    this.target = weak ? 0.25 : 1;
  }
  stop() {
    this.target = 0;
  }

  update(dt: number, t: number) {
    this.strength += (this.target - this.strength) * Math.min(1, dt * 3);
    const s = this.strength;
    const flicker = this.weak ? (Math.sin(t * 23) > 0.2 ? 1 : 0) : 1;
    const mat = this.stream.material as THREE.MeshPhysicalMaterial;
    mat.opacity = Math.min(0.75, s * 0.85) * flicker;
    this.stream.scale.set(0.4 + s * 0.8 + Math.sin(t * 40) * 0.05, 1, 0.4 + s * 0.8);
    this.stream.visible = s > 0.02 && !this.spray;

    const pos = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const p = pos.array as Float32Array;
    const N = this.life.length;
    for (let i = 0; i < N; i++) {
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        if (s < 0.05 || Math.random() > s) {
          p[j + 1] = -1000;
          this.life[i] = 0.05;
          continue;
        }
        // half the particles ride the stream, half are splashes from the impact
        const splash = Math.random() < (this.spray ? 0.25 : 0.55);
        if (splash) {
          const sr = this.spray ? 0.25 : 0.01;
          p[j] = this.spout.x + (Math.random() - 0.5) * sr * 2;
          p[j + 1] = this.floorY + 0.005;
          p[j + 2] = this.spout.z + (Math.random() - 0.5) * sr * 2;
          const a = Math.random() * Math.PI * 2;
          const sp = (0.2 + Math.random() * 0.5) * s;
          this.vel[j] = Math.cos(a) * sp;
          this.vel[j + 1] = (0.5 + Math.random() * 0.7) * s;
          this.vel[j + 2] = Math.sin(a) * sp;
          this.life[i] = 0.25 + Math.random() * 0.25;
        } else {
          if (this.spray) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * 0.085;
            p[j] = this.spout.x + Math.cos(a) * r;
            p[j + 1] = this.spout.y;
            p[j + 2] = this.spout.z + Math.sin(a) * r;
            this.vel[j] = Math.cos(a) * r * 2.2;
            this.vel[j + 1] = -1.6 - Math.random() * 0.6;
            this.vel[j + 2] = Math.sin(a) * r * 2.2;
          } else {
            p[j] = this.spout.x + (Math.random() - 0.5) * 0.01;
            p[j + 1] = this.spout.y - Math.random() * 0.02;
            p[j + 2] = this.spout.z + (Math.random() - 0.5) * 0.01;
            this.vel[j] = (Math.random() - 0.5) * 0.05;
            this.vel[j + 1] = -0.6 - Math.random() * 0.4;
            this.vel[j + 2] = (Math.random() - 0.5) * 0.05;
          }
          this.life[i] = 2;
        }
      }
      this.vel[j + 1] -= 9.8 * dt;
      p[j] += this.vel[j] * dt;
      p[j + 1] += this.vel[j + 1] * dt;
      p[j + 2] += this.vel[j + 2] * dt;
      if (p[j + 1] < this.floorY - 0.005 && this.vel[j + 1] < 0) this.life[i] = 0;
    }
    pos.needsUpdate = true;
  }
}
