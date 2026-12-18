import { samplePetPose } from './pet-actors.mjs';
import { CityLightLayer, sampleCityLight } from './city-lights.mjs';

export { sampleCityLight };

export const SCENE_WIDTH = 1280;
export const SCENE_HEIGHT = 720;
const ASSET_ROOT = '/assets/v06/';
export function sampleUnifiedFerry(seconds, specification, output = {}) {
  const time = Math.floor(Math.max(0, seconds) * 12) / 12;
  const { region, minX, maxX, speed, verticalOffset = 0 } = specification;
  output.x = Math.round(minX + (time * speed) % (maxX - minX));
  output.y = region.y + verticalOffset + Math.round(Math.sin(time * 0.65) * 0.55);
  return output;
}

export function sampleMoonMotion(seconds, output = {}) {
  const time = Math.floor(Math.max(0, seconds) * 12) / 12;
  output.cloudX = Math.round(Math.sin(time * 0.19) * 4);
  output.cloudY = Math.round(Math.sin(time * 0.13) * 1.2);
  output.glow = 0.08 + (Math.sin(time * 0.75) + 1) * 0.07;
  output.waterPhase = time * 1.05;
  return output;
}

export function sampleGlassDrop(seconds, drop, output = {}) {
  const phase = (Math.max(0, seconds) + drop.offset) % drop.period;
  output.x = Math.round(drop.x + Math.sin(phase * 0.8 + drop.phase) * 0.75);
  output.y = drop.y;
  output.tail = 0;
  output.radius = 1;
  if (phase < 0.6) {
    output.state = 'impact';
    output.radius = 1 + Math.floor(phase / 0.6 * 6);
    output.alpha = 0.78 * (1 - phase / 0.6) + 0.12;
  } else if (phase < 4.6) {
    const age = phase - 0.6;
    const distance = Math.round(age * drop.speed + age * age * 0.7);
    output.state = 'slide';
    output.y += distance;
    output.tail = Math.min(45, distance);
    output.alpha = 0.68 * (1 - age / 4.4);
  } else {
    output.state = 'idle';
    output.alpha = 0;
  }
  return output;
}

export function sampleSteamPlume(seconds, index, specification, output = {}) {
  const time = Math.floor(Math.max(0, seconds) * 12) / 12;
  const progress = (time / specification.period + index * 0.5) % 1;
  output.lift = Math.round(progress * specification.rise);
  output.sway = Math.round(Math.sin(time * 0.9 + index * 1.7) * (1 + progress * 2));
  output.alpha = Math.sin(progress * Math.PI) * 0.82;
  return output;
}

export function drawAuthoredSteam(ctx, image, specification, seconds, plumes = [{}, {}]) {
  const { x, y } = specification.region;
  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.drawImage(image, x, y);
  for (let index = 0; index < 2; index++) {
    const plume = sampleSteamPlume(seconds, index, specification, plumes[index]);
    ctx.globalAlpha = plume.alpha;
    ctx.drawImage(image, x + plume.sway, y - plume.lift);
  }
  ctx.restore();
}

function createBuffer(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function randomSequence(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

async function loadImage(name) {
  const image = new Image();
  image.src = ASSET_ROOT + name;
  await image.decode();
  return image;
}

export class UnifiedScene {
  constructor(root, { paused = null, onChange = () => {} } = {}) {
    this.root = root;
    this.world = root.querySelector('.cafe-world');
    this.base = root.querySelector('img');
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.onChange = onChange;
    this.manualPause = paused;
    this.active = true;
    this.contain = false;
    this.elapsed = 0;
    this.frame = 0;
    this.raf = null;
    this.ready = false;
    this.textureBytes = 0;
    this.scratchBytes = 0;
    this.ferryPose = {};
    this.moonPose = {};
    this.steamPlumes = [{}, {}];
    this.rainStats = { impacts: 0, beads: 0 };
    this.media = matchMedia('(prefers-reduced-motion: reduce)');
    const random = randomSequence(71849);
    this.rain = Array.from({ length: 138 }, () => ({
      x: 310 + random() * 910, y: random() * 375,
      speed: 130 + random() * 150, length: 5 + Math.floor(random() * 10),
      alpha: 0.17 + random() * 0.19,
    }));
    this.onVisibility = () => this.sync();
    this.onPreference = () => this.sync();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.media.addEventListener('change', this.onPreference);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.world);
    this.load().catch(error => {
      console.error('Unified scene could not load:', error);
      this.root.dataset.status = 'error';
      root.querySelector('[data-loading-label]').textContent = '场景暂未加载，仍可以进入牌局。';
      this.onChange();
    });
  }

  async load() {
    const response = await fetch(ASSET_ROOT + 'scene.json');
    if (!response.ok) throw new Error('The unified scene manifest is unavailable.');
    this.config = await response.json();
    if (this.config.width !== SCENE_WIDTH || this.config.height !== SCENE_HEIGHT
      || this.config.source !== 'single-complete-painting') {
      throw new Error('The unified scene dimensions or source are invalid.');
    }
    // Keep the ship above the seat labels on the table's tighter crop.
    this.roomFerry = { ...this.config.ferry, verticalOffset: 0 };
    this.actors = await Promise.all(this.config.actors.map(async definition => {
      const image = await loadImage(definition.image);
      const { width, height } = definition.region;
      if (image.naturalWidth !== width * definition.frames || image.naturalHeight !== height) {
        throw new Error(`Animation region does not match the master: ${definition.id}`);
      }
      this.textureBytes += image.naturalWidth * image.naturalHeight * 4;
      return { ...definition, image, lifted: new Map(), pose: {}, previousState: null };
    }));
    [this.steam, this.ferry, this.glassMask, this.moonSky, this.moonWater] = await Promise.all([
      loadImage(this.config.steam.image), loadImage(this.config.ferry.image),
      loadImage(this.config.glass.image), loadImage(this.config.moon.sky.image),
      loadImage(this.config.moon.water.image), this.base.decode(),
    ]);
    this.actorTextureBytes = this.textureBytes;
    for (const image of [this.steam, this.ferry, this.glassMask, this.moonSky, this.moonWater]) {
      this.textureBytes += image.naturalWidth * image.naturalHeight * 4;
    }
    const glass = this.config.glass.region;
    this.exterior = createBuffer(glass.width, glass.height);
    this.exteriorContext = this.exterior.getContext('2d');
    const water = this.config.moon.water.region;
    this.waterBuffer = createBuffer(water.width, water.height);
    this.waterContext = this.waterBuffer.getContext('2d');
    this.scratchBytes += (glass.width * glass.height + water.width * water.height) * 4;
    await this.loadCityLights();
    this.moonClip = new Path2D();
    this.moonClip.rect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
    const [moonX, moonY] = this.config.moon.center;
    this.moonClip.moveTo(moonX + this.config.moon.coreRadius, moonY);
    this.moonClip.arc(moonX, moonY, this.config.moon.coreRadius, 0, Math.PI * 2);
    const random = randomSequence(28043);
    this.drops = this.config.glass.impacts.map(([x, y], index) => {
      const period = 5.4 + random() * 3;
      return { x, y, period, offset: index * 0.47 % period, phase: random() * Math.PI * 2,
        speed: 6 + random() * 10, pose: {} };
    });
    Object.assign(this.root.dataset, {
      status: 'ready', artVersion: this.config.version, artSource: this.config.source,
      sceneWidth: String(SCENE_WIDTH), sceneHeight: String(SCENE_HEIGHT),
      petCount: String(this.actors.length), petFps: '8',
      petTextureBytes: String(this.actorTextureBytes),
      sceneTextureBytes: String(this.textureBytes),
      fullArtBytes: String(this.textureBytes + SCENE_WIDTH * SCENE_HEIGHT * 4),
      scratchBytes: String(this.scratchBytes),
      cityLightCount: String(this.lightBlobs.length),
      cityLightPixels: String(this.lightPixels.length),
      ferryCycle: String((this.config.ferry.maxX - this.config.ferry.minX) / this.config.ferry.speed),
    });
    this.ready = true;
    this.resize();
    this.sync();
  }

  async loadCityLights() {
    const response = await fetch(ASSET_ROOT + this.config.lights.file);
    if (!response.ok) throw new Error('The city light map is unavailable.');
    const blobs = await response.json();
    const glass = this.config.glass.region;
    const maskCanvas = createBuffer(glass.width, glass.height);
    const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true });
    maskContext.drawImage(this.glassMask, 0, 0);
    const mask = maskContext.getImageData(0, 0, glass.width, glass.height).data;
    maskCanvas.width = maskCanvas.height = 0;
    const isOpen = (x, y) => x >= glass.x && y >= glass.y && x < glass.x + glass.width && y < glass.y + glass.height
      && mask[((y - glass.y) * glass.width + x - glass.x) * 4 + 3] === 255;
    this.lights = new CityLightLayer({ blobs, base: this.base, isOpen, sceneWidth: SCENE_WIDTH, sceneHeight: SCENE_HEIGHT });
    this.lightBlobs = this.lights.blobs;
    this.lightPixels = this.lights.pixels;
    this.scratchBytes += this.lights.bytes;
  }

  get paused() { return this.manualPause ?? this.media.matches; }

  setPaused(value) { this.manualPause = value; this.sync(); }

  setActive(value) {
    if (this.active === value) return;
    this.active = value;
    if (value) this.resize();
    this.sync();
  }

  setRoomCanvas(canvas) {
    if ((this.roomContext?.canvas ?? null) === canvas) return;
    this.roomContext = canvas?.getContext('2d');
    this.sync();
  }

  setContain(value) {
    if (this.contain === value) return;
    this.contain = value;
    this.root.dataset.view = value ? 'contain' : 'cover';
    this.resize();
  }

  resize() {
    const box = this.world.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.dpr = Math.min(devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(box.width * this.dpr);
    this.canvas.height = Math.round(box.height * this.dpr);
    const contain = this.contain || (box.width > 760 && box.width / box.height < 1.64);
    this.root.dataset.framing = contain ? 'contain' : 'cover';
    const scale = (contain ? Math.min : Math.max)(box.width / SCENE_WIDTH, box.height / SCENE_HEIGHT);
    const focus = contain ? 0.5 : (parseFloat(getComputedStyle(this.root).getPropertyValue('--scene-focus')) || 50) / 100;
    this.geometry = {
      scale, x: (box.width - SCENE_WIDTH * scale) * focus, y: (box.height - SCENE_HEIGHT * scale) / 2,
    };
    if (this.ready) this.draw();
  }

  sync() {
    cancelAnimationFrame(this.raf);
    this.raf = null;
    const visible = !document.hidden && (this.active || this.roomContext);
    this.root.dataset.motion = !this.active || document.hidden ? 'hidden' : this.paused ? 'paused' : 'playing';
    this.onChange();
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
    if (!this.ready) return;
    if (this.roomContext) {
      // The table looks straight out of the café windows, without the foreground actors.
      const ctx = this.roomContext;
      ctx.setTransform(1, 0, 0, 1, -300, 0);
      ctx.drawImage(this.base, 0, 0);
      this.drawExterior(ctx);
      this.drawLightHalo(ctx);
      ctx.canvas.dataset.ferryX = this.ferryPose.x;
      return;
    }
    if (!this.geometry) return;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { scale, x, y } = this.geometry;
    ctx.setTransform(scale * this.dpr, 0, 0, scale * this.dpr, x * this.dpr, y * this.dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base, 0, 0);
    this.drawExterior(ctx);
    this.drawLightHalo(ctx);
    for (const actor of this.actors) this.drawActor(ctx, actor);
    this.drawPaintedSteam(ctx);
    this.root.dataset.frame = String(++this.frame);
    this.root.dataset.ferryX = String(this.ferryPose.x);
    this.root.dataset.moonShift = String(this.moonPose.cloudX);
    this.root.dataset.glassImpacts = String(this.rainStats.impacts);
    this.root.dataset.glassBeads = String(this.rainStats.beads);
    this.root.dataset.steamLift = String(this.steamPlumes[0].lift);
  }

  drawExterior(ctx) {
    const time = this.elapsed;
    const region = this.config.glass.region;
    const outside = this.exteriorContext;
    outside.setTransform(1, 0, 0, 1, 0, 0);
    outside.globalCompositeOperation = 'source-over';
    outside.clearRect(0, 0, this.exterior.width, this.exterior.height);
    outside.setTransform(1, 0, 0, 1, -region.x, -region.y);
    outside.imageSmoothingEnabled = false;
    outside.globalAlpha = 0.2;
    for (let row = 250; row < 330; row += 4) {
      const shift = Math.round(Math.sin(row * 0.17 + time * 0.6));
      outside.drawImage(this.base, 520, row, 480, 4, 520 + shift, row, 480, 4);
    }
    outside.globalAlpha = 1;
    this.drawMoonlight(outside, time);
    this.drawCityLights(outside, time);
    // Start the room view with the boat inside the central pane, including when paused.
    const pose = this.roomContext
      ? sampleUnifiedFerry(time + 54, this.roomFerry, this.ferryPose)
      : sampleUnifiedFerry(time, this.config.ferry, this.ferryPose);
    outside.drawImage(this.ferry, pose.x, pose.y);
    outside.fillStyle = '#7e9ab4';
    for (const rain of this.rain) {
      const travel = (rain.y + time * rain.speed) % 400;
      const rx = Math.round(rain.x - travel * 0.09);
      const ry = Math.round(travel - 20);
      outside.globalAlpha = rain.alpha;
      outside.fillRect(rx, ry, 1, rain.length);
    }
    this.drawGlassDrops(outside, time);
    outside.setTransform(1, 0, 0, 1, 0, 0);
    outside.globalAlpha = 1;
    outside.globalCompositeOperation = 'destination-in';
    outside.drawImage(this.glassMask, 0, 0);
    outside.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.exterior, region.x, region.y);
  }

  drawMoonlight(ctx, time) {
    const motion = sampleMoonMotion(time, this.moonPose);
    const sky = this.config.moon.sky.region;
    ctx.save();
    ctx.clip(this.moonClip, 'evenodd');
    ctx.globalAlpha = 0.96;
    ctx.drawImage(this.moonSky, sky.x + motion.cloudX, sky.y + motion.cloudY);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = motion.glow;
    ctx.drawImage(this.moonSky, sky.x + motion.cloudX, sky.y + motion.cloudY);
    ctx.restore();
    const { x, y, width, height } = this.config.moon.water.region;
    const water = this.waterContext;
    water.clearRect(0, 0, width, height);
    water.imageSmoothingEnabled = false;
    for (let row = 0; row < height; row += 2) {
      const amplitude = 0.8 + Math.sin(row / height * Math.PI) * 4.2;
      const shift = Math.round(Math.sin(row * 0.21 + motion.waterPhase) * amplitude);
      water.drawImage(this.moonWater, 0, row, width, Math.min(2, height - row),
        shift, row, width, Math.min(2, height - row));
    }
    ctx.save();
    ctx.globalAlpha = 0.96;
    ctx.drawImage(this.waterBuffer, x, y);
    ctx.restore();
  }

  drawCityLights(ctx, time) {
    this.lights.drawLights(ctx, time);
  }

  drawLightHalo(ctx) {
    if (this.lights) this.lights.drawHalo(ctx);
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
        ctx.fillRect(pose.x + diagonal, pose.y - diagonal, 1, 1);
        ctx.fillRect(pose.x - diagonal, pose.y + diagonal, 1, 1);
        ctx.fillRect(pose.x + diagonal, pose.y + diagonal, 1, 1);
        ctx.globalAlpha = pose.alpha * 0.5;
        ctx.fillRect(pose.x, pose.y, 1, 2);
      } else if (pose.state === 'slide') {
        this.rainStats.beads++;
        ctx.globalAlpha = pose.alpha * 0.35;
        ctx.fillStyle = '#bed2df';
        ctx.fillRect(pose.x, pose.y - pose.tail, 1, pose.tail);
        ctx.globalAlpha = pose.alpha * 0.55;
        const sx = Math.max(0, Math.min(SCENE_WIDTH - 4, pose.x));
        const sy = Math.max(0, Math.min(SCENE_HEIGHT - 7, pose.y - 3));
        ctx.drawImage(this.base, sx + 1, sy, 3, 6, pose.x - 2, pose.y - 4, 4, 9);
        ctx.fillStyle = '#092538';
        ctx.globalAlpha = pose.alpha * 0.8;
        ctx.fillRect(pose.x + 1, pose.y - 2, 1, 5);
        ctx.fillStyle = '#d7e4eb';
        ctx.globalAlpha = pose.alpha;
        ctx.fillRect(pose.x - 2, pose.y - 3, 2, 2);
        ctx.fillRect(pose.x - 2, pose.y, 1, 2);
        ctx.fillRect(pose.x - 1, pose.y + 3, 2, 1);
      }
    }
    ctx.restore();
  }

  drawActor(ctx, actor) {
    const pose = samplePetPose(actor.id, this.elapsed, actor.pose);
    const { x, y, width, height } = actor.region;
    if (pose.state !== 'sleep') {
      const frame = actor.frameMap[pose.frame];
      ctx.drawImage(actor.image, frame * width, 0, width, height, x, y, width, height);
    } else if (actor.breathes && pose.lift > 0) {
      ctx.drawImage(this.liftedFrame(actor, pose.lift), x, y);
    }
    if (pose.state !== actor.previousState) {
      actor.previousState = pose.state;
      this.root.setAttribute(`data-pet-${actor.id}`, pose.state);
    }
  }

  // Lifts only matted animal pixels upward from the ground line; the painted rest pose stays below.
  liftedFrame(actor, lift) {
    let canvas = actor.lifted.get(lift);
    if (canvas) return canvas;
    const { width, height } = actor.region;
    const [top, bottom] = actor.body;
    canvas = createBuffer(width, height);
    const local = canvas.getContext('2d');
    local.imageSmoothingEnabled = false;
    const span = Math.max(1, bottom - top);
    const shift = row => Math.round(lift * Math.min(1, Math.max(0, (bottom - row) / span)));
    for (let row = top; row <= bottom; row++) {
      const from = row - shift(row);
      const to = row + 1 - shift(row + 1);
      if (to > from) local.drawImage(actor.image, 0, row, width, 1, 0, from, width, to - from);
    }
    actor.lifted.set(lift, canvas);
    this.scratchBytes += width * height * 4;
    this.root.dataset.scratchBytes = String(this.scratchBytes);
    return canvas;
  }

  drawPaintedSteam(ctx) {
    drawAuthoredSteam(ctx, this.steam, this.config.steam, this.elapsed, this.steamPlumes);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.media.removeEventListener('change', this.onPreference);
    for (const actor of this.actors || []) {
      for (const canvas of actor.lifted.values()) canvas.width = canvas.height = 0;
      actor.lifted.clear();
    }
    for (const buffer of [this.exterior, this.waterBuffer]) if (buffer) buffer.width = buffer.height = 0;
    this.lights?.destroy();
  }
}
