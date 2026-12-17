const COLORS = [
  ['#d54235', '#8e2019'], ['#367ddd', '#1c4a94'], ['#2fa361', '#175b34'],
  ['#efb834', '#a66a1a'], ['#854fbc', '#4f2d77'],
];
const MAX_STACKS = 5, MAX_HEIGHT = 9;

// Preserve blind-sized differences around zero and the starting stack.
export function chipStacks(amount) {
  if (!(amount > 0)) return [];
  const pieces = amount <= 100 ? Math.ceil(amount / 10)
    : amount < 950 ? 10 + Math.floor((amount - 100) / 70)
    : amount < 1000 ? 22 + Math.floor((amount - 950) / 10)
    : 27 + Math.floor(18 * Math.log10(amount / 1000));
  const n = Math.min(MAX_STACKS * MAX_HEIGHT, pieces);
  const count = Math.ceil(n / MAX_HEIGHT);
  return Array.from({ length: count }, (_, i) => ({
    count: i === 0 ? n - (count - 1) * MAX_HEIGHT : MAX_HEIGHT,
  }));
}

const sprites = new Map();
function chip(index) {
  if (sprites.has(index)) return sprites.get(index);
  const sprite = document.createElement('canvas');
  sprite.width = 29;
  sprite.height = 17;
  const ctx = sprite.getContext('2d');
  const [face, edge] = COLORS[index];
  for (let j = -6; j <= 10; j++) {
    for (let i = -14; i <= 14; i++) {
      const r = Math.hypot(i / 14, j / 6);
      const side = Math.hypot(i / 14, Math.max(0, j - 4) / 6);
      if (r > 1 && (j < 0 || side > 1)) continue;
      const angle = Math.atan2(r <= 1 ? j / 6 : Math.sqrt(1 - (i / 14) ** 2), i / 14);
      const stripe = Math.cos(angle * 8) > 0.25;
      ctx.fillStyle = r <= 1
        ? r > .94 ? '#1a1120' : r < .52 || stripe && r > .64 ? '#fffae9' : face
        : side > .91 ? '#211420' : stripe ? '#cec8ba' : edge;
      ctx.fillRect(i + 14, j + 6, 1, 1);
    }
  }
  sprites.set(index, sprite);
  return sprite;
}

export function paintChips(canvas, amount) {
  const pot = canvas.classList.contains('pot-chips');
  const stacks = chipStacks(amount);
  const spacing = pot ? 25 : 20;
  canvas.width = pot ? 32 + Math.max(0, stacks.length - 1) * spacing : 110;
  canvas.height = 60;
  canvas.dataset.stacks = stacks.length;
  canvas.dataset.pieces = stacks.reduce((total, stack) => total + stack.count, 0);
  const ctx = canvas.getContext('2d');
  stacks.forEach(({ count }, i) => {
    const x = Math.round((canvas.width - 29) / 2 + (i - (stacks.length - 1) / 2) * spacing);
    const base = 42 - (i % 2);
    ctx.fillStyle = '#12080482';
    ctx.beginPath();
    ctx.ellipse(x + 16, base + 12, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let level = 0; level < count; level++) {
      const color = pot ? (i + Math.floor(level / 3)) % COLORS.length : i;
      ctx.drawImage(chip(color), x, base - level * 5);
    }
  });
}
