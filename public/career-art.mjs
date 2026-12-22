// careers.png: columns are stable role IDs, rows are seated, casting, celebrating and defeated.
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

export const CELL = { width: 152, height: 128 };
export const STAGE = { width: 288, height: 176 };
export const DURATION = { basic: 1550, ultimate: 2350, win: 2450, loss: 1700 };
const rows = { idle: 0, basic: 1, ultimate: 1, win: 2, loss: 3 };
const { floor, round, sin, cos, PI } = Math;
const circle = 2 * PI;
const mid = STAGE.width / 2;
const ink = '#190f27';
let atlas;

export async function loadCareerArt() {
  const image = new Image();
  image.src = '/assets/characters/careers.png';
  await image.decode();
  if (image.naturalWidth !== CELL.width * Object.keys(CAST).length || image.naturalHeight !== CELL.height * 4) {
    throw new Error('Unexpected career sprite dimensions');
  }
  atlas = image;
}

export const hasCareerArt = id => Boolean(atlas && CAST[id]);

function sprite(ctx, column, row, x, baseline, height) {
  const width = round(height * CELL.width / CELL.height);
  ctx.drawImage(atlas, column * CELL.width, row * CELL.height, CELL.width, CELL.height,
    round(x - width / 2), round(baseline - height), width, round(height));
}

function box(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(round(x), round(y), w, h);
}

function line(ctx, color, x, y, x2, y2, size = 1) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x), Math.abs(y2 - y)) / 2));
  for (let i = 0; i <= steps; i++) {
    box(ctx, color, x + (x2 - x) * i / steps, y + (y2 - y) * i / steps, size, size);
  }
}

function star(ctx, color, x, y, r) {
  box(ctx, color, x - r, y, r * 2 + 1, 2);
  box(ctx, color, x, y - r, 2, r * 2 + 1);
  box(ctx, '#fff9db', x - 1, y - 1, 4, 4);
}

function ring(ctx, color, x, y, radius, ratio = 1, size = 2) {
  for (let i = 0; i < 160; i++) {
    const angle = i * circle / 160;
    box(ctx, color, x + cos(angle) * radius, y + sin(angle) * radius * ratio, size, size);
  }
}

function coin(ctx, x, y, angle) {
  const r = 1 + round(5 * Math.abs(cos(angle)));
  for (let dy = -6; dy <= 6; dy++) {
    const w = round(r * Math.sqrt(1 - dy * dy / 43));
    box(ctx, '#9d460f', x - w, y + dy, 2 * w + 3, 2);
    box(ctx, dy < -3 ? '#fff59a' : '#ffbe27', x - w, y + dy, 2 * w + 1, 1);
  }
  box(ctx, '#fffbc0', x - r, y - 3, 2, 6);
  if (r > 2) box(ctx, '#be5d14', x, y - 3, 2, 7);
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

function celebrate(ctx, t) {
  for (let i = 0; i < 16; i++) {
    const phase = (t * 1.6 + i * 0.627) % 1;
    coin(ctx, mid + (i % 2 ? 1 : -1) * (22 + 114 * phase), 166 - sin(PI * phase) * (115 + i % 4 * 10), phase * 12);
  }
  const y = 12 + round(3 * sin(t * circle * 2));
  for (let i = -18; i <= 18; i++) {
    const top = round(Math.min(12, Math.min(Math.abs(i), 18 - Math.abs(i)) * 1.3));
    box(ctx, '#ffcd34', mid + i, y + top, 1, 17 - top);
    box(ctx, '#fff5ab', mid + i, y + top, 1, 2);
  }
  box(ctx, '#ff9c18', mid - 19, y + 17, 39, 4);
  box(ctx, '#fc395a', mid - 2, y + 11, 5, 6);
  for (const dx of [-18, 0, 18]) star(ctx, '#ffeb78', mid + dx, y, 4);
}

function defeat(ctx, t) {
  for (let i = 0; i < 32; i++) {
    const x = 30 + i * 97 % 225, y = (t * 220 + i * 57) % 177;
    box(ctx, i % 3 ? '#9a99ed88' : '#b7ddffbb', x, y, 2, 10 + i % 25);
  }
  const split = Math.max(0, Math.min(1, (t - 0.12) * 3));
  const crack = [0, 0, 1, 0, -1, 0, 1, 0, -1, 0, 0];
  for (let row = 0; row < crack.length; row++) {
    const edge = Math.min(6, row + 4, 11 - row);
    for (let col = -edge; col < edge; col++) {
      if (row === 0 && (col === -1 || col === 0)) continue;
      const side = col < crack[row] ? -1 : 1;
      const x = mid + col * 3 + side * round(split * 5);
      const y = 7 + row * 3 + round(t * 7 + side * split * 3);
      box(ctx, row === 2 && (col === -4 || col === -3) ? '#fff4f4' : row < 6 ? '#ff7096' : '#d73669', x, y, 3, 3);
    }
  }
}

// Seat effects share a crowded rail. Feather the background before drawing the opaque actor.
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

// `t` is normalized progress. At 1, outcomes hold their expression with no remaining particles.
export function paintCareerFrame(canvas, id, mode, t, arms = null) {
  const art = CAST[id];
  if (!art || !atlas) return;
  const ctx = canvas.getContext('2d');
  const { width, height } = STAGE;
  const mirror = canvas.dataset.mirror === '1';
  ctx.setTransform((mirror ? -1 : 1) * canvas.width / width, 0, 0, canvas.height / height, mirror ? canvas.width : 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);
  const win = mode === 'win', loss = mode === 'loss', power = mode === 'ultimate';
  const casting = mode === 'basic' || power;
  const active = mode !== 'idle' && t < 1;
  const light = win ? '#fff19e' : art.light;
  const color = win ? '#ffa82b' : art.color;
  const strength = Math.min(1, t * 10, (1 - t) * 5);
  if (active) {
    ctx.globalAlpha = strength;
    if (loss) {
      defeat(ctx, t);
    } else {
      burst(ctx, color, light, t, power || win);
      if (win) celebrate(ctx, t);
      else signature(ctx, id, art, t, power);
    }
    ctx.globalAlpha = 1;
    if (arms) fadeEdges(ctx);
  }
  const recoil = sin(PI * Math.min(1, t * 3));
  const shake = power || id === 'boxer' ? 7 : 3;
  const x = mid + (active ? round(sin(t * 68) * recoil * shake) : 0);
  const windup = casting && t < 0.07;
  let scale = 1;
  if (loss) scale -= recoil * 0.12;
  if (win) scale += 0.09 * Math.abs(sin(PI * t * 3));
  if (windup) scale -= 0.12 * sin(PI * t / 0.07);
  else if (casting) scale += (power ? 0.29 : 0.16) * recoil + 0.04 * strength * sin(t * circle * 3);
  const row = windup ? 0 : rows[mode];
  sprite(ctx, art.column, row, x, height, CELL.height * scale);
  if (active && !loss) {
    ctx.globalAlpha = strength;
    for (let i = 0; i < (power || win ? 24 : 12); i++) {
      const a = i * 2.4 + t * 1.8, r = 49 + ((i * 29 + t * 106) % (arms ? 36 : 82));
      star(ctx, i % 2 ? light : color, mid + cos(a) * r, 112 + sin(a) * r * 0.86, 1 + i % 4);
    }
    ctx.globalAlpha = 1;
  }
  if (arms) {
    const front = arms.getContext('2d');
    front.clearRect(0, 0, arms.width, arms.height);
    front.imageSmoothingEnabled = false;
    if (mode === 'idle' || loss) {
      // Only the resting elbows cross the rail. A raised arm stays behind the felt.
      const top = floor(canvas.height * 0.74);
      front.drawImage(canvas, 0, top, canvas.width, canvas.height - top,
        0, top, arms.width, arms.height - top);
    }
  }
}

export function paintPortrait(canvas, id, pose = 'idle') {
  if (!hasCareerArt(id)) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  sprite(ctx, CAST[id].column, rows[pose], canvas.width / 2, canvas.height, canvas.height);
}
