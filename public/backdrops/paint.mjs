const root = '/assets/room/';
const { round, PI } = Math;
export const cycle = PI * 2;

export async function texture(name) {
  const image = new Image();
  image.src = `${root}${name}.png`;
  await image.decode();
  return image;
}

// All positions are in the same 640-pixel-wide space as the felt texture.
export function dot(ctx, color, x, y, width = 1, height = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(round(x), round(y), width, height);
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
