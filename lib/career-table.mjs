import { randomInt } from 'node:crypto';
import { PokerTable } from './table.mjs';
import { compareScores, evaluateHand } from './poker.mjs';
import { CAREERS, EVENTS, EVOLUTIONS, PATHS, BOONS, MATCH_LENGTH, roleOf } from '../public/careers.mjs';
import { cardInfo } from '../public/shared.mjs';
import { careerOptions, activate } from './career-skills.mjs';

const pick = list => list[randomInt(list.length)];
const face = card => cardInfo(card).label + cardInfo(card).suit;
const faces = list => list.map(face).join(' ');
const live = p => p.inHand && !p.folded;
const ranks = Array.from({ length: 13 }, (_, i) => cardInfo(i).label);
const pairChoices = cards => cards.map((card, i) => `${i + 1} · ${face(card)}`);

export class CareerTable extends PokerTable {
  constructor({ preview, ...config } = {}) {
    super(config);
    this.preview = preview;
    this.heat = 0;
    this.riverRaise = false;
    this.history = [];
    this.notices = [];
    this.sequence = 0;
    this.bank = 0;
    this.bonus = 0;
  }

  addPlayer(profile) {
    if (this.handNo || this.question) throw new Error('本场职业已锁定，请等下一场。');
    const p = super.addPlayer(profile);
    const free = CAREERS.filter(role => !this.players.some(other => other.role === role.id));
    p.role = roleOf(profile.role)?.id || (p.isBot ? pick(free.length ? free : CAREERS).id : 'mirror');
    p.energy = this.preview ? 4 : 2;
    p.buyIn = p.chips;
    p.notes = [];
    p.exposed = [];
    p.cooldown = 0;
    p.path = null;
    return p;
  }

  rebuy(id) {
    if (this.question || this.complete) throw new Error('当前不能补充。');
    super.rebuy(id);
    this.players.find(p => p.id === id).buyIn += this.startingStack;
  }

  announce(text) {
    this.record(text, 'skill');
    this.notices.push(text);
  }

  ask(title, description, players, choices, resolve, { cards = [], seconds = 6, bot, previewCards } = {}) {
    const menus = new Map(players.map(p => [p.id, typeof choices === 'function' ? choices(p) : choices]));
    if (!menus.size) return resolve(new Map());
    this.question = { key: ++this.sequence, title, description, cards, seconds, menus, resolve, bot, previewCards, answers: new Map() };
  }

  answer(id, key, index) {
    const q = this.question;
    if (!q || q.key !== key || !Number.isInteger(index) || !q.menus.get(id)?.[index] || q.answers.has(id)) {
      throw new Error('选择已结束或不属于你。');
    }
    q.answers.set(id, index);
    if (q.answers.size === q.menus.size) this.resolveQuestion();
  }

  resolveQuestion() {
    const q = this.question;
    this.question = null;
    for (const id of q.menus.keys()) if (!q.answers.has(id)) q.answers.set(id, 0);
    q.resolve(q.answers);
    if (!this.question && this.runout) {
      this.runout = false;
      this.progress(this.dealerSeat);
    }
    if (!this.question) for (const p of this.players.filter(p => p.leaving)) {
      p.leaving = false;
      super.leave(p.id);
    }
  }

  answerBots() {
    while (this.question) {
      const q = this.question;
      for (const p of this.players.filter(p => p.isBot && q.menus.has(p.id))) {
        const menu = q.menus.get(p.id);
        q.answers.set(p.id, q.bot ? q.bot(p, menu) : randomInt(menu.length));
      }
      if (q.answers.size !== q.menus.size) break;
      this.resolveQuestion();
    }
  }

  leave(id) {
    if (!this.question) return super.leave(id);
    const p = this.players.find(p => p.id === id);
    if (p) { p.connected = false; p.leaving = true; }
  }

  startHand(deck) {
    if (this.question || this.active || this.complete) throw new Error('现在不能再发牌。');
    const seated = this.players.filter(p => !p.departed && p.connected && p.chips > 0);
    if (seated.length < 2) throw new Error('至少需要两位有筹码的玩家。');
    if (!this.handNo) this.bank = seated.length * 3 * this.bigBlind;
    const begin = () => this.plan(seated, deck);
    if (this.handNo === 4) {
      return this.ask('第二幕 · 职业进化', '选择本场余下八手的打法。', seated,
        p => EVOLUTIONS[p.role] || PATHS, answers => {
          for (const p of seated) {
            p.path = answers.get(p.id);
            p.discount = p.role === 'mirror' ? p.path === 1 : !EVOLUTIONS[p.role] && p.path === 0;
          }
          begin();
        }, { seconds: 15 });
    }
    if (this.handNo === 8) {
      return this.ask('第三幕 · 最后点单', '选一项立即生效的加成。', seated,
        p => BOONS.filter((_, i) => this.boons(p).includes(i)), answers => {
          for (const p of seated) {
            const choice = this.boons(p)[answers.get(p.id)];
            if (choice === 0) p.energy++;
            if (choice === 1) p.cooldown = 0;
            if (choice === 2) p.doubleVote = true;
          }
          begin();
        }, { seconds: 12 });
    }
    begin();
  }

  boons(p) {
    return [0, 1, 2].filter(i => i === 0 ? p.energy < 4 : i === 1 ? p.cooldown > this.handNo : true);
  }

  get turnId() { return `${super.turnId}:${this.sequence}`; }

  legalActions(id) {
    if (this.question) return null;
    const legal = super.legalActions(id);
    if (legal && this.players.find(p => p.id === id).locked) legal.canRaise = false;
    return legal;
  }

  act(id, type, amount) {
    const legal = type === 'raise' && this.legalActions(id);
    if (legal?.canRaise && Number.isSafeInteger(amount) && amount >= legal.minRaiseTo && amount <= legal.maxRaiseTo) {
      if (this.phase === 'river' && this.currentBet) this.riverRaise = true;
      this.aggressor = this.players.find(p => p.id === id);
    }
    super.act(id, type, amount);
  }

  spend(p, ultimate) {
    const role = roleOf(p.role);
    const name = ultimate ? role.ultimate : role.basic;
    p.energy -= ultimate ? 4 : p.discount ? 1 : 2;
    p.cast = true;
    if (ultimate) {
      p.ultimate = true;
      if (p.path === 1 && !EVOLUTIONS[p.role]) p.energy++;
    } else {
      p.discount = false;
      p.cooldown = this.handNo + 1;
    }
    p.effect = { text: name, until: Date.now() + 4500 };
    this.announce(`${p.name} · ${name}`);
  }

  useSkill(id, { ultimate, index }) {
    const p = this.players.find(player => player.id === id);
    if (!p || typeof ultimate !== 'boolean' || !Number.isInteger(index)) throw new Error('无效的技能选择。');
    const option = careerOptions(this, p, ultimate);
    if (!option.choices[index]) throw new Error(option.reason || '当前不能发动。');
    this.spend(p, ultimate);
    activate(this, p, ultimate, option.choices[index].value);
  }

  viewFor(id) {
    const me = this.players.find(p => p.id === id);
    const view = super.viewFor(id);
    if (this.active && this.hiddenRiver != null) {
      view.board = this.board.slice(0, 4);
      view.myHandName = live(me) ? evaluateHand([...me.cards, ...view.board]).name : null;
    }
    for (const p of view.players) {
      const source = this.players.find(player => player.id === p.id);
      p.role = this.handNo || id === p.id ? source.role : null;
      p.effect = source.effect;
      p.display = source.display;
      for (const i of source.exposed) p.cards[i] = source.cards[i];
    }
    const q = this.question;
    view.career = {
      energy: me.energy, path: me.path, role: me.role, heat: this.heat, bank: this.bank,
      bonus: this.bonus, event: this.event, notices: this.notices.slice(-5), notes: me.notes,
      extras: me.extras || [], second: this.second, low: this.low, fork: this.fork, flash: this.flash,
      complete: Boolean(this.complete), ranking: this.players.map(p => ({ name: p.name, score: p.chips - p.buyIn })).sort((a,b) => b.score - a.score),
      skills: [false,true].map(ultimate => {
        const { reason, choices, cost } = careerOptions(this, me, ultimate);
        return { reason, cost, choices: choices.map(c => c.label) };
      }),
      question: q && { key: q.key, title: q.title, description: q.menus.has(id) ? q.description : '其他玩家正在选择，牌局计时暂停。', cards: q.cards,
        previewCards: q.menus.has(id) ? q.previewCards : undefined,
        choices: q.answers.has(id) ? null : q.menus.get(id) },
    };
    return view;
  }

  plan(seated, deck) {
    const deal = event => this.prepare(event, seated, deck);
    if (!this.handNo && this.preview && Object.hasOwn(EVENTS, this.preview)) return deal(this.preview);
    if (this.history.length >= 3 || this.event || (this.heat < 4 && this.handNo !== 10)) return deal(null);
    const pool = Object.keys(EVENTS).filter(id => !this.history.includes(id)
      && (id !== 'ferry' || this.handNo === 11) && (id !== 'feast' || seated.length > 2)
      && (this.bank || !['hunt', 'feast', 'bounty'].includes(id)));
    const first = pick(pool), second = pick(pool.filter(id => id !== first));
    this.ask('霓虹钟响 · 选择下一手', '匿名投票，平票随机。发牌前公布规则。', seated,
      [first, second].map(id => EVENTS[id][0]), answers => {
        let diff = 0;
        for (const p of seated) {
          diff += (answers.get(p.id) ? 1 : -1) * (p.doubleVote ? 2 : 1);
          p.doubleVote = false;
        }
        deal(diff ? diff > 0 ? second : first : pick([first, second]));
      });
  }

  prepare(event, seated, deck) {
    this.notices = [];
    this.event = event;
    this.bonus = 0;
    this.low = this.fork = this.flash = this.predicted = this.opened = this.runout = false;
    this.second = this.arena = this.director = this.feast = this.hiddenRiver = null;
    this.afterCheck = this.aggressor = null;
    for (const p of this.players) {
      Object.assign(p, { notes: [], cast: false, effect: null, exposed: [], extras: [], display: null,
        locked: false, waitingMirror: null, guess: null, smallCards: null, sailed: false });
    }
    if (event) {
      this.heat = 0;
      this.history.push(event);
      this.announce(EVENTS[event][0]);
    }
    const deal = () => {
      if (seated.filter(p => !p.sailed && p.connected).length < 2) {
        if (event === 'ferry') {
          const last = seated.filter(p => !p.sailed);
          if (last.length === 1) this.reward(last, this.bigBlind, '末班渡轮');
          this.complete = true;
        }
        return;
      }
      const sailing = seated.filter(p => p.sailed);
      for (const p of sailing) p.connected = false;
      try { super.startHand(deck); } finally { for (const p of sailing) p.connected = true; }
    };
    const lows = seated.filter(p => p.role === 'low' && p.energy >= 4 && !p.ultimate && !(this.preview && !this.handNo && p.isBot));
    if (lows.length && !event) {
      return this.ask('逆命师 · 低牌称王', '在看底牌前决定是否花 4 灵感拆为高低两池。', lows, ['保留', '高低分池'], answers => {
        const caller = lows.find(p => answers.get(p.id));
        if (caller) { this.low = true; this.spend(caller, true); }
        deal();
      });
    }
    if (event === 'feast') {
      return this.ask('背叛者的晚宴', EVENTS.feast[1], seated, ['合作', '独吞'], answers => {
        this.feast = seated.map(p => ({ p, selfish: answers.get(p.id) === 1 }));
        deal();
      });
    }
    if (event === 'ferry') {
      return this.ask('最后一班渡轮', EVENTS.ferry[1], seated, ['上船保分', '留店决战'], answers => {
        for (const p of seated) p.sailed = !answers.get(p.id);
        deal();
      });
    }
    if (event === 'hunt') {
      this.hunted = [...seated].sort((a,b) => (b.chips - b.buyIn) - (a.chips - a.buyIn))[0];
      this.announce(`悬赏 ${this.hunted.name}`);
    }
    if (event === 'bounty') {
      this.rank = randomInt(13);
      this.announce(`通缉点数 ${ranks[this.rank]}`);
    }
    deal();
  }

  progress(afterSeat, preferredId) {
    if (!this.opened && this.phase === 'preflop') {
      this.opened = true;
      const players = this.players.filter(live);
      if (this.event === 'third') for (const p of players) p.extras = [this.deck.pop()];
      if (this.event === 'trade') {
        this.ask('地下换牌局', EVENTS.trade[1], players.filter(p => !p.allIn),
          p => ['不换', ...pairChoices(p.cards)], answers => {
            const traders = players.filter(p => answers.get(p.id));
            if (traders.length < 2) return this.announce('换牌人数不足 · 原牌保留');
            for (let i = traders.length - 1; i > 0; i--) {
              const j = randomInt(i + 1);
              [traders[i], traders[j]] = [traders[j], traders[i]];
            }
            const incoming = traders.map(p => p.cards[answers.get(p.id) - 1]);
            traders.forEach((p, i) => {
              const card = incoming[(i + 1) % traders.length];
              p.cards[answers.get(p.id) - 1] = card;
              p.notes.push(`换入 ${face(card)}`);
            });
            this.announce(`交换完成 · ${traders.map(p => p.name).join('、')}`);
          });
      }
    }
    if (this.afterCheck && !this.pending.size && !this.currentBet && live(this.afterCheck) && !this.afterCheck.allIn) {
      this.pending.add(this.afterCheck.id);
      this.afterCheck = null;
    }
    super.progress(afterSeat, preferredId);
    if (this.director?.streets.includes(this.phase) && this.director.p.id === this.toAct && this.director.p.lastActedBet === null) {
      const rest = this.players.filter(p => this.pending.has(p.id) && p !== this.director.p && p.lastActedBet === null);
      if (rest.length) this.toAct = this.nextSeat(this.director.p.seat, rest).id;
    }
  }

  dealStreet() {
    this.aggressor = this.afterCheck = null;
    this.predicted = false;
    for (const p of this.players) p.locked = false;
    if (this.fork && this.board.length === 4) this.second = [...this.board];
    super.dealStreet();
    const players = this.players.filter(live);
    const street = this.phase;
    if (this.event === 'double' || (this.fork && street === 'river')) {
      this.second ||= [];
      this.deck.pop();
      while (this.second.length < this.board.length) this.second.push(this.deck.pop());
    }
    if (street === 'river' && this.flash) this.board.push(this.deck.pop());
    if (street === 'river' && this.event === 'ghost') this.hiddenRiver = this.board[4];
    for (const p of players) {
      if (!p.guess) continue;
      const c = this.board[street === 'turn' ? 3 : 4];
      if (p.guess.matches(c)) this.reward([p], p.guess.bb * this.bigBlind, '追雷命中');
      p.guess = null;
    }
    const next = () => {
      const choosing = players.filter(p => p.extras.length || (street === 'turn' && p.waitingMirror));
      if (choosing.length) {
        this.ask('命运选择', '选择要保留的手牌，其他人的选择保密。', choosing, p => {
          if (p.waitingMirror) return p.waitingMirror.cards.map(c => `公开保留 ${face(c)}`);
          const [a, b] = p.cards, [c] = p.extras;
          return [faces(p.cards), ...(p.extras.length === 2 ? [faces(p.extras)] : [faces([a,c]), faces([b,c])])];
        }, answers => {
          for (const p of choosing) {
            const index = answers.get(p.id);
            if (p.waitingMirror) {
              const mirror = p.waitingMirror;
              p.cards[mirror.slot] = mirror.cards[index];
              p.exposed.push(mirror.slot);
              p.waitingMirror = null;
              this.announce(`${p.name} 留下 ${face(p.cards[mirror.slot])}`);
            } else {
              if (index) p.cards = p.extras.length === 2 ? p.extras : [p.cards[index - 1], p.extras[0]];
              p.extras = [];
            }
          }
          if (street === 'flop' && this.event === 'auction') this.auction(players);
        }, { seconds: 10 });
      } else if (street === 'flop' && this.event === 'auction') this.auction(players);
    };
    if (street === 'turn' && this.event === 'wheel') {
      const cards = [this.board.pop(), this.deck.pop(), this.deck.pop()];
      this.ask('命运轮盘', EVENTS.wheel[1], players, cards.map(face), answers => {
        const votes = cards.map((_, i) => [...answers.values()].filter(v => v === i).length);
        const card = pick(cards.filter((_, i) => votes[i] === Math.min(...votes)));
        this.board.push(card);
        this.announce(`轮盘 ${votes.join(' / ')} 票 · ${face(card)} 当选`);
        next();
      }, { cards });
    } else next();
    if (this.question && players.filter(p => !p.allIn).length <= 1) this.runout = true;
  }

  auction(players) {
    const card = this.deck.pop();
    this.ask('黑市拍卖', EVENTS.auction[1], players.filter(p => p.chips > this.bigBlind),
      p => ['放弃', ...Array.from({ length: Math.min(5, Math.floor((p.chips - 1) / this.bigBlind)) }, (_, i) => `${i + 1}BB`)],
      answers => {
        const offers = [...answers.values()];
        const price = Math.max(0, ...offers.filter(v => offers.indexOf(v) === offers.lastIndexOf(v)));
        if (!price) return this.announce(`${face(card)} 流拍`);
        const p = players.find(item => answers.get(item.id) === price);
        const fee = price * this.bigBlind;
        p.chips -= fee;
        this.bonus += fee;
        this.announce(`${p.name} 以 ${price}BB 拍下 ${face(card)}`);
        this.ask('拍卖成交', `选择一张公开弃掉，换入 ${face(card)}`, [p], pairChoices(p.cards), answer => {
          const slot = answer.get(p.id);
          this.announce(`${p.name} 明弃 ${face(p.cards[slot])} · 换入 ${face(card)}`);
          p.cards[slot] = card;
          p.exposed.push(slot);
        }, { cards: [card] });
      }, { cards: [card], seconds: 9 });
  }

  reward(players, request, reason) {
    if (!players.length || !this.bank) return;
    const total = Math.min(request, this.bank);
    this.bank -= total;
    players.forEach((p, i) => { p.chips += Math.floor(total / players.length) + Number(i < total % players.length); });
    this.announce(`${reason} · ${players.map(p => p.name).join('、')} 共 +${total}`);
  }

  settleSkills(payouts, foldWinner, pot, pots) {
    const played = this.players.filter(p => p.inHand);
    const survivors = played.filter(live);
    const main = survivors.filter(p => pots[0].winners.includes(p.id));
    if (this.feast) {
      const selfish = this.feast.filter(item => item.selfish).map(item => item.p);
      this.announce(selfish.length ? `独吞者：${selfish.map(p => p.name).join('、')}` : '全员合作');
      if (selfish.length <= 1) this.reward(selfish.length ? selfish : played, 6 * this.bigBlind, '晚宴');
    }
    if (this.event === 'hunt' && !foldWinner && survivors.includes(this.hunted)) this.reward(main, 5 * this.bigBlind, '悬赏');
    if (this.event === 'bounty' && !foldWinner) for (const p of main) {
      const hits = p.cards.filter(c => c % 13 === this.rank).length;
      if (hits) this.reward([p], (hits === 2 ? 8 : 3) * this.bigBlind, '通缉');
    }
    if (this.event === 'ferry') this.reward(main, this.bank, '末班渡轮');
    if (this.arena) {
      const { group, stake, extra } = this.arena;
      const fighters = group.filter(live);
      if (!fighters.length) for (const p of group) p.chips += stake;
      else {
        const score = p => evaluateHand([...p.cards, ...this.board]).score;
        const winners = fighters.length === 1 ? fighters : fighters.filter(p =>
          !fighters.some(other => compareScores(score(other), score(p)) > 0));
        const total = group.length * stake;
        winners.forEach((p,i) => { p.chips += Math.floor(total / winners.length) + Number(i < total % winners.length); });
        this.announce(`擂台胜者 ${winners.map(p => p.name).join('、')} · ${total}`);
        if (extra) this.reward(winners, 4 * this.bigBlind, '擂台赞助');
      }
    }
    for (const p of played) {
      if (p.smallCards === faces(p.cards) && !foldWinner && payouts[p.id]) this.reward([p], 3 * this.bigBlind, '小牌求生');
      if (!foldWinner && live(p) && p.display) {
        this.announce(`${p.name} · ${p.display.includes('镜') ? `真牌 ${faces(p.cards)}` : p.fake ? '展示的是假牌' : '展示的是真牌'}`);
      }
      p.played = (p.played || 0) + 1;
      if (!(p.played % 2)) p.energy = Math.min(4, p.energy + 1);
    }
    this.heat = Math.min(4, this.heat + 1 + Number(played.some(p => p.allIn) || survivors.length >= 3 || this.riverRaise));
    this.riverRaise = false;
    this.complete = this.handNo >= MATCH_LENGTH;
  }
}
