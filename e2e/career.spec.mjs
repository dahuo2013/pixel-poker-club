import { test, expect } from '@playwright/test';

async function checkSkillCorner(page) {
  const button = page.getByTestId('career-skills');
  await expect(button).toBeInViewport({ ratio: 1 });
  const layout = await button.evaluate(element => {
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

test('wide career effects do not redirect taps to adjacent players at a full table', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/#careers');
  await page.locator('[data-action="career-friends"]').click();
  await page.getByTestId('fill-bots').click();
  await expect(page.getByTestId('player-count')).toHaveText('10/10');
  await page.getByTestId('start-hand').click();
  const figures = page.locator('.room-stage[data-room-status="ready"] .room-figure:has([data-actor])');
  await expect(figures).toHaveCount(9);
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
    await expect(host.locator('.career-tag')).toHaveText('时间旅人');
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
