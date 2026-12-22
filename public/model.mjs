async function loadCatalog() {
  const url = new URL('../shared/catalog.json', import.meta.url);
  // Node-based art tools read the file directly; browsers need no JSON import attributes.
  if (url.protocol === 'file:') return (await import(url.href, { with: { type: 'json' } })).default;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法加载游戏配置：HTTP ${response.status}`);
  return response.json();
}

const catalog = await loadCatalog();

export const { DEFAULT_AVATAR, AVATAR_LIMITS, SUITS, ULTIMATE_COST, BOT_LEVELS, SKILL_BUDGET_BB,
  CAREERS, EVENTS, EVOLUTIONS, PATHS, MATCH_LENGTH } = catalog;
export const roleOf = id => CAREERS.find(role => role.id === id);

export const COLORS = {
  skin: ['#f7d8b5', '#efbe94', '#daa077', '#bd815c', '#9c6248', '#744735', '#53382e', '#e3b5a2'],
  hair: ['#242330', '#49322d', '#80513a', '#bd8050', '#e9c574', '#e99ab1', '#81beb9', '#d2d7df'],
  outfit: ['#df8a49', '#4baca6', '#d77f9d', '#7c83bc', '#d5c7a6', '#466082', '#784a64', '#3b4655'],
};

// Original café regulars drawn to match the rainy-night café. avatar.character stores index + 1;
// 0 keeps the custom pixel avatar. The order must match tools/prepare-characters.ps1.
export const CHARACTERS = Object.freeze([
  Object.freeze({ id: 'photographer', name: '小雨', title: '街头摄影师', blurb: '刚从雨里进来，相机还挂在胸前。' }),
  Object.freeze({ id: 'barista', name: '阿哲', title: '咖啡师', blurb: '店里的咖啡师，下班后的第一杯拿铁留给牌桌。' }),
  Object.freeze({ id: 'captain', name: '老海', title: '退休渡轮船长', blurb: '开了三十年渡轮，窗外那条航线他闭着眼都认得。' }),
  Object.freeze({ id: 'nurse', name: '林夏', title: '夜班护士', blurb: '下了夜班顺路来坐坐，打牌比谁都冷静。' }),
  Object.freeze({ id: 'musician', name: '奥蒂斯', title: '独立乐手', blurb: '吉他背在身后，赢了会哼两句。' }),
  Object.freeze({ id: 'bookseller', name: '玛格丽特', title: '旧书店老板', blurb: '隔壁旧书店的主人，记牌比记书名还准。' }),
  Object.freeze({ id: 'cardplayer', name: '老K', title: '雨夜牌客', blurb: '风衣还湿着，指间总在转一枚铜筹码。' }),
  Object.freeze({ id: 'student', name: '普丽娅', title: '熬夜大学生', blurb: '写代码写到打烊，拿到好牌藏不住笑。' }),
]);

export function sanitizeAvatar(value) {
  const result = {};
  for (const [key, count] of Object.entries(AVATAR_LIMITS)) {
    const number = value?.[key];
    result[key] = Number.isInteger(number) && number >= 0 && number < count
      ? number : DEFAULT_AVATAR[key];
  }
  return result;
}

export function sanitizeName(value) {
  const name = typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) : '';
  return name || '像素旅人';
}

export function cardInfo(card) {
  const rank = card % 13 + 2;
  const suit = Math.floor(card / 13);
  return {
    rank,
    label: ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[rank] || String(rank),
    suit: SUITS[suit],
    red: suit === 1 || suit === 2,
  };
}
