import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, appendFile, open, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'art-previews', 'v08-bright-calm-lights');
const videoPath = path.join(output, 'scene-animation.webm');
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(candidate => existsSync(candidate));
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.argv[2] || 'http://localhost:3100/');
  await page.waitForFunction(() => document.querySelector('#cafe-stage')?.dataset.status === 'ready');
  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(output, 'scene-entry.png'), fullPage: true });
  await writeFile(videoPath, new Uint8Array());
  let writing = Promise.resolve();
  // Record one complete ferry crossing plus a few seconds, so the preview always shows entry, all panes and exit.
  const cycle = Number(await page.locator('#cafe-stage').getAttribute('data-ferry-cycle'));
  const recordSeconds = Math.ceil(cycle + 6);
  const milestones = [
    { at: Math.round(cycle * 0.12), name: 'scene-ferry-left.png' },
    { at: Math.round(cycle * 0.45), name: 'scene-desktop.png' },
    { at: Math.round(cycle * 0.78), name: 'scene-ferry-right.png' },
  ];
  await page.exposeFunction('saveSceneVideoChunk', (bytes, seconds) => {
    writing = writing.then(async () => {
      await appendFile(videoPath, Buffer.from(bytes));
      for (const milestone of milestones) {
        if (!milestone.saved && seconds >= milestone.at) {
          milestone.saved = true;
          await page.screenshot({ path: path.join(output, milestone.name), fullPage: true });
        }
      }
    });
    return writing;
  });
  const video = await page.evaluate(async recordSeconds => {
    const overlay = document.querySelector('#cafe-atmosphere');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const stage = document.querySelector('#cafe-stage');
    const motion = { minX: 1280, maxX: 0, wraps: 0, maxGlassImpacts: 0, maxSteamLift: 0 };
    let previousX = null;
    const paint = () => {
      ctx.drawImage(overlay, 0, 0, canvas.width, canvas.height);
      const x = Number(stage.dataset.ferryX);
      if (previousX !== null && x < previousX) motion.wraps++;
      previousX = x;
      motion.minX = Math.min(motion.minX, x);
      motion.maxX = Math.max(motion.maxX, x);
      motion.maxGlassImpacts = Math.max(motion.maxGlassImpacts, Number(stage.dataset.glassImpacts));
      motion.maxSteamLift = Math.max(motion.maxSteamLift, Number(stage.dataset.steamLift));
    };
    paint();
    const stream = canvas.captureStream(12);
    const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('This browser does not support WebM recording.');
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000 });
    let bytes = 0;
    let transfer = Promise.resolve();
    const recordingStart = performance.now();
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      bytes += event.data.size;
      const seconds = (performance.now() - recordingStart) / 1000;
      transfer = transfer.then(async () =>
        window.saveSceneVideoChunk(Array.from(new Uint8Array(await event.data.arrayBuffer())), seconds));
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = event => reject(new Error(event.error?.message || 'Recording failed.'));
    });
    const timer = setInterval(paint, 1000 / 12);
    try {
      recorder.start(1000);
      await new Promise(resolve => setTimeout(resolve, recordSeconds * 1000));
      recorder.stop();
      await stopped;
      await transfer;
    } finally {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
    }
    return { width: canvas.width, height: canvas.height, seconds: recordSeconds, mimeType, bytes, motion };
  }, recordSeconds);
  await writing;
  const file = await stat(videoPath);
  const handle = await open(videoPath, 'r');
  const header = Buffer.alloc(4);
  try { await handle.read(header, 0, 4, 0); } finally { await handle.close(); }
  if (file.size !== video.bytes || header.readUInt32BE(0) !== 0x1a45dfa3
    || video.motion.wraps < 1 || video.motion.maxX < 1248 || video.motion.minX > 200) {
    throw new Error('The exported scene video is invalid.');
  }
  const validator = await browser.newPage();
  try {
    await validator.goto(pathToFileURL(videoPath).href, { waitUntil: 'domcontentloaded' });
    await validator.waitForFunction(() => {
      const video = document.querySelector('video');
      return video && (video.readyState >= 2 || video.error);
    }, null, { timeout: 5000 });
    const decoded = await validator.evaluate(() => {
      const video = document.querySelector('video');
      if (video.error) throw new Error(video.error.message);
      return { width: video.videoWidth, height: video.videoHeight };
    });
    if (decoded.width !== 1280 || decoded.height !== 720) throw new Error('Unexpected exported video dimensions.');
  } finally { await validator.close(); }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(output, 'scene-desktop-16x10.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(output, 'scene-mobile.png'), fullPage: true });
  console.log(JSON.stringify({ output, video: { file: videoPath, ...video }, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
