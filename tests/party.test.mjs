import test from 'node:test';
import assert from 'node:assert/strict';
import { PartyTable } from '../lib/party-table.mjs';
import { cardInfo } from '../public/shared.mjs';

function game(count = 2, stacks = []) {
  const table = new PartyTable();
  for (let i = 0; i < count; i++) {
    const p = table.addPlayer({ id: `p${i}`, name: `玩家${i}`, seat: i });
    if (stacks[i]) p.chips = stacks[i];
  }
  table.startHand(Array.from({ length: 52 }, (_, i) => i));
  return table;
}

function advance(t, phase) {
  while (t.active && t.phase !== phase) t.act(t.toAct, t.legalActions(t.toAct).canCheck ? 'check' : 'call');
  assert.equal(t.phase, phase);
}

test('skill timing, private suits, warnings and actor effects survive only their hand', () => {
  const t = game();
  const detect = { skill: 'detect', target: 'p0' };
  assert.throws(() => t.useSkill('p0', detect));
  advance(t, 'flop');
  assert.throws(() => t.useSkill('p0', { ...detect, target: 'p1' }));
  assert.throws(() => t.useSkill('p1', { ...detect, target: 'p1' }));
  assert.equal(t.viewFor('p1').party.energy, 3);
  const cards = [...t.players[0].cards];
  t.useSkill('p1', detect);
  assert.equal(t.viewFor('p1').party.notes[0], `玩家0 的花色：${cards.map(c => cardInfo(c).suit).join(' ')}`);
  assert.deepEqual(t.viewFor('p1').players[0].cards, [null, null]);
  assert.equal(t.viewFor('p0').party.warned, true);
  assert.deepEqual(t.viewFor('p0').party.notes, []);
  assert.throws(() => t.useSkill('p1', { skill: 'seer' }));
  assert.throws(() => t.useSkill('p1', { skill: 'actor', effect: 'wild' }));
  const deck = [...t.deck];
  t.useSkill('p1', { skill: 'actor', effect: 'seer' });
  assert.deepEqual(t.deck, deck);
  assert.equal(t.viewFor('p0').players[1].effect.text, '占卜师窥探了未来');
  assert.equal(t.viewFor('p1').party.energy, 0);
  assert.equal(t.toAct, 'p1');
  advance(t, 'showdown');
  t.startHand();
  assert.equal(t.viewFor('p1').party.energy, 3);
  assert.equal(t.viewFor('p0').party.warned, false);
  assert.deepEqual(t.viewFor('p1').party.notes, []);
});

test('seer skips the burn and remains accurate through subsequent public discards', () => {
  const t = game(3);
  advance(t, 'flop');
  const future = t.deck.at(-2);
  const { label, suit } = cardInfo(future);
  t.useSkill('p1', { skill: 'seer' });
  assert.deepEqual(t.viewFor('p1').party.notes, [`转牌：${label}${suit}`]);
  assert.deepEqual(t.viewFor('p2').party.notes, []);
  t.act('p1', 'check');
  for (const index of [2, 0]) {
    const p = t.players[index], top = t.deck.at(-1);
    const discard = cardInfo(p.cards[0]);
    t.useSkill(p.id, { skill: 'redraw', card: 0 });
    assert.equal(p.cards[0], top);
    assert.ok(t.viewFor('p1').party.events.at(-1).endsWith(`明弃 ${discard.label}${discard.suit}`));
    assert.deepEqual(t.viewFor('p1').players[index].cards, [null, null]);
    t.act(p.id, 'check');
  }
  assert.equal(t.board[3], future);
});

test('lie detector returns a private yes/no with a strict two-pair threshold', () => {
  for (const [cards, answer] of [[[12, 23], '否'], [[12, 1], '是']]) {
    const t = game();
    advance(t, 'turn');
    t.board = [25, 14, 29, 37];
    t.players[0].cards = cards;
    t.useSkill('p1', { skill: 'lie', target: 'p0' });
    assert.equal(t.viewFor('p1').party.notes.at(-1), `玩家0 此刻两对及以上：${answer}`);
    assert.deepEqual(t.viewFor('p0').party.notes, []);
  }
});

test('blind raises are bounded, conceal every amount per viewer and charge only on call', () => {
  const t = game(4);
  advance(t, 'turn');
  const cast = amount => t.useSkill('p1', { skill: 'magic', amount });
  assert.throws(() => cast(81));
  assert.throws(() => cast(19));
  cast(47);
  const hidden = t.viewFor('p2');
  assert.equal(hidden.pot, 80);
  assert.equal(hidden.currentBet, null);
  assert.equal(hidden.players[1].chips, 980);
  assert.equal(hidden.players[1].bet, 0);
  assert.equal(hidden.players[1].lastAction.type, 'magic');
  assert.equal(hidden.legal.callAmount, null);
  assert.equal(hidden.party.risk, 80);
  assert.equal(hidden.log.some(entry => entry.text.includes('47')), false);
  assert.throws(() => t.act('p2', 'raise', 94));
  t.act('p2', 'call');
  assert.equal(t.viewFor('p2').currentBet, 47);
  assert.equal(t.viewFor('p2').players[2].chips, 933);
  assert.equal(t.viewFor('p3').players[2].chips, 980);
  assert.equal(t.viewFor('p3').players[2].lastAction.type, 'blindCall');
  assert.equal(t.viewFor('p3').pot, 80);
  t.act('p3', 'fold');
  assert.equal(t.players[3].chips, 980);
  t.act('p0', 'call');
  assert.equal(t.viewFor('p0').party.blind, false);
  assert.equal(t.pot, 221);
  assert.match(t.viewFor('p0').party.notes.at(-1), /已跟 47/);
  const short = game(2, [1000, 50]);
  advance(short, 'turn');
  assert.throws(() => short.useSkill('p1', { skill: 'magic', amount: 30 }));
});

test('bluff exposes only one card and awards a quarter only for a fold win', () => {
  for (const fold of [true, false]) {
    const t = game();
    advance(t, 'flop');
    assert.throws(() => t.useSkill('p1', { skill: 'bluff', card: 2 }));
    t.useSkill('p1', { skill: 'bluff', card: 1 });
    assert.deepEqual(t.viewFor('p0').players[1].cards, [null, t.players[1].cards[1]]);
    t.act('p1', 'raise', 70);
    if (fold) t.act('p0', 'fold');
    else advance(t, 'showdown');
    assert.equal(t.players[0].chips + t.players[1].chips, fold ? 2010 : 2000);
    if (fold) assert.equal(t.players[1].chips, 1030);
  }
});

test('tax allows the caster to raise, then blocks further raises only on this street', () => {
  const t = game();
  advance(t, 'flop');
  t.useSkill('p1', { skill: 'tax' });
  t.act('p1', 'raise', 20);
  assert.equal(t.legalActions('p0').canRaise, false);
  assert.throws(() => t.act('p0', 'raise', 40));
  t.act('p0', 'call');
  assert.equal(t.legalActions('p1').canRaise, true);
});

test('insurance binds the actual action and reimburses only matched losses, not the winner', () => {
  const t = game(2, [200, 100]);
  assert.throws(() => t.useSkill('p0', { skill: 'insurance', action: 'call' }));
  t.players[0].cards = [0, 14];
  t.players[1].cards = [12, 25];
  t.deck = [34, 8, 20, 4, 5, 29, 9, 41];
  t.useSkill('p0', { skill: 'insurance', action: 'raise' });
  t.useSkill('p1', { skill: 'insurance', action: 'call' });
  assert.equal(t.result.pot, 200);
  assert.equal(t.players[0].chips, 135);
  assert.equal(t.players[1].chips, 200);
});

test('bounty transfers at most 2BB and only from a contributor', () => {
  const t = game();
  t.useSkill('p0', { skill: 'bounty', target: 'p1' });
  assert.equal(t.viewFor('p1').players[1].wanted, true);
  t.act('p0', 'raise', 60);
  t.act('p1', 'fold');
  assert.deepEqual(t.players.map(p => p.chips), [1060, 940]);
  const four = game(4);
  four.useSkill('p3', { skill: 'bounty', target: 'p0' });
  four.act('p3', 'raise', 60);
  while (four.active) four.act(four.toAct, 'fold');
  assert.equal(four.players[0].chips, 1000);
});

test('random exchange swaps exactly one card each, privately and without duplication', () => {
  const t = game(3);
  const before = t.players.map(p => [...p.cards]);
  t.useSkill('p0', { skill: 'swap', target: 'p2' });
  for (const i of [0, 2]) assert.equal(t.players[i].cards.filter(card => before[i].includes(card)).length, 1);
  assert.deepEqual(t.players.flatMap(p => p.cards).sort(), before.flat().sort());
  assert.deepEqual(t.viewFor('p1').players[0].cards, [null, null]);
  assert.deepEqual(t.viewFor('p1').party.notes, []);
});

test('forced contributions skip folds, cap at the stack and leave live bets alone', () => {
  const t = game(4, [1000, 22, 1000, 1000]);
  t.act('p3', 'fold');
  t.useSkill('p0', { skill: 'wild' });
  assert.equal(t.pot, 122);
  assert.deepEqual(t.players.map(p => p.chips), [960, 0, 940, 1000]);
  assert.equal(t.legalActions('p0').callAmount, 20);
  assert.equal(t.players[1].allIn, true);
  advance(t, 'showdown');
  assert.equal(t.result.pots.length, 2);
  assert.equal(t.players.reduce((sum, p) => sum + p.chips, 0), 3022);
});
