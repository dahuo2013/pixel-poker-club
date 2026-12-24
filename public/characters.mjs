import { loadGameImage, pixelRect as box } from './game-image.mjs';
import { CHARACTERS } from './model.mjs';
import { STAGE, line, loadActorAtlas, paintActor, ring, sprite, star } from './actor-art.mjs';

const columns = CHARACTERS.length;
const rows = { idle: 0, win: 1, loss: 2 };
const mid = STAGE.width / 2;
const { cos, sin, PI, round } = Math;
let atlas, courts;

export async function loadRegularArt() {
  atlas = await loadActorAtlas('regulars/reactions', 31, columns, 3);
}

export async function loadCharacterAtlas() {
  await Promise.all([
    loadRegularArt(),
    loadGameImage('/assets/characters/courts.png', 177, 75).then(image => { courts = image; })
      .catch(error => console.warn('Court portraits unavailable:', error)),
  ]);
}

export const hasCharacterAtlas = () => Boolean(atlas);

export function drawCourt(ctx, rank, width, height) {
  if (!courts) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(courts, 'JQK'.indexOf(rank) * 59, 0, 59, 75, 0, 0, width, height);
}

// Even with both atlas downloads unavailable, never give the hooded guest a custom face.
function hood(ctx, x, y, h) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(h / 128, h / 128);
  for (let i = 0; i < 32; i++) {
    const r = Math.min(61, 5 + i * 3, i < 18 ? 34 : 61);
    box(ctx, '#292538', -r, -128 + 4 * i, r * 2, 4);
    const gap = Math.min(i - 9, 22 - i) * 5;
    if (gap > 0) box(ctx, '#030308', -gap, -128 + 4 * i, gap * 2, 4);
  }
  for (const dx of [-17, 17]) box(ctx, '#bdb5b8', dx, -44, 2, 26);
  ctx.restore();
}

export function drawCharacter(ctx, index, view, width, height) {
  const guest = CHARACTERS[index - 1];
  if (!guest) return false;
  if (!atlas) {
    if (guest.id !== 'gto') return false;
    hood(ctx, width / 2, height, Math.min(width, height));
    return true;
  }
  const w = atlas.naturalWidth / columns, h = atlas.naturalHeight / 3;
  const size = view === 'face' ? round(h * .66) : h;
  const sw = view === 'full' ? w : size;
  const scale = Math.min(width / sw, height / size);
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(atlas, (index - 1) * w + (w - sw) / 2, 0, sw, size,
    (width - sw * scale) / 2, height - size * scale, sw * scale, size * scale);
  return true;
}

// Local props only. Losing reverses the motion or breaks the character's signature motif.
function props(ctx, win, t, paint, count = 8) {
  for (let i = 0; i < count; i++) {
    const u = (t * 1.25 + i * .383) % 1;
    const x = mid + (i % 2 ? 1 : -1) * ((win ? 68 : 55) + i * 31 % 23 + 7 * sin(9 * t + i));
    paint(x, win ? 160 - u * 140 : 20 + u * 136, i, u);
  }
}

const effects = {
  photographer: {
    color: '#8cdfff', lift: .16,
    foreground(ctx, t, x, height) {
      const flash = Math.max(0, 1 - Math.abs(t - .22) * 14, 1 - Math.abs(t - .48) * 18);
      if (!flash) return;
      ctx.globalAlpha *= flash;
      const y = STAGE.height - height * .59;
      star(ctx, '#fff', x - 10, y, round(41 * flash));
      ring(ctx, '#fff', x - 10, y, 4 + 34 * (1 - flash), 1, 3);
    },
    effect(ctx, win, t) {
      props(ctx, win, t, (x, y, i) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(sin(t * 8 + i) * .4);
        box(ctx, '#fff4db', -10, -11, 20, 23);
        box(ctx, win ? '#467ac5' : '#56576f', -8, -9, 16, 15);
        if (win) star(ctx, '#ffe350', 0, -2, 4);
        else line(ctx, '#c5cae3', -7, 6, 7, -8, 2);
        ctx.restore();
      }, 4);
    },
  },
  barista: {
    color: '#50e0aa', lift: .19,
    effect(ctx, win, t) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 32; i++) {
          const x = mid + side * (65 + 8 * cos(i * .29 + t * 14));
          box(ctx, win ? '#fff2cecf' : '#9eb8ec99', x, (win ? 117 : 92) - i * (win ? 3 : 2), 3, 3);
        }
      }
      props(ctx, win, t, (x, y) => {
        box(ctx, win ? '#9f491b' : '#82a9df', x - 4, y - 6, 9, 12);
        line(ctx, '#ffe2a3', x + 2, y - 5, x - 2, y + 4, 2);
      });
    },
  },
  perfumer: {
    color: '#63ffa9', lift: .14,
    effect(ctx, win, t) {
      props(ctx, win, t, (x, y, i) => {
        if (win) ring(ctx, '#baffef', x, y, 4 + i % 6, 1, 1);
        for (let n = 0; n < (win ? 5 : 1); n++) {
          const a = t * 9 + n * PI * .4;
          box(ctx, i % 2 ? '#74eea6' : '#ffc6de', x + cos(a) * 5, y + sin(a) * 5, 5, 4);
        }
      }, 12);
    },
  },
  cuber: {
    color: '#66caff', lift: .22,
    effect(ctx, win, t) {
      const tiles = ['#ff5646', '#57c7ff', '#69e182', '#ffeb45', '#fff0ce'];
      props(ctx, win, t, (x, y, i, u) => {
        for (let k = 0; k < 9; k++) {
          const step = win ? 6 : 6 + round(8 * u);
          box(ctx, tiles[(i + (win ? 0 : k)) % tiles.length], x + (k % 3 - 1) * step,
            y + (Math.floor(k / 3) - 1) * step, 5, 5);
        }
      }, 4);
    },
  },
  sugar: {
    color: '#ff77ae', lift: .26,
    effect(ctx, win, t) {
      props(ctx, win, t, (x, y, i) => {
        for (let k = 0; k < (win ? 4 : 1); k++) {
          const a = t * 16 + k * PI / 2;
          line(ctx, k % 2 ? '#ff598d' : '#fff6b6', x, y, x + cos(a) * 10, y + sin(a) * 10, 4);
        }
        star(ctx, '#ffbc31', x, y, i % 3 + 2);
      }, 6);
    },
  },
  watchmaker: {
    color: '#56e6d5', lift: .13,
    effect(ctx, win, t) {
      for (const side of [-1, 1]) {
        const x = mid + side * (win ? 87 : 68), y = 66 + side * 15;
        const angle = win ? t * 17 : -Math.min(t, .54) * 9;
        ring(ctx, win ? '#fff295' : '#b5b8e2', x, y, 23);
        for (let i = 0; i < 12; i++) box(ctx, '#fff3cd', x + 18 * cos(i * PI / 6), y + 18 * sin(i * PI / 6), 3, 3);
        line(ctx, '#fff', x, y, x + 16 * sin(angle), y - 16 * cos(angle), 2);
        line(ctx, '#ff9526', x, y, x + 10 * sin(angle / 3), y - 10 * cos(angle / 3), 3);
      }
    },
  },
  climber: {
    color: '#ff6147', lift: .3,
    effect(ctx, win, t) {
      props(ctx, win, t, (x, y) => {
        for (const side of [-1, 1]) line(ctx, win ? '#fff6cc' : '#a1b1e9', x, y, x + side * 11, y + (win ? 10 : -10), 4);
      });
    },
  },
  neon: {
    color: '#56eaff', lift: .24,
    effect(ctx, win, t) {
      for (const side of [-1, 1]) {
        let x = mid + side * 74;
        for (let k = 0; k < 7; k++) {
          const next = mid + side * (78 + 17 * sin(k * 7 + t * 27));
          if (win || (k + Math.floor(t * 15)) % 3) {
            line(ctx, side < 0 ? '#52eaff' : '#ff56cf', x, 23 + k * 18, next, 41 + k * 18, 5);
            line(ctx, '#fff', x + 1, 24 + k * 18, next + 1, 42 + k * 18, 2);
          }
          x = next;
        }
      }
    },
  },
  gto: {
    color: '#43ffcb', lift: .07,
    effect(ctx, win, t) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 42; i++) {
          const row = Math.floor(i / 6), x = mid + side * (56 + i % 6 * 7);
          const scan = Math.floor(t * 26) % 7;
          const y = 42 + row * 7 + (win ? 0 : round(t * (i % 5) * 14));
          box(ctx, row === scan ? '#fff' : win ? '#45f9c3' : '#dc6479', x, y, 5, (i + scan) % 3 ? 5 : 2);
        }
      }
    },
  },
};

export function paintRegularFrame(canvas, index, pose, t, arms = null) {
  const guest = CHARACTERS[index - 1].id;
  const draw = atlas ? (ctx, x, y, h) => sprite(ctx, atlas, columns, 3, index - 1, rows[pose], x, y, h) : hood;
  paintActor(canvas, pose, t, arms, draw, { guest, ...effects[guest] });
}
