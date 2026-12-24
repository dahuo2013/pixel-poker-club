import { loadGameImage } from '../game-image.mjs';

export { pixelRect as dot } from '../game-image.mjs';
export const cycle = Math.PI * 2;

export function texture(name, width = 640, height = 270) {
  return loadGameImage(`/assets/room/${name}.png`, width, height);
}

export function glow(ctx, x, y, radius, color, intensity) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, color + '00');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = intensity;
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}
