import * as THREE from 'three';
import type { RoomId } from '../../shared/types';
import type { Materials } from './furniture';

/**
 * Traces are the physical evidence of the other person: the lamp they left on,
 * the book still open, the slippers by the chair, the coat on the hook. They
 * are derived from real session state, never invented, and they disappear
 * completely when the owner chooses to hide their position.
 */
export type TraceKind = 'warmth' | 'book' | 'slippers';

export interface Trace {
  id: string;
  kind: TraceKind;
  room: RoomId;
  x: number;
  z: number;
  y?: number;
  /** 0..1, fades the warmth pool for older traces */
  strength?: number;
  seed?: number;
}

let glowTexture: THREE.CanvasTexture | null = null;

function radialGlow(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255, 214, 156, 0.95)');
    gradient.addColorStop(0.45, 'rgba(255, 191, 124, 0.42)');
    gradient.addColorStop(1, 'rgba(255, 180, 110, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

let warmthMat: THREE.MeshBasicMaterial | null = null;

function warmthMaterial(): THREE.MeshBasicMaterial {
  if (warmthMat) return warmthMat;
  warmthMat = new THREE.MeshBasicMaterial({
    map: radialGlow(),
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  return warmthMat;
}

function buildWarmth(trace: Trace): THREE.Group {
  const group = new THREE.Group();
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.72, 36), warmthMaterial());
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.016;
  pool.scale.set(0.85 + (trace.strength ?? 0.6) * 0.35, 1.45, 1);
  group.add(pool);
  return group;
}

function buildBook(trace: Trace, m: Materials): THREE.Group {
  const group = new THREE.Group();
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.014, 0.24), m.accentRust);
  cover.position.y = 0.007;
  group.add(cover);
  for (const side of [-1, 1]) {
    const page = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.018, 0.225), m.paper);
    page.position.set(side * 0.082, 0.018, 0);
    page.rotation.z = side * -0.1;
    group.add(page);
  }
  group.rotation.y = (trace.seed ?? 0.4) * 0.8;
  return group;
}

function buildSlippers(trace: Trace, m: Materials): THREE.Group {
  const group = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const slipper = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.26), m.linen);
    slipper.position.set(i === 0 ? -0.085 : 0.085, 0.025, i * 0.035);
    slipper.rotation.y = (i === 0 ? -1 : 1) * 0.16 + (trace.seed ?? 0.3) * 0.2;
    group.add(slipper);
  }
  return group;
}

export function buildTrace(trace: Trace, m: Materials): THREE.Group {
  switch (trace.kind) {
    case 'warmth':
      return buildWarmth(trace);
    case 'book':
      return buildBook(trace, m);
    case 'slippers':
      return buildSlippers(trace, m);
  }
}
