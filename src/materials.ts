import * as THREE from 'three';

export const M = {
  pvc: new THREE.MeshPhysicalMaterial({ color: 0xe9e7e0, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
  pvcGray: new THREE.MeshPhysicalMaterial({ color: 0x8b9196, roughness: 0.4, clearcoat: 0.3 }),
  pvcFitting: new THREE.MeshPhysicalMaterial({ color: 0xdedbd2, roughness: 0.45, clearcoat: 0.2 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x9da3a8, metalness: 0.85, roughness: 0.38 }),
  galvanized: new THREE.MeshStandardMaterial({ color: 0xb4b9bc, metalness: 0.8, roughness: 0.45 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xf2f4f6, metalness: 1, roughness: 0.12 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 }),
  castIron: new THREE.MeshStandardMaterial({ color: 0x2c2f33, metalness: 0.6, roughness: 0.6 }),
  redPaint: new THREE.MeshStandardMaterial({ color: 0xb3221c, metalness: 0.3, roughness: 0.45 }),
  ceramic: new THREE.MeshPhysicalMaterial({ color: 0xdcdcd8, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.08, side: THREE.DoubleSide }),
  lockerPaint: new THREE.MeshStandardMaterial({ color: 0x5f6e68, metalness: 0.35, roughness: 0.5 }),
  doorPaint: new THREE.MeshStandardMaterial({ color: 0x8c9590, metalness: 0.3, roughness: 0.45 }),
  frameDark: new THREE.MeshStandardMaterial({ color: 0x3a3e40, metalness: 0.6, roughness: 0.4 }),
  aluminium: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.9, roughness: 0.3 }),
  whiteAppliance: new THREE.MeshPhysicalMaterial({ color: 0xcfd0cd, roughness: 0.35, clearcoat: 0.4 }),
  darkGlass: new THREE.MeshPhysicalMaterial({ color: 0x1a2226, roughness: 0.05, metalness: 0.2, clearcoat: 1 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe3e6, roughness: 0.05, transparent: true, opacity: 0.18, depthWrite: false }),
  wood: new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.7 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 }),
  lampHousing: new THREE.MeshStandardMaterial({ color: 0xe8e8e4, metalness: 0.4, roughness: 0.4 }),
  lampTube: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf3f7ff, emissiveIntensity: 6 }),
  skirting: new THREE.MeshStandardMaterial({ color: 0x3f4743, roughness: 0.6 }),
  plastic: (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }),
};

export type PipeFinish = 'pvc' | 'pvcGray' | 'ppr' | 'copper' | 'steel';
export const FINISHES: Record<PipeFinish, { label: string; pipe: number; fit: number; metal: number; rough: number }> = {
  pvc: { label: 'PVC trắng', pipe: 0xe9e7e0, fit: 0xdedbd2, metal: 0, rough: 0.38 },
  pvcGray: { label: 'PVC xám (thoát)', pipe: 0x8b9196, fit: 0x7d838a, metal: 0, rough: 0.4 },
  ppr: { label: 'PPR xanh lá', pipe: 0x3f8a5c, fit: 0x377a51, metal: 0, rough: 0.35 },
  copper: { label: 'Đồng', pipe: 0xc77a48, fit: 0xb36b3c, metal: 1, rough: 0.32 },
  steel: { label: 'Thép mạ kẽm', pipe: 0xb8bcc0, fit: 0xa5aaae, metal: 0.9, rough: 0.42 },
};

export function setPipeFinish(f: PipeFinish) {
  const d = FINISHES[f];
  M.pvc.color.setHex(d.pipe);
  M.pvc.metalness = d.metal;
  M.pvc.roughness = d.rough;
  M.pvc.clearcoat = d.metal ? 0 : 0.35;
  M.pvcFitting.color.setHex(d.fit);
  M.pvcFitting.metalness = d.metal;
  M.pvcFitting.roughness = d.rough + 0.05;
}
