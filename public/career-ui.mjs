import { CAREERS, EVENTS, MATCH_LENGTH, ULTIMATE_COST, roleOf, PATHS, EVOLUTIONS, cardInfo } from './model.mjs';
import { avatarMarkup, escape, formatChips } from './ui.mjs';
import { isWinningCard } from './client-state.mjs';

const icons = ['◈','♣','✦','◐','♥','☾','⚖','♛','⌛','♠','↓','ϟ'];
const accents = ['#e8b7ff', '#83e8cc', '#ffca7c'];
const groups = ['控牌 · 改变底牌', '洞察 · 信息与位置', '变局 · 改写规则'];
const roleColor = role => `--accent:${accents[role.group]}`;
const miniCard = card => miniCardMarkup(card, false);
function miniCardMarkup(card, winning) {
  if (card == null) return '<i class="night-card">?</i>';
  const info = cardInfo(card);
  return `<i class="night-card ${info.red ? 'red' : ''} ${winning ? 'winning-card' : ''}">${info.label}${info.suit}</i>`;
}
const bigCard = card => {
  const { red, label, suit } = cardInfo(card);
  return `<i aria-hidden="true" class="mirror-card ${red ? 'red' : ''}"><b>${label}</b><span>${suit}</span><b>${label}</b></i>`;
};

export function roster(state) {
  const role = roleOf(state.careerPick);
  const lobby = Boolean(state.room);
  const avatar = { ...state.profile.avatar, character: [7,2,4,5,8,1,6,3,7,5,6,1][CAREERS.indexOf(role)] };
  return `<div class="night-cover"><section class="night-panel roster" role="dialog" aria-label="选择职业" style="${roleColor(role)}">
    <header><div><small>RAIN CLUB　/　AFTER HOURS</small><h2>今晚，你是谁？</h2></div>
      <div>12 手 · 未出招的手回 1 灵感<br>第 4 手后进化 · 第 8 手后加成</div>
      <button data-action="career-close" aria-label="关闭职业选择">×</button></header>
    <div class="career-columns"><div class="career-grid">${groups.map((group, i) => `<section style="--accent:${accents[i]}">
      <h3>${group}</h3>${CAREERS.slice(i * 4, i * 4 + 4).map((r,j) =>
        `<button data-role="${r.id}" aria-pressed="${role === r}"><i>${icons[i * 4 + j]}</i>${r.name}<small>◆${r.cost}</small></button>`).join('')}</section>`).join('')}</div>
      <section class="role-sheet"><div class="role-top">${avatarMarkup(avatar, 'career-portrait', { seated: true })}
        <div><h2>${role.name}</h2><span>${role.motto}</span></div></div>
        <p><b>◆ ${role.cost}　${role.basic} · 隔手可用</b>${role.text}</p>
        <p><b>✦ ${ULTIMATE_COST}　${role.ultimate} · 每场一次</b>${role.detail}</p>
        <p class="role-plan">起始 2 / 4 · 一手一招。${role.cost === 1 ? '绝活后休息一手，可再用绝活。' : '连续两手蓄力，可在第 3 手放大招。'}</p>
      </section></div>
    <footer>${lobby ? '<button class="night-primary" data-action="career-confirm">锁定选择</button>' : `
      <label>练习开场 <select id="preview-event">
        ${[['', '正式节奏 · 2 点'], ['power', '抢先体验 · 满灵感'], ...Object.entries(EVENTS).filter(([key]) => key !== 'ferry')
          .map(([key, value]) => [key, `满灵感 · ${value[0]}`])].map(([key, label]) =>
          `<option value="${key}" ${state.preview === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <button data-action="career-friends">创建好友房</button>
      <button class="night-primary" data-action="career-play" data-testid="career-play">入座练习 →</button>`}</footer>
  </section></div>`;
}

export function careerHud(state) {
  const table = state.table, c = table.career, q = c.question;
  const role = roleOf(c.role), event = EVENTS[c.event];
  const lobby = !table.handNo && !q;
  const last = c.notices.at(-1) !== event?.[0] ? c.notices.at(-1) : '';
  const me = table.players.find(p => p.id === state.playerId);
  const rules = [c.low && '高低分池', c.fork && '时间分叉', c.flash && '六张公牌', event?.[0]].filter(Boolean);
  const standing = c.complete && !state.viewFinalHand ? `<div class="night-cover"><section class="night-panel night-result">
    <small>RAIN CLUB　/　LAST CALL</small><h2>今晚的牌王 · ${escape(c.ranking[0].name)}</h2>
    ${c.ranking.map((p,i) => `<p>${i+1}　${escape(p.name)} <b>${p.score >= 0 ? '+' : ''}${formatChips(p.score)}</b></p>`).join('')}
    ${table.result ? '<button data-action="toggle-ranking">查看最后一手</button>' : ''}
    <button data-action="leave" class="night-primary">返回酒馆</button></section></div>` : '';
  const vote = q ? `<div class="night-cover"><section class="night-panel night-choice" role="dialog" data-testid="career-question">
    <header><h2>${escape(q.title)}</h2><b><span data-turn-seconds></span>s</b></header><p>${escape(q.description)}</p>
    <div class="choice-cards">${q.cards.map(bigCard).join('')}</div>
    ${table.phase !== 'showdown' && me.inHand ? `<div class="night-context">我的牌 ${me.cards.map(miniCard).join('')}　桌面 ${table.board.map(miniCard).join('')}${c.second ? ` / ${c.second.map(miniCard).join('')}` : ''}</div>` : ''}
    <div class="night-actions ${q.previewCards ? 'mirror-pair' : ''}">${q.choices ? q.choices.map((label,i) =>
      `<button data-answer="${i}" data-key="${q.key}">${q.previewCards ? bigCard(q.previewCards[i]) : ''}${escape(label)}</button>`).join('')
      : '等待其他玩家锁定选择…'}</div></section></div>` : '';
  const skills = state.careerOpen && !q && !c.complete ? `<div class="night-cover"><section class="night-panel night-skills" role="dialog" style="${roleColor(role)}">
    <header><h2>${role.name} · ◆ ${c.energy}/4</h2><small>每手一招 · 隔手冷却 · 不出招回 1</small>
      <button data-action="career-skill" aria-label="收起招式">×</button></header>
    ${c.path != null ? `<p class="event-copy">${(EVOLUTIONS[c.role] || PATHS)[c.path]}</p>` : ''}
    ${event ? `<p class="event-copy">${event[0]} · ${event[1]}</p>` : ''}
    <div class="night-context">底牌 ${me.cards.map(miniCard).join('')}　公共牌 ${table.board.map(miniCard).join('')}　酒馆金 ${c.bank}</div>
    ${c.skills.map((skill,i) => `<article><b>${i ? '大招' : '绝活'} · ${i ? role.ultimate : role.basic}　◆ ${skill.cost}</b>
      <p>${i ? role.detail : role.text}</p><div class="night-actions">
      ${skill.reason ? `<span>${escape(skill.reason)}</span>` : skill.choices.map((label,index) =>
        `<button data-power="${i}" data-index="${index}">${escape(label)}</button>`).join('')}</div></article>`).join('')}
    ${c.notes.length ? `<p>仅你可见 · ${escape(c.notes.join(' · '))}</p>` : ''}
  </section></div>` : '';
  return `<section class="night-hud" style="${roleColor(role)}">
    <button class="night-token" data-action="${c.complete ? 'toggle-ranking' : lobby ? 'career-select' : 'career-skill'}" data-testid="career-skills">
      <b>${role.name}　${c.complete ? '查看排名' : lobby ? '换职业' : `◆ ${c.energy}/4`}</b>
      <span>${table.handNo}/${MATCH_LENGTH} 手　骚动 ${'▰'.repeat(c.heat)}${'▱'.repeat(4-c.heat)}</span>
      ${!lobby ? `<span class="role-status">${c.locked ? '本街不能加注' : c.cast ? '本手已出招' : c.recover ? '蓄力中 · 结算 +1' : c.energy === 4 ? '灵感已满' : '本手已结算'}${c.ultimateUsed ? ' · 大招已用' : ''}</span>` : ''}
      ${!lobby && c.skills.some(s => s.choices.length) ? '<strong>有招可用 ›</strong>' : ''}</button>
    <aside class="night-feed" aria-live="polite">
      ${rules.length ? `<b>${rules.join(' · ')}</b>` : ''}${last ? `<span>${escape(last)}</span>` : ''}
      ${event && table.phase === 'preflop' ? `<small>${event[1]}</small>` : ''}
      ${c.notes.length || c.extras.length ? `<em>仅你可见 · ${escape(c.notes.at(-1) || '')} ${c.extras.map(miniCard).join('')}</em>` : ''}
        ${table.result ? '' : secondBoard(state)}
    </aside>${skills}${vote}${standing}
  </section>`;
}

export function secondBoard(state) {
    const cards = state.table.career?.second;
    if (!cards) return '';
    return `<div class="second-line">乙 · ½ ${cards.map(card => miniCardMarkup(card, isWinningCard(state, card, 'second'))).join('')}</div>`;
}
