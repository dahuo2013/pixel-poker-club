import { pixelRect as box } from './game-image.mjs';
import { roleOf } from './model.mjs';
import { CELL, STAGE, beginFrame, coin, line, loadActorAtlas, paintActor, ring, sprite as drawCell, star } from './actor-art.mjs';

// Both atlases use the same role columns and seated, casting, celebrating and defeated rows.
// The 288×176 stage leaves space for effects around a 152×128 sprite anchored at the rail.
export const CAST = {
  mirror:  { column: 0, color: '#ca7aff', light: '#ffe1ff' },
  dealer:  { column: 1, color: '#ff555b', light: '#fff3bc' },
  alchemy: { column: 2, color: '#ff9938', light: '#91fff0' },
  twin:    { column: 3, color: '#9a76ff', light: '#8af4ff' },
  reader:  { column: 4, color: '#ff338f', light: '#ffd0e7' },
  oracle:  { column: 5, color: '#5985ff', light: '#ffe27c' },
  time:    { column: 6, color: '#30d7be', light: '#ffdc85' },
  boxer:   { column: 7, color: '#fa382b', light: '#ffda61' },
  low:     { column: 8, color: '#ffb131', light: '#fff19a' },
  storm:   { column: 9, color: '#298dff', light: '#86ffff' },
};

const rows = { idle: 0, basic: 1, ultimate: 1, win: 2, loss: 3 };
const { floor, round, sin, cos, PI } = Math;
const circle = 2 * PI;
const mid = STAGE.width / 2;
const ink = '#190f27';
const columns = Object.keys(CAST).length;
let atlas;

export async function loadCareerArt() {
  atlas = await loadActorAtlas('careers', 27, columns, 4);
}

export const hasCareerArt = id => Boolean(atlas && CAST[id]);

function sprite(ctx, column, row, x, baseline, height) {
  drawCell(ctx, atlas, columns, 4, column, row, x, baseline, height);
}

// All decorative cards are backs. No hand, skill target or private choice enters the painter.
function card(ctx, x, y, tilt, color) {
  ctx.save();
  ctx.translate(round(x), round(y));
  ctx.rotate(tilt);
  box(ctx, ink, -9, -13, 18, 26);
  box(ctx, '#fff0cf', -8, -12, 16, 24);
  box(ctx, color, -6, -10, 12, 20);
  for (let j = -4; j <= 4; j++) {
    const r = 4 - Math.abs(j);
    box(ctx, '#fff0cf', -r, j, 2 * r + 1, 1);
  }
  ctx.restore();
}

function bolt(ctx, x, y, endX, endY, phase, color) {
  const points = [[x, y]];
  for (let j = 1; j < 8; j++) {
    points.push([x + (endX - x) * j / 8 + sin(j * 32 + phase) * 13, y + (endY - y) * j / 8]);
  }
  points.push([endX, endY]);
  for (const [c, width] of [[color, 6], ['#f4ffff', 2]]) {
    for (let j = 1; j < points.length; j++) line(ctx, c, ...points[j - 1], ...points[j], width);
  }
}

function burst(ctx, color, light, t, power) {
  const reach = Math.min(1, t * 5);
  const glow = ctx.createRadialGradient(mid, 109, 8, mid, 109, 123);
  glow.addColorStop(0, light);
  glow.addColorStop(0.52, color + 'bf');
  glow.addColorStop(1, color + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, STAGE.width, STAGE.height);
  for (let i = 0; i < (power ? 48 : 24); i++) {
    const a = circle * i / (power ? 48 : 24) + t * 0.36;
    const r = reach * (80 + 59 * (0.5 + 0.5 * sin(i * 74 + t * 9)));
    const ray = i % 3 ? color : light;
    ctx.fillStyle = ray + (power ? 'bf' : '7d');
    ctx.beginPath();
    ctx.moveTo(mid + 34 * cos(a - 0.15), 107 + 34 * sin(a - 0.15));
    ctx.lineTo(round(mid + r * cos(a) * 1.24), round(107 + r * sin(a)));
    ctx.lineTo(mid + 46 * cos(a + 0.1), 107 + 46 * sin(a + 0.1));
    ctx.fill();
  }
  if (power) {
    ring(ctx, light, mid, 150, 123 * reach, 0.18, 3);
    ring(ctx, color, mid, 150, 106 * reach, 0.14);
  }
}

function signature(ctx, id, art, t, power) {
  const { color, light, column } = art;
  const count = power ? 12 : 6;
  const angle = t * circle;
  switch (id) {
    case 'mirror':
      for (const side of power ? [-1, 1] : [1]) {
        const x = mid + side * (79 + sin(angle) * 10);
        ring(ctx, '#ffe497', x, 93, 33, 1.7, 3);
        ring(ctx, light, x, 93, 29, 1.75);
        ctx.save();
        ctx.globalAlpha *= 0.56;
        ctx.translate(x, 0);
        ctx.scale(-side, 1);
        sprite(ctx, column, 0, 0, 145, 86);
        ctx.restore();
      }
      break;
    case 'dealer':
      for (let i = 0; i < count; i++) {
        const a = (i / (count - 1) - 0.5) * 3.65 * Math.min(1, t * 4) + sin(angle) * 0.25;
        card(ctx, mid + sin(a) * 101, 110 - cos(a) * 82, a, '#ce1838');
      }
      break;
    case 'alchemy':
      for (let i = 0; i < count * 2; i++) {
        const x = mid + (i % 2 ? 1 : -1) * (52 + i * 17 % 70 + 7 * sin(angle + i));
        const y = 175 - (t * 280 + i * 63) % 170, r = 3 + i % 9;
        ring(ctx, i % 3 ? light : '#ffba28', x, y, r);
        box(ctx, '#fefbd1', x - r / 2, y - r / 2, 3, 3);
      }
      break;
    case 'twin':
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(mid + side * (65 + 25 * sin(t * PI)), 0);
        ctx.scale(side, 1);
        ctx.globalAlpha *= power ? 0.8 : 0.32;
        sprite(ctx, column, 1, 0, 167, 108);
        ctx.restore();
        const x = mid + side * (30 + 72 * t);
        line(ctx, side === 1 ? light : '#ff72eb', x, 3, x - 60, 173, 4);
      }
      break;
    case 'reader':
      for (const side of power ? [-1, 1] : [-1]) {
        const x = mid + side * 88, y = 76 + side * 14 * sin(angle);
        const h = round(16 + 6 * sin(angle * 2));
        for (let dx = -36; dx <= 36; dx++) {
          const dy = round(h * (1 - (dx / 36) ** 2));
          box(ctx, ink, x + dx, y - dy, 1, 2 * dy + 1);
          for (const sign of [-1, 1]) box(ctx, light, x + dx, y + dy * sign, 2, 3);
        }
        ring(ctx, color, x + sin(angle) * 9, y, 11, 1, 4);
        star(ctx, '#fff', x + sin(angle) * 9, y, 5);
      }
      break;
    case 'oracle':
      for (let i = 0; i < count; i++) {
        const a = i * circle / count + angle * 0.44;
        star(ctx, light, mid + 110 * cos(a), 97 + 71 * sin(a), 3 + i % 4);
      }
      for (const side of power ? [-1, 1] : [-1]) {
        const x = mid + side * (78 + sin(angle) * 12), y = 70 + side * 15 * cos(angle);
        for (let dy = -34; dy <= 34; dy++) {
          const rim = Math.sqrt(34 * 34 - dy * dy);
          const inside = Math.sqrt(38 * 38 - dy * dy) - 18;
          const w = Math.max(1, round(rim - inside));
          box(ctx, '#ffda70', x + side * rim - (side === 1 ? w : 0), y + dy, w, 1);
        }
        star(ctx, '#fff7d0', x, y, 7);
      }
      break;
    case 'time':
      ring(ctx, light, mid, 101, 81, 1, 3);
      ring(ctx, color, mid, 101, 86);
      for (let i = 0; i < 24; i++) {
        const a = i * circle / 24 - angle * 0.25;
        const r = i % 2 ? 74 : 67;
        line(ctx, light, mid + r * cos(a), 101 + r * sin(a), mid + 79 * cos(a), 101 + 79 * sin(a), 3);
      }
      for (const a of [-angle * 2, -angle - 1]) line(ctx, '#fffede', mid, 101, mid + 80 * cos(a), 101 + 80 * sin(a), 4);
      break;
    case 'boxer':
      for (let i = 0; i < count * 2; i++) {
        const y = 8 + i * 23 % 156, dash = 18 + (i * 47 + 350 * t) % 72;
        const x = i % 2 ? dash : STAGE.width - dash;
        line(ctx, i % 3 ? light : '#fff7e0', x, y, x + (i % 2 ? -66 : 66), y + 14, 2 + i % 4);
      }
      ring(ctx, '#fff4a0', 121, 124, 46 + (t * 165) % 52, 0.82, 4);
      break;
    case 'low':
      if (power) for (const side of [-1, 1]) {
        const x = mid + side * 90;
        for (let n = 0; n < 3; n++) {
          const y = 130 - (t * 210 + n * 22) % 100;
          for (const dir of [-1, 1]) line(ctx, light, x, y, x + dir * 13, y + 11, 4);
        }
      }
      for (let i = 0; i < count; i++) {
        const u = (t * 1.7 + i * 0.28) % 1;
        coin(ctx, mid + (i % 2 ? 1 : -1) * (35 + u * 92), 168 - sin(PI * u) * (108 + i % 4 * 14), i + angle * 2);
      }
      break;
    case 'storm':
      for (const side of [-1, 1]) {
        const x = mid + side * (92 + 20 * sin(angle + side));
        bolt(ctx, x, 0, mid + side * 56, 163, floor(t * 11) + side, '#248bff');
        if (power) bolt(ctx, x + 22, 14, x - 7, 132, floor(t * 11) - side, '#66ecff');
      }
      break;
  }
}

// Keep skill previews narrow on the rail; celebration effects use the full seat layer.
function fadeEdges(ctx) {
  const mask = ctx.createLinearGradient(0, 0, STAGE.width, 0);
  mask.addColorStop(0.19, '#0000');
  mask.addColorStop(0.29, '#000');
  mask.addColorStop(0.71, '#000');
  mask.addColorStop(0.81, '#0000');
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, STAGE.width, STAGE.height);
  ctx.restore();
}

export function paintCareerFrame(canvas, id, mode, t, arms = null) {
  const art = CAST[id];
  if (!art) return;
  const { width, height } = STAGE;
  if (!atlas) {
    // Keep the revealed role recognizable during a slow download, never substitute a café guest.
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = art.light;
    ctx.textAlign = 'center';
    ctx.font = '72px "Fusion Pixel", sans-serif';
    ctx.fillText(roleOf(id).icon, mid, height - 38);
    return;
  }
  const power = mode === 'ultimate';
  if (mode !== 'basic' && !power) {
    return paintActor(canvas, mode, t, arms, (ctx, x, y, h) => sprite(ctx, art.column, rows[mode], x, y, h), art);
  }
  const ctx = beginFrame(canvas);
  const { light, color } = art;
  const strength = Math.min(1, t * 10, (1 - t) * 5);
  ctx.globalAlpha = strength;
  burst(ctx, color, light, t, power);
  signature(ctx, id, art, t, power);
  ctx.globalAlpha = 1;
  if (arms) {
    beginFrame(arms);
    fadeEdges(ctx);
  }
  const recoil = sin(PI * Math.min(1, t * 3));
  const shake = power || id === 'boxer' ? 7 : 3;
  const x = mid + round(sin(t * 68) * recoil * shake);
  const windup = t < .07;
  const scale = windup ? 1 - .12 * sin(PI * t / .07)
    : 1 + (power ? .29 : .16) * recoil + .04 * strength * sin(t * circle * 3);
  sprite(ctx, art.column, windup ? 0 : rows[mode], x, height, CELL.height * scale);
  ctx.globalAlpha = strength;
  for (let i = 0; i < (power ? 24 : 12); i++) {
    const a = i * 2.4 + t * 1.8, r = 49 + ((i * 29 + t * 106) % (arms ? 36 : 82));
    star(ctx, i % 2 ? light : color, mid + cos(a) * r, 112 + sin(a) * r * 0.86, 1 + i % 4);
  }
  ctx.globalAlpha = 1;
}

export function paintPortrait(canvas, id, pose = 'idle') {
  if (!hasCareerArt(id)) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  sprite(ctx, CAST[id].column, rows[pose], canvas.width / 2, canvas.height, canvas.height);
}
