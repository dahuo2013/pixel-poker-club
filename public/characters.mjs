// Draws the pre-drawn café regulars and the court-card portraits from
// public/assets/characters (built by tools/prepare-characters.ps1).
// Seated sprites are re-pixelated at runtime to the size they are shown at, taking each block's most
// common colour, so every seat shares the room art's chunky pixel grid and outlines stay crisp.
let atlas = null;
let meta = null;
let pixels = null;
const reduced = new Map();

export async function loadCharacterAtlas() {
  const json = async name => {
    const response = await fetch(`/assets/characters/${name}.json`);
    if (!response.ok) throw new Error(`Character data failed to load (${response.status}).`);
    return response.json();
  };
  const [data, poses] = await Promise.all([json('characters'), json('seated')]);
  const image = new Image(), seated = new Image();
  image.src = `/assets/characters/${data.image}`;
  seated.src = '/assets/characters/seated.png';
  await Promise.all([image.decode(), seated.decode()]);
  const reader = document.createElement('canvas');
  reader.width = Math.max(image.naturalWidth, seated.naturalWidth);
  reader.height = image.naturalHeight + seated.naturalHeight;
  const context = reader.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  context.drawImage(seated, 0, image.naturalHeight);
  pixels = context.getImageData(0, 0, reader.width, reader.height);
  for (const guest of data.characters) {
    const [x, y, w, h] = poses[guest.id];
    guest.seated = [x, y + image.naturalHeight, w, h];
  }
  meta = data;
  atlas = image;
}

export const hasCharacterAtlas = () => Boolean(atlas);

// [width, height] that fits every character's front pose (used for wardrobe portraits).
export function characterFrame() {
  if (!meta) return null;
  return [Math.max(...meta.characters.map(item => item.front[2])), Math.max(...meta.characters.map(item => item.front[3]))];
}

function rectFor(index, pose) {
  return meta?.characters[index - 1]?.[pose];
}

export function characterPose(index, pose) {
  const rect = rectFor(index, pose);
  if (!rect) return null;
  return { width: rect[2], height: rect[3] };
}

// Mode-filter reduction of one atlas rectangle to width×height, cached per size.
function reduce(rect, width, height) {
  const key = `${rect.join(',')}:${width}x${height}`;
  if (reduced.has(key)) return reduced.get(key);
  const [sx, sy, sw, sh] = rect;
  const out = new ImageData(width, height);
  const fx = sw / width, fy = sh / height;
  const counts = new Map();
  for (let oy = 0; oy < height; oy++) {
    const y0 = sy + Math.floor(oy * fy), y1 = Math.max(y0 + 1, sy + Math.floor((oy + 1) * fy));
    for (let ox = 0; ox < width; ox++) {
      const x0 = sx + Math.floor(ox * fx), x1 = Math.max(x0 + 1, sx + Math.floor((ox + 1) * fx));
      counts.clear();
      let total = 0, solid = 0, best = -1, bestCount = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          total++;
          const offset = (y * pixels.width + x) * 4;
          if (pixels.data[offset + 3] < 128) continue;
          solid++;
          const r = pixels.data[offset], g = pixels.data[offset + 1], b = pixels.data[offset + 2];
          const bin = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
          const entry = counts.get(bin) || [0, 0, 0, 0];
          entry[0]++; entry[1] += r; entry[2] += g; entry[3] += b;
          counts.set(bin, entry);
          if (entry[0] > bestCount) { bestCount = entry[0]; best = bin; }
        }
      }
      if (solid * 2 < total) continue;
      const [count, r, g, b] = counts.get(best);
      const target = (oy * width + ox) * 4;
      out.data[target] = r / count; out.data[target + 1] = g / count; out.data[target + 2] = b / count; out.data[target + 3] = 255;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(out, 0, 0);
  reduced.set(key, canvas);
  return canvas;
}

// Seated poses face right in the atlas; mirror flips them for seats on the right of the table.
export function drawCharacterPose(ctx, index, pose, mirror, width, height) {
  const rect = rectFor(index, pose);
  if (!rect || !pixels) return false;
  const sprite = reduce(rect, width, height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (mirror) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(sprite, 0, 0);
  ctx.restore();
  return true;
}

// J, Q and K portraits for card faces, drawn into the given box keeping their aspect.
export function drawCourt(ctx, rank, width, height) {
  const rect = meta?.courts?.[rank];
  if (!rect) return false;
  const scale = Math.min(width / rect[2], height / rect[3]);
  const w = Math.round(rect[2] * scale), h = Math.round(rect[3] * scale);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(atlas, rect[0], rect[1], rect[2], rect[3], Math.round((width - w) / 2), height - h, w, h);
  return true;
}

function sourceRect(entry, view) {
  const [x, y, w, h] = entry.front;
  const [faceX, faceY, faceSize] = entry.face;
  if (view === 'face') return [faceX, faceY, faceSize, faceSize];
  if (view === 'portrait') {
    const size = Math.min(w, Math.round(faceSize * 1.7));
    const left = Math.max(x, Math.min(x + w - size, Math.round(faceX + faceSize / 2 - size / 2)));
    return [left, y, size, size];
  }
  return [x, y, w, h];
}

// view: 'face' | 'portrait' | 'full'. 'full' is the whole front pose, bottom-aligned and centred.
export function drawCharacter(ctx, index, view, width, height) {
  const entry = meta?.characters[index - 1];
  if (!entry) return false;
  const [x, y, sourceWidth, sourceHeight] = sourceRect(entry, view);
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale, drawHeight = sourceHeight * scale;
  // Whole-number enlargements stay crisp; reductions and odd ratios are filtered so outlines do not break up.
  ctx.imageSmoothingEnabled = !(scale >= 1 && Number.isInteger(scale));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(atlas, x, y, sourceWidth, sourceHeight, (width - drawWidth) / 2, height - drawHeight, drawWidth, drawHeight);
  return true;
}
