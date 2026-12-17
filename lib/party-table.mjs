import { randomInt } from 'node:crypto';
import { PokerTable } from './table.mjs';
import { evaluateHand } from './poker.mjs';
import { cardInfo } from '../public/shared.mjs';
import { SKILLS, EFFECTS, ENERGY } from '../public/skills.mjs';

function face(card) {
  const { label, suit } = cardInfo(card);
  return `${label}${suit}`;
}

function freshSkills() {
  return { energy: ENERGY, used: [], notes: [], exposed: null, wanted: null, effect: null };
}

export class PartyTable extends PokerTable {
  addPlayer(profile) {
    const player = super.addPlayer(profile);
    player.skills = freshSkills();
    return player;
  }

  startHand(deck) {
    if (this.active) throw new Error('这一手还没有结束。');
    this.clearStreet();
    this.events = [];
    for (const player of this.players) player.skills = freshSkills();
    super.startHand(deck);
  }

  clearStreet() {
    this.tax = null;
    this.secret = null;
    this.predicted = false;
  }

  dealStreet() {
    this.clearStreet();
    super.dealStreet();
  }

  legalActions(id) {
    const legal = super.legalActions(id);
    if (legal && ((this.secret && this.secret.owner !== id) || (this.tax && this.tax !== id))) legal.canRaise = false;
    return legal;
  }

  options(player) {
    const legal = this.legalActions(player.id);
    if (!legal) return {};
    const choices = {};
    for (const skill of SKILLS) {
      if (!skill.phases.includes(this.phase) || player.skills.energy < skill.cost || player.skills.used.includes(skill.id)) continue;
      const option = {};
      if (skill.id === 'magic') {
        if (!legal.canRaise) continue;
        option.min = legal.minRaiseTo;
        option.max = Math.min(this.pot, legal.maxRaiseTo - 1);
        if (option.min > option.max) continue;
      }
      if (skill.id === 'insurance') {
        if (this.secret) continue;
        option.actions = [];
        if (legal.canRaise) option.actions.push('raise');
        if (legal.canCall && (legal.callAmount === player.chips || this.players.some(other =>
          other.inHand && !other.folded && other.allIn && other.bet === this.currentBet))) option.actions.push('call');
        if (!option.actions.length) continue;
      }
      if (skill.id === 'tax' && this.tax) continue;
      choices[skill.id] = option;
    }
    return choices;
  }

  announce(player, effect, extra = '') {
    const text = EFFECTS[effect] || SKILLS.find(skill => skill.id === effect).name;
    player.skills.effect = { text, until: Date.now() + 4500 };
    const message = `${player.name} · ${text}${extra}`;
    this.record(message, 'skill');
    this.events.push(message);
  }

  useSkill(id, { skill, target, card, effect, amount, action }) {
    const player = this.players.find(p => p.id === id);
    const rule = SKILLS.find(item => item.id === skill);
    const option = player && rule && this.options(player)[skill];
    if (!option) throw new Error('当前不能发动这个技能。');
    const other = this.players.find(p => p.id === target && p !== player && p.inHand && !p.folded);
    if (rule.input === 'target' && !other) throw new Error('请选择一名未弃牌对手。');
    if (rule.input === 'card' && card !== 0 && card !== 1) throw new Error('请选择一张自己的底牌。');
    if (skill === 'actor' && (typeof effect !== 'string' || !Object.hasOwn(EFFECTS, effect))) throw new Error('请选择要模仿的特效。');
    if (skill === 'magic' && (!Number.isSafeInteger(amount) || amount < option.min || amount > option.max)) {
      throw new Error(`暗加注总额需在 ${option.min}–${option.max} 之间。`);
    }
    if (skill === 'insurance' && !option.actions.includes(action)) throw new Error('必须全下或跟注全下才能投保。');

    const state = player.skills;
    state.energy -= rule.cost;
    state.used.push(skill);
    const note = text => state.notes.push(text);
    switch (skill) {
      case 'detect':
        this.announce(player, skill);
        note(`${other.name} 的花色：${other.cards.map(c => cardInfo(c).suit).join(' ')}`);
        other.skills.warned = true;
        break;
      case 'seer':
        this.announce(player, skill);
        this.predicted = true;
        note(`${this.phase === 'flop' ? '转牌' : '河牌'}：${face(this.deck.at(-2))}`);
        break;
      case 'lie':
        this.announce(player, skill);
        note(`${other.name} 此刻两对及以上：${evaluateHand([...other.cards, ...this.board]).score[0] >= 2 ? '是' : '否'}`);
        break;
      case 'magic':
        this.announce(player, skill, ' · 暗加注');
        this.secret = {
          owner: id, pot: this.pot, amount, seen: new Set([id]), start: this.logSequence,
          before: new Map(this.players.map(p => [p.id, { chips: p.chips, bet: p.bet, allIn: p.allIn }])),
        };
        return this.act(id, 'raise', amount);
      case 'bluff':
        state.exposed = card;
        this.announce(player, skill, ` · 亮出 ${face(player.cards[card])}`);
        break;
      case 'actor':
        this.announce(player, effect);
        note(`表演成功：${EFFECTS[effect]}`);
        break;
      case 'tax':
        this.tax = id;
        this.announce(player, skill, ' · 行动后本街封注');
        break;
      case 'insurance':
        this.announce(player, skill, ' · 已投保');
        return this.act(id, action, player.chips + player.bet);
      case 'bounty':
        state.wanted = target;
        this.announce(player, skill, ` · 通缉 ${other.name}`);
        break;
      case 'swap': {
        const a = randomInt(2), b = randomInt(2);
        [player.cards[a], other.cards[b]] = [other.cards[b], player.cards[a]];
        this.announce(player, skill, ` · 与 ${other.name} 随机换牌`);
        note(`换入 ${face(player.cards[a])}`);
        other.skills.notes.push(`与 ${player.name} 换牌，换入 ${face(other.cards[b])}`);
        break;
      }
      case 'redraw': {
        this.announce(player, skill, ` · 明弃 ${face(player.cards[card])}`);
        player.cards[card] = this.deck.pop();
        // Keep the foretold card immediately below the new burn card.
        if (this.predicted) {
          const top = this.deck.length - 1;
          [this.deck[top], this.deck[top - 1]] = [this.deck[top - 1], this.deck[top]];
        }
        note(`摸到 ${face(player.cards[card])}`);
        break;
      }
      case 'wild':
        this.announce(player, skill, ' · 全员额外投入 2BB');
        for (const p of this.players.filter(p => p.inHand && !p.folded)) {
          const extra = Math.min(p.chips, this.bigBlind * 2);
          p.chips -= extra;
          p.totalBet += extra;
          p.allIn = p.chips === 0;
        }
        this.progress(player.seat, id);
        break;
    }
  }

  act(id, type, amount) {
    if (this.secret && type === 'call' && this.legalActions(id)?.canCall) {
      const player = this.players.find(p => p.id === id);
      this.secret.seen.add(id);
      player.skills.notes.push(`暗加注至 ${this.secret.amount}，已跟 ${Math.min(player.chips, this.currentBet - player.bet)}`);
    }
    super.act(id, type, amount);
  }

  settleSkills(payouts, foldWinner, pot) {
    this.clearStreet();
    const reward = (p, amount, reason) => {
      p.chips += amount;
      const message = `${p.name} · ${reason} +${amount}`;
      this.events.push(message);
      this.record(message, 'skill');
    };
    for (const p of this.players) {
      if (p === foldWinner && p.skills.used.includes('bluff')) reward(p, Math.floor(pot / 4), '诈唬奖励');
      if (!foldWinner && !p.folded && !payouts[p.id] && p.skills.used.includes('insurance')) {
        reward(p, Math.floor(p.totalBet * 35 / 100), '保险赔付');
      }
    }
    for (const p of this.players) {
      if (!payouts[p.id] || !p.skills.wanted) continue;
      const target = this.players.find(other => other.id === p.skills.wanted);
      if (!target?.totalBet) continue;
      const amount = Math.min(this.bigBlind * 2, target.chips);
      target.chips -= amount;
      reward(p, amount, `赏金（${target.name} −${amount}）`);
    }
  }

  viewFor(id) {
    const view = super.viewFor(id);
    const me = this.players.find(p => p.id === id);
    const hidden = this.secret && !this.secret.seen.has(id);
    view.party = {
      energy: me.skills.energy, used: [...me.skills.used], options: this.options(me),
      notes: [...me.skills.notes], warned: Boolean(me.skills.warned), tax: this.tax,
      events: this.events || [], blind: Boolean(hidden),
    };
    for (const p of view.players) {
      const source = this.players.find(other => other.id === p.id);
      const { effect, exposed } = source.skills;
      p.effect = effect;
      p.wanted = this.players.some(other => other.skills.wanted === p.id);
      if (exposed !== null) p.cards[exposed] = source.cards[exposed];
      if (hidden && this.secret.seen.has(p.id)) {
        Object.assign(p, this.secret.before.get(p.id));
        p.lastAction = { type: p.id === this.secret.owner ? 'magic' : 'blindCall' };
      }
    }
    if (hidden) {
      view.pot = this.secret.pot;
      view.currentBet = null;
      view.log = view.log.filter(entry => entry.id <= this.secret.start || entry.kind !== 'action');
      if (view.legal) {
        view.legal = { canCall: true, canFold: true, canRaise: false, canCheck: false, callAmount: null };
        view.party.risk = Math.min(me.chips, this.secret.pot - me.bet);
      }
    }
    return view;
  }
}
