import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';
import { CHARACTERS, DEFAULT_AVATAR } from '../public/shared.mjs';

const output = new URL('../art-previews/v18-wrist-stacks/', import.meta.url);
await mkdir(output, { recursive: true });
const app = createApp();
const { port } = await app.listen(0, '127.0.0.1');
const executablePath = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find(path => existsSync(path));
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { console.error(e); process.exitCode = 1; });
  let publish;
  await page.routeWebSocket('**/*', socket => {
    publish = (count, showdown = false) => {
      const players = [1, 6, 1, 3, 2, 7, 4, 5, 8, 3].slice(0, count).map((character, seat) => ({
        id: `p${seat}`, seat, name: seat === 0 ? '像素旅人' : seat === 9 ? '老海的徒弟' : CHARACTERS[character - 1].name,
        avatar: { ...DEFAULT_AVATAR, character }, chips: 1000 + 175 * seat, inHand: true,
        connected: true, isBot: seat !== 0, bet: [0, 0, 0, 250, 250][seat] || 0,
        cards: !seat ? [51, 50] : showdown && seat !== 1 ? [seat + 11, seat + 28] : [null, null],
        lastAction: seat && { type: ['call', 'fold', 'check', 'raise'][seat % 4], amount: seat === 3 ? 250 : 0 },
        folded: seat === 1,
      }));
      socket.send(JSON.stringify({
        type: 'state', serverTime: Date.now(), playerId: 'p0', actionDeadline: Date.now() + 20000,
        room: { hostId: 'p0', code: 'TAVERN', practice: true, actionMs: 20000, messages: [] },
        table: {
          players, phase: showdown ? 'showdown' : 'river', handNo: 3, turnId: 1, dealerSeat: 3, toAct: showdown ? null : 'p0',
          result: showdown ? { winners: [{ id: 'p0', name: players[0].name, amount: 3700, handName: '同花' }], pots: [{}] } : null,
          board: showdown ? [46, 49, 47, 8, 28] : [25, 10, 47, 8, 28], pot: 3700, currentBet: 250, smallBlind: 10, bigBlind: 20,
          myHandName: showdown ? '同花' : '一对', log: [],
          legal: showdown ? null : { canCheck: false, callAmount: 250, canRaise: true, minRaiseTo: 500, maxRaiseTo: 1000 },
        },
      }));
    };
    socket.onMessage(() => publish(5));
  });
  await page.goto(`http://127.0.0.1:${port}`);
  for (const [width, height, count] of [[1280,720,5],[1440,900,5],[1280,720,10],[844,390,5],[844,390,10]]) {
    await page.setViewportSize({ width, height });
    await page.waitForSelector('.room-stage');
    publish(count);
    await page.waitForFunction(n => document.querySelectorAll('.seat-tag').length === n - 1, count);
    await page.waitForSelector('.room-stage[data-room-status="ready"]');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: fileURLToPath(new URL(`table-${count}-${width}.png`, output)), fullPage: true });
  }
  await page.setViewportSize({ width: 667, height: 375 });
  publish(10, true);
  await page.waitForSelector('[data-testid="hand-result"]');
  await page.screenshot({ path: fileURLToPath(new URL('showdown-667.png', output)) });
} finally {
  await browser.close();
  await app.close();
}
