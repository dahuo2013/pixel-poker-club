import { AVATAR_LIMITS, CHARACTERS, COLORS, DEFAULT_AVATAR, sanitizeAvatar, sanitizeName } from './model.mjs';
import { store } from './client-state.mjs';
import { toast } from './dialogs.mjs';
import { renderAvatar } from './pixel.mjs';
import { $, avatarMarkup, escape, paintAvatars } from './ui.mjs';

function optionRow(state, label, key, labels) {
  return `<section class="option-group"><div class="option-heading"><h3>${label}</h3><span>${String(state.draft.avatar[key] + 1).padStart(2, '0')} / ${String(AVATAR_LIMITS[key]).padStart(2, '0')}</span></div><div class="option-grid">${labels.map((text, index) => `<button class="option-button ${state.draft.avatar[key] === index ? 'selected' : ''}" data-option="${key}" data-value="${index}" aria-label="${label}：${text}" aria-pressed="${state.draft.avatar[key] === index}">${avatarMarkup({ ...state.draft.avatar, character: 0, [key]: index }, 'option-avatar', { face: true })}<span>${text}</span></button>`).join('')}</div></section>`;
}

function colorRow(state, label, key, colors) {
  return `<section class="option-group"><div class="option-heading"><h3>${label}</h3><span>COLOR PALETTE</span></div><div class="color-options">${colors.map((color, index) => `<button class="color-swatch ${state.draft.avatar[key] === index ? 'selected' : ''}" style="--swatch:${color}" data-option="${key}" data-value="${index}" aria-label="${label} ${index + 1}" aria-pressed="${state.draft.avatar[key] === index}"></button>`).join('')}</div></section>`;
}

function roleOptions(state) {
  const current = state.draft.avatar.character;
  const card = (value, name, title, blurb) => `<button class="role-card ${current === value ? 'selected' : ''}" data-option="character" data-value="${value}" aria-pressed="${current === value}" aria-label="角色：${name}">`
    + `<span class="role-portrait">${avatarMarkup({ ...state.draft.avatar, character: value }, '', { seated: true })}</span><strong>${name}</strong><em>${title}</em><span class="role-blurb">${blurb}</span></button>`;
  return `<section class="option-group"><div class="option-heading"><h3>雨夜常客 · 选择角色</h3><span>${current ? 'RAINY NIGHT' : 'PIXEL CUSTOM'}</span></div><div class="role-grid">`
    + CHARACTERS.map((character, index) => card(index + 1, character.name, character.title, character.blurb)).join('')
    + card(0, '像素自定义', '自己捏', '五官、发型、配饰和穿搭都由你决定。')
    + '</div></section>';
}

// Shown on the custom tabs while a pre-drawn character is selected.
function customNote(state) {
  const character = CHARACTERS[state.draft.avatar.character - 1];
  return character ? `<p class="role-note">当前角色是「${character.name}」。调整下面任意一项，就会换成像素自定义形象。</p>` : '';
}

function editorOptions(state) {
  if (state.tab === 'role') return roleOptions(state);
  if (state.tab === 'face') return customNote(state) + colorRow(state, '肤色', 'skin', COLORS.skin)
    + optionRow(state, '脸型', 'face', ['标准', '纤长', '圆润', '方正'])
    + optionRow(state, '眼睛', 'eyes', ['明亮', '淡定', '灵动', '笑眼', '圆眼'])
    + optionRow(state, '眉毛', 'brows', ['自然', '挑眉', '认真', '平眉'])
    + optionRow(state, '嘴型', 'mouth', ['微笑', '开怀', '冷静', '惊讶']);
  if (state.tab === 'hair') return customNote(state) + optionRow(state, '发型', 'hair', ['短碎发', '侧分', '长发', '寸头', '双束', '卷发'])
    + colorRow(state, '发色', 'hairColor', COLORS.hair)
    + optionRow(state, '帽子', 'hat', ['不戴', '棒球帽', '宽檐帽'])
    + optionRow(state, '眼镜', 'glasses', ['不戴', '圆框', '方框', '墨镜']);
  return customNote(state) + optionRow(state, '上装', 'outfit', ['飞行夹克', '连帽衫', '休闲西装', '条纹衫'])
    + colorRow(state, '服装配色', 'outfitColor', COLORS.outfit)
    + '<div class="cosmetic-note"><span>✦</span><strong>风格由你决定，牌力一视同仁。</strong><p>所有外观免费使用，不影响任何游戏数值。</p></div>';
}

function editorMarkup(state) {
  return `<dialog class="wardrobe-dialog" id="wardrobe-dialog" aria-labelledby="editor-title">
    <div class="modal-heading"><div><span class="eyebrow small">MAKE IT YOURS</span><h2 id="editor-title">捏一个，独一无二的你<span>✦</span></h2></div><button class="icon-button" data-action="close-modal" aria-label="关闭捏脸工坊">×</button></div>
    <div class="wardrobe-layout">
      <section class="character-preview"><div class="preview-face-grid">${avatarMarkup(state.draft.avatar, 'editor-face', { face: true })}<span class="preview-pixel-label">48 × 48 / PIXEL FACE</span></div><div class="full-body-preview">${avatarMarkup(state.draft.avatar, 'editor-full', { full: true })}<span class="sprite-shadow"></span><span>100% 你的风格</span></div></section>
      <section class="customization-panel"><label class="name-field" for="player-name"><span>玩家昵称</span><input id="player-name" value="${escape(state.draft.name)}" maxlength="16" placeholder="朋友会怎么叫你？"></label><div class="editor-tabs" role="tablist">${[['role', '角色'], ['face', '五官'], ['hair', '发型与配饰'], ['outfit', '穿搭']].map(([key, text]) => `<button role="tab" aria-selected="${state.tab === key}" class="${state.tab === key ? 'selected' : ''}" data-tab="${key}">${text}</button>`).join('')}</div><div class="option-panel" id="editor-options">${editorOptions(state)}</div></section>
      <aside class="looks-panel"><h3>坐上牌桌的样子</h3><div class="seat-preview"><span class="seat-preview-city"></span>${avatarMarkup(state.draft.avatar, 'editor-seat-avatar')}<span class="seat-preview-table"></span><strong id="preview-name">${escape(state.draft.name)}</strong><span class="seat-preview-chips"><i class="chip-icon gold"></i>1,000</span></div><div class="saved-looks-heading"><h3>我的造型</h3><span>仅存于此浏览器</span></div><div class="saved-looks" id="saved-looks">${savedLooksMarkup(state)}</div><p class="looks-hint">点击造型切换；点击「存入」保存当前搭配。</p></aside>
    </div>
    <div class="editor-footer"><div><button class="button secondary compact" data-action="random-avatar" data-testid="random-avatar">⤨ 随机灵感</button><button class="text-button" data-action="reset-avatar">恢复默认</button></div><button class="button primary" data-action="save-avatar" data-testid="save-avatar">保存造型 <span>→</span></button></div>
  </dialog>`;
}

function savedLooksMarkup(state) {
  return [0, 1, 2].map(index => `<div class="saved-look"><button data-action="load-look" data-index="${index}" aria-label="加载造型 ${index + 1}">${state.looks[index] ? avatarMarkup(sanitizeAvatar(state.looks[index]), '', { full: true }) : '<span class="empty-look">＋</span>'}<span>LOOK 0${index + 1}</span></button><button class="save-look-button" data-action="store-look" data-index="${index}">存入</button></div>`).join('');
}

function refreshEditor(state) {
  const scroll = $('#editor-options').scrollTop;
  $('#editor-options').innerHTML = editorOptions(state);
  $('#editor-options').scrollTop = scroll;
  document.querySelectorAll('.character-preview canvas, .seat-preview canvas').forEach(canvas => {
    renderAvatar(canvas, state.draft.avatar, { full: canvas.hasAttribute('data-full'), face: canvas.hasAttribute('data-face') });
  });
  paintAvatars($('#editor-options'));
}

export function openEditor(state, onSave) {
  if ($('#modal-root').children.length) return;
  state.draft = { name: state.profile.name, avatar: { ...state.profile.avatar } };
  state.tab = 'role';
  $('#modal-root').innerHTML = editorMarkup(state);
  paintAvatars($('#modal-root'));
  const dialog = $('#wardrobe-dialog');
  dialog.addEventListener('input', event => {
    if (event.target.id === 'player-name' && state.draft) {
      state.draft.name = event.target.value;
      $('#preview-name').textContent = sanitizeName(state.draft.name);
    }
  });
  dialog.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (target) editLook(state, target, onSave);
  });
  dialog.showModal();
  document.body.classList.add('modal-open');
}

function editLook(state, target, onSave) {
  if (target.dataset.option && state.draft) {
    state.draft.avatar[target.dataset.option] = Number(target.dataset.value);
    if (target.dataset.option !== 'character') state.draft.avatar.character = 0;
    refreshEditor(state);
    return;
  }
  if (target.dataset.tab && state.draft) {
    state.tab = target.dataset.tab;
    $('#wardrobe-dialog').querySelectorAll('[data-tab]').forEach(button => {
      button.classList.toggle('selected', button.dataset.tab === state.tab);
      button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
    });
    refreshEditor(state);
    $('#editor-options').scrollTop = 0;
    return;
  }
  switch (target.dataset.action) {
    case 'random-avatar':
      for (const [key, count] of Object.entries(AVATAR_LIMITS)) state.draft.avatar[key] = Math.floor(Math.random() * count);
      refreshEditor(state);
      break;
    case 'reset-avatar': state.draft.avatar = { ...DEFAULT_AVATAR }; refreshEditor(state); break;
    case 'save-avatar':
      onSave({ name: sanitizeName($('#player-name').value), avatar: sanitizeAvatar(state.draft.avatar) });
      break;
    case 'load-look': {
      const look = state.looks[Number(target.dataset.index)];
      if (look) { state.draft.avatar = sanitizeAvatar(look); refreshEditor(state); }
      else toast('这个位置还是空的，先存入一个造型吧。');
      break;
    }
    case 'store-look':
      state.looks[Number(target.dataset.index)] = { ...state.draft.avatar };
      store('ppc-looks', state.looks);
      $('#saved-looks').innerHTML = savedLooksMarkup(state);
      paintAvatars($('#saved-looks'));
      toast('这套造型，替你收好了。');
      break;
  }
}
