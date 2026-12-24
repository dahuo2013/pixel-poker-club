import { cycle, dot, glow, texture } from './paint.mjs';

const { sin, cos, round, floor, PI } = Math;

function sparkle(ctx, x, y, phase, color) {
  const size = round(3 * Math.max(0, sin(phase)) ** 12);
  if (!size) return;
  dot(ctx, color, x - size, y, size * 2 + 1);
  dot(ctx, color, x, y - size, 1, size * 2 + 1);
}

// Stretch the two margins of a moving strip so its edges stay attached to the painting.
function drift(ctx, base, x, y, w, h, dx) {
  if (!dx) return;
  const edge = floor(w / 4);
  ctx.drawImage(base, x, y, edge, h, x, y, edge + dx, h);
  ctx.drawImage(base, x + edge, y, w - 2 * edge, h, x + edge + dx, y, w - 2 * edge, h);
  ctx.drawImage(base, x + w - edge, y, edge, h, x + w - edge + dx, y, edge - dx, h);
}

function wheel(ctx, x, y, radius, time, color) {
  for (let i = 0; i < 16; i++) {
    const angle = i * cycle / 16 + time * 0.11;
    const px = x + radius * cos(angle), py = y + radius * sin(angle);
    dot(ctx, i % 3 ? color : '#fff1c0', px, py, 2, 1);
    if (i % 4 === 0) sparkle(ctx, px, py, time * 1.8 + i, '#fff4d4');
  }
}

function casino(ctx, time) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(171, 35, 65, 63);
  ctx.rect(245, 35, 151, 63);
  ctx.rect(404, 35, 65, 63);
  ctx.clip();
  for (const x of [217, 302, 417]) {
    const slope = 0.65 * sin(time * 0.68 + x);
    for (let i = 0; i < 62; i++) {
      const width = 1 + floor(i / 7);
      dot(ctx, '#fda3ff27', x + slope * i - width / 2, 94 - i, width);
      dot(ctx, '#ffe3ff29', x + slope * i, 94 - i);
    }
  }
  ctx.restore();
  for (const x of [0, 1]) {
    ctx.save();
    if (x) { ctx.translate(640, 0); ctx.scale(-1, 1); }
    for (let i = 0; i < 11; i++) {
      const px = i < 5 ? 5 + i * 13 : 60;
      const py = i < 5 ? 25 + i * 3.5 : 47 + (i - 5) * 10;
      const lit = (floor(time * 6) + i) % 5 < 2;
      dot(ctx, lit ? '#ffffd9' : '#b45526', px - 1, py - 1, 3, 3);
      if (lit) glow(ctx, px, py, 10, '#ffb52f', 0.58);
    }
    for (const [index, px] of [8, 34, 58, 78].entries()) {
      const spin = (time + index * 1.4 + x * 1.1) % 8;
      const py = 134 + index;
      if (spin < 1.7) {
        for (let reel = 0; reel < 2; reel++) {
          if (spin > 1.2 + reel * 0.4) continue;
          const left = px - 7 + reel * 8;
          dot(ctx, '#fff0cc', left, py - 5, 7, 11);
          for (let row = 0; row < 11; row++) {
            const n = (floor(spin * 44) + row + reel * 4) % 12;
            if (n < 7) dot(ctx, reel ? '#da2846' : '#89379d', left + 3 - Math.min(n, 6 - n), py - 5 + row, 1 + 2 * Math.min(n, 6 - n));
          }
        }
      }
      glow(ctx, px, py - 25, 18, '#ff2493', 0.17 + sin(spin * 4) * 0.13);
    }
    glow(ctx, 114, 13, 52, '#ee218f', 0.12 + 0.07 * cos(time * 2.1 + x));
    glow(ctx, 198, 171, 17, '#ff9329', 0.4 + 0.12 * sin(time * 4.8 + x));
    ctx.restore();
  }
  wheel(ctx, 433, 99, 19, time, '#ff60f5');
  for (let i = 0; i < 11; i++) {
    const x = 276 + i * 5;
    const height = round(7 + (0.5 + 0.5 * sin(time * 2.5 + i * 0.6)) * (30 - Math.abs(5 - i) * 3));
    for (let j = 0; j < height; j++) {
      const dx = (i - 5) * (1 - Math.sqrt(1 - j / height));
      dot(ctx, j % 4 === floor(time * 12) % 4 ? '#fffbe8' : '#ffcaddad', x + dx, 158 - j);
    }
    dot(ctx, '#fff8e1', x + i - 5, 156 - height + sin(i + time * 4));
    dot(ctx, '#ffc9e8', x + i - 4, 160 - height + 3 * cos(i + time * 3));
  }
  glow(ctx, 301, 154, 42, '#ff84d9', 0.18 + sin(time * 2.5) * 0.09);
  for (const [x, y] of [[368, 45], [295, 16], [285, 52], [350, 122], [92, 70], [547, 70]]) {
    sparkle(ctx, x, y, time * 1.7 + x, '#fff6ad');
  }
}

function teaHouse(ctx, base, time) {
  const breeze = sin(time * 1.27) + 0.36 * sin(time * 2.2);
  for (const [x, y, width] of [[26, 26, 28], [77, 41, 22], [562, 41, 22], [613, 26, 28]]) {
    const swing = breeze + 0.4 * sin(time * 1.5 + x);
    for (let row = 4; row < 110; row += 2) {
      const dx = round(swing * row / 38);
      const half = row > y + 22 ? 14 : width;
      drift(ctx, base, Math.max(0, x - half), row, Math.min(640 - x, half) + Math.min(x, half), 2, dx);
    }
    glow(ctx, x, y, width * 1.68, '#ff6616', 0.19 + 0.08 * sin(time * 1.8 + x));
  }
  for (const x of [172, 399]) {
    for (let y = 43; y < 150; y += 3) {
      const dx = round((150 - y) / 69 * (breeze + 0.6 * sin(y * 0.08 + time * 1.3)));
      drift(ctx, base, x, y, 68, 3, dx);
    }
  }
  glow(ctx, 376, 61, 69, '#ffd078', 0.15 + breeze * 0.04);
  for (let i = 0; i < 3; i++) {
    const slope = 0.62 + i * 0.18 + breeze * 0.04;
    for (let row = 0; row < 112; row++) {
      ctx.globalAlpha = (1 - row / 112) * (0.12 + 0.05 * sin(time + i));
      dot(ctx, '#ffea9a', 374 - row * slope, 62 + row, 2 + floor(row / (i === 1 ? 6 : 14)));
    }
  }
  for (let i = 0; i < 70; i++) {
    const x = 180 + i * 157 % 277 + 6 * sin(time * 0.6 + i);
    const y = 167 - (time * (2 + i % 3) + i * 77) % 117;
    ctx.globalAlpha = 0.35 + 0.34 * sin(time * 2.1 + i);
    dot(ctx, '#ffeda0', x, y, 1 + i % 2);
  }
  for (let i = 0; i < 14; i++) {
    const t = (time * (0.09 + i % 4 * 0.015) + i * 0.273) % 1;
    const x = 186 + i * 83 % 212 + t * 46 + 12 * sin(t * 13 + i);
    const y = 47 + t * 128;
    ctx.globalAlpha = Math.min(1, sin(PI * t) * 3);
    dot(ctx, i % 3 ? '#78902b' : '#bf7e1f', x, y, 4);
    dot(ctx, '#dec440', x + 2, y + sin(t * 19), 3);
    dot(ctx, '#466627', x - 1, y - sin(t * 19), 2);
  }
  for (const x of [34, 53, 586, 605]) {
    for (let i = 0; i < 24; i++) {
      const h = (i + time * 9) % 25;
      ctx.globalAlpha = (1 - h / 25) * 0.45;
      dot(ctx, '#fff6de', x + sin(h / 4 + x - time * 2) * (1 + h / 6), (x === 34 || x === 605 ? 159 : 168) - h, 2);
    }
  }
  ctx.globalAlpha = 1;
}

// Atlas rows: pedestrians, stool/chair poses, then lounge and mahjong guests.
const WAITER = 0, VISITOR = 1, TEA_SERVER = 2, STROLLER = 3;
const SUIT = 4, LILAC = 5, TILE_PLAYER = 6, TEA_DRINKER = 7;
const DINER = 8, BLONDE = 9, ELDER = 10, BLUE = 11;

function guest(ctx, atlas, row, frame, x, feet, size, mirror, lift = 0) {
  ctx.save();
  ctx.translate(round(x), feet);
  if (mirror) ctx.scale(-1, 1);
  const left = -round(size * 40 / 112); // Torso anchor, independent of stride and reach.
  const shadow = round(size * 0.19);
  dot(ctx, '#140c1b59', -shadow, -2, shadow * 2, 3);
  dot(ctx, '#140c1b70', 2 - shadow, -1, shadow * 2 - 4);
  ctx.drawImage(atlas, frame * 112, row * 112, 112, 112, left, -size - lift, size, size + lift);
  ctx.restore();
}

function seated(ctx, atlas, row, x, feet, size, mirror, phase) {
  const frame = phase < 0.3 ? 1 : phase < 1.05 ? 2 : phase < 1.38 ? 3 : 0;
  guest(ctx, atlas, row, frame, x, feet, size, mirror, Number(phase > 1.5 && sin(phase * 2) > 0.5));
}

function walk(ctx, atlas, row, x, feet, size, mirror, distance) {
  const frame = floor(distance * 4 / (size * 0.68)) % 4;
  guest(ctx, atlas, row, frame, x, feet, size, mirror, frame % 2);
}

function loungeGuests(ctx, base, atlas, time) {
  // The booth's tabletop sits in front of the couple, the aisle in front of the stools.
  seated(ctx, atlas, DINER, 166, 206, 73, false, (time + 0.35) % 7.8);
  seated(ctx, atlas, BLONDE, 226, 206, 71, true, (time + 2.8) % 5.3);
  ctx.drawImage(base, 179, 173, 38, 5, 179, 173, 38, 5);
  ctx.drawImage(base, 193, 178, 11, 29, 193, 178, 11, 29);
  seated(ctx, atlas, SUIT, 40, 218, 94, true, (time + 0.6) % 4.6);
  seated(ctx, atlas, LILAC, 581, 213, 86, false, (time + 2.2) % 5.7);
  const visitor = (time * 54 + 178) % 875;
  const waiter = (time * 65 + 153) % 1002;
  walk(ctx, atlas, VISITOR, 702 - visitor, 219, 104, true, visitor);
  walk(ctx, atlas, WAITER, waiter - 62, 239, 119, false, waiter);
}

function teaGuests(ctx, atlas, time) {
  // A passer-by on the other side of the courtyard opening, behind the wooden sill.
  const stroll = (time * 34 + 126) % 560;
  ctx.save();
  ctx.beginPath();
  ctx.rect(170, 88, 300, 86);
  ctx.clip();
  ctx.globalAlpha = 0.87;
  walk(ctx, atlas, STROLLER, 505 - stroll, 184, 68, true, stroll);
  ctx.restore();

  const play = time % 6.7;
  const reply = (time + 0.35) % 6.1;
  seated(ctx, atlas, TILE_PLAYER, 120, 237, 100, false, play);
  seated(ctx, atlas, TEA_DRINKER, 222, 236, 96, true, (time + 3.7) % 8.2);
  seated(ctx, atlas, BLUE, 419, 234, 97, false, (time + 2.9) % 6.1);
  seated(ctx, atlas, ELDER, 519, 232, 100, true, reply);
  for (const [phase, x, direction] of [[play, 164, 1], [reply, 477, -1]]) {
    if (phase < 0.7 || phase >= 4.8) continue;
    const progress = Math.min(1, (phase - 0.7) * 3);
    const tx = x + direction * progress * 8;
    const ty = 165 + progress * 17 - 5 * sin(PI * progress);
    dot(ctx, '#163d31', tx - 1, ty, 6, 5);
    dot(ctx, '#ffebae', tx, ty, 4, 3);
    dot(ctx, '#c22e17', tx + 1, ty + 1, 2);
  }
  const service = (time * 62 + 258) % 992;
  walk(ctx, atlas, TEA_SERVER, service - 66, 254, 127, false, service);
}

export async function venueBackdrop(id) {
  const [base, sprites] = await Promise.all([texture(id), texture('room-guests', 448, 1344)]);
  return (ctx, seconds) => {
    const time = floor(seconds * 15) / 15;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0);
    if (id === 'las-vegas') {
      casino(ctx, time);
      loungeGuests(ctx, base, sprites, time);
    } else {
      teaHouse(ctx, base, time);
      teaGuests(ctx, sprites, time);
    }
  };
}
