// Frozen v26 review. Do not import the live atlas: L0/N0 are the pre-selection portraits.
const rows = [
  { name: '炼金师', basic: '点石成金', color: '#ff9938', prefix: 'L', names: ['保留原版', '银月', '丹炉客', '苔林魔女', '流金匠', '焰指', '青瓷', '夜调师', '跳糖博士'] },
  { name: '逆命师', basic: '小牌求生', color: '#ffb131', prefix: 'N', names: ['保留原版', '幸运草', '莓果邮差', '小麦糖', '末班车长', '橘子钱', '晴天雨衣', '小飞行家', '向日葵'] },
];
const lineup = document.querySelector('#lineup');
const portrait = document.querySelector('#portrait');
const felt = document.querySelector('#felt');
const zoom = document.querySelector('dialog');
const copy = document.querySelector('#copy');
const options = [];
const selection = /^#L([0-8])-N([0-8])$/.exec(location.hash);
const picks = selection ? selection.slice(1).map(Number) : [8, 2];
const code = row => rows[row].prefix + picks[row];

function colors(el, color) {
  el.style.setProperty('--tint', color);
  el.style.setProperty('--tint-soft', color + '40');
}

function image(name) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `v26/${name}.png`;
  });
}

function drawTable(room, table, sprites) {
  const ctx = felt.getContext('2d');
  ctx.drawImage(room, 0, -78, 1280, 540);
  ctx.fillStyle = '#10091865';
  ctx.fillRect(0, 0, felt.width, felt.height);
  const actors = sprites.map((sprite, row) => {
    const x = [191, 437, 843, 1089][row];
    const h = row === 0 || row === 3 ? 158 : 125;
    const bottom = 719 - 261 * Math.sqrt(1 - ((x - 640) / 910) ** 2) + h * .2 - 78;
    return { sprite, x, bottom, w: h * 152 / 128, h, flip: row >= 2 };
  });
  function draw({ sprite, x, bottom, w, h, flip }, fraction) {
    ctx.save();
    ctx.translate(x, bottom);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(sprite, 0, sprite.height * (1 - fraction), sprite.width, sprite.height * fraction,
      -w / 2, -h * fraction, w, h * fraction);
    ctx.restore();
  }
  for (const actor of actors) draw(actor, 1);
  ctx.drawImage(table, 0, -78, 1280, 720);
  for (const actor of actors) draw(actor, .26);
}

function enlarge() {
  const ctx = zoom.querySelector('canvas').getContext('2d');
  ctx.clearRect(0, 0, portrait.width, portrait.height);
  ctx.drawImage(portrait, 0, 0);
  zoom.showModal();
}

async function openCasting() {
  const [sheet, room, table, originals] = await Promise.all([
    image('casting'), image('seattle'), image('table'), image('originals'),
  ]);
  lineup.replaceChildren();
  function original(canvas, index) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(originals, index * 152, 0, 152, 128, 0, 0, canvas.width, canvas.height);
  }
  const [dealer, reader] = [0, 3].map(index => {
    const canvas = portrait.cloneNode();
    original(canvas, index);
    return canvas;
  });

  function display(row) {
    const { name, names, color } = rows[row];
    const chosen = picks.map((index, r) => options[r][index].querySelector('canvas'));
    colors(portrait.parentElement, color);
    document.querySelector('#identity').textContent = `${name} · ${code(row)}`;
    document.querySelector('#name').textContent = names[picks[row]];
    const ctx = portrait.getContext('2d');
    ctx.clearRect(0, 0, portrait.width, portrait.height);
    ctx.drawImage(chosen[row], 0, 0);
    options.forEach((buttons, r) => buttons.forEach((btn, c) => btn.setAttribute('aria-pressed', picks[r] === c)));
    document.querySelector('#picks').textContent = `${code(0)} · ${code(1)}`;
    copy.textContent = '复制搭配';
    drawTable(room, table, [dealer, ...chosen, reader]);
    history.replaceState(null, '', `#${code(0)}-${code(1)}`);
  }

  rows.forEach((role, row) => {
    const { prefix, names } = role;
    const group = document.createElement('section');
    group.className = 'row';
    group.setAttribute('aria-label', role.name);
    colors(group, role.color);
    options.push(names.map((name, col) => {
      const btn = document.createElement('button');
      const label = prefix + col;
      btn.className = 'pick';
      btn.setAttribute('aria-label', `${role.name} ${label} ${name}`);
      btn.innerHTML = `${col ? '' : `<strong>${role.name}<small>${role.basic}</small></strong>`}
        <canvas width="456" height="384"></canvas><span><b class="style-id">${label}</b>${name}</span>`;
      const tile = btn.querySelector('canvas');
      if (col) {
        const index = row * 8 + col - 1;
        const { width, height } = tile;
        tile.getContext('2d').drawImage(sheet, index % 4 * width, Math.floor(index / 4) * height,
          width, height, 0, 0, width, height);
      } else original(tile, row + 1);
      btn.onclick = () => {
        const selected = picks[row] === col;
        picks[row] = col;
        display(row);
        if (selected) enlarge();
      };
      group.append(btn);
      return btn;
    }));
    lineup.append(group);
  });
  portrait.parentElement.onclick = enlarge;
  zoom.onclick = () => zoom.close();
  copy.onclick = async () => {
    const text = rows.map(({ name, names }, i) => `${name} ${code(i)} ${names[picks[i]]}`).join('，');
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = '已复制';
    } catch {
      window.prompt('复制这组搭配', text);
    }
  };
  document.querySelector('aside').hidden = false;
  display(0);
}

openCasting().catch(error => {
  console.error(error);
  lineup.textContent = '造型暂未加载，请刷新重试。';
});
