import { CityLightLayer, extractLightBlobs } from './city-lights.mjs';
import { sampleGlassDrop } from './unified-scene.mjs';
import {
  ROOM_WIDTH, ROOM_HEIGHT, ROOM_WINDOWS, ROOM_LAMP, ROOM_WATERLINE, tableClipPath,
} from './room-layout.mjs';

const BASE_URL = '/assets/room/room-base.png';

function createBuffer(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function randomSequence(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

// Lights a seated sprite the way the room is lit: warm lamp light on the side facing the table,
// the far side in shadow, and the waist falling into the table's shade. Bands follow whole sprite
// pixels so the shading stays pixel art instead of a smooth airbrushed gradient.
export function shadeSeatedFigure(canvas, side, pixel = 3) {
  const ctx = canvas.getContext('2d');
  const rows = Math.ceil(canvas.height / pixel), columns = Math.ceil(canvas.width / pixel);
  const facing = side === 'left' ? 1 : side === 'right' ? -1 : 0;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let column = 0; column < columns; column++) {
    const across = column / (columns - 1);
    const toward = facing > 0 ? across : 1 - across;
    const warm = facing === 0 ? 0.08 : Math.max(0, toward - 0.4) / 0.6 * 0.22;
    const cool = facing === 0 ? 0 : Math.max(0, 0.32 - toward) / 0.32 * 0.24;
    if (warm > 0) { ctx.fillStyle = `rgba(255, 186, 104, ${warm.toFixed(3)})`; ctx.fillRect(column * pixel, 0, pixel, canvas.height); }
    if (cool > 0) { ctx.fillStyle = `rgba(12, 14, 30, ${cool.toFixed(3)})`; ctx.fillRect(column * pixel, 0, pixel, canvas.height); }
  }
  for (let row = 0; row < rows; row++) {
    const shade = Math.max(0, (row / (rows - 1) - 0.55) / 0.45);
    if (shade > 0) { ctx.fillStyle = `rgba(16, 9, 7, ${(shade * 0.6).toFixed(3)})`; ctx.fillRect(0, row * pixel, canvas.width, pixel); }
  }
  ctx.restore();
}

// Animated backdrop of the poker room: the painted room, rain and city lights in the window,
// and a table-front layer that hides the lower bodies of players seated behind the rail.
export class RoomScene {
  constructor({ paused = null } = {}) {
    this.backdrop = new Image();
    this.backdrop.className = 'room-backdrop';
    this.backdrop.alt = '';
    this.backdrop.decoding = 'async';
    this.backdrop.draggable = false;
    this.backdrop.src = BASE_URL;
    this.canvas = createBuffer(1, 1);
    this.canvas.className = 'room-fx';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.testid = 'room-fx';
    this.ctx = this.canvas.getContext('2d');
    this.occluder = new Image();
    this.occluder.className = 'room-occluder';
    this.occluder.alt = '';
    this.occluder.draggable = false;
    this.occluder.src = BASE_URL;
    this.occluder.style.clipPath = tableClipPath();
    this.manualPause = paused;
    this.media = matchMedia('(prefers-reduced-motion: reduce)');
    this.active = false;
    this.ready = false;
    this.elapsed = 0;
    this.frame = 0;
    this.raf = null;
    this.host = null;
    this.rainStats = { impacts: 0, beads: 0 };
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.onVisibility = () => this.sync();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.media.addEventListener('change', this.onVisibility);
    this.loading = this.load().catch(error => {
      console.error('Room scene could not load:', error);
      this.failed = true;
      if (this.host) this.host.dataset.roomStatus = 'error';
    });
  }

  get paused() { return this.manualPause ?? this.media.matches; }

  setPaused(value) {
    if (this.manualPause === value) return;
    this.manualPause = value;
    this.sync();
  }

  async load() {
    await this.backdrop.decode();
    const reader = createBuffer(ROOM_WIDTH, ROOM_HEIGHT);
    const readerContext = reader.getContext('2d', { willReadFrequently: true });
    readerContext.drawImage(this.backdrop, 0, 0, ROOM_WIDTH, ROOM_HEIGHT);
    const pixels = readerContext.getImageData(0, 0, ROOM_WIDTH, ROOM_HEIGHT).data;
    reader.width = reader.height = 0;
    const [lampX, lampY, lampWidth, lampHeight] = ROOM_LAMP;
    // Glass is open where a window pane shows the city: not the lamp, not dark warm mullions.
    const open = new Uint8Array(ROOM_WIDTH * ROOM_HEIGHT);
    let left = ROOM_WIDTH, top = ROOM_HEIGHT, right = 0, bottom = 0;
    for (const [x0, y0, width, height] of ROOM_WINDOWS) {
      for (let y = y0; y < y0 + height; y++) {
        for (let x = x0; x < x0 + width; x++) {
          if (x >= lampX && x < lampX + lampWidth && y >= lampY && y < lampY + lampHeight) continue;
          const offset = (y * ROOM_WIDTH + x) * 4;
          const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
          const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
          if (r > b + 4 && luma < 60) continue;
          open[y * ROOM_WIDTH + x] = 1;
          left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
    }
    const isOpen = (x, y) => x >= 0 && y >= 0 && x < ROOM_WIDTH && y < ROOM_HEIGHT && open[y * ROOM_WIDTH + x] === 1;
    this.glass = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    const mask = createBuffer(this.glass.width, this.glass.height);
    const maskContext = mask.getContext('2d');
    const maskImage = maskContext.createImageData(this.glass.width, this.glass.height);
    for (let y = 0; y < this.glass.height; y++) {
      for (let x = 0; x < this.glass.width; x++) {
        if (isOpen(this.glass.x + x, this.glass.y + y)) maskImage.data[(y * this.glass.width + x) * 4 + 3] = 255;
      }
    }
    maskContext.putImageData(maskImage, 0, 0);
    this.glassMask = mask;
    const blobs = extractLightBlobs(pixels, ROOM_WIDTH, this.glass, isOpen, ROOM_WATERLINE);
    this.lights = new CityLightLayer({ blobs, base: this.backdrop, isOpen, sceneWidth: ROOM_WIDTH, sceneHeight: ROOM_HEIGHT });
    this.exterior = createBuffer(this.glass.width, this.glass.height);
    this.exteriorContext = this.exterior.getContext('2d');
    const random = randomSequence(53017);
    this.rain = Array.from({ length: 120 }, () => ({
      x: this.glass.x + random() * this.glass.width, y: random() * 360,
      speed: 130 + random() * 150, length: 5 + Math.floor(random() * 10), alpha: 0.17 + random() * 0.19,
    }));
    this.drops = [];
    for (let attempt = 0; this.drops.length < 44 && attempt < 5000; attempt++) {
      const x = Math.round(this.glass.x + 4 + random() * (this.glass.width - 8));
      const y = Math.round(this.glass.y + 6 + random() * (this.glass.height - 40));
      if (!isOpen(x, y)) continue;
      const period = 5.4 + random() * 3;
      this.drops.push({ x, y, period, offset: this.drops.length * 0.47 % period, phase: random() * Math.PI * 2, speed: 6 + random() * 10, pose: {} });
    }
    this.blobCount = blobs.length;
    this.beaconCount = blobs.filter(blob => blob.k === 'b').length;
    this.bytes = this.lights.bytes + (this.glass.width * this.glass.height * 4) * 2;
    this.ready = true;
    if (this.host) this.describe();
    this.resize();
    this.sync();
  }

  describe() {
    Object.assign(this.host.dataset, {
      roomStatus: 'ready',
      roomLights: String(this.blobCount),
      roomBeacons: String(this.beaconCount),
      roomScratchBytes: String(this.bytes),
    });
  }

  // Re-attaches the persistent backdrop to a freshly rendered table scene without reloading images.
  mount(host, { occlude }) {
    if (this.host !== host) {
      if (this.host) this.resizeObserver.unobserve(this.host);
      this.host = host;
      this.resizeObserver.observe(host);
    }
    host.prepend(this.backdrop, this.canvas);
    const figures = host.querySelector('.room-figures');
    if (occlude && figures) figures.after(this.occluder);
    else this.occluder.remove();
    if (this.ready) this.describe();
    else if (this.failed) host.dataset.roomStatus = 'error';
    else host.dataset.roomStatus = 'loading';
    host.dataset.roomMotion = this.motionState();
    this.resize();
  }

  motionState() {
    return !(this.active && !document.hidden) ? 'hidden' : this.paused ? 'paused' : 'playing';
  }

  setActive(value) {
    if (this.active === value) return;
    this.active = value;
    this.sync();
  }

  resize() {
    if (!this.host) return;
    const box = this.host.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.dpr = Math.min(devicePixelRatio || 1, 1.5);
    const width = Math.round(box.width * this.dpr), height = Math.round(box.height * this.dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const scale = Math.max(box.width / ROOM_WIDTH, box.height / ROOM_HEIGHT);
    this.geometry = { scale, x: (box.width - ROOM_WIDTH * scale) / 2, y: (box.height - ROOM_HEIGHT * scale) / 2 };
    if (this.ready) this.draw();
  }

  sync() {
    cancelAnimationFrame(this.raf);
    this.raf = null;
    const visible = this.active && !document.hidden;
    const motion = this.motionState();
    if (this.host) this.host.dataset.roomMotion = motion;
    if (!this.ready || !visible) return;
    if (this.paused) { this.draw(); return; }
    this.previousTime = performance.now();
    this.nextFrameTime = this.previousTime;
    const animate = now => {
      if (now >= this.nextFrameTime) {
        this.elapsed += Math.min(0.12, (now - this.previousTime) / 1000);
        this.previousTime = now;
        const interval = 1000 / 30;
        this.nextFrameTime += (Math.floor((now - this.nextFrameTime) / interval) + 1) * interval;
        this.draw();
      }
      this.raf = requestAnimationFrame(animate);
    };
    this.raf = requestAnimationFrame(animate);
  }

  draw() {
    if (!this.ready || !this.geometry) return;
    const ctx = this.ctx;
    const time = this.elapsed;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { scale, x, y } = this.geometry;
    ctx.setTransform(scale * this.dpr, 0, 0, scale * this.dpr, x * this.dpr, y * this.dpr);
    ctx.imageSmoothingEnabled = false;
    const glass = this.glass;
    const outside = this.exteriorContext;
    outside.setTransform(1, 0, 0, 1, 0, 0);
    outside.globalCompositeOperation = 'source-over';
    outside.globalAlpha = 1;
    outside.clearRect(0, 0, this.exterior.width, this.exterior.height);
    outside.setTransform(1, 0, 0, 1, -glass.x, -glass.y);
    outside.imageSmoothingEnabled = false;
    outside.drawImage(this.backdrop, 0, 0, ROOM_WIDTH, ROOM_HEIGHT);
    this.lights.drawLights(outside, time);
    outside.fillStyle = '#7e9ab4';
    for (const rain of this.rain) {
      const travel = (rain.y + time * rain.speed) % 360;
      outside.globalAlpha = rain.alpha;
      outside.fillRect(Math.round(rain.x - travel * 0.09), Math.round(travel - 20), 1, rain.length);
    }
    this.drawGlassDrops(outside, time);
    outside.setTransform(1, 0, 0, 1, 0, 0);
    outside.globalAlpha = 1;
    outside.globalCompositeOperation = 'destination-in';
    outside.drawImage(this.glassMask, 0, 0);
    outside.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.exterior, glass.x, glass.y);
    this.lights.drawHalo(ctx);
    this.frame++;
    if (this.host) {
      this.host.dataset.roomFrame = String(this.frame);
      this.host.dataset.roomImpacts = String(this.rainStats.impacts);
    }
  }

  drawGlassDrops(ctx, time) {
    this.rainStats.impacts = 0;
    this.rainStats.beads = 0;
    ctx.save();
    for (const drop of this.drops) {
      const pose = sampleGlassDrop(time, drop, drop.pose);
      if (pose.state === 'impact') {
        this.rainStats.impacts++;
        const r = pose.radius;
        const diagonal = Math.max(1, Math.round(r * 0.7));
        ctx.fillStyle = '#bed1df';
        ctx.globalAlpha = pose.alpha * 0.8;
        ctx.fillRect(pose.x - 1, pose.y - r, 3, 1);
        ctx.fillRect(pose.x - 1, pose.y + r, 2, 1);
        ctx.fillRect(pose.x - r, pose.y - 1, 1, 3);
        ctx.fillRect(pose.x + r, pose.y - 1, 1, 2);
        ctx.fillRect(pose.x - diagonal, pose.y - diagonal, 1, 1);
        ctx.fillRect(pose.x + diagonal, pose.y + diagonal, 1, 1);
      } else if (pose.state === 'slide') {
        this.rainStats.beads++;
        ctx.globalAlpha = pose.alpha * 0.35;
        ctx.fillStyle = '#bed2df';
        ctx.fillRect(pose.x, pose.y - pose.tail, 1, pose.tail);
        ctx.fillStyle = '#d7e4eb';
        ctx.globalAlpha = pose.alpha;
        ctx.fillRect(pose.x - 1, pose.y - 2, 2, 2);
        ctx.fillRect(pose.x - 1, pose.y + 1, 1, 2);
      }
    }
    ctx.restore();
  }
}
