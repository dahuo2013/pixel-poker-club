import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

async function prepareProofScene(page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('scene-motion').click();
  await page.evaluate(async () => {
    const { UnifiedScene } = await import('/unified-scene.mjs');
    const root = document.createElement('div');
    root.id = 'ambience-proof';
    root.className = 'cafe-scene';
    root.style.cssText = 'position:fixed;left:-2000px;top:0;width:1280px;height:720px;display:block';
    root.innerHTML = '<div class="cafe-world"><img src="/assets/v06/scene-base.png"><canvas></canvas></div><span data-loading-label></span>';
    document.body.append(root);
    window.__ambienceProof = new UnifiedScene(root, { paused: true });
  });
  await page.waitForFunction(() => window.__ambienceProof?.ready === true);
}

async function disposeProofScene(page) {
  await page.evaluate(() => {
    window.__ambienceProof?.destroy();
    document.querySelector('#ambience-proof')?.remove();
    delete window.__ambienceProof;
  });
}

test('the actual ferry is visible in all three panes and only wraps after a fully hidden exit', async ({ page }, testInfo) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(() => {
      const scene = window.__ambienceProof;
      const spec = scene.config.ferry;
      const original = scene.ferry;
      const empty = document.createElement('canvas');
      empty.width = empty.height = 1;
      const visibleAt = time => {
        scene.elapsed = time;
        scene.ferry = original;
        scene.draw();
        const x = scene.ferryPose.x, y = scene.ferryPose.y;
        const withBoat = scene.ctx.getImageData(x, y, spec.region.width, spec.region.height).data;
        scene.ferry = empty;
        scene.draw();
        const without = scene.ctx.getImageData(x, y, spec.region.width, spec.region.height).data;
        let pixels = 0, firstX = 1280, lastX = 0;
        for (let index = 0; index < withBoat.length; index += 4) {
          if (Math.max(...[0, 1, 2].map(channel => Math.abs(withBoat[index + channel] - without[index + channel]))) > 8) {
            pixels++;
            const wx = x + index / 4 % spec.region.width;
            firstX = Math.min(firstX, wx); lastX = Math.max(lastX, wx);
          }
        }
        scene.ferry = original;
        return { pixels, firstX, lastX, x };
      };
      const routeImages = [];
      const panes = scene.config.windows.map(([x, , width]) => {
        const time = (x + width / 2 - spec.region.width / 2 - spec.minX) / spec.speed;
        const visibility = visibleAt(time);
        scene.draw();
        const image = document.createElement('canvas');
        const glass = scene.config.glass.region;
        image.width = glass.width; image.height = glass.height;
        image.getContext('2d').drawImage(scene.canvas, glass.x, glass.y, glass.width, glass.height,
          0, 0, glass.width, glass.height);
        routeImages.push(image.toDataURL('image/png'));
        return visibility;
      });
      const start = visibleAt(0);
      const cycle = (spec.maxX - spec.minX) / spec.speed;
      const exit = visibleAt(cycle - 0.02);
      let firstSeen = null;
      for (let time = 0.5; time < 8; time += 0.5) {
        const visibility = visibleAt(time);
        if (visibility.pixels > 10) { firstSeen = visibility; break; }
      }
      return { panes, start, exit, firstSeen, cycle, routeImages };
    });
    console.log('Ferry visibility proof:', JSON.stringify({ ...report, routeImages: undefined }));
    expect(report.start.pixels).toBe(0);
    expect(report.exit.pixels).toBe(0);
    expect(report.panes).toHaveLength(3);
    for (const pane of report.panes) expect(pane.pixels).toBeGreaterThan(100);
    expect(report.firstSeen.firstX).toBeLessThan(371);
    expect(report.cycle).toBeGreaterThan(110);
    expect(report.cycle).toBeLessThan(130);
    for (let index = 0; index < 3; index++) {
      const name = ['left', 'middle', 'right'][index];
      await writeFile(testInfo.outputPath(`15-ferry-${name}-pane.png`), Buffer.from(report.routeImages[index].split(',')[1], 'base64'));
    }
  } finally { await disposeProofScene(page); }
});

test('glass remains open over the whole bay but closed over furniture and overlapping occluders', async ({ page }) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(() => {
      const scene = window.__ambienceProof;
      const region = scene.config.glass.region;
      const canvas = document.createElement('canvas');
      canvas.width = region.width; canvas.height = region.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(scene.glassMask, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const alpha = ([x, y]) => data[((y - region.y) * region.width + x - region.x) * 4 + 3];
      return {
        openWater: [[400, 308], [800, 308], [1100, 308]].map(alpha),
        indoor: [[318, 267], [394, 345], [380, 68], [915, 350], [510, 250], [1010, 250],
          [1100, 323], [1060, 324], [1151, 330], [1225, 310], [700, 369]].map(alpha),
        impactSites: scene.config.glass.impacts.map(alpha),
      };
    });
    expect(report.openWater).toEqual([255, 255, 255]);
    expect(report.indoor.every(alpha => alpha === 0)).toBe(true);
    expect(report.impactSites.length).toBeGreaterThan(50);
    expect(report.impactSites.every(alpha => alpha === 255)).toBe(true);
  } finally { await disposeProofScene(page); }
});

test('moonlight, glass impacts and rising steam make substantial visible pixel changes', async ({ page }, testInfo) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(() => {
      const scene = window.__ambienceProof;
      const difference = (method, rectangle, time, threshold) => {
        scene.elapsed = time;
        scene.draw();
        const first = scene.ctx.getImageData(...rectangle).data;
        const original = scene[method];
        scene[method] = () => {};
        scene.draw();
        const second = scene.ctx.getImageData(...rectangle).data;
        scene[method] = original;
        let pixels = 0, firstY = 720;
        for (let index = 0; index < first.length; index += 4) {
          if (Math.max(...[0, 1, 2].map(channel => Math.abs(first[index + channel] - second[index + channel]))) > threshold) {
            pixels++;
            firstY = Math.min(firstY, rectangle[1] + Math.floor(index / 4 / rectangle[2]));
          }
        }
        return { pixels, firstY };
      };
      const sky = difference('drawMoonlight', [790, 18, 200, 138], 4, 8);
      const water = difference('drawMoonlight', [820, 244, 142, 90], 4, 10);
      const glass = difference('drawGlassDrops', [311, 17, 937, 353], 2, 12);
      const steam = difference('drawPaintedSteam', [665, 324, 58, 96], 3, 5);
      scene.elapsed = 4;
      scene.draw();
      return { sky, water, glass, steam, screenshot: scene.canvas.toDataURL('image/png') };
    });
    console.log('Ambient pixel proof:', JSON.stringify({ ...report, screenshot: undefined }));
    expect(report.sky.pixels).toBeGreaterThan(300);
    expect(report.water.pixels).toBeGreaterThan(400);
    expect(report.glass.pixels).toBeGreaterThan(500);
    expect(report.steam.pixels).toBeGreaterThan(40);
    expect(report.steam.firstY).toBeLessThan(346);
    await writeFile(testInfo.outputPath('16-visible-glass-moon-steam.png'), Buffer.from(report.screenshot.split(',')[1], 'base64'));
  } finally { await disposeProofScene(page); }
});

test('the ferry hull and its reflection never draw over the balcony rail, post, sill or mullions', async ({ page }) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(() => {
      const scene = window.__ambienceProof;
      const spec = scene.config.ferry;
      const glass = scene.config.glass.region;
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = glass.width; maskCanvas.height = glass.height;
      maskCanvas.getContext('2d').drawImage(scene.glassMask, 0, 0);
      const mask = maskCanvas.getContext('2d').getImageData(0, 0, glass.width, glass.height).data;
      const original = scene.ferry;
      const empty = document.createElement('canvas');
      empty.width = empty.height = 1;
      let checked = 0, drawn = 0, onFrame = 0, onRail = 0, belowRail = 0;
      for (let time = 0; time < (spec.maxX - spec.minX) / spec.speed; time += 0.5) {
        scene.elapsed = time;
        scene.ferry = original; scene.draw();
        const pose = scene.ferryPose;
        const rect = [pose.x, pose.y, spec.region.width, spec.region.height];
        const withBoat = scene.ctx.getImageData(...rect).data;
        scene.ferry = empty; scene.draw();
        const without = scene.ctx.getImageData(...rect).data;
        for (let index = 0; index < withBoat.length; index += 4) {
          const x = rect[0] + (index / 4) % rect[2], y = rect[1] + Math.floor(index / 4 / rect[2]);
          if (Math.max(...[0, 1, 2].map(channel => Math.abs(withBoat[index + channel] - without[index + channel]))) <= 4) continue;
          drawn++;
          const inside = x >= glass.x && y >= glass.y && x < glass.x + glass.width && y < glass.y + glass.height;
          if (!inside || mask[((y - glass.y) * glass.width + x - glass.x) * 4 + 3] < 255) onFrame++;
          if (x >= 1022 && x < 1200 && y >= 321 && y <= 326) onRail++;
          if (x >= 1022 && x < 1140 && y > 327 && y < 336) belowRail++;
        }
        checked++;
      }
      scene.ferry = original;
      return { checked, drawn, onFrame, onRail, belowRail };
    });
    console.log('Ferry occlusion proof:', JSON.stringify(report));
    expect(report.checked).toBeGreaterThan(100);
    expect(report.drawn).toBeGreaterThan(10000);
    expect(report.onFrame).toBe(0);
    expect(report.onRail).toBe(0);
    expect(report.belowRail).toBeGreaterThan(0);
  } finally { await disposeProofScene(page); }
});

test('breathing lifts only matted animal pixels; the rug, perches and sofa never move', async ({ page }, testInfo) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(async () => {
      const { samplePetPose } = await import('/pet-actors.mjs');
      const scene = window.__ambienceProof;
      const results = {};
      for (const actor of scene.actors) {
        const maximum = actor.id === 'labradoodle' ? 2 : 1;
        let time = 0;
        while (!(samplePetPose(actor.id, time).state === 'sleep' && samplePetPose(actor.id, time).lift === maximum)) time += 1 / 8;
        const { x, y, width, height } = actor.region;
        const matte = document.createElement('canvas');
        matte.width = width; matte.height = height;
        matte.getContext('2d').drawImage(actor.image, 0, 0, width, height, 0, 0, width, height);
        const alpha = matte.getContext('2d').getImageData(0, 0, width, height).data;
        const animal = (px, py) => px >= 0 && py >= 0 && px < width && py < height && alpha[(py * width + px) * 4 + 3] > 0;
        const rect = [x - 8, y - 8, width + 16, height + 16];
        scene.elapsed = time;
        actor.breathes = false; scene.draw();
        const rest = scene.ctx.getImageData(...rect).data;
        actor.breathes = true; scene.draw();
        const breathing = scene.ctx.getImageData(...rect).data;
        let changed = 0, outside = 0;
        for (let index = 0; index < rest.length; index += 4) {
          if (Math.max(...[0, 1, 2].map(channel => Math.abs(rest[index + channel] - breathing[index + channel]))) === 0) continue;
          changed++;
          const px = rect[0] + (index / 4) % rect[2] - x, py = rect[1] + Math.floor(index / 4 / rect[2]) - y;
          let allowed = false;
          for (let lift = 0; lift <= maximum && !allowed; lift++) allowed = animal(px, py + lift);
          if (!allowed) outside++;
        }
        results[actor.id] = { changed, outside, coverage: actor.coverage };
      }
      return results;
    });
    console.log('Breathing matte proof:', JSON.stringify(report));
    for (const [id, result] of Object.entries(report)) {
      expect(result.changed, `${id} should visibly breathe`).toBeGreaterThan(30);
      expect(result.outside, `${id} must not move any background pixels`).toBe(0);
    }
  } finally { await disposeProofScene(page); }
});

test('city windows flicker as whole lit shapes, not isolated sample pixels', async ({ page }) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(async () => {
      const scene = window.__ambienceProof;
      const blobs = await (await fetch(`/assets/v06/${scene.config.lights.file}`)).json();
      const sample = time => {
        scene.elapsed = time;
        scene.draw();
        return scene.ctx.getImageData(0, 0, 1280, 720).data;
      };
      const first = sample(20), second = sample(20.5);
      let windows = 0, flickering = 0, coherent = 0, pixelsChanged = 0;
      for (const blob of blobs) {
        if (blob.k !== 'w' || blob.p.length < 4) continue;
        windows++;
        let brighter = 0, darker = 0;
        for (let index = 0; index < blob.p.length; index += 2) {
          const offset = (blob.p[index + 1] * 1280 + blob.p[index]) * 4;
          const delta = second[offset] + second[offset + 1] - first[offset] - first[offset + 1];
          if (delta > 8) brighter++;
          if (delta < -8) darker++;
        }
        const pixels = blob.p.length / 2;
        if (brighter + darker >= pixels * 0.5) {
          flickering++;
          pixelsChanged += brighter + darker;
          if (Math.max(brighter, darker) >= pixels * 0.8) coherent++;
        }
      }
      return { windows, flickering, coherent, pixelsChanged };
    });
    console.log('Window flicker proof:', JSON.stringify(report));
    expect(report.flickering).toBeGreaterThan(report.windows * 0.25);
    expect(report.coherent).toBeGreaterThan(report.flickering * 0.85);
    expect(report.pixelsChanged).toBeGreaterThan(400);
  } finally { await disposeProofScene(page); }
});
test('city lights render brighter than the painting and glow only through open glass', async ({ page }, testInfo) => {
  await prepareProofScene(page);
  try {
    const report = await page.evaluate(async () => {
      const scene = window.__ambienceProof;
      const blobs = await (await fetch(`/assets/v06/${scene.config.lights.file}`)).json();
      const reader = document.createElement('canvas');
      reader.width = 1280; reader.height = 720;
      const readerContext = reader.getContext('2d', { willReadFrequently: true });
      readerContext.drawImage(scene.base, 0, 0);
      const painted = readerContext.getImageData(0, 0, 1280, 720).data;
      const glass = scene.config.glass.region;
      readerContext.clearRect(0, 0, 1280, 720);
      readerContext.drawImage(scene.glassMask, glass.x, glass.y);
      const mask = readerContext.getImageData(0, 0, 1280, 720).data;
      const luma = (data, offset) => data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722;
      const offsets = [];
      for (const blob of blobs) {
        if (blob.k !== 'w') continue;
        for (let index = 0; index < blob.p.length; index += 2) offsets.push((blob.p[index + 1] * 1280 + blob.p[index]) * 4);
      }
      const paintedLuma = offsets.reduce((sum, offset) => sum + luma(painted, offset), 0) / offsets.length;
      let renderedLuma = 0;
      for (let step = 0; step < 24; step++) {
        scene.elapsed = 30 + step / 12;
        scene.draw();
        const frame = scene.ctx.getImageData(0, 0, 1280, 720).data;
        renderedLuma += offsets.reduce((sum, offset) => sum + luma(frame, offset), 0) / offsets.length / 24;
      }
      scene.elapsed = 30;
      scene.draw();
      const withGlow = scene.ctx.getImageData(0, 0, 1280, 720).data;
      const drawLightHalo = scene.drawLightHalo;
      scene.drawLightHalo = () => {};
      scene.draw();
      const withoutGlow = scene.ctx.getImageData(0, 0, 1280, 720).data;
      scene.drawLightHalo = drawLightHalo;
      let glowPixels = 0, glowOnFrame = 0, darker = 0, redGlow = 0;
      for (let offset = 0; offset < withGlow.length; offset += 4) {
        const delta = luma(withGlow, offset) - luma(withoutGlow, offset);
        if (Math.abs(delta) <= 2) continue;
        glowPixels++;
        if (delta < 0) darker++;
        if (mask[offset + 3] < 255) glowOnFrame++;
        if (withGlow[offset] - withoutGlow[offset] > 40 && withGlow[offset + 1] - withoutGlow[offset + 1] < 15) redGlow++;
      }
      scene.draw();
      const skyline = document.createElement('canvas');
      skyline.width = 900; skyline.height = 570;
      const skylineContext = skyline.getContext('2d');
      skylineContext.imageSmoothingEnabled = false;
      skylineContext.drawImage(scene.canvas, 520, 130, 300, 190, 0, 0, 900, 570);
      return { paintedLuma, renderedLuma, gain: renderedLuma / paintedLuma, glowPixels, glowOnFrame, darker, redGlow,
        screenshot: skyline.toDataURL('image/png') };
    });
    console.log('Brightness proof:', JSON.stringify({ ...report, screenshot: undefined }));
    expect(report.gain).toBeGreaterThan(1.25);
    expect(report.glowPixels).toBeGreaterThan(3000);
    expect(report.glowOnFrame).toBe(0);
    expect(report.darker).toBe(0);
    await writeFile(testInfo.outputPath('17-brighter-skyline-x3.png'), Buffer.from(report.screenshot.split(',')[1], 'base64'));
  } finally { await disposeProofScene(page); }
});