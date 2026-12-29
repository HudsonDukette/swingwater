/* Dev helper: render the itch screenshots (1280x720) with headless Chromium.
   Usage: node tools/screenshots.cjs
   Requires Playwright (npm install) and a browser (npx playwright install chromium). */
'use strict';
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'levels.js'));
require(path.join(ROOT, 'game.js'));
const SW = globalThis.Swingwater;
const LEVELS = globalThis.SWINGWATER_LEVELS;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const ALLOWED = new Set(['index.html', 'style.css', 'game.js', 'game-ui.js', 'game-render.js', 'levels.js']);

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = path.join(ROOT, p.replace(/^\/+/, ''));
      if (!file.startsWith(ROOT) || !ALLOWED.has(path.basename(file)) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const ADV = (page, dt) => page.evaluate((d) => { window.Swingwater.api.advance(d); }, dt);

async function act(page, a) {
  const TICK = SW.TICK;
  if (a === 'R' || a === 'L') {
    const pt = await page.evaluate((dir) => {
      const SWb = window.Swingwater, app = SWb.api.app();
      const p = app.level.pivots[app.st.pivot];
      return SWb.api.worldToScreen(p.x + dir * 170, Math.min(640, p.y + 190));
    }, a === 'R' ? 1 : -1);
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
  } else if (a === 'release') {
    await page.mouse.up();
  } else if (a === 'short' || a === 'long') {
    const key = a === 'short' ? 'ArrowUp' : 'ArrowDown';
    await page.keyboard.down(key);
    await ADV(page, TICK);
    await page.keyboard.up(key);
    return;
  }
  await ADV(page, TICK);
}

async function playPlan(page, plan, stopAt) {
  const n = Math.min(stopAt == null ? plan.length : stopAt, plan.length);
  for (let i = 0; i < n; i++) await act(page, plan[i]);
}

(async () => {
  const outDir = path.join(ROOT, 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  const { server, port } = await startServer();
  const URL = 'http://127.0.0.1:' + port + '/index.html';
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => { window.__SW_MANUAL__ = true; });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR', e.stack));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Swingwater && window.Swingwater.api.app());
  await page.waitForTimeout(400);

  // 1. Start screen
  await page.screenshot({ path: path.join(outDir, '01-start.png') });

  // 2. Levels grid with some progress
  await page.evaluate((levels) => {
    const stars = {}, best = {};
    const s = [3, 3, 2, 3, 1, 3, 2, 3, 3, 2, 3, 1];
    for (let i = 1; i <= 14; i++) { stars[i] = s[i - 1] || 2; best[i] = (i % 3) + 2; }
    localStorage.setItem('swingwater.save.v1', JSON.stringify({ unlocked: 15, stars, best, endlessBest: 4 }));
  }, null);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.Swingwater && window.Swingwater.api.app());
  await page.waitForTimeout(250);
  await page.click('#btn-levels');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '02-levels.png') });

  // 3. Level 1 mid-swing (right after the second push, near the bottom of the arc)
  await page.evaluate(() => {
    const b = { unlocked: 1, stars: {}, best: {}, endlessBest: 0 };
    return b;
  });
  await page.locator('.level-card[data-level="1"]').click();
  await page.waitForTimeout(200);
  const plan1 = SW.solve(LEVELS[0], { maxPushes: LEVELS[0].par, maxT: 14, beam: 340 });
  await playPlan(page, plan1.actions, 7);
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(outDir, '03-gameplay-swing.png') });
  await page.mouse.up().catch(() => {});

  // 4. Level 23 (Night Tide) mid-flight: gust, log, moving dock
  const lv23 = LEVELS[22];
  const plan23 = SW.solve(lv23, { maxPushes: lv23.par, maxT: 14, beam: 340 });
  await page.evaluate(() => { window.Swingwater.api.loadLevel(22, 'level'); });
  await page.waitForTimeout(150);
  const relTick = plan23.actions.indexOf('release');
  const stop = relTick >= 0 ? Math.min(plan23.actions.length - 1, relTick + 5) : plan23.actions.length - 2;
  await playPlan(page, plan23.actions, stop);
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(outDir, '04-gameplay-flight.png') });
  await page.mouse.up().catch(() => {});

  // 5. Result panel: level 1 cleared with 3 stars
  await page.evaluate(() => { localStorage.removeItem('swingwater.save.v1'); window.Swingwater.api.loadLevel(0, 'level'); });
  await page.waitForTimeout(200);
  await playPlan(page, plan1.actions, plan1.actions.length);
  await page.mouse.up().catch(() => {});
  await ADV(page, 1.3);
  await page.waitForTimeout(650);
  await page.screenshot({ path: path.join(outDir, '05-level-cleared.png') });

  await context.close();
  await browser.close();
  server.close();
  console.log('screenshots written to', outDir);
})().catch((e) => { console.error(e); process.exit(1); });
