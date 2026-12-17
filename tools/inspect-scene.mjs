import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'art-previews', 'v08-bright-calm-lights', 'analysis');
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(candidate => existsSync(candidate));
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(process.argv[2] || 'http://localhost:3100/');
  await page.waitForFunction(() => document.querySelector('#cafe-stage')?.dataset.status === 'ready');
  await page.evaluate(async () => {
    const { UnifiedScene } = await import('/unified-scene.mjs');
    const host = document.createElement('div');
    host.className = 'cafe-scene';
    host.style.cssText = 'position:fixed;left:-2000px;top:0;width:1280px;height:720px;display:block';
    host.innerHTML = `<div class="cafe-world"><img src="${document.querySelector('#cafe-stage img').getAttribute('src')}"><canvas></canvas></div><span data-loading-label></span>`;
    document.body.append(host);
    window.__inspect = new UnifiedScene(host, { paused: true });
  });
  await page.waitForFunction(() => window.__inspect?.ready === true);
  const images = await page.evaluate(async () => {
    const { samplePetPose } = await import('/pet-actors.mjs');
    const scene = window.__inspect;
    const snapshot = (rect, scale, mark) => {
      const canvas = document.createElement('canvas');
      canvas.width = rect[2] * scale; canvas.height = rect[3] * scale;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scene.canvas, rect[0], rect[1], rect[2], rect[3], 0, 0, canvas.width, canvas.height);
      if (mark) {
        ctx.fillStyle = 'rgba(255,0,80,0.85)';
        for (const [x, y] of mark) ctx.fillRect((x - rect[0]) * scale, (y - rect[1]) * scale, scale, scale);
      }
      return canvas.toDataURL('image/png');
    };
    const read = rect => scene.ctx.getImageData(...rect).data;
    const changes = (a, b, rect, threshold = 6) => {
      const result = [];
      for (let index = 0; index < a.length; index += 4) {
        if (Math.max(Math.abs(a[index] - b[index]), Math.abs(a[index + 1] - b[index + 1]), Math.abs(a[index + 2] - b[index + 2])) > threshold) {
          result.push([rect[0] + (index / 4) % rect[2], rect[1] + Math.floor(index / 4 / rect[2])]);
        }
      }
      return result;
    };
    const out = {};
    for (const id of ['labradoodle', 'shiba']) {
      const actor = scene.actors.find(item => item.id === id);
      let time = 0;
      while (true) {
        const pose = samplePetPose(id, time);
        if (pose.state === 'sleep' && pose.lift === Math.max(...[0, 1, 2].filter(value => value <= (id === 'labradoodle' ? 2 : 1)))) break;
        time += 1 / 8;
      }
      const { x, y, width, height } = actor.region;
      const rect = [x - 6, y - 6, width + 12, height + 12];
      scene.elapsed = time;
      actor.breathes = false; scene.draw(); const rest = read(rect);
      out[`${id}-rest`] = snapshot(rect, 3);
      actor.breathes = true; scene.draw(); const lifted = read(rect);
      out[`${id}-breath`] = snapshot(rect, 3, changes(rest, lifted, rect));
    }
    const ferrySpec = scene.config.ferry;
    scene.elapsed = (1100 - ferrySpec.minX) / ferrySpec.speed;
    scene.draw();
    out['ferry-rail'] = snapshot([1018, 270, 230, 100], 4);
    const skyline = [520, 130, 300, 190];
    scene.elapsed = 20;
    scene.draw();
    const before = read(skyline);
    out['lights-a'] = snapshot(skyline, 3);
    scene.elapsed = 20.5;
    scene.draw();
    out['lights-b'] = snapshot(skyline, 3, changes(before, read(skyline), skyline, 30));
    for (const [id, time, name] of [['shiba', 8.0, 'shiba-stand'], ['shiba', 8.25, 'shiba-shake'], ['yorkie', 4.5, 'yorkie-bark']]) {
      const { x, y, width, height } = scene.actors.find(item => item.id === id).region;
      scene.elapsed = time;
      scene.draw();
      out[name] = snapshot([x - 6, y - 6, width + 12, height + 12], 3);
    }
    return out;
  });
  for (const [name, data] of Object.entries(images)) {
    await writeFile(path.join(output, `${name}.png`), Buffer.from(data.split(',')[1], 'base64'));
  }
  console.log(JSON.stringify({ output, images: Object.keys(images) }, null, 2));
} finally {
  await browser.close();
}
