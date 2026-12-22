import { CAREERS, EVENTS, MATCH_LENGTH, ULTIMATE_COST, SKILL_BUDGET_BB, roleOf, PATHS, EVOLUTIONS, cardInfo } from './model.mjs';
import { avatarMarkup, escape, formatChips } from './ui.mjs';
import { handOutcome, isWinningCard } from './client-state.mjs';
import { CAST, CELL, DURATION, STAGE, hasCareerArt } from './career-art.mjs';

const groups = ['控牌 · 选好牌', '先机 · 看穿局势', '变局 · 争奖金'];
const demos = { idle: '待机', basic: '绝活', ultimate: '大招', win: '赢牌', loss: '输牌' };
const roleColor = role => `--accent:${CAST[role.id].light};--tint:${CAST[role.id].color}`;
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

export function careerActor(player, className, mirror = false) {
  if (!hasCareerArt(player.role)) return '';
  return `<canvas class="${className}" width="${STAGE.width}" height="${STAGE.height}" aria-hidden="true"
    data-actor="${escape(player.id)}" data-career="${player.role}" data-mirror="${mirror ? 1 : 0}"></canvas>`;
}

function roleButton(role, selected) {
  const portrait = hasCareerArt(role.id)
    ? `<canvas data-portrait="${role.id}" width="${CELL.width}" height="${CELL.height}" aria-hidden="true"></canvas>`
    : `<i>${role.icon}</i>`;
  return `<button data-role="${role.id}" aria-pressed="${selected}" style="${roleColor(role)}">
    <small>◆${role.cost}</small>${portrait}<span>${role.name}</span></button>`;
}

function showcase(state, role) {
  const hasArt = hasCareerArt(role.id);
  return `<section class="role-showcase">
    <div class="role-top"><h2>${role.name}</h2><small>${groups[role.group]}</small>
      ${hasArt ? `<button data-action="toggle-scene-motion"><i data-motion-icon></i> <span data-motion-label></span></button>` : ''}</div>
    <span class="role-motto">${role.motto}</span>
    <div class="role-stage">${hasArt
      ? `<canvas data-testid="career-preview" data-career="${role.id}" width="${STAGE.width}" height="${STAGE.height}"
          role="img" aria-label="${role.name} · ${demos[state.careerDemo]}"></canvas>`
      : avatarMarkup({ ...state.profile.avatar, character: role.portrait }, 'career-portrait', { seated: true })}</div>
    ${hasArt ? `<div class="role-demos" role="group" aria-label="动作预览，不消耗灵感">
      ${Object.entries(demos).map(([key, label]) =>
        `<button data-demo="${key}" aria-pressed="${state.careerDemo === key}">${label}</button>`).join('')}</div>` : ''}
  </section>`;
}

export function roster(state) {
  const role = roleOf(state.careerPick);
  const lobby = Boolean(state.room);
  return `<div class="night-cover"><section class="night-panel roster" role="dialog" aria-label="选择职业" style="${roleColor(role)}">
    <header><div><small>RAIN CLUB　/　AFTER HOURS</small><h2>今晚，你是谁？</h2></div>
      <div>${MATCH_LENGTH} 手 · 不出招回 1 灵感<br>4 手后进化回满 · 8 手后加成</div>
      <button data-action="career-close" aria-label="关闭职业选择">×</button></header>
    <div class="role-sheet">
      <div class="career-grid">${CAREERS.map(r => roleButton(r, r === role)).join('')}</div>
      ${showcase(state, role)}
      <div class="role-rules">
        <p><b>绝活 · ${role.basic}　◆ ${role.cost} <small>隔手可用</small></b>${role.text}</p>
        <p><b>大招 · ${role.ultimate}　◆ ${ULTIMATE_COST} <small>每场一次</small></b>${role.detail}</p>
      </div>
      <p class="role-plan">每手一招 · ${role.prizes ? `专属奖金每场上限 ${SKILL_BUDGET_BB}BB` : '蓄力两手即可放大招'}${hasCareerArt(role.id) ? '　/　动作预览不消耗灵感' : ''}</p>
    </div>
    <footer>${lobby ? '<button class="night-primary" data-action="career-confirm">锁定选择</button>' : `
      <label>练习开场 <select id="preview-event">
        ${[['', '正式节奏 · 2 点'], ['power', '抢先体验 · 满灵感'], ...Object.entries(EVENTS).filter(([key]) => key !== 'ferry')
          .map(([key, value]) => [key, `满灵感 · ${value[0]}`])].map(([key, label]) =>
          `<option value="${key}" ${state.preview === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <button data-action="career-friends">创建好友房</button>
      <button class="night-primary" data-action="career-play" data-testid="career-play">入座练习 →</button>`}</footer>
  </section></div>`;
}

function recentCaster(state) {
  if (state.table.result) return;
  const [id, cast] = [...state.casts].at(-1) || [];
  if (!cast) return;
  const question = state.table.career.question;
  if (question ? question.key !== cast.questionKey : Date.now() - cast.at >= DURATION[cast.mode]) return;
  return state.table.players.find(p => p.id === id && p.effect && hasCareerArt(p.role));
}

export function careerHud(state) {
  const table = state.table, c = table.career, q = c.question;
  const role = roleOf(c.role), event = EVENTS[c.event];
  const lobby = !table.handNo && !q;
  const ready = !lobby && !c.complete && c.skills.some(skill => skill.choices.length);
  const last = c.notices.at(-1) !== event?.[0] ? c.notices.at(-1) : '';
  const me = table.players.find(p => p.id === state.playerId);
  const caster = recentCaster(state);
  const cut = caster && !q ? `<div class="cast-cut" aria-hidden="true" style="${roleColor(roleOf(caster.role))}" hidden>
    ${careerActor(caster, 'cut-actor')}
    <div><span>${escape(caster.name)} · ${state.casts.get(caster.id).mode === 'ultimate' ? '大招' : '绝活'}</span>
      <b>${escape(caster.effect.text)}</b></div></div>` : '';
  const rules = [c.low && '高低分池', c.fork && '时间分叉', c.flash && '六张公牌', event?.[0]].filter(Boolean);
  const standing = c.complete && !state.viewFinalHand ? `<div class="night-cover"><section class="night-panel night-result">
    ${handOutcome(table, me) ? careerActor(me, 'last-actor') : ''}
    <small>RAIN CLUB　/　LAST CALL</small><h2>今晚的牌王 · ${escape(c.ranking[0].name)}</h2>
    ${c.ranking.map((p,i) => `<p>${i+1}　${escape(p.name)} <b>${p.score >= 0 ? '+' : ''}${formatChips(p.score)}</b></p>`).join('')}
    ${table.result ? '<button data-action="toggle-ranking">查看最后一手</button>' : ''}
    <button data-action="leave" class="night-primary">返回酒馆</button></section></div>` : '';
  const vote = q ? `<div class="night-cover"><section class="night-panel night-choice" role="dialog" data-testid="career-question">
    <header>${caster ? careerActor(caster, 'choice-actor') : ''}<h2>${escape(q.title)}</h2><b><span data-turn-seconds></span>s</b></header><p>${escape(q.description)}</p>
    <div class="choice-cards">${q.cards.map(bigCard).join('')}</div>
    ${table.phase !== 'showdown' && me.inHand ? `<div class="night-context">我的牌 ${me.cards.map(miniCard).join('')}　桌面 ${table.board.map(miniCard).join('')}${c.second ? ` / ${c.second.map(miniCard).join('')}` : ''}</div>` : ''}
    <div class="night-actions ${q.previewCards ? 'mirror-pair' : ''}">${q.choices ? q.choices.map((label,i) =>
      `<button data-answer="${i}" data-key="${q.key}">${q.previewCards ? bigCard(q.previewCards[i]) : ''}${escape(label)}</button>`).join('')
      : '等待其他玩家锁定选择…'}</div></section></div>` : '';
  const skills = state.careerOpen && !q && !c.complete ? `<div class="night-cover skill-cover"><section class="night-panel night-skills" role="dialog" aria-label="职业技能" style="${roleColor(role)}">
    <header><h2>${role.name} · ◆ ${c.energy}/4</h2><small>每手一招 · 隔手冷却 · 不出招回 1</small>
      <button data-action="career-skill" aria-label="收起招式">×</button></header>
    ${c.path != null ? `<p class="event-copy">${(EVOLUTIONS[c.role] || PATHS)[c.path]}</p>` : ''}
    ${event ? `<p class="event-copy">${event[0]} · ${event[1]}</p>` : ''}
    <div class="night-context">底牌 ${me.cards.map(miniCard).join('')}　公共牌 ${table.board.map(miniCard).join('')}　事件金 ${formatChips(c.bank)}</div>
    ${c.prizeLeft != null ? `<p class="role-purse" data-testid="career-purse">专属奖金剩余 ${formatChips(c.prizeLeft)} / ${formatChips(SKILL_BUDGET_BB * table.bigBlind)} · 不足时按余额发放，结算到账</p>` : ''}
    ${c.skills.map((skill,i) => `<article><b>${i ? '大招' : '绝活'} · ${i ? role.ultimate : role.basic}　◆ ${skill.cost}</b>
      <p>${i ? role.detail : role.text}</p><div class="night-actions">
      ${skill.reason ? `<span>${escape(skill.reason)}</span>` : skill.choices.map((label,index) =>
        `<button data-power="${i}" data-index="${index}">${escape(label)}</button>`).join('')}</div></article>`).join('')}
    ${c.notes.length ? `<p>仅你可见 · ${escape(c.notes.join(' · '))}</p>` : ''}
  </section></div>` : '';
  return `<section class="night-hud" style="${roleColor(role)}">
    ${cut}
    <aside class="career-badge">
      ${careerActor(me, 'token-actor')}
      <div><b>${role.name}　◆ ${c.energy}/4</b>
      <span>${table.handNo}/${MATCH_LENGTH} 手　骚动 ${'▰'.repeat(c.heat)}${'▱'.repeat(4-c.heat)}</span>
      ${!lobby ? `<span class="role-status">${c.locked ? '本街不能加注' : c.cast ? '本手已出招' : c.recover ? '蓄力中 · 结算 +1' : c.energy === 4 ? '灵感已满' : '本手已结算'}${c.ultimateUsed ? ' · 大招已用' : ''}</span>` : ''}
      ${c.prizeWon ? `<strong class="role-prize" data-testid="career-prize">本手技能奖 +${formatChips(c.prizeWon)}</strong>` : ''}</div>
    </aside>
    <button class="pixel-button night-token ${ready ? 'ready' : ''}" data-action="${c.complete ? 'toggle-ranking' : lobby ? 'career-select' : 'career-skill'}"
      aria-haspopup="dialog" data-testid="career-skills">
      <span class="sr-only">${role.name} · </span><b>${c.complete ? '排名' : lobby ? '换职业' : '技能'}</b>
      ${!lobby && !c.complete ? `<small>◆${c.energy}/4</small>` : ''}
      ${ready ? '<span class="sr-only">有招可用</span>' : ''}
    </button>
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
