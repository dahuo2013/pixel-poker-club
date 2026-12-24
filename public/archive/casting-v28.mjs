// Frozen portraits and geometry keep this snapshot usable offline and independent of live skins.
const CELL = { width: 152, height: 128 };
const $ = selector => document.querySelector(selector);
const notice = $('#status');
const dialog = $('dialog');
const archive = /^#L[0-8]-N[0-8]$/;

function image(path) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = path;
  });
}

function enlarge(source) {
  const canvas = dialog.querySelector('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.getContext('2d').drawImage(source, 0, 0);
  dialog.showModal();
}

function drawTable(room, table, portraits) {
  const ctx = $('#felt').getContext('2d');
  const offset = 200;
  ctx.drawImage(room, 0, -offset, 1280, 540);
  ctx.fillStyle = '#10091880';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const seats = portraits.map((sprite, i) => {
    const x = [135, 257, 389, 518, 762, 891, 1023, 1145][i];
    const height = [151, 139, 126, 114, 114, 126, 139, 151][i];
    const y = 719 - 261 * Math.sqrt(1 - ((x - 640) / 910) ** 2) + height * .2 - offset;
    return { sprite, x, y, height, mirror: i >= 4 };
  });
  function draw({ sprite, x, y, height, mirror }, fraction) {
    const width = height * CELL.width / CELL.height;
    ctx.save();
    ctx.translate(x, y);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(sprite, 0, sprite.height * (1 - fraction), sprite.width, sprite.height * fraction,
      -width / 2, -height * fraction, width, height * fraction);
    ctx.restore();
  }
  for (const seat of seats) draw(seat, 1);
  ctx.drawImage(table, 0, -offset, 1280, 720);
  for (const seat of seats) draw(seat, .26);
}

async function openCasting() {
  const [originals, room, table] = await Promise.all([
    image('v28/originals.png'), image('v26/seattle.png'), image('v26/table.png'),
  ]);
  const { roles, series, cell } = JSON.parse($('#casting-skins').textContent);
  const current = { id: 'current', number: 0, name: '实战造型', color: '#e6c589',
    skins: Object.fromEntries(roles.map(role => [role.id, role.current])) };
  const looks = [current, ...series];
  const codes = location.hash.slice(1).split('-');
  let picks = roles.map(role => looks.find(s => codes.includes(role.prefix + s.number)) || current);
  let active = roles.findIndex((role, i) => codes[0] === role.prefix + picks[i].number);
  if (active < 0) {
    active = 0;
    picks[0] = series[0];
  }

  // Only load sheets the visitor actually opens. Repeated requests share an in-flight download.
  const sheets = new Map();
  function sheetFor(id) {
    if (!sheets.has(id)) {
      const request = image(`v28/${id}.png`);
      sheets.set(id, request);
      request.catch(() => sheets.delete(id));
    }
    return sheets.get(id);
  }

  function paint(canvas, role, look, image) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = look !== current;
    if (look === current) {
      ctx.drawImage(originals, roles.indexOf(role) * CELL.width, 0, CELL.width, CELL.height,
        0, 0, canvas.width, canvas.height);
      return;
    }
    const n = look.number - 1;
    ctx.drawImage(image, n % 4 * cell.width, Math.floor(n / 4) * cell.height,
      cell.width, cell.height, 0, 0, canvas.width, canvas.height);
  }

  const tabs = roles.map(({ id, name }, index) => {
    const btn = document.createElement('button');
    btn.dataset.role = id;
    btn.innerHTML = `<canvas width="${CELL.width}" height="${CELL.height}"></canvas><span>${name}</span><b></b>`;
    btn.onclick = () => show(index, picks);
    $('#roles').append(btn);
    return btn;
  });
  const options = looks.map(look => {
    const btn = document.createElement('button');
    btn.className = 'pick';
    btn.style.setProperty('--tone', look.color);
    btn.innerHTML = `<small>${look.name}</small><canvas width="${cell.width}" height="${cell.height}"></canvas>
      <span><b></b><strong></strong></span>`;
    btn.onclick = () => {
      if (look === picks[active]) return enlarge($('#portrait'));
      const next = [...picks];
      next[active] = look;
      show(active, next);
    };
    $('#options').append(btn);
    return btn;
  });

  // Keep the previous valid selection visible until the entire new combination is ready.
  let revision = 0;
  async function show(index, next) {
    const ticket = ++revision;
    const role = roles[index];
    notice.hidden = false;
    notice.textContent = '正在加载造型…';
    let images;
    try {
      images = await Promise.all(roles.map(({ id }, i) => i === index || next[i] !== current ? sheetFor(id) : null));
    } catch (error) {
      if (ticket !== revision) return;
      console.warn('Casting image unavailable:', error);
      notice.innerHTML = '造型未能加载。<button>重试</button>';
      notice.querySelector('button').onclick = () => show(index, next);
      return;
    }
    if (ticket !== revision) return;
    active = index;
    picks = next;
    const selected = picks[index];
    const labels = roles.map((item, i) => item.prefix + picks[i].number);
    tabs.forEach((btn, i) => {
      btn.setAttribute('aria-pressed', i === active);
      btn.querySelector('b').textContent = labels[i];
      paint(btn.querySelector('canvas'), roles[i], picks[i], images[i]);
    });
    options.forEach((btn, i) => {
      const look = looks[i];
      btn.dataset.skin = `${role.id}:${look.id}`;
      btn.setAttribute('aria-pressed', look === selected);
      btn.querySelector('b').textContent = role.prefix + look.number;
      btn.querySelector('strong').textContent = look.skins[role.id];
      paint(btn.querySelector('canvas'), role, look, images[active]);
    });
    $('#spotlight').style.setProperty('--tone', selected.color);
    $('#identity').textContent = `${role.name} · ${labels[active]} / ${selected.name}`;
    $('#name').textContent = selected.skins[role.id];
    paint($('#portrait'), role, selected, images[active]);
    drawTable(room, table, tabs.map(btn => btn.querySelector('canvas')));
    $('#picks').textContent = labels.join(' · ');
    $('#copy').textContent = '复制搭配';
    $('#match').disabled = selected === current || picks.every(p => p === selected);
    $('#reset').disabled = picks.every(p => p === current);
    // First code restores the focused role, even if the user selected its default look.
    history.replaceState(null, '', '#' + [labels[active], ...labels.filter((_, i) => i !== active)].join('-'));
    notice.hidden = true;
    $('main').hidden = false;
  }

  $('#spotlight').onclick = () => enlarge($('#portrait'));
  $('#table-zoom').onclick = () => enlarge($('#felt'));
  dialog.onclick = () => dialog.close();
  $('#match').onclick = () => show(active, roles.map(() => picks[active]));
  $('#reset').onclick = () => show(active, roles.map(() => current));
  $('#copy').onclick = async () => {
    const text = roles.map(({ id, name, prefix }, i) =>
      `${name} ${prefix}${picks[i].number} ${picks[i].skins[id]}`).join('，');
    try {
      await navigator.clipboard.writeText(text);
      $('#copy').textContent = '已复制';
    } catch {
      window.prompt('复制这组搭配', text);
    }
  };
  await show(active, picks);
}

function openArchive() {
  if (!archive.test(location.hash)) return false;
  location.replace('casting-v26.html' + location.hash);
  return true;
}

window.addEventListener('hashchange', () => {
  if (!openArchive()) location.reload();
});
if (!openArchive()) openCasting().catch(error => {
  console.error(error);
  notice.textContent = '造型暂未加载，请刷新重试。';
});
