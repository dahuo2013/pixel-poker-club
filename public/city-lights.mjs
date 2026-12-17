// Shared city-light animation: flickering lit windows, water reflections and red beacons,
// brightened and given an additive pixel glow. Used by both the café entrance and the poker room.

const LIGHT_FPS = 12;

function noise(seed, step) {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(step + 0x632be5ab, 0xc2b2ae35);
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d);
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39);
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
}

// Level 1 is the painted brightness; below 1 dims toward the unlit facade, above 1 flares.
export function sampleCityLight(seed, kind, seconds) {
  const tick = Math.floor(Math.max(0, seconds) * LIGHT_FPS);
  if (kind === 'l') return 0.9 + 0.12 * Math.sin(tick / LIGHT_FPS * 1.3 + seed);
  if (kind === 'r') return 0.3 + noise(seed, Math.floor(tick / 2)) * 1.05;
  if (kind === 'b') {
    const period = Math.round((1.2 + noise(seed, 3) * 0.8) * LIGHT_FPS);
    const phase = (tick + Math.floor(noise(seed, 5) * period)) % period;
    return phase < 4 ? 1.45 : phase < 6 ? 0.6 : 0.04;
  }
  // About one visible change per window per second: calm shimmer, slower twinkle, occasional blackouts.
  const style = noise(seed, 7919);
  if (style < 0.42) return 0.86 + noise(seed, Math.floor(tick / 3)) * 0.22;
  if (style < 0.78) {
    const hold = 2 + Math.floor(noise(seed, 31) * 3);
    return 0.28 + noise(seed, Math.floor(tick / hold)) * 1.05;
  }
  const period = Math.round((4 + noise(seed, 97) * 7) * LIGHT_FPS);
  const shifted = tick + Math.floor(noise(seed, 13) * period);
  const phase = shifted % period;
  const offStart = Math.round(period * 0.55);
  const offLength = Math.round((0.5 + noise(seed, Math.floor(shifted / period)) * 1.5) * LIGHT_FPS);
  if (phase >= offStart && phase < offStart + offLength) return 0.05;
  if (phase >= offStart + offLength && phase < offStart + offLength + 5) return noise(seed, tick) > 0.5 ? 1.15 : 0.12;
  return 1;
}

// Pixel-art glow rings around each light, indexed by ring distance (1, 2, 3, ...).
const HALO_WEIGHTS = { w: [0.3, 0.11], l: [0.18, 0.06], b: [0.62, 0.4, 0.2, 0.08] };
const BRIGHT_GAIN = 1.38;
const BRIGHT_LIFT = 14;
const GLOW_WARMTH = { w: [1, 0.82, 0.5], l: [1, 0.85, 0.55], b: [1, 0.2, 0.15], r: [1, 0.82, 0.5] };

// Windows glow in rounded squares; beacons spread as a diamond so they read as point lights.
function haloRing(kind, dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (kind === 'b') return ax + ay;
  const ring = Math.max(ax, ay);
  return ring >= 2 && ax === ay ? ring + 1 : ring;
}

function createBuffer(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// Groups warm lit pixels inside open glass into whole-window blobs, mirroring the offline extractor.
// `pixels` is RGBA for a sceneWidth-wide image; `isOpen(x, y)` reports visible exterior glass.
export function extractLightBlobs(pixels, sceneWidth, region, isOpen, waterline) {
  const kindOf = new Map();
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      if (!isOpen(x, y)) continue;
      const offset = (y * sceneWidth + x) * 4;
      const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
      const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
      const water = y >= waterline;
      // Aviation beacons sit on tower tops well above the shoreline; low red specks are ordinary windows.
      const red = y < waterline - 40 && r >= 130 && g < r * 0.48 && b < r * 0.55;
      const warm = water ? luma >= 55 && r >= b + 25 : luma >= 70 && r >= b + 30 && g >= b + 5;
      if (red) kindOf.set(y * sceneWidth + x, 'b');
      else if (warm) kindOf.set(y * sceneWidth + x, water ? 'r' : 'w');
    }
  }
  const seen = new Set();
  const blobs = [];
  for (const [start, kind] of kindOf) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      for (const next of [current - 1, current + 1, current - sceneWidth, current + sceneWidth]) {
        if (seen.has(next) || kindOf.get(next) !== kind) continue;
        if (Math.abs((next % sceneWidth) - (current % sceneWidth)) > 1) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    const off = [0, 0, 0];
    let count = 0;
    for (const item of queue) {
      const cx = item % sceneWidth, cy = Math.floor(item / sceneWidth);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const neighbor = (cy + dy) * sceneWidth + cx + dx;
          if (kindOf.has(neighbor) || neighbor < 0 || neighbor * 4 >= pixels.length) continue;
          for (let channel = 0; channel < 3; channel++) off[channel] += pixels[neighbor * 4 + channel];
          count++;
        }
      }
    }
    if (!count) continue;
    const finalKind = kind === 'w' && queue.length > 60 ? 'l' : kind === 'b' && queue.length < 2 ? 'w' : kind;
    const points = [];
    for (const item of queue) points.push(item % sceneWidth, Math.floor(item / sceneWidth));
    blobs.push({ k: finalKind, o: off.map(value => Math.round(value / count)), p: points });
  }
  return blobs;
}

export class CityLightLayer {
  // blobs: [{ k, o: [r,g,b], p: [x,y,...] }]; base: decoded scene image; isOpen(x, y): glass test for halo.
  constructor({ blobs, base, isOpen, sceneWidth, sceneHeight }) {
    let left = sceneWidth, top = sceneHeight, right = 0, bottom = 0, count = 0;
    for (const blob of blobs) {
      for (let index = 0; index < blob.p.length; index += 2) {
        left = Math.min(left, blob.p[index]); right = Math.max(right, blob.p[index]);
        top = Math.min(top, blob.p[index + 1]); bottom = Math.max(bottom, blob.p[index + 1]);
        count++;
      }
    }
    if (!count) throw new Error('The city light map is empty.');
    const width = right - left + 1, height = bottom - top + 1;
    this.sceneWidth = sceneWidth;
    this.region = { x: left, y: top, width, height };
    this.bytes = 0;
    const reader = createBuffer(width, height);
    const readerContext = reader.getContext('2d', { willReadFrequently: true });
    readerContext.drawImage(base, -left, -top);
    const painted = readerContext.getImageData(0, 0, width, height).data;
    reader.width = reader.height = 0;
    this.buffer = createBuffer(width, height);
    this.context = this.buffer.getContext('2d');
    this.image = this.context.createImageData(width, height);
    this.blobs = blobs.map((blob, index) => ({ kind: blob.k, off: blob.o, seed: (index + 1) * 7919 }));
    this.levels = new Float32Array(blobs.length);
    this.pixels = new Uint32Array(count);
    this.blobOf = new Uint16Array(count);
    this.rows = new Uint16Array(count);
    this.bright = new Uint8ClampedArray(count * 3);
    const glowSums = new Float32Array(blobs.length * 4);
    const litIndex = new Set();
    let cursor = 0;
    blobs.forEach((blob, blobIndex) => {
      for (let index = 0; index < blob.p.length; index += 2) {
        const pixel = (blob.p[index + 1] - top) * width + blob.p[index] - left;
        this.pixels[cursor] = pixel;
        this.blobOf[cursor] = blobIndex;
        this.rows[cursor] = blob.p[index + 1];
        const [red, green, blue] = [painted[pixel * 4], painted[pixel * 4 + 1], painted[pixel * 4 + 2]];
        const bright = blob.k === 'b'
          ? [255, Math.min(255, green * 1.1), Math.min(255, blue * 1.1)]
          : [red, green, blue].map(value => Math.min(255, value * BRIGHT_GAIN + BRIGHT_LIFT));
        for (let channel = 0; channel < 3; channel++) {
          this.bright[cursor * 3 + channel] = bright[channel];
          glowSums[blobIndex * 4 + channel] += bright[channel];
        }
        glowSums[blobIndex * 4 + 3]++;
        litIndex.add(blob.p[index + 1] * sceneWidth + blob.p[index]);
        this.image.data[pixel * 4 + 3] = 255;
        cursor++;
      }
    });
    // Glow is a warmer, more saturated version of the light so it does not wash the night sky grey.
    this.glow = new Uint8ClampedArray(blobs.length * 3);
    for (let blob = 0; blob < blobs.length; blob++) {
      for (let channel = 0; channel < 3; channel++) {
        const average = glowSums[blob * 4 + channel] / Math.max(1, glowSums[blob * 4 + 3]);
        this.glow[blob * 3 + channel] = average * GLOW_WARMTH[blobs[blob].k][channel];
      }
    }
    this.bytes += width * height * 8;
    this.buildHalo(blobs, litIndex, isOpen);
    this.tick = null;
  }

  // Precomputes which glass pixels around each light receive additive glow.
  buildHalo(blobs, litIndex, isOpen) {
    const sceneWidth = this.sceneWidth;
    const halo = new Map();
    blobs.forEach((blob, blobIndex) => {
      const weights = HALO_WEIGHTS[blob.k];
      if (!weights) return;
      const reach = weights.length;
      for (let index = 0; index < blob.p.length; index += 2) {
        const px = blob.p[index], py = blob.p[index + 1];
        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const distance = haloRing(blob.k, dx, dy);
            if (!distance || distance > reach) continue;
            const x = px + dx, y = py + dy, key = y * sceneWidth + x;
            if (litIndex.has(key) || !isOpen(x, y)) continue;
            const weight = weights[distance - 1];
            const existing = halo.get(key);
            if (!existing || existing[1] < weight) halo.set(key, [blobIndex, weight]);
          }
        }
      }
    });
    let left = Infinity, top = Infinity, right = 0, bottom = 0;
    for (const key of halo.keys()) {
      const x = key % sceneWidth, y = Math.floor(key / sceneWidth);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    if (!halo.size) { left = top = 0; }
    const width = Math.max(1, right - left + 1), height = Math.max(1, bottom - top + 1);
    this.haloRegion = { x: left, y: top, width, height };
    this.haloBuffer = createBuffer(width, height);
    this.haloContext = this.haloBuffer.getContext('2d');
    this.haloImage = this.haloContext.createImageData(width, height);
    this.haloPixels = new Uint32Array(halo.size);
    this.haloBlobOf = new Uint16Array(halo.size);
    this.haloWeights = new Float32Array(halo.size);
    let cursor = 0;
    for (const [key, [blobIndex, weight]] of halo) {
      const x = key % sceneWidth, y = Math.floor(key / sceneWidth);
      const pixel = (y - top) * width + x - left;
      this.haloPixels[cursor] = pixel;
      this.haloBlobOf[cursor] = blobIndex;
      this.haloWeights[cursor] = weight;
      for (let channel = 0; channel < 3; channel++) this.haloImage.data[pixel * 4 + channel] = this.glow[blobIndex * 3 + channel];
      cursor++;
    }
    this.bytes += width * height * 8;
  }

  update(time) {
    const tick = Math.floor(time * LIGHT_FPS);
    if (tick === this.tick) return;
    this.tick = tick;
    const levels = this.levels;
    for (let index = 0; index < this.blobs.length; index++) {
      const blob = this.blobs[index];
      if (blob.kind !== 'r') levels[index] = sampleCityLight(blob.seed, blob.kind, time);
    }
    const data = this.image.data;
    for (let index = 0; index < this.pixels.length; index++) {
      const blob = this.blobs[this.blobOf[index]];
      const level = blob.kind === 'r'
        ? sampleCityLight(blob.seed + this.rows[index] * 131, 'r', time)
        : levels[this.blobOf[index]];
      const target = this.pixels[index] * 4;
      for (let channel = 0; channel < 3; channel++) {
        const lit = this.bright[index * 3 + channel];
        const off = blob.off[channel];
        data[target + channel] = level <= 1
          ? off + (lit - off) * level
          : lit + (255 - lit) * (level - 1) * 0.8;
      }
    }
    this.context.putImageData(this.image, 0, 0);
    const halo = this.haloImage.data;
    for (let index = 0; index < this.haloPixels.length; index++) {
      const level = Math.min(1.5, levels[this.haloBlobOf[index]]);
      halo[this.haloPixels[index] * 4 + 3] = Math.min(255, this.haloWeights[index] * level * 255);
    }
    this.haloContext.putImageData(this.haloImage, 0, 0);
  }

  drawLights(ctx, time) {
    this.update(time);
    ctx.drawImage(this.buffer, this.region.x, this.region.y);
  }

  // Additive glow goes straight onto the composed scene so the light really brightens what is behind it.
  drawHalo(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.haloBuffer, this.haloRegion.x, this.haloRegion.y);
    ctx.restore();
  }

  get pixelCount() { return this.pixels.length; }

  destroy() {
    for (const buffer of [this.buffer, this.haloBuffer]) if (buffer) buffer.width = buffer.height = 0;
  }
}
