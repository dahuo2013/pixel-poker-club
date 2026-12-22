import { CityLightLayer, extractLightBlobs } from '../city-lights.mjs';
import { drawCafePets } from './cafe-pets.mjs';
import { dot, glow, texture } from './paint.mjs';

const { sin, cos, round, floor, PI } = Math;
// Seattle café. Both paintings share one layout on this 640 x 270 grid. The bay is only drawn through
// the open glass, so the mullions, lamps and cat tree always stay in front of it.
const GLASS = { x: 60, y: 3, width: 536, height: 158 };
const WATERLINE = 99;
const MOON = [430, 38];
const LAMPS = [153, 320, 481];
const LAMP_Y = 37;
const CUP = [235, 163];
const FERRY = { x: 362, y: WATERLINE + 5, width: 44, height: 21, speed: 5 };

function cupSteam(ctx, time, night) {
  const [x, y] = CUP;
  for (let wisp = 0; wisp < 2; wisp++) {
    for (let i = 0; i < 16; i++) {
      const height = (i + time * 6 + wisp * 8) % 16;
      const sway = sin(height * 0.5 - time * 1.7 + wisp * 2.4) * (0.5 + height / 8);
      ctx.globalAlpha = (night ? 0.42 : 0.55) * (1 - height / 16) * Math.min(1, height / 2);
      dot(ctx, night ? '#fff1d6' : '#ffffff', x - 1 + wisp * 2 + sway, y - height, 1 + (height > 7));
    }
  }
  ctx.globalAlpha = 1;
}

function lampDust(ctx, time) {
  for (let i = 0; i < 27; i++) {
    const age = (time * (0.035 + i % 4 * 0.01) + i * 0.29) % 1;
    const x = LAMPS[i % 3] + sin(time * 0.4 + i * 2.3) * 9 + (i * 7 % 13 - 6);
    ctx.globalAlpha = 0.55 * sin(PI * age) ** 2;
    dot(ctx, '#ffd893', x, LAMP_Y + 6 + age * 34);
  }
  ctx.globalAlpha = 1;
}

function cityLights(base, isOpen) {
  const buffer = document.createElement('canvas');
  buffer.width = base.width;
  buffer.height = base.height;
  const ctx = buffer.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(base, 0, 0);
  const pixels = ctx.getImageData(0, 0, base.width, base.height).data;
  buffer.width = buffer.height = 0;
  const blobs = extractLightBlobs(pixels, base.width, GLASS, isOpen, WATERLINE);
  return new CityLightLayer({ blobs: blobs.filter(b => b.p.length <= 24), base, isOpen,
    sceneWidth: base.width, sceneHeight: base.height });
}

function water(ctx, base, time) {
  for (let y = WATERLINE + 1; y < GLASS.y + GLASS.height; y++) {
    const shift = round(0.7 * sin(y * 1.7 + time * 2.2) + 0.6 * sin(y * 0.43 - time * 1.9));
    if (shift) ctx.drawImage(base, GLASS.x, y, GLASS.width, 1, GLASS.x + shift, y, GLASS.width, 1);
  }
}

function rain(ctx, time) {
  const bottom = GLASS.y + GLASS.height;
  for (let i = 0; i < 280; i++) {
    const y = GLASS.y + (i * 127 + time * (66 + i % 17 * 4)) % (GLASS.height + 16) - 14;
    const x = GLASS.x + (i * 317 + 4000 - y * 0.37) % GLASS.width;
    ctx.globalAlpha = 0.13 + i % 4 * 0.05;
    for (let j = 0; j <= i % 3; j++) dot(ctx, '#bfdcff', x - j, y + 3 * j, 1, 3);
  }
  for (let i = 0; i < 40; i++) {
    const phase = (time * 1.45 + i * 0.31) % 1;
    const x = GLASS.x + (i * 137 + floor(time * 1.45 + i * 0.31) * 51) % GLASS.width;
    const y = WATERLINE + 3 + i * 29 % (bottom - WATERLINE - 5);
    const r = round(phase * 4);
    ctx.globalAlpha = 0.5 * (1 - phase);
    dot(ctx, '#bfe0ff', x - r, y, 2);
    dot(ctx, '#bfe0ff', x + r, y, 2);
    dot(ctx, '#bfe0ff', x, y - round(2 * sin(PI * phase)));
  }
  // Beads running down the pane in front of the view.
  for (let i = 0; i < 13; i++) {
    const x = GLASS.x + 7 + i * 173 % (GLASS.width - 14);
    const y = GLASS.y - 6 + (time * (3 + i % 4 * 2) + i * 41) % (GLASS.height + 12);
    ctx.globalAlpha = 0.26;
    dot(ctx, '#cfe3ff', x, y - 7, 1, 7);
    ctx.globalAlpha = 0.9;
    dot(ctx, '#eaf4ff', x - 1, y, 2, 2);
    dot(ctx, '#1a2742', x - 1, y + 2, 2);
  }
  ctx.globalAlpha = 1;
}

function gulls(ctx, time) {
  for (let i = 0; i < 6; i++) {
    const x = 640 - (time * 14 + 90 + i * 19) % 700;
    const y = 31 + 4 * sin(time * 0.5 + i * 0.8) + Math.abs(i - 2.5) * 4;
    const flap = round(1.6 * sin(time * 5 + i * 4));
    dot(ctx, '#2f4866', x - 1, y, 3);
    for (const side of [-1, 1]) {
      dot(ctx, '#4b6585', x + side * 2 - 1, y - 1, 2);
      dot(ctx, '#2f4866', x + side * 4 - 1, y - 1 + flap, 2);
      dot(ctx, '#ffffff', x + side * 3 - 1, y - 2 + round(flap / 2), 2);
    }
  }
}

function glint(ctx, x, y, phase, color) {
  const level = Math.max(0, sin(phase)) ** 10;
  if (level < 0.3) return;
  dot(ctx, color, x - (level > 0.75), y, level > 0.75 ? 3 : 1);
}

function daylight(ctx, time) {
  gulls(ctx, time);
  for (let i = 0; i < 90; i++) {
    const x = GLASS.x + 2 + i * 71 % (GLASS.width - 4);
    const y = WATERLINE + 2 + i * 31 % (GLASS.y + GLASS.height - WATERLINE - 4);
    glint(ctx, x, y, time * 3.1 + i * 17, '#ffffff');
  }
  // The sun's path on the bay glints more often.
  for (let i = 0; i < 18; i++) {
    glint(ctx, 426 + i * 7 % 28 + round(2 * sin(time + i)), WATERLINE + 3 + i * 13 % 55, time * 4.3 + i * 5, '#fffbe4');
  }
}

// The ferry sails east, out from behind the shelves and away behind the monstera.
function sail(ctx, ferry, night, time) {
  const { width, height, y, speed } = FERRY;
  const span = GLASS.width + width;
  const x = round(GLASS.x - width + (time * speed + FERRY.x - GLASS.x + width) % span);
  const bob = round(0.6 * sin(time * 1.3));
  for (let i = 0; i < 16; i++) {
    const back = (i * 5 + time * 9) % 34;
    ctx.globalAlpha = (1 - back / 34) * (night ? 0.45 : 0.75);
    dot(ctx, night ? '#9db7e6' : '#ffffff', x + 2 - back, y + 11 + i % 3 + bob, 2 + i % 3);
  }
  ctx.globalAlpha = 1;
  ctx.drawImage(ferry, 0, night ? 0 : height, width, height, x, y + bob, width, height);
  return x;
}

export async function seattleBackdrop(id) {
  const night = id === 'seattle-rain';
  const [base, glass, pets, ferry] = await Promise.all([
    texture(id), texture('seattle-glass'), texture(`${id}-pets`), texture('seattle-ferry'),
  ]);
  const reader = document.createElement('canvas');
  reader.width = glass.width;
  reader.height = glass.height;
  const readerContext = reader.getContext('2d', { willReadFrequently: true });
  readerContext.drawImage(glass, 0, 0);
  const open = readerContext.getImageData(0, 0, glass.width, glass.height).data;
  reader.width = reader.height = 0;
  const isOpen = (x, y) => x >= 0 && y >= 0 && x < glass.width && y < glass.height
    && open[(y * glass.width + x) * 4 + 3] > 127;
  const lights = night ? cityLights(base, isOpen) : null;
  const view = document.createElement('canvas');
  view.width = base.width;
  view.height = base.height;
  const bay = view.getContext('2d');
  const cache = new Map();
  return (ctx, seconds) => {
    const time = floor(seconds * 15) / 15;
    ctx.imageSmoothingEnabled = bay.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0);
    bay.drawImage(base, 0, 0);
    water(bay, base, time);
    if (night) {
      lights.drawLights(bay, time);
      lights.drawHalo(bay);
      glow(bay, MOON[0], MOON[1], 24, '#d4e4ff', 0.1 + 0.04 * sin(time * 0.7));
    } else {
      daylight(bay, time);
    }
    ctx.canvas.dataset.ferryX = sail(bay, ferry, night, time);
    if (night) rain(bay, time);
    bay.globalCompositeOperation = 'destination-in';
    bay.drawImage(glass, 0, 0);
    bay.globalCompositeOperation = 'source-over';
    ctx.drawImage(view, 0, 0);
    if (night) {
      for (const x of LAMPS) glow(ctx, x, LAMP_Y, 26, '#ffae48', 0.14 + 0.05 * sin(time * 2.1 + x));
      lampDust(ctx, time);
    }
    cupSteam(ctx, time, night);
    drawCafePets(ctx, pets, cache, time, night);
  };
}
