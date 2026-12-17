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

export const DEFAULT_AVATAR = Object.freeze({
  character: 1,
  skin: 1,
  face: 0,
  eyes: 0,
  brows: 0,
  mouth: 0,
  hair: 0,
  hairColor: 0,
  outfit: 0,
  outfitColor: 0,
  glasses: 1,
  hat: 0,
});

export const AVATAR_LIMITS = Object.freeze({
  character: CHARACTERS.length + 1,
  skin: 8, face: 4, eyes: 5, brows: 4, mouth: 4,
  hair: 6, hairColor: 8, outfit: 4, outfitColor: 8, glasses: 4, hat: 3,
});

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

export const SUITS = ['♣', '♦', '♥', '♠'];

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

export function formatChips(value) {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

// What the player is drawing to with the flop or turn out: four to a flush, or four to a straight.
export function drawHint(cards, board) {
  if (cards.length !== 2 || cards.some(card => card === null || card === undefined) || board.length < 3 || board.length > 4) return '';
  const all = [...cards, ...board];
  const suits = [0, 0, 0, 0];
  for (const card of all) suits[Math.floor(card / 13)]++;
  const hints = [];
  if (suits.some(count => count === 4)) hints.push('同花听牌');
  const ranks = new Set(all.map(card => card % 13 + 2));
  if (ranks.has(14)) ranks.add(1);
  let open = false, inside = false, made = false;
  for (let low = 1; low <= 10; low++) {
    const missing = [0, 1, 2, 3, 4].filter(step => !ranks.has(low + step));
    if (!missing.length) made = true;
    else if (missing.length === 1) {
      if ((missing[0] === 0 && low + 5 <= 14) || (missing[0] === 4 && low >= 2)) open = true;
      else inside = true;
    }
  }
  if (!made && open) hints.push('两头顺听牌');
  else if (!made && inside) hints.push('卡顺听牌');
  return hints.join(' · ');
}
