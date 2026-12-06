import type {
  AccessoryStyle,
  Appearance,
  BottomStyle,
  BrowShape,
  BuildStyle,
  EyeShape,
  FaceShape,
  GlassesStyle,
  HairStyle,
  MouthShape,
  ShoeStyle,
  SleeveStyle,
  TopStyle,
} from './types';

export interface Swatch {
  id: string;
  hex: string;
  label: string;
}

export const SKIN_TONES: Swatch[] = [
  { id: 'porcelain', hex: '#f0d6c1', label: 'Porcelain' },
  { id: 'sand', hex: '#e4bd9d', label: 'Sand' },
  { id: 'honey', hex: '#d2a271', label: 'Honey' },
  { id: 'amber', hex: '#b87c4e', label: 'Amber' },
  { id: 'umber', hex: '#8d5735', label: 'Umber' },
  { id: 'deep', hex: '#653d24', label: 'Deep' },
];

export const HAIR_COLORS: Swatch[] = [
  { id: 'espresso', hex: '#2a1d18', label: 'Espresso' },
  { id: 'ink', hex: '#141720', label: 'Ink' },
  { id: 'chestnut', hex: '#5a3524', label: 'Chestnut' },
  { id: 'auburn', hex: '#8a4429', label: 'Auburn' },
  { id: 'honey-blonde', hex: '#c49a5f', label: 'Honey blonde' },
  { id: 'ash', hex: '#8b8378', label: 'Ash' },
  { id: 'rose', hex: '#a96a68', label: 'Dusty rose' },
  { id: 'silver', hex: '#c3beb4', label: 'Silver' },
];

export const EYE_COLORS: Swatch[] = [
  { id: 'hazel', hex: '#8a5f32', label: 'Hazel' },
  { id: 'moss', hex: '#5c6b45', label: 'Moss' },
  { id: 'slate', hex: '#4c6070', label: 'Slate' },
  { id: 'graphite', hex: '#38332f', label: 'Graphite' },
  { id: 'amber', hex: '#a5702f', label: 'Amber' },
];

export const CLOTH_COLORS: Swatch[] = [
  { id: 'oat', hex: '#ddcdb4', label: 'Oat' },
  { id: 'cream', hex: '#f2e9db', label: 'Cream' },
  { id: 'clay', hex: '#b76b4c', label: 'Clay' },
  { id: 'terracotta', hex: '#9d4f37', label: 'Terracotta' },
  { id: 'sage', hex: '#9aa585', label: 'Sage' },
  { id: 'olive', hex: '#5d6549', label: 'Olive' },
  { id: 'dusk', hex: '#5b6b7c', label: 'Dusk blue' },
  { id: 'slate', hex: '#3e4a55', label: 'Slate' },
  { id: 'plum', hex: '#6b4a58', label: 'Plum' },
  { id: 'charcoal', hex: '#2f2b28', label: 'Charcoal' },
  { id: 'rust', hex: '#8c4a33', label: 'Rust' },
  { id: 'linen', hex: '#cfc3ae', label: 'Linen' },
];

export const SHOE_COLORS: Swatch[] = [
  { id: 'chalk', hex: '#e8e1d4', label: 'Chalk' },
  { id: 'bark', hex: '#6a4a33', label: 'Bark' },
  { id: 'black', hex: '#232120', label: 'Black' },
  { id: 'clay', hex: '#a8613f', label: 'Clay' },
  { id: 'sage', hex: '#89927a', label: 'Sage' },
];

export const HAIR_STYLES: { id: HairStyle; label: string }[] = [
  { id: 'long-waves', label: 'Long waves' },
  { id: 'straight-long', label: 'Straight & long' },
  { id: 'bob', label: 'Soft bob' },
  { id: 'short', label: 'Short crop' },
  { id: 'bun', label: 'Low bun' },
  { id: 'curly', label: 'Curly' },
  { id: 'braid', label: 'Side braid' },
];

export const FACE_SHAPES: { id: FaceShape; label: string }[] = [
  { id: 'oval', label: 'Oval' },
  { id: 'heart', label: 'Heart' },
  { id: 'round', label: 'Round' },
];

export const EYE_SHAPES: { id: EyeShape; label: string }[] = [
  { id: 'almond', label: 'Almond' },
  { id: 'round', label: 'Round' },
  { id: 'wide', label: 'Wide' },
];

export const BROW_SHAPES: { id: BrowShape; label: string }[] = [
  { id: 'soft', label: 'Soft' },
  { id: 'straight', label: 'Straight' },
  { id: 'arched', label: 'Arched' },
];

export const MOUTH_SHAPES: { id: MouthShape; label: string }[] = [
  { id: 'soft', label: 'Soft' },
  { id: 'smile', label: 'Smile' },
  { id: 'full', label: 'Full' },
];

export const TOP_STYLES: { id: TopStyle; label: string }[] = [
  { id: 'sweater', label: 'Sweater' },
  { id: 'shirt', label: 'Shirt' },
  { id: 'tee', label: 'T-shirt' },
  { id: 'blouse', label: 'Blouse' },
  { id: 'hoodie', label: 'Hoodie' },
];

export const SLEEVES: { id: SleeveStyle; label: string }[] = [
  { id: 'long', label: 'Long' },
  { id: 'short', label: 'Short' },
  { id: 'sleeveless', label: 'Sleeveless' },
];

export const BOTTOM_STYLES: { id: BottomStyle; label: string }[] = [
  { id: 'trousers', label: 'Trousers' },
  { id: 'jeans', label: 'Jeans' },
  { id: 'skirt', label: 'Skirt' },
  { id: 'lounge', label: 'Lounge' },
];

export const SHOE_STYLES: { id: ShoeStyle; label: string }[] = [
  { id: 'sneakers', label: 'Sneakers' },
  { id: 'loafers', label: 'Loafers' },
  { id: 'slippers', label: 'Slippers' },
  { id: 'boots', label: 'Boots' },
];

export const GLASSES: { id: GlassesStyle; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'thin', label: 'Thin' },
  { id: 'round', label: 'Round' },
  { id: 'square', label: 'Square' },
];

export const ACCESSORIES: { id: AccessoryStyle; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'necklace', label: 'Necklace' },
  { id: 'scarf', label: 'Scarf' },
  { id: 'earrings', label: 'Earrings' },
  { id: 'tote', label: 'Tote bag' },
];

export const BUILDS: { id: BuildStyle; label: string }[] = [
  { id: 'slim', label: 'Slim' },
  { id: 'soft', label: 'Soft' },
  { id: 'athletic', label: 'Athletic' },
];

export const DEFAULT_APPEARANCE: Appearance = {
  v: 1,
  height: 1,
  build: 'slim',
  face: 'oval',
  skin: 'sand',
  hairStyle: 'long-waves',
  hairColor: 'chestnut',
  eyeShape: 'almond',
  eyeColor: 'hazel',
  brows: 'soft',
  mouth: 'soft',
  topStyle: 'sweater',
  topColor: 'oat',
  sleeve: 'long',
  bottomStyle: 'trousers',
  bottomColor: 'dusk',
  shoes: 'sneakers',
  shoeColor: 'chalk',
  glasses: 'none',
  accessory: 'none',
  accessoryColor: 'clay',
};

export const SECOND_APPEARANCE: Appearance = {
  ...DEFAULT_APPEARANCE,
  skin: 'amber',
  hairStyle: 'short',
  hairColor: 'ink',
  eyeShape: 'round',
  eyeColor: 'graphite',
  mouth: 'smile',
  build: 'athletic',
  topStyle: 'shirt',
  topColor: 'sage',
  bottomStyle: 'jeans',
  bottomColor: 'slate',
  shoes: 'loafers',
  shoeColor: 'bark',
};

export function swatchHex(list: Swatch[], id: string, fallback: string): string {
  return list.find((s) => s.id === id)?.hex ?? fallback;
}

export function skinHex(id: string): string {
  return swatchHex(SKIN_TONES, id, '#e4bd9d');
}

export function hairHex(id: string): string {
  return swatchHex(HAIR_COLORS, id, '#5a3524');
}

export function eyeHex(id: string): string {
  return swatchHex(EYE_COLORS, id, '#8a5f32');
}

export function clothHex(id: string): string {
  return swatchHex(CLOTH_COLORS, id, '#ddcdb4');
}

export function shoeHex(id: string): string {
  return swatchHex(SHOE_COLORS, id, '#e8e1d4');
}

const APPEARANCE_SETS = {
  face: FACE_SHAPES.map((x) => x.id),
  hairStyle: HAIR_STYLES.map((x) => x.id),
  eyeShape: EYE_SHAPES.map((x) => x.id),
  brows: BROW_SHAPES.map((x) => x.id),
  mouth: MOUTH_SHAPES.map((x) => x.id),
  topStyle: TOP_STYLES.map((x) => x.id),
  sleeve: SLEEVES.map((x) => x.id),
  bottomStyle: BOTTOM_STYLES.map((x) => x.id),
  shoes: SHOE_STYLES.map((x) => x.id),
  glasses: GLASSES.map((x) => x.id),
  accessory: ACCESSORIES.map((x) => x.id),
  build: BUILDS.map((x) => x.id),
  skin: SKIN_TONES.map((x) => x.id),
  hairColor: HAIR_COLORS.map((x) => x.id),
  eyeColor: EYE_COLORS.map((x) => x.id),
  topColor: CLOTH_COLORS.map((x) => x.id),
  bottomColor: CLOTH_COLORS.map((x) => x.id),
  shoeColor: SHOE_COLORS.map((x) => x.id),
  accessoryColor: CLOTH_COLORS.map((x) => x.id),
} as const;

/**
 * Structural + palette validation. Keeping every combination inside the
 * curated palettes is what keeps the character art coherent.
 */
export function validateAppearance(input: unknown): Appearance | null {
  if (!input || typeof input !== 'object') return null;
  const a = input as Record<string, unknown>;
  for (const [key, allowed] of Object.entries(APPEARANCE_SETS)) {
    if (typeof a[key] !== 'string' || !allowed.includes(a[key] as never)) return null;
  }
  const height = typeof a.height === 'number' ? a.height : NaN;
  if (!Number.isFinite(height) || height < 0.94 || height > 1.06) return null;
  return {
    v: 1,
    height: Math.round(height * 100) / 100,
    build: a.build as BuildStyle,
    face: a.face as FaceShape,
    skin: a.skin as string,
    hairStyle: a.hairStyle as HairStyle,
    hairColor: a.hairColor as string,
    eyeShape: a.eyeShape as EyeShape,
    eyeColor: a.eyeColor as string,
    brows: a.brows as BrowShape,
    mouth: a.mouth as MouthShape,
    topStyle: a.topStyle as TopStyle,
    topColor: a.topColor as string,
    sleeve: a.sleeve as SleeveStyle,
    bottomStyle: a.bottomStyle as BottomStyle,
    bottomColor: a.bottomColor as string,
    shoes: a.shoes as ShoeStyle,
    shoeColor: a.shoeColor as string,
    glasses: a.glasses as GlassesStyle,
    accessory: a.accessory as AccessoryStyle,
    accessoryColor: a.accessoryColor as string,
  };
}
