import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TABLE, ROOM_HEIGHT, seatLayout, boardLayout,
} from '../public/room-layout.mjs';
import { chipStacks } from '../public/chips.mjs';
import { drawHint } from '../public/shared.mjs';

const cards = text => text.split(' ').map(token => 'cdhs'.indexOf(token[1]) * 13 + '23456789TJQKA'.indexOf(token[0]));

  test('players occupy the lower half in clockwise order, with no house seat', () => {
    const { width, cx, cy, rx, ry } = TABLE;
    for (let count = 1; count <= 9; count++) {
      const seats = Array.from({ length: count + 1 }, (_, i) => seatLayout(i, count));
      assert.equal(seats[0].figure, undefined);
      assert.ok(seats[0].cards.top > boardLayout().board.top);
      let last = 0;
      for (const seat of seats.slice(1)) {
        const x = seat.figure.left * width / 100;
        assert.ok(x > last);
        last = x;
        assert.equal(seat.mirror, x > cx);
        assert.ok(Math.abs(((x - cx) / rx) ** 2 + ((seat.rail - cy) / ry) ** 2 - 1) < 0.001);
        assert.ok(seat.figure.top * ROOM_HEIGHT / 100 > seat.rail);
        assert.ok(seat.figure.top * ROOM_HEIGHT / 100 - seat.height >= ROOM_HEIGHT / 2);
        assert.ok(seat.label.top < seat.figure.top);
      }
      if (count % 2) assert.equal(seats[(count + 1) / 2].figure.left, 50);
      if (count === 4) {
        assert.ok(seats[1].height > seats[2].height * 1.25);
        assert.equal(seats[1].figure.left + seats[4].figure.left, 100);
      }
    }
    assert.ok(boardLayout().pot.top < boardLayout().board.top);
  });

test('chip piles grow with the amount but stay within the canvas', () => {
  assert.deepEqual(chipStacks(0), []);
  const total = amount => chipStacks(amount).reduce((sum, stack) => sum + stack.count, 0);
  assert.ok(total(980) < total(990) && total(990) < total(1000));
  assert.ok(total(10) < total(20) && total(20) < total(30));
  assert.ok(total(10) < total(100) && total(100) < total(1000) && total(1000) < total(10000));
  for (const amount of [1, 20, 3700, 1e9]) {
    const stacks = chipStacks(amount);
    assert.ok(stacks.length >= 1 && stacks.length <= 5);
    assert.ok(stacks.every(stack => stack.count >= 1 && stack.count <= 9));
    // Taller stacks are in the middle of the pile.
    assert.ok(stacks[Math.floor((stacks.length - 1) / 2)].count >= stacks.at(-1).count);
  }
});

test('draw hints name flush and straight draws only while cards are to come', () => {
  assert.equal(drawHint(cards('Ah Kh'), cards('2h 7h 9c')), '同花听牌');
  assert.equal(drawHint(cards('9s Tc'), cards('Jd Qh 2c')), '两头顺听牌');
  assert.equal(drawHint(cards('9s Jc'), cards('Td Kh 2c')), '卡顺听牌');
  assert.equal(drawHint(cards('Ah 2c'), cards('3d 4h Kc')), '卡顺听牌', 'A-2-3-4 can only be completed by a five');
  assert.equal(drawHint(cards('9s Tc'), cards('Jd Qh Kc')), '', 'a made straight is not a draw');
  assert.equal(drawHint(cards('Ah Kh'), cards('2h 7h 9c 3d 4s')), '', 'no draws on the river');
  assert.equal(drawHint([null, null], cards('2h 7h 9c')), '', 'hidden cards have no hint');
});
