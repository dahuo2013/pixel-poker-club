// Frozen in selection order, not the order of the original seated atlas.
const CHARACTERS = [
  { name: '小雨', title: '街头摄影师', x: 167, width: 165, blurb: '刚从雨里进来，相机还挂在胸前。' },
  { name: '阿哲', title: '咖啡师', x: 533, width: 168, blurb: '店里的咖啡师，下班后的第一杯拿铁留给牌桌。' },
  { name: '老海', title: '退休渡轮船长', x: 333, width: 199, blurb: '开了三十年渡轮，窗外那条航线他闭着眼都认得。' },
  { name: '林夏', title: '夜班护士', x: 702, width: 154, blurb: '下了夜班顺路来坐坐，打牌比谁都冷静。' },
  { name: '奥蒂斯', title: '独立乐手', x: 857, width: 180, blurb: '吉他背在身后，赢了会哼两句。' },
  { name: '玛格丽特', title: '旧书店老板', x: 0, width: 166, blurb: '隔壁旧书店的主人，记牌比记书名还准。' },
  { name: '老K', title: '雨夜牌客', x: 1038, width: 201, blurb: '风衣还湿着，指间总在转一枚铜筹码。' },
  { name: '普丽娅', title: '熬夜大学生', x: 1240, width: 174, blurb: '写代码写到打烊，拿到好牌藏不住笑。' },
];

const sets = {
  A: ['雨夜常客', 'rain', '#ffbf68'],
  B: ['海湾周末', 'bay', '#75decf'],
  C: ['午夜爵士', 'jazz', '#f09cb1'],
  D: ['街区潮流', 'street', '#91baff'],
  X: ['当时原版', 'originals', '#ebd4ba'],
};
const $ = selector => document.querySelector(selector);
const dialog = $('dialog');
const choices = $('#variants');
const felt = $('#felt');

function image(path) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = path;
  });
}

function paint(canvas, sheet, index, original) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  if (original) {
    const guest = CHARACTERS[index];
    const w = guest.width * height / 176;
    ctx.drawImage(sheet, guest.x, 0, guest.width, 176, (width - w) / 2, 0, w, height);
    return;
  }
  ctx.drawImage(sheet, index % 4 * width, Math.floor(index / 4) * height, width, height, 0, 0, width, height);
}

function previewTable(room, table, portraits) {
  const ctx = felt.getContext('2d');
  const offset = 146;
  ctx.drawImage(room, 0, -offset, 1280, 540);
  ctx.fillStyle = '#10091860';
  ctx.fillRect(0, 0, felt.width, felt.height);
  function draw(fraction) {
    portraits.forEach((sprite, i) => {
      const x = [135, 257, 389, 518, 762, 891, 1023, 1145][i];
      const height = [151, 139, 126, 114, 114, 126, 139, 151][i];
      const y = 719 - 261 * Math.sqrt(1 - ((x - 640) / 910) ** 2) + height * .2;
      const width = height * sprite.width / sprite.height;
      ctx.save();
      ctx.translate(x, y - offset);
      if (i >= 4) ctx.scale(-1, 1);
      ctx.drawImage(sprite, 0, sprite.height * (1 - fraction), sprite.width, sprite.height * fraction,
        -width / 2, -height * fraction, width, height * fraction);
      ctx.restore();
    });
  }
  draw(1);
  ctx.drawImage(table, 0, -offset, 1280, 720);
  draw(.26);
}

async function openCasting(hash) {
  const codes = Object.keys(sets);
  const sheets = await Promise.all(codes.map(key => image(`v29/${sets[key][1]}.png`)));
  const picks = /^[A-DX]{8}$/.test(hash) ? [...hash] : Array(CHARACTERS.length).fill(codes.includes(hash) ? hash : 'A');

  function card(key, index, label) {
    const button = document.createElement('button');
    button.className = 'portrait';
    button.innerHTML = `<canvas width="380" height="320"></canvas><span><b></b>${label}</span>`;
    button.style.setProperty('--accent', sets[key][2]);
    button.querySelector('b').textContent = key + (index + 1);
    paint(button.querySelector('canvas'), sheets[codes.indexOf(key)], index, key === 'X');
    return button;
  }

  function compare(index) {
    const person = CHARACTERS[index];
    $('#heading').textContent = `${person.name} · ${person.title}`;
    felt.hidden = true;
    choices.hidden = false;
    choices.replaceChildren(...codes.map(key => {
      const button = card(key, index, sets[key][0]);
      button.setAttribute('aria-pressed', picks[index] === key);
      button.onclick = () => {
        picks[index] = key;
        dialog.close();
        render();
        $('#regulars').children[index].focus({ preventScroll: true });
      };
      return button;
    }));
    dialog.showModal();
  }

  function render() {
    const fullSet = picks.every(pick => pick === picks[0]);
    for (const button of $('#sets').children) {
      button.setAttribute('aria-pressed', fullSet && button.dataset.set === picks[0]);
    }
    $('#regulars').replaceChildren(...CHARACTERS.map(({ name, title, blurb }, i) => {
      const button = card(picks[i], i, `${name}<small>${title}</small>`);
      button.title = blurb;
      button.setAttribute('aria-haspopup', 'dialog');
      button.onclick = () => compare(i);
      return button;
    }));
    $('#picks').textContent = picks.map((key, i) => key + (i + 1)).join(' · ');
    $('#copy').textContent = '复制搭配';
    history.replaceState(null, '', '#' + (fullSet ? picks[0] : picks.join('')));
  }

  for (const key of codes) {
    const button = document.createElement('button');
    button.dataset.set = key;
    button.style.setProperty('--accent', sets[key][2]);
    button.innerHTML = `<b>${key}</b>${sets[key][0]}`;
    button.onclick = () => { picks.fill(key); render(); };
    $('#sets').append(button);
  }
  $('#copy').onclick = async () => {
    const text = CHARACTERS.map(({ name }, i) => `${name} ${picks[i]}${i + 1}`).join('，');
    try {
      await navigator.clipboard.writeText(text);
      $('#copy').textContent = '已复制';
    } catch {
      window.prompt('复制这组搭配', text);
    }
  };
  $('#table').onclick = async () => {
    $('#table').disabled = true;
    try {
      const [room, table] = await Promise.all([image('v26/seattle.png'), image('v26/table.png')]);
      if (dialog.open) return;
      $('#heading').textContent = '同桌预览';
      choices.hidden = true;
      felt.hidden = false;
      previewTable(room, table, document.querySelectorAll('#regulars canvas'));
      $('#table').textContent = '同桌预览';
      dialog.showModal();
    } catch {
      $('#table').textContent = '重试同桌预览';
    } finally {
      $('#table').disabled = false;
    }
  };
  $('#close').onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog || event.target === felt) dialog.close(); };
  $('#status').hidden = true;
  $('main').hidden = false;
  render();
}

window.addEventListener('hashchange', () => location.reload());
openCasting(location.hash.slice(1)).catch(error => {
  console.error(error);
  $('#status').textContent = '造型暂未加载，请刷新重试。';
});
