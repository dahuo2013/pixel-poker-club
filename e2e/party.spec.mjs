import { test, expect } from '@playwright/test';

test('friends see real and simulated effects but only the caster receives intel and blind calls reveal the price', async ({ browser }) => {
  const host = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const friend = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await host.goto('/');
    await host.getByTestId('party-mode').tap();
    await host.getByTestId('create-room').tap();
    await friend.goto(`/?room=${await host.getByTestId('room-code').textContent()}`);
    await expect(friend.getByTestId('skills')).toBeVisible();
    await host.getByTestId('start-hand').tap();
    await host.getByTestId('check-call').tap();
    await friend.getByTestId('check-call').click();
    await expect(friend.locator('.room-stage')).toHaveAttribute('data-phase', 'flop');
    await friend.getByTestId('skills').click();
    await friend.locator('[data-skill="detect"]').click();
    await friend.locator('#cast-skill button').click();
    await expect(host.locator('.skill-private .warning')).toHaveText('你被查牌了');
    await expect(host.locator('.skill-private')).not.toContainText('花色');
    await expect(friend.locator('.skill-private')).toContainText('花色');
    await friend.reload();
    await expect(friend.getByTestId('skills')).toContainText('1/3');
    await expect(friend.locator('.skill-private')).toContainText('花色');
    await friend.getByTestId('skills').click();
    await friend.locator('[data-skill="actor"]').click();
    await friend.locator('#cast-skill [value="seer"]').click();
    await expect(host.locator('.skill-feed')).toContainText('占卜师窥探了未来');
    await expect(friend.getByTestId('skills')).toContainText('0/3');
    await friend.getByTestId('check-call').click();
    await host.getByTestId('check-call').tap();
    await expect(friend.locator('.room-stage')).toHaveAttribute('data-phase', 'turn');
    await friend.getByTestId('check-call').click();
    await host.getByTestId('skills').tap();
    await host.locator('[data-skill="magic"]').tap();
    await host.locator('#cast-skill input').fill('37');
    await host.locator('#cast-skill button').tap();
    await expect(friend.getByTestId('check-call')).toContainText('盲跟');
    await expect(friend.locator('.pot-display')).toContainText('暗注前: 40');
    await expect(friend.locator('.room-props .wager')).toHaveCount(0);
    await friend.getByTestId('check-call').click();
    await expect(friend.locator('.skill-private')).toContainText('已跟 37');
    await expect(friend.locator('.pot-display')).toContainText('底池: 114');
    await expect(host.locator('.room-stage')).toHaveAttribute('data-phase', 'river');
  } finally {
    await host.close();
    await friend.close();
  }
});

test('landscape practice offers all roles, spends energy and keeps betting available', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/');
  await page.getByTestId('party-mode').click();
  await page.getByTestId('practice').click();
  await expect(page.getByTestId('check-call')).toBeVisible();
  await page.getByTestId('skills').click();
  await expect(page.locator('[data-skill]')).toHaveCount(12);
  await page.locator('[data-skill="swap"]').click();
  await page.locator('#cast-skill button').first().click();
  await expect(page.locator('.skill-private')).toContainText('换入');
  await expect(page.getByTestId('skills')).toContainText('0/3');
  await expect(page.getByTestId('check-call')).toBeEnabled();
});
