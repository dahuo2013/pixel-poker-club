import { test, expect } from '@playwright/test';

test('friends lock different careers and spend only their own inspiration', async ({ browser }) => {
  const host = await browser.newPage();
  const guest = await browser.newPage({ viewport: { width: 844, height: 390 } });
  try {
    await host.goto('/');
    await host.getByTestId('career-mode').click();
    await expect(host.locator('[data-role]')).toHaveCount(12);
    await host.locator('[data-role="twin"]').click();
    await host.locator('[data-action="career-friends"]').click();
    const code = await host.getByTestId('room-code').innerText();
    await guest.goto(`/?room=${code}`);
    await guest.getByTestId('career-skills').click();
    await guest.locator('[data-role="time"]').click();
    await guest.locator('[data-action="career-confirm"]').click();
    await expect(guest.getByTestId('career-skills')).toContainText('时间旅人');
    await host.getByTestId('start-hand').click();
    await expect(host.locator('.career-tag')).toHaveText('时间旅人');
    await host.getByTestId('career-skills').click();
    await host.locator('[data-power="0"]').click();
    await expect(host.getByTestId('career-skills')).toContainText('0/4');
    await expect(guest.getByTestId('career-skills')).toContainText('2/4');
    await host.reload();
    await expect(host.getByTestId('career-skills')).toContainText('0/4');
    await host.getByTestId('check-call').click();
    await guest.getByTestId('check-call').click();
    await expect(guest.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
    await guest.getByTestId('career-skills').click();
    await guest.locator('[data-power="0"]').click();
    await host.getByTestId('check-call').click();
    await expect(guest.getByTestId('check-call')).toBeVisible();
    await expect(guest.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
  } finally {
    await host.close();
    await guest.close();
  }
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
