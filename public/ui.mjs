import { CELL, STAGE } from './actor-art.mjs';
import { hasCharacterAtlas } from './characters.mjs';
import { cardInfo } from './model.mjs';
import { renderAvatar } from './pixel.mjs';

export const $ = selector => document.querySelector(selector);
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

const chipFormat = new Intl.NumberFormat('zh-CN');
export const formatChips = value => chipFormat.format(value || 0);

export function miniCards(cards, isWinning) {
  return cards.map(card => {
    if (card == null) return '<i class="night-card">?</i>';
    const { label, suit, red } = cardInfo(card);
    return `<i class="night-card${red ? ' red' : ''}${isWinning?.(card) ? ' winning-card' : ''}">${label}${suit}</i>`;
  }).join('');
}

export function actorMarkup(player, className, { guest, mirror } = {}) {
  const skin = guest ? `data-guest="${guest}"` : `data-career="${escape(player.role)}"`;
  return `<canvas class="${className}" width="${STAGE.width}" height="${STAGE.height}" aria-hidden="true"
    data-actor="${escape(player.id)}" ${skin} data-mirror="${mirror ? 1 : 0}"></canvas>`;
}

export function avatarMarkup(avatar, className = '', { full = false, face = false, seated = false } = {}) {
  const cell = seated && avatar?.character > 0 && hasCharacterAtlas() && [CELL.width, CELL.height];
  const [width, height] = cell || [face ? 228 : 144, full ? 228 : face ? 228 : seated ? 186 : 144];
  return `<canvas class="avatar-canvas ${avatar?.character > 0 ? 'is-character' : ''} ${className}" width="${width}" height="${height}"
    data-avatar="${encodeURIComponent(JSON.stringify(avatar))}" ${full ? 'data-full' : ''} ${face ? 'data-face' : ''} ${seated ? 'data-seated' : ''} aria-hidden="true"></canvas>`;
}

export function paintAvatars(root = document) {
  root.querySelectorAll('canvas[data-avatar]').forEach(canvas => {
    renderAvatar(canvas, JSON.parse(decodeURIComponent(canvas.dataset.avatar)), {
      full: canvas.hasAttribute('data-full'), face: canvas.hasAttribute('data-face'),
    });
  });
}
