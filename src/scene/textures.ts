import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  return [canvas, ctx];
}

function finish(canvas: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (repeat) texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = 4;
  return texture;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, alpha = 0.05) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = Math.random() * 2.2;
    ctx.fillStyle = `rgba(60,40,24,${Math.random() * alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function woodTexture(
  base = '#b98a5c',
  dark = '#9a6b41',
  light = '#cba079',
  planks = 6,
  repeat: [number, number] = [1, 1],
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * plankH;
    const tint = i % 2 === 0 ? light : dark;
    ctx.fillStyle = tint;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(0, y, 512, plankH);
    ctx.globalAlpha = 1;
    // grain
    for (let g = 0; g < 16; g++) {
      ctx.strokeStyle = `rgba(70,42,22,${0.05 + Math.random() * 0.09})`;
      ctx.lineWidth = 0.7 + Math.random() * 1.6;
      ctx.beginPath();
      const gy = y + Math.random() * plankH;
      ctx.moveTo(0, gy);
      for (let x = 0; x <= 512; x += 42) {
        ctx.lineTo(x, gy + Math.sin((x + i * 80 + g * 30) / 70) * 2.6);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(60,36,18,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    // staggered joints
    const joint = ((i * 137) % 512 + 90) % 512;
    ctx.beginPath();
    ctx.moveTo(joint, y);
    ctx.lineTo(joint, y + plankH);
    ctx.stroke();
  }
  noise(ctx, 512, 512, 3800, 0.05);
  return finish(canvas, repeat);
}

export function stoneTexture(repeat: [number, number] = [1, 1]): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#cfc4b3';
  ctx.fillRect(0, 0, 512, 512);
  const size = 128;
  for (let y = 0; y < 512; y += size) {
    for (let x = 0; x < 512; x += size) {
      const tint = 0.9 + Math.random() * 0.2;
      ctx.fillStyle = `rgba(${190 * tint},${180 * tint},${164 * tint},0.55)`;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.strokeStyle = 'rgba(120,108,92,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);
    }
  }
  noise(ctx, 512, 512, 3200, 0.06);
  return finish(canvas, repeat);
}

export function deckTexture(repeat: [number, number] = [1, 1]): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#9d6f47';
  ctx.fillRect(0, 0, 512, 512);
  const board = 42;
  for (let y = 0; y < 512; y += board) {
    ctx.fillStyle = y % (board * 2) === 0 ? 'rgba(210,160,110,0.2)' : 'rgba(90,56,32,0.14)';
    ctx.fillRect(0, y, 512, board);
    ctx.strokeStyle = 'rgba(52,32,18,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    for (let g = 0; g < 10; g++) {
      ctx.strokeStyle = `rgba(70,42,22,${0.06 + Math.random() * 0.06})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const gy = y + Math.random() * board;
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(140, gy + 3, 300, gy - 3, 512, gy + 1);
      ctx.stroke();
    }
  }
  return finish(canvas, repeat);
}

export function rugTexture(border: string, field: string, accent: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 384);
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, 512, 384);
  ctx.fillStyle = border;
  ctx.fillRect(0, 0, 512, 384);
  ctx.fillStyle = field;
  ctx.fillRect(22, 22, 468, 340);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(40, 40, 432, 304);

  // subtle geometric motif
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.34;
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const x = 70 + i * 74;
    ctx.beginPath();
    ctx.moveTo(x, 60);
    ctx.lineTo(x + 30, 192);
    ctx.lineTo(x, 324);
    ctx.lineTo(x - 30, 192);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // woven texture
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 384, 2, 1);
  }
  // fringe
  ctx.strokeStyle = 'rgba(240,226,206,0.85)';
  ctx.lineWidth = 2;
  for (let x = 16; x < 500; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 1, 14);
    ctx.moveTo(x, 384);
    ctx.lineTo(x + 1, 370);
    ctx.stroke();
  }
  return finish(canvas);
}

export function shadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
  grad.addColorStop(0, 'rgba(28,18,10,0.62)');
  grad.addColorStop(0.45, 'rgba(28,18,10,0.34)');
  grad.addColorStop(1, 'rgba(28,18,10,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function skyTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#b9c2c0');
  grad.addColorStop(0.34, '#dcc9b1');
  grad.addColorStop(0.62, '#e9c9a4');
  grad.addColorStop(1, '#c9a37d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // soft late sun
  const sun = ctx.createRadialGradient(760, 220, 10, 760, 220, 240);
  sun.addColorStop(0, 'rgba(255,240,205,0.95)');
  sun.addColorStop(0.35, 'rgba(255,226,178,0.35)');
  sun.addColorStop(1, 'rgba(255,226,178,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 1024, 512);

  // distant tree line, three layers
  const layers: [string, number, number][] = [
    ['rgba(96,106,88,0.5)', 330, 46],
    ['rgba(76,88,72,0.62)', 366, 38],
    ['rgba(58,69,57,0.72)', 400, 30],
  ];
  for (const [color, baseY, amplitude] of layers) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 512);
    for (let x = 0; x <= 1024; x += 18) {
      const y =
        baseY -
        Math.abs(Math.sin(x / 90)) * amplitude -
        Math.sin(x / 240) * amplitude * 0.6;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(1024, 512);
    ctx.closePath();
    ctx.fill();
  }
  return finish(canvas);
}

export function artTexture(colors: { bg: string; ink: string; accent: string }): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(320, 400);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, 320, 400);
  // paper texture
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = `rgba(80,60,40,${Math.random() * 0.04})`;
    ctx.fillRect(Math.random() * 320, Math.random() * 400, 2, 2);
  }
  ctx.fillStyle = colors.ink;
  ctx.beginPath();
  ctx.arc(160, 210, 96, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.bg;
  ctx.beginPath();
  ctx.arc(190, 186, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.accent;
  ctx.beginPath();
  ctx.moveTo(40, 330);
  ctx.bezierCurveTo(120, 250, 220, 300, 286, 214);
  ctx.lineTo(286, 252);
  ctx.bezierCurveTo(210, 330, 130, 300, 40, 360);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(36, 74);
  ctx.lineTo(284, 74);
  ctx.stroke();
  return finish(canvas);
}

export function fabricTexture(base: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 3) {
    ctx.strokeStyle = `rgba(255,255,255,${y % 6 === 0 ? 0.05 : 0.02})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x < 256; x += 3) {
    ctx.strokeStyle = `rgba(40,30,20,${x % 6 === 0 ? 0.035 : 0.015})`;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  noise(ctx, 256, 256, 1800, 0.035);
  return finish(canvas, [2, 2]);
}

export function lampShadeTexture(base: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    ctx.strokeStyle = `rgba(255,244,220,${0.04 + (y % 8 === 0 ? 0.04 : 0)})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  return finish(canvas);
}
