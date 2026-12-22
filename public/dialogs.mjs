import { $, escape } from './ui.mjs';
import { coachHelp } from './coach-ui.mjs';
import { inviteLinks } from './client-state.mjs';

let toastTimer;

export function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3600);
}

export function closeModal(state) {
  const dialog = $('#modal-root dialog');
  dialog?.close();
  $('#modal-root').innerHTML = '';
  state.draft = null;
  document.body.classList.remove('modal-open');
}

export function openSimpleModal(title, content, footer) {
  if ($('#modal-root').children.length) return;
  $('#modal-root').innerHTML = `<dialog class="simple-dialog" aria-labelledby="simple-title"><div class="modal-heading"><h2 id="simple-title">${title}</h2><button class="icon-button" data-action="close-modal" aria-label="关闭">×</button></div><div class="simple-content">${content}</div><div class="simple-footer">${footer || '<button class="button primary" data-action="close-modal">知道了，去玩一手</button>'}</div></dialog>`;
  $('#modal-root dialog').showModal();
  document.body.classList.add('modal-open');
}

export function showHelp(state) {
  if (state.table?.career) {
    openSimpleModal('职业娱乐局 · 12 手', '<p>开局有 2 点灵感。每手最多一招：绝活花 1–2 点，用完隔一手；大招花 4 点，每场一次。参与但不出招回 1 点。</p><p>第 4 手后进化并回满灵感，不重置已用的大招。第 8 手后选加成。骚动满 4 可投票选事件，最后按净赢排名。</p><p>有奖金的职业各有 12 个大盲（BB）的专属额度，和事件金分开。本手结算时发放，余额不足按剩余额度算，不计入底池。拳王的赞助由擂台赢家分。</p>');
    return;
  }
  if (state.table?.coach) {
    openSimpleModal('六人桌 · 读懂数据', coachHelp());
    return;
  }
  openSimpleModal('一手德州，如何开始？', `<p>每人拿到 <b>2 张底牌</b>，桌上依次发出 <b>5 张公共牌</b>。从这 7 张牌中，选出最好的 5 张比大小，也可以让其他玩家全部弃牌来赢得底池。</p><div class="help-flow"><span>底牌</span>→<span>翻牌 3 张</span>→<span>转牌 1 张</span>→<span>河牌 1 张</span></div><p>每一轮可以 <b>过牌、跟注、加注或弃牌</b>。没有人下注时才能过牌；全下后无需继续操作，服务器会处理主池和边池。</p><div class="hand-rank-guide"><strong>牌型由大到小</strong><p>同花顺 › 四条 › 葫芦 › 同花 › 顺子 › 三条 › 两对 › 一对 › 高牌</p></div><p class="muted">20 秒不行动：能过牌则过牌，否则弃牌。筹码用完后，可以在局间免费补满。所有筹码仅用于本次娱乐牌局。</p>`);
}

export function leavePrompt(state) {
  openSimpleModal('先离开一会儿？', `<p>${state.table?.legal || state.table?.players.find(player => player.id === state.playerId)?.inHand && !state.table?.result ? '离开会放弃当前这一手牌。' : ''}你保存的角色造型不会丢失。</p>`, '<button class="button secondary" data-action="close-modal">继续坐着</button><button class="button primary" data-action="leave">确认离开</button>');
}

export async function copyInvite(state) {
  if (!state.welcomed) return toast('连接恢复后再邀请朋友。');
  const room = state.room;
  if (room.inviteError) return toast(room.inviteError);
  const links = inviteLinks(location.origin, room.code, state.lanHosts);
  const code = `<p>房间码：<b>${escape(room.code)}</b></p>`;
  const done = '<button class="button primary" data-action="close-modal">完成</button>';
  if (!links.length) {
    const link = escape(`${location.origin}/?room=${encodeURIComponent(room.code)}`);
    openSimpleModal('本机邀请', `${code}
      <p>用新标签页作为另一位玩家入座，或复制下方链接到新的浏览器窗口。</p>
      <input class="invite-link-input" aria-label="本机邀请链接" readonly value="${link}">
      <p class="muted">仅限这台电脑。其他设备加入请参考 README 的「局域网邀请」。</p>`,
      `<a class="button primary" href="${link}" target="_blank" rel="noopener">在新标签页加入 ↗</a>`);
    $('.invite-link-input').addEventListener('click', event => event.target.select());
    $('.simple-footer a').addEventListener('click', event => event.currentTarget.closest('dialog').close());
    return;
  }
  const localNetwork = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(new URL(links[0]).hostname);
  const hint = localNetwork ? '只适用于能访问这台电脑的同一局域网。' : '好友打开链接即可加入当前房间。';
  if (links.length === 1 && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(links[0]);
      toast(`邀请链接已复制，房间码 ${room.code}。${hint}`);
      return;
    } catch (error) {
      if (error.name !== 'NotAllowedError') console.warn('复制邀请链接失败：', error);
    }
  }
  const instruction = links.length > 1 ? '检测到多个网络，请选择与好友同一网络的地址。' : '浏览器无法自动复制，请手动复制链接。';
  openSimpleModal('邀请朋友', `${code}<p>${instruction}</p>
    ${links.map(link => `<input class="invite-link-input" aria-label="邀请链接" readonly value="${escape(link)}">`).join('')}
    <p class="muted">${hint}</p>`, done);
  const inputs = document.querySelectorAll('.invite-link-input');
  inputs.forEach(input => input.addEventListener('click', () => input.select()));
  if (inputs.length === 1) inputs[0].select();
}
