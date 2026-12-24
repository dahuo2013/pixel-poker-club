import { test, expect } from '@playwright/test';

test('classic AI defaults to medium and keeps the chosen level for practice and friend rooms', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await expect(page.getByRole('radio', { name: '中等' })).toBeChecked();
  await page.getByRole('radio', { name: '困难' }).check();
  await page.reload();
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await expect(page.getByRole('radio', { name: '困难' })).toBeChecked();
  await page.getByTestId('practice').click();
  await expect(page.getByTestId('bot-level')).toHaveText('AI 困难');
  await page.reload();
  await expect(page.getByTestId('bot-level')).toHaveText('AI 困难');
  await page.locator('[data-action="leave-prompt"]').click();
  await page.locator('[data-action="leave"]').click();
  await page.getByRole('radio', { name: '简单' }).check();
  await page.getByTestId('create-room').click();
  await page.getByTestId('add-bot').click();
  await expect(page.getByTestId('player-count')).toHaveText('2/10');
  await expect(page.getByTestId('bot-level')).toHaveText('AI 简单');
});

test('the hooded ninth starter survives a profile save and reload with the compact atlas', async ({ page }) => {
  await page.route(/\/regulars\/reactions\.png/, route => route.abort());
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await page.getByTestId('wardrobe').click();
  await expect(page.getByRole('button', { name: '角色：小雨' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '角色：GTO' }).click();
  await page.getByTestId('save-avatar').click();
  await page.reload();
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await page.getByTestId('wardrobe').click();
  await expect(page.getByRole('button', { name: '角色：GTO' })).toHaveAttribute('aria-pressed', 'true');
  const hood = await page.locator('.editor-face').evaluate(c =>
    [...c.getContext('2d').getImageData(c.width / 2, c.height * .64, 1, 1).data]);
  expect(hood[3]).toBe(255);
  expect(Math.max(...hood.slice(0, 3))).toBeLessThan(25);
});

test('customizes an avatar and plays a real bot hand at a ten-seat table', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await expect(page.locator('#cafe-stage')).toHaveAttribute('data-status', 'ready');
  await page.screenshot({ path: testInfo.outputPath('01-home.png'), fullPage: true });
  await page.getByTestId('wardrobe').click();
  await page.locator('#player-name').fill('像素测试员');
  await expect(page.locator('.role-card')).toHaveCount(10);
  await page.locator('[data-tab="face"]').click();
  await page.locator('[data-option="eyes"][data-value="3"]').click();
  await page.locator('[data-tab="hair"]').click();
  await page.locator('[data-option="hairColor"][data-value="6"]').click();
  await page.locator('[data-action="store-look"][data-index="0"]').click();
  await page.screenshot({ path: testInfo.outputPath('02-avatar.png'), fullPage: true });
  await page.getByTestId('save-avatar').click();
  await expect(page.locator('#header-name')).toHaveText('像素测试员');
  await page.getByTestId('practice').click();
  await expect(page.getByTestId('player-count')).toHaveText('5/10');
  await page.getByTestId('fill-bots').click();
  await expect(page.getByTestId('player-count')).toHaveText('10/10');
  await expect(page.getByTestId('player-seat')).toHaveCount(10);
  await expect(page.getByTestId('my-cards').locator('.playing-card')).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('03-table.png'), fullPage: true });
  let actions = 0;
  while (!await page.getByTestId('hand-result').count()) {
    await expect.poll(async () => await page.getByTestId('hand-result').count()
      || (await page.getByTestId('check-call').isVisible() && await page.getByTestId('check-call').isEnabled()),
    { timeout: 15_000 }).toBeTruthy();
    if (await page.getByTestId('hand-result').count()) break;
    if (++actions > 25) throw new Error('The hand failed to finish.');
    const turn = await page.locator('.table-scene').getAttribute('data-turn-id');
    await page.getByTestId('check-call').click();
    await expect(page.locator('.table-scene')).not.toHaveAttribute('data-turn-id', turn);
  }
  await expect(page.getByTestId('hand-result')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('04-showdown.png'), fullPage: true });
  if (await page.locator('[data-action="rebuy"]').count()) await page.locator('[data-action="rebuy"]').click();
  await page.locator('[data-action="start"]').click();
  await expect(page.locator('.table-scene')).toHaveAttribute('data-hand', '2');
  await expect(page.locator('.hole-cards .playing-card')).toHaveCount(20);
  await page.getByTestId('wardrobe').click();
  await page.locator('[data-tab="face"]').click();
  await expect(page.locator('[data-option="eyes"][data-value="3"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-tab="role"]').click();
  await expect(page.locator('.role-card[data-value="0"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-action="close-modal"]').click();
  expect(errors).toEqual([]);
});

test('a local invite opens a second seat in the same browser and refresh retains that seat', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async value => { window.copied = value; } },
  }));
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await page.getByTestId('create-room').click();
  const code = await page.getByTestId('room-code').textContent();
  await page.getByTestId('copy-link').click();
  await expect(page.getByRole('dialog')).toContainText('局域网');
  await expect(page.getByRole('dialog')).toContainText(code);
  await expect(page.getByLabel('本机邀请链接')).toHaveValue(page.url());
  expect(await page.evaluate(() => window.copied)).toBeUndefined();
  const opened = page.context().waitForEvent('page');
  await page.getByRole('link', { name: '在新标签页加入' }).click();
  const guest = await opened;
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('player-count')).toHaveText('2/10');
  await expect(guest.getByTestId('player-count')).toHaveText('2/10');
  const guestId = await guest.locator('.room-seat.self').getAttribute('data-player-id');
  expect(guestId).not.toBe(await page.locator('.room-seat.self').getAttribute('data-player-id'));
  await page.getByTestId('start-hand').click();
  await expect(guest.getByTestId('my-cards').locator('.card-rank')).toHaveCount(2);
  const cards = await guest.getByTestId('my-cards').textContent();
  await guest.reload();
  await expect(guest.locator('.room-seat.self')).toHaveAttribute('data-player-id', guestId);
  await expect(guest.getByTestId('my-cards')).toHaveText(cards);
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await expect(page.getByTestId('player-count')).toHaveText('2/10');
  await page.getByTestId('fill-bots').click();
  await expect(page.getByTestId('player-count')).toHaveText('10/10');
  await page.getByTestId('copy-link').click();
  await expect(page.locator('#toast')).toContainText('坐满');
});

test('local hosts share a LAN link and can select it if clipboard access is denied', async ({ page, baseURL }) => {
  await page.routeWebSocket('**/*', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(raw);
      if (message.type === 'welcome') message.lanHosts = ['192.168.1.9'];
      socket.send(JSON.stringify(message));
    });
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async value => {
      if (window.copied) throw new DOMException('Denied', 'NotAllowedError');
      window.copied = value;
    } },
  }));
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  await page.getByTestId('create-room').click();
  const invite = new URL(baseURL);
  invite.hostname = '192.168.1.9';
  invite.searchParams.set('room', await page.getByTestId('room-code').textContent());
  await page.getByTestId('copy-link').click();
  expect(await page.evaluate(() => window.copied)).toBe(invite.href);
  await page.getByTestId('copy-link').click();
  await expect(page.getByLabel('邀请链接')).toHaveValue(invite.href);
});

test('an expired invitation returns to a working join form', async ({ page }) => {
  await page.goto('/?room=000000');
  await expect(page.locator('#toast')).toContainText('没有找到');
  await expect(page.getByTestId('join-room')).toBeVisible();
  await expect(page.getByTestId('career-mode')).toBeVisible();
  expect(new URL(page.url()).searchParams.has('room')).toBe(false);
});

test('two independent browser clients join, chat, play, and reconnect to the same seat', async ({ browser }, testInfo) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const host = await first.newPage();
    const friend = await second.newPage();
    await host.goto('/');
    await expect(host.locator('#connection')).toHaveClass(/online/);
    await host.getByTestId('create-room').click();
    const code = await host.getByTestId('room-code').textContent();
    await friend.goto(`/?room=${code}`);
    await expect(host.getByTestId('player-count')).toHaveText('2/10');
    await expect(friend.getByTestId('player-count')).toHaveText('2/10');
    await friend.locator('[data-action="toggle-social"]').click();
    await friend.locator('#chat-input').fill('朋友，我到啦！');
    await friend.locator('#chat-form button').click();
    await expect(host.locator('.chat-message')).toContainText('朋友，我到啦！');
    await host.getByTestId('start-hand').click();
    await expect(host.getByTestId('check-call')).toBeVisible();
    const hostCards = await host.getByTestId('my-cards').textContent();
    await host.getByTestId('check-call').click();
    await expect(friend.getByTestId('check-call')).toBeVisible();
    const friendCards = await friend.getByTestId('my-cards').textContent();
    await friend.reload();
    await expect(friend.getByTestId('player-count')).toHaveText('2/10');
    await expect(friend.getByTestId('check-call')).toBeVisible();
    await expect(friend.getByTestId('my-cards')).toHaveText(friendCards);
    await expect(host.getByTestId('my-cards')).toHaveText(hostCards);
    await friend.getByTestId('check-call').click();
    await expect(friend.getByTestId('board').locator('.playing-card:not(.placeholder)')).toHaveCount(3);
    await host.screenshot({ path: testInfo.outputPath('05-two-players.png'), fullPage: true });
    let turns = 0;
    while (!await host.getByTestId('hand-result').count()) {
      if (++turns > 10) throw new Error('Heads-up checkdown failed to finish.');
      const current = await friend.getByTestId('check-call').isVisible() ? friend : host;
      const turn = await current.locator('.table-scene').getAttribute('data-turn-id');
      await current.getByTestId('check-call').click();
      await expect(current.locator('.table-scene')).not.toHaveAttribute('data-turn-id', turn);
      await expect(host.locator('.table-scene')).toHaveAttribute('data-turn-id',
        await current.locator('.table-scene').getAttribute('data-turn-id'));
      await expect(friend.locator('.table-scene')).toHaveAttribute('data-turn-id',
        await current.locator('.table-scene').getAttribute('data-turn-id'));
    }
    await expect(host.getByTestId('hand-result')).toBeVisible();
    await expect(host.getByTestId('board').locator('.playing-card:not(.placeholder)')).toHaveCount(5);
  } finally {
    await first.close();
    await second.close();
  }
});

test('mobile layout stays within the viewport and avatar editing remains usable', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#connection')).toHaveClass(/online/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByTestId('wardrobe').click();
  await page.getByTestId('random-avatar').click();
  await page.getByTestId('save-avatar').click();
  await page.getByTestId('practice').click();
  await expect(page.locator('.rotate-phone')).toBeVisible();
  await expect(page.locator('.room-stage')).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId('player-count')).toHaveText('5/10');
  const code = await page.getByTestId('room-code').textContent();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.rotate-phone')).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId('room-code')).toHaveText(code);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('06-mobile.png'), fullPage: true });
});
