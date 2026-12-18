import { characterFrame } from './characters.mjs';
import { renderAvatar } from './pixel.mjs';

export const $ = selector => document.querySelector(selector);
export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function formatChips(value) {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

export function avatarMarkup(avatar, className = '', { full = false, face = false, seated = false } = {}) {
  const cell = seated && avatar?.character > 0 && characterFrame();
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
