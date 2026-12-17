import { COLORS, DEFAULT_AVATAR, sanitizeAvatar } from './shared.mjs';
import { drawCharacter, drawCharacterPose, hasCharacterAtlas } from './characters.mjs';

function tint(hex, amount) {
  const number = parseInt(hex.slice(1), 16);
  return `rgb(${[16, 8, 0].map(shift => Math.min(255, Math.max(0, (number >> shift & 255) + amount))).join(',')})`;
}

export function paintAvatar(ctx, value, x = 0, y = 0, scale = 1) {
  const a = sanitizeAvatar(value);
  const skin = COLORS.skin[a.skin];
  const hair = COLORS.hair[a.hairColor];
  const outfit = COLORS.outfit[a.outfitColor];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const rect = (color, rx, ry, rw, rh) => { ctx.fillStyle = color; ctx.fillRect(rx, ry, rw, rh); };
  const outline = '#17202c';
  const faceX = a.face === 1 ? 12 : a.face === 2 ? 10 : a.face === 3 ? 9 : 11;
  const faceW = 48 - faceX * 2;
  if ([2, 4, 5].includes(a.hair)) {
    rect(outline, 7, 9, 34, 35);
    rect(hair, 9, 9, 30, a.hair === 2 ? 35 : 29);
    if (a.hair === 4) {
      rect(hair, 3, 21, 8, 22);
      rect(hair, 37, 21, 8, 22);
    }
  }
  rect(outline, 12, 57, 24, 12);
  rect('#344252', 14, 57, 9, 11);
  rect('#344252', 25, 57, 9, 11);
  rect('#14202c', 12, 68, 12, 4);
  rect('#14202c', 25, 68, 12, 4);
  rect('#9dafb6', 13, 69, 10, 2);
  rect('#9dafb6', 26, 69, 10, 2);
  rect(outline, 9, 38, 30, 22);
  rect(outfit, 11, 40, 26, 18);
  rect(tint(outfit, -29), 11, 40, 4, 17);
  rect(tint(outfit, -29), 34, 40, 3, 17);
  rect(skin, 20, 33, 8, 9);
  rect(tint(skin, -24), 20, 34, 8, 3);
  if (a.outfit === 0) {
    rect('#efdec0', 20, 41, 9, 17);
    rect(tint(outfit, 22), 16, 40, 4, 6);
    rect(tint(outfit, 22), 29, 40, 4, 6);
    rect('#a46a37', 18, 48, 1, 10);
    rect('#a46a37', 30, 48, 1, 10);
  } else if (a.outfit === 1) {
    rect(tint(outfit, -35), 16, 39, 17, 7);
    rect(outfit, 19, 40, 11, 4);
    rect('#e2d9c6', 20, 44, 1, 7);
    rect('#e2d9c6', 28, 44, 1, 7);
    rect(tint(outfit, -25), 19, 52, 11, 3);
  } else if (a.outfit === 2) {
    rect('#e9decc', 19, 40, 10, 5);
    rect('#e9decc', 21, 45, 6, 12);
    rect('#df8a49', 23, 45, 2, 9);
  } else {
    rect(tint(outfit, 42), 16, 46, 17, 3);
    rect(tint(outfit, 42), 16, 53, 17, 3);
  }
  rect(outfit, 6, 43, 6, 12);
  rect(outfit, 36, 43, 6, 12);
  rect(skin, 7, 55, 5, 5);
  rect(skin, 36, 55, 5, 5);
  rect(outline, faceX - 2, 11, faceW + 4, 20);
  rect(outline, faceX, 9, faceW, 27);
  rect(skin, faceX, 13, faceW, 17);
  rect(skin, faceX + 2, 11, faceW - 4, 23);
  if (a.face === 3) rect(skin, faceX, 25, faceW, 9);
  rect(tint(skin, -18), faceX, 23, 3, 7);
  rect(tint(skin, -22), faceX + 3, 31, faceW - 6, 3);
  rect(skin, faceX - 3, 21, 3, 7);
  rect(skin, faceX + faceW, 21, 3, 7);
  rect(tint(skin, -30), 23, 24, 2, 3);
  if (a.eyes === 0) {
    rect(outline, 16, 21, 3, 5); rect(outline, 29, 21, 3, 5);
    rect('#fff6de', 16, 21, 1, 2); rect('#fff6de', 29, 21, 1, 2);
  } else if (a.eyes === 1) {
    rect(outline, 14, 22, 7, 2); rect(outline, 27, 22, 7, 2);
    rect(outline, 18, 24, 2, 2); rect(outline, 30, 24, 2, 2);
  } else if (a.eyes === 2) {
    rect('#fff5df', 15, 21, 6, 5); rect('#fff5df', 27, 21, 6, 5);
    rect(outline, 18, 21, 3, 5); rect(outline, 27, 21, 3, 5);
  } else if (a.eyes === 3) {
    rect(outline, 15, 23, 6, 2); rect(outline, 27, 23, 6, 2);
    rect(outline, 17, 21, 2, 2); rect(outline, 29, 21, 2, 2);
  } else {
    rect(outline, 16, 20, 4, 7); rect(outline, 28, 20, 4, 7);
    rect('#fff4dc', 16, 20, 2, 2); rect('#fff4dc', 28, 20, 2, 2);
  }
  const browOffset = a.brows === 1 ? -2 : a.brows === 3 ? 1 : 0;
  rect(hair, 15, 18 + browOffset, 6, 2);
  rect(hair, 27, 18 + browOffset, 6, 2);
  if (a.brows === 2) { rect(hair, 19, 19, 3, 2); rect(hair, 26, 19, 3, 2); }
  if (a.mouth === 0) {
    rect('#925d4c', 21, 30, 7, 1); rect('#925d4c', 22, 31, 5, 1);
  } else if (a.mouth === 1) {
    rect('#743c40', 20, 29, 9, 4); rect('#fff3d4', 21, 29, 7, 1); rect('#d38382', 22, 32, 5, 1);
  } else if (a.mouth === 2) {
    rect('#925d4c', 21, 30, 7, 2);
  } else {
    rect('#743c40', 23, 28, 4, 5);
  }
  if (a.hair !== 3) {
    rect(outline, 9, 6, 29, 9);
    rect(hair, 10, 7, 27, 8);
    if (a.hair === 0) {
      rect(hair, 13, 3, 14, 5); rect(hair, 24, 1, 6, 6);
      rect(hair, 7, 11, 8, 8); rect(hair, 13, 12, 7, 6); rect(hair, 19, 12, 5, 3);
      rect(hair, 33, 12, 5, 8);
      rect(tint(hair, 21), 15, 6, 10, 2);
    } else if (a.hair === 1) {
      rect(hair, 10, 11, 21, 6); rect(hair, 10, 15, 6, 5);
      rect(tint(hair, 22), 12, 8, 20, 2);
    } else if (a.hair === 2) {
      rect(hair, 10, 11, 6, 17); rect(hair, 32, 10, 6, 18);
      rect(hair, 15, 11, 6, 5); rect(hair, 22, 11, 5, 3);
    } else if (a.hair === 4) {
      rect(hair, 11, 3, 7, 6); rect(hair, 30, 3, 7, 6);
      rect(hair, 10, 12, 7, 6); rect(hair, 19, 12, 6, 3);
    } else {
      for (let index = 0; index < 5; index++) rect(hair, 7 + index * 6, 4 + index % 2 * 3, 9, 12);
      rect(hair, 7, 15, 5, 15); rect(hair, 36, 15, 5, 15);
    }
  } else {
    rect(hair, 12, 9, 24, 4); rect(hair, 10, 13, 3, 7); rect(hair, 35, 13, 3, 7);
  }
  if (a.glasses) {
    const color = a.glasses === 3 ? '#182434' : '#29303d';
    rect(color, 12, 20, 11, 2); rect(color, 26, 20, 11, 2);
    rect(color, 12, 21, 2, 7); rect(color, 21, 21, 2, 7);
    rect(color, 26, 21, 2, 7); rect(color, 35, 21, 2, 7);
    rect(color, 14, 27, 7, 2); rect(color, 28, 27, 7, 2);
    rect(color, 23, 22, 3, 2);
    if (a.glasses === 3) {
      rect('#233d4d', 14, 22, 7, 5); rect('#233d4d', 28, 22, 7, 5);
      rect('#6e98a3', 15, 22, 3, 1); rect('#6e98a3', 29, 22, 3, 1);
    }
    if (a.glasses === 2) { rect(color, 12, 27, 11, 2); rect(color, 26, 27, 11, 2); }
  }
  if (a.hat === 1) {
    rect('#24384a', 8, 5, 31, 9); rect('#172638', 6, 13, 36, 4);
    rect('#e3b65e', 27, 9, 5, 3);
  } else if (a.hat === 2) {
    rect('#80603e', 13, 0, 22, 10); rect('#bd9157', 7, 9, 34, 4);
    rect('#362e2d', 13, 7, 22, 3); rect('#80603e', 4, 13, 40, 3);
  }
  ctx.restore();
}

export function renderAvatar(canvas, avatar, { full = false, face = false } = {}) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  const character = avatar?.character | 0;
  if (character > 0 && hasCharacterAtlas() && canvas.dataset?.pose
    && drawCharacterPose(ctx, character, canvas.dataset.pose, canvas.dataset.mirror === '1', canvas.width, canvas.height)) return;
  if (character > 0 && hasCharacterAtlas()
    && drawCharacter(ctx, character, face ? 'face' : full || canvas.hasAttribute?.('data-seated') ? 'full' : 'portrait', canvas.width, canvas.height)) return;
  ctx.imageSmoothingEnabled = false;
  if (face) {
    const scale = canvas.width / 38;
    paintAvatar(ctx, avatar, -5 * scale, -1 * scale, scale);
  } else {
    const logicalHeight = full ? 76 : 45;
    const scale = Math.min(canvas.width / 48, canvas.height / logicalHeight);
    paintAvatar(ctx, avatar, (canvas.width - 48 * scale) / 2, full ? 2 * scale : 0, scale);
  }
}

export function paintPlant(ctx, x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const r = (color, px, py, w, h) => { ctx.fillStyle = color; ctx.fillRect(px, py, w, h); };
  r('#8a624b', 8, 30, 20, 4); r('#604738', 10, 34, 16, 15);
  r('#b58b61', 11, 34, 3, 12); r('#112d30', 17, 2, 3, 31);
  const leaves = [[5, 7, 14, 6], [18, 3, 11, 7], [0, 17, 19, 6], [19, 14, 16, 6], [4, 25, 15, 6], [18, 24, 13, 6]];
  leaves.forEach(([px, py, w, h], index) => {
    r(index % 2 ? '#305a47' : '#487354', px, py, w, h);
    r('#5b8760', px + 2, py, Math.max(2, w - 6), 2);
  });
  ctx.restore();
}

function seeded(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

export function drawSkyline(canvas) {
  const ctx = canvas.getContext('2d');
  const width = Math.ceil(window.innerWidth / 3);
  const height = Math.ceil(window.innerHeight / 3);
  canvas.width = width;
  canvas.height = height;
  ctx.imageSmoothingEnabled = false;
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, '#0b1528');
  gradient.addColorStop(0.65, '#183044');
  gradient.addColorStop(1, '#0b1720');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const random = seeded(2461);
  for (let layer = 0; layer < 3; layer++) {
    let x = -10;
    while (x < width) {
      const w = 12 + Math.floor(random() * 19);
      const h = 25 + Math.floor(random() * (height * 0.42));
      const base = height * (0.72 + layer * 0.08);
      ctx.fillStyle = ['#14263b', '#122338', '#0d1d2c'][layer];
      ctx.fillRect(x, base - h, w, h + 100);
      if (random() > 0.6) ctx.fillRect(x + w * 0.5, base - h - 6, 1, 7);
      for (let wx = x + 3; wx < x + w - 2; wx += 5) {
        for (let wy = base - h + 5; wy < base; wy += 7) {
          if (random() > 0.56) {
            ctx.fillStyle = ['#58665f', '#7b714f', '#3c7c84', '#5a496b'][Math.floor(random() * 4)];
            ctx.fillRect(wx, wy, 2, 3);
          }
        }
      }
      x += w + 3;
    }
  }
  ctx.fillStyle = '#294554';
  for (let index = 0; index < 45; index++) {
    ctx.fillRect(Math.floor(random() * width), Math.floor(random() * height * 0.8), 1, 3);
  }
  ctx.fillStyle = '#091722';
  ctx.fillRect(0, height * 0.87, width, 3);
  for (let x = 30; x < width; x += 125) ctx.fillRect(x, 0, 2, height * 0.88);
}

export function drawHeroScene(canvas, avatar) {
  const ctx = canvas.getContext('2d');
  const w = 400;
  const h = 300;
  canvas.width = 1200;
  canvas.height = 900;
  ctx.scale(3, 3);
  ctx.imageSmoothingEnabled = false;
  const r = (color, x, y, rw, rh) => { ctx.fillStyle = color; ctx.fillRect(x, y, rw, rh); };
  r('#122337', 0, 0, w, h);
  const random = seeded(842);
  for (let x = 0; x < w; x += 22) {
    const height = 30 + random() * 100;
    r('#1b3449', x, 165 - height, 18, height);
    for (let wy = 170 - height; wy < 159; wy += 10) {
      for (let wx = x + 3; wx < x + 17; wx += 6) {
        if (random() > 0.45) r(random() > 0.5 ? '#b49565' : '#467b89', wx, wy, 2, 4);
      }
    }
  }
  r('#101f2a', 0, 164, 400, 136);
  for (let y = 176; y < 300; y += 14) {
    r('#263339', 0, y, 400, 2);
    for (let x = (y % 28 ? -25 : 0); x < 400; x += 72) r('#263339', x, y, 2, 14);
  }
  r('#55646a', 0, 152, 400, 4); r('#0b1a28', 0, 156, 400, 7);
  for (let x = 22; x < 400; x += 69) r('#0a1823', x, 115, 3, 55);
  for (const x of [72, 200, 329]) {
    r('#2c3940', x, 0, 2, 22);
    r('#9d784b', x - 12, 22, 26, 5);
    r('#d4a75d', x - 17, 27, 36, 7);
    r('#f2ca78', x - 11, 34, 24, 4);
    r('#e9bc6b', x - 4, 38, 9, 2);
  }
  const ellipse = (color, x, y, rx, ry) => {
    ctx.fillStyle = color;
    for (let yy = -ry; yy <= ry; yy += 2) {
      const xx = Math.floor(rx * Math.sqrt(1 - (yy * yy) / (ry * ry)));
      ctx.fillRect(x - xx, y + yy, xx * 2, 2);
    }
  };
  ellipse('#08121b', 200, 241, 150, 37);
  ellipse('#3d312d', 200, 199, 157, 65);
  ellipse('#ab8151', 200, 193, 157, 60);
  ellipse('#3e352f', 200, 189, 150, 56);
  ellipse('#244f4c', 200, 187, 141, 48);
  ellipse('#285852', 200, 183, 133, 41);
  r('#e6ddc6', 153, 170, 15, 22); r('#ce6c6d', 157, 174, 4, 5);
  r('#e6ddc6', 173, 170, 15, 22); r('#172b35', 177, 174, 4, 5);
  r('#e6ddc6', 193, 170, 15, 22); r('#ce6c6d', 197, 174, 4, 5);
  r('#1d423f', 213, 170, 15, 22); r('#628077', 214, 171, 13, 20);
  r('#1d423f', 233, 170, 15, 22); r('#628077', 234, 171, 13, 20);
  const profiles = [
    { ...DEFAULT_AVATAR, hair: 2, outfitColor: 2, glasses: 0 },
    { ...DEFAULT_AVATAR, skin: 5, hat: 2, glasses: 3, outfitColor: 4 },
    { ...DEFAULT_AVATAR, hairColor: 5, hair: 4, outfitColor: 6, glasses: 0 },
    { ...DEFAULT_AVATAR, hair: 1, outfitColor: 1, outfit: 1, glasses: 0 },
  ];
  paintAvatar(ctx, profiles[0], 95, 98, 1.05);
  paintAvatar(ctx, profiles[1], 247, 94, 1.05);
  paintAvatar(ctx, profiles[2], 304, 171, 1);
  paintAvatar(ctx, profiles[3], 46, 178, 1);
  paintAvatar(ctx, avatar, 167, 224, 1.2);
  r('#1c3539', 165, 273, 63, 23);
  r('#78d6c6', 165, 273, 63, 2);
  ctx.font = 'bold 8px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#e6e5cf';
  ctx.fillText('YOU', 197, 287);
  for (const [x, y, color] of [[187, 208, '#e3b65b'], [197, 208, '#80c3ac'], [207, 208, '#d381a0']]) {
    r('#172936', x, y, 7, 8); r(color, x, y, 7, 2); r(color, x, y + 4, 7, 2);
  }
  paintPlant(ctx, 7, 202, 1.3);
  paintPlant(ctx, 349, 206, 1.2);
}
