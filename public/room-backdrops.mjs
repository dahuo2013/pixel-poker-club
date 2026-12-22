import { seattleBackdrop } from './backdrops/seattle.mjs';
import { venueBackdrop } from './backdrops/venues.mjs';

export { CAFE_PETS, sampleCafePet } from './backdrops/cafe-pets.mjs';

export const BACKDROPS = [
  { id: 'seattle-rain', name: '西雅图雨夜', detail: '猫狗咖啡馆 · 雨幕灯影' },
  { id: 'seattle-sun', name: '西雅图晴天', detail: '猫狗咖啡馆 · 雪山晴空' },
  { id: 'las-vegas', name: '拉斯维加斯赌场', detail: '霓虹喷泉 · 酒廊夜客' },
  { id: 'chengdu', name: '成都麻将馆', detail: '竹影茶香 · 牌友对坐' },
];

export async function loadBackdrop(id) {
  if (id === 'seattle-rain' || id === 'seattle-sun') return seattleBackdrop(id);
  return venueBackdrop(id);
}
