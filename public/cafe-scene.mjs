import { CAFE_PETS, PET_FPS, PetActors } from './pet-actors.mjs';
import { CityAmbience } from './city-ambience.mjs';

const TAU = Math.PI * 2;

const SEATTLE = {
  width: 1672,
  height: 940,
  windows: [
    [520, 40, 27, 562],
    [568, 40, 484, 506],
    [568, 546, 140, 62],
    [1076, 40, 305, 492],
    [1403, 40, 132, 492],
  ],
  lamps: [[744, 75, 96, 42], [1572, 80, 85, 40]],
  coffee: [978, 603],
};

function randomSequence(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export class CafeScene {
  constructor(root, { paused = null, onChange = () => {} } = {}) {
    this.root = root;
    this.world = root.querySelector('.cafe-world');
    this.image = root.querySelector('img');
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.onChange = onChange;
    this.manualPause = paused;
    this.active = true;
    this.contain = false;
    this.ready = false;
    this.elapsed = 0;
    this.frame = 0;
    this.raf = null;
    this.width = 0;
    this.height = 0;
    this.media = matchMedia('(prefers-reduced-motion: reduce)');
    const random = randomSequence(31872);
    this.rain = Array.from({ length: 190 }, () => ({
      x: 510 + random() * 1140,
      y: random() * 650,
      speed: 130 + random() * 210,
      length: 7 + random() * 18,
      alpha: 0.07 + random() * 0.18,
      width: random() > 0.86 ? 1.5 : 0.7,
    }));
    this.drops = Array.from({ length: 35 }, () => ({
      x: 530 + random() * 1080,
      y: random() * 640,
      speed: 5 + random() * 17,
      length: 3 + random() * 12,
      phase: random() * TAU,
    }));
    this.dust = Array.from({ length: 21 }, () => ({
      x: 620 + random() * 950,
      y: 100 + random() * 610,
      phase: random() * TAU,
      speed: 0.12 + random() * 0.18,
    }));
    this.pets = new PetActors((id, state) => {
      this.root.setAttribute(`data-pet-${id}`, state);
    });
    this.city = new CityAmbience();
    this.onVisibility = () => this.sync();
    this.onPreference = () => this.sync();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.media.addEventListener('change', this.onPreference);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(root);
    Promise.all([this.image.decode(), this.pets.ready, this.city.ready]).then(() => {
      this.ready = true;
      this.root.dataset.status = 'ready';
      this.root.dataset.petCount = String(CAFE_PETS.length);
      this.root.dataset.petFps = String(PET_FPS);
      this.root.dataset.petTextureBytes = String(this.pets.textureBytes);
      this.root.dataset.sceneTextureBytes = String(this.pets.textureBytes + this.city.textureBytes);
      this.root.dataset.cityLightCount = String(this.city.lights.length);
      this.resize();
      this.sync();
    }).catch(() => {
      this.root.dataset.status = 'error';
      this.root.querySelector('[data-loading-label]').textContent = '场景暂未加载，仍可以正常进入牌局。';
      this.onChange();
    });
  }

  get paused() { return this.manualPause ?? this.media.matches; }

  setPaused(value) {
    this.manualPause = value;
    this.sync();
  }

  setActive(value) {
    if (this.active === value) return;
    this.active = value;
    if (value) this.resize();
    this.sync();
  }

  setContain(value) {
    if (this.contain === value) return;
    this.contain = value;
    this.root.dataset.view = value ? 'contain' : 'cover';
    this.resize();
  }

  resize() {
    const box = this.world.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.width = box.width;
    this.height = box.height;
    this.dpr = Math.min(devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(box.width * this.dpr);
    this.canvas.height = Math.round(box.height * this.dpr);
    const contain = this.contain || (box.width > 760 && box.width / box.height < 1.64);
    this.root.dataset.framing = contain ? 'contain' : 'cover';
    const scale = (contain ? Math.min : Math.max)(box.width / SEATTLE.width, box.height / SEATTLE.height);
    const focus = contain ? 0.5 : (parseFloat(getComputedStyle(this.root).getPropertyValue('--scene-focus')) || 50) / 100;
    this.geometry = {
      scale,
      x: (box.width - SEATTLE.width * scale) * focus,
      y: (box.height - SEATTLE.height * scale) * 0.5,
    };
    if (this.ready) this.draw();
  }

  sync() {
    cancelAnimationFrame(this.raf);
    this.raf = null;
    const visible = this.active && !document.hidden;
    this.root.dataset.motion = !visible ? 'hidden' : this.paused ? 'paused' : 'playing';
    this.onChange();
    if (!this.ready || !this.ctx || !visible) return;
    if (this.paused) { this.draw(); return; }
    this.previousTime = performance.now();
    this.nextFrameTime = this.previousTime;
    const animate = now => {
      if (now >= this.nextFrameTime) {
        this.elapsed += Math.min(0.12, (now - this.previousTime) / 1000);
        this.previousTime = now;
        const interval = 1000 / 30;
        this.nextFrameTime += (Math.floor((now - this.nextFrameTime) / interval) + 1) * interval;
        this.draw();
      }
      this.raf = requestAnimationFrame(animate);
    };
    this.raf = requestAnimationFrame(animate);
  }

  clipWindows(ctx) {
    ctx.beginPath();
    for (const [x, y, width, height] of SEATTLE.windows) ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(0, 0, SEATTLE.width, SEATTLE.height);
    for (const [x, y, rx, ry] of SEATTLE.lamps) {
      ctx.moveTo(x + rx, y);
      ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
    }
    ctx.clip('evenodd');
  }

  draw() {
    if (!this.geometry || !this.ctx) return;
    const ctx = this.ctx;
    const time = this.elapsed;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { scale, x, y } = this.geometry;
    ctx.setTransform(this.dpr * scale, 0, 0, this.dpr * scale, x * this.dpr, y * this.dpr);
    ctx.imageSmoothingEnabled = false;
    this.drawWindow(ctx, time);
    this.city.drawTree(ctx);
    this.pets.draw(ctx, time);
    this.drawLighting(ctx, time);
    this.drawSteam(ctx, time);
    this.root.dataset.frame = String(++this.frame);
    const ferryX = String(this.city.ferryPose.x);
    if (this.root.dataset.ferryX !== ferryX) this.root.dataset.ferryX = ferryX;
  }

  drawWindow(ctx, time) {
    ctx.save();
    this.clipWindows(ctx);
    ctx.globalAlpha = 0.52;
    for (let row = 420; row < 479; row += 3) {
      const shift = Math.sin(row * 0.23 + time * 0.83) * 1.6;
      ctx.drawImage(this.image, 570, row, 1030, 3, 570 + shift, row, 1030, 3);
    }
    ctx.globalAlpha = 1;
    this.city.drawLights(ctx, time);
    this.city.drawFerry(ctx, time);
    for (const streak of this.rain) {
      const travel = streak.y + time * streak.speed;
      const y = travel % 650 - 35;
      const x = streak.x - (travel % 650) * 0.13;
      ctx.strokeStyle = `rgba(169, 202, 224, ${streak.alpha})`;
      ctx.lineWidth = streak.width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - streak.length * 0.13, y + streak.length);
      ctx.stroke();
    }
    for (const drop of this.drops) {
      const y = (drop.y + time * drop.speed) % 625;
      const x = drop.x + Math.sin(time * 0.24 + drop.phase) * 1.3;
      ctx.strokeStyle = 'rgba(201, 218, 223, 0.21)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y - drop.length);
      ctx.lineTo(x - 0.6, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(216, 229, 231, 0.38)';
      ctx.fillRect(x - 0.6, y, 1.2, 2.2);
    }
    const moon = ctx.createRadialGradient(1305, 127, 14, 1305, 127, 178);
    moon.addColorStop(0, `rgba(173, 205, 235, ${0.035 + Math.sin(time * 0.18) * 0.014})`);
    moon.addColorStop(1, 'rgba(117, 153, 195, 0)');
    ctx.fillStyle = moon;
    ctx.fillRect(1100, 0, 410, 340);
    ctx.restore();
  }

  drawLighting(ctx, time) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const [index, lamp] of SEATTLE.lamps.entries()) {
      const [x, y] = lamp;
      const brightness = 0.032 + Math.sin(time * 0.55 + index) * 0.007;
      const glow = ctx.createRadialGradient(x, y + 34, 3, x, y + 90, 215);
      glow.addColorStop(0, `rgba(255, 170, 64, ${brightness * 2.1})`);
      glow.addColorStop(0.45, `rgba(235, 145, 44, ${brightness})`);
      glow.addColorStop(1, 'rgba(221, 130, 42, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 220, y - 120, 440, 450);
    }
    for (const mote of this.dust) {
      const fade = (Math.sin(time * mote.speed + mote.phase) + 1) * 0.035;
      ctx.fillStyle = `rgba(246, 206, 137, ${fade})`;
      ctx.fillRect(mote.x + Math.sin(time * 0.13 + mote.phase) * 9,
        mote.y - Math.sin(time * 0.09 + mote.phase) * 6, 1.2, 1.2);
    }
    ctx.restore();
  }

  drawSteam(ctx, time) {
    const [x, y] = SEATTLE.coffee;
    ctx.save();
    const gradient = ctx.createLinearGradient(x, y - 124, x, y);
    gradient.addColorStop(0, 'rgba(231, 229, 208, 0)');
    gradient.addColorStop(0.32, 'rgba(225, 228, 213, 0.19)');
    gradient.addColorStop(0.78, 'rgba(245, 231, 200, 0.36)');
    gradient.addColorStop(1, 'rgba(251, 231, 194, 0.09)');
    ctx.strokeStyle = gradient;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#e9ddbd55';
    ctx.shadowBlur = 4;
    for (let plume = 0; plume < 4; plume++) {
      ctx.lineWidth = 2.2 + plume * 0.4;
      ctx.globalAlpha = 0.75 + Math.sin(time * 0.5 + plume) * 0.15;
      ctx.beginPath();
      for (let step = 0; step <= 28; step++) {
        const progress = step / 28;
        const sway = Math.sin(progress * 9.5 - time * 0.86 + plume * 1.8) * (2 + progress * 7);
        const px = x + (plume - 1.5) * 3.6 + sway + progress * 8;
        const py = y - 5 - progress * (105 + plume * 5);
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.media.removeEventListener('change', this.onPreference);
  }
}
