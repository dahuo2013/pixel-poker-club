import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sampleWindowLight } from '../public/city-ambience.mjs';
import { sampleUnifiedFerry, sampleMoonMotion, sampleGlassDrop, sampleSteamPlume, sampleCityLight } from '../public/unified-scene.mjs';

test('each lit window flickers about once per second: shimmer, twinkle or brief blackouts', () => {
  const series = seed => Array.from({ length: 360 }, (_, tick) => sampleCityLight(seed, 'w', tick / 12));
  let twinkling = 0;
  let blinking = 0;
  let changes = 0;
  for (let seed = 7919; seed < 7919 * 200; seed += 7919) {
    const levels = series(seed);
    assert.ok(levels.every(level => level >= 0 && level <= 1.35), 'Window levels stay within the dim-to-flare range.');
    const distinct = new Set(levels.map(level => level.toFixed(2))).size;
    if (distinct > 20 && Math.max(...levels) - Math.min(...levels) > 0.6) twinkling++;
    if (levels.some(level => level < 0.1) && levels.filter(level => level === 1).length > 100) blinking++;
    for (let tick = 1; tick < levels.length; tick++) {
      if (Math.abs(levels[tick] - levels[tick - 1]) > 0.25) changes++;
    }
    assert.equal(sampleCityLight(seed, 'w', 3.001), sampleCityLight(seed, 'w', 3.08), 'Levels hold for a full tick.');
  }
  const perSecond = changes / 199 / 30;
  assert.ok(twinkling > 40, `Expected many twinkling windows, saw ${twinkling}.`);
  assert.ok(blinking > 20, `Expected windows that briefly switch off, saw ${blinking}.`);
  assert.ok(perSecond > 0.8 && perSecond < 1.3, `Expected about one visible change per window per second, saw ${perSecond.toFixed(2)}.`);
  const reflection = Array.from({ length: 48 }, (_, tick) => sampleCityLight(131, 'r', tick / 12));
  assert.ok(new Set(reflection.map(level => level.toFixed(2))).size > 10);
  const landmark = Array.from({ length: 120 }, (_, tick) => sampleCityLight(9, 'l', tick / 12));
  assert.ok(Math.min(...landmark) > 0.75 && Math.max(...landmark) < 1.05, 'Large landmarks only pulse gently.');
});

test('red aviation beacons flash briefly and regularly, each tower on its own rhythm', () => {
  const phases = new Set();
  for (let seed = 7919; seed <= 7919 * 11; seed += 7919) {
    const levels = Array.from({ length: 240 }, (_, tick) => sampleCityLight(seed, 'b', tick / 12));
    const on = levels.filter(level => level > 1).length / levels.length;
    let pulses = 0;
    for (let tick = 1; tick < levels.length; tick++) if (levels[tick] > 1 && levels[tick - 1] <= 1) pulses++;
    assert.ok(on > 0.12 && on < 0.4, `Beacon duty cycle ${on}`);
    assert.ok(pulses >= 9 && pulses <= 17, `Beacon pulses in 20 s: ${pulses}`);
    assert.ok(Math.min(...levels) < 0.1, 'Beacons go dark between flashes.');
    phases.add(levels.findIndex(level => level > 1));
  }
  assert.ok(phases.size > 4, 'Beacons are not synchronized.');
});

test('city windows vary independently and hold their brightness between pixel-animation ticks', () => {
  const first = Array.from({ length: 20 }, (_, index) => sampleWindowLight(index, 0));
  const later = first.map((_, index) => sampleWindowLight(index, 1.5));
  assert.ok(first.some((level, index) => level > later[index]));
  assert.ok(first.some((level, index) => level < later[index]));
  for (let index = 0; index < 20; index++) {
    assert.equal(sampleWindowLight(index, 1.01), sampleWindowLight(index, 1.12));
    for (let time = 0; time < 40; time += 0.5) {
      const level = sampleWindowLight(index, time);
      assert.ok(level >= 0.18 && level <= 1);
    }
  }
});

test('the same-painting ferry moves on its native grid and wraps only outside the visible glass', async () => {
  const scene = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  const specification = scene.ferry;
  const output = {};
  assert.equal(sampleUnifiedFerry(0, specification, output), output);
  assert.equal(output.x, specification.minX);
  assert.ok(output.x + specification.region.width < Math.min(...scene.windows.map(window => window[0])));
  assert.ok(sampleUnifiedFerry(2, specification).x > output.x + 10);
  assert.deepEqual(sampleUnifiedFerry(1.01, specification), sampleUnifiedFerry(1.07, specification));
  let previous = sampleUnifiedFerry(0, specification);
  let wrapped = false;
  for (let time = 0.25; time < 200; time += 0.25) {
    const pose = sampleUnifiedFerry(time, specification);
    assert.ok(Number.isInteger(pose.x) && Number.isInteger(pose.y));
    if (pose.x < previous.x) {
      wrapped = true;
      assert.ok(previous.x > 1200);
      assert.ok(!scene.windows.some(([x, y, width, height]) =>
        pose.x < x + width && pose.x + specification.region.width > x
        && pose.y < y + height && pose.y + specification.region.height > y));
    }
    previous = pose;
  }
  assert.ok(wrapped);
});

test('whole lit windows and water reflections are extracted inside the real glass', async () => {
  const scene = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  const blobs = JSON.parse(await readFile(new URL(`../public/assets/v06/${scene.lights.file}`, import.meta.url), 'utf8'));
  const kinds = new Map();
  let pixels = 0;
  for (const blob of blobs) {
    kinds.set(blob.k, (kinds.get(blob.k) || 0) + 1);
    assert.equal(blob.o.length, 3);
    assert.ok(blob.p.length >= 2 && blob.p.length % 2 === 0);
    for (let index = 0; index < blob.p.length; index += 2) {
      const [x, y] = [blob.p[index], blob.p[index + 1]];
      assert.ok(scene.windows.some(([left, top, width, height]) =>
        x >= left && x < left + width && y >= top && y < top + height));
      if (blob.k === 'r') assert.ok(y >= 252); else assert.ok(y < 252);
      pixels++;
    }
  }
  assert.ok(kinds.get('w') > 300, 'Most of the skyline should flicker per window.');
  assert.ok(kinds.get('r') > 30, 'Light reflections on the water should shimmer.');
  assert.ok(kinds.get('b') >= 5, 'Red tower-top beacons should be found in the painting.');
  for (const blob of blobs.filter(item => item.k === 'b')) {
    for (let index = 1; index < blob.p.length; index += 2) assert.ok(blob.p[index] < 225, 'Beacons sit on tower tops, not the shoreline.');
  }
  assert.ok(pixels / blobs.length > 2, 'Lights are whole window blobs, not single sample pixels.');
});

test('painted ferry and steam effects retain the unified master coordinate grid', async () => {
  const scene = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  let bytes = 0;
  for (const effect of [scene.ferry, scene.steam]) {
    const image = await readFile(new URL(`../public/assets/v06/${effect.image}`, import.meta.url));
    assert.equal(image[25], 6);
    assert.equal(image.readUInt32BE(16), effect.region.width);
    assert.equal(image.readUInt32BE(20), effect.region.height);
    bytes += image.readUInt32BE(16) * image.readUInt32BE(20) * 4;
  }
  assert.ok(bytes < 256 * 1024);
  assert.ok(scene.steam.pixels > 15);
  assert.ok(scene.steam.reconstructionError < 1);
});

test('moonlit clouds and water move while the moon position remains a scene anchor', () => {
  const first = sampleMoonMotion(0);
  const later = sampleMoonMotion(4);
  assert.notEqual(first.cloudX, later.cloudX);
  assert.notEqual(first.glow, later.glow);
  assert.ok(later.waterPhase > first.waterPhase);
  assert.deepEqual(sampleMoonMotion(1.01), sampleMoonMotion(1.07));
});

test('glass drops expand at impact, then slide down with trails and fade', () => {
  const drop = { x: 700, y: 80, offset: 0, period: 7, phase: 0, speed: 10 };
  const output = {};
  assert.equal(sampleGlassDrop(0, drop, output), output);
  assert.equal(output.state, 'impact');
  assert.ok(sampleGlassDrop(0.35, drop).radius > output.radius);
  const early = sampleGlassDrop(0.7, drop);
  const late = sampleGlassDrop(2.5, drop);
  assert.equal(early.state, 'slide');
  assert.ok(late.y > early.y && late.tail > early.tail && late.alpha < early.alpha);
  assert.equal(sampleGlassDrop(4.9, drop).state, 'idle');
});

test('painted steam travels upward over its lifetime rather than only swaying one pixel', async () => {
  const { steam: specification } = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  const low = sampleSteamPlume(0.2, 0, specification);
  const high = sampleSteamPlume(specification.period * 0.65, 0, specification);
  assert.ok(high.lift > low.lift + 8);
  assert.ok(high.alpha > 0);
  assert.ok(sampleSteamPlume(specification.period + 0.1, 0, specification).lift < 2);
});
