import { shuffledDeck, evaluateHand, distributePots } from './poker.mjs';
import { sanitizeAvatar, sanitizeName } from '../public/shared.mjs';

const ACTIVE_PHASES = new Set(['preflop', 'flop', 'turn', 'river']);
// Seats fill so a small table is spread around the felt instead of crowding one side: the first
// opponent sits across from the first player, seat 5 (where the dealer stands) is taken last.
export const SEAT_FILL_ORDER = Object.freeze([0, 4, 6, 2, 8, 3, 7, 1, 9, 5]);

export class PokerTable {
  constructor({ startingStack = 1000, smallBlind = 10, bigBlind = 20 } = {}) {
    this.startingStack = startingStack;
    this.smallBlind = smallBlind;
    this.bigBlind = bigBlind;
    this.players = [];
    this.phase = 'lobby';
    this.handNo = 0;
    this.actionNo = 0;
    this.dealerSeat = -1;
    this.board = [];
    this.deck = [];
    this.currentBet = 0;
    this.minRaise = bigBlind;
    this.toAct = null;
    this.pending = new Set();
    this.result = null;
    this.log = [];
    this.logSequence = 0;
  }

  get active() { return ACTIVE_PHASES.has(this.phase); }
  get pot() { return this.phase === 'showdown' ? this.result?.pot || 0 : this.players.reduce((sum, player) => sum + player.totalBet, this.bonus || 0); }
  get turnId() { return `${this.handNo}:${this.phase}:${this.actionNo}:${this.toAct || '-'}`; }

  record(text, kind = 'action') {
    this.log.push({ id: ++this.logSequence, text, kind });
    this.log = this.log.slice(-30);
  }

  addPlayer({ id, name, avatar, isBot = false, seat: requested }) {
    if (this.players.some(player => player.id === id)) throw new Error('你已经在这张牌桌上了。');
    const free = index => !this.players.some(player => player.seat === index);
    const seat = Number.isInteger(requested) && requested >= 0 && requested < 10 && free(requested)
      ? requested : SEAT_FILL_ORDER.find(free);
    if (seat === undefined) throw new Error('房间已满，最多可以坐 10 人。');
    const player = {
      id, name: sanitizeName(name), avatar: sanitizeAvatar(avatar), isBot,
      seat, chips: this.startingStack, connected: true, departed: false,
      inHand: false, folded: false, allIn: false, bet: 0, totalBet: 0,
      cards: [], lastActedBet: null, lastAction: null, reaction: null,
    };
    this.players.push(player);
    this.record(`${player.name} 来到了俱乐部`, 'join');
    return player;
  }

  nextSeat(afterSeat, candidates) {
    for (let step = 1; step <= 10; step++) {
      const seat = (afterSeat + step + 10) % 10;
      const player = candidates.find(candidate => candidate.seat === seat);
      if (player) return player;
    }
    return null;
  }

  startHand(deck) {
    if (this.active) throw new Error('这一手还没有结束。');
    this.players = this.players.filter(player => !player.departed);
    const eligible = this.players.filter(player => player.chips > 0 && (player.connected || player.isBot));
    if (eligible.length < 2) throw new Error('至少需要两位有筹码的玩家，添加机器人也可以。');
    if (deck && (deck.length !== 52 || new Set(deck).size !== 52
      || deck.some(card => !Number.isInteger(card) || card < 0 || card > 51))) {
      throw new Error('Invalid deck.');
    }
    this.handNo++;
    this.actionNo = 0;
    this.phase = 'preflop';
    this.board = [];
    this.deck = deck ? [...deck] : shuffledDeck();
    this.result = null;
    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;
    this.dealerSeat = this.nextSeat(this.dealerSeat, eligible).seat;
    for (const player of this.players) {
      Object.assign(player, {
        inHand: eligible.includes(player), folded: false, allIn: false,
        bet: 0, totalBet: 0, cards: [], lastActedBet: null, lastAction: null,
      });
    }
    const dealOrder = [];
    let previousSeat = this.dealerSeat;
    for (let index = 0; index < eligible.length; index++) {
      const player = this.nextSeat(previousSeat, eligible);
      dealOrder.push(player);
      previousSeat = player.seat;
    }
    for (let round = 0; round < 2; round++) {
      for (const player of dealOrder) player.cards.push(this.deck.pop());
    }
    const dealer = eligible.find(player => player.seat === this.dealerSeat);
    const small = eligible.length === 2 ? dealer : this.nextSeat(this.dealerSeat, eligible);
    const big = this.nextSeat(small.seat, eligible);
    this.pay(small, this.smallBlind);
    small.lastAction = { type: 'smallBlind', amount: small.bet };
    this.pay(big, this.bigBlind);
    big.lastAction = { type: 'bigBlind', amount: big.bet };
    this.pending = new Set(eligible.filter(player => !player.allIn).map(player => player.id));
    this.record(`第 ${this.handNo} 手开始 · 盲注 ${this.smallBlind}/${this.bigBlind}`, 'deal');
    this.progress(big.seat);
  }

  pay(player, amount) {
    const paid = Math.min(amount, player.chips);
    player.chips -= paid;
    player.bet += paid;
    player.totalBet += paid;
    player.allIn = player.chips === 0;
    return paid;
  }

  legalActions(id) {
    const player = this.players.find(candidate => candidate.id === id);
    if (!this.active || this.toAct !== id || !player || player.folded || player.allIn) return null;
    const owed = Math.max(0, this.currentBet - player.bet);
    const maxRaiseTo = player.bet + player.chips;
    const minimum = this.currentBet < this.bigBlind ? this.bigBlind : this.currentBet + this.minRaise;
    const reopened = player.lastActedBet === null || this.currentBet - player.lastActedBet >= this.minRaise;
    const opponentCanBet = this.players.some(other => other.id !== id && other.inHand && !other.folded && other.chips > 0);
    return {
      canFold: true,
      canCheck: owed === 0,
      canCall: owed > 0,
      callAmount: Math.min(owed, player.chips),
      canRaise: reopened && opponentCanBet && maxRaiseTo > this.currentBet,
      minRaiseTo: Math.min(minimum, maxRaiseTo),
      maxRaiseTo,
    };
  }

  act(id, type, amount) {
    const legal = this.legalActions(id);
    if (!legal) throw new Error('还没有轮到你行动。');
    const player = this.players.find(candidate => candidate.id === id);
    let paid = 0;
    if (type === 'fold') {
      player.folded = true;
      this.record(`${player.name} 弃牌`);
    } else if (type === 'check') {
      if (!legal.canCheck) throw new Error('需要跟注，当前不能过牌。');
      this.record(`${player.name} 过牌`);
    } else if (type === 'call') {
      if (!legal.canCall) throw new Error('无需跟注，请选择过牌。');
      paid = this.pay(player, legal.callAmount);
      this.record(`${player.name} ${player.allIn ? '全下' : '跟注'} ${paid}`);
    } else if (type === 'raise') {
      if (!legal.canRaise) throw new Error('当前不能加注。');
      if (!Number.isSafeInteger(amount) || amount > legal.maxRaiseTo || amount <= this.currentBet
        || (amount < legal.minRaiseTo && amount !== legal.maxRaiseTo)) {
        throw new Error(`本轮加注总额需在 ${legal.minRaiseTo}–${legal.maxRaiseTo} 之间。`);
      }
      const oldBet = this.currentBet;
      paid = this.pay(player, amount - player.bet);
      this.currentBet = amount;
      const fullRaise = oldBet < this.bigBlind ? amount >= this.bigBlind : amount - oldBet >= this.minRaise;
      if (fullRaise) this.minRaise = oldBet < this.bigBlind ? amount : amount - oldBet;
      for (const other of this.players) {
        if (other.id !== id && other.inHand && !other.folded && !other.allIn && other.bet < amount) {
          this.pending.add(other.id);
        }
      }
      this.record(`${player.name} ${player.allIn ? '全下至' : oldBet ? '加注至' : '下注'} ${amount}`);
    } else {
      throw new Error('无法识别这个操作。');
    }
    player.lastAction = { type: player.allIn ? 'allIn' : type, amount: type === 'raise' ? amount : paid };
    player.lastActedBet = this.currentBet;
    this.pending.delete(id);
    this.actionNo++;
    this.progress(player.seat);
  }

  progress(afterSeat, preferredId = null) {
    const live = this.players.filter(player => player.inHand && !player.folded);
    if (live.length === 1) {
      this.finish(live[0]);
      return;
    }
    const actors = live.filter(player => !player.allIn);
    for (const id of this.pending) {
      if (!actors.some(player => player.id === id)) this.pending.delete(id);
    }
    if (actors.length <= 1) {
      const actor = actors[0];
      const opposingBet = Math.max(0, ...live.filter(player => player !== actor).map(player => player.bet));
      if (actor && actor.bet < opposingBet) {
        this.currentBet = opposingBet;
        this.pending = new Set([actor.id]);
        this.toAct = actor.id;
      } else {
        while (this.board.length < 5) {
          this.dealStreet();
          if (this.question) return;
        }
        this.finish();
      }
      return;
    }
    if (!this.pending.size) {
      if (this.phase === 'river') {
        this.finish();
        return;
      }
      this.dealStreet();
      this.currentBet = 0;
      this.minRaise = this.bigBlind;
      for (const player of this.players) {
        player.bet = 0;
        player.lastActedBet = null;
        if (player.inHand && !player.folded && !player.allIn) player.lastAction = null;
      }
      this.pending = new Set(actors.map(player => player.id));
      afterSeat = this.dealerSeat;
    }
    const candidates = actors.filter(player => this.pending.has(player.id));
    this.toAct = candidates.some(player => player.id === preferredId)
      ? preferredId : this.nextSeat(afterSeat, candidates)?.id || null;
    if (!this.toAct) throw new Error('An active street has no acting player.');
  }

  dealStreet() {
    this.deck.pop();
    const count = this.board.length === 0 ? 3 : 1;
    for (let index = 0; index < count; index++) this.board.push(this.deck.pop());
    this.phase = ({ 3: 'flop', 4: 'turn', 5: 'river' })[this.board.length];
    this.record(({ flop: '翻牌', turn: '转牌', river: '河牌' })[this.phase], 'street');
  }

  refundUncalled() {
    const sorted = [...this.players].sort((a, b) => b.totalBet - a.totalBet);
    if (sorted.length < 2) return;
    const difference = sorted[0].totalBet - sorted[1].totalBet;
    if (difference > 0) {
      sorted[0].chips += difference;
      sorted[0].totalBet -= difference;
      sorted[0].bet = Math.max(0, sorted[0].bet - difference);
      this.record(`${sorted[0].name} 收回未被跟注的 ${difference}`, 'refund');
    }
  }

  finish(foldWinner = null) {
    this.refundUncalled();
    const pot = this.pot;
    const distribution = foldWinner
      ? { payouts: { [foldWinner.id]: pot }, pots: [{ amount: pot, winners: [foldWinner.id] }], hands: new Map() }
      : distributePots(this.players, this.board, this.dealerSeat, { second: this.second, low: this.low, bonus: this.bonus });
    const winners = [];
    for (const player of this.players) {
      const amount = distribution.payouts[player.id] || 0;
      player.chips += amount;
      if (amount) {
        winners.push({
          id: player.id, name: player.name, amount,
          handName: foldWinner ? '其他玩家弃牌' : distribution.hands.get(player.id).name,
          cards: distribution.hands.get(player.id)?.cards || [],
        });
      }
    }
    this.settleSkills?.(distribution.payouts, foldWinner, pot, distribution.pots);
    for (const player of this.players) player.bet = player.totalBet = 0;
    this.result = { pot, winners, pots: distribution.pots, reason: foldWinner ? 'fold' : 'showdown' };
    this.phase = 'showdown';
    this.toAct = null;
    this.pending.clear();
    this.record(winners.map(winner => `${winner.name} 赢得 ${winner.amount}`).join(' · '), 'win');
  }

  leave(id) {
    const player = this.players.find(candidate => candidate.id === id);
    if (!player) return;
    if (this.active && player.inHand) {
      const previousActor = this.toAct;
      player.departed = true;
      player.connected = false;
      player.folded = true;
      player.lastAction = { type: 'fold', amount: 0 };
      this.pending.delete(id);
      this.actionNo++;
      this.record(`${player.name} 离席并弃牌`, 'join');
      this.progress(player.seat, previousActor === id ? null : previousActor);
    } else {
      this.players = this.players.filter(candidate => candidate.id !== id);
      this.record(`${player.name} 离开了牌桌`, 'join');
    }
  }

  rebuy(id) {
    if (this.active) throw new Error('请在这一手结束后补充筹码。');
    const player = this.players.find(candidate => candidate.id === id);
    if (!player || player.chips > 0) throw new Error('筹码用完后可以免费补满。');
    player.chips = this.startingStack;
    this.record(`${player.name} 补充了 ${this.startingStack} 虚拟筹码`, 'join');
  }

  viewFor(id) {
    const me = this.players.find(player => player.id === id);
    return {
      phase: this.phase, handNo: this.handNo, dealerSeat: this.dealerSeat,
      board: [...this.board], pot: this.pot, currentBet: this.currentBet,
      smallBlind: this.smallBlind, bigBlind: this.bigBlind, startingStack: this.startingStack,
      toAct: this.toAct, turnId: this.turnId, result: this.result,
      legal: this.legalActions(id), log: this.log,
      myHandName: me?.inHand && !me.folded && this.board.length >= 3
        ? evaluateHand([...me.cards, ...this.board]).name : null,
      players: this.players.map(player => ({
        id: player.id, name: player.name, avatar: player.avatar, seat: player.seat,
        chips: player.chips, connected: player.connected, departed: player.departed,
        isBot: player.isBot, inHand: player.inHand, folded: player.folded,
        allIn: player.allIn, bet: player.bet, lastAction: player.lastAction, reaction: player.reaction,
        cards: player.id === id || (this.phase === 'showdown' && this.result.reason === 'showdown' && !player.folded)
          ? [...player.cards] : player.cards.map(() => null),
      })),
    };
  }
}
