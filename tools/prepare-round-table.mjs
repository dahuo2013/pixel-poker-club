// Bake the same projected circle used by seatLayout into a transparent pixel-art texture.
import { deflateSync, crc32 } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { TABLE, ROOM_HEIGHT } from '../public/room-layout.mjs';

function chunk(name, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(name, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

const wood = ['#170d0c', '#301410', '#512416', '#70351c', '#924923', '#c47538', '#eaa653'];
const leather = ['#170e10', '#2c1615', '#43201a', '#582d20', '#703a26', '#905031', '#ad704a'];
const brass = ['#4b2915', '#a6642c', '#d99d4e', '#f7ce7a'];
const baize = ['#062923', '#08392c', '#094535', '#0d503a', '#105f41', '#166e48',
  '#1d7b4e', '#248954', '#2e925a', '#3e9d62'];
const clamp = (n, max) => Math.min(max, Math.max(0, n));
const sample = (palette, n) => palette[clamp(Math.floor(n), palette.length - 1)];

function surface(x, y, radius, grain, rim) {
  const theta = Math.atan2(y, x);
  const light = 0.6 - 0.38 * y - 0.12 * x;
  const edge = (1 - radius) * 100 * rim;
  if (edge < 0.7) return wood[0];
  if (edge < 3.6) {
    const vein = Math.sin(12 * edge + 2 * Math.sin(theta * 24));
    return sample(wood, 1 + 3 * light + vein * 0.52 + grain);
  }
  if (edge < 4.4) return sample(brass, light * 4);
  if (edge < 10.5) {
    const arch = Math.sin((edge - 4.4) * Math.PI / 6.1);
    if (Math.cos(theta * 16) > 0.999) return leather[1];
    if (edge > 8.7 && edge < 9.25 && Math.cos(theta * 190) > 0) return leather[5];
    return sample(leather, 1 + 3 * arch + light * 1.8 + grain * 0.7);
  }
  if (edge < 11.3) return wood[0];
  if (edge < 14.6) {
    const diamond = Math.abs(Math.sin(12 * theta)) * 8 + Math.abs(edge - 13);
    if (diamond < 1.3) return brass[3];
    if (edge > 14) return sample(brass, 1 + light * 2);
    return sample(wood, 2 + light * 1.8 + grain + Math.sin(edge * 9 + theta * 7) * 0.6);
  }
  if (edge < 15.3) return wood[0];
  if (Math.abs(radius - 0.79) < 0.004) return '#80ac86';
  const lightPool = Math.exp(-1.45 * (x * x + (y + 0.62) ** 2));
  const shade = Math.max(0, 22 - edge) * 0.6;
  return sample(baize, 2.8 + 4.6 * lightPool - shade + grain * 0.6);
}

function paintTable({ width, cx, cy, rx, ry, rim }) {
  const w = width / 2, h = ROOM_HEIGHT / 2;
  const rows = Buffer.alloc((4 * w + 1) * h);
  let seed = 317;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (2 * i + 1 - cx) / rx, y = (2 * j + 1 - cy) / ry;
    const radius = Math.hypot(x, y);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = (seed / 4294967296 - 0.5) * 0.62 + ((i + j) % 2 - 0.5) * 0.35;
    let color;
    if (radius <= 1) color = surface(x, y, radius, grain, rim);
    else if (y > 0 && Math.hypot(x, y - 0.095) <= 1) {
      color = sample(wood, 0.6 + 2 * y + grain - Math.cos(radius * 210) * 0.45);
    } else continue;
    rows.writeUInt32BE(parseInt(color.slice(1) + 'ff', 16), j * (4 * w + 1) + 1 + i * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header.set([8, 6], 8);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  return png;
}

await writeFile(new URL('../public/assets/room/low-table.png', import.meta.url), paintTable(TABLE));
