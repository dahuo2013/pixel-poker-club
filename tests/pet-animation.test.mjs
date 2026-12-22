import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { samplePetPose } from '../public/pet-actors.mjs';
import { CAFE_PETS, sampleCafePet } from '../public/room-backdrops.mjs';

test('café pets doze off and wake one at a time, easing through drowsy before and after their action', () => {
  const order = [];
  for (const pet of CAFE_PETS) {
    const poses = [];
    for (let time = 0; time < pet.wake + pet.cycle; time += 1 / 15) {
      const { pose, lift } = sampleCafePet(pet.id, time);
      if (pose !== poses.at(-1)) poses.push(pose);
      assert.ok(lift >= 0 && lift <= (pose === 'sleep' ? pet.breath : pose === 'drowsy' ? 1 : 0), `${pet.id} ${pose} lift ${lift}`);
    }
    assert.deepEqual(poses.slice(0, 4), ['sleep', 'drowsy', 'awake', 'action'], pet.id);
    assert.deepEqual(poses.slice(-3), ['awake', 'drowsy', 'sleep'], pet.id);
    assert.ok(poses.slice(3, -2).every(pose => pose === 'awake' || pose === 'action'), pet.id);
    order.push([pet.wake, pet.id]);
  }
  assert.deepEqual(order.sort((a, b) => a[0] - b[0]).map(([, id]) => id),
    ['yorkie', 'ginger', 'longhair', 'shiba', 'labradoodle']);
  const breaths = new Set();
  for (let time = 0; time < 5; time += 1 / 15) breaths.add(sampleCafePet('labradoodle', time).lift);
  assert.deepEqual([...breaths].sort(), [0, 1, 2]);
});

test('the Shiba sleeps, rises, shakes through different frames, then lies back down', () => {
  const expected = [
    [0, 'sleep', 0], [7, 'wake', 1], [7.5, 'rise', 2], [8, 'stand', 3],
    [8.25, 'shake', 4], [8.375, 'shake', 5], [8.5, 'shake', 4],
    [9.25, 'settle', 2], [9.75, 'settle', 1], [10.25, 'sleep', 0],
    [34.25, 'shake', 4],
  ];
  for (const [time, state, frame] of expected) {
    const pose = samplePetPose('shiba', time);
    assert.equal(pose.state, state);
    assert.equal(pose.frame, frame);
  }
});

test('the Yorkie stands, opens and closes its mouth for three barks, then settles', () => {
  assert.equal(samplePetPose('yorkie', 0).state, 'sleep');
  assert.equal(samplePetPose('yorkie', 3.5).state, 'wake');
  assert.equal(samplePetPose('yorkie', 4).state, 'stand');
  assert.deepEqual([4.5, 4.75, 5, 5.25, 5.5, 5.75].map(time => samplePetPose('yorkie', time).frame),
    [3, 2, 3, 2, 3, 2]);
  assert.equal(samplePetPose('yorkie', 6.25).state, 'settle');
  assert.equal(samplePetPose('yorkie', 6.5).state, 'sleep');
});

test('pet poses hold between eight-frame ticks and can reuse an existing output object', () => {
  const output = {};
  assert.equal(samplePetPose('shiba', 8.26, output), output);
  const before = { ...output };
  assert.deepEqual(samplePetPose('shiba', 8.36), before);
  assert.notEqual(samplePetPose('shiba', 8.375).frame, before.frame);
  for (const id of ['ginger', 'longhair', 'labradoodle']) {
    assert.equal(samplePetPose(id, 50).state, 'sleep');
    assert.notEqual(samplePetPose(id, 1).breath, samplePetPose(id, 3).breath);
  }
});

test('breathing only lifts upward from the painted rest pose and is still while awake', () => {
  for (const [id, maximum] of [['ginger', 1], ['longhair', 1], ['labradoodle', 2], ['shiba', 1], ['yorkie', 1]]) {
    const lifts = new Set();
    for (let time = 0; time < 3; time += 1 / 8) {
      const pose = samplePetPose(id, time);
      if (pose.state === 'sleep') lifts.add(pose.lift);
    }
    assert.deepEqual([...lifts].sort(), Array.from({ length: maximum + 1 }, (_, index) => index), id);
  }
  assert.equal(samplePetPose('shiba', 8.25).lift, 0);
  assert.equal(samplePetPose('yorkie', 4.75).lift, 0);
});

test('animal mattes keep every pose tile off the surrounding rug, perch and sofa', async () => {
  const scene = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  for (const actor of scene.actors) {
    assert.equal(actor.breathes, true, actor.id);
    assert.ok(actor.coverage.every(value => value > 0.1 && value < 0.6), `${actor.id} coverage ${actor.coverage}`);
    assert.ok(actor.borderPixels.every(value => value === 0), `${actor.id} touches its tile edge`);
    const [top, bottom] = actor.body;
    assert.ok(top >= 3 && bottom < actor.region.height && bottom - top > 20, `${actor.id} body ${actor.body}`);
    assert.ok(actor.revealSeam.slice(1).every(value => value < 8), `${actor.id} reveal seam ${actor.revealSeam}`);
  }
});

test('whole-scene pose tiles keep a shared master grid and bounded texture memory', async () => {
  const scene = JSON.parse(await readFile(new URL('../public/assets/v06/scene.json', import.meta.url), 'utf8'));
  let bytes = 0;
  for (const actor of scene.actors) {
    const file = await readFile(new URL(`../public/assets/v06/${actor.image}`, import.meta.url));
    assert.equal(file.subarray(1, 4).toString(), 'PNG');
    const width = file.readUInt32BE(16);
    const height = file.readUInt32BE(20);
    assert.equal(width, actor.frames * actor.region.width);
    assert.equal(height, actor.region.height);
    assert.equal(file[25], 6, 'The sprite atlas must preserve RGBA transparency.');
    assert.ok(actor.frameMap.every(frame => frame >= 0 && frame < actor.frames));
    assert.ok(actor.region.x + actor.region.width <= scene.width);
    assert.ok(actor.region.y + actor.region.height <= scene.height);
    bytes += width * height * 4;
  }
  assert.ok(bytes < 2 * 1024 * 1024, 'Same-scene pose textures must remain below two MiB.');
});
