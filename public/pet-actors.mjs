export const PET_ATLASES = Object.freeze({
  idle: { url: '/assets/pets-idle.png', columns: 3, rows: 1, cellWidth: 256, cellHeight: 160 },
  shiba: { url: '/assets/pets-shiba.png', columns: 3, rows: 2, cellWidth: 128, cellHeight: 128 },
  yorkie: { url: '/assets/pets-yorkie.png', columns: 2, rows: 2, cellWidth: 96, cellHeight: 96 },
});

export const PET_FPS = 8;

export const CAFE_PETS = Object.freeze([
  { id: 'ginger', name: '橘猫', atlas: 'idle', frame: 0, x: 588, ground: 537, width: 132, height: 83, surface: 'perch', period: 4.8, phase: 0.3, breath: 1 },
  { id: 'longhair', name: '黑白长毛猫', atlas: 'idle', frame: 1, x: 683, ground: 615, width: 145, height: 91, surface: 'perch', period: 5.2, phase: 1.8, breath: 1 },
  { id: 'shiba', name: '赤柴犬', atlas: 'shiba', frame: 0, x: 1218, ground: 851, width: 198, height: 198, period: 4.4, phase: 0.5, breath: 1 },
  { id: 'labradoodle', name: '浅米色粉鼻 Labradoodle', atlas: 'idle', frame: 2, x: 1450, ground: 878, width: 279, height: 174, period: 6.2, phase: 1.5, breath: 2 },
  { id: 'yorkie', name: '小棕色约克夏', atlas: 'yorkie', frame: 0, x: 1407, ground: 656, width: 124, height: 124, surface: 'sofa', period: 3.2, phase: 1, breath: 1 },
]);

const PET_BY_ID = new Map(CAFE_PETS.map(pet => [pet.id, pet]));
const SHAKE_FRAMES = [4, 5, 4, 5, 4, 5, 3, 3];
let contactShadow;

export function getContactShadow() {
  if (contactShadow) return contactShadow;
  contactShadow = document.createElement('canvas');
  contactShadow.width = 64;
  contactShadow.height = 16;
  const ctx = contactShadow.getContext('2d');
  ctx.translate(32, 8);
  ctx.scale(32, 8);
  const gradient = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
  gradient.addColorStop(0, '#040a10a6');
  gradient.addColorStop(0.5, '#040a1055');
  gradient.addColorStop(1, '#040a1000');
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  return contactShadow;
}

export function samplePetPose(id, seconds, output = {}) {
  const pet = PET_BY_ID.get(id);
  if (!pet) throw new Error(`Unknown pet: ${id}`);
  const time = Math.floor(Math.max(0, seconds) * PET_FPS) / PET_FPS;
  output.frame = pet.frame;
  output.state = 'sleep';
  output.offsetX = 0;
  if (id === 'shiba') {
    const cycle = time % 26;
    if (cycle >= 7 && cycle < 7.5) { output.frame = 1; output.state = 'wake'; }
    else if (cycle >= 7.5 && cycle < 7.875) { output.frame = 2; output.state = 'rise'; }
    else if (cycle >= 7.875 && cycle < 8.25) { output.frame = 3; output.state = 'stand'; }
    else if (cycle >= 8.25 && cycle < 9.25) {
      output.frame = SHAKE_FRAMES[Math.floor((cycle - 8.25) * PET_FPS)];
      output.state = 'shake';
      output.offsetX = output.frame === 4 ? -1 : output.frame === 5 ? 1 : 0;
    } else if (cycle >= 9.25 && cycle < 9.625) { output.frame = 2; output.state = 'settle'; }
    else if (cycle >= 9.625 && cycle < 10.125) { output.frame = 1; output.state = 'settle'; }
  } else if (id === 'yorkie') {
    const cycle = time % 19;
    if (cycle >= 3.5 && cycle < 4) { output.frame = 1; output.state = 'wake'; }
    else if (cycle >= 4 && cycle < 4.5) { output.frame = 2; output.state = 'stand'; }
    else if (cycle >= 4.5 && cycle < 6) {
      output.frame = Math.floor((cycle - 4.5) * PET_FPS) % 4 < 2 ? 3 : 2;
      output.state = 'bark';
    } else if (cycle >= 6 && cycle < 6.5) { output.frame = 1; output.state = 'settle'; }
  }
  output.breath = output.state === 'sleep'
    ? Math.round(Math.sin(time * Math.PI * 2 / pet.period + pet.phase) * pet.breath) : 0;
  // Breathing only rises above the painted rest pose, so the background is never uncovered.
  output.lift = output.state === 'sleep'
    ? Math.round((Math.sin(time * Math.PI * 2 / pet.period + pet.phase) + 1) / 2 * pet.breath) : 0;
  return output;
}

export class PetActors {
  constructor(onState = () => {}) {
    this.onState = onState;
    this.images = new Map();
    this.actors = CAFE_PETS.map(pet => ({ ...pet, pose: {}, previousState: null }));
    this.shadow = getContactShadow();
    this.textureBytes = this.shadow.width * this.shadow.height * 4;
    this.ready = Promise.all(Object.entries(PET_ATLASES).map(async ([id, atlas]) => {
      const image = new Image();
      image.src = atlas.url;
      await image.decode();
      if (image.naturalWidth !== atlas.columns * atlas.cellWidth
        || image.naturalHeight !== atlas.rows * atlas.cellHeight) {
        throw new Error(`Pet atlas dimensions do not match: ${id}`);
      }
      this.images.set(id, image);
      this.textureBytes += image.naturalWidth * image.naturalHeight * 4;
    }));
  }

  draw(ctx, time) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const pet of this.actors) {
      const pose = samplePetPose(pet.id, time, pet.pose);
      const atlas = PET_ATLASES[pet.atlas];
      const height = pet.height + pose.breath;
      const x = Math.round(pet.x - pet.width / 2 + pose.offsetX);
      const y = Math.round(pet.ground - height * (atlas.cellHeight - 4) / atlas.cellHeight);
      const standing = pose.state !== 'sleep' && pose.state !== 'wake';
      const shadowWidth = Math.round(pet.width * (standing ? 0.55 : 0.78));
      const shadowHeight = pet.surface ? 6 : standing ? 5 : 10;
      ctx.globalAlpha = pet.surface ? 0.65 : 0.83;
      ctx.drawImage(this.shadow, Math.round(pet.x - shadowWidth / 2),
        pet.ground - shadowHeight / 2 + 1, shadowWidth, shadowHeight);
      ctx.globalAlpha = 1;
      ctx.drawImage(this.images.get(pet.atlas),
        pose.frame % atlas.columns * atlas.cellWidth, Math.floor(pose.frame / atlas.columns) * atlas.cellHeight,
        atlas.cellWidth, atlas.cellHeight, x, y, pet.width, height);
      if (pose.state === 'bark' && pose.frame === 3) {
        this.drawBark(ctx, pet);
      } else if (pose.state === 'shake' && pose.frame >= 4) {
        this.drawShake(ctx, pet, pose);
      }
      if (pose.state !== pet.previousState) {
        pet.previousState = pose.state;
        this.onState(pet.id, pose.state);
      }
    }
    ctx.restore();
  }

  drawBark(ctx, pet) {
    const x = Math.round(pet.x - pet.width * 0.46);
    const y = Math.round(pet.ground - pet.height * 0.62);
    ctx.fillStyle = '#e9c995b8';
    ctx.fillRect(x - 9, y - 10, 3, 3);
    ctx.fillRect(x - 13, y - 2, 5, 2);
    ctx.fillRect(x - 8, y + 6, 3, 3);
  }

  drawShake(ctx, pet, pose) {
    const x = Math.round(pet.x + (pose.frame === 4 ? -pet.width * 0.42 : pet.width * 0.42));
    const y = Math.round(pet.ground - pet.height * 0.6);
    ctx.fillStyle = '#d2ad7194';
    ctx.fillRect(x, y - 13, 3, 5);
    ctx.fillRect(x + (pose.frame === 4 ? -5 : 5), y, 3, 6);
  }
}
