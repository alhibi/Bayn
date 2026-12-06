import type { Appearance } from '../../shared/types';
import {
  clothHex,
  eyeHex,
  hairHex,
  shoeHex,
  skinHex,
} from '../../shared/appearance';
import type { Expression, PoseFrame } from './poses';

/**
 * Original anime-inspired character rasteriser.
 *
 * The figure is drawn from a small forward-kinematic skeleton (hip, chest,
 * shoulders, elbows, knees) so every outfit, hairstyle and pose shares the
 * same proportions and lighting. Nothing here uses external art assets.
 */

export const CHAR_W = 280;
export const CHAR_H = 460;
const UNIT = 388; // character height in pixels
const CX = CHAR_W / 2;
const GROUND = CHAR_H;

type Pt = { x: number; y: number };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hex(r: number, g: number, b: number): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function shade(color: string, amount: number): string {
  const [r, g, b] = rgb(color);
  if (amount >= 0) {
    return hex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  }
  const t = 1 + amount;
  return hex(r * t, g * t, b * t);
}

function alpha(color: string, a: number): string {
  const [r, g, b] = rgb(color);
  return `rgba(${r},${g},${b},${a})`;
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return hex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

const P = (x: number, y: number): Pt => ({ x: CX + x * UNIT, y: GROUND - y * UNIT });

/* ------------------------------------------------------------------ */
/* Skeleton                                                            */
/* ------------------------------------------------------------------ */

interface Skeleton {
  hip: Pt;
  neck: Pt;
  chest: Pt;
  head: Pt;
  shoulderL: Pt;
  shoulderR: Pt;
  elbowL: Pt;
  elbowR: Pt;
  handL: Pt;
  handR: Pt;
  hipL: Pt;
  hipR: Pt;
  kneeL: Pt;
  kneeR: Pt;
  ankleL: Pt;
  ankleR: Pt;
  footL: Pt;
  footR: Pt;
  shoulderWidth: number;
}

// All body lengths are expressed in the same normalized units as the
// skeleton, then converted to canvas pixels through UNIT.
const UPPER_ARM = 0.152 * UNIT;
const FOREARM = 0.142 * UNIT;
const THIGH = 0.212 * UNIT;
const SHIN = 0.218 * UNIT;

function armPoint(from: Pt, angle: number, length: number): Pt {
  // Canvas Y grows downward; angle 0 is a relaxed limb hanging down.
  return { x: from.x + Math.sin(angle) * length, y: from.y + Math.cos(angle) * length };
}

function buildSkeleton(pose: PoseFrame, appearance: Appearance): Skeleton {
  const build = appearance.build === 'athletic' ? 1.06 : appearance.build === 'soft' ? 1.04 : 1;
  const hip = P(pose.hipX, pose.hipY);
  const torso = 0.292 * UNIT;
  const neck = {
    x: hip.x + Math.sin(pose.lean) * torso,
    y: hip.y - Math.cos(pose.lean) * torso,
  };
  const chest = {
    x: hip.x + Math.sin(pose.lean) * torso * 0.68,
    y: hip.y - Math.cos(pose.lean) * torso * 0.68,
  };
  const perp = { x: Math.cos(pose.lean), y: Math.sin(pose.lean) };
  const halfShoulder = 0.108 * build * UNIT;
  const shoulderL = {
    x: chest.x - perp.x * halfShoulder,
    y: chest.y - perp.y * halfShoulder,
  };
  const shoulderR = {
    x: chest.x + perp.x * halfShoulder,
    y: chest.y + perp.y * halfShoulder,
  };
  const headOffset = 0.082 * UNIT;
  const head = {
    x: neck.x + Math.sin(pose.lean + pose.headTilt) * headOffset,
    y: neck.y - Math.cos(pose.lean + pose.headTilt) * headOffset,
  };

  const elbowL = armPoint(shoulderL, pose.lean + pose.armL.s, UPPER_ARM);
  const elbowR = armPoint(shoulderR, pose.lean + pose.armR.s, UPPER_ARM);
  const handL = armPoint(elbowL, pose.lean + pose.armL.s + pose.armL.e, FOREARM);
  const handR = armPoint(elbowR, pose.lean + pose.armR.s + pose.armR.e, FOREARM);

  const hipHalf = 0.048 * build * UNIT;
  const hipL = { x: hip.x - hipHalf, y: hip.y - 0.005 * UNIT };
  const hipR = { x: hip.x + hipHalf, y: hip.y - 0.005 * UNIT };
  const kneeL = armPoint(hipL, pose.legL.h, THIGH);
  const kneeR = armPoint(hipR, pose.legR.h, THIGH);
  const ankleL = armPoint(kneeL, pose.legL.h + pose.legL.k, SHIN);
  const ankleR = armPoint(kneeR, pose.legR.h + pose.legR.k, SHIN);
  const footL = { x: ankleL.x - 0.012 * UNIT, y: ankleL.y - 0.028 * UNIT };
  const footR = { x: ankleR.x + 0.012 * UNIT, y: ankleR.y - 0.028 * UNIT };

  return {
    hip,
    neck,
    chest,
    head,
    shoulderL,
    shoulderR,
    elbowL,
    elbowR,
    handL,
    handR,
    hipL,
    hipR,
    kneeL,
    kneeR,
    ankleL,
    ankleR,
    footL,
    footR,
    shoulderWidth: halfShoulder * 2,
  };
}

/* ------------------------------------------------------------------ */
/* Drawing primitives                                                  */
/* ------------------------------------------------------------------ */

function strokeLimb(
  ctx: CanvasRenderingContext2D,
  a: Pt,
  b: Pt,
  width: number,
  color: string,
  light = 0.12,
): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();

  // soft rim light on the left edge
  ctx.strokeStyle = alpha(shade(color, 0.5), light);
  ctx.lineWidth = Math.max(1.5, width * 0.24);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * width * 0.24;
  const ny = (dx / len) * width * 0.24;
  ctx.beginPath();
  ctx.moveTo(a.x + nx, a.y + ny);
  ctx.lineTo(b.x + nx, b.y + ny);
  ctx.stroke();
}

function ellipse(
  ctx: CanvasRenderingContext2D,
  at: Pt,
  rx: number,
  ry: number,
  fill: string,
  rotation = 0,
): void {
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, rx, ry, rotation, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* Hair                                                                */
/* ------------------------------------------------------------------ */

function drawHairBack(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  pose: PoseFrame,
): void {
  const base = hairHex(appearance.hairColor);
  const dark = shade(base, -0.24);
  const headR = 0.07 * UNIT;
  const sway = pose.hairSway * UNIT * 0.4;
  const style = appearance.hairStyle;
  const hx = sk.head.x;
  const hy = sk.head.y;

  ctx.save();
  if (style === 'long-waves' || style === 'straight-long' || style === 'braid') {
    const length = style === 'straight-long' ? 0.34 : 0.3;
    const drop = length * UNIT;
    const width = (style === 'straight-long' ? 0.118 : 0.135) * UNIT;
    ctx.beginPath();
    ctx.moveTo(hx - headR * 0.95, hy - headR * 0.2);
    ctx.bezierCurveTo(
      hx - width,
      hy + drop * 0.45,
      hx - width * (style === 'long-waves' ? 1.35 : 1.05) + sway,
      hy + drop * 0.9,
      hx - width * 0.55 + sway,
      hy + drop,
    );
    ctx.quadraticCurveTo(hx + sway, hy + drop * 0.98, hx + width * 0.55 + sway, hy + drop);
    ctx.bezierCurveTo(
      hx + width * (style === 'long-waves' ? 1.35 : 1.05) + sway,
      hy + drop * 0.9,
      hx + width,
      hy + drop * 0.45,
      hx + headR * 0.95,
      hy - headR * 0.2,
    );
    ctx.closePath();
    ctx.fillStyle = dark;
    ctx.fill();

    // gentle interior waves
    ctx.strokeStyle = alpha(shade(base, 0.18), 0.55);
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 2) {
      ctx.beginPath();
      ctx.moveTo(hx + i * headR * 0.5, hy + headR * 0.7);
      ctx.bezierCurveTo(
        hx + i * width * 0.8 + sway,
        hy + drop * 0.45,
        hx + i * width * 0.5 + sway,
        hy + drop * 0.72,
        hx + i * width * 0.42 + sway,
        hy + drop * 0.9,
      );
      ctx.stroke();
    }
  } else if (style === 'bob') {
    ctx.beginPath();
    ctx.roundRect(
      hx - headR * 1.18,
      hy - headR * 1.2,
      headR * 2.36,
      headR * 2.7,
      headR * 1.1,
    );
    ctx.fillStyle = dark;
    ctx.fill();
  } else if (style === 'curly') {
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const rx = hx + Math.cos(angle) * headR * 0.9;
      const ry = hy + Math.sin(angle) * headR * 0.85 - headR * 0.1;
      ellipse(ctx, { x: rx, y: ry }, headR * 0.45, headR * 0.45, i % 2 ? dark : base);
    }
  } else if (style === 'bun') {
    ellipse(ctx, { x: hx, y: hy - headR * 0.95 }, headR * 0.55, headR * 0.5, dark);
  }
  ctx.restore();
}

function drawHairFront(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  pose: PoseFrame,
): void {
  const base = hairHex(appearance.hairColor);
  const light = shade(base, 0.2);
  const shadow = shade(base, -0.18);
  const r = 0.071 * UNIT;
  const hx = sk.head.x;
  const hy = sk.head.y;
  const tilt = pose.headTilt;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(tilt);
  const style = appearance.hairStyle;

  const crown = () => {
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.16, r * 1.16, r * 1.06, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(r * 0.9, -r * 0.2, r * 0.62, -r * 0.05);
    ctx.quadraticCurveTo(r * 0.1, -r * 0.62, -r * 0.36, -r * 0.22);
    ctx.quadraticCurveTo(-r * 0.7, -r * 0.1, -r * 1.16, -r * 0.15);
    ctx.closePath();
    ctx.fillStyle = base;
    ctx.fill();
  };

  if (style === 'short') {
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.25, r * 1.1, r * 0.94, 0, Math.PI, Math.PI * 2.02);
    ctx.quadraticCurveTo(r * 0.6, -r * 0.05, r * 0.3, -r * 0.5);
    ctx.quadraticCurveTo(0, -r * 0.2, -r * 0.42, -r * 0.5);
    ctx.quadraticCurveTo(-r * 0.75, -r * 0.1, -r * 1.1, -r * 0.25);
    ctx.closePath();
    ctx.fillStyle = base;
    ctx.fill();
  } else if (style === 'bob') {
    crown();
    ctx.beginPath();
    ctx.moveTo(-r * 1.15, -r * 0.1);
    ctx.quadraticCurveTo(-r * 1.3, r * 0.75, -r * 0.72, r * 0.92);
    ctx.quadraticCurveTo(-r * 0.2, r * 0.5, -r * 0.18, -r * 0.1);
    ctx.fillStyle = base;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 1.15, -r * 0.1);
    ctx.quadraticCurveTo(r * 1.3, r * 0.75, r * 0.72, r * 0.92);
    ctx.quadraticCurveTo(r * 0.25, r * 0.55, r * 0.28, -r * 0.1);
    ctx.fillStyle = base;
    ctx.fill();
  } else if (style === 'bun') {
    crown();
    ctx.beginPath();
    ctx.moveTo(-r * 1.12, -r * 0.16);
    ctx.quadraticCurveTo(-r * 0.95, r * 0.24, -r * 0.5, r * 0.1);
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.3, -r * 1.12, -r * 0.16);
    ctx.fillStyle = base;
    ctx.fill();
  } else if (style === 'curly') {
    for (let i = 0; i < 9; i++) {
      const angle = Math.PI * (1 + i / 8);
      ellipse(
        ctx,
        { x: Math.cos(angle) * r * 0.86, y: Math.sin(angle) * r * 0.78 - r * 0.1 },
        r * 0.34,
        r * 0.34,
        i % 2 ? base : light,
      );
    }
  } else if (style === 'braid') {
    crown();
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      ellipse(
        ctx,
        { x: r * 0.98 - i * 2, y: r * 0.25 + i * r * 0.24 },
        r * 0.24 - i * 1.4,
        r * 0.22 - i * 1.2,
        i % 2 ? base : light,
      );
    }
  } else {
    crown();
    // A side sweep should frame the forehead, never blind an eye.
    ctx.beginPath();
    ctx.moveTo(-r * 1.05, -r * 0.12);
    ctx.quadraticCurveTo(-r * 0.82, -r * 0.02, -r * 0.34, -r * 0.06);
    ctx.quadraticCurveTo(-r * 0.42, -r * 0.34, -r * 1.05, -r * 0.12);
    ctx.fillStyle = shadow;
    ctx.fill();
  }

  // highlight arc
  ctx.beginPath();
  ctx.ellipse(-r * 0.1, -r * 0.55, r * 0.72, r * 0.32, -0.18, Math.PI * 0.95, Math.PI * 1.85);
  ctx.strokeStyle = alpha(light, 0.6);
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Face                                                                */
/* ------------------------------------------------------------------ */

function drawFace(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  pose: PoseFrame,
  blink: number,
): void {
  const skin = skinHex(appearance.skin);
  const shadow = shade(skin, -0.13);
  const cheek = shade(skin, -0.06);
  const r = 0.072 * UNIT;
  const ry = appearance.face === 'round' ? r * 1.02 : appearance.face === 'heart' ? r * 1.12 : r * 1.1;
  const eyeColor = eyeHex(appearance.eyeColor);

  ctx.save();
  ctx.translate(sk.head.x, sk.head.y);
  ctx.rotate(pose.headTilt);

  // ears
  ellipse(ctx, { x: -r * 0.98, y: 0 }, r * 0.13, r * 0.2, shadow);
  ellipse(ctx, { x: r * 0.98, y: 0 }, r * 0.13, r * 0.2, shadow);

  // jaw / neck shading
  ctx.beginPath();
  ctx.moveTo(-r * 0.34, -ry * 0.02);
  ctx.quadraticCurveTo(0, ry * 1.02, r * 0.34, -ry * 0.02);
  ctx.fillStyle = cheeks(skin, cheek);
  ctx.fill();

  // face shape
  ctx.beginPath();
  if (appearance.face === 'heart') {
    ctx.moveTo(0, ry * 1.04);
    ctx.bezierCurveTo(-r * 0.9, ry * 0.55, -r * 1.06, -ry * 0.3, -r * 0.86, -ry * 0.62);
    ctx.bezierCurveTo(-r * 0.6, -ry * 1.05, r * 0.6, -ry * 1.05, r * 0.86, -ry * 0.62);
    ctx.bezierCurveTo(r * 1.06, -ry * 0.3, r * 0.9, ry * 0.55, 0, ry * 1.04);
  } else {
    ctx.moveTo(0, ry);
    ctx.bezierCurveTo(-r * 1.0, ry * 0.62, -r * 1.02, -ry * 0.3, -r * 0.84, -ry * 0.58);
    ctx.bezierCurveTo(-r * 0.58, -ry, r * 0.58, -ry, r * 0.84, -ry * 0.58);
    ctx.bezierCurveTo(r * 1.02, -ry * 0.3, r * 1.0, ry * 0.62, 0, ry);
  }
  ctx.closePath();
  ctx.fillStyle = skin;
  ctx.fill();
  // subtle lower-face shading
  ctx.save();
  ctx.clip();
  const grad = ctx.createLinearGradient(0, -ry, 0, ry);
  grad.addColorStop(0.55, alpha(shadow, 0));
  grad.addColorStop(1, alpha(shadow, 0.35));
  ctx.fillStyle = grad;
  ctx.fillRect(-r * 1.2, -ry, r * 2.4, ry * 2);
  ctx.restore();

  // blush
  ctx.globalAlpha = 0.35;
  ellipse(ctx, { x: -r * 0.52, y: ry * 0.34 }, r * 0.2, r * 0.1, '#d88a7a');
  ellipse(ctx, { x: r * 0.52, y: ry * 0.34 }, r * 0.2, r * 0.1, '#d88a7a');
  ctx.globalAlpha = 1;

  const eyeY = -ry * 0.02;
  const eyeX = r * 0.43;
  const closed = blink > 0.55 || pose.expression === 'happy' || pose.expression === 'sleepy';
  const eyeScaleY = pose.expression === 'surprised' ? 1.15 : appearance.eyeShape === 'wide' ? 1.08 : 1;

  for (const side of [-1, 1]) {
    const ex = eyeX * side;
    if (pose.expression === 'happy') {
      ctx.beginPath();
      ctx.arc(ex, eyeY + r * 0.04, r * 0.15, Math.PI * 1.1, Math.PI * 1.9);
      ctx.strokeStyle = '#3a2a22';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    } else if (pose.expression === 'sleepy') {
      ctx.beginPath();
      ctx.arc(ex, eyeY - r * 0.04, r * 0.15, 0.15, Math.PI - 0.15);
      ctx.strokeStyle = '#3a2a22';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, eyeY - r * 0.04, r * 0.05, 0, Math.PI * 2);
      ctx.fillStyle = eyeColor;
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (closed && blink > 0.55) {
      ctx.beginPath();
      ctx.arc(ex, eyeY - r * 0.02, r * 0.14, 0.1, Math.PI - 0.1);
      ctx.strokeStyle = '#3a2a22';
      ctx.lineWidth = 2.3;
      ctx.stroke();
    } else {
      const wide = appearance.eyeShape === 'round' ? 1.08 : appearance.eyeShape === 'wide' ? 1.14 : 1;
      const eyeW = r * 0.19 * wide;
      const eyeH = r * 0.2 * eyeScaleY * wide;
      // sclera
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, eyeW, eyeH, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fbf5ec';
      ctx.fill();
      // iris
      const irisR = eyeH * 0.78;
      const iris = ctx.createRadialGradient(ex, eyeY - irisR * 0.15, irisR * 0.2, ex, eyeY, irisR);
      iris.addColorStop(0, shade(eyeColor, 0.25));
      iris.addColorStop(0.72, eyeColor);
      iris.addColorStop(1, shade(eyeColor, -0.4));
      ctx.beginPath();
      ctx.arc(ex, eyeY + eyeH * 0.06, irisR, 0, Math.PI * 2);
      ctx.fillStyle = iris;
      ctx.fill();
      // pupil
      ctx.beginPath();
      ctx.arc(ex, eyeY + eyeH * 0.08, irisR * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#241a16';
      ctx.fill();
      // highlights
      ellipse(ctx, { x: ex - irisR * 0.32, y: eyeY - irisR * 0.35 }, irisR * 0.24, irisR * 0.24, '#ffffff');
      ellipse(ctx, { x: ex + irisR * 0.36, y: eyeY + irisR * 0.4 }, irisR * 0.11, irisR * 0.11, alpha('#ffffff', 0.8));
      // upper lash line
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, eyeW * 1.04, eyeH * 1.02, 0, Math.PI * 1.03, Math.PI * 1.97);
      ctx.strokeStyle = '#2c1f1a';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      // outer corner
      ctx.beginPath();
      ctx.moveTo(ex + side * eyeW * 0.98, eyeY - eyeH * 0.35);
      ctx.lineTo(ex + side * eyeW * 1.24, eyeY - eyeH * 0.58);
      ctx.stroke();
    }
  }

  // brows
  const browY = eyeY - r * 0.36;
  for (const side of [-1, 1]) {
    const ex = eyeX * side;
    ctx.beginPath();
    if (appearance.brows === 'straight') {
      ctx.moveTo(ex - r * 0.16, browY + r * 0.02);
      ctx.lineTo(ex + r * 0.16, browY);
    } else if (appearance.brows === 'arched') {
      ctx.moveTo(ex - r * 0.17, browY + r * 0.04);
      ctx.quadraticCurveTo(ex, browY - r * 0.1, ex + r * 0.17, browY + r * 0.05);
    } else {
      ctx.moveTo(ex - r * 0.16, browY + r * 0.02);
      ctx.quadraticCurveTo(ex, browY - r * 0.04, ex + r * 0.16, browY + r * 0.03);
    }
    ctx.strokeStyle = alpha(shade(hairHex(appearance.hairColor), -0.25), 0.9);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // nose
  ctx.beginPath();
  ctx.moveTo(r * 0.04, ry * 0.2);
  ctx.quadraticCurveTo(r * 0.1, ry * 0.28, r * 0.02, ry * 0.29);
  ctx.strokeStyle = alpha(shadow, 0.55);
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // mouth
  const my = ry * 0.52;
  ctx.lineCap = 'round';
  if (pose.expression === 'smile' || pose.expression === 'happy') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, my);
    ctx.quadraticCurveTo(0, my + r * 0.11, r * 0.15, my);
    ctx.strokeStyle = '#8a4f45';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else if (pose.expression === 'surprised') {
    ellipse(ctx, { x: 0, y: my + r * 0.02 }, r * 0.075, r * 0.1, '#8a4f45');
  } else if (pose.expression === 'sad') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.12, my + r * 0.03);
    ctx.quadraticCurveTo(0, my - r * 0.03, r * 0.12, my + r * 0.03);
    ctx.strokeStyle = '#8a4f45';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (appearance.mouth === 'full') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.14, my);
    ctx.quadraticCurveTo(0, my + r * 0.13, r * 0.14, my);
    ctx.quadraticCurveTo(0, my + r * 0.02, -r * 0.14, my);
    ctx.fillStyle = '#9a5a4e';
    ctx.fill();
  } else if (appearance.mouth === 'smile') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.12, my);
    ctx.quadraticCurveTo(0, my + r * 0.07, r * 0.12, my);
    ctx.strokeStyle = '#8a4f45';
    ctx.lineWidth = 1.9;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, my);
    ctx.quadraticCurveTo(0, my + r * 0.03, r * 0.1, my);
    ctx.strokeStyle = '#8a4f45';
    ctx.lineWidth = 1.9;
    ctx.stroke();
  }

  ctx.restore();
}

// cheek helper kept separate so the gradient stays cheap
function cheeks(light: string, shadow: string): CanvasGradient | string {
  return mix(light, shadow, 0.5);
}

/* ------------------------------------------------------------------ */
/* Garments                                                            */
/* ------------------------------------------------------------------ */

function drawTorso(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  pose: PoseFrame,
): void {
  const cloth = clothHex(appearance.topColor);
  const dark = shade(cloth, -0.2);
  const light = shade(cloth, 0.16);
  const skin = skinHex(appearance.skin);
  const build = appearance.build === 'athletic' ? 1.06 : appearance.build === 'soft' ? 1.05 : 1;
  const hipHalf = 0.058 * build * UNIT;
  const waistHalf = 0.052 * build * UNIT;
  const shoulderHalf = (sk.shoulderWidth / 2) * 1.12;
  const hip = sk.hip;
  const chest = sk.chest;
  const shoulderY = (sk.shoulderL.y + sk.shoulderR.y) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(hip.x - hipHalf, hip.y + 0.012 * UNIT);
  ctx.quadraticCurveTo(hip.x - waistHalf * 1.05, hip.y - 0.06 * UNIT, chest.x - waistHalf, chest.y + 0.02 * UNIT);
  ctx.quadraticCurveTo(chest.x - shoulderHalf, chest.y - 0.06 * UNIT, sk.shoulderL.x, shoulderY - 0.012 * UNIT);
  ctx.quadraticCurveTo(sk.neck.x, sk.neck.y - 0.022 * UNIT, sk.shoulderR.x, shoulderY - 0.012 * UNIT);
  ctx.quadraticCurveTo(chest.x + shoulderHalf, chest.y - 0.06 * UNIT, chest.x + waistHalf, chest.y + 0.02 * UNIT);
  ctx.quadraticCurveTo(hip.x + waistHalf * 1.05, hip.y - 0.06 * UNIT, hip.x + hipHalf, hip.y + 0.012 * UNIT);
  ctx.closePath();
  ctx.fillStyle = cloth;
  ctx.fill();

  // fabric shading
  ctx.save();
  ctx.clip();
  const grad = ctx.createLinearGradient(hip.x - hipHalf, chest.y, hip.x + hipHalf, hip.y);
  grad.addColorStop(0, alpha(light, 0.5));
  grad.addColorStop(0.55, alpha(cloth, 0));
  grad.addColorStop(1, alpha(dark, 0.55));
  ctx.fillStyle = grad;
  ctx.fillRect(hip.x - hipHalf * 2, chest.y - 0.1 * UNIT, hipHalf * 4, 0.45 * UNIT);
  ctx.restore();

  // neckline
  const neckY = sk.neck.y + 0.006 * UNIT;
  if (appearance.topStyle === 'shirt' || appearance.topStyle === 'blouse') {
    const vDepth = appearance.topStyle === 'blouse' ? 0.09 : 0.045;
    ctx.beginPath();
    ctx.moveTo(sk.neck.x - 0.052 * UNIT, neckY);
    ctx.lineTo(sk.neck.x, neckY + vDepth * UNIT);
    ctx.lineTo(sk.neck.x + 0.052 * UNIT, neckY);
    ctx.closePath();
    ctx.fillStyle = skin;
    ctx.fill();
    // collar
    ctx.beginPath();
    ctx.moveTo(sk.neck.x - 0.062 * UNIT, neckY + 0.004 * UNIT);
    ctx.lineTo(sk.neck.x - 0.014 * UNIT, neckY + 0.002 * UNIT);
    ctx.lineTo(sk.neck.x, neckY + 0.05 * UNIT);
    ctx.lineTo(sk.neck.x - 0.06 * UNIT, neckY + 0.028 * UNIT);
    ctx.closePath();
    ctx.fillStyle = light;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sk.neck.x + 0.062 * UNIT, neckY + 0.004 * UNIT);
    ctx.lineTo(sk.neck.x + 0.014 * UNIT, neckY + 0.002 * UNIT);
    ctx.lineTo(sk.neck.x, neckY + 0.05 * UNIT);
    ctx.lineTo(sk.neck.x + 0.06 * UNIT, neckY + 0.028 * UNIT);
    ctx.closePath();
    ctx.fillStyle = light;
    ctx.fill();
    // buttons
    if (appearance.topStyle === 'shirt') {
      ctx.fillStyle = shade(cloth, -0.35);
      for (let i = 0; i < 3; i++) {
        const by = chest.y + 0.05 * UNIT + i * 0.052 * UNIT;
        ctx.beginPath();
        ctx.arc(sk.neck.x, by, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = alpha(dark, 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sk.neck.x - 0.05 * UNIT, neckY + 0.09 * UNIT);
      ctx.lineTo(sk.neck.x + 0.04 * UNIT, neckY + 0.12 * UNIT);
      ctx.stroke();
    }
  } else if (appearance.topStyle === 'sweater' || appearance.topStyle === 'hoodie') {
    // ribbed collar
    ctx.beginPath();
    ctx.ellipse(sk.neck.x, neckY + 0.004 * UNIT, 0.058 * UNIT, 0.026 * UNIT, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(cloth, -0.12);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(sk.neck.x, neckY, 0.048 * UNIT, 0.019 * UNIT, 0, 0, Math.PI * 2);
    ctx.fillStyle = skin;
    ctx.fill();
    if (appearance.topStyle === 'hoodie') {
      ctx.beginPath();
      ctx.ellipse(sk.neck.x, sk.neck.y + 0.03 * UNIT, 0.085 * UNIT, 0.055 * UNIT, 0, Math.PI, Math.PI * 2);
      ctx.fillStyle = shade(cloth, -0.08);
      ctx.fill();
      ctx.strokeStyle = light;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sk.neck.x - 0.022 * UNIT, neckY + 0.03 * UNIT);
      ctx.lineTo(sk.neck.x - 0.03 * UNIT, neckY + 0.12 * UNIT);
      ctx.moveTo(sk.neck.x + 0.022 * UNIT, neckY + 0.03 * UNIT);
      ctx.lineTo(sk.neck.x + 0.03 * UNIT, neckY + 0.12 * UNIT);
      ctx.stroke();
    }
  } else {
    // crew neck tee
    ctx.beginPath();
    ctx.ellipse(sk.neck.x, neckY, 0.055 * UNIT, 0.022 * UNIT, 0, 0, Math.PI);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(sk.neck.x, neckY - 0.004 * UNIT, 0.06 * UNIT, 0.026 * UNIT, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = shade(cloth, -0.16);
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // hem
  if (appearance.topStyle === 'sweater' || appearance.topStyle === 'hoodie') {
    ctx.beginPath();
    ctx.moveTo(hip.x - hipHalf, hip.y + 0.012 * UNIT);
    ctx.quadraticCurveTo(hip.x, hip.y + 0.03 * UNIT, hip.x + hipHalf, hip.y + 0.012 * UNIT);
    ctx.strokeStyle = alpha(shade(cloth, -0.24), 0.9);
    ctx.lineWidth = 7;
    ctx.stroke();
  }

  if (pose.book) {
    drawBook(ctx, sk);
  }
  ctx.restore();
}

function drawBook(ctx: CanvasRenderingContext2D, sk: Skeleton): void {
  const cx = (sk.handL.x + sk.handR.x) / 2;
  const cy = (sk.handL.y + sk.handR.y) / 2 + 4;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.06);
  const w = 46;
  const h = 34;
  ctx.fillStyle = '#7a3f35';
  roundRect(ctx, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 3);
  ctx.fill();
  ctx.fillStyle = '#e8dcc8';
  roundRect(ctx, -w / 2, -h / 2, w / 2 - 1, h, 2);
  ctx.fill();
  roundRect(ctx, 1, -h / 2, w / 2 - 1, h, 2);
  ctx.fill();
  ctx.strokeStyle = alpha('#5a4433', 0.3);
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 6, -h / 2 + 9 + i * 8);
    ctx.lineTo(-4, -h / 2 + 9 + i * 8);
    ctx.moveTo(6, -h / 2 + 9 + i * 8);
    ctx.lineTo(w / 2 - 6, -h / 2 + 9 + i * 8);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Arms, hands, legs                                                   */
/* ------------------------------------------------------------------ */

function drawArm(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  side: 'L' | 'R',
  back = false,
): void {
  const skin = skinHex(appearance.skin);
  const shadow = shade(skin, -0.16);
  const cloth = clothHex(appearance.topColor);
  const sleeve = appearance.sleeve;
  const shoulder = side === 'L' ? sk.shoulderL : sk.shoulderR;
  const elbow = side === 'L' ? sk.elbowL : sk.elbowR;
  const hand = side === 'L' ? sk.handL : sk.handR;
  const armColor = back ? mix(skin, '#4a3020', 0.14) : skin;
  const upperWidth = sleeve === 'sleeveless' ? 0.044 * UNIT : 0.055 * UNIT;
  const lowerWidth = sleeve === 'long' ? 0.048 * UNIT : sleeve === 'short' ? 0.045 * UNIT : 0.042 * UNIT;

  // A warm contour keeps the arm readable when the sleeve and torso share a
  // colour, without turning the figure into an outlined cartoon.
  const contour = shade(sleeve === 'sleeveless' ? armColor : cloth, back ? -0.3 : -0.23);
  ctx.lineCap = 'round';
  ctx.strokeStyle = alpha(contour, 0.72);
  ctx.lineWidth = upperWidth + 2.2;
  ctx.beginPath();
  ctx.moveTo(shoulder.x, shoulder.y);
  ctx.lineTo(elbow.x, elbow.y);
  ctx.stroke();
  if (sleeve !== 'short') {
    ctx.lineWidth = lowerWidth + 2.2;
    ctx.beginPath();
    ctx.moveTo(elbow.x, elbow.y);
    ctx.lineTo(hand.x, hand.y);
    ctx.stroke();
  }

  // upper arm
  if (sleeve !== 'sleeveless') {
    strokeLimb(ctx, shoulder, elbow, upperWidth, back ? shade(cloth, -0.08) : cloth);
    if (sleeve === 'short') {
      strokeLimb(ctx, elbow, hand, lowerWidth, armColor);
    } else {
      strokeLimb(ctx, elbow, hand, lowerWidth, back ? shade(cloth, -0.05) : cloth);
    }
  } else {
    strokeLimb(ctx, shoulder, elbow, upperWidth, armColor);
    strokeLimb(ctx, elbow, hand, lowerWidth, armColor);
  }

  if (sleeve === 'long') {
    // cuff
    ctx.fillStyle = shade(cloth, -0.14);
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 0.02 * UNIT, 0, Math.PI * 2);
    ctx.fill();
  }

  // hand
  ellipse(ctx, hand, 0.024 * UNIT, 0.028 * UNIT, shade(armColor, 0.02), 0.1);
  ctx.strokeStyle = alpha(shadow, 0.5);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(hand.x - 0.008 * UNIT, hand.y - 0.006 * UNIT);
  ctx.lineTo(hand.x + 0.006 * UNIT, hand.y - 0.002 * UNIT);
  ctx.stroke();
}

function drawLeg(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  side: 'L' | 'R',
): void {
  const skin = skinHex(appearance.skin);
  const cloth = clothHex(appearance.bottomColor);
  const shoe = shoeHex(appearance.shoeColor);
  const hip = side === 'L' ? sk.hipL : sk.hipR;
  const knee = side === 'L' ? sk.kneeL : sk.kneeR;
  const ankle = side === 'L' ? sk.ankleL : sk.ankleR;
  const foot = side === 'L' ? sk.footL : sk.footR;
  const style = appearance.bottomStyle;

  if (style === 'skirt') {
    // legs remain bare under a skirt
    strokeLimb(ctx, knee, ankle, 0.046 * UNIT, skin);
    strokeLimb(ctx, hip, knee, 0.055 * UNIT, mix(skin, '#e8c4a8', 0.2));
  } else {
    const legColor = style === 'jeans' ? cloth : cloth;
    strokeLimb(ctx, hip, knee, 0.062 * UNIT, legColor);
    strokeLimb(ctx, knee, ankle, 0.052 * UNIT, legColor);
    if (style === 'jeans') {
      ctx.strokeStyle = alpha(shade(cloth, 0.3), 0.6);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(knee.x - 0.014 * UNIT, knee.y);
      ctx.lineTo(ankle.x - 0.01 * UNIT, ankle.y - 0.01 * UNIT);
      ctx.stroke();
    }
    if (style === 'lounge') {
      ctx.strokeStyle = alpha(shade(cloth, -0.2), 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ankle.x - 0.026 * UNIT, ankle.y + 0.01 * UNIT);
      ctx.lineTo(ankle.x + 0.026 * UNIT, ankle.y + 0.01 * UNIT);
      ctx.stroke();
    }
  }

  // shoe
  ctx.save();
  ctx.translate(foot.x, foot.y);
  const angle = Math.atan2(ankle.y - knee.y, ankle.x - knee.x) + Math.PI / 2;
  ctx.rotate(clamp(angle, -0.6, 0.6));
  if (appearance.shoes === 'sneakers') {
    ctx.fillStyle = shoe;
    roundRect(ctx, -0.032 * UNIT, -0.012 * UNIT, 0.075 * UNIT, 0.036 * UNIT, 0.014 * UNIT);
    ctx.fill();
    ctx.fillStyle = shade(shoe, -0.35);
    roundRect(ctx, -0.032 * UNIT, 0.014 * UNIT, 0.075 * UNIT, 0.012 * UNIT, 0.006 * UNIT);
    ctx.fill();
  } else if (appearance.shoes === 'boots') {
    ctx.fillStyle = shade(shoe, -0.12);
    roundRect(ctx, -0.03 * UNIT, -0.055 * UNIT, 0.068 * UNIT, 0.085 * UNIT, 0.012 * UNIT);
    ctx.fill();
    ctx.fillStyle = shade(shoe, -0.4);
    roundRect(ctx, -0.032 * UNIT, 0.02 * UNIT, 0.072 * UNIT, 0.012 * UNIT, 0.005 * UNIT);
    ctx.fill();
  } else if (appearance.shoes === 'slippers') {
    ctx.fillStyle = shoe;
    roundRect(ctx, -0.03 * UNIT, -0.004 * UNIT, 0.07 * UNIT, 0.028 * UNIT, 0.012 * UNIT);
    ctx.fill();
    ctx.strokeStyle = alpha(shade(shoe, -0.3), 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-0.02 * UNIT, -0.002 * UNIT);
    ctx.quadraticCurveTo(0.005 * UNIT, -0.018 * UNIT, 0.03 * UNIT, -0.002 * UNIT);
    ctx.stroke();
  } else {
    ctx.fillStyle = shoe;
    roundRect(ctx, -0.031 * UNIT, -0.006 * UNIT, 0.072 * UNIT, 0.03 * UNIT, 0.01 * UNIT);
    ctx.fill();
    ctx.fillStyle = alpha(shade(shoe, -0.45), 0.9);
    roundRect(ctx, -0.031 * UNIT, 0.018 * UNIT, 0.072 * UNIT, 0.008 * UNIT, 0.004 * UNIT);
    ctx.fill();
  }
  ctx.restore();
}

function drawSkirt(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
): void {
  if (appearance.bottomStyle !== 'skirt') return;
  const cloth = clothHex(appearance.bottomColor);
  const hip = sk.hip;
  const width = 0.14 * UNIT;
  const topW = 0.062 * UNIT;
  const hemY = Math.min(sk.kneeL.y, sk.kneeR.y) + 0.035 * UNIT;
  ctx.beginPath();
  ctx.moveTo(hip.x - topW, hip.y - 0.02 * UNIT);
  ctx.quadraticCurveTo(hip.x - width * 1.1, (hip.y + hemY) / 2, hip.x - width, hemY);
  ctx.quadraticCurveTo(hip.x, hemY + 0.02 * UNIT, hip.x + width, hemY);
  ctx.quadraticCurveTo(hip.x + width * 1.1, (hip.y + hemY) / 2, hip.x + topW, hip.y - 0.02 * UNIT);
  ctx.closePath();
  ctx.fillStyle = cloth;
  ctx.fill();
  ctx.strokeStyle = alpha(shade(cloth, -0.24), 0.8);
  ctx.lineWidth = 1.6;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(hip.x + i * topW * 0.6, hip.y);
    ctx.lineTo(hip.x + i * width * 0.72, hemY - 0.006 * UNIT);
    ctx.stroke();
  }
}

function drawAccessories(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  sk: Skeleton,
  pose: PoseFrame,
): void {
  if (appearance.accessory === 'necklace') {
    ctx.strokeStyle = '#b99358';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sk.neck.x, sk.neck.y + 0.02 * UNIT, 0.036 * UNIT, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ellipse(ctx, { x: sk.neck.x, y: sk.neck.y + 0.028 * UNIT }, 3.2, 3.6, '#c9a86a');
  }
  if (appearance.accessory === 'scarf') {
    const color = clothHex(appearance.accessoryColor);
    ctx.beginPath();
    ctx.roundRect(sk.neck.x - 0.075 * UNIT, sk.neck.y - 0.012 * UNIT, 0.15 * UNIT, 0.055 * UNIT, 0.03 * UNIT);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sk.neck.x + 0.03 * UNIT, sk.neck.y + 0.04 * UNIT);
    ctx.quadraticCurveTo(
      sk.neck.x + 0.06 * UNIT,
      sk.neck.y + 0.1 * UNIT,
      sk.neck.x + 0.02 * UNIT,
      sk.neck.y + 0.15 * UNIT,
    );
    ctx.lineTo(sk.neck.x - 0.01 * UNIT, sk.neck.y + 0.14 * UNIT);
    ctx.quadraticCurveTo(sk.neck.x + 0.02 * UNIT, sk.neck.y + 0.08 * UNIT, sk.neck.x - 0.005 * UNIT, sk.neck.y + 0.04 * UNIT);
    ctx.closePath();
    ctx.fillStyle = shade(color, -0.1);
    ctx.fill();
  }
  if (appearance.accessory === 'earrings') {
    ellipse(ctx, { x: sk.head.x - 0.077 * UNIT, y: sk.head.y + 0.028 * UNIT }, 2.4, 4.2, '#c9a86a');
    ellipse(ctx, { x: sk.head.x + 0.077 * UNIT, y: sk.head.y + 0.028 * UNIT }, 2.4, 4.2, '#c9a86a');
  }
  if (appearance.accessory === 'tote') {
    const color = clothHex(appearance.accessoryColor);
    const bagX = sk.hip.x + 0.1 * UNIT;
    const bagY = sk.hip.y + 0.02 * UNIT;
    ctx.strokeStyle = shade(color, -0.2);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sk.shoulderR.x, sk.shoulderR.y);
    ctx.lineTo(bagX, bagY - 0.05 * UNIT);
    ctx.stroke();
    ctx.fillStyle = color;
    roundRect(ctx, bagX - 0.042 * UNIT, bagY - 0.06 * UNIT, 0.085 * UNIT, 0.1 * UNIT, 6);
    ctx.fill();
    ctx.strokeStyle = alpha(shade(color, 0.3), 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bagX - 0.03 * UNIT, bagY - 0.045 * UNIT);
    ctx.lineTo(bagX + 0.03 * UNIT, bagY - 0.045 * UNIT);
    ctx.stroke();
  }
  if (appearance.glasses !== 'none') {
    const glassY = sk.head.y - 0.008 * UNIT;
    const eyeGap = 0.031 * UNIT;
    ctx.strokeStyle = appearance.glasses === 'square' ? '#3a3733' : '#6b5a45';
    ctx.lineWidth = appearance.glasses === 'thin' ? 1.6 : 2.4;
    const shape = appearance.glasses === 'square' ? 15 : 16;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      if (appearance.glasses === 'square') {
        roundRect(ctx, sk.head.x + side * eyeGap - 15, glassY - 11, 30, 22, 4);
      } else {
        ctx.arc(sk.head.x + side * eyeGap, glassY, shape, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(sk.head.x - eyeGap + 15, glassY - 2);
    ctx.lineTo(sk.head.x + eyeGap - 15, glassY - 2);
    ctx.stroke();
    if (appearance.glasses === 'thin') {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = '#ffffff';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(sk.head.x + side * eyeGap, glassY, shape, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  void pose;
}

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */

export interface DrawOptions {
  blink?: number;
  flip?: boolean;
  scale?: number;
}

export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  pose: PoseFrame,
  options: DrawOptions = {},
): void {
  ctx.clearRect(0, 0, CHAR_W, CHAR_H);
  const height = CHAR_H;
  const s = options.scale ?? 1;
  ctx.save();
  if (options.flip) {
    ctx.translate(CHAR_W, 0);
    ctx.scale(-1, 1);
  }
  if (s !== 1) {
    ctx.translate(CHAR_W / 2, height);
    ctx.scale(s, s);
    ctx.translate(-CHAR_W / 2, -height);
  }
  const sk = buildSkeleton(pose, appearance);
  const skin = skinHex(appearance.skin);
  const shadow = shade(skin, -0.24);

  drawHairBack(ctx, appearance, sk, pose);

  // legs behind the torso
  drawLeg(ctx, appearance, sk, 'L');
  drawLeg(ctx, appearance, sk, 'R');
  drawSkirt(ctx, appearance, sk);

  // back arm
  drawArm(ctx, appearance, sk, 'L', true);

  drawTorso(ctx, appearance, sk, pose);

  // neck
  strokeLimb(
    ctx,
    { x: sk.neck.x, y: sk.neck.y + 0.03 * UNIT },
    { x: sk.head.x, y: sk.head.y + 0.05 * UNIT },
    0.038 * UNIT,
    shadow,
  );

  drawFace(ctx, appearance, sk, pose, options.blink ?? 0);
  drawHairFront(ctx, appearance, sk, pose);

  // front arm
  drawArm(ctx, appearance, sk, 'R', false);
  drawAccessories(ctx, appearance, sk, pose);

  ctx.restore();
}

export function drawBlinkFor(time: number): number {
  const cycle = time % 4.6;
  if (cycle > 4.32) return Math.sin(((cycle - 4.32) / 0.28) * Math.PI);
  return 0;
}

export function drawBackdrop(ctx: CanvasRenderingContext2D): void {
  // Reserved for future scene-aware lighting; intentionally empty so the
  // character texture stays transparent.
  ctx.clearRect(0, 0, CHAR_W, CHAR_H);
}

export function drawPortrait(
  ctx: CanvasRenderingContext2D,
  appearance: Appearance,
  size: number,
  expression: Expression = 'soft',
): void {
  const off = document.createElement('canvas');
  off.width = CHAR_W;
  off.height = CHAR_H;
  const octx = off.getContext('2d');
  if (!octx) return;
  const frame = {
    hipY: 0.5,
    hipX: 0,
    lean: 0.02,
    headTilt: 0,
    armL: { s: -0.16, e: -0.1 },
    armR: { s: 0.16, e: -0.1 },
    legL: { h: -0.035, k: 0.02 },
    legR: { h: 0.035, k: 0.02 },
    expression,
    book: false,
    cup: false,
    hairSway: 0,
    bob: 0,
  } satisfies PoseFrame;
  drawCharacter(octx, appearance, frame);
  const headY = GROUND - 0.89 * UNIT;
  const crop = 150;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(off, CX - crop / 2, headY - crop * 0.58, crop, crop, 0, 0, size, size);
}

export { shade as shadeColor, alpha as alphaColor };
