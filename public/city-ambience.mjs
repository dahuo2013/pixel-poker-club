import { getContactShadow } from './pet-actors.mjs';

const TAU = Math.PI * 2;
export const CAT_TREE = Object.freeze({ x: 520, y: 480, width: 224, height: 320 });

export function sampleWindowLight(index, seconds) {
  const time = Math.floor(Math.max(0, seconds) * 8) / 8;
  const phase = index * 2.399963;
  const slow = (Math.sin(time * TAU / (5.8 + index % 13 * 0.67) + phase) + 1) / 2;
  const drift = (Math.sin(time * 0.67 + phase * 0.47) + 1) / 2;
  return 0.18 + 0.82 * (slow * 0.78 + drift * 0.22) ** 1.5;
}

export function sampleFerryPose(seconds, output = {}) {
  const time = Math.floor(Math.max(0, seconds) * 12) / 12;
  output.x = Math.round(350 + (300 + time * 14) % 1340);
  output.ground = 435 + Math.round(Math.sin(time * 0.8) * 0.6);
  output.width = 108;
  output.height = 40.5;
  return output;
}

export class CityAmbience {
  constructor() {
    this.tree = new Image();
    this.tree.src = '/assets/cafe-cat-tree.png';
    this.ferry = new Image();
    this.ferry.src = '/assets/cafe-ferry.png';
    this.shadow = getContactShadow();
    this.ferryPose = {};
    this.lights = [];
    this.textureBytes = 0;
    this.ready = Promise.all([
      this.tree.decode(),
      this.ferry.decode(),
      fetch('/assets/city-lights.json').then(response => {
        if (!response.ok) throw new Error('City window map could not be loaded.');
        return response.json();
      }).then(points => {
        if (!Array.isArray(points) || !points.length) throw new Error('City window map is empty.');
        this.lights = points.map(([x, y, red, green, blue], index) => ({
          x, y, color: `rgb(${red}, ${green}, ${blue})`, level: sampleWindowLight(index, 0),
        }));
      }),
    ]).then(() => {
      this.textureBytes = (this.tree.naturalWidth * this.tree.naturalHeight
        + this.ferry.naturalWidth * this.ferry.naturalHeight) * 4;
    });
  }

  drawLights(ctx, time) {
    const tick = Math.floor(time * 8);
    if (tick !== this.lightTick) {
      this.lightTick = tick;
      for (let index = 0; index < this.lights.length; index++) {
        this.lights[index].level = sampleWindowLight(index, time);
      }
    }
    ctx.save();
    for (const light of this.lights) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#071523';
      ctx.globalAlpha = (1 - light.level) * 0.87;
      ctx.fillRect(light.x - 1, light.y - 1, 4, 5);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = light.color;
      ctx.globalAlpha = 0.2 + light.level * 0.65;
      ctx.fillRect(light.x, light.y, 2, 3);
      ctx.globalAlpha = light.level * 0.08;
      ctx.fillRect(light.x - 2, light.y - 2, 6, 7);
    }
    ctx.restore();
  }

  drawFerry(ctx, time) {
    const pose = sampleFerryPose(time, this.ferryPose);
    const top = pose.ground - pose.height * 44 / 48;
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.drawImage(this.ferry, pose.x, top, pose.width, pose.height);
    ctx.fillStyle = '#d2a867';
    for (let row = 0; row < 4; row++) {
      ctx.globalAlpha = (4 - row) * 0.025;
      const shift = Math.round(Math.sin(time * 1.1 + row) * 3);
      ctx.fillRect(pose.x + 12 + row * 6 + shift, pose.ground + 4 + row * 3,
        pose.width - 25 - row * 12, 1.5);
    }
    ctx.fillStyle = '#8bb2c2';
    ctx.globalAlpha = 0.1;
    ctx.fillRect(pose.x - 25, pose.ground + 2, 30, 1);
    ctx.fillRect(pose.x - 35, pose.ground + 5, 34, 1);
    ctx.restore();
  }

  drawTree(ctx) {
    const { x, y, width, height } = CAT_TREE;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.drawImage(this.shadow, x - 5, y + height - 12, width + 10, 15);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.tree, x, y, width, height);
    ctx.restore();
  }
}
