import { cycle, dot } from './paint.mjs';

const { cos, round } = Math;
const POSES = ['sleep', 'drowsy', 'awake', 'action'];
const repeat = (count, ...steps) => Array.from({ length: count }, () => steps).flat();

// Each atlas row holds one pet's sleep, drowsy, awake and action poses at the same scene position.
// `body` is the opaque [top, bottom) span of a pose; breathing lifts it from the paws upward.
// After `wake` seconds and then once per `cycle`, the pet plays `script` and goes back to sleep.
export const CAFE_PETS = [
  { id: 'ginger', name: '橘猫', x: 72, y: 29, width: 49, height: 31, row: 0,
    breath: 1, period: 3.4, wake: 8, cycle: 37,
    body: { sleep: [14, 29], drowsy: [11, 29], awake: [8, 30], action: [1, 30] },
    script: [['drowsy', 1], ['awake', 2.4], ['action', 1.5], ['awake', 2.6], ['drowsy', 1.1]] },
  { id: 'longhair', name: '黑白长毛猫', x: 99, y: 78, width: 46, height: 37, row: 31,
    breath: 1, period: 3.9, wake: 14, cycle: 41,
    body: { sleep: [8, 34], drowsy: [6, 33], awake: [2, 36], action: [1, 36] },
    script: [['drowsy', 0.9], ['awake', 1.6], ...repeat(4, ['action', 0.4], ['awake', 0.3]), ['awake', 1.9], ['drowsy', 1]] },
  { id: 'shiba', name: '赤柴犬', x: 254, y: 132, width: 69, height: 46, row: 68,
    breath: 1, period: 3.6, wake: 21, cycle: 47,
    body: { sleep: [15, 44], drowsy: [14, 44], awake: [5, 44], action: [1, 45] },
    script: [['drowsy', 1.1], ['awake', 3.2], ['action', 1.6], ['awake', 2.4], ['drowsy', 1.2]] },
  { id: 'labradoodle', name: '浅米色 Labradoodle', x: 356, y: 136, width: 88, height: 47, row: 114,
    breath: 2, period: 4.4, wake: 29, cycle: 53,
    body: { sleep: [10, 42], drowsy: [9, 42], awake: [6, 42], action: [1, 46] },
    script: [['drowsy', 1.5], ['awake', 2.8], ['action', 1.8], ['awake', 2.2], ['drowsy', 1.6]] },
  { id: 'yorkie', name: '约克夏', x: 489, y: 135, width: 46, height: 37, row: 161,
    breath: 1, period: 2.9, wake: 3, cycle: 31,
    body: { sleep: [17, 35], drowsy: [14, 35], awake: [7, 35], action: [1, 36] },
    script: [['drowsy', 0.7], ['awake', 1.3], ...repeat(3, ['action', 0.25], ['awake', 0.2]), ['awake', 0.6],
      ...repeat(2, ['action', 0.25], ['awake', 0.2]), ['awake', 1.8], ['drowsy', 0.8]] },
];
const PET_BY_ID = new Map(CAFE_PETS.map(pet => [pet.id, pet]));

export function sampleCafePet(id, seconds) {
  const pet = PET_BY_ID.get(id);
  if (!pet) throw new Error(`Unknown café pet: ${id}`);
  let local = ((seconds - pet.wake) % pet.cycle + pet.cycle) % pet.cycle;
  let pose = 'sleep';
  for (const [name, duration] of pet.script) {
    if (local < duration) {
      pose = name;
      break;
    }
    local -= duration;
  }
  // Slow, deep breaths while asleep, shallow ones while dozing, none while alert.
  const depth = pose === 'sleep' ? pet.breath : pose === 'drowsy' ? 1 : 0;
  const lift = round(depth * (0.5 - 0.5 * cos(cycle * seconds / pet.period + pet.wake)));
  return { pose, lift };
}

// Rows move up in proportion to their height above the paws, so the pet swells without sliding.
function breathing(atlas, cache, pet, pose, lift) {
  const key = `${pet.id}:${pose}:${lift}`;
  let canvas = cache.get(key);
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.width = pet.width;
  canvas.height = pet.height;
  const local = canvas.getContext('2d');
  local.imageSmoothingEnabled = false;
  const [top, bottom] = pet.body[pose];
  const column = POSES.indexOf(pose) * pet.width;
  const shift = row => round(lift * Math.min(1, Math.max(0, (bottom - row) / (bottom - top))));
  for (let row = 0; row < pet.height; row++) {
    const from = row - shift(row), to = row + 1 - shift(row + 1);
    if (to > from) local.drawImage(atlas, column, pet.row + row, pet.width, 1, 0, from, pet.width, to - from);
  }
  cache.set(key, canvas);
  return canvas;
}

function outlined(ctx, fill, x, y, width, height = 1) {
  dot(ctx, '#2c1a14', x - 1, y - 1, width + 2, height + 2);
  dot(ctx, fill, x, y, width, height);
}

export function drawCafePets(ctx, atlas, cache, time, night) {
  for (const pet of CAFE_PETS) {
    const { pose, lift } = sampleCafePet(pet.id, time);
    if (lift) {
      ctx.drawImage(breathing(atlas, cache, pet, pose, lift), pet.x, pet.y);
    } else {
      const column = POSES.indexOf(pose) * pet.width;
      ctx.drawImage(atlas, column, pet.row, pet.width, pet.height, pet.x, pet.y, pet.width, pet.height);
    }
    if (pet.id === 'yorkie' && pose === 'action') {
      // Bark marks on both sides of the Yorkie's head.
      const color = night ? '#ffe9a8' : '#fffdf0';
      for (const side of [-1, 1]) {
        const x = pet.x + 27 + side * 15;
        outlined(ctx, color, x + (side > 0 ? 0 : -2), pet.y + 4, 3);
        outlined(ctx, color, x + side * 2 + (side > 0 ? 0 : -3), pet.y + 8, 4);
        outlined(ctx, color, x + (side > 0 ? 0 : -2), pet.y + 12, 3);
      }
    }
  }
}
