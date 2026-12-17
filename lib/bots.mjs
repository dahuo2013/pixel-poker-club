import { randomInt } from 'node:crypto';
import { evaluateHand } from './poker.mjs';
import { careerOptions } from './career-skills.mjs';
import { DEFAULT_AVATAR } from '../public/shared.mjs';

// Bots are the café regulars; a full table seats eight of them plus one returning face.
const BOT_STYLES = [
  ['小雨', { character: 1 }],
  ['老海', { character: 3 }],
  ['玛格丽特', { character: 6 }],
  ['阿哲', { character: 2 }],
  ['老K', { character: 7 }],
  ['林夏', { character: 4 }],
  ['奥蒂斯', { character: 5 }],
  ['普丽娅', { character: 8 }],
  ['老海的徒弟', { character: 3 }],
];

export function botProfile(index) {
  const [name, avatar] = BOT_STYLES[index % BOT_STYLES.length];
  return { name, avatar: { ...DEFAULT_AVATAR, ...avatar } };
}

export function tryBotSkill(table, player) {
  if (randomInt(100) >= 20) return;
  const options = table.options(player);
  const skills = Object.keys(options).filter(id => id !== 'insurance');
  if (!skills.length) return;
  const skill = skills[randomInt(skills.length)];
  const targets = table.players.filter(p => p !== player && p.inHand && !p.folded);
  table.useSkill(player.id, {
    skill, target: targets[randomInt(targets.length)].id, card: randomInt(2),
    effect: ['detect', 'seer', 'redraw'][randomInt(3)], amount: options[skill].min,
  });
}

export function tryCareer(table, player) {
  if (table.preview && table.handNo === 1 && ['preflop', 'flop'].includes(table.phase)) return;
  if (randomInt(100) > 32) return;
  for (const ultimate of [true, false]) {
    const { choices } = careerOptions(table, player, ultimate);
    if (!choices.length) continue;
    if (!ultimate && !player.ultimate && table.handNo < 9 && randomInt(3)) return;
    const [a,b] = player.cards.map(c => c % 13);
    if (player.role === 'twin' && !ultimate && (a === b || Math.max(a,b) >= 9)) return;
    const index = player.role === 'mirror' && ultimate ? Number(a < b) : randomInt(choices.length);
    table.useSkill(player.id, { ultimate, index });
    return;
  }
}

export function chooseBotAction(table) {
  const player = table.players.find(candidate => candidate.id === table.toAct);
  const legal = table.legalActions(player?.id);
  if (!legal) throw new Error('Bot has no legal action.');
  if (table.preview && table.handNo === 1 && table.phase === 'preflop' && table.currentBet === table.bigBlind) {
    return { action: legal.canCheck ? 'check' : 'call' };
  }
  const ranks = player.cards.map(card => card % 13 + 2).sort((a, b) => b - a);
  const suited = Math.floor(player.cards[0] / 13) === Math.floor(player.cards[1] / 13);
  const board = table.hiddenRiver != null ? table.board.slice(0,4) : table.board;
  const category = board.length >= 3
    ? evaluateHand([...player.cards, ...board]).score[0] : null;
  const strength = category === null
    ? (ranks[0] === ranks[1] ? 0.74 : (ranks[0] + ranks[1]) / 42 + (suited ? 0.1 : 0))
    : Math.min(0.96, 0.2 + category * 0.18 + ranks[0] / 150);
  const roll = randomInt(100) / 100;
  if (table.secret) return { action: roll < strength + 0.18 ? 'call' : 'fold' };
  const price = legal.callAmount / Math.max(1, table.pot + legal.callAmount);
  if (legal.canCall && price > strength * 0.65 && roll > strength * 0.8) return { action: 'fold' };
  if (legal.canRaise && strength > 0.53 && roll < 0.19) {
    const target = Math.min(legal.maxRaiseTo,
      Math.max(legal.minRaiseTo, table.currentBet + Math.max(table.bigBlind, Math.floor(table.pot * 0.45))));
    return { action: 'raise', amount: target };
  }
  return { action: legal.canCheck ? 'check' : 'call' };
}
