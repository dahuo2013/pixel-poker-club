export const ENERGY = 3;
export const STREETS = { preflop: '翻牌前', flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
const post = ['flop', 'turn', 'river'];
const early = ['flop', 'turn'];
const late = ['turn', 'river'];

export const SKILLS = [
  { id: 'detect', name: '私家侦探', cost: 2, phases: early, input: 'target', text: '查看对手两张底牌的花色，不看点数。对方会收到红字警告。' },
  { id: 'seer', name: '占卜师', cost: 3, phases: early, text: '提前看下一张公共牌。仅你可见牌面，全桌知道你发动了占卜。' },
  { id: 'lie', name: '测谎专家', cost: 2, phases: late, input: 'target', text: '对手现在是否已有两对或更强的成牌？只有你看得到是或否。' },
  { id: 'magic', name: '千面魔术师', cost: 3, phases: late, input: 'amount', text: '暗加注至最多一倍底池，不能暗全下。对手只能弃牌或盲跟，跟注后才知道金额。' },
  { id: 'bluff', name: '虚张声势', cost: 2, phases: post, input: 'card', text: '公开一张底牌。若所有对手都弃牌，额外奖励底池的 25%。' },
  { id: 'actor', name: '戏精影帝', cost: 1, phases: post, input: 'effect', text: '模仿一次查牌、占卜或换牌的广播与头顶特效。不改变任何牌。' },
  { id: 'tax', name: '收税官', cost: 2, phases: early, text: '你行动后，本街禁止下注和加注。所有人只能过牌、跟注或弃牌。' },
  { id: 'insurance', name: '保险经纪', cost: 3, phases: Object.keys(STREETS), input: 'insurance', text: '投保并立即全下或跟注全下。摊牌一池未赢，系统退还本手有效投入的 35%。' },
  { id: 'bounty', name: '赏金猎人', cost: 2, phases: ['preflop', 'flop'], input: 'target', text: '通缉一名对手。你赢池且对方曾投入筹码时，从其余额获得最多 2 个大盲。' },
  { id: 'swap', name: '顺手牵羊', cost: 3, phases: ['preflop'], input: 'target', text: '与未弃牌对手随机交换各一张底牌。双方可见新牌，全桌只知道换牌事件。' },
  { id: 'redraw', name: '老千洗牌手', cost: 3, phases: ['flop'], input: 'card', text: '公开弃掉一张底牌，立即从洗好的牌堆顶摸一张。新牌只有你能看见。' },
  { id: 'wild', name: '赌命狂徒', cost: 2, phases: ['preflop'], text: '所有未弃牌玩家，包括你，额外投入 2 个大盲。筹码不足则全下，不抵跟注。' },
];

export const EFFECTS = { detect: '私家侦探查牌', seer: '占卜师窥探了未来', redraw: '老千换牌' };
