import { randomInt } from 'node:crypto';

const HAND_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

export function shuffledDeck() {
  const deck = Array.from({ length: 52 }, (_, index) => index);
  for (let index = deck.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  return deck;
}

export function compareScores(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function rankFive(cards) {
  const ranks = cards.map(card => card % 13 + 2).sort((a, b) => b - a);
  const flush = cards.every(card => Math.floor(card / 13) === Math.floor(cards[0] / 13));
  const unique = [...new Set(ranks)];
  if (unique[0] === 14) unique.push(1);
  let straight = 0;
  for (let index = 0; index <= unique.length - 5; index++) {
    if (unique[index] - unique[index + 4] === 4) {
      straight = unique[index];
      break;
    }
  }
  const counts = new Map();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  if (flush && straight) return [8, straight];
  if (groups[0][1] === 4) return [7, groups[0][0], groups[1][0]];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, groups[0][0], groups[1][0]];
  if (flush) return [5, ...ranks];
  if (straight) return [4, straight];
  if (groups[0][1] === 3) return [3, groups[0][0], ...groups.slice(1).map(group => group[0])];
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    return [2, Math.max(groups[0][0], groups[1][0]), Math.min(groups[0][0], groups[1][0]), groups[2][0]];
  }
  if (groups[0][1] === 2) return [1, groups[0][0], ...groups.slice(1).map(group => group[0])];
  return [0, ...ranks];
}

export function evaluateHand(cards) {
  if (cards.length < 5 || cards.length > 8 || new Set(cards).size !== cards.length) {
    throw new Error('A hand must contain five to eight unique cards.');
  }
  let best = null;
  for (let a = 0; a < cards.length - 4; a++) {
    for (let b = a + 1; b < cards.length - 3; b++) {
      for (let c = b + 1; c < cards.length - 2; c++) {
        for (let d = c + 1; d < cards.length - 1; d++) {
          for (let e = d + 1; e < cards.length; e++) {
            const selection = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const score = rankFive(selection);
            if (!best || compareScores(score, best.score) > 0) {
              best = {
                score,
                cards: selection,
                name: score[0] === 8 && score[1] === 14 ? '皇家同花顺' : HAND_NAMES[score[0]],
              };
            }
          }
        }
      }
    }
  }
  return best;
}

function lowHand(cards) {
  const low = [...new Set(cards.map(c => (c % 13 + 1) % 13 + 1))]
    .filter(rank => rank <= 8).sort((a, b) => a - b).slice(0, 5);
  if (low.length < 5) return null;
  return { score: low.reverse().map(rank => -rank), name: `低牌 ${low.join('-')}` };
}

export function distributePots(players, board, dealerSeat, { second, low, bonus = 0 } = {}) {
  const levels = [...new Set(players.map(player => player.totalBet).filter(Boolean))].sort((a, b) => a - b);
  const payouts = Object.fromEntries(players.map(player => [player.id, 0]));
  const hands = new Map(players.filter(player => player.inHand && !player.folded)
    .map(player => [player.id, evaluateHand([...player.cards, ...board])]));
  const alternate = new Map();
  if (second || low) for (const p of players.filter(p => hands.has(p.id))) {
    const hand = low ? lowHand([...p.cards, ...board]) : evaluateHand([...p.cards, ...second]);
    if (hand) alternate.set(p.id, hand);
  }
  const pots = [];
  const labels = new Map();
  function award(eligible, amount, ranking, label) {
    if (!amount) return;
    let winners = [eligible[0]];
    for (const player of eligible.slice(1)) {
      const compared = compareScores(ranking.get(player.id).score, ranking.get(winners[0].id).score);
      if (compared > 0) winners = [player];
      else if (compared === 0) winners.push(player);
    }
    winners.sort((a, b) => ((a.seat - dealerSeat + 9) % 10) - ((b.seat - dealerSeat + 9) % 10));
    const share = Math.floor(amount / winners.length);
    const remainder = amount % winners.length;
    winners.forEach((player, index) => {
      payouts[player.id] += share + (index < remainder ? 1 : 0);
      if (second || low) {
        if (!labels.has(player.id)) labels.set(player.id, new Set());
        labels.get(player.id).add(`${label}${ranking.get(player.id).name}`);
      }
    });
    pots.push({ amount, winners: winners.map(player => player.id), ...(label && { label }) });
  }
  let previous = 0;
  for (const level of levels) {
    const contributors = players.filter(player => player.totalBet >= level);
    const amount = (level - previous) * contributors.length + (previous ? 0 : bonus);
    const eligible = contributors.filter(player => hands.has(player.id));
    if (!eligible.length) throw new Error('A pot has no eligible winner.');
    const others = eligible.filter(p => alternate.has(p.id));
    const half = others.length ? Math.floor(amount / 2) : 0;
    award(eligible, amount - half, hands, second ? '甲·' : low ? '高·' : '');
    award(others, half, alternate, low ? '' : '乙·');
    previous = level;
  }
  for (const [id, names] of labels) hands.get(id).name = [...names].join(' / ');
  return { payouts, pots, hands };
}
