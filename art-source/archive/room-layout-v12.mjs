// Geometry of the first-person poker room artwork, in its 1280×720 logical pixel grid.
// Pure data and math so it can be unit-tested without a browser.

export const ROOM_WIDTH = 1280;
export const ROOM_HEIGHT = 720;
export const ROOM_ASPECT = ROOM_WIDTH / ROOM_HEIGHT;

// Outer edge of the padded rail, traced from the art (left half mirrored about x = 636.5).
const RAIL_LEFT = [
  [637, 351], [560, 354], [500, 359], [440, 373], [382, 400], [340, 425], [305, 450],
  [265, 475], [228, 500], [195, 530], [165, 560], [150, 600], [145, 650], [140, 720],
];
export const ROOM_TABLE_OUTLINE = [
  ...RAIL_LEFT,
  ...RAIL_LEFT.slice().reverse().map(([x, y]) => [1273 - x, y]),
];

export const ROOM_WINDOWS = [[220, 8, 160, 320], [392, 8, 495, 320], [899, 8, 160, 320]];
export const ROOM_LAMP = [584, 0, 110, 94];
export const ROOM_WATERLINE = 264;
export const ROOM_CENTER = { x: 637, y: 505 };
export const ROOM_BOARD = { x: 637, y: 512 };
export const ROOM_POT = { x: 637, y: 462 };

// Seat 0 is the first-person player; the rest run clockwise from the near-left corner, matching
// the server's seat order (left of the player, around the far end, back down the right side).
export const ROOM_SEATS = [
  { x: 637, y: 676, side: 'hero' },
  { x: 178, y: 543, side: 'left' },
  { x: 296, y: 456, side: 'left' },
  { x: 395, y: 392, side: 'left' },
  { x: 505, y: 358, side: 'far' },
  { x: 637, y: 351, side: 'far' },
  { x: 768, y: 358, side: 'far' },
  { x: 878, y: 392, side: 'right' },
  { x: 977, y: 456, side: 'right' },
  { x: 1095, y: 543, side: 'right' },
];

// Portrait screens cannot show the whole table at a readable size, so seats sit in a ring
// over the art instead; the backdrop is still the same room, cropped around the table.
export const PORTRAIT_ASPECT = 0.75;
const PORTRAIT_SEATS = [
  [50, 90], [13, 69], [10, 50], [17, 32], [33, 21], [50, 17], [67, 21], [83, 32], [90, 50], [87, 69],
];

// Near things are large and far things are small: scale grows from the far rail to the near rail.
export function depthScale(y) {
  const t = Math.min(1, Math.max(0, (y - 351) / (560 - 351)));
  return Number((0.62 + t * 0.46).toFixed(3));
}

function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Converts an art-space point to percentages of a box with the given aspect ratio when the art
// is drawn with object-fit: cover centred on the table.
export function projectToBox(x, y, aspect) {
  if (aspect >= ROOM_ASPECT) {
    const scale = 1 / ROOM_WIDTH;
    const offsetY = (1 / aspect - ROOM_HEIGHT * scale) / 2;
    return { left: x * scale * 100, top: (offsetY + y * scale) * aspect * 100 };
  }
  const scale = 1 / aspect / ROOM_HEIGHT;
  const offsetX = (1 - ROOM_WIDTH * scale) / 2;
  return { left: (offsetX + x * scale) * 100, top: y / ROOM_HEIGHT * 100 };
}

function round(value) {
  return Number(value.toFixed(2));
}

// A seated figure is the avatar cropped to head, torso and arms (48x62 sprite pixels), drawn
// FIGURE_WIDTH art pixels wide at depth scale 1. Its bottom FIGURE_SINK share sits below the rail,
// where the table-front layer hides it. Portrait screens draw figures PORTRAIT_FIGURE times smaller.
export const FIGURE_WIDTH = 150;
export const FIGURE_HEIGHT = FIGURE_WIDTH * 62 / 48;
export const FIGURE_SINK = 0.15;
export const PORTRAIT_FIGURE = 0.62;

// Pre-drawn characters sit in seated poses that face the table centre. A pose sprite is drawn
// POSE_ART_HEIGHT art pixels tall at depth scale 1 and only its waist (POSE_SINK) dips below the rail.
// Right-side seats reuse the right-facing poses mirrored.
export const POSE_ART_HEIGHT = 180;
export const POSE_SINK = 0.07;
export const SEAT_POSES = Object.freeze([
  null,
  { pose: 'profile', mirror: false }, { pose: 'quarter', mirror: false }, { pose: 'quarter', mirror: false },
  { pose: 'front', mirror: false }, { pose: 'front', mirror: false }, { pose: 'front', mirror: false },
  { pose: 'quarter', mirror: true }, { pose: 'quarter', mirror: true }, { pose: 'profile', mirror: true },
]);

const projectWide = point => {
  const { left, top } = projectToBox(point.x, point.y, ROOM_ASPECT);
  return { left: round(left), top: round(top) };
};

function portraitSeat(relative, side) {
  if (side === 'hero') {
    return {
      side, scale: 1,
      label: { left: 20, top: 90 }, cards: { left: 50, top: 87 }, bet: { left: 50, top: 74 },
      dealer: { left: 68, top: 78 }, head: { left: 20, top: 86 },
    };
  }
  const [left, top] = PORTRAIT_SEATS[relative];
  const scale = round(0.78 + (top - 17) / (69 - 17) * 0.22);
  const height = FIGURE_HEIGHT * PORTRAIT_FIGURE * scale / ROOM_HEIGHT * 100;
  const toward = t => ({ left: round(left + (50 - left) * t), top: round(top + (51 - top) * t) });
  return {
    side, scale,
    figure: { left, top: round(top + 2) },
    label: { left, top: round(top + 1) },
    cards: toward(0.32), bet: toward(0.5), dealer: toward(0.42),
    head: { left: round(left + 6 * scale), top: round(top + 2 - height * 0.8) },
  };
}

// Everything the room view needs to place one seat: where the player figure sits, where the
// nameplate, face-down cards, bet chips and dealer button go, and how large each should be.
// Far-end plates float above the players' heads because the far felt is too shallow for them.
// figure.height (art px at scale 1) and figure.sink describe the sprite that will sit in the seat.
export function seatLayout(relative, mode, figure = {}) {
  const seat = ROOM_SEATS[relative];
  if (mode === 'portrait') return portraitSeat(relative, seat.side);
  if (seat.side === 'hero') {
    return {
      side: 'hero', scale: 1,
      label: projectWide({ x: 455, y: 660 }), cards: projectWide({ x: 637, y: 672 }),
      bet: projectWide({ x: 637, y: 580 }), dealer: projectWide({ x: 732, y: 598 }),
      head: projectWide({ x: 455, y: 652 }),
    };
  }
  const scale = depthScale(seat.y);
  const rail = { x: seat.x, y: seat.y };
  const outward = seat.side === 'left' ? -1 : seat.side === 'right' ? 1 : 0;
  const posed = Boolean(figure.height);
  const height = (figure.height || FIGURE_HEIGHT) * scale;
  const width = posed ? height * 0.8 : FIGURE_WIDTH * scale;
  // Posed players are anchored on the head: their body sits just outside the rail and their arms reach in.
  const figureX = seat.x + outward * (posed ? 16 : 22) * scale;
  const bottom = seat.y + height * (figure.sink ?? FIGURE_SINK);
  const headTop = bottom - height * 0.86;
  const far = seat.side === 'far';
  const cards = lerp(rail, ROOM_CENTER, far ? 0.2 : 0.3);
  const length = Math.hypot(ROOM_CENTER.x - rail.x, ROOM_CENTER.y - rail.y);
  const across = { x: -(ROOM_CENTER.y - rail.y) / length, y: (ROOM_CENTER.x - rail.x) / length };
  const turn = seat.side === 'right' ? -1 : 1;
  return {
    side: seat.side, scale,
    figure: projectWide({ x: figureX, y: bottom }),
    label: projectWide(far ? { x: seat.x, y: headTop - 4 }
      : posed ? { x: seat.x + outward * 34 * scale, y: seat.y + 28 * scale }
      : { x: seat.x + outward * 6 * scale, y: seat.y + 4 * scale }),
    cards: projectWide(cards),
    bet: projectWide(lerp(rail, ROOM_CENTER, far ? 0.42 : 0.47)),
    dealer: projectWide({ x: cards.x + across.x * 36 * scale * turn, y: cards.y + across.y * 36 * scale * turn }),
    head: projectWide({ x: figureX + width * (posed ? 0.2 : 0.34), y: headTop + height * 0.18 }),
  };
}

export function boardLayout(mode) {
  if (mode === 'portrait') return { board: { left: 50, top: 55 }, pot: { left: 50, top: 44.5 }, result: { left: 50, top: 66 } };
  return { board: projectWide(ROOM_BOARD), pot: projectWide(ROOM_POT), result: projectWide({ x: 637, y: 578 }) };
}
function clipPath(points) {
  return `polygon(${points.map(([x, y]) => `${round(x / ROOM_WIDTH * 100)}% ${round(y / ROOM_HEIGHT * 100)}%`).join(', ')})`;
}

// The table outline pulled inset art pixels toward the table centre.
export function tableInset(inset) {
  return ROOM_TABLE_OUTLINE.map(([x, y]) => {
    const dx = ROOM_CENTER.x - x, dy = ROOM_CENTER.y - y;
    const length = Math.hypot(dx, dy) || 1;
    return [x + dx / length * inset, y + dy / length * inset];
  });
}

// CSS clip-path for the table-front layer that hides the lower bodies of players behind the rail.
export function tableClipPath() {
  return clipPath(ROOM_TABLE_OUTLINE);
}

// Players' forearms and hands rest on the table, in front of it. A second copy of every figure is
// drawn above the table-front layer, clipped to the table minus its outer rim, so hands on the felt
// stay visible while the waist, which is below the table top, stays hidden behind the rim.
export const ARM_INSET = 10;
export function armsClipPath() {
  return clipPath(tableInset(ARM_INSET));
}

export function pointInTable(x, y) {
  let inside = false;
  const points = ROOM_TABLE_OUTLINE;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const [xi, yi] = points[index];
    const [xj, yj] = points[previous];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
