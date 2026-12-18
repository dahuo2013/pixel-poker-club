import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

test('the shared background arrives intact when a client reads slowly', async ({ baseURL }) => {
  const path = '/assets/v06/scene-base.png';
  const original = await readFile(new URL(`../public${path}`, import.meta.url));
  const response = await new Promise((resolve, reject) => {
    get(new URL(path, baseURL), resolve).on('error', reject);
  });
  expect(response.statusCode).toBe(200);
  // Leave chunks queued in the server's socket before consuming the response.
  await delay(250);
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  expect(Buffer.concat(chunks).equals(original)).toBe(true);
});

async function waitForCafe(page) {
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('#connection')).toHaveClass(/online/);
}

async function sampleEffects(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('#cafe-atmosphere');
    const ctx = canvas.getContext('2d');
    const ratio = canvas.width / 1280;
    const regions = {
      rain: [620, 65, 160, 140],
      steam: [674, 348, 38, 70],
      ginger: [248, 224, 142, 64],
      longhair: [328, 305, 140, 80],
      shiba: [762, 436, 222, 211],
      labradoodle: [972, 502, 286, 162],
      yorkie: [1022, 301, 207, 145],
      city: [522, 140, 470, 103],
      ferry: [740, 240, 260, 100],
      interior: [30, 350, 130, 100],
    };
    const result = {};
    for (const [name, [x, y, width, height]] of Object.entries(regions)) {
      const { data } = ctx.getImageData(Math.round(x * ratio), Math.round(y * ratio),
        Math.round(width * ratio), Math.round(height * ratio));
      let hash = 2166136261;
      let painted = 0;
      for (let index = 0; index < data.length; index += 4) {
        hash = Math.imul(hash ^ data[index], 16777619);
        hash = Math.imul(hash ^ data[index + 1], 16777619);
        hash = Math.imul(hash ^ data[index + 2], 16777619);
        hash = Math.imul(hash ^ data[index + 3], 16777619);
        if (data[index + 3]) painted++;
      }
      result[name] = { hash: hash >>> 0, painted };
    }
    return result;
  });
}

test('the café renders five pets, rain and coffee without raining indoors', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await waitForCafe(page);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'playing');
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-pet-count', '5');
  expect(Number(await page.locator('#cafe-stage').getAttribute('data-pet-texture-bytes'))).toBeLessThan(2 * 1024 * 1024);
  expect(Number(await page.locator('#cafe-stage').getAttribute('data-scene-texture-bytes'))).toBeLessThan(4 * 1024 * 1024);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: testInfo.outputPath('07-cafe-entrance.png'), fullPage: true });
  const first = await sampleEffects(page);
  for (const region of ['rain', 'steam', 'ginger', 'labradoodle']) {
    expect(first[region].painted, `${region} should be visible`).toBeGreaterThan(10);
    await expect.poll(async () => (await sampleEffects(page))[region].hash,
      { message: `${region} should animate during its cycle`, timeout: 5000, intervals: [150, 250] })
      .not.toBe(first[region].hash);
  }
  const second = await sampleEffects(page);
  for (const region of ['ginger', 'longhair', 'shiba', 'labradoodle', 'yorkie']) {
    expect(first[region].painted, `${region} should be visible`).toBeGreaterThan(10);
  }
  expect(first.interior.painted).toBeGreaterThan(0);
  expect(second.interior.hash).toBe(first.interior.hash);
  await page.getByTestId('scene-motion').click();
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'paused');
  const paused = await sampleEffects(page);
  await page.waitForTimeout(400);
  expect(await sampleEffects(page)).toEqual(paused);
  await page.getByTestId('scene-view').click();
  await expect(page.locator('body')).toHaveClass(/scene-only/);
  await expect(page.getByTestId('practice')).not.toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('08-cafe-immersive.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('practice')).toBeVisible();
  await page.getByTestId('scene-motion').click();
  await page.getByTestId('practice').click();
  await expect(page.getByTestId('player-count')).toHaveText('5/10');
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'hidden');
  const frame = await page.locator('#cafe-stage').getAttribute('data-frame');
  await page.waitForTimeout(400);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-frame', frame);
  expect(errors).toEqual([]);
});

test('Seattle window lights change independently and the ferry visibly travels across the bay', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await waitForCafe(page);
  const stage = page.locator('#cafe-stage');
  expect(Number(await stage.getAttribute('data-city-light-count'))).toBeGreaterThan(30);
  const firstX = Number(await stage.getAttribute('data-ferry-x'));
  const readLights = () => page.evaluate(async () => {
    const blobs = await (await fetch('/assets/v06/city-lights.json')).json();
    const ctx = document.querySelector('#cafe-atmosphere').getContext('2d');
    const ratio = ctx.canvas.width / 1280;
    return blobs.filter(blob => blob.k === 'w').map(blob =>
      [...ctx.getImageData(Math.round(blob.p[0] * ratio), Math.round(blob.p[1] * ratio), 1, 1).data]);
  });
  const firstLights = await readLights();
  const before = await sampleEffects(page);
  await page.waitForTimeout(1700);
  const secondLights = await readLights();
  const after = await sampleEffects(page);
  const changed = firstLights.filter((color, index) =>
    color.some((channel, component) => Math.abs(channel - secondLights[index][component]) > 12)).length;
  expect(changed).toBeGreaterThan(20);
  expect(Number(await stage.getAttribute('data-ferry-x'))).toBeGreaterThan(firstX + 6);
  expect(after.ferry.hash).not.toBe(before.ferry.hash);
  await page.screenshot({ path: testInfo.outputPath('12-city-and-ferry.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(stage).toHaveAttribute('data-framing', 'contain');
  await page.screenshot({ path: testInfo.outputPath('13-full-scene-framing.png'), fullPage: true });
});

test('the Yorkie barks and the Shiba stands, shakes and lies down using real sprites', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await waitForCafe(page);
  const stage = page.locator('#cafe-stage');
  await expect(stage).toHaveAttribute('data-pet-shiba', 'sleep');
  await expect(stage).toHaveAttribute('data-pet-yorkie', 'sleep');
  const before = await sampleEffects(page);
  await expect(stage).toHaveAttribute('data-pet-yorkie', 'bark', { timeout: 9000 });
  await page.screenshot({ path: testInfo.outputPath('10-yorkie-bark.png'), fullPage: true });
  const barking = await sampleEffects(page);
  expect(barking.yorkie.hash).not.toBe(before.yorkie.hash);
  await expect(stage).toHaveAttribute('data-pet-shiba', 'shake', { timeout: 8000 });
  await page.screenshot({ path: testInfo.outputPath('11-shiba-shake.png'), fullPage: true });
  const shaking = await sampleEffects(page);
  expect(shaking.shiba.hash).not.toBe(before.shiba.hash);
  await expect(stage).toHaveAttribute('data-pet-shiba', 'sleep');
  await expect(stage).toHaveAttribute('data-pet-yorkie', 'sleep');
});

test('the opening paints one complete master and loads no legacy visual textures', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await waitForCafe(page);
  const stage = page.locator('#cafe-stage');
  await expect(stage).toHaveAttribute('data-art-version', 'v06-polish');
  await expect(stage).toHaveAttribute('data-art-source', 'single-complete-painting');
  const assets = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => new URL(entry.name).pathname).filter(name => name.startsWith('/assets/')));
  expect(assets.length).toBeGreaterThan(6);
  expect(assets.every(name => name.startsWith('/assets/v06/') || name.startsWith('/assets/characters/'))).toBe(true);
  const complete = await page.locator('#cafe-atmosphere').evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
    return true;
  });
  expect(complete).toBe(true);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('14-unified-master-render.png'), fullPage: true });
});

test('the café entrance frames the art on mobile and keeps room entry usable', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitForCafe(page);
  await page.waitForTimeout(1600);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('09-cafe-mobile.png'), fullPage: true });
  await page.getByTestId('open-join').click();
  await expect(page.locator('#room-code')).toBeVisible();
  await page.locator('#room-code').fill('COFFEE');
  await page.getByTestId('open-join').click();
  await expect(page.locator('#room-code')).not.toBeVisible();
  await page.getByTestId('create-room').click();
  await expect(page.locator('.rotate-phone')).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId('player-count')).toHaveText('1/10');
  await expect(page.getByTestId('room-code')).toHaveText(/^[A-Z0-9]{6}$/);
});

test('reduced-motion users get a still scene and can explicitly enable effects', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitForCafe(page);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'paused');
  await expect(page.getByTestId('scene-motion')).toContainText('播放动效');
  const before = await page.locator('#cafe-stage').getAttribute('data-frame');
  await page.waitForTimeout(350);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-frame', before);
  await page.getByTestId('scene-motion').click();
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'playing');
  await expect.poll(async () => Number(await page.locator('#cafe-stage').getAttribute('data-frame')))
    .toBeGreaterThan(Number(before) + 2);
});
