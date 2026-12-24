import { loadGameImage, pixelRect as box } from './game-image.mjs';

// The opaque 152×128 body sits at the rail. The wider stage is never a hit target.
export const CELL = { width: 152, height: 128 };
export const STAGE = { width: 288, height: 176 };
export const DURATION = { basic: 1550, ultimate: 2350, win: 2950, loss: 1850 };
const { abs, round, sin, cos, PI } = Math;
const circle = 2 * PI;
const mid = STAGE.width / 2;

export async function loadActorAtlas(name, version, columns, rows) {
  const base = `/assets/characters/${name}`;
  const width = columns * CELL.width, height = rows * CELL.height;
  try {
    return await loadGameImage(`${base}.png?v=${version}`, width, height);
  } catch {
    return loadGameImage(`${base}-small.png?v=${version}`, width / 2, height / 2);
  }
}

export function beginFrame(canvas) {
  const ctx = canvas.getContext('2d');
  const mirror = canvas.dataset.mirror === '1';
  ctx.setTransform((mirror ? -1 : 1) * canvas.width / STAGE.width, 0, 0, canvas.height / STAGE.height,
    mirror ? canvas.width : 0, 0);
  ctx.clearRect(0, 0, STAGE.width, STAGE.height);
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

export function sprite(ctx, atlas, columns, rows, column, row, x, baseline, height) {
  const width = round(height * CELL.width / CELL.height);
  const sw = atlas.naturalWidth / columns, sh = atlas.naturalHeight / rows;
  ctx.drawImage(atlas, column * sw, row * sh, sw, sh,
    round(x - width / 2), round(baseline - height), width, round(height));
}

export function line(ctx, color, x, y, x2, y2, size = 1) {
  const steps = Math.max(1, Math.ceil(Math.max(abs(x2 - x), abs(y2 - y)) / 2));
  for (let i = 0; i <= steps; i++) {
    box(ctx, color, x + (x2 - x) * i / steps, y + (y2 - y) * i / steps, size, size);
  }
}

export function star(ctx, color, x, y, r) {
  box(ctx, color, x - r, y, r * 2 + 1, 2);
  box(ctx, color, x, y - r, 2, r * 2 + 1);
  box(ctx, '#fff9db', x - 1, y - 1, 4, 4);
}

export function ring(ctx, color, x, y, radius, ratio = 1, size = 2) {
  const steps = Math.max(32, Math.min(160, round(radius * 5)));
  for (let i = 0; i < steps; i++) {
    const angle = i * circle / steps;
    box(ctx, color, x + cos(angle) * radius, y + sin(angle) * radius * ratio, size, size);
  }
}

export function coin(ctx, x, y, angle) {
  const r = 1 + round(5 * abs(cos(angle)));
  for (let dy = -6; dy <= 6; dy++) {
    const w = round(r * Math.sqrt(1 - dy * dy / 43));
    box(ctx, '#9d460f', x - w, y + dy, 2 * w + 3, 2);
    box(ctx, dy < -3 ? '#fff59a' : '#ffbe27', x - w, y + dy, 2 * w + 1, 1);
  }
  box(ctx, '#fffbc0', x - r, y - 3, 2, 6);
  if (r > 2) box(ctx, '#be5d14', x, y - 3, 2, 7);
}

function crown(ctx, y, accent) {
  for (let x = -25; x <= 25; x++) {
    const top = Math.min(14, round(Math.min(abs(x), 25 - abs(x)) * 1.5));
    box(ctx, '#9a410e', mid + x, y + top - 2, 1, 22 - top);
    box(ctx, '#ffb623', mid + x, y + top, 1, 18 - top);
    box(ctx, '#fff6af', mid + x, y + top, 1, 3);
  }
  box(ctx, '#fff091', mid - 26, y + 18, 53, 3);
  box(ctx, '#df680f', mid - 25, y + 21, 51, 2);
  box(ctx, accent, mid - 4, y + 11, 9, 8);
  for (const x of [-25, 0, 25]) star(ctx, '#fff693', mid + x, y, 5);
}

function celebrate(ctx, t, accent, height) {
  const reach = Math.min(1, t * 6);
  const glow = ctx.createRadialGradient(mid, 118, 12, mid, 118, 116);
  glow.addColorStop(0, '#fffad1');
  glow.addColorStop(.5, '#ff9c1cad');
  glow.addColorStop(1, '#fd6d0300');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, STAGE.width, STAGE.height);
  for (let i = 0; i < 40; i++) {
    const a = circle * i / 40 + t * .94;
    const r = reach * (.83 + .16 * sin(i * 74 + t * 13));
    ctx.fillStyle = i % 3 === 0 ? accent + 'af' : i % 2 ? '#ffd03cd6' : '#fff7ba99';
    ctx.beginPath();
    ctx.moveTo(mid + 37 * cos(a - .18), 116 + 34 * sin(a - .18));
    ctx.lineTo(round(mid + 144 * r * cos(a)), round(116 + 111 * r * sin(a)));
    ctx.lineTo(mid + 37 * cos(a + .18), 116 + 34 * sin(a + .18));
    ctx.fill();
  }
  for (let i = 0; i < 20; i++) {
    const u = (t * 1.75 + i * .381) % 1;
    const x = mid + (i % 2 ? 1 : -1) * (17 + 117 * u);
    coin(ctx, x, 167 - sin(PI * u) * (95 + i % 5 * 13), i + u * 14);
  }
  for (let i = 0; i < 3; i++) {
    const u = (t * 2.65 + i * .37) % 1;
    const x = mid + [-95, 89, -52][i], y = [46, 51, 35][i];
    for (let k = 0; k < 14; k++) {
      const a = k * circle / 14, r = 39 * (1 - (1 - u) ** 2);
      const size = Math.ceil(4 * (1 - u));
      box(ctx, k % 2 ? '#ffec85' : accent, x + cos(a) * r, y + sin(a) * r + u * u * 21, size, size + 1);
    }
  }
  ring(ctx, '#ffea8f', mid, 149, 131 * reach, .15, 3);
  ring(ctx, accent, mid, 149, 114 * reach, .17);
  crown(ctx, Math.max(6, STAGE.height - height - 30 + 3 * sin(t * circle * 2)), accent);
}

function defeat(ctx, t) {
  for (let i = 0; i < 19; i++) {
    const x = mid - 77 + i * 97 % 154, y = (t * 220 + i * 57) % 177;
    box(ctx, i % 3 ? '#9a99ed88' : '#b7ddffbb', x, y, 2, 9 + i % 20);
  }
  const split = Math.max(0, Math.min(1, (t - .12) * 3));
  const crack = [0, 0, 1, 0, -1, 0, 1, 0, 0];
  for (let row = 0; row < crack.length; row++) {
    const edge = Math.min(5, row + 3, 9 - row);
    for (let col = -edge; col < edge; col++) {
      if (!row && abs(col) <= 1) continue;
      const side = col < crack[row] ? -1 : 1;
      box(ctx, row < 5 ? '#ff7096' : '#d73669', mid + col * 3 + side * round(split * 5),
        10 + row * 3 + round(t * 7 + side * split * 3), 3, 3);
    }
  }
}

// Paint the actor again, not the FX pixels behind it. The table mask clips this strip to the felt.
function forearms(canvas, draw, x, height, pose, guest) {
  const ctx = beginFrame(canvas);
  // Career victory poses raise both hands above the rail.
  if (pose === 'win' && !guest) return;
  const y = STAGE.height;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - height * .3, STAGE.width, height * .3);
  ctx.clip();
  draw(ctx, x, y, height);
  ctx.restore();
}

// t comes from the observed settlement, not the lifetime of the current DOM node.
export function paintActor(canvas, pose, t, arms, draw, { color, lift = .21, effect, foreground, guest }) {
  const ctx = beginFrame(canvas);
  const win = pose === 'win', active = pose !== 'idle' && t < 1;
  const strength = Math.min(1, t * 9, (1 - t) * 5);
  const recoil = sin(PI * Math.min(1, t * 3.6));
  const bounce = t < .1 ? -.09 * sin(t * 10 * PI) : lift * abs(sin((t - .1) * PI * 3.33)) * (1 - t);
  const height = round(CELL.height * (active ? 1 + (win ? bounce : -.14 * recoil) : 1));
  const x = mid + (active ? round(sin(t * 64) * recoil * (win ? 4 : 2)) : 0);
  if (active) {
    ctx.globalAlpha = strength;
    if (win) celebrate(ctx, t, color, height);
    else defeat(ctx, t);
    effect?.(ctx, win, t);
    ctx.globalAlpha = 1;
  }
  draw(ctx, x, STAGE.height, height);
  if (active && win) {
    ctx.globalAlpha = strength;
    for (let i = 0; i < 24; i++) {
      const a = i * 2.4 + t * 2.4, r = 65 + (i * 29 + t * 106) % 68;
      star(ctx, i % 3 ? '#ffdf61' : color, mid + cos(a) * r, 109 + sin(a) * r * .75, 1 + i % 5);
    }
    foreground?.(ctx, t, x, height);
    ctx.globalAlpha = 1;
  }
  if (arms) forearms(arms, draw, x, height, pose, guest);
}
