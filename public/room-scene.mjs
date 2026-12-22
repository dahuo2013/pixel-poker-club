import { COLORS } from './model.mjs';
import { BACKDROPS, loadBackdrop } from './room-backdrops.mjs';
import { CHARACTER_PIXEL, ROOM_HEIGHT, TABLE } from './room-layout.mjs';

// Keep decoded assets across websocket renders. The table's alpha is the only occlusion mask.
export class RoomScene {
  constructor(scene, initial) {
    this.scene = scene;
    this.background = document.createElement('canvas');
    this.background.width = TABLE.width / CHARACTER_PIXEL;
    this.background.height = ROOM_HEIGHT * 0.75 / CHARACTER_PIXEL;
    this.ctx = this.background.getContext('2d', { alpha: false });
    this.draw = time => this.paint?.(this.ctx, time);
    this.setBackdrop(initial);
  }

  async setBackdrop(id) {
    const choice = BACKDROPS.find(item => item.id === id) || BACKDROPS[0];
    this.requested = choice;
    if (choice === this.selected) return true;
    try {
      const paint = await loadBackdrop(choice.id);
      if (this.requested !== choice) return false;
      delete this.background.dataset.ferryX;
      paint(this.ctx, this.scene.elapsed);
      this.paint = paint;
      this.selected = choice;
      this.sync();
      return true;
    } catch (error) {
      if (this.requested !== choice) return false;
      console.error('Room background failed to load:', error);
      if (!this.selected && choice !== BACKDROPS[0]) return this.setBackdrop(BACKDROPS[0].id);
      if (!this.selected) {
        this.backgroundFailed = true;
        this.sync();
      }
      return false;
    }
  }

  loadTable() {
    const table = this.table = new Image();
    table.alt = '';
    table.draggable = false;
    table.src = '/assets/room/low-table.png';
    this.status = 'loading';
    table.decode().then(() => {
      if (this.table !== table) return;
      this.status = 'ready';
      this.sync();
    }).catch(error => {
      if (this.table !== table) return;
      this.status = 'error';
      this.sync();
      console.error('Room art failed to load:', error);
    });
  }

  mount(host) {
    this.host = host;
    if (!this.table) this.loadTable();
    host.querySelector('.room-background').prepend(this.background);
    host.querySelector('.room-table').prepend(this.table);
    host.querySelector('.arm-layer').style.maskImage = `url("${this.table.src}")`;
    this.setActive(true);
  }

  setActive(active) {
    this.active = active && Boolean(this.host);
    this.scene.setRoomRenderer(this.active ? this.draw : null);
    this.sync();
    if (!active && !this.host?.isConnected) {
      this.background.remove();
      this.table.remove();
      this.host = null;
    }
  }

  sync() {
    if (!this.host) return;
    this.host.dataset.roomStatus = this.status !== 'ready' ? this.status
      : this.selected ? 'ready' : this.backgroundFailed ? 'error' : 'loading';
    if (this.selected && this.host.dataset.backdrop !== this.selected.id) {
      this.host.dataset.backdrop = this.selected.id;
      const control = this.host.closest('.room-view').querySelector('[data-action="backdrops"]');
      control.title = `切换背景 · ${this.selected.name}`;
      control.querySelector('span').textContent = this.selected.name;
    }
    this.host.dataset.roomMotion = !this.active || document.hidden ? 'hidden'
      : this.scene.paused ? 'paused' : 'playing';
  }
}

// Custom avatars use the original 48 x 62 pixel grid and the player's palette.
function customHands(ctx, avatar, side) {
  ctx.save();
  ctx.scale(3, 3);
  const rect = (color, ...args) => { ctx.fillStyle = color; ctx.fillRect(...args); };
  const sleeve = COLORS.outfit[avatar.outfitColor];
  for (const mirror of [false, true]) {
    ctx.save();
    if (mirror) { ctx.translate(48, 0); ctx.scale(-1, 1); }
    const hand = side === 'far' ? 16 : (side === 'left') !== mirror ? 24 : 8;
    rect('#19151b', 6, 40, 7, 17);
    rect('#19151b', 7, 50, hand - 5, 8);
    rect(sleeve, 7, 41, 5, 15);
    rect(sleeve, 8, 51, hand - 7, 6);
    rect('#211313', hand, 51, 8, 7);
    rect(COLORS.skin[avatar.skin], hand + 1, 52, 6, 5);
    rect('#683b2f', hand + 4, 55, 3, 1);
    ctx.restore();
  }
  ctx.restore();
}

// Upper contours of sleeves and knuckles in unmirrored sprite percentages.
const sleeves = {
  bookseller: [[0,58],[20,68],[40,80],[56,76],[68,65],[78,51],[100,43]],
  photographer: [[0,58],[24,61],[40,70],[45,86],[58,86],[68,66],[78,50],[100,42]],
  captain: [[0,59],[18,68],[40,86],[55,84],[65,79],[73,66],[80,44],[100,43]],
  barista: [[0,57],[22,66],[40,83],[59,76],[65,53],[71,43],[100,43]],
  nurse: [[0,50],[35,74],[54,88],[63,77],[73,53],[100,42]],
  musician: [[0,58],[18,74],[41,82],[61,75],[74,60],[100,43]],
  cardplayer: [[0,62],[20,64],[36,71],[39,98],[63,98],[65,65],[81,47],[100,43]],
  student: [[0,53],[33,65],[42,88],[59,78],[74,62],[100,44]],
};

export function placeForearms(root) {
  const layer = root.querySelector('.arm-layer');
  if (!layer) return;
  for (const figure of root.querySelectorAll('.room-figure')) {
    const source = figure.querySelector('canvas');
    const arms = document.createElement('canvas');
    arms.className = 'resting-arms';
    arms.dataset.seat = figure.dataset.seat;
    arms.style.cssText = figure.style.cssText;
    arms.width = source.width;
    arms.height = source.height;
    const ctx = arms.getContext('2d');
    if (figure.classList.contains('is-custom')) {
      customHands(ctx, JSON.parse(decodeURIComponent(source.dataset.avatar)), figure.dataset.side);
      shadeSeatedFigure(arms, figure.dataset.side);
    } else if (!source.hasAttribute('data-actor')) {
      // Career forearms are composited with each pose by paintCareerFrame.
      const mirror = source.dataset.mirror === '1';
      const edge = sleeves[source.dataset.guest];
      ctx.beginPath();
      for (const [x, y] of [...edge, [100,100], [edge[0][0],100]]) {
        ctx.lineTo(Math.round((mirror ? 100 - x : x) * arms.width / 100), Math.round(y * arms.height / 100));
      }
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(source, 0, 0);
    }
    arms.classList.toggle('folded', figure.classList.contains('folded'));
    arms.classList.toggle('departed', figure.classList.contains('departed'));
    layer.append(arms);
  }
}

export function shadeSeatedFigure(canvas, side) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let x = 0; x < canvas.width; x += 3) {
    const facing = side === 'far' ? 0.62 : side === 'left' ? x / canvas.width : 1 - x / canvas.width;
    ctx.fillStyle = facing > 0.4 ? '#ffba68' : '#0c0e1e';
    ctx.globalAlpha = Math.abs(facing - 0.4) * 0.4;
    ctx.fillRect(x, 0, 3, canvas.height);
  }
  for (let y = 0; y < canvas.height; y += 3) {
    ctx.globalAlpha = Math.max(0, (y / canvas.height - 0.55) / 0.45) * 0.6;
    ctx.fillStyle = '#100907';
    ctx.fillRect(0, y, canvas.width, 3);
  }
  ctx.restore();
}
