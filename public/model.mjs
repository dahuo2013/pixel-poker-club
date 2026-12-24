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

// Saved character 0 is custom; 1–9 follow the rainy-night atlas columns.
export const CHARACTERS = Object.freeze(catalog.CHARACTERS.map(Object.freeze));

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
