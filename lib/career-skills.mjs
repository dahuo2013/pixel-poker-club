import { randomInt } from 'node:crypto';
import { evaluateHand } from './poker.mjs';
import { cardInfo, SUITS } from '../public/shared.mjs';

const face = c => cardInfo(c).label + cardInfo(c).suit;
const ranks = Array.from({length: 13}, (_, i) => cardInfo(i).label);
const targets = (t, p) => t.players.filter(q => q !== p && q.inHand && !q.folded);
const draw = t => t.deck.splice(t.predicted ? -3 : -1, 1)[0];

export function careerOptions(t, p, ult) {
  const cost = ult ? 4 : p.discount ? 1 : 2;
  const no = reason => ({ reason, choices: [], cost });
  const legal = t.legalActions(p.id);
  if (ult && p.ultimate) return no('本场已发动大招');
  if (!ult && p.cooldown && p.cooldown >= t.handNo) return no('冷却至第 ' + (p.cooldown + 1) + ' 手');
  if (p.cast) return no('本手已出招');
  if (p.energy < cost) return no('还差 ' + (cost - p.energy) + ' 点灵感');
  if (p.role === 'low' && ult) return no('下次无事件发牌前询问');
  if (!legal) return no('等待轮到你行动');
  const first = p.lastActedBet === null;
  const pre = t.phase === 'preflop', flop = t.phase === 'flop', turn = t.phase === 'turn';
  const available = !t.low && !t.flash && !t.fork && !['ghost','double'].includes(t.event);
  const choices = [];
  const add = (label, value = true) => choices.push({ label, value });
  const cards = label => p.cards.forEach((c, i) => add(`${label} ${face(c)}`, i));
  const facing = legal.canCall && t.aggressor && !t.aggressor.folded;
  switch (p.role) {
    case 'mirror':
      if (flop && (!ult || first)) ult ? cards('锁定') : add('抽道具牌');
      break;
    case 'dealer':
      if (ult ? pre && t.event !== 'third' : flop) ult ? add('抽第三张') : cards('弃掉');
      break;
    case 'twin':
      if (pre && first && t.event !== 'third') add(ult ? '再拿一副' : '全部重抽');
      break;
    case 'alchemy':
      if (flop || (ult && turn)) p.cards.forEach((c, i) => {
        if (!ult && c % 13 < 5) add(`转化 ${face(c)}`, { slot: i });
        if (ult) SUITS.forEach((suit, j) => {
          if (Math.floor(c / 13) !== j) add(`${face(c)} → ${suit}`, { slot: i, suit: j });
        });
      });
      break;
    case 'reader':
      if (ult && turn) for (const q of targets(t, p)) {
        if (p.path === 0) for (const i of [0,1]) add(`${q.name} · ${i ? '右' : '左'}`, { q, i });
        else add(q.name, { q });
      }
      if (!ult && facing) ranks.forEach((label,i) => {
        if (p.path !== 1 || p.cards.some(c => c % 13 === i)) add(`有 ${label}？`, i);
      });
      break;
    case 'oracle':
      if (flop && t.event !== 'wheel' && (!ult || legal.canCheck)) add(ult ? '预知并过牌' : '看转牌预兆');
      if (!ult && turn && t.event !== 'ghost') add('看河牌预兆');
      break;
    case 'judge':
      if (facing && !pre && (!ult || t.phase === 'river')) add(`${ult ? '要求亮牌' : '验词'} · ${t.aggressor.name}`);
      break;
    case 'director':
      if ((ult ? flop : pre) && (!t.director || !t.director.streets.includes(ult ? 'turn' : 'flop'))) add('锁定末位');
      break;
    case 'time':
      if (ult ? turn && available && !t.currentBet : !pre && !t.currentBet && !t.afterCheck && first) add(ult ? '分两条河' : '过牌并保留行动');
      break;
    case 'boxer':
      if (pre && !t.arena && p.chips > 2 * t.bigBlind + legal.callAmount) {
        const opponents = targets(t,p).filter(q => q.chips > t.bigBlind * 2);
        if (ult && opponents.length) add('全桌开擂', opponents);
        if (!ult) for (const q of opponents) p.cards.forEach((c,i) => add(`${q.name} · 亮 ${face(c)}`, { q, i }));
      }
      break;
    case 'low':
      if (pre && p.cards.every(c => cardInfo(c).rank <= 7 || c % 13 === 12) && p.cards[0] % 13 !== p.cards[1] % 13 && t.bank) add('明牌挑战');
      break;
    case 'storm':
      if (ult && turn && !t.currentBet && available) add('加发第六张');
      if (!ult && t.bank && ((flop && t.event !== 'wheel') || (turn && t.event !== 'ghost'))) {
        if (p.path === 0) ['红','黑'].forEach((name,i) => add(name, { color:i }));
        else SUITS.forEach((suit,i) => {
          if (p.path === 1) for (const high of [true,false]) add(`${suit} ${high ? '8–A' : '2–7'}`, { suit:i, high });
          else add(suit, { suit:i });
        });
      }
      break;
  }
  return choices.length ? { choices, cost } : no('时机、目标或本手规则不符合');
}

export function activate(t, p, ult, value) {
  const say = text => t.announce(`${p.name} · ${text}`);
  const choose = (title, description, options, done, previewCards) =>
    t.ask(title, description, [p], options, answers => done(answers.get(p.id)), { seconds: 10, previewCards });
  switch (p.role) {
    case 'mirror': {
      const extra = draw(t);
      if (!ult) {
        const cards = [...p.cards, extra];
        choose('以假乱真', '向全桌展示一张，其他人不知道真假。', cards.map((c,i) => `${i === 2 ? '假' : '真'} · ${face(c)}`), i => {
          p.fake = i === 2;
          p.display = `亮牌 ${face(cards[i])}`;
          say(p.display);
        }, cards);
      } else {
        const slot = 1 - value;
        p.exposed = p.exposed.filter(i => i !== slot);
        const cards = [p.cards[slot], extra];
        if (randomInt(2)) cards.reverse();
        p.display = `镜 ${cards.map(face).join(' / ')}`;
        say(p.display);
        if (p.path === 0) p.waitingMirror = { slot, cards };
        else choose('镜中双生', `已锁定 ${face(p.cards[value])}。秘密留一张，另一张作废。`, cards.map(c => `保留 ${face(c)}`), i => {
          p.cards[slot] = cards[i];
          p.notes.push(`镜中真牌 ${face(cards[i])}`);
        }, cards);
      }
      break;
    }
    case 'dealer':
      if (ult) { p.extras = [draw(t)]; p.locked = true; }
      else {
        p.exposed = p.exposed.filter(slot => slot !== value);
        if (p.path !== 1) say(`弃掉 ${face(p.cards[value])}`);
        const cards = [draw(t)];
        if (p.path === 0) {
          cards.push(draw(t));
          choose('精挑细选', '选中的牌将公开。', cards.map(face), i => {
            p.cards[value] = cards[i];
            p.exposed.push(value);
            say(`换入 ${face(cards[i])}`);
          }, cards);
        } else p.cards[value] = cards[0];
      }
      break;
    case 'twin':
      if (ult) { p.extras = [draw(t), draw(t)]; p.locked = true; }
      else { p.cards = [draw(t), draw(t)]; p.exposed = []; }
      break;
    case 'alchemy': {
      const { slot, suit } = value;
      const possible = t.deck.filter((c,i) => (!t.predicted || i < t.deck.length - 2)
        && c % 13 === p.cards[slot] % 13 && (!ult || Math.floor(c / 13) === suit));
      if (!possible.length) {
        p.energy += ult ? 4 : 2;
        if (ult) { p.energy = 4; p.ultimate = false; }
        p.energy = Math.min(4,p.energy);
        p.notes.push('无可用牌 · 灵感已退回，本手不可再试');
        break;
      }
      const card = possible[randomInt(possible.length)];
      t.deck.splice(t.deck.indexOf(card), 1);
      say(`${face(p.cards[slot])} → ${face(card)}`);
      p.cards[slot] = card;
      p.exposed.push(slot);
      break;
    }
    case 'reader':
      if (ult) {
        p.notes.push(`${value.q.name} 持有 ${face(value.q.cards[value.i ?? randomInt(2)])}`);
        value.q.notes.push(`${p.name} 持有 ${face(p.cards[randomInt(2)])}`);
      } else {
        const other = t.aggressor;
        p.notes.push(`${other.name} 有 ${ranks[value]}？${other.cards.some(c => c % 13 === value) ? '是' : '否'}`);
        if (p.path !== 1) other.notes.push('你被查牌了');
      }
      break;
    case 'oracle': {
      const c = t.deck.at(-2);
      t.predicted = true;
      p.notes.push(`${t.phase === 'turn' ? '河牌' : '转牌'}：${ult ? face(c) : `${cardInfo(c).red ? '红' : '黑'} · ${cardInfo(c).rank >= 11 ? 'J 或更高' : '10 或更低'}`}`);
      if (ult) { p.locked = true; t.act(p.id, 'check'); }
      break;
    }
    case 'judge': {
      const other = t.aggressor;
      if (ult) {
        p.locked = true;
        t.ask('当庭对质', `${p.name} 要求你公开一张底牌。`, [other], other.cards.map(face), answers => {
          const i = answers.get(other.id);
          other.exposed.push(i);
          t.announce(`${other.name} 亮出 ${face(other.cards[i])}`);
        });
      } else {
        const score = evaluateHand([...other.cards, ...(t.hiddenRiver != null ? t.board.slice(0,4) : t.board)]).score[0];
        p.notes.push(`${other.name}：${['高牌','一对','两对或以上'][Math.min(2, score)]}`);
      }
      break;
    }
    case 'director':
      t.director = { p, streets: ult ? ['turn','river'] : ['flop'] };
      break;
    case 'time':
      if (ult) t.fork = true;
      else { t.afterCheck = p; t.act(p.id, 'check'); }
      break;
    case 'boxer': {
      const stake = 2 * t.bigBlind;
      if (!ult) p.exposed.push(value.i);
      t.ask('酒馆擂台', `${p.name} 邀你另押 ${stake}，弃牌退出擂台。`, ult ? value : [value.q], ['谢绝', `接受 −${stake}`], answers => {
        const group = [p, ...t.players.filter(q => answers.get(q.id))];
        if (group.length < 2) return say('无人接战 · 不扣筹码');
        for (const q of group) q.chips -= stake;
        t.arena = { stake, group, extra: ult };
        say(`擂台 ${group.map(q => q.name).join('、')}`);
      });
      break;
    }
    case 'low':
      p.exposed = [0,1];
      p.smallCards = p.cards.map(face).join(' ');
      break;
    case 'storm':
      if (ult) t.flash = true;
      else {
        p.guess = { bb: p.path === 0 ? 1 : p.path === 1 ? 5 : 2,
          matches: c => value.color !== undefined ? cardInfo(c).red === (value.color === 0)
            : Math.floor(c / 13) === value.suit && (value.high === undefined || value.high === (cardInfo(c).rank >= 8)) };
        say(`押 ${value.color !== undefined ? ['红','黑'][value.color] : SUITS[value.suit] + (value.high === undefined ? '' : value.high ? '大' : '小')}`);
      }
      break;
  }
}
