import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HomeConfig } from '../../shared/types';
import type { WorldObject } from '../../shared/world';
import {
  artTexture,
  deckTexture,
  fabricTexture,
  lampShadeTexture,
  rugTexture,
  shadowTexture,
  stoneTexture,
  woodTexture,
} from './textures';

export const FABRIC_COLORS: Record<string, string> = {
  oat: '#d9c7ad',
  sage: '#939c82',
  clay: '#b46b4c',
  dusk: '#5f7182',
  charcoal: '#423d38',
};

export const WALL_COLORS: Record<string, string> = {
  chalk: '#efe5d5',
  'warm-white': '#f6efe3',
  sand: '#e3d1b9',
  olive: '#b3b096',
};

export const RUG_COLORS: Record<string, { field: string; border: string; accent: string }> = {
  sand: { field: '#cbb595', border: '#a98d6d', accent: '#e6d8c0' },
  clay: { field: '#b9785b', border: '#8e5740', accent: '#e4c8b2' },
  dusk: { field: '#68798a', border: '#4a5a69', accent: '#c7d2d8' },
  cream: { field: '#e7dbc6', border: '#c9b79a', accent: '#b4744f' },
};

export const BEDDING_COLORS: Record<string, string> = {
  linen: '#e8ddca',
  sage: '#a8b09a',
  clay: '#c08165',
  dusk: '#6c7d8e',
};

export const BALCONY_COLORS: Record<string, string> = {
  teak: '#a97a4f',
  charcoal: '#4a443d',
  cream: '#d8c9b0',
};

export const ART_COLORS: Record<string, { bg: string; ink: string; accent: string }> = {
  terracotta: { bg: '#efe3d1', ink: '#5d3b2c', accent: '#b96a48' },
  olive: { bg: '#e9e4d3', ink: '#3f4a3a', accent: '#8a9a75' },
  dusk: { bg: '#e6e2da', ink: '#394855', accent: '#8fa3b0' },
  ink: { bg: '#ece6db', ink: '#242422', accent: '#9c7a52' },
};

export const PLANT_COLORS: Record<string, { leaf: string; dark: string; pot: string }> = {
  green: { leaf: '#5f7d4f', dark: '#435e3b', pot: '#b3714f' },
  olive: { leaf: '#7c8555', dark: '#5d6640', pot: '#a98b6b' },
  variegated: { leaf: '#8da371', dark: '#5f7350', pot: '#c9b8a3' },
};

export interface Materials {
  oakFloor: THREE.MeshStandardMaterial;
  stoneFloor: THREE.MeshStandardMaterial;
  deckFloor: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  walnut: THREE.MeshStandardMaterial;
  oak: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  fabric: THREE.MeshStandardMaterial;
  fabricDark: THREE.MeshStandardMaterial;
  linen: THREE.MeshStandardMaterial;
  bedding: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  ceramic: THREE.MeshStandardMaterial;
  ceramicDark: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  terracotta: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  leafDark: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  rug: THREE.MeshStandardMaterial;
  art: THREE.MeshStandardMaterial;
  accentRust: THREE.MeshStandardMaterial;
  accentOlive: THREE.MeshStandardMaterial;
  lampGlow: THREE.MeshStandardMaterial;
  shadow: THREE.MeshBasicMaterial;
  black: THREE.MeshStandardMaterial;
}

const materialCache = new Map<string, THREE.Texture>();

function textureOnce(key: string, make: () => THREE.Texture): THREE.Texture {
  const existing = materialCache.get(key);
  if (existing) return existing;
  const made = make();
  materialCache.set(key, made);
  return made;
}

export function createMaterials(config: HomeConfig): Materials {
  const fabricColor = FABRIC_COLORS[config.sofaFabric] ?? FABRIC_COLORS.oat;
  const wall = WALL_COLORS[config.wallTone] ?? WALL_COLORS.chalk;
  const plant = PLANT_COLORS[config.plants] ?? PLANT_COLORS.green;
  const rug = RUG_COLORS[config.rug] ?? RUG_COLORS.sand;
  const bedding = BEDDING_COLORS[config.bedding] ?? BEDDING_COLORS.linen;
  const deck = BALCONY_COLORS[config.balcony] ?? BALCONY_COLORS.teak;
  const art = ART_COLORS[config.art] ?? ART_COLORS.terracotta;

  const oakFloorTex = textureOnce('oak-floor', () => woodTexture('#c3a077', '#a8825c', '#d6b58d', 7, [3, 3]));
  const stoneTex = textureOnce('stone-floor', () => stoneTexture([2.2, 2.2]));
  const deckTex = textureOnce('deck', () => deckTexture([3, 2]));
  const rugTex = textureOnce(`rug-${config.rug}`, () => rugTexture(rug.border, rug.field, rug.accent));
  const artTex = textureOnce(`art-${config.art}`, () => artTexture(art));
  const fabricTex = textureOnce('fabric-oat', () => fabricTexture('#ffffff'));
  const shadeTex = textureOnce(`shade-${config.lamp}`, () =>
    lampShadeTexture(config.lamp === 'cool' ? '#e3e6e8' : '#f2e2c6'),
  );

  const cloth = new THREE.Color(fabricColor);
  const fabric = new THREE.MeshStandardMaterial({
    color: cloth,
    map: fabricTex,
    roughness: 0.92,
    metalness: 0,
  });
  fabric.map!.wrapS = THREE.RepeatWrapping;

  return {
    oakFloor: new THREE.MeshStandardMaterial({ map: oakFloorTex, roughness: 0.68, metalness: 0.02 }),
    stoneFloor: new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.82 }),
    deckFloor: new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.85, color: deck }),
    plaster: new THREE.MeshStandardMaterial({ color: wall, roughness: 0.95 }),
    trim: new THREE.MeshStandardMaterial({ color: '#f4ecdd', roughness: 0.8 }),
    walnut: new THREE.MeshStandardMaterial({ color: '#6d4a32', roughness: 0.52 }),
    oak: new THREE.MeshStandardMaterial({ color: '#b08657', roughness: 0.62 }),
    darkWood: new THREE.MeshStandardMaterial({ color: '#3f2d21', roughness: 0.6 }),
    fabric,
    fabricDark: new THREE.MeshStandardMaterial({ color: cloth.clone().multiplyScalar(0.82), roughness: 0.94 }),
    linen: new THREE.MeshStandardMaterial({ color: '#e9dfcc', roughness: 0.95 }),
    bedding: new THREE.MeshStandardMaterial({ color: bedding, roughness: 0.95 }),
    brass: new THREE.MeshStandardMaterial({ color: '#b08a52', roughness: 0.32, metalness: 0.85 }),
    iron: new THREE.MeshStandardMaterial({ color: '#3b3733', roughness: 0.45, metalness: 0.7 }),
    ceramic: new THREE.MeshStandardMaterial({ color: '#e6dccb', roughness: 0.28 }),
    ceramicDark: new THREE.MeshStandardMaterial({ color: '#7b5b46', roughness: 0.4 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#cfe0dc',
      transparent: true,
      opacity: 0.16,
      roughness: 0.06,
      metalness: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    terracotta: new THREE.MeshStandardMaterial({ color: plant.pot, roughness: 0.8 }),
    soil: new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 1 }),
    leaf: new THREE.MeshStandardMaterial({ color: plant.leaf, roughness: 0.75 }),
    leafDark: new THREE.MeshStandardMaterial({ color: plant.dark, roughness: 0.8 }),
    paper: new THREE.MeshStandardMaterial({ color: '#efe5d1', roughness: 0.9 }),
    stone: new THREE.MeshStandardMaterial({ color: '#d8cebf', roughness: 0.6 }),
    rug: new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.98 }),
    art: new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.85 }),
    accentRust: new THREE.MeshStandardMaterial({ color: '#a95c3f', roughness: 0.9 }),
    accentOlive: new THREE.MeshStandardMaterial({ color: '#727a57', roughness: 0.9 }),
    lampGlow: new THREE.MeshStandardMaterial({
      color: config.lamp === 'cool' ? '#e8eef2' : '#ffe7be',
      emissive: new THREE.Color(config.lamp === 'cool' ? '#cfe0ef' : '#ffbe72'),
      emissiveIntensity: 1.15,
      roughness: 0.4,
      map: shadeTex,
    }),
    shadow: new THREE.MeshBasicMaterial({
      map: textureOnce('shadow', () => shadowTexture()),
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
    black: new THREE.MeshStandardMaterial({ color: '#232120', roughness: 0.5 }),
  };
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

function box(
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function rounded(
  w: number,
  h: number,
  d: number,
  radius: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const r = Math.min(radius, Math.min(w, h, d) / 2.1);
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cylinder(
  rTop: number,
  rBottom: number,
  h: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  segments = 20,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function sphere(
  r: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function seedRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function contactShadow(w: number, d: number, m: Materials, opacity = 0.5): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m.shadow.clone());
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  mesh.renderOrder = 1;
  (mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Furniture                                                           */
/* ------------------------------------------------------------------ */

function sofa(w: number, d: number, m: Materials, seed: () => number): THREE.Group {
  const g = new THREE.Group();
  const baseY = 0.18;
  g.add(rounded(w, 0.2, d, 0.07, m.fabricDark, 0, baseY, 0));
  g.add(rounded(w - 0.12, 0.16, d - 0.22, 0.07, m.fabric, 0, baseY + 0.16, 0.02));
  g.add(rounded(w, 0.62, 0.2, 0.08, m.fabric, 0, 0.52, -d / 2 + 0.1));
  for (const side of [-1, 1]) {
    g.add(rounded(0.2, 0.46, d - 0.04, 0.08, m.fabric, (side * (w - 0.2)) / 2, 0.4, 0.02));
    g.add(rounded(0.18, 0.06, d - 0.1, 0.03, m.fabricDark, (side * (w - 0.2)) / 2, 0.64, 0.02));
  }
  const cushionW = (w - 0.5) / 2 - 0.04;
  for (const side of [-1, 1]) {
    g.add(
      rounded(cushionW, 0.44, 0.16, 0.07, m.fabric, side * (cushionW / 2 + 0.03), 0.56, -d / 2 + 0.24),
    );
    g.add(
      rounded(cushionW - 0.02, 0.14, d - 0.3, 0.06, m.fabricDark, side * (cushionW / 2 + 0.03), 0.33, 0.06),
    );
  }
  // throw pillows
  const pillow = rounded(0.34, 0.34, 0.1, 0.06, m.accentRust, -w / 2 + 0.44, 0.54, -0.1);
  pillow.rotation.z = 0.18;
  pillow.rotation.y = 0.2;
  g.add(pillow);
  const pillow2 = rounded(0.3, 0.3, 0.1, 0.06, m.accentOlive, w / 2 - 0.46, 0.52, -0.08);
  pillow2.rotation.z = -0.13;
  pillow2.rotation.y = -0.15;
  g.add(pillow2);
  // draped throw
  const throwCloth = rounded(0.5, 0.06, d - 0.1, 0.02, m.linen, w / 2 - 0.12, 0.66, 0.04);
  g.add(throwCloth);
  // legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(cylinder(0.028, 0.02, 0.16, m.darkWood, (sx * (w - 0.34)) / 2, 0.08, (sz * (d - 0.3)) / 2, 10));
    }
  }
  void seed;
  g.add(contactShadow(w + 0.35, d + 0.35, m, 0.55));
  return g;
}

function coffeeTable(w: number, d: number, m: Materials, seed: () => number): THREE.Group {
  const g = new THREE.Group();
  g.add(rounded(w, 0.07, d, 0.02, m.walnut, 0, 0.38, 0));
  g.add(rounded(w - 0.16, 0.03, d - 0.14, 0.01, m.oak, 0, 0.16, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(
        cylinder(0.026, 0.02, 0.38, m.darkWood, (sx * (w - 0.16)) / 2, 0.19, (sz * (d - 0.14)) / 2, 8),
      );
    }
  }
  // books
  const colors = [m.accentOlive, m.accentRust, m.ceramic];
  let y = 0.415;
  for (let i = 0; i < 3; i++) {
    const bw = 0.3 - i * 0.02;
    const bh = 0.035;
    const bd = 0.22 - i * 0.01;
    const book = box(bw, bh, bd, colors[i % colors.length], -w / 2 + 0.32, y, 0.02);
    book.rotation.y = 0.12 + i * 0.06;
    g.add(book);
    y += bh;
  }
  // ceramic vase with dried stems
  g.add(cylinder(0.055, 0.075, 0.13, m.ceramic, w / 2 - 0.3, 0.475, 0.02, 16));
  for (let i = 0; i < 4; i++) {
    const stem = cylinder(0.004, 0.004, 0.22 + seed() * 0.08, m.leafDark, w / 2 - 0.3, 0.66, 0.02, 5);
    stem.rotation.z = (seed() - 0.5) * 0.5;
    stem.rotation.x = (seed() - 0.5) * 0.4;
    g.add(stem);
    const head = sphere(0.026, m.accentRust, w / 2 - 0.3, 0.77, 0.02, 1, 1.6, 1);
    head.position.x += (seed() - 0.5) * 0.12;
    g.add(head);
  }
  // candle
  g.add(cylinder(0.035, 0.035, 0.09, m.ceramic, w / 2 - 0.62, 0.46, -0.12, 14));
  g.add(sphere(0.012, m.lampGlow, w / 2 - 0.62, 0.515, -0.12));
  g.add(contactShadow(w + 0.25, d + 0.25, m, 0.4));
  return g;
}

function bookshelf(w: number, h: number, d: number, m: Materials, seed: () => number): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, 0.05, m.darkWood, 0, h / 2, -d / 2 + 0.03));
  g.add(box(0.045, h, d, m.darkWood, -w / 2 + 0.03, h / 2, 0));
  g.add(box(0.045, h, d, m.darkWood, w / 2 - 0.03, h / 2, 0));
  g.add(box(w, 0.045, d, m.darkWood, 0, h - 0.02, 0));
  g.add(box(w, 0.045, d, m.darkWood, 0, 0.02, 0));
  const shelfCount = 5;
  const gap = (h - 0.1) / shelfCount;
  const bookColors = [m.accentRust, m.accentOlive, m.ceramicDark, m.paper, m.darkWood, m.brass];
  for (let s = 0; s < shelfCount; s++) {
    const shelfY = 0.06 + gap * s;
    g.add(box(w - 0.08, 0.035, d - 0.06, m.oak, 0, shelfY, 0));
    if (s === shelfCount - 1) continue;
    let z = -d / 2 + 0.12;
    while (z < d / 2 - 0.2) {
      const bw = 0.03 + seed() * 0.035;
      const bh = 0.19 + seed() * 0.11;
      if (seed() > 0.2) {
        const book = box(
          w - 0.16,
          bh,
          bw,
          bookColors[Math.floor(seed() * bookColors.length)],
          0,
          shelfY + bh / 2 + 0.02,
          z,
        );
        book.rotation.y = (seed() - 0.5) * 0.04;
        g.add(book);
      }
      z += bw + 0.012;
    }
    // horizontal stack on some shelves
    if (s === 1) {
      for (let i = 0; i < 3; i++) {
        g.add(box(0.22, 0.03, 0.26, bookColors[i], -w / 2 + 0.18, shelfY + 0.04 + i * 0.032, d / 2 - 0.3));
      }
      g.add(cylinder(0.05, 0.06, 0.09, m.terracotta, w / 2 - 0.18, shelfY + 0.07, d / 2 - 0.3, 14));
      g.add(sphere(0.1, m.leaf, w / 2 - 0.18, shelfY + 0.18, d / 2 - 0.3, 1, 0.6, 1));
    }
  }
  g.add(contactShadow(w + 0.4, d + 0.2, m, 0.45));
  return g;
}

function windowWall(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  const frame = 0.045;
  // frame is drawn in the wall plane; w is thickness
  g.add(box(w, h, frame, m.trim, 0, h / 2, -d / 2));
  g.add(box(w, h, frame, m.trim, 0, h / 2, d / 2));
  g.add(box(w, frame, d, m.trim, 0, h - frame / 2, 0));
  g.add(box(w, frame, d, m.trim, 0, 0.16, 0));
  g.add(box(w, frame, d, m.trim, 0, h / 2, 0));
  g.add(box(w * 0.7, h - frame * 2, d - frame * 2, m.glass, 0, h / 2, 0));
  // sill
  g.add(box(0.16, 0.05, d + 0.08, m.trim, 0.06, 0.145, 0));
  // curtains
  for (const side of [-1, 1]) {
    const curtain = rounded(0.06, h - 0.2, 0.28, 0.02, m.linen, w / 2 - 0.02, (h - 0.2) / 2, side * (d / 2 + 0.16));
    g.add(curtain);
  }
  return g;
}

function sideTable(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(cylinder(w / 2, w / 2, 0.04, m.oak, 0, h - 0.02, 0, 24));
  g.add(cylinder(0.03, 0.03, h - 0.04, m.darkWood, 0, (h - 0.04) / 2, 0, 10));
  g.add(cylinder(w / 2 - 0.06, w / 2 - 0.06, 0.025, m.darkWood, 0, 0.022, 0, 20));
  // lamp
  g.add(cylinder(0.08, 0.09, 0.06, m.brass, -0.08, h + 0.03, -0.04, 18));
  g.add(cylinder(0.014, 0.014, 0.34, m.brass, -0.08, h + 0.2, -0.04, 10));
  const shade = cylinder(0.12, 0.16, 0.18, m.lampGlow, -0.08, h + 0.4, -0.04, 24);
  shade.castShadow = false;
  g.add(shade);
  // mug
  g.add(cylinder(0.035, 0.03, 0.07, m.ceramic, 0.12, h + 0.035, 0.1, 16));
  void d;
  g.add(contactShadow(w + 0.25, w + 0.25, m, 0.4));
  return g;
}

function plant(w: number, h: number, m: Materials, seed: () => number): THREE.Group {
  const g = new THREE.Group();
  const potH = h * 0.26;
  g.add(cylinder(w * 0.28, w * 0.2, potH, m.terracotta, 0, potH / 2, 0, 20));
  g.add(cylinder(w * 0.27, w * 0.27, 0.035, m.soil, 0, potH - 0.01, 0, 20));
  g.add(cylinder(0.018, 0.026, h * 0.55, m.leafDark, 0, potH + h * 0.27, 0, 8));
  const leaves = 11;
  for (let i = 0; i < leaves; i++) {
    const angle = (i / leaves) * Math.PI * 2 + seed() * 0.5;
    const level = potH + h * 0.2 + (i / leaves) * h * 0.55;
    const radius = 0.16 + seed() * 0.12;
    const leaf = sphere(
      0.15,
      i % 3 === 0 ? m.leafDark : m.leaf,
      Math.cos(angle) * radius,
      level,
      Math.sin(angle) * radius,
      1.05,
      0.16,
      0.62,
    );
    leaf.rotation.y = -angle;
    leaf.rotation.z = (seed() - 0.5) * 0.5;
    leaf.rotation.x = 0.2 + seed() * 0.3;
    g.add(leaf);
  }
  g.add(contactShadow(w + 0.2, w + 0.2, m, 0.42));
  return g;
}

function consoleTable(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(rounded(w, 0.05, d, 0.015, m.walnut, 0, h - 0.025, 0));
  g.add(rounded(w - 0.06, 0.14, d - 0.04, 0.02, m.walnut, 0, h - 0.12, 0));
  for (const sx of [-1, 1]) {
    g.add(box(0.04, h - 0.06, 0.04, m.darkWood, (sx * (w - 0.1)) / 2, (h - 0.06) / 2, d / 2 - 0.06));
    g.add(box(0.04, h - 0.06, 0.04, m.darkWood, (sx * (w - 0.1)) / 2, (h - 0.06) / 2, -d / 2 + 0.06));
  }
  // ceramic bowl + mail + keys
  g.add(cylinder(0.11, 0.07, 0.055, m.ceramic, -w / 2 + 0.24, h + 0.028, 0, 20));
  g.add(box(0.18, 0.012, 0.24, m.paper, w / 2 - 0.3, h + 0.006, 0.01));
  g.add(sphere(0.012, m.brass, w / 2 - 0.2, h + 0.014, 0.06));
  g.add(contactShadow(w + 0.2, d + 0.2, m, 0.3));
  return g;
}

function counter(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h - 0.06, d - 0.04, m.oak, 0, (h - 0.06) / 2, 0));
  // cabinet doors
  const doors = Math.max(2, Math.round(w / 0.62));
  for (let i = 0; i < doors; i++) {
    const dw = (w - 0.06) / doors - 0.02;
    g.add(box(dw, h * 0.72, 0.02, m.linen, -w / 2 + 0.03 + dw / 2 + i * (dw + 0.02), h * 0.4, d / 2 - 0.025));
    g.add(cylinder(0.008, 0.008, 0.12, m.brass, -w / 2 + 0.03 + dw / 2 + i * (dw + 0.02), h * 0.56, d / 2 - 0.005, 8));
  }
  g.add(box(w + 0.06, 0.055, d + 0.03, m.stone, 0, h - 0.028, 0));
  g.add(box(w + 0.06, 0.012, 0.03, m.stone, 0, h, d / 2 + 0.01));
  // backsplash
  g.add(box(w, 0.42, 0.02, m.stone, 0, h + 0.21, -d / 2 + 0.02));
  // open shelf
  g.add(box(w * 0.7, 0.035, 0.18, m.oak, 0, h + 0.66, -d / 2 + 0.1));
  const jarColors = [m.ceramic, m.ceramicDark, m.paper, m.terracotta];
  for (let i = 0; i < 4; i++) {
    g.add(
      cylinder(
        0.045,
        0.05,
        0.09 + (i % 2) * 0.04,
        jarColors[i],
        -w * 0.28 + i * 0.16,
        h + 0.73,
        -d / 2 + 0.1,
        14,
      ),
    );
  }
  // under-cabinet light
  const strip = box(w * 0.86, 0.01, 0.02, m.lampGlow, 0, h + 0.4, -d / 2 + 0.06);
  strip.castShadow = false;
  g.add(strip);
  // cutting board + bowl of fruit
  g.add(box(0.34, 0.02, 0.22, m.oak, -w * 0.3, h + 0.02, 0.03));
  g.add(cylinder(0.12, 0.08, 0.07, m.ceramicDark, w * 0.28, h + 0.035, 0.02, 18));
  for (let i = 0; i < 3; i++) {
    g.add(sphere(0.035, i === 0 ? m.accentRust : m.accentOlive, w * 0.28 + (i - 1) * 0.05, h + 0.09, 0.02 + (i % 2) * 0.04));
  }
  g.add(contactShadow(w + 0.25, d + 0.3, m, 0.4));
  return g;
}

function sinkUnit(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w * 0.92, 0.06, d * 0.78, m.stone, 0, h + 0.03, 0.02));
  g.add(box(w * 0.6, 0.02, d * 0.46, m.black, 0, h + 0.055, 0.03));
  g.add(cylinder(0.022, 0.03, 0.18, m.brass, 0, h + 0.14, -d * 0.18, 12));
  const spout = cylinder(0.018, 0.018, 0.22, m.brass, 0, h + 0.22, -d * 0.18 + 0.09, 10);
  spout.rotation.x = Math.PI / 2.2;
  g.add(spout);
  // soap + towel
  g.add(cylinder(0.026, 0.03, 0.1, m.ceramic, 0.16, h + 0.08, -0.06, 12));
  g.add(box(0.16, 0.018, 0.2, m.linen, -0.18, h + 0.06, 0.06));
  void w;
  void d;
  return g;
}

function stoveUnit(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, d, m.iron, 0, h / 2, 0));
  g.add(box(w * 0.94, 0.035, d * 0.94, m.black, 0, h + 0.015, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(cylinder(0.085, 0.085, 0.012, m.brass, (sx * w) / 4.6, h + 0.038, (sz * d) / 4.6, 20));
    }
  }
  g.add(box(w * 0.82, 0.36, 0.02, m.black, 0, h * 0.45, d / 2 + 0.011));
  const handle = cylinder(0.012, 0.012, w * 0.62, m.brass, 0, h * 0.62, d / 2 + 0.03, 10);
  handle.rotation.z = Math.PI / 2;
  g.add(handle);
  // hood
  g.add(box(w * 0.9, 0.16, d * 0.7, m.stone, 0, h + 0.72, -d * 0.05));
  g.add(box(w * 0.3, 0.56, d * 0.3, m.stone, 0, h + 1.06, -d * 0.05));
  g.add(contactShadow(w + 0.2, d + 0.2, m, 0.35));
  return g;
}

function roundTable(w: number, h: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  const r = w / 2;
  g.add(cylinder(r, r, 0.05, m.oak, 0, h - 0.025, 0, 32));
  g.add(cylinder(0.07, 0.11, h - 0.16, m.darkWood, 0, (h - 0.16) / 2, 0, 12));
  g.add(cylinder(r * 0.55, r * 0.6, 0.035, m.darkWood, 0, 0.02, 0, 24));
  // tea set
  g.add(cylinder(0.055, 0.045, 0.08, m.ceramic, -0.12, h + 0.04, 0.06, 14));
  g.add(cylinder(0.04, 0.035, 0.06, m.ceramic, 0.14, h + 0.03, -0.04, 14));
  g.add(sphere(0.045, m.leaf, 0.02, h + 0.07, 0.12, 1, 0.8, 1));
  // stools
  for (const side of [-1, 1]) {
    const sx = side * (r + 0.3);
    g.add(rounded(0.36, 0.06, 0.36, 0.02, m.fabric, sx, 0.46, side * 0.05));
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      g.add(cylinder(0.018, 0.014, 0.45, m.darkWood, sx + Math.cos(angle) * 0.13, 0.225, side * 0.05 + Math.sin(angle) * 0.13, 8));
    }
  }
  g.add(contactShadow(w + 0.8, w + 0.8, m, 0.38));
  return g;
}

function fridge(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(rounded(w, h, d, 0.03, m.stone, 0, h / 2, 0));
  g.add(box(w - 0.04, h * 0.62, 0.02, m.linen, 0, h * 0.68, d / 2));
  g.add(box(w - 0.04, h * 0.32, 0.02, m.linen, 0, h * 0.19, d / 2));
  g.add(cylinder(0.012, 0.012, h * 0.28, m.brass, w / 2 - 0.09, h * 0.72, d / 2 + 0.03, 10));
  g.add(cylinder(0.012, 0.012, h * 0.18, m.brass, w / 2 - 0.09, h * 0.22, d / 2 + 0.03, 10));
  // magnets and a note
  g.add(box(0.09, 0.12, 0.004, m.paper, -0.05, h * 0.5, d / 2 + 0.014));
  g.add(sphere(0.012, m.accentRust, 0.08, h * 0.62, d / 2 + 0.014));
  g.add(contactShadow(w + 0.2, d + 0.2, m, 0.4));
  return g;
}

function bed(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  const frameH = 0.26;
  g.add(rounded(w + 0.08, frameH, d + 0.06, 0.03, m.walnut, 0, frameH / 2, 0));
  g.add(rounded(w, 0.22, d - 0.06, 0.08, m.linen, 0, frameH + 0.09, 0));
  // duvet
  g.add(rounded(w + 0.06, 0.14, d * 0.72, 0.07, m.bedding, 0, frameH + 0.2, d * 0.12));
  // folded top sheet
  g.add(rounded(w + 0.04, 0.06, 0.22, 0.03, m.linen, 0, frameH + 0.25, -d * 0.18));
  // pillows
  for (const side of [-1, 1]) {
    const pillow = rounded(w * 0.38, 0.12, 0.34, 0.06, m.linen, side * w * 0.23, frameH + 0.27, -d * 0.3);
    pillow.rotation.x = 0.06;
    g.add(pillow);
  }
  // headboard
  g.add(rounded(w + 0.12, 0.82, 0.09, 0.03, m.oak, 0, 0.41, -d / 2 - 0.02));
  // legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(cylinder(0.03, 0.024, 0.16, m.darkWood, (sx * (w - 0.1)) / 2, 0.08, (sz * (d - 0.12)) / 2, 8));
    }
  }
  // folded blanket
  g.add(rounded(w * 0.9, 0.05, 0.36, 0.02, m.accentOlive, 0, frameH + 0.29, d * 0.28));
  g.add(contactShadow(w + 0.4, d + 0.4, m, 0.5));
  void h;
  return g;
}

function wardrobe(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, d, m.oak, 0, h / 2, 0));
  g.add(box(w + 0.06, 0.06, d + 0.06, m.darkWood, 0, h - 0.02, 0));
  const seamZ = [-d / 2 + d * 0.34, d / 2 - d * 0.34];
  for (const z of seamZ) {
    g.add(box(w + 0.02, h - 0.14, 0.02, m.linen, 0, h / 2 - 0.03, z));
    g.add(cylinder(0.01, 0.01, 0.22, m.brass, w / 2 + 0.02, h * 0.52, z + (z < 0 ? 0.09 : -0.09), 8));
  }
  g.add(contactShadow(w + 0.25, d + 0.25, m, 0.42));
  return g;
}

function readingChair(w: number, h: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(rounded(w * 0.86, 0.18, w * 0.82, 0.06, m.accentOlive, 0, 0.4, 0));
  g.add(rounded(w * 0.8, 0.5, 0.16, 0.06, m.accentOlive, 0, 0.66, -w * 0.32));
  g.add(rounded(w * 0.12, 0.34, w * 0.74, 0.05, m.accentOlive, -w * 0.42, 0.52, 0));
  g.add(rounded(w * 0.12, 0.34, w * 0.74, 0.05, m.accentOlive, w * 0.42, 0.52, 0));
  g.add(rounded(w * 0.62, 0.08, 0.5, 0.03, m.linen, 0, 0.52, 0.02));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(cylinder(0.022, 0.018, 0.32, m.darkWood, (sx * w) / 3, 0.16, (sz * w) / 3, 8));
    }
  }
  // open book resting on the arm
  const book = box(0.2, 0.02, 0.16, m.paper, w * 0.34, 0.7, 0.04);
  book.rotation.z = 0.18;
  g.add(book);
  void h;
  g.add(contactShadow(w + 0.3, w + 0.3, m, 0.4));
  return g;
}

function nightstand(w: number, h: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(rounded(w, h, w, 0.025, m.walnut, 0, h / 2, 0));
  g.add(box(w - 0.06, 0.02, 0.02, m.brass, 0, h * 0.62, w / 2));
  g.add(sphere(0.018, m.brass, 0, h * 0.62, w / 2 + 0.01));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(cylinder(0.018, 0.014, 0.14, m.darkWood, (sx * (w - 0.1)) / 2, 0.07, (sz * (w - 0.1)) / 2, 8));
    }
  }
  // little lamp
  g.add(cylinder(0.06, 0.075, 0.05, m.brass, 0, h + 0.025, -w * 0.16, 16));
  g.add(cylinder(0.01, 0.01, 0.22, m.brass, 0, h + 0.14, -w * 0.16, 8));
  g.add(cylinder(0.09, 0.12, 0.14, m.lampGlow, 0, h + 0.28, -w * 0.16, 20));
  g.add(box(0.12, 0.02, 0.18, m.paper, 0, h + 0.01, w * 0.14));
  g.add(contactShadow(w + 0.2, w + 0.2, m, 0.38));
  return g;
}

function outdoorSeat(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, 0.1, d, m.oak, 0, 0.35, 0));
  g.add(rounded(w, 0.12, d - 0.06, 0.04, m.linen, 0, 0.45, 0));
  g.add(box(w, 0.42, 0.1, m.oak, 0, 0.62, -d / 2 + 0.05));
  g.add(rounded(w - 0.12, 0.3, 0.1, 0.04, m.linen, 0, 0.58, -d / 2 + 0.12));
  for (const sx of [-1, 1]) {
    g.add(box(0.09, 0.36, d, m.oak, (sx * (w - 0.09)) / 2, 0.55, 0));
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.06, 0.34, 0.06, m.oak, (sx * (w - 0.14)) / 2, 0.17, (sz * (d - 0.14)) / 2));
    }
  }
  // cushions
  const cushion = rounded(0.32, 0.32, 0.1, 0.06, m.accentRust, -w * 0.24, 0.6, -d * 0.2);
  cushion.rotation.x = 0.2;
  g.add(cushion);
  void h;
  g.add(contactShadow(w + 0.3, d + 0.3, m, 0.4));
  return g;
}

function outdoorTable(w: number, h: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(cylinder(w / 2, w / 2, 0.045, m.oak, 0, h - 0.022, 0, 26));
  g.add(cylinder(0.035, 0.035, h - 0.06, m.iron, 0, (h - 0.06) / 2, 0, 10));
  g.add(cylinder(w * 0.28, w * 0.3, 0.025, m.iron, 0, 0.012, 0, 20));
  // lantern
  g.add(box(0.14, 0.2, 0.14, m.glass, 0, h + 0.1, 0));
  g.add(box(0.16, 0.02, 0.16, m.iron, 0, h + 0.21, 0));
  g.add(sphere(0.035, m.lampGlow, 0, h + 0.09, 0));
  g.add(contactShadow(w + 0.4, w + 0.4, m, 0.35));
  return g;
}

function planters(w: number, h: number, d: number, m: Materials, seed: () => number): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, d, m.oak, 0, h / 2, 0));
  g.add(box(w - 0.06, 0.03, d - 0.06, m.soil, 0, h - 0.01, 0));
  for (let i = 0; i < 10; i++) {
    const x = -w / 2 + 0.18 + (i / 9) * (w - 0.36);
    const leaf = sphere(
      0.09,
      i % 3 === 0 ? m.leafDark : m.leaf,
      x,
      h + 0.08 + seed() * 0.12,
      (seed() - 0.5) * 0.12,
      1,
      1.5,
      0.7,
    );
    leaf.rotation.z = (seed() - 0.5) * 0.7;
    g.add(leaf);
    if (i % 2 === 0) {
      g.add(sphere(0.03, i % 4 === 0 ? m.accentRust : m.paper, x + 0.03, h + 0.2, 0.04));
    }
  }
  g.add(contactShadow(w + 0.25, d + 0.3, m, 0.4));
  return g;
}

function railing(w: number, h: number, d: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, 0.06, d, m.oak, 0, h - 0.03, 0));
  g.add(box(w, 0.03, d, m.oak, 0, 0.22, 0));
  const count = Math.max(3, Math.round(d / 0.14));
  for (let i = 0; i < count; i++) {
    const z = -d / 2 + (i / (count - 1)) * d;
    g.add(box(0.025, h - 0.06, 0.025, m.darkWood, 0, (h - 0.06) / 2, z));
  }
  void w;
  return g;
}

function lantern(w: number, h: number, m: Materials): THREE.Group {
  const g = new THREE.Group();
  g.add(cylinder(0.02, 0.03, h - 0.3, m.iron, 0, (h - 0.3) / 2, 0, 8));
  g.add(cylinder(0.16, 0.16, 0.02, m.iron, 0, 0.01, 0, 16));
  const boxLight = box(w * 0.7, 0.26, w * 0.7, m.glass, 0, h - 0.16, 0);
  g.add(boxLight);
  g.add(box(w * 0.82, 0.03, w * 0.82, m.iron, 0, h - 0.01, 0));
  g.add(sphere(0.05, m.lampGlow, 0, h - 0.17, 0));
  return g;
}

/* ------------------------------------------------------------------ */
/* Decoration pieces                                                   */
/* ------------------------------------------------------------------ */

export function buildDecor(kind: string, variant: string, m: Materials): THREE.Group {
  const g = new THREE.Group();
  const rand = seedRandom(kind + variant);
  switch (kind) {
    case 'plant': {
      const size = 0.32 + rand() * 0.12;
      g.add(cylinder(size * 0.42, size * 0.3, 0.26, m.terracotta, 0, 0.13, 0, 16));
      g.add(cylinder(size * 0.4, size * 0.4, 0.03, m.soil, 0, 0.255, 0, 16));
      for (let i = 0; i < 7; i++) {
        const leaf = sphere(0.11, i % 2 ? m.leaf : m.leafDark, 0, 0.4 + i * 0.045, 0, 1, 0.7, 0.5);
        leaf.rotation.y = (i / 7) * Math.PI * 2;
        leaf.position.x = Math.cos((i / 7) * Math.PI * 2) * 0.09;
        leaf.position.z = Math.sin((i / 7) * Math.PI * 2) * 0.09;
        g.add(leaf);
      }
      break;
    }
    case 'vase': {
      g.add(cylinder(0.07, 0.1, 0.26, m.ceramic, 0, 0.13, 0, 18));
      g.add(cylinder(0.05, 0.075, 0.1, m.ceramicDark, 0, 0.31, 0, 18));
      for (let i = 0; i < 3; i++) {
        const stem = cylinder(0.004, 0.004, 0.26, m.leafDark, 0, 0.46, 0, 5);
        stem.rotation.z = (rand() - 0.5) * 0.5;
        g.add(stem);
      }
      break;
    }
    case 'candle': {
      g.add(cylinder(0.06, 0.07, 0.14, m.ceramicDark, 0, 0.07, 0, 16));
      g.add(cylinder(0.04, 0.04, 0.16, m.paper, 0, 0.22, 0, 14));
      g.add(sphere(0.012, m.lampGlow, 0, 0.31, 0));
      break;
    }
    case 'rug': {
      g.add(rounded(1.2, 0.015, 0.8, 0.005, m.rug, 0, 0.01, 0));
      break;
    }
    case 'art': {
      g.add(box(0.42, 0.54, 0.03, m.walnut, 0, 0.5, 0));
      const canvas = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.48), m.art);
      canvas.position.set(0, 0.5, 0.017);
      g.add(canvas);
      break;
    }
    case 'books': {
      let y = 0.015;
      for (let i = 0; i < 4; i++) {
        g.add(box(0.28 - i * 0.02, 0.04, 0.2, i % 2 ? m.accentOlive : m.accentRust, 0, y + 0.02, 0));
        y += 0.04;
      }
      break;
    }
    case 'basket': {
      g.add(cylinder(0.18, 0.14, 0.24, m.oak, 0, 0.12, 0, 18));
      g.add(sphere(0.13, m.linen, 0, 0.26, 0, 1.2, 0.5, 1.2));
      break;
    }
    case 'lamp': {
      g.add(cylinder(0.14, 0.16, 0.025, m.iron, 0, 0.012, 0, 18));
      g.add(cylinder(0.014, 0.014, 1.15, m.brass, 0, 0.58, 0, 8));
      g.add(cylinder(0.16, 0.22, 0.22, m.lampGlow, 0, 1.25, 0, 24));
      break;
    }
    case 'stool': {
      g.add(cylinder(0.2, 0.2, 0.05, m.oak, 0, 0.45, 0, 20));
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        const leg = cylinder(0.016, 0.014, 0.45, m.darkWood, Math.cos(angle) * 0.11, 0.22, Math.sin(angle) * 0.11, 8);
        leg.rotation.z = Math.cos(angle) * 0.12;
        leg.rotation.x = Math.sin(angle) * -0.12;
        g.add(leg);
      }
      break;
    }
    default: {
      g.add(rounded(0.3, 0.3, 0.3, 0.05, m.ceramic, 0, 0.15, 0));
      break;
    }
  }
  return g;
}

export function buildFurniture(object: WorldObject, m: Materials): THREE.Group {
  const rand = seedRandom(object.id);
  const { w, h, d } = object;
  switch (object.kind) {
    case 'sofa':
      return sofa(w, d, m, rand);
    case 'coffeeTable':
      return coffeeTable(w, d, m, rand);
    case 'bookshelf':
      return bookshelf(w, h, d, m, rand);
    case 'windowWall':
      return windowWall(w, h, d, m);
    case 'sideTable':
      return sideTable(w, h, d, m);
    case 'plant':
      return plant(w, h, m, rand);
    case 'console':
      return consoleTable(w, h, d, m);
    case 'counter':
      return counter(w, h, d, m);
    case 'sink':
      return sinkUnit(w, h, d, m);
    case 'stove':
      return stoveUnit(w, h, d, m);
    case 'roundTable':
      return roundTable(w, h, m);
    case 'fridge':
      return fridge(w, h, d, m);
    case 'bed':
      return bed(w, h, d, m);
    case 'wardrobe':
      return wardrobe(w, h, d, m);
    case 'readingChair':
      return readingChair(w, h, m);
    case 'nightstand':
      return nightstand(w, h, m);
    case 'outdoorSeat':
      return outdoorSeat(w, h, d, m);
    case 'outdoorTable':
      return outdoorTable(w, h, m);
    case 'planters':
      return planters(w, h, d, m, rand);
    case 'railing':
      return railing(w, h, d, m);
    case 'lantern':
      return lantern(w, h, m);
    default: {
      const g = new THREE.Group();
      g.add(rounded(w, h, d, 0.04, m.oak, 0, h / 2, 0));
      return g;
    }
  }
}

/**
 * Apply a palette change to the shared materials in place.
 *
 * Every config knob maps to a colour or a cached texture, so a new sofa
 * fabric or wall tone must never dispose the room, reset the actors or
 * interrupt a walk. Textures are cached per variant and stay bounded.
 */
export function updateMaterials(materials: Materials, config: HomeConfig): void {
  const fabric = FABRIC_COLORS[config.sofaFabric] ?? FABRIC_COLORS.oat;
  const wall = WALL_COLORS[config.wallTone] ?? WALL_COLORS.chalk;
  const plant = PLANT_COLORS[config.plants] ?? PLANT_COLORS.green;
  const rug = RUG_COLORS[config.rug] ?? RUG_COLORS.sand;
  const bedding = BEDDING_COLORS[config.bedding] ?? BEDDING_COLORS.linen;
  const deck = BALCONY_COLORS[config.balcony] ?? BALCONY_COLORS.teak;
  const art = ART_COLORS[config.art] ?? ART_COLORS.terracotta;

  materials.fabric.color.set(fabric);
  materials.fabricDark.color.set(fabric).multiplyScalar(0.82);
  materials.plaster.color.set(wall);
  materials.bedding.color.set(bedding);
  materials.deckFloor.color.set(deck);
  materials.terracotta.color.set(plant.pot);
  materials.leaf.color.set(plant.leaf);
  materials.leafDark.color.set(plant.dark);

  const rugMap = textureOnce(`rug-${config.rug}`, () =>
    rugTexture(rug.border, rug.field, rug.accent),
  );
  if (materials.rug.map !== rugMap) {
    materials.rug.map = rugMap;
    materials.rug.needsUpdate = true;
  }
  const artMap = textureOnce(`art-${config.art}`, () => artTexture(art));
  if (materials.art.map !== artMap) {
    materials.art.map = artMap;
    materials.art.needsUpdate = true;
  }
  const shadeMap = textureOnce(`shade-${config.lamp}`, () =>
    lampShadeTexture(config.lamp === 'cool' ? '#e3e6e8' : '#f2e2c6'),
  );
  if (materials.lampGlow.map !== shadeMap) {
    materials.lampGlow.map = shadeMap;
    materials.lampGlow.needsUpdate = true;
  }
  materials.lampGlow.color.set(config.lamp === 'cool' ? '#e8eef2' : '#ffe7be');
  materials.lampGlow.emissive.set(config.lamp === 'cool' ? '#cfe0ef' : '#ffbe72');
}
