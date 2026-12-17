import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Captures the first-person poker room at desktop, laptop and phone sizes with a full table.
// Usage: node tools/capture-room.mjs [url] [output-folder-name]
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'art-previews', process.argv[3] || 'v17-low-table');
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(candidate => existsSync(candidate));
await mkdir(output, { recursive: true });

const views = [
  { name: 'room-desktop', width: 1440, height: 900, video: 14 },
  { name: 'room-laptop', width: 1280, height: 720 },
  { name: 'room-phone', width: 844, height: 390, mobile: true },
];
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const errors = [];

// Playwright's own video capture needs a separate ffmpeg download, so frames come from Chrome's
// DevTools screencast and are re-timed into a webm by the browser's MediaRecorder instead.
async function recordStage(page, seconds, file) {
  const frames = [];
  const session = await page.context().newCDPSession(page);
  const started = Date.now();
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    frames.push({ at: Date.now() - started, data });
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1280, maxHeight: 800, everyNthFrame: 1 });
  await page.waitForTimeout(seconds * 1000);
  await session.send('Page.stopScreencast');
  await session.detach();
  const encoder = await page.context().newPage();
  try {
    await encoder.setContent('<canvas></canvas>');
    // Frames go over in batches: one call with every frame can exceed the DevTools pipe's 100 MB buffer.
    await encoder.evaluate(() => { window.frameImages = []; });
    for (let start = 0; start < frames.length; start += 40) {
      await encoder.evaluate(async batch => {
        for (const frame of batch) {
          const image = new Image();
          image.src = `data:image/jpeg;base64,${frame.data}`;
          await image.decode();
          window.frameImages.push({ at: frame.at, image });
        }
      }, frames.slice(start, start + 40));
    }
    const dataUrl = await encoder.evaluate(async () => {
      const list = window.frameImages;
      const canvas = document.querySelector('canvas');
      canvas.width = list[0].image.naturalWidth;
      canvas.height = list[0].image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(list[0].image, 0, 0);
      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 8_000_000 });
      const parts = [];
      recorder.ondataavailable = event => parts.push(event.data);
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start();
      const origin = performance.now();
      for (const frame of list) {
        const wait = frame.at - (performance.now() - origin);
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        ctx.drawImage(frame.image, 0, 0);
      }
      await new Promise(resolve => setTimeout(resolve, 250));
      recorder.stop();
      await stopped;
      const reader = new FileReader();
      const done = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
      reader.readAsDataURL(new Blob(parts, { type: 'video/webm' }));
      return done;
    });
    await writeFile(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
    return frames.length;
  } finally {
    await encoder.close();
  }
}

async function captureView(view) {
  const context = await browser.newContext({
    viewport: { width: view.width, height: view.height },
    ...(view.mobile ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  try {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(`${view.name}: ${error.message}`));
    await page.goto(process.argv[2] || 'http://localhost:3100/');
    await page.waitForSelector('#connection.online');
    await page.getByTestId('practice').click();
    await page.waitForSelector('.room-stage[data-room-status="ready"]');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(output, `${view.name}-lobby.png`) });
    await page.getByTestId('fill-bots').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="player-count"]')?.textContent === '10/10');
    // Practice tables deal immediately; keep the game moving until all ten players hold cards.
    const deadline = Date.now() + 60_000;
    while (await page.locator('.hole-cards .playing-card').count() < 20) {
      if (Date.now() > deadline) throw new Error('The full table never dealt.');
      const start = page.locator('[data-action="start"]').first();
      const call = page.getByTestId('check-call');
      if (await start.isVisible().catch(() => false) && await start.isEnabled().catch(() => false)) await start.click({ timeout: 2000 }).catch(() => {});
      else if (await call.isVisible().catch(() => false) && await call.isEnabled().catch(() => false)) await call.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(output, `${view.name}-table.png`) });
    await page.locator('.room-stage').screenshot({ path: path.join(output, `${view.name}-stage.png`) });
    if (!view.mobile) await page.screenshot({ path: path.join(output, `${view.name}-full.png`), fullPage: true });
    if (view.video) {
      const frames = await recordStage(page, view.video, path.join(output, 'room-animation.webm'));
      console.log(`${view.name}: recorded ${frames} frames`);
    }
    await page.getByTestId('wardrobe').click();
    await page.waitForSelector('#wardrobe-dialog[open]');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(output, `${view.name}-wardrobe.png`) });
  } finally {
    await context.close();
  }
}

try {
  for (const view of views) {
    try {
      await captureView(view);
    } catch (error) {
      console.warn(`${view.name}: retrying after ${error.message.split('\n')[0]}`);
      await captureView(view);
    }
  }
} finally {
  await browser.close();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
console.log(`Saved room previews to ${output}`);
