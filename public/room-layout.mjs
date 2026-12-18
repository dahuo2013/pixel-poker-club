export const ROOM_HEIGHT = 720;
export const CHARACTER_PIXEL = 1.5;
export const FELT_MARGIN = 18;
export const TABLE = { width: 1280, cx: 640, cy: 719, rx: 910, ry: 261, rim: 3.6 };

export function railY(x) {
  const { cx, cy, rx, ry } = TABLE;
  return cy - ry * Math.sqrt(1 - ((x - cx) / rx) ** 2);
}

// Left half, nearest first: seat, height, card pair, button. Right seats mirror these.
const classic = [
  [191, 158, [206, 594], [290, 608]],
  [437, 125, [373, 562], [408, 626]],
];
const compact = [
  [135, 151, [145, 590], [222, 613]],
  [257, 139, [268, 565], [312, 616]],
  [389, 126, [385, 548], [387, 603]],
  [518, 114, [486, 536], [424, 595]],
];
const center = [640, 116, [640, 530], [856, 616]];

function project([x, y], mirror = false) {
  const left = x / TABLE.width * 100;
  return { left: mirror ? 100 - left : left, top: y / ROOM_HEIGHT * 100 };
}

export function seatLayout(index, opponents) {
  if (index === 0) return {
    side: 'hero', scale: 1, cards: project([640, 758]), bet: project([834, 660]),
    dealer: project([443, 667]), head: project([640, 620]),
  };

  const middle = 2 * index === opponents + 1;
  const mirror = 2 * index > opponents + 1;
  const rank = Math.min(index, opponents + 1 - index) - 1;
  const pairs = Math.floor(opponents / 2);
  const slots = opponents > 4 ? compact : classic;
  const slot = pairs === 1 ? 1 : pairs === 2 && opponents > 4 ? rank * 2 : pairs === 3 ? [0, 2, 3][rank] : rank;
  const [x, height, cards, dealer] = middle ? center : slots[slot];
  const rail = railY(x);
  const at = xy => project(xy, mirror);
  const top = rail - height * 0.8;
  const figure = at([x, rail + height * 0.2]);
  return {
    side: middle ? 'far' : mirror ? 'right' : 'left', mirror, height, rail,
    scale: height / 135, near: !middle && slot === 0,
    figure, label: at([x, top - 40]),
    head: at([x, top - 79]), cards: at(cards), bet: figure, dealer: at(dealer),
  };
}

export function boardLayout() {
  return { board: project([640, 611]), pot: project([640, 579]), result: project([640, 148]) };
}
