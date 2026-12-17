import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { CHARACTERS } from '../public/shared.mjs';

const source = new URL('../art-source/v16-close-table/', import.meta.url);
const dest = new URL('../public/assets/characters/', import.meta.url);
const sheets = {
  guests: ['bookseller', 'photographer', 'captain', 'barista'],
  regulars: ['nurse', 'musician', 'cardplayer', 'student'],
};
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(path => existsSync(path));
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  const sources = await Promise.all(Object.entries(sheets).map(async ([name, ids]) => ({
    ids, data: (await readFile(new URL(`${name}.png`, source))).toString('base64'),
  })));
  const { png, poses } = await page.evaluate(async sources => {
    const atlas = document.createElement('canvas');
    atlas.width = 8 * 208;
    atlas.height = 176;
    const ctx = atlas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    const poses = {};
    let cursor = 0;
    for (const { ids, data } of sources) {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const w = img.width / 2, h = img.height / 2;
      const tile = document.createElement('canvas');
      tile.width = w;
      tile.height = h;
      const reader = tile.getContext('2d', { willReadFrequently: true });
      for (const [i, id] of ids.entries()) {
        reader.clearRect(0, 0, w, h);
        reader.drawImage(img, -(i % 2) * w, -Math.floor(i / 2) * h);
        const pixels = reader.getImageData(0, 0, w, h).data;
        let left = w, top = h, right = 0, bottom = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (pixels[(y * w + x) * 4 + 3] < 160) continue;
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        const width = Math.round(176 * (right - left + 1) / (bottom - top + 1));
        if (width < 100 || width > 208) throw Error(`Check ${id} cutout: ${width}`);
        // Standardize the gaze to screen right before applying seat mirroring.
        ctx.save();
        ctx.translate(cursor, 0);
        if (id === 'captain') { ctx.translate(width, 0); ctx.scale(-1, 1); }
        ctx.drawImage(tile, left, top, right - left + 1, bottom - top + 1, 0, 0, width, 176);
        ctx.restore();
        poses[id] = [cursor, 0, width, 176];
        cursor += width + 1;
      }
    }
    const image = ctx.getImageData(0, 0, atlas.width, atlas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i + 3] = image.data[i + 3] >= 128 ? 255 : 0;
      for (let c = i; c < i + 3; c++) image.data[c] = Math.round(image.data[c] / 12) * 12;
    }
    ctx.putImageData(image, 0, 0);
    return { png: atlas.toDataURL().split(',')[1], poses };
  }, sources);
  if (CHARACTERS.some(({ id }) => !poses[id])) throw Error('Missing character in seated cast');
  await writeFile(new URL('seated.png', dest), Buffer.from(png, 'base64'));
  await writeFile(new URL('seated.json', dest), JSON.stringify(poses));
  console.log(poses);
} finally {
  await browser.close();
}
