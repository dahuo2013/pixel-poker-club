import { test, expect } from '@playwright/test';

test('previous L/N links open the interactive archive without consulting the current atlas', async ({ page }) => {
  await page.route(/\/assets\/characters\//, route => route.abort());
  await page.goto('/casting.html#L8-N2');
  await expect(page).toHaveURL(/\/archive\/casting-v26\.html#L8-N2$/);
  await expect(page.locator('.pick[aria-pressed="true"]')).toHaveText([/跳糖博士/, /莓果邮差/]);
  await page.getByRole('button', { name: /L3 苔林魔女/ }).click();
  await expect(page.locator('#picks')).toHaveText('L3 · N2');
  await page.reload();
  await expect(page.locator('#name')).toHaveText('苔林魔女');
});

test('the skin preview preserves a mixed selection, supports a whole set and never joins a room', async ({ page }) => {
  const sockets = [];
  page.on('websocket', socket => sockets.push(socket.url()));
  await page.route(/\/assets\/characters\/careers/, route => route.abort());
  await page.goto('/casting.html#Q3');
  await expect(page).toHaveURL(/\/archive\/casting-v28\.html#Q3/);
  await expect(page.locator('#name')).toHaveText('红羽怪盗');
  await page.locator('[data-role="oracle"]').click();
  await page.locator('[data-skin="oracle:aurora"]').click();
  await expect(page.locator('#picks')).toContainText('O7');
  await page.reload();
  await expect(page.locator('#name')).toHaveText('极光雪景球');
  await expect(page.locator('#picks')).toContainText('Q3');
  await page.getByRole('button', { name: '试穿同系列' }).click();
  await expect(page.locator('#roles b')).toHaveText(['M7', 'Q7', 'T7', 'R7', 'O7', 'W7', 'B7', 'S7']);
  await page.getByRole('button', { name: '放大同桌预览' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '还原全部' }).click();
  await expect(page.locator('[data-skin="oracle:current"]')).toHaveAttribute('aria-pressed', 'true');
  expect(sockets).toEqual([]);
});

test('eight-letter regular picks still open the frozen cast and its original table', async ({ page }) => {
  await page.route(/\/assets\/characters\/|\/shared\/catalog\.json/, route => route.abort());
  await page.goto('/casting.html#ACAAAAAA');
  await expect(page).toHaveURL(/\/archive\/casting-v29\.html#ACAAAAAA$/);
  await expect(page.locator('#picks')).toHaveText('A1 · C2 · A3 · A4 · A5 · A6 · A7 · A8');
  await page.locator('[data-set="X"]').click();
  await expect(page.locator('#regulars')).toContainText('老海');
  await page.locator('#table').click();
  await expect(page.locator('#felt')).toBeVisible();
});

test('nine regulars can be compared and mixed without changing the saved look', async ({ page }) => {
  const sockets = [];
  page.on('websocket', socket => sockets.push(socket.url()));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/casting.html#B');
  await expect(page.locator('#regulars .portrait')).toHaveCount(9);
  await page.getByRole('button', { name: /B2.*阿哲/ }).click();
  await expect(page.locator('#bio')).toContainText('翻盘');
  const variants = page.locator('#variants canvas');
  expect(await variants.evaluateAll(tiles => new Set(tiles.map(c => c.toDataURL())).size)).toBe(4);
  await page.getByRole('button', { name: /C2.*午夜爵士/ }).click();
  await page.getByRole('button', { name: /B9.*GTO/ }).click();
  await expect(page.locator('#bio')).toContainText('兜帽');
  const hoods = await variants.evaluateAll(tiles => tiles.map(c =>
    [...c.getContext('2d').getImageData(c.width / 2, c.height * .38, 1, 1).data]));
  expect(hoods.every(([r, g, b, a]) => a === 255 && Math.max(r, g, b) < 24)).toBe(true);
  await page.getByRole('button', { name: /A9.*雨夜常客/ }).click();
  await page.reload();
  await expect(page.locator('#picks')).toHaveText('B1 · C2 · B3 · B4 · B5 · B6 · B7 · B8 · A9');
  await page.getByRole('button', { name: /街区潮流/ }).click();
  await expect(page.locator('#regulars b')).toHaveText(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9']);
  await page.getByRole('button', { name: '同桌预览' }).click();
  await expect(page.locator('#felt')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('ppc-profile'))).toBeNull();
  expect(sockets).toEqual([]);
});

test('all nine starters have separate idle, win and loss poses without changing picks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/casting.html#A');
  await expect(page.locator('#regulars canvas')).toHaveCount(9);
  await page.locator('#table').click();
  const felt = page.locator('#felt');
  await expect(felt).toBeVisible();
  const idle = await felt.evaluate(c => c.toDataURL());
  await page.getByRole('button', { name: 'GTO', exact: true }).click();
  expect(await felt.evaluate((c, before) => c.toDataURL() !== before, idle)).toBe(true);
  await page.getByRole('button', { name: '重置', exact: true }).click();
  expect(await felt.evaluate((c, before) => c.toDataURL() === before, idle)).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('[data-set="C"]').click();
  await page.getByRole('button', { name: /赢输动作/ }).click();
  const frames = new Set();
  for (const pose of ['win', 'loss', 'idle']) {
    await page.locator(`[data-pose="${pose}"]`).click();
    await expect(page.locator('#actors')).toHaveAttribute('data-outcome', pose);
    const cast = await page.locator('#actors canvas').evaluateAll(tiles => tiles.map(c => c.toDataURL()));
    expect(cast).toHaveLength(9);
    cast.forEach(frame => frames.add(frame));
  }
  expect(frames.size).toBe(27);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#C$/);
});

async function checkSkillCorner(page) {
  const button = page.getByTestId('career-skills');
  await expect(button).toBeInViewport({ ratio: 1 });
  // Resolve and measure in one browser task: a bot action can replace the entire seat HUD.
  const layout = await button.evaluateAll(([element]) => {
    const box = element.getBoundingClientRect();
    const neighbors = document.querySelectorAll('.playing-card, .action-grid, .your-turn-label, #raise-tools, .next-countdown, .idle-dock button');
    const overlaps = [...neighbors].filter(node => {
      const r = node.getBoundingClientRect();
      return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
    }).map(node => node.className || node.id);
    return { corner: box.left > innerWidth * 0.75 && box.top > innerHeight * 2 / 3, overlaps };
  });
  expect(layout).toEqual({ corner: true, overlaps: [] });
}

test('the career gallery previews ten distinct cutouts and all actions without joining a hand', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#careers');
  const preview = page.getByTestId('career-preview');
  await expect(preview).toHaveAttribute('data-pose', 'idle');
  const names = await page.locator('.career-grid small b').allTextContents();
  expect(new Set(names).size).toBe(10);
  const portraits = await page.locator('canvas[data-portrait]').evaluateAll(tiles => {
    const cutouts = tiles.filter(tile => {
      const ctx = tile.getContext('2d');
      return ctx.getImageData(0, 0, 1, 1).data[3] === 0
        && ctx.getImageData(tile.width / 2, tile.height / 2, 1, 1).data[3] === 255;
    });
    return new Set(cutouts.map(tile => tile.toDataURL())).size;
  });
  expect(portraits).toBe(10);
  await page.locator('[data-role="storm"]').click();
  await expect(preview).toHaveAttribute('data-career', 'storm');
  await expect(page.locator('.role-top h2')).toHaveText('凌霆 · 风暴赌徒');
  const frames = new Set();
  for (const action of ['idle', 'basic', 'win', 'loss', 'ultimate']) {
    await page.locator(`[data-demo="${action}"]`).click();
    await expect(preview).toHaveAttribute('data-pose', action);
    frames.add(await preview.evaluate(canvas => canvas.toDataURL()));
  }
  expect(frames.size).toBe(5);
  const play = page.locator('.role-showcase [data-action="toggle-scene-motion"]');
  await expect(play).toHaveText(/播放动效/);
  await play.click();
  await expect.poll(() => preview.evaluate(canvas => canvas.toDataURL()).then(data => frames.has(data))).toBe(false);
  for (const [width, height] of [[390, 844], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-demo="loss"]')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('career-play')).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByTestId('room-code')).toHaveCount(0);
});

test.describe('mobile career art', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 844, height: 390 }, reducedMotion: 'reduce' });

  test('an unavailable full atlas still shows the selected costumes in the gallery and at the table', async ({ page }) => {
    await page.route(/\/characters\/careers\.png(\?|$)/, route => route.abort());
    await page.goto('/#careers');
    const portraits = page.locator('canvas[data-portrait]');
    await expect(portraits).toHaveCount(10);
    const reference = await portraits.evaluateAll(nodes => Object.fromEntries(nodes.map(canvas =>
      [canvas.dataset.portrait, canvas.toDataURL()])));
    expect(new Set(Object.values(reference)).size).toBe(10);
    await page.locator('[data-role="mirror"]').tap();
    await page.getByTestId('career-play').tap();
    await expect(page.locator('.room-stage')).toHaveAttribute('data-room-status', 'ready');
    await expect(page.locator('.career-badge [data-career="mirror"]')).toBeVisible();
    await expect(page.locator('.room-figure canvas[data-avatar]')).toHaveCount(0);
    const matches = await page.locator('.room-figure canvas, .token-actor').evaluateAll((actors, expected) => {
      const tile = document.createElement('canvas');
      tile.width = 152;
      tile.height = 128;
      const ctx = tile.getContext('2d');
      return actors.map(actor => {
        const flip = actor.dataset.mirror === '1';
        ctx.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? tile.width : 0, 0);
        ctx.clearRect(0, 0, tile.width, tile.height);
        ctx.drawImage(actor, (tile.width - actor.width) / 2, tile.height - actor.height);
        return tile.toDataURL() === expected[actor.dataset.career];
      });
    }, reference);
    expect(matches).toEqual([true, true, true, true, true]);
  });

  test('retrying after both atlases fail restores the chosen role without leaving the room', async ({ page }) => {
    const atlases = /\/characters\/careers(-small)?\.png(\?|$)/;
    await page.route(atlases, route => route.abort());
    await page.goto('/#careers');
    await expect(page.getByRole('button', { name: '重试职业造型' })).toBeVisible();
    await expect(page.locator('.role-stage [data-avatar]')).toHaveCount(0);
    await page.locator('[data-role="time"]').tap();
    await page.locator('[data-action="career-friends"]').tap();
    const code = await page.getByTestId('room-code').innerText();
    const portrait = page.locator('.token-actor[data-career="time"]');
    const crest = await portrait.evaluate(canvas => canvas.toDataURL());
    await page.unroute(atlases);
    await page.getByRole('button', { name: '重试职业造型' }).tap();
    await expect.poll(() => portrait.evaluate((canvas, before) => canvas.toDataURL() !== before, crest)).toBe(true);
    await expect(page.getByTestId('room-code')).toHaveText(code);
    await page.getByTestId('career-skills').tap();
    await expect(page.getByTestId('career-preview')).toHaveAttribute('data-career', 'time');
  });
});

test('wide career effects do not redirect taps to adjacent players at a full table', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/#careers');
  await expect(page.locator('.career-grid button')).toHaveCount(10);
  const cast = await page.locator('.career-grid button').evaluateAll(buttons => Object.fromEntries(
    buttons.map(b => [b.querySelector('span').textContent, b.querySelector('small b').textContent])));
  await page.locator('[data-action="career-friends"]').click();
  await page.getByTestId('fill-bots').click();
  await expect(page.getByTestId('player-count')).toHaveText('10/10');
  await page.getByTestId('start-hand').click();
  const figures = page.locator('.room-stage[data-room-status="ready"] .room-figure:has([data-actor])');
  await expect(figures).toHaveCount(9);
  const seats = await page.locator('.seat-tag').evaluateAll(tags => tags.map(tag =>
    [tag.querySelector('.career-tag').textContent, tag.querySelector('.tag-name').textContent]));
  for (const [role, name] of seats) expect(name).toContain(`[${cast[role]}]`);
  const misses = await figures.evaluateAll(nodes => nodes.filter(node => {
    const box = node.getBoundingClientRect();
    const hits = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height * 0.55);
    return hits.find(hit => hit.closest('.room-figure'))?.closest('.room-figure') !== node;
  }).map(node => node.dataset.seat));
  expect(misses).toEqual([]);
  await checkSkillCorner(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await checkSkillCorner(page);
});

test('friends lock different careers and spend only their own inspiration', async ({ browser }) => {
  const host = await browser.newPage();
  const guest = await browser.newPage({ viewport: { width: 844, height: 390 } });
  try {
    await host.goto('/');
    await expect(host.getByTestId('career-mode')).toContainText('10 职业');
    await host.getByTestId('career-mode').click();
    await expect(host.locator('[data-role]')).toHaveCount(10);
    await host.locator('[data-role="reader"]').click();
    await expect(host.locator('.role-sheet')).toContainText('看穿底牌');
    await host.locator('[data-role="twin"]').click();
    await host.locator('[data-action="career-friends"]').click();
    const code = await host.getByTestId('room-code').innerText();
    await guest.goto(`/?room=${code}`);
    await guest.getByTestId('career-skills').click();
    await guest.locator('[data-role="time"]').click();
    await guest.locator('[data-action="career-confirm"]').click();
    await expect(guest.getByTestId('career-skills')).toContainText('时间旅人');
    await expect(host.locator('.room-figure [data-career]')).toHaveCount(0);
    await expect(guest.locator('.room-figure [data-career]')).toHaveCount(0);
    await host.getByTestId('start-hand').click();
    await expect(host.locator('.career-tag')).toHaveText('时砚 · 时间旅人');
    await expect(host.locator('.room-figure [data-career="time"]')).toHaveAttribute('data-pose', 'idle');
    await expect(host.locator('.night-feed')).toBeHidden();
    await host.locator('[data-action="adjust-raise"]').click();
    await checkSkillCorner(host);
    await checkSkillCorner(guest);
    await host.getByTestId('career-skills').click();
    await host.locator('[data-power="0"]').click();
    await expect(host.locator('.token-actor[data-career="twin"]')).toHaveAttribute('data-pose', 'basic');
    await expect(guest.locator('.room-figure [data-career="twin"]')).toHaveAttribute('data-pose', 'basic');
    await expect(guest.locator('.cast-cut')).toContainText('推倒重来');
    await expect(guest.locator('.night-feed')).toBeVisible();
    await expect(guest.locator('.night-feed')).toContainText('推倒重来');
    await expect(host.getByTestId('career-skills')).toContainText('0/4');
    await expect(guest.getByTestId('career-skills')).toContainText('2/4');
    await host.reload();
    await expect(host.getByTestId('career-skills')).toContainText('0/4');
    await expect(host.locator('.token-actor[data-career="twin"]')).toHaveAttribute('data-pose', 'idle');
    await expect(host.locator('.cast-cut')).toHaveCount(0);
    await host.getByTestId('check-call').click();
    await guest.getByTestId('check-call').click();
    await expect(guest.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
    await guest.getByTestId('career-skills').click();
    await expect(guest.getByTestId('career-purse')).toContainText('240 / 240');
    await guest.locator('[data-power="0"]').click();
    await host.getByTestId('check-call').click();
    await expect(guest.getByTestId('raise')).toBeEnabled();
    await expect(guest.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
    await guest.getByTestId('raise').click();
    await host.getByTestId('check-call').click();
    await expect(host.locator('.room-stage')).toHaveAttribute('data-phase', 'turn');
    await expect(host.getByTestId('check-call')).toBeVisible();
  } finally {
    await host.close();
    await guest.close();
  }
});

test('a successful illusion pays a separate prize, not a bigger pot', async ({ page, context }) => {
  await page.goto('/');
  await page.getByTestId('career-mode').click();
  await page.locator('[data-role="mirror"]').click();
  await page.locator('[data-action="career-friends"]').click();
  const code = await page.getByTestId('room-code').innerText();
  const guest = await context.newPage();
  await guest.goto(`/?room=${code}`);
  await expect(page.getByTestId('player-count')).toHaveText('2/10');
  await page.getByTestId('start-hand').click();
  await page.getByTestId('check-call').click();
  await guest.getByTestId('check-call').click();
  await expect(guest.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
  await guest.getByTestId('check-call').click();
  await expect(page.getByTestId('career-skills')).toContainText('有招可用');
  await page.getByTestId('career-skills').click();
  await page.locator('[data-power="0"]').click();
  await expect(guest.getByTestId('career-question')).not.toContainText('道具牌');
  await expect(page.getByTestId('career-question').locator('.choice-actor')).toHaveAttribute('data-pose', 'basic');
  await page.locator('[data-answer="2"]').click();
  await page.getByTestId('raise').click();
  await guest.getByTestId('fold').click();
  await expect(page.getByTestId('career-prize')).toContainText('+120');
  await expect(page.getByTestId('hand-result')).toContainText('+40');
  await expect(page.locator('.token-actor')).toHaveAttribute('data-pose', 'win');
  await expect(page.locator('.room-figure canvas')).toHaveAttribute('data-pose', 'loss');
  await expect(guest.locator('.token-actor')).toHaveAttribute('data-pose', 'loss');
  await expect(guest.locator('.room-figure canvas')).toHaveAttribute('data-pose', 'win');
  await expect(guest.getByTestId('career-prize')).toHaveCount(0);
  await page.setViewportSize({ width: 568, height: 320 });
  await checkSkillCorner(page);
  await page.getByTestId('career-skills').click();
  await expect(page.getByTestId('career-purse')).toContainText('120 / 240');
});

test('preview choice survives rotation and a simultaneous decision', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('career-mode').click();
  await page.locator('#preview-event').selectOption('feast');
  await page.getByTestId('career-play').click();
  await expect(page.locator('.rotate-phone')).toBeVisible();
  await page.setViewportSize({ width: 667, height: 375 });
  await expect(page.getByTestId('career-question')).toContainText('背叛者的晚宴');
  await page.locator('[data-answer="1"]').click();
  await expect(page.locator('.room-stage')).toHaveAttribute('data-phase', 'preflop');
  await expect(page.getByTestId('career-skills')).toContainText('4/4');
  await expect(page.locator('.career-tag')).toHaveCount(4);
});
