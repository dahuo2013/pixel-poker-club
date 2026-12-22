import { cardInfo } from './model.mjs';
import { escape, formatChips } from './ui.mjs';

const streets = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌' };
const labels = { check: '过牌', call: '跟注', fold: '弃牌', raise: '加注至' };
const verdict = { match: '符合思路', choice: '可选路线', review: '值得复盘' };
const seats = { UTG: '枪口位', HJ: '中位', CO: '关煞位', BTN: '按钮位', SB: '小盲', BB: '大盲' };
const position = code => `${code} · ${seats[code]}`;

export function lessonPicker() {
  return `<div class="lesson-picker"><section>
    <small>6-MAX　/　50 BB　/　1 位学员 + 5 位机器人</small>
    <h3>从哪个位置开始？</h3>
    <p>前位练习收紧开池，后位练习争夺盲注，盲位练习防守。每手轮换位置，六手坐遍全桌。</p>
    <label>首手位置 <select id="coach-position" aria-label="首手位置">
      ${Object.keys(seats).map(key => `<option value="${key}">${position(key)}</option>`).join('')}
    </select></label>
    <p>打完后回看行动顺序、多人权益和下注尺度。参考范围和建议来自本地规则，不是完整 GTO 求解。</p>
    <button class="button primary" data-action="coach-play" data-testid="coach-play">开始六人桌 →</button>
  </section></div>`;
}

export function coachHelp() {
  return `<p>每手 6 人，起始筹码各 50 个大盲（BB）。翻牌前按 UTG → HJ → CO → BTN → SB → BB 行动，翻牌后从按钮左边首位未弃牌者开始。有人弃牌后，你的相对位置会改变。</p>
    <p>翻牌前首次加注叫开池，再加注叫 3-bet。如果开池后已有人跟注，此时再加注叫挤压。只跟到大盲的金额叫跛入。点「提示」查看当前思考方向，复盘中可展开无人入池时的位置范围图。</p>
    <p>权益按当前未弃牌对手随机发牌估算，平分按实际人数分摊。若之后无人再投入，跟注门槛 = 跟注额 ÷ 跟注后底池。SPR 是有效后手与底池之比。实际对手会筛选牌，这些参考不是求解器的精确均衡策略。</p>`;
}

function cards(values) {
  return values.map(value => {
    const { label, suit, red } = cardInfo(value);
    return `<i class="night-card ${red ? 'red' : ''}">${label}${suit}</i>`;
  }).join('');
}

function actionName(spot, action, size) {
  if (action === 'raise') return `${spot.call || spot.street === 'preflop' ? '加注至' : '下注'} ${formatChips(size)}`;
  if (action === 'call') return `跟注 ${formatChips(spot.call)}`;
  return labels[action];
}

function meter(label, amount) {
  return `<div class="coach-meter"><span>${label}</span><i><b style="width:${amount}%"></b></i><strong>${amount}%</strong></div>`;
}

function rangeChart(spot) {
  if (!spot.openingRange) return '';
  const ranks = [...'AKQJT98765432'];
  const range = new Set(spot.openingRange);
  const cells = ranks.flatMap((a, i) => ranks.map((b, j) => {
    const hand = i === j ? a + b : i < j ? a + b + 's' : b + a + 'o';
    return `<span class="${range.has(hand) ? 'open' : ''} ${hand === spot.made ? 'held' : ''}">${hand}</span>`;
  }));
  return `<details class="coach-range"><summary>${spot.position} 无人入池 · 参考开池范围</summary>
    <small>绿色：可开池　金框：本手　s 同花色 / o 不同花色 / T 代表 10</small>
    <div>${cells.join('')}</div></details>`;
}

function analysis(spot) {
  const suggestions = spot.suggestions.map(action => actionName(spot, action, spot.sizing)).join(' 或 ');
  let opened = spot.street === 'preflop';
  const line = spot.line.map(([pos, action, amount]) => {
    const label = action === 'raise' && !opened ? '下注' : labels[action];
    if (action === 'raise') opened = true;
    return `${pos} ${label}${amount ? ' ' + formatChips(amount) : ''}`;
  }).join(' → ');
  const model = spot.street === 'river' && spot.opponents === 1
    ? `枚举 ${spot.samples} 种对手底牌` : `模拟 ${spot.samples} 次，存在抽样误差`;
  return `<div class="coach-snapshot">
      <b>${spot.opponents + 1} 人在局 · ${spot.behind} 人待行动（不含你）</b>
      ${spot.street !== 'preflop' ? ` · ${spot.inPosition ? '有位置' : '位置不利'}` : ''}
      <br>对手：${escape(spot.activePositions.join('、'))}${spot.allInOpponents ? `（${spot.allInOpponents} 人已全下）` : ''}
      ${spot.board.length && spot.preflopRaiser ? ` · 翻牌前最后加注：${escape(spot.preflopRaiser)}` : ''}
      <br>本轮：${escape(line || '你先行动')}
      <br>行动前底池 ${spot.pot}　待跟 ${spot.call}　后手 ${spot.stack}　SPR ${(spot.effective / spot.pot).toFixed(1)}
      <br>${escape(spot.made)}　${escape(spot.texture)} ${escape(spot.draw)}
    </div>
    <h3>参考：${suggestions}</h3>
    ${meter(`对 ${spot.opponents} 人权益`, spot.equity)}
    ${spot.required === null ? '<p>无需跟注，可以免费过牌。</p>'
      : `${meter('跟注门槛', spot.required)}<small>若无人再投入：${spot.call} ÷ (${spot.pot} + ${spot.call}) = ${spot.required}%</small>`}
    <p>${escape(spot.tip)}</p>
    ${rangeChart(spot)}
    <small>${model}。假设所有未弃牌者都持随机牌并摊牌，同牌力按人数平分。实际下注范围通常更强。</small>`;
}

function review(state) {
  const { reviews } = state.table.coach;
  const hand = reviews[state.reviewIndex];
  const spot = hand.decisions[state.decisionIndex];
  return `<div class="coach-cover"><section class="coach-report" role="dialog" aria-label="逐手复盘" data-testid="coach-review">
    <header><div><small>GTO　/　六人桌 · 启发式建议</small>
      <h2>第 ${hand.hand} 手复盘 <span>${hand.net >= 0 ? '+' : ''}${formatChips(hand.net)}</span></h2></div>
      <label>最近十手 <select id="coach-history" aria-label="复盘历史">${reviews.map((item, index) =>
        `<option value="${index}" ${index === state.reviewIndex ? 'selected' : ''}>第 ${item.hand} 手 · ${item.position}</option>`).join('')}</select></label>
      <button data-action="coach-review" aria-label="收起复盘">×</button></header>
    <div class="coach-cards">${cards(hand.hole)}<span>${position(hand.position)}</span>
      ${spot?.board.length ? `<span>当时桌面</span>${cards(spot.board)}` : ''}</div>
    ${spot ? `<div class="coach-body">
      <nav aria-label="决策记录">${hand.decisions.map((step, i) => `<button data-action="coach-step" data-index="${i}"
        data-status="${step.status}" aria-pressed="${state.decisionIndex === i}"><small>${i+1} · ${streets[step.street]}</small>
        <b>${actionName(step, step.action, step.amount)}</b><span>${verdict[step.status]}</span></button>`).join('')}</nav>
      <article>${analysis(spot)}</article></div>` : '<p>其他玩家都已弃牌，本手没有需要复盘的操作。</p>'}
    <footer><button data-action="coach-review">查看牌桌</button>
      ${state.table.result ? '<button class="coach-primary" data-action="start" data-testid="coach-next">下一手 →</button>' : ''}
    </footer>
  </section></div>`;
}

export function coachHud(state) {
  const { coach } = state.table;
  return `<aside class="coach-hud">
    <strong>${position(coach.position)}</strong><span><span>六人桌 · 50 BB · </span>${coach.remaining} 人在局</span>
    <div>${coach.hint ? `<button data-action="coach-hint" aria-expanded="${state.coachHint}">${state.coachHint ? '收起提示' : '提示'}</button>` : ''}
      ${coach.reviews.length ? '<button data-action="coach-review">复盘记录</button>' : ''}</div>
    ${state.coachHint && coach.hint ? `<p>${escape(coach.hint)}</p>` : ''}
  </aside>${state.reviewOpen && coach.reviews.length ? review(state) : ''}`;
}
