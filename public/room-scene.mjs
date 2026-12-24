import { COLORS } from './model.mjs';
import { createBuffer, loadGameImage } from './game-image.mjs';
import { BACKDROPS, backdropPreview, loadBackdrop } from './room-backdrops.mjs';
import { CHARACTER_PIXEL, ROOM_HEIGHT, TABLE } from './room-layout.mjs';

// Keep decoded assets across websocket renders. The table's alpha is the only occlusion mask.
export class RoomScene {
  constructor(scene, initial) {
    this.scene = scene;
    this.background = createBuffer(TABLE.width / CHARACTER_PIXEL, ROOM_HEIGHT * .75 / CHARACTER_PIXEL);
    this.ctx = this.background.getContext('2d', { alpha: false });
    this.draw = time => this.paint?.(this.ctx, time);
    this.selection = 0;
    this.setBackdrop(initial);
  }

  async setBackdrop(id, preview) {
    const choice = BACKDROPS.find(item => item.id === id) || BACKDROPS[0];
    const request = ++this.selection;
    if (choice === this.selected && this.paint) return true;
    try {
      const paint = await loadBackdrop(choice.id);
      if (request !== this.selection) return;
      delete this.background.dataset.ferryX;
      paint(this.ctx, this.scene.elapsed);
      this.paint = paint;
    } catch (error) {
      if (request !== this.selection) return;
      console.warn('Using a still backdrop:', error);
      // A missing pet, mask or guest should not prevent the player changing rooms visually.
      try {
        const still = preview?.complete && preview.naturalWidth ? preview : await loadGameImage(backdropPreview(choice.id));
        if (request !== this.selection) return;
        delete this.background.dataset.ferryX;
        this.ctx.imageSmoothingEnabled = false;
        this.ctx.drawImage(still, 0, 0, this.background.width, this.background.height);
        this.paint = null;
      } catch (previewError) {
        if (request !== this.selection) return;
        console.error('Room background failed to load:', previewError);
        if (!this.selected && choice !== BACKDROPS[0]) return this.setBackdrop(BACKDROPS[0].id);
        this.backgroundFailed = !this.selected;
        this.sync();
        return false;
      }
    }
    this.selected = choice;
    this.backgroundFailed = false;
    this.sync();
    return true;
  }

  loadTable() {
    const table = this.table = new Image();
    table.alt = '';
    table.draggable = false;
    table.src = '/assets/room/low-table.png';
    this.status = 'loading';
    loadGameImage(table, TABLE.width / CHARACTER_PIXEL, ROOM_HEIGHT / CHARACTER_PIXEL).then(() => {
      if (this.table !== table) return;
      this.status = 'ready';
      if (this.host) this.host.querySelector('.arm-layer').style.maskImage = `url("${table.src}")`;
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
    if (this.selected) {
      this.host.dataset.backdrop = this.selected.id;
      this.host.dataset.backdropMode = this.paint ? 'animated' : 'still';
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

export function placeForearms(root) {
  const layer = root.querySelector('.arm-layer');
  if (!layer) return;
  for (const figure of root.querySelectorAll('.room-figure')) {
    const source = figure.querySelector('canvas');
    const arms = createBuffer(source.width, source.height);
    arms.className = 'resting-arms';
    arms.dataset.seat = figure.dataset.seat;
    arms.dataset.layer = figure.dataset.layer;
    arms.dataset.mirror = source.dataset.mirror || '0';
    arms.style.cssText = figure.style.cssText;
    // Animated actors paint their own forearms on the same frame as the body.
    if (!source.hasAttribute('data-actor')) {
      shadeSeatedFigure(source, figure.dataset.side);
      customHands(arms.getContext('2d'), JSON.parse(decodeURIComponent(source.dataset.avatar)), figure.dataset.side);
      shadeSeatedFigure(arms, figure.dataset.side);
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
