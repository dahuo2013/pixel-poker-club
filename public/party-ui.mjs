import { ENERGY, SKILLS, EFFECTS, STREETS, cardInfo } from './model.mjs';
import { escape } from './ui.mjs';

function skillControls(state, rule, option, me, seats) {
  const table = state.table;
  if (!option) return `<strong class="skill-unavailable">${escape(table.party.reasons[rule.id])}</strong>`;
  const choice = (value, name) => `<button type="submit" value="${value}">${name}</button>`;
  switch (rule.input) {
    case 'target':
      return '从左到右，点选发动：' + seats.map((p, index) => option.targets.includes(p.id)
        ? choice(escape(p.id), `${index} · ${escape(p.name)}`) : '').join('');
    case 'card':
      return (rule.id === 'bluff' ? '亮出' : '弃掉并重抽') + me.cards.map((card, i) => {
        const info = cardInfo(card);
        return choice(i, `${info.label}${info.suit}`);
      }).join('');
    case 'effect':
      return Object.entries(EFFECTS).map(([key, value]) => choice(key, `假装 · ${value}`)).join('');
    case 'amount':
      return `<label>加注至 ${option.min}–${option.max} <input type="number" name="amount" min="${option.min}" max="${option.max}" value="${option.min}" required></label>${choice('', '暗加注')}`;
    case 'insurance':
      return option.actions.map(key => choice(key, key === 'raise' ? `投保并全下 ${me.chips}` : `投保并跟注 ${table.legal.callAmount}`)).join('');
    default: return choice('', `发动 · ${rule.cost} 能量`);
  }
}

export function partyMarkup(state, me, seats) {
  const { party, phase, legal } = state.table;
  const selected = SKILLS.find(skill => skill.id === state.picking);
  const groups = ['情报', '诈唬', '控池', '混沌'];
  const privateInfo = [party.warned && '你被查牌了', me.wanted && '你被通缉了', ...party.notes].filter(Boolean);
  const banner = [party.tax && (party.tax === state.table.toAct ? '行动后封注' : '本街禁止加注'), party.events.at(-1)].filter(Boolean);
  return `<section class="party-hud" aria-label="娱乐模式">
    <button class="skill-toggle" data-action="skills" data-testid="skills" aria-expanded="${Boolean(selected)}">
      ✦ 娱乐技能 <b>${party.energy}/${ENERGY}</b>${legal ? ` · <span data-turn-seconds></span>s` : ''}</button>
    ${banner.length ? `<div class="skill-feed" role="status">${escape(banner.join(' · '))}</div>` : ''}
    ${privateInfo.length ? `<div class="skill-private" role="status"><b>仅你可见</b> ${privateInfo.map(text =>
      `<span class="${text.startsWith('你被') ? 'warning' : ''}">${escape(text)}</span>`).join(' · ')}</div>` : ''}
    ${selected ? `<div class="skill-shade" data-action="skills"></div><div class="skill-panel" role="dialog" aria-label="娱乐技能">
      <header><strong>✦ ${STREETS[phase]} · ${party.energy}/${ENERGY} 能量</strong>
        <span>每手回满 · 每招限一次${legal ? ' · 剩 <b data-turn-seconds></b> 秒' : ''}</span>
        <button type="button" data-action="skills" aria-label="关闭技能">×</button></header>
      <div class="skill-grid">${groups.map((name, i) => `<section><h3>${name}</h3>${SKILLS.slice(i * 3, i * 3 + 3).map(rule =>
        `<button data-skill="${rule.id}" class="${party.options[rule.id] ? 'ready' : ''}" aria-pressed="${selected === rule}">${rule.name} <b>${rule.cost}</b></button>`).join('')}</section>`).join('')}</div>
      <p><b>${selected.name} · ${selected.cost} 能量</b>　${selected.phases.map(key => STREETS[key]).join(' / ')}<br>${selected.text}</p>
      <form id="cast-skill">${skillControls(state, selected, party.options[selected.id], me, seats)}</form>
    </div>` : ''}
  </section>`;
}
