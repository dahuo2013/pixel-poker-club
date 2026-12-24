import { seattleBackdrop } from './backdrops/seattle.mjs';
import { venueBackdrop } from './backdrops/venues.mjs';

export { CAFE_PETS, sampleCafePet } from './backdrops/cafe-pets.mjs';

export const BACKDROPS = [
  { id: 'seattle-rain', name: '西雅图雨夜', detail: '猫狗咖啡馆 · 雨幕灯影' },
  { id: 'seattle-sun', name: '西雅图晴天', detail: '猫狗咖啡馆 · 雪山晴空' },
  { id: 'las-vegas', name: '拉斯维加斯赌场', detail: '霓虹喷泉 · 酒廊夜客' },
  { id: 'chengdu', name: '成都麻将馆', detail: '竹影茶香 · 牌友对坐' },
];

export const backdropPreview = id => `/assets/room/${id}-thumb.png?v=23`;

// Reuse the four painters and their small canvas buffers. Never cache a failed request.
const painters = new Map();
export function loadBackdrop(id) {
  if (!painters.has(id)) {
    const pending = id.startsWith('seattle-') ? seattleBackdrop(id) : venueBackdrop(id);
    painters.set(id, pending);
    pending.catch(() => painters.delete(id));
  }
  return painters.get(id);
}
