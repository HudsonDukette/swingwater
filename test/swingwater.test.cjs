/* Swingwater headless test (Playwright + Node).
 *
 *   node test/swingwater.test.cjs        (or: npm test)
 *
 * What it checks:
 *   - the page loads with zero console errors and zero uncaught page errors
 *   - start screen, mute persistence (localStorage), Play, Levels grid, pause on blur
 *   - real mouse / keyboard input on level 1: push, hold auto-push, release, miss, restart, rope length
 *   - a solver plan replayed with real mouse + keyboard events lands level 1 and saves stars + best pushes
 *   - all 25 levels load in the browser without error
 *   - the solver proves all 25 levels can be cleared within their push par
 *   - endless mode unlocks after level 25 and starts
 *   - phone landscape and portrait layouts work with on-screen rope buttons
 */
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

// ---------------------------------------------------------------------------
// Tiny result tracker
// ---------------------------------------------------------------------------

const results = { pass: 0, fail: 0, failures: [] };
function check(cond, name, detail) {
  if (cond) {
    results.pass++;
    console.log('  PASS  ' + name);
  } else {
    results.fail++;
    results.failures.push(name + (detail ? '  [' + detail + ']' : ''));
    console.log('  FAIL  ' + name + (detail ? '  [' + detail + ']' : ''));
  }
  return !!cond;
}
function section(title) {
  console.log('\n== ' + title + ' ==');
}

// ---------------------------------------------------------------------------
// Static file server (offline: localhost only, no external requests)
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.md': 'text/plain; charset=utf-8'
};
const ALLOWED = new Set(['index.html', 'style.css', 'game.js', 'game-ui.js', 'game-render.js', 'levels.js']);

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = path.join(ROOT, p.replace(/^\/+/, ''));
      if (!file.startsWith(ROOT) || !ALLOWED.has(path.basename(file)) || !fs.existsSync(file)) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function solverPlan(level, opts) {
  const r = SW.solve(level, Object.assign({ maxPushes: level.par, maxT: 14, beam: 340 }, opts || {}));
  return r;
}

function stateOf(page) {
  return page.evaluate(() => {
    const SW = window.Swingwater;
    const app = SW.api.app();
    const st = app.st;
    return {
      screen: app.screen, mode: app.mode, paused: app.paused,
      levelId: app.level && app.level.id, levelName: app.level && app.level.name,
      state: st && st.state, t: st && st.t, x: st && st.x, y: st && st.y, theta: st && st.theta,
      omega: st && st.omega, L: st && st.L, lanterns: st && st.lanterns, pushes: st && st.pushes,
      holding: st && st.holding, pivot: st && st.pivot, vx: st && st.vx, vy: st && st.vy,
      overlay: app.overlay, resultKind: app.result && app.result.kind,
      camX: app.camX, viewW: app.view.viewW, viewH: app.view.viewH, scale: app.view.s,
      endlessScore: app.endless.score
    };
  });
}

// Run one solver plan inside the page with the browser copy of the engine
// (no rendering, no input). Used for bulk verification of every level.
function replayPlanInPage(page, levelIndex, plan) {
  return page.evaluate(({ levelIndex, plan }) => {
    const SW = window.Swingwater;
    const lv = window.SWINGWATER_LEVELS[levelIndex];
    const st = SW.createState(lv);
    st.events.length = 0;
    for (let i = 0; i < plan.length; i++) {
      const a = plan[i];
      st.ropeDir = 0;
      if (a === 'R') SW.pressDown(st, 1);
      else if (a === 'L') SW.pressDown(st, -1);
      else if (a === 'release') SW.letGo(st);
      else if (a === 'short') SW.setRopeDir(st, -1);
      else if (a === 'long') SW.setRopeDir(st, 1);
      SW.step(st, SW.TICK);
      st.ropeDir = 0;
      if (st.state === 'won' || st.state === 'lost' || st.state === 'dead') break;
    }
    return { state: st.state, pushes: st.pushes, t: st.t, pivot: st.pivot, lanterns: st.lanterns };
  }, { levelIndex, plan });
}

// Replay a solver plan with real mouse and keyboard events in manual-step mode.
async function replayWithInput(page, plan) {
  const TICK = SW.TICK;
  for (let i = 0; i < plan.length; i++) {
    const a = plan[i];
    if (a === 'R' || a === 'L') {
      const pt = await page.evaluate((dir) => {
        const SW = window.Swingwater;
        const app = SW.api.app();
        const p = app.level.pivots[app.st.pivot];
        return SW.api.worldToScreen(p.x + dir * 170, Math.min(640, p.y + 190));
      }, a === 'R' ? 1 : -1);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
    } else if (a === 'release') {
      await page.mouse.up();
    } else if (a === 'short' || a === 'long') {
      const key = a === 'short' ? 'ArrowUp' : 'ArrowDown';
      await page.keyboard.down(key);
      await page.evaluate((dt) => { window.Swingwater.api.advance(dt); }, TICK);
      await page.keyboard.up(key);
      continue;
    }
    await page.evaluate((dt) => { window.Swingwater.api.advance(dt); }, TICK);
  }
  // let the button go if the plan ended while holding, then let the result panel appear
  await page.mouse.up().catch(() => {});
  await page.evaluate(() => { window.Swingwater.api.advance(1.2); });
}

function attachErrorCollector(page, bag) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bag.push('console.error: ' + msg.text());
  });
  page.on('pageerror', (err) => bag.push('pageerror: ' + (err && err.message ? err.message : String(err))));
  page.on('requestfailed', (req) => {
    if (!/favicon/.test(req.url())) bag.push('requestfailed: ' + req.url());
  });
}

async function waitReady(page) {
  await page.waitForFunction(() => window.Swingwater && document.getElementById('game') && window.Swingwater.api.app(), null, { timeout: 10000 });
  await page.waitForTimeout(120);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

(async () => {
  const started = Date.now();
  const { server, port } = await startServer();
  const URL = 'http://127.0.0.1:' + port + '/index.html';
  const errors = [];
  let browser;

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(() => { window.__SW_MANUAL__ = true; });
    const page = await context.newPage();
    attachErrorCollector(page, errors);
    await page.goto(URL, { waitUntil: 'load' });
    await waitReady(page);

    // -----------------------------------------------------------------------
    section('Load and start screen');
    // -----------------------------------------------------------------------
    check(errors.length === 0, 'load: zero console/page errors', errors.join(' | '));
    check(await page.title() === 'Swingwater', 'page title is Swingwater');
    check(await page.locator('#screen-start .title').innerText() === 'Swingwater', 'start screen title is Swingwater');
    check(await page.locator('#btn-play').isVisible(), 'Play button is visible');
    check(await page.locator('#btn-levels').isVisible(), 'Levels button is visible');
    check(await page.locator('#btn-mute').isVisible(), 'Mute button is visible on the start screen');
    let s = await stateOf(page);
    check(s.screen === 'start', 'game starts on the start screen');
    check(LEVELS.length === 25, 'levels.js defines 25 levels', 'got ' + LEVELS.length);
    check(LEVELS.every((l, i) => l.id === i + 1 && l.name && l.pivots && l.target && l.par >= 1), 'all 25 levels have id, name, pivot, target and par');
    check(LEVELS.filter((l) => l.pivots.length === 2).length >= 3, 'several levels have two pivots in a row');
    check(LEVELS.some((l) => l.target.range > 0), 'at least one level has a moving target');
    check(LEVELS.some((l) => l.obstacles.some((o) => o.type === 'spire')) &&
      LEVELS.some((l) => l.obstacles.some((o) => o.type === 'log')) &&
      LEVELS.some((l) => l.obstacles.some((o) => o.type === 'gust')), 'levels include spires, logs and gusts');
    check(SW.starsFor(1) === 3 && SW.starsFor(2) === 2 && SW.starsFor(3) === 1, 'star rule: 3 first try, 2 for two lanterns, 1 for three');

    // Files check: the game folder holds no external links or image files.
    const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const jsSrc = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
    const lvSrc = fs.readFileSync(path.join(ROOT, 'levels.js'), 'utf8');
    const allSrc = htmlSrc + cssSrc + jsSrc + lvSrc;
    check(!/https?:\/\//.test(allSrc), 'no http(s) links in the game files (runs offline)');
    check(!/<img|new Image|\.png|\.jpg|\.svg|\.webp|\.woff|@font-face|fonts\.google/i.test(allSrc), 'no image files or web fonts referenced');
    check(!/\byellow\b|#ffd|#fdd|#ff0|gold/i.test(cssSrc), 'no yellow colours in the UI stylesheet');

    // -----------------------------------------------------------------------
    section('Mute and localStorage');
    // -----------------------------------------------------------------------
    await page.click('#btn-mute');
    await page.waitForTimeout(60);
    let mutedLS = await page.evaluate(() => localStorage.getItem('swingwater.muted'));
    let mutedNow = await page.evaluate(() => window.Swingwater.api.app() && document.getElementById('btn-mute').textContent);
    check(mutedLS === '1', 'mute button saves muted state to localStorage', 'got ' + mutedLS);
    check(/off/i.test(mutedNow), 'mute button label changes when muted', mutedNow);
    await page.reload({ waitUntil: 'load' });
    await waitReady(page);
    mutedLS = await page.evaluate(() => localStorage.getItem('swingwater.muted'));
    mutedNow = await page.locator('#btn-mute').innerText();
    check(mutedLS === '1' && /off/i.test(mutedNow), 'muted state survives a reload', mutedNow);
    await page.click('#btn-mute');
    await page.waitForTimeout(60);
    check(await page.evaluate(() => localStorage.getItem('swingwater.muted')) === '0', 'unmute saves state to localStorage');

    // -----------------------------------------------------------------------
    section('Level 1 with real mouse and keyboard input');
    // -----------------------------------------------------------------------
    await page.click('#btn-play');
    await page.waitForTimeout(120);
    s = await stateOf(page);
    check(s.screen === 'play' && s.mode === 'level' && s.levelId === 1, 'Play starts level 1');
    check(s.state === 'swing' && s.lanterns === 3 && s.pushes === 0, 'level 1 starts attached with 3 lanterns and 0 pushes');
    check(await page.locator('#hud').isVisible(), 'HUD is visible in play');
    check((await page.locator('#hud-lamps .lamp.on').count()) === 3, 'HUD shows 3 lanterns');
    check(/Par 2/.test(await page.locator('#hud-pushes').innerText()), 'HUD shows pushes and par', await page.locator('#hud-pushes').innerText());

    // Push on the right side with the mouse and hold.
    const st0 = s;
    let pt = await page.evaluate(() => window.Swingwater.api.worldToScreen(250 + 170, 170 + 190));
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    s = await stateOf(page);
    check(s.pushes === 1 && s.holding === 1, 'mouse down on the right side adds a push', 'pushes ' + s.pushes + ' holding ' + s.holding);
    await page.evaluate(() => window.Swingwater.api.advance(0.5));
    s = await stateOf(page);
    check(s.state === 'swing' && s.theta > st0.theta + 0.15, 'lantern moves right while swinging after a push', 'theta ' + st0.theta.toFixed(2) + ' -> ' + s.theta.toFixed(2));
    check(Math.hypot(s.x - st0.x, s.y - st0.y) > 25, 'lantern position changes on screen coordinates', 'moved ' + Math.hypot(s.x - st0.x, s.y - st0.y).toFixed(1));
    check(s.pushes >= 2, 'holding the button pushes again after a moment', 'pushes ' + s.pushes);
    const thetaBeforeRelease = s.theta;
    await page.mouse.up();
    s = await stateOf(page);
    check(s.state === 'fly' && s.holding === 0, 'releasing the mouse lets go of the rope', 'state ' + s.state);
    check(Math.hypot(s.vx, s.vy) > 50, 'release gives the lantern flight speed', 'speed ' + Math.hypot(s.vx, s.vy).toFixed(0));
    const fly0 = { x: s.x, y: s.y };
    await page.evaluate(() => window.Swingwater.api.advance(0.15));
    const sFly = await stateOf(page);
    check(Math.hypot(sFly.x - fly0.x, sFly.y - fly0.y) > 8, 'lantern keeps moving in flight', 'moved ' + Math.hypot(sFly.x - fly0.x, sFly.y - fly0.y).toFixed(1));
    check(sFly.state === 'fly' || sFly.state === 'won' || sFly.state === 'lost' || sFly.state === 'dead', 'flight resolves to fly, win or miss');

    // Wrong side tap is weaker than the correct side (engine check with identical starting motion).
    const weakCheck = await page.evaluate(() => {
      const SW = window.Swingwater;
      const lv = window.SWINGWATER_LEVELS[0];
      const a = SW.createState(lv);
      SW.pressDown(a, 1); SW.step(a, 0.01);
      a.holding = 0; const w0 = a.omega;
      SW.pressDown(a, -1); // wrong side: lantern is moving right, push goes left
      const wrongGain = Math.abs(a.omega - w0);
      const b = SW.createState(lv);
      SW.pressDown(b, 1); SW.step(b, 0.01);
      b.holding = 0; const w1 = b.omega;
      SW.pressDown(b, 1); // correct side
      const rightGain = Math.abs(b.omega - w1);
      return { w0, wrongGain, w1, rightGain };
    });
    check(weakCheck.wrongGain > 0 && weakCheck.wrongGain < weakCheck.rightGain * 0.6,
      'a tap on the wrong side gives a weaker push', JSON.stringify(weakCheck));

    // Keyboard: R restart, space push and release, arrows change rope length.
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(60);
    s = await stateOf(page);
    check(s.state === 'swing' && s.pushes === 0 && s.lanterns === 3 && Math.abs(s.t) < 0.2, 'R restarts the level', 't ' + s.t);
    await page.keyboard.down('Space');
    s = await stateOf(page);
    check(s.pushes === 1 && s.holding === 1, 'Space pushes', 'pushes ' + s.pushes);
    await page.evaluate(() => window.Swingwater.api.advance(0.25));
    s = await stateOf(page);
    check(s.pushes >= 2 && s.omega > 0, 'holding Space pumps the swing', 'pushes ' + s.pushes + ' omega ' + s.omega.toFixed(2));
    await page.keyboard.up('Space');
    s = await stateOf(page);
    check(s.state === 'fly' && s.holding === 0, 'releasing Space lets go of the rope', 'state ' + s.state);

    await page.keyboard.press('KeyR');
    await page.waitForTimeout(50);
    const L0 = (await stateOf(page)).L;
    await page.keyboard.down('ArrowUp');
    await page.evaluate(() => window.Swingwater.api.advance(0.3));
    await page.keyboard.up('ArrowUp');
    const L1 = (await stateOf(page)).L;
    check(L1 < L0 - 40, 'Up arrow shortens the rope', 'L ' + L0 + ' -> ' + L1.toFixed(1));
    await page.keyboard.down('ArrowDown');
    await page.evaluate(() => window.Swingwater.api.advance(0.3));
    await page.keyboard.up('ArrowDown');
    const L2 = (await stateOf(page)).L;
    check(L2 > L1 + 40, 'Down arrow lengthens the rope', 'L ' + L1.toFixed(1) + ' -> ' + L2.toFixed(1));

    // Miss: tiny push then let go at once -> lantern drops into the water, one lantern is lost.
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(50);
    pt = await page.evaluate(() => window.Swingwater.api.worldToScreen(250 + 170, 170 + 190));
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.evaluate(() => window.Swingwater.api.advance(3.2));
    s = await stateOf(page);
    check(s.lanterns === 2 && s.state === 'swing' && s.pushes === 0, 'a miss in the water uses one lantern and respawns the rope', 'lanterns ' + s.lanterns + ' state ' + s.state);
    const saveAfterMiss = await page.evaluate(() => localStorage.getItem('swingwater.save.v1'));
    check(saveAfterMiss === null, 'a miss does not save stars or progress', String(saveAfterMiss));

    // -----------------------------------------------------------------------
    section('Solver plan for level 1 replayed with real input');
    // -----------------------------------------------------------------------
    const plan1 = solverPlan(LEVELS[0]);
    check(plan1.cleared && plan1.pushes <= LEVELS[0].par, 'solver finds a clear for level 1 within par', 'pushes ' + plan1.pushes);
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(60);
    await replayWithInput(page, plan1.actions);
    s = await stateOf(page);
    check(s.state === 'won', 'level 1 plan lands the lantern on the dock', 'state ' + s.state + ' at ' + s.x.toFixed(0) + ',' + s.y.toFixed(0));
    check(s.pushes === plan1.pushes, 'push count matches the plan', s.pushes + ' vs ' + plan1.pushes);
    check(s.overlay === 'result' && await page.locator('.result-panel').isVisible(), 'result panel opens after landing');
    check((await page.locator('.result-panel .big-star.on').count()) === 3, 'first-try clear shows 3 stars');
    check(/pushes/i.test(await page.locator('.result-panel').innerText()) && /\bpar\b/i.test(await page.locator('.result-panel').innerText()), 'result panel shows pushes and par');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('swingwater.save.v1') || 'null'));
    check(!!saved && saved.stars['1'] === 3, 'localStorage saves 3 stars for level 1', JSON.stringify(saved && saved.stars));
    check(!!saved && saved.best['1'] === plan1.pushes, 'localStorage saves best push count for level 1', JSON.stringify(saved && saved.best));
    check(!!saved && saved.unlocked >= 2, 'localStorage unlocks level 2', saved && saved.unlocked);
    const errorsAfterWin = errors.length;

    // -----------------------------------------------------------------------
    section('Levels grid, reload persistence, pause on blur');
    // -----------------------------------------------------------------------
    await page.reload({ waitUntil: 'load' });
    await waitReady(page);
    s = await stateOf(page);
    check(/Level 2/.test(await page.locator('#btn-play').innerText()), 'Play button offers the next level after reload', await page.locator('#btn-play').innerText());
    const save2 = await page.evaluate(() => JSON.parse(localStorage.getItem('swingwater.save.v1')));
    check(save2.stars['1'] === 3 && save2.best['1'] === plan1.pushes, 'stars and best pushes survive a reload');
    await page.click('#btn-levels');
    await page.waitForTimeout(100);
    check(await page.locator('#screen-levels').isVisible(), 'Levels button opens the levels grid');
    check((await page.locator('.level-card').count()) === 25, 'levels grid shows 25 level cards');
    check((await page.locator('.level-card[data-level="1"] .star.on').count()) === 3, 'level 1 card shows 3 stars');
    check(!(await page.locator('.level-card[data-level="2"]').isDisabled()), 'level 2 card is unlocked');
    check(await page.locator('.level-card[data-level="3"]').isDisabled(), 'level 3 card is locked');
    check(await page.locator('#endless-card').isDisabled(), 'endless card is locked before level 25');
    check(/Best 2 push/.test(await page.locator('.level-card[data-level="1"] .lc-best').innerText()), 'level 1 card shows best pushes', await page.locator('.level-card[data-level="1"] .lc-best').innerText());
    await page.click('.level-card[data-level="1"]');
    await page.waitForTimeout(100);
    s = await stateOf(page);
    check(s.screen === 'play' && s.levelId === 1, 'clicking a level card starts that level');

    await page.click('#hud-pause');
    await page.waitForTimeout(80);
    s = await stateOf(page);
    check(s.paused && s.overlay === 'pause', 'pause button opens the pause panel');
    const tPaused = s.t;
    await page.evaluate(() => window.Swingwater.api.advance(0.5));
    s = await stateOf(page);
    check(Math.abs(s.t - tPaused) < 1e-6, 'the game does not advance while paused', 't ' + tPaused + ' -> ' + s.t);
    await page.click('.pause-panel button[data-act="resume"]');
    await page.evaluate(() => window.Swingwater.api.advance(0.25));
    s = await stateOf(page);
    check(!s.paused && s.t > tPaused + 0.2, 'Resume continues play');

    // Tab loses focus -> pause.
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
    await page.waitForTimeout(80);
    s = await stateOf(page);
    check(s.paused && s.overlay === 'pause' && /lost focus/i.test(await page.locator('.pause-panel').innerText()), 'losing focus pauses the game');
    await page.click('.pause-panel button[data-act="resume"]');
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(50);

    // -----------------------------------------------------------------------
    section('All 25 levels in the browser');
    // -----------------------------------------------------------------------
    const errBefore = errors.length;
    let levelsLoaded = 0;
    const badLoads = [];
    for (let i = 0; i < 25; i++) {
      const ok = await page.evaluate((idx) => {
        const SW = window.Swingwater;
        SW.api.loadLevel(idx, 'level');
        SW.api.advance(0.6);
        const app = SW.api.app();
        return app.screen === 'play' && app.level && app.level.id === idx + 1 && app.st && (app.st.state === 'swing');
      }, i);
      if (ok) levelsLoaded++; else badLoads.push(i + 1);
    }
    check(levelsLoaded === 25, 'all 25 levels load and swing in the page', 'loaded ' + levelsLoaded + ' bad ' + badLoads.join(','));
    check(errors.length === errBefore, 'no console or page errors while loading all 25 levels', errors.slice(errBefore).join(' | '));

    // Replay every solver plan with the page's own engine copy (no rendering).
    const plans = [];
    let clearedInPage = 0;
    const failedReplay = [];
    for (let i = 0; i < 25; i++) {
      const plan = solverPlan(LEVELS[i]);
      plans.push(plan);
      const r = await replayPlanInPage(page, i, plan.actions);
      if (r.state === 'won' && r.pushes === plan.pushes) clearedInPage++; else failedReplay.push(LEVELS[i].id + ':' + r.state);
    }
    check(clearedInPage === 25, 'browser engine lands the lantern on all 25 docks with the solver plans', 'cleared ' + clearedInPage + ' failed ' + failedReplay.join(','));
    check(errors.length === errBefore, 'no console or page errors while replaying all 25 plans', errors.slice(errBefore).join(' | '));

    // -----------------------------------------------------------------------
    section('Endless mode');
    // -----------------------------------------------------------------------
    await page.evaluate(() => {
      const stars = {}, best = {};
      for (let i = 1; i <= 25; i++) { stars[i] = 3; best[i] = 2; }
      localStorage.setItem('swingwater.save.v1', JSON.stringify({ unlocked: 25, stars, best, endlessBest: 0 }));
      localStorage.setItem('swingwater.muted', '1');
    });
    await page.reload({ waitUntil: 'load' });
    await waitReady(page);
    await page.click('#btn-levels');
    await page.waitForTimeout(100);
    check(!(await page.locator('#endless-card').isDisabled()), 'endless card unlocks after level 25 is cleared');
    await page.click('#endless-card');
    await page.waitForTimeout(120);
    s = await stateOf(page);
    check(s.screen === 'play' && s.mode === 'endless' && s.levelId === 'endless', 'endless mode starts after level 25', JSON.stringify({ mode: s.mode, id: s.levelId }));
    check(/endless/i.test(await page.locator('#hud-level').innerText()), 'HUD shows endless mode', await page.locator('#hud-level').innerText());
    // Clear the endless level with its template plan.
    const tplIndex = await page.evaluate(() => window.Swingwater.api.app().level.baseId - 1);
    const endPlan = plans[tplIndex];
    await replayWithInput(page, endPlan.actions);
    s = await stateOf(page);
    check(s.state === 'won' && s.endlessScore === 1, 'endless level can be cleared and raises the score', 'state ' + s.state + ' score ' + s.endlessScore);
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('swingwater.save.v1')).endlessBest) === 1, 'endless best score is saved');
    check(await page.locator('.result-panel button[data-act="nextDrift"]').isVisible(), 'endless result offers the next drift');
    await page.click('.result-panel button[data-act="nextDrift"]');
    await page.waitForTimeout(100);
    s = await stateOf(page);
    check(s.screen === 'play' && s.mode === 'endless' && s.state === 'swing' && /Endless Drift 1/.test(await page.locator('#hud-name').innerText()), 'Next drift starts the next endless level', await page.locator('#hud-name').innerText());

    // -----------------------------------------------------------------------
    section('Phone landscape and portrait');
    // -----------------------------------------------------------------------
    for (const vp of [{ name: 'landscape', width: 844, height: 390 }, { name: 'portrait', width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await ctx.addInitScript(() => { window.__SW_MANUAL__ = true; });
      const mp = await ctx.newPage();
      const mobErrors = [];
      attachErrorCollector(mp, mobErrors);
      await mp.goto(URL, { waitUntil: 'load' });
      await waitReady(mp);
      check(await mp.locator('#screen-start .title').isVisible(), vp.name + ': start screen fits and shows the title');
      check(await mp.locator('#btn-play').isVisible(), vp.name + ': Play button is visible');
      await mp.locator('#btn-play').tap();
      await mp.waitForTimeout(150);
      let ms = await stateOf(mp);
      check(ms.screen === 'play' && ms.levelId === 1, vp.name + ': Play starts level 1');
      const inView = await mp.evaluate(() => {
        const v = window.Swingwater.api.app().view;
        return v.w === window.innerWidth && v.h === window.innerHeight && v.s > 0.2 && v.viewW >= 700;
      });
      check(inView, vp.name + ': canvas fits the screen, world view is at least 700 wide', JSON.stringify(ms.viewW && { viewW: ms.viewW.toFixed(0), scale: ms.scale.toFixed(2) }));
      check(await mp.locator('#btn-shorten').isVisible() && await mp.locator('#btn-lengthen').isVisible(), vp.name + ': on-screen rope buttons are visible');
      // on-screen rope button shortens the rope
      const Lb = (await stateOf(mp)).L;
      const box = await mp.locator('#btn-shorten').boundingBox();
      await mp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await mp.mouse.down();
      await mp.evaluate(() => window.Swingwater.api.advance(0.3));
      await mp.mouse.up();
      const La = (await stateOf(mp)).L;
      check(La < Lb - 30, vp.name + ': on-screen Shorten button shortens the rope', Lb.toFixed(0) + ' -> ' + La.toFixed(0));
      const box2 = await mp.locator('#btn-lengthen').boundingBox();
      await mp.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
      await mp.mouse.down();
      await mp.evaluate(() => window.Swingwater.api.advance(0.3));
      await mp.mouse.up();
      const Lc = (await stateOf(mp)).L;
      check(Lc > La + 30, vp.name + ': on-screen Lengthen button lengthens the rope', La.toFixed(0) + ' -> ' + Lc.toFixed(0));
      check(errors.length === errorsAfterWin, 'desktop: still zero console/page errors', errors.slice(errorsAfterWin).join(' | '));
      // tap on the right side to push and release with a tap
      const tpt = await mp.evaluate(() => window.Swingwater.api.worldToScreen(250 + 170, 170 + 190));
      await mp.touchscreen.tap(tpt.x, tpt.y);
      ms = await stateOf(mp);
      check(ms.pushes >= 1 && (ms.state === 'fly' || ms.state === 'won'), vp.name + ': a tap pushes and lets go', 'pushes ' + ms.pushes + ' state ' + ms.state);
      await mp.evaluate(() => window.Swingwater.api.advance(1.5));
      const afterTap = await stateOf(mp);
      check(['swing', 'fly', 'dead', 'lost', 'won'].includes(afterTap.state), vp.name + ': the simulation keeps running after a tap');
      check(mobErrors.length === 0, vp.name + ': zero console/page errors on mobile', mobErrors.join(' | '));
      if (fs.existsSync(path.join(ROOT, 'screenshots'))) {
        fs.mkdirSync(path.join(ROOT, 'screenshots', 'mobile'), { recursive: true });
        await mp.screenshot({ path: path.join(ROOT, 'screenshots', 'mobile', 'mobile-' + vp.name + '.png') });
      }
      await ctx.close();
    }

    // -----------------------------------------------------------------------
    section('Solver: every level clearable within par');
    // -----------------------------------------------------------------------
    let proven = 0;
    const solveT0 = Date.now();
    for (const lv of LEVELS) {
      const r = solverPlan(lv);
      const ok = r.cleared && r.pushes <= lv.par;
      if (ok) proven++;
      check(ok, 'level ' + String(lv.id).padStart(2) + ' ' + lv.name + ': clearable in ' + r.pushes + ' pushes (par ' + lv.par + ')' +
        (lv.pivots.length > 1 ? ', both pivots used' : ''), 'cleared=' + r.cleared + ' pushes=' + r.pushes);
      if (lv.pivots.length > 1) {
        check(r.pivotsUsed === 2, 'level ' + lv.id + ' uses the second pivot rope');
      }
    }
    console.log('  solver time: ' + (Date.now() - solveT0) + ' ms, proven clearable: ' + proven + ' / 25');

    // -----------------------------------------------------------------------
    section('Error budget');
    // -----------------------------------------------------------------------
    check(errors.length === 0, 'total console/page errors across the whole desktop run: 0', errors.join(' | '));

    await context.close();
    await browser.close();
    server.close();

    const secs = ((Date.now() - started) / 1000).toFixed(1);
    console.log('\n==================================================');
    console.log(' Swingwater test results');
    console.log(' checks passed : ' + results.pass);
    console.log(' checks failed : ' + results.fail);
    console.log(' console errors: ' + errors.length);
    console.log(' levels proven clearable (Node solver, within par): ' + proven + ' / 25');
    console.log(' levels cleared in the browser (solver replay): ' + clearedInPage + ' / 25');
    console.log(' time: ' + secs + ' s');
    if (results.fail) {
      console.log(' FAILURES:');
      results.failures.forEach((f) => console.log('  - ' + f));
    }
    console.log('==================================================');
    process.exit(results.fail ? 1 : 0);
  } catch (err) {
    console.error('\nTEST RUNNER ERROR:', err);
    try { if (browser) await browser.close(); } catch (e) { /* ignore */ }
    try { server.close(); } catch (e) { /* ignore */ }
    process.exit(2);
  }
})();
