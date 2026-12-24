import { createBuffer, loadGameImage } from './game-image.mjs';
import { seatLayout, ROOM_HEIGHT, TABLE } from './room-layout.mjs';
import { CELL, STAGE, DURATION } from './actor-art.mjs';

const sets = {
  A: ['雨夜常客', 'rain', '#ffbf68'],
  B: ['海湾周末', 'bay', '#75decf'],
  C: ['午夜爵士', 'jazz', '#f09cb1'],
  D: ['街区潮流', 'street', '#91baff'],
};
const $ = selector => document.querySelector(selector);
const dialog = $('dialog');
const choices = $('#variants');
const reactions = $('#reactions');
const lineup = $('#lineup');
const felt = $('#felt');
const canvasMarkup = '<canvas width="380" height="320" aria-hidden="true"></canvas>';

// Keep old shared picks pointing at their original artwork, not a new set with the same letter.
function openArchive(hash) {
  if (/^L[0-8]-N[0-8]$/.test(hash)) location.replace(`/archive/casting-v26.html#${hash}`);
  else if (/^[MQTROWBS][0-8](-[MQTROWBS][0-8])*$/.test(hash)) location.replace(`/archive/casting-v28.html#${hash}`);
  else if (/^[A-DX]{8}$/.test(hash)) location.replace(`/archive/casting-v29.html#${hash}`);
  else return false;
  return true;
}

function paint(canvas, sheet, index) {
  const { width, height } = canvas;
  const columns = sheet.naturalWidth / width;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sheet, index % columns * width, Math.floor(index / columns) * height, width, height, 0, 0, width, height);
}

function show(panel, title, bio = '') {
  $('#heading').textContent = title;
  $('#bio').textContent = bio;
  $('#bio').hidden = !bio;
  for (const node of [choices, reactions, lineup]) node.hidden = node !== panel;
  dialog.showModal();
}

function bindPreview(button, panel, title, prepare) {
  const label = button.textContent;
  button.onclick = async () => {
    button.disabled = true;
    try {
      await prepare();
      button.textContent = label;
      if (!dialog.open) show(panel, title);
    } catch (error) {
      console.error(error);
      button.textContent = `重试${label}`;
    } finally {
      button.disabled = false;
    }
  };
}

// This standalone picker has no game clock. Only one finite replay can run at a time.
let frame;
function replay(duration, draw) {
  cancelAnimationFrame(frame);
  if (!duration || matchMedia('(prefers-reduced-motion: reduce)').matches) return draw(Infinity);
  const start = performance.now();
  let previous = -100;
  function tick(now) {
    const age = now - start;
    if (age - previous >= 1000 / 30 || age >= duration) {
      previous = age;
      draw(age);
    }
    if (age < duration) frame = requestAnimationFrame(tick);
  }
  tick(start);
}

const actorCanvas = () => createBuffer(STAGE.width, STAGE.height);

function perform(pose, regulars, paintFrame) {
  for (const button of reactions.querySelectorAll('[data-pose]')) {
    button.setAttribute('aria-pressed', button.dataset.pose === pose);
  }
  const actors = $('#actors');
  actors.dataset.outcome = pose;
  const canvases = regulars.map(actorCanvas);
  actors.replaceChildren(...regulars.map((person, i) => {
    const actor = document.createElement('figure');
    actor.innerHTML = `<figcaption>${person.name}<small>${person[pose] || person.title}</small></figcaption>`;
    actor.prepend(canvases[i]);
    return actor;
  }));
  replay(DURATION[pose], age => canvases.forEach((canvas, i) =>
    paintFrame(canvas, i + 1, pose, Math.min(1, age / (DURATION[pose] || 1)))));
}

function previewTable(room, table, portraits) {
  const ctx = felt.getContext('2d');
  const offset = 146;
  const front = felt.cloneNode().getContext('2d');
  const seats = Array.from(portraits, (sprite, i) => ({
    i, sprite, actor: actorCanvas(), arms: actorCanvas(), ...seatLayout(i + 1, portraits.length),
  })).sort((a, b) => b.layer - a.layer);
  function draw(target, seat, image, height, fraction = 1) {
    const width = height * image.width / image.height;
    target.save();
    target.translate(seat.figure.left * TABLE.width / 100, seat.figure.top * ROOM_HEIGHT / 100 - offset);
    if (seat.mirror) target.scale(-1, 1);
    target.drawImage(image, 0, image.height * (1 - fraction), image.width, image.height * fraction,
      -width / 2, -height * fraction, width, height * fraction);
    target.restore();
  }
  return (winner, paintFrame) => replay(winner == null ? 0 : DURATION.win, age => {
    ctx.drawImage(room, 0, -offset, TABLE.width, ROOM_HEIGHT * .75);
    ctx.fillStyle = '#10091860';
    ctx.fillRect(0, 0, felt.width, felt.height);
    front.clearRect(0, 0, felt.width, felt.height);
    for (const seat of seats) {
      if (winner == null) {
        draw(ctx, seat, seat.sprite, seat.height);
        draw(front, seat, seat.sprite, seat.height, .3);
      } else {
        const pose = seat.i === winner ? 'win' : 'loss';
        paintFrame(seat.actor, seat.i + 1, pose, Math.min(1, age / DURATION[pose]), seat.arms);
        const h = seat.height * STAGE.height / CELL.height;
        draw(ctx, seat, seat.actor, h);
        draw(front, seat, seat.arms, h);
      }
    }
    ctx.drawImage(table, 0, -offset, TABLE.width, ROOM_HEIGHT);
    front.globalCompositeOperation = 'destination-in';
    front.drawImage(table, 0, -offset, TABLE.width, ROOM_HEIGHT);
    front.globalCompositeOperation = 'source-over';
    ctx.drawImage(front.canvas, 0, 0);
  });
}

async function openCasting(hash) {
  if (openArchive(hash)) return;
  const { CHARACTERS: regulars } = await import('./model.mjs');
  const { loadRegularArt, hasCharacterAtlas, paintRegularFrame } = await import('./characters.mjs');
  const codes = Object.keys(sets);
  const sheets = await Promise.all(codes.map(key =>
    loadGameImage(`/assets/characters/regulars/${sets[key][1]}.png?v=30`, 1140, 960)));
  const picks = /^[A-D]{9}$/.test(hash) ? [...hash] : Array(regulars.length).fill(codes.includes(hash) ? hash : 'A');

  function card(key, index, label) {
    const button = document.createElement('button');
    button.className = 'portrait';
    button.innerHTML = `${canvasMarkup}<span><b></b>${label}</span>`;
    button.style.setProperty('--accent', sets[key][2]);
    button.querySelector('b').textContent = key + (index + 1);
    paint(button.querySelector('canvas'), sheets[codes.indexOf(key)], index);
    return button;
  }

  function compare(index) {
    const person = regulars[index];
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
    show(choices, `${person.name} · ${person.title}`, person.blurb);
  }

  function render() {
    const fullSet = picks.every(pick => pick === picks[0]);
    for (const button of $('#sets').children) {
      button.setAttribute('aria-pressed', fullSet && button.dataset.set === picks[0]);
    }
    $('#regulars').replaceChildren(...regulars.map(({ name, title, blurb }, i) => {
      const button = card(picks[i], i, `<strong>${name}</strong><small>${title}</small><em>${blurb}</em>`);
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
    const text = regulars.map(({ name }, i) => `${name} ${picks[i]}${i + 1}`).join('，');
    try {
      await navigator.clipboard.writeText(text);
      $('#copy').textContent = '已复制';
    } catch {
      window.prompt('复制这组搭配', text);
    }
  };
  bindPreview($('#replay'), reactions, '雨夜常客 · 九人动作', async () => {
    if (!hasCharacterAtlas()) await loadRegularArt();
    perform('win', regulars, paintRegularFrame);
  });
  for (const button of reactions.querySelectorAll('[data-pose]')) {
    button.onclick = () => perform(button.dataset.pose, regulars, paintRegularFrame);
  }
  bindPreview($('#table'), lineup, '同桌预览', async () => {
    const [room, table] = await Promise.all([
      loadGameImage('/assets/room/seattle-rain-thumb.png?v=23'), loadGameImage('/assets/room/low-table.png'),
    ]);
    const draw = previewTable(room, table, document.querySelectorAll('#regulars canvas'));
    draw();
    const rain = picks.every(key => key === 'A');
    $('#winners').hidden = !rain;
    if (!rain) return;
    if (!hasCharacterAtlas()) await loadRegularArt();
    const group = $('#winners [role="group"]');
    group.replaceChildren(...[...regulars.map(p => p.name), '重置'].map((name, i) => {
      const button = document.createElement('button');
      button.textContent = name;
      button.onclick = () => {
        for (const item of group.children) item.setAttribute('aria-pressed', item === button);
        draw(i === regulars.length ? null : i, paintRegularFrame);
      };
      return button;
    }));
  });
  dialog.onclose = () => cancelAnimationFrame(frame);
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
