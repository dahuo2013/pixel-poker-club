import { test, expect } from '@playwright/test';
import { CHARACTERS, DEFAULT_AVATAR } from '../public/model.mjs';
import { CELL } from '../public/actor-art.mjs';
import { FELT_MARGIN } from '../public/room-layout.mjs';

async function fullTable(page, count) {
  // Keep all bets, the five community cards and both sprite types visible at once.
  const players = Array.from({ length: count }, (_, seat) => ({
    id: `p${seat}`, seat, name: seat ? CHARACTERS[seat - 1].name : '玩家',
    avatar: { ...DEFAULT_AVATAR, character: seat === 6 ? 0 : seat || 1 },
    chips: 1000, bet: 120, totalBet: 120, payments: [], cards: seat ? [null, null] : [12, 11],
    inHand: true, connected: true, isBot: seat !== 0, lastAction: { type: 'call', amount: 120 },
  }));
  let publish;
  await page.routeWebSocket('**/*', socket => {
    publish = (pot = 1200, result = null, handNo = 1) => {
      socket.send(JSON.stringify({
        type: 'state', serverTime: Date.now(), playerId: 'p0', actionDeadline: Date.now() + 20000,
        room: { hostId: 'p0', code: 'TAVERN', actionMs: 20000, messages: [] },
        table: {
          players, phase: result ? 'showdown' : 'river', result, handNo, turnId: 1, dealerSeat: 1, toAct: 'p0',
          board: [13, 23, 30, 44, 51], pot, currentBet: 120, smallBlind: 10, bigBlind: 20, log: [],
          legal: result ? null : { canCheck: true, canRaise: true, minRaiseTo: 140, maxRaiseTo: 1120 },
        },
      }));
    };
    socket.onMessage(() => {
      socket.send(JSON.stringify({ type: 'welcome', playerId: 'p0', profile: players[0], roomCode: 'TAVERN' }));
      publish();
    });
  });
  await page.goto('/');
  await page.waitForSelector('.room-stage[data-room-status="ready"]');
  await page.evaluate(() => document.fonts.ready);
  return { players, publish };
}

test('checking on the right rail keeps full brightness; only folded figures and hands dim', async ({ page }) => {
  const { players, publish } = await fullTable(page, 5);
  Object.assign(players[2], { folded: true, lastAction: { type: 'fold' } });
  players[4].lastAction = { type: 'check' };
  publish();
  await expect(page.locator('.room-seat[data-seat="4"] .tag-action')).toHaveText('[过牌]');
  const brightness = selector => page.locator(selector).evaluateAll(nodes => nodes.map(node =>
    Number(getComputedStyle(node).filter.match(/brightness\(([\d.]+)\)/)?.[1] ?? 1)));
  for (const id of ['las-vegas', 'seattle-sun']) {
    await page.getByRole('button', { name: '切换牌桌背景' }).click();
    await page.locator(`[data-backdrop-choice="${id}"]`).click();
    await expect(page.locator('.room-stage')).toHaveAttribute('data-backdrop', id);
    const live = await brightness('.room-figure:not(.folded), .resting-arms:not(.folded)');
    const folded = await brightness('.room-figure.folded, .resting-arms.folded');
    expect(live).toHaveLength(6);
    expect(folded).toHaveLength(2);
    expect(new Set(live).size).toBe(1);
    expect(Math.min(...live)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...folded)).toBeLessThan(1);
  }
});

test('rainy-night seats and wrists share five depth layers; split winners celebrate once', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  const { players, publish } = await fullTable(page, 10);
  const layers = selector => page.locator(selector).evaluateAll(nodes => nodes.map(node =>
    Number(getComputedStyle(node).zIndex)));
  const bodies = await layers('.room-figure');
  expect(bodies).toEqual([5, 4, 3, 2, 1, 2, 3, 4, 5]);
  expect(await layers('.resting-arms')).toEqual(bodies);
  const overlap = await page.locator('.room-figures').evaluate(root => {
    const seats = [...root.children];
    return [[0, 1], [8, 7]].map(([near, far]) => {
      const a = seats[near].getBoundingClientRect(), b = seats[far].getBoundingClientRect();
      const x = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
      const y = Math.min(a.bottom, b.bottom) - 10;
      return document.elementsFromPoint(x, y).filter(el => el.matches('.room-figure')).map(el => el.dataset.layer);
    });
  });
  expect(overlap).toEqual([['1', '2'], ['1', '2']]);

  players[3].inHand = false;
  players[8].folded = true;
  const winners = [players[0], players[1], players[9]].map(({ id, name }) => ({ id, name, amount: 400, handName: '同花' }));
  const result = { winners, pots: [{}, {}] };
  publish(1200, result);
  await expect(page.locator('.hero-actor')).toHaveAttribute('data-pose', 'win');
  await expect(page.locator('.room-figure [data-pose="win"]')).toHaveCount(2);
  await expect(page.locator('[data-guest="perfumer"]')).toHaveAttribute('data-pose', 'idle');
  await expect(page.locator('[data-guest="neon"]')).toHaveAttribute('data-pose', 'loss');
  const spill = () => page.locator('.room-figure.winner canvas, .hero-actor').evaluateAll(canvases =>
    canvases.map(c => c.getContext('2d').getImageData(0, 0, 45, c.height).data.some((v, i) => i % 4 === 3 && v > 0)));
  await page.clock.setFixedTime(new Date(start + 650));
  await expect.poll(spill).toEqual([true, true, true]);
  await page.clock.setFixedTime(new Date(start + 4000));
  await expect.poll(spill).toEqual([false, false, false]);
  publish(1300, result);
  await expect(page.locator('.pot-chips')).toHaveAttribute('data-chips', '1300');
  await page.clock.setFixedTime(new Date(start + 4700));
  await expect(page.locator('[data-guest="gto"]')).toHaveAttribute('data-pose', 'win');
  expect(await spill()).toEqual([false, false, false]);
  publish(30, null, 2);
  await expect(page.locator('.hero-actor')).toHaveCount(0);
  await expect(page.locator('[data-guest="gto"]')).toHaveAttribute('data-pose', 'idle');
});

test('same-turn updates keep an unfinished raise editable, but the next deal resets it', async ({ page }) => {
  const { publish } = await fullTable(page, 5);
  const adjust = page.getByRole('button', { name: '调额' });
  const amount = page.locator('#raise-number');
  await adjust.click();
  await amount.fill('27');
  publish(1300);
  await expect(page.locator('.pot-chips')).toHaveAttribute('data-chips', '1300');
  await expect(amount).toBeFocused();
  await expect(amount).toHaveValue('27');
  await amount.press('End');
  await amount.press('5');
  await expect(page.locator('#raise-range')).toHaveValue('275');
  publish(30, null, 2);
  await expect(page.locator('.room-stage')).toHaveAttribute('data-hand', '2');
  await expect(adjust).toHaveAttribute('aria-expanded', 'false');
  await expect(amount).toHaveValue('140');
});

test('new payments fade without replaying on updates; totals survive settlement', async ({ page }) => {
  const { players, publish } = await fullTable(page, 2);
  const seat = page.locator('.room-seat[data-seat="1"]');
  const pop = seat.locator('.payment-pop');
  await expect(page.locator('.hero-lines .hand-total')).toHaveText('投入 120');
  Object.assign(players[1], { bet: 20, totalBet: 140, payments: [{ amount: 20, at: Date.now() }] });
  publish(260);
  await expect(seat.locator('.hand-total')).toHaveText('投入 140');
  await expect(pop).toHaveText('−20');
  await expect(pop).toBeVisible();
  await expect(pop).toHaveCSS('font-weight', '900');
  await expect(pop).toBeHidden();
  publish(260, { reason: 'fold', winners: [{ id: 'p1', name: '玩家', amount: 260, cards: [], handName: '其他玩家弃牌' }], pots: [{}] });
  await expect(page.getByTestId('hand-result')).toBeVisible();
  await expect(seat.locator('.hand-total')).toHaveText('投入 140');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('.winning-card')).toHaveCount(0);
  await expect(seat.locator('.seat-tag')).toBeVisible();
  await expect(page.locator('.seat-props .card-back')).toHaveCount(2);
});

test('showdown highlights the winning five and lets each tied hand be viewed separately', async ({ page }) => {
  const { players, publish } = await fullTable(page, 2);
  players[1].cards = [25, 24];
  const winners = players.map(p => ({
    id: p.id, name: p.name, amount: 120, handName: '一对', cards: [...p.cards, 23, 44, 51],
  }));
  publish(240, { reason: 'showdown', winners, pots: [{}] });
  const board = page.getByTestId('board');
  await expect(board.locator('.winning-card')).toHaveCount(3);
  await expect(board.locator('[aria-label="A♠"]')).toHaveClass(/winning-card/);
  await expect(board.locator('[aria-label="2♦"]')).not.toHaveClass(/winning-card/);
  const focus = page.locator('[data-action="focus-hand"]');
  await focus.click();
  await expect(page.locator('.winning-card')).toHaveCount(5);
  await expect(page.locator('.my-cards .winning-card')).toHaveCount(2);
  await focus.click();
  await expect(page.locator('.seat-props .winning-card')).toHaveCount(2);
  await expect(page.locator('.my-cards .winning-card')).toHaveCount(0);
  publish(30, null, 2);
  await expect(page.locator('.winning-card')).toHaveCount(0);
});

test('rainy Seattle keeps its animated windows and moving ferry across table updates', async ({ page }) => {
  const { publish } = await fullTable(page, 5);
  const window = page.locator('.room-background canvas');
  await expect(window).toHaveAttribute('data-ferry-x', /\d+/);
  const bottomEdge = await window.evaluate(canvas =>
    canvas.getContext('2d').getImageData(0, canvas.height - 1, canvas.width, 1).data
      .every((value, i) => i % 4 !== 3 || value === 255));
  expect(bottomEdge).toBe(true);
  const x = Number(await window.getAttribute('data-ferry-x'));
  const lights = () => window.evaluate(canvas => {
    // Downtown, between the cat tree and the first mullion.
    const { data } = canvas.getContext('2d').getImageData(151, 50, 73, 49);
    const windows = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 180 && data[i] > data[i + 2] + 40) windows.push(i);
    }
    return windows;
  });
  const first = await lights();
  expect(first.length).toBeGreaterThan(30);
  publish(1400);
  await expect.poll(async () => Number(await window.getAttribute('data-ferry-x'))).toBeGreaterThan(x + 5);
  expect(await lights()).not.toEqual(first);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-motion', 'hidden');
});

test('both Seattle cafés animate the bay only through the glass', async ({ page }) => {
  await page.goto('/health');
  const results = await page.evaluate(async () => {
    const { loadBackdrop } = await import('/room-backdrops.mjs');
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = 640;
    ctx.canvas.height = 270;
    // The enlarged panes now show moving water where the wooden bench and floor used to be.
    const regions = [[160, 130, 55, 26], [540, 130, 45, 26],
      [228, 30, 4, 110], [84, 72, 14, 22], [0, 0, 55, 200], [600, 0, 40, 200], [0, 204, 640, 66]];
    const results = [];
    for (const id of ['seattle-rain', 'seattle-sun']) {
      const draw = await loadBackdrop(id);
      draw(ctx, 0);
      const original = regions.map(rect => ctx.getImageData(...rect).data);
      for (const time of [47, 88]) {
        draw(ctx, time);
        results.push([id, ...regions.map((rect, i) =>
          ctx.getImageData(...rect).data.filter((v, j) => v !== original[i][j]).length)]);
      }
    }
    return results;
  });
  for (const [id, left, right, ...still] of results) {
    expect(left, `${id} left pane`).toBeGreaterThan(200);
    expect(right, `${id} right pane`).toBeGreaterThan(200);
    expect(still, `${id} interior`).toEqual([0, 0, 0, 0, 0]);
  }
});

test('the five café pets breathe while asleep and wake to yawn, lick or bark', async ({ page }) => {
  await page.goto('/health');
  const results = await page.evaluate(async () => {
    const { loadBackdrop, CAFE_PETS, sampleCafePet } = await import('/room-backdrops.mjs');
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = 640;
    ctx.canvas.height = 270;
    // The painter quantises time to 15 fps ticks; sample at the middle of each tick.
    const find = (pet, after, test) => {
      for (let tick = Math.ceil(after * 15); tick < 1800; tick++) {
        if (test(sampleCafePet(pet.id, tick / 15))) return (tick + 0.5) / 15;
      }
      throw new Error(`${pet.id} never reached the expected pose`);
    };
    const changed = (a, b, threshold = 30) => b.filter((v, i) => Math.abs(v - a[i]) > threshold).length;
    const results = [];
    for (const id of ['seattle-rain', 'seattle-sun']) {
      const draw = await loadBackdrop(id);
      for (const pet of CAFE_PETS) {
        const sample = (time, rect) => {
          draw(ctx, time);
          return ctx.getImageData(...rect).data;
        };
        // The middle of the sleeping body is all fur, so only breathing can change it.
        const [top, bottom] = pet.body.sleep;
        const height = bottom - top;
        const middle = [pet.x + Math.floor(pet.width * 0.35), pet.y + top + Math.floor(height * 0.35),
          Math.floor(pet.width * 0.3), Math.max(3, Math.floor(height * 0.25))];
        const whole = [pet.x, pet.y, pet.width, pet.height];
        const rest = find(pet, 0, s => s.pose === 'sleep' && s.lift === 0);
        const later = find(pet, rest + 3, s => s.pose === 'sleep' && s.lift === 0);
        const inhale = find(pet, 0, s => s.pose === 'sleep' && s.lift > 0);
        const action = find(pet, 0, s => s.pose === 'action');
        results.push([id, pet.id,
          changed(sample(rest, middle), sample(later, middle), 0),
          changed(sample(rest, middle), sample(inhale, middle), 0),
          changed(sample(rest, whole), sample(action, whole))]);
      }
    }
    return results;
  });
  for (const [id, pet, still, breath, action] of results) {
    expect(still, `${id} ${pet} at rest`).toBe(0);
    expect(breath, `${id} ${pet} breathing`).toBeGreaterThan(20);
    expect(action, `${id} ${pet} action pose`).toBeGreaterThan(300);
  }
});

test('casino and teahouse guests gesture at their seats and walk through the aisle', async ({ page }) => {
  await page.goto('/health');
  const results = await page.evaluate(async () => {
    const { loadBackdrop } = await import('/room-backdrops.mjs');
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = 640;
    ctx.canvas.height = 270;
    const results = [];
    for (const [id, arm, gestureAt, passingAt] of [
      ['las-vegas', [4, 146, 37, 29], 1.2, 3.5],
      ['chengdu', [128, 144, 40, 30], 0.6, 2.1],
    ]) {
      const draw = await loadBackdrop(id);
      const sample = (rect, t) => {
        draw(ctx, t);
        return ctx.getImageData(...rect).data;
      };
      const changes = (rect, t) => {
        const first = sample(rect, 0);
        return sample(rect, t).filter((v, i) => Math.abs(v - first[i]) > 24).length;
      };
      results.push([id, changes(arm, gestureAt), changes([300, 178, 40, 35], passingAt)]);
    }
    return results;
  });
  for (const [id, gesture, passing] of results) {
    expect(gesture, `${id} seated gesture`).toBeGreaterThan(100);
    expect(passing, `${id} walking guest`).toBeGreaterThan(250);
  }
});

test('scene picker keeps the same hand, animates each setting and remembers pause and selection', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { publish } = await fullTable(page, 5);
  const stage = page.locator('.room-stage');
  const canvas = stage.locator('.room-background canvas');
  const picker = page.getByRole('button', { name: '切换牌桌背景' });
  const cards = await page.getByTestId('my-cards').textContent();
  const signature = rect => canvas.evaluate((el, region) => {
    const { data } = el.getContext('2d').getImageData(...region);
    let hash = 0;
    for (const value of data) hash = Math.imul(hash ^ value, 16777619);
    return hash;
  }, rect);
  const grid = await stage.evaluate(root => {
    const table = root.querySelector('.room-table img');
    const backdrop = root.querySelector('.room-background canvas');
    const sprite = root.querySelector('.room-figure.is-pose canvas');
    return [table.clientWidth / table.naturalWidth, backdrop.clientWidth / backdrop.width,
      sprite.clientHeight / sprite.height, sprite.parentElement.clientHeight];
  });
  expect(grid[1]).toBe(grid[0]);
  expect(grid[2] * CELL.height).toBeCloseTo(grid[3], 0);
  await expect(stage).toHaveAttribute('data-backdrop', 'seattle-rain');
  const scenes = [
    ['seattle-sun', [72, 20, 500, 42], [160, 130, 60, 26]],
    ['las-vegas', [0, 22, 66, 77], [268, 120, 68, 44]],
    ['chengdu', [10, 35, 86, 72], [205, 65, 170, 94]],
  ];
  for (const [id, upper, lower] of scenes) {
    await picker.click();
    await expect(page.locator('[data-backdrop-choice]')).toHaveCount(4);
    await page.locator('[data-backdrop-choice] img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    await page.locator(`[data-backdrop-choice="${id}"]`).click();
    await expect(stage).toHaveAttribute('data-backdrop', id);
    await expect(page.getByTestId('my-cards')).toHaveText(cards);
    const before = await Promise.all([signature(upper), signature(lower)]);
    await expect.poll(async () => {
      const after = await Promise.all([signature(upper), signature(lower)]);
      return after.every((value, i) => value !== before[i]);
    }).toBe(true);
  }
  await page.setViewportSize({ width: 667, height: 375 });
  await picker.click();
  await page.getByRole('button', { name: /暂停动效/ }).click();
  await expect(stage).toHaveAttribute('data-room-motion', 'paused');
  await page.keyboard.press('Escape');
  const area = [0, 0, 640, 200];
  const paused = await signature(area);
  publish(1450);
  await expect(page.locator('.pot-chips')).toHaveAttribute('data-chips', '1450');
  await page.waitForTimeout(350);
  expect(await signature(area)).toBe(paused);
  await page.reload();
  await expect(stage).toHaveAttribute('data-backdrop', 'chengdu');
  await expect(stage).toHaveAttribute('data-room-motion', 'paused');
  await picker.click();
  await expect(page.locator('[data-backdrop-choice="chengdu"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /播放动效/ }).click();
  await page.locator('[data-backdrop-choice="seattle-rain"]').click();
  await expect(stage).toHaveAttribute('data-backdrop', 'seattle-rain');
  await expect(stage).toHaveAttribute('data-room-motion', 'playing');
});

test.describe('touchscreen backdrop loading', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 } });

  test('switching recovers from a dropped texture and unreliable decode()', async ({ page }) => {
    await page.addInitScript(() => {
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        if (this.src.includes('room-guests.png')) return Promise.reject(new DOMException('Decode interrupted', 'EncodingError'));
        return decode.call(this);
      };
    });
    await page.route(/\/seattle-sun-pets\.png(\?|$)/, route => route.abort(), { times: 1 });
    await fullTable(page, 5);
    const stage = page.locator('.room-stage');
    const picker = page.getByRole('button', { name: '切换牌桌背景' });
    const cards = await page.getByTestId('my-cards').textContent();
    for (const id of ['seattle-sun', 'las-vegas', 'chengdu', 'seattle-rain']) {
      await picker.tap();
      await page.locator(`[data-backdrop-choice="${id}"]`).tap();
      await expect(stage).toHaveAttribute('data-backdrop', id);
      await expect(stage).toHaveAttribute('data-backdrop-mode', 'animated');
      await expect(page.locator('#toast')).not.toContainText('场景加载失败');
      await expect(page.getByTestId('my-cards')).toHaveText(cards);
    }
  });

  test('a missing animation layer uses the chosen still and can be retried in the same hand', async ({ page }) => {
    const guests = /\/room-guests\.png(\?|$)/;
    await page.route(guests, route => route.abort());
    const { publish } = await fullTable(page, 5);
    const stage = page.locator('.room-stage');
    const picker = page.getByRole('button', { name: '切换牌桌背景' });
    const venue = page.locator('[data-backdrop-choice="chengdu"]');
    await picker.tap();
    await venue.tap();
    await expect(stage).toHaveAttribute('data-backdrop', 'chengdu');
    await expect(stage).toHaveAttribute('data-backdrop-mode', 'still');
    publish(1400);
    await expect(page.locator('.pot-chips')).toHaveAttribute('data-chips', '1400');
    await page.unroute(guests);
    await picker.tap();
    await expect(venue).toHaveAttribute('aria-pressed', 'true');
    await venue.tap();
    await expect(stage).toHaveAttribute('data-backdrop-mode', 'animated');
    await expect(stage).toHaveAttribute('data-backdrop', 'chengdu');
  });
});

test('balances and the pot render independently, even with a live bet and at zero', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const { players, publish } = await fullTable(page, 10);
  const opponent = page.locator('.seat-props[data-seat="1"]');
  const sample = async pot => {
    await expect(page.locator('.pot-chips')).toHaveAttribute('data-chips', String(pot));
    return page.evaluate(() => ['.hero-chips', '.seat-props[data-seat="1"] .reserve-stack', '.pot-chips'].map(selector => {
      const c = document.querySelector(selector);
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      return data.filter((value, i) => i % 4 === 3 && value === 255).length;
    }));
  };
  const start = await sample(1200);
  const detail = page.locator('.table-detail');
  await opponent.locator('.reserve-stack').click();
  await expect(detail.locator('.card-back')).toHaveCount(2);
  await expect(detail.locator('.card-rank')).toHaveCount(0);
  await expect(detail).toContainText('剩余 1,000');
  Object.assign(players[0], { chips: 500, bet: 620 });
  Object.assign(players[1], { chips: 0, bet: 1120, allIn: true });
  publish(2700);
  const after = await sample(2700);
  expect(after[0]).toBeLessThan(start[0]);
  expect(after[1]).toBe(0);
  expect(after[2]).toBeGreaterThan(start[2]);
  await expect(detail).toContainText('剩余 0');
  await detail.click();
  await page.locator('.pot-display').click();
  await expect(detail.locator('.card-rank')).toHaveCount(5);
  await expect(detail).toContainText('底池 2,700');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  await expect(opponent.locator('.wager')).toHaveText('1,120');
  players[1].chips = 2700;
  players[1].bet = 0;
  players[1].allIn = false;
  players[1].cards = [8, 25];
  publish(2700, { winners: [{ id: 'p1', name: players[1].name, amount: 2700, handName: '一对' }], pots: [{}] });
  await expect(page.getByTestId('hand-result')).toBeVisible();
  await opponent.locator('.hole-cards').click();
  await expect(detail.locator('.card-rank')).toHaveCount(2);
  await expect(detail).toContainText('剩余 2,700');
  await detail.click();
  players[1].cards = [null, null];
  publish(30);
  const next = await sample(30);
  expect(next[1]).toBeGreaterThan(start[1]);
  expect(next[2]).toBeLessThan(start[2]);
  await expect(opponent.locator('.wager')).toHaveCount(0);
  await page.locator('.hero-panel').click();
  await expect(detail.locator('.card-rank')).toHaveCount(2);
  await detail.click();
  await page.getByRole('button', { name: '调额' }).click();
  await page.locator('[data-preset="pot"]').click();
  await expect(page.locator('#raise-number')).toHaveValue('150');
});

async function checkLayers(page, count, showdown = false) {
  const stage = page.locator('.room-stage');
  expect(await stage.evaluate(node => [...node.children].map(child =>
    [child.className, Number(getComputedStyle(child).zIndex)]))).toEqual([
    ['room-background', 1], ['room-figures', 2], ['room-table', 3], ['room-props', 4], ['room-overlay', 5],
  ]);
  await expect(stage.locator('.room-figures .room-figure')).toHaveCount(count - 1);
  await expect(stage.locator('.room-dealer, [data-seat="house"], [data-pose="dealer"]')).toHaveCount(0);
  await expect(stage.locator('.room-figures .is-custom')).toHaveCount(count >= 7 ? 1 : 0);
  await expect(stage.locator('.room-table .resting-arms')).toHaveCount(count - 1);
  await expect(stage.locator(`.room-props .hole-cards ${showdown ? '.card-rank' : '.card-back'}`)).toHaveCount((count - 1) * 2);
  await expect(stage.locator('.room-props .wager')).toHaveCount(showdown ? 0 : count);
  await expect(stage.locator('.room-props .reserve-stack')).toHaveCount(count - 1);
  await expect(stage.locator('.room-props .community-cards .playing-card')).toHaveCount(5);
  await expect(stage.locator('.room-overlay .my-cards .playing-card')).toHaveCount(2);
  await expect(stage.locator('.room-overlay .seat-tag')).toHaveCount(count - 1);
  if (!showdown) await expect(stage.locator('.room-overlay .action-dock').getByTestId('check-call')).toBeVisible();
  const errors = await stage.evaluate(async (node, { margin, count }) => {
    const { seatLayout } = await import('/room-layout.mjs');
    const image = node.querySelector('.room-table img');
    const bounds = image.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixel = (x, y) => {
      const col = Math.floor((x - bounds.left) * canvas.width / bounds.width);
      const row = Math.floor((y - bounds.top) * canvas.height / bounds.height);
      const start = (row * canvas.width + col) * 4;
      return data.subarray(start, start + 4);
    };
    // The gold slot lines inside the felt are not rail pixels.
    const ranges = new Map();
    function onFelt(x, y) {
      if (!ranges.has(x)) {
        const green = row => {
          const [r, g, b, a] = pixel(x, row);
          return a === 255 && g > r + 12 && g > b;
        };
        let start = bounds.top, end = bounds.bottom - 1;
        while (start < end && !green(start)) start++;
        while (end > start && !green(end)) end--;
        ranges.set(x, [start, end]);
      }
      const [start, end] = ranges.get(x);
      return y >= start && y <= end;
    }
    const errors = [];
    const mask = node.querySelector('.arm-layer');
    if (!getComputedStyle(mask).maskImage.includes(image.src)) errors.push('missing table mask');
    for (const figure of node.querySelectorAll('.room-figure')) {
      const box = figure.getBoundingClientRect();
      const seat = figure.dataset.seat;
      const halfway = innerHeight / 2;
      if (box.top < halfway - 1) errors.push(`seat ${seat} above midpoint`);
      const x = box.left + box.width / 2;
      const alpha = fraction => pixel(x, box.top + box.height * fraction)[3];
      if (alpha(0.45) !== 0 || alpha(0.9) !== 255) errors.push(`rail at seat ${figure.dataset.seat}`);
      const arms = mask.querySelector(`[data-seat="${seat}"]`);
      const rect = arms.getBoundingClientRect();
      const { width, height } = arms;
      const rgba = arms.getContext('2d').getImageData(0, 0, width, height).data;
      const stack = node.querySelector(`.seat-props[data-seat="${seat}"] .reserve-stack`);
      const pile = stack.getBoundingClientRect();
      const chips = stack.getContext('2d').getImageData(0, 0, stack.width, stack.height).data;
      let contact = 0, covered = 0;
      for (let i = 0; i < width * height; i++) {
        if (rgba[i * 4 + 3] < 128) continue;
        const u = (i % width + 0.5) / width, v = (Math.floor(i / width) + 0.5) / height;
        if (v < 0.4 || (v < 0.7 && u > 0.4 && u < 0.6)) {
          errors.push(`body leaked at ${seat}`);
          break;
        }
        const x = rect.left + u * rect.width, y = rect.top + v * rect.height;
        if (v <= 0.82 || pixel(x, y)[3] !== 255) continue;
        contact++;
        if (x < pile.left || x >= pile.right || y < pile.top || y >= pile.bottom) continue;
        const col = Math.floor((x - pile.left) * stack.width / pile.width);
        const row = Math.floor((y - pile.top) * stack.height / pile.height);
        if (chips[(row * stack.width + col) * 4 + 3] >= 128) covered++;
      }
      if (contact < 10) errors.push(`missing wrist contact at ${seat}`);
      if (!covered || covered >= contact) errors.push(`expected partial wrist coverage at ${seat}`);
      if (!onFelt(pile.left, pile.bottom) || !onFelt(pile.right, pile.bottom)) errors.push(`stack off felt ${seat}`);
    }
    const tags = [...node.querySelectorAll('.seat-tag')].map(tag => tag.getBoundingClientRect());
    const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const panels = [...document.querySelectorAll('.room-toolbar > *, .action-dock, .room-social, .hero-panel, .my-cards .playing-card')]
      .map(el => el.getBoundingClientRect());
    for (const [i, tag] of tags.entries()) {
      if ([...tags.slice(i + 1), ...panels].some(box => intersects(tag, box))) errors.push(`tag ${i + 1}`);
    }
    for (const rank of node.querySelectorAll('.my-cards .card-rank')) {
      if (rank.getBoundingClientRect().bottom > innerHeight) errors.push('clipped hero rank');
    }
    const button = node.querySelector('.dealer-button');
    const props = [];
    function checkBox(item, id) {
      const box = item.getBoundingClientRect();
      if (panels.some(panel => intersects(panel, box))) errors.push(`panel over ${id}`);
      const group = item.closest('.hole-cards, .community-cards, .seat-stack') || item;
      for (const prop of props) {
        if (prop.group !== group && intersects(prop.box, box)) errors.push(`${prop.id} overlaps ${id}`);
      }
      if (item !== button) props.push({ id, box, group });
      // Only the foot of a standing stack rests on the felt; its top overlaps the wrist.
      if (item.closest('.seat-stack')?.querySelector('.reserve-stack')) return;
      for (const x of [box.left, box.right]) for (const y of [box.top, box.bottom]) {
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
          if (!onFelt(x + Math.cos(angle) * margin, y + Math.sin(angle) * margin)) {
            errors.push(`edge ${id}`); break;
          }
        }
      }
    }
    for (const item of node.querySelectorAll('.room-props :is(.playing-card, .seat-stack, .reserve-stack + .wager, .pot-display)')) {
      checkBox(item, `${item.closest('[data-seat]')?.dataset.seat ?? 'board'} ${item.className}`);
    }
    const wagers = node.querySelectorAll('.room-props .wager').length;
    if (props.length !== count * 3 + 3 + wagers) errors.push(`checked ${props.length} props`);
    const original = button.style.cssText;
    for (let seat = 0; seat < count; seat++) {
      const { left, top } = seatLayout(seat, count - 1).dealer;
      button.style.left = `${left}%`;
      button.style.top = `${top}%`;
      checkBox(button, `D${seat}`);
    }
    button.style.cssText = original;
    return [...new Set(errors)];
  }, { margin: FELT_MARGIN, count });
  expect.soft(errors, `${page.viewportSize().width}px`).toEqual([]);
}

for (const count of [5, 10]) test(`${count} players: actual rail and props on desktop and phone`, async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('ppc-scene-paused', 'true'));
  await fullTable(page, count);
  for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 720], [1024, 576], [900, 660], [820, 570], [844, 390], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.room-stage')).toHaveAttribute('data-mode', 'wide');
    await expect(page.locator('.room-stage')).toHaveAttribute('data-room-status', 'ready');
    await expect(page.locator('.room-stage')).toHaveAttribute('data-room-motion', 'paused');
    await checkLayers(page, count);
    await page.screenshot({ path: testInfo.outputPath(`layers-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('revealed hands stay clear of the pot at center and adjacent seats', async ({ page }) => {
  const { players, publish } = await fullTable(page, 10);
  for (const player of players.slice(1)) player.cards = [player.seat, player.seat + 26];
  for (const count of [10, 4]) {
    players.length = count;
    publish(10000, { winners: [{ id: 'p1', name: players[1].name, amount: 10000, handName: '同花' }], pots: [{}] });
    await expect(page.getByTestId('hand-result')).toBeVisible();
    for (const [width, height] of [[1280, 720], [667, 375]]) {
      await page.setViewportSize({ width, height });
      await checkLayers(page, count, true);
    }
  }
});

test('only seated opponents are drawn, while the game button remains visible', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await page.getByTestId('practice').click();
  const stage = page.locator('.room-stage');
  await expect(stage).toHaveAttribute('data-room-status', 'ready');
  await expect(stage).toHaveAttribute('data-room-motion', 'playing');
  await expect(stage.locator('.room-figures .room-chair')).toHaveCount(0);
  await expect(stage.locator('.resting-arms')).toHaveCount(4);
  await expect(stage.locator('.room-figures .room-figure')).toHaveCount(4);
  await expect(stage.locator('.dealer-button')).toBeVisible();
  expect(await stage.locator('.room-figures canvas[data-guest]').evaluateAll(nodes =>
    nodes.map(node => node.dataset.guest))).toEqual(['barista', 'cuber', 'watchmaker', 'neon']);
  await expect(page.getByTestId('my-cards').locator('.card-rank')).toHaveCount(2);
  await expect(stage.locator('.room-props .card-rank')).toHaveCount(0);
  await page.getByTestId('fill-bots').click();
  await expect(page.getByTestId('player-count')).toHaveText('10/10');
  await expect(stage.locator('.room-dealer')).toHaveCount(0);
  const actors = stage.locator('.room-figures canvas[data-guest]');
  expect(await actors.evaluateAll(nodes => nodes.map(node => node.dataset.guest))).toEqual(CHARACTERS.map(p => p.id));
  const facing = await actors.evaluateAll(nodes =>
    nodes.map(node => Number(node.dataset.mirror)));
  expect(facing).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1]);
  await page.locator('[data-action="toggle-social"]').click();
  await page.locator('#chat-input').fill('这手我跟了');
  await page.locator('#chat-form button').click();
  await expect(stage.locator('.room-overlay .hero .chat-bubble')).toHaveText('这手我跟了');
  await expect(stage.locator('.room-table img')).toHaveCount(1);
  expect(await page.evaluate(() => document.fonts.check('12px "Fusion Pixel"', '牌'))).toBe(true);
});
