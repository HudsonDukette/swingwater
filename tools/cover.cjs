/* Dev helper: renders cover.png (630x500) from tools/cover.html with headless Chromium.
   Usage: node tools/cover.cjs */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

(async () => {
  const root = path.join(__dirname, '..');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 630, height: 500 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR', e.message));
  await page.goto(pathToFileURL(path.join(__dirname, 'cover.html')).href, { waitUntil: 'load' });
  await page.waitForFunction(() => document.title === 'cover-ready', null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const out = path.join(root, 'cover.png');
  await page.screenshot({ path: out });
  console.log('cover written to', out);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
