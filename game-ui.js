/* Swingwater — game state, input and screen flow (game-ui.js).

   Uses the core from game.js through window.Swingwater.
   The canvas and DOM handles shared with game-render.js live in SW.rt. */
(function (global) {
  'use strict';

  var SW = global.Swingwater;
  var K = SW.K, COL = SW.COL, Sound = SW.Sound, LEVELS = global.SWINGWATER_LEVELS || [];
  var clamp = SW.clamp, dockX = SW.dockX, logX = SW.logX;
  var createState = SW.createState, step = SW.step, starsFor = SW.starsFor;
  var pressDown = SW.pressDown, letGo = SW.letGo, setRopeDir = SW.setRopeDir;
  var defaultSave = SW.defaultSave, readSave = SW.readSave, writeSave = SW.writeSave;
  var readMuted = SW.readMuted, writeMuted = SW.writeMuted, endlessUnlocked = SW.endlessUnlocked;

  // Shared runtime: state objects and the canvas / DOM handles.
  var R = SW.rt || (SW.rt = { app: null, fx: null, canvas: null, ctx: null, dom: {} });

  // ---------------------------------------------------------------------------
  // 6. Game state, input, flow (browser only)
  // ---------------------------------------------------------------------------

  var app = {
    screen: 'start', mode: 'level', levelIndex: 0, level: null, st: null,
    paused: false, manual: false, save: defaultSave(),
    camX: 0, view: { w: 1280, h: 720, s: 1, dpr: 1, viewW: 1280, viewH: 720 },
    result: null, endless: { queue: [], pos: 0, score: 0 },
    pointerId: null, keyHold: 0, ropeKeys: { up: false, down: false }, ropeBtnDir: 0,
    overlay: null, hudKey: ''
  };
  var fx = { parts: [], rings: [], trail: [], time: 0 };
  R.app = app;
  R.fx = fx;

  function fxClear() { fx.parts.length = 0; fx.rings.length = 0; fx.trail.length = 0; }

  function spawnParts(x, y, n, col, speed, spread, grav, size, up) {
    for (var i = 0; i < n; i++) {
      var a = up ? (-Math.PI / 2 + (Math.random() - 0.5) * spread) : (Math.random() * Math.PI * 2);
      var sp = speed * (0.35 + Math.random() * 0.65);
      fx.parts.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.55, max: 1, size: size * (0.5 + Math.random()),
        col: col, grav: grav
      });
      fx.parts[fx.parts.length - 1].max = fx.parts[fx.parts.length - 1].life;
    }
  }

  function spawnRing(x, y, max, col, flat, delay) {
    fx.rings.push({ x: x, y: y, max: max, col: col, flat: !!flat, life: (delay || 0) + 0.55, maxLife: 0.55, delay: delay || 0 });
  }

  function updateFx(dt) {
    fx.time += dt;
    for (var i = fx.parts.length - 1; i >= 0; i--) {
      var p = fx.parts[i];
      p.life -= dt;
      if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (var j = fx.rings.length - 1; j >= 0; j--) {
      var r = fx.rings[j];
      if (r.delay > 0) { r.delay -= dt; continue; }
      r.life -= dt;
      if (r.life <= 0) fx.rings.splice(j, 1);
    }
    for (var k = fx.trail.length - 1; k >= 0; k--) {
      fx.trail[k].life -= dt;
      if (fx.trail[k].life <= 0) fx.trail.splice(k, 1);
    }
  }

  function drainEvents() {
    var st = app.st;
    var lv = app.level;
    for (var i = 0; i < st.events.length; i++) {
      var ev = st.events[i];
      if (ev.k === 'push') {
        Sound.thump(ev.correct);
        spawnRing(st.x, st.y, 44, COL.cyan, false, 0);
        spawnParts(st.x, st.y, ev.correct ? 5 : 2, COL.amber, 90, 1.2, 0, 2.2, false);
      } else if (ev.k === 'release') {
        Sound.whoosh();
        if (R.dom.hint) R.dom.hint.classList.remove('show');
        spawnRing(st.x, st.y, 58, COL.cyan, false, 0);
        spawnParts(st.x, st.y, 10, COL.amber, 200, 2.4, 120, 2.6, false);
      } else if (ev.k === 'catch') {
        Sound.catchRope();
        var p = lv.pivots[st.pivot];
        spawnRing(p.x, p.y, 70, COL.cyan, false, 0);
        spawnParts(st.x, st.y, 8, COL.pale, 140, 1.5, 300, 2.0, false);
      } else if (ev.k === 'land') {
        onLanded(ev);
      } else if (ev.k === 'miss') {
        Sound.missSplash(ev.cause);
        var wx = clamp(ev.x, 0, K.W, K.W), wy = K.WATER_Y;
        spawnParts(wx, wy - 4, 22, COL.pale, 260, 1.6, 900, 2.8, true);
        spawnRing(wx, wy, 140, COL.pale, true, 0);
        spawnRing(wx, wy, 90, COL.cyan, true, 0.12);
        if (ev.cause === 'rock' || ev.cause === 'log') {
          spawnParts(ev.x, ev.y, 14, COL.amber, 220, 3.2, 500, 2.6, false);
          spawnRing(ev.x, ev.y, 80, COL.amber, false, 0);
        }
        app.hudDirty = true;
      } else if (ev.k === 'respawn') {
        app.camX = app.camX;
        app.hudDirty = true;
      }
    }
    st.events.length = 0;
  }

  function onLanded(ev) {
    var st = app.st, lv = app.level;
    var used = K.LANTERNS - st.lanterns + 1;
    var stars = starsFor(used);
    Sound.chime();
    spawnRing(ev.x, K.DOCK_Y, 150, COL.amber, false, 0);
    spawnRing(ev.x, K.DOCK_Y, 110, COL.cyan, false, 0.1);
    spawnRing(ev.x, K.WATER_Y, 130, COL.cyan, true, 0.05);
    spawnParts(ev.x, K.DOCK_Y - 6, 34, COL.amber, 330, 3.0, 380, 3.2, true);
    spawnParts(ev.x, K.DOCK_Y - 6, 18, COL.pale, 240, 2.4, 500, 2.4, true);

    if (app.mode === 'endless') {
      app.endless.score++;
      if (app.endless.score > app.save.endlessBest) {
        app.save.endlessBest = app.endless.score;
        writeSave(app.save);
      }
      app.result = { kind: 'endlessClear', delay: 0.75, stars: stars, used: used, pushes: ev.pushes, score: app.endless.score };
      return;
    }

    var id = lv.id;
    var prevStars = app.save.stars[id] || 0;
    var prevBest = app.save.best[id];
    app.save.stars[id] = Math.max(prevStars, stars);
    app.save.best[id] = prevBest == null ? ev.pushes : Math.min(prevBest, ev.pushes);
    app.save.unlocked = Math.max(app.save.unlocked, Math.min(25, id + 1));
    writeSave(app.save);
    app.result = {
      kind: 'win', delay: 0.75, levelId: id, stars: stars, used: used, pushes: ev.pushes,
      newBest: prevBest == null || ev.pushes < prevBest, best: app.save.best[id], firstStar: prevStars < stars
    };
  }

  function simulate(dt) {
    var st = app.st;
    if (!st) { updateFx(dt); return; }
    if (app.paused) return;

    var lv = app.level;
    step(st, dt);
    drainEvents();

    // trail
    if (st.state === 'fly' || (st.state === 'swing' && Math.abs(st.omega) > 1.15) || st.state === 'dead') {
      fx.trail.push({ x: st.x, y: st.y, life: 0.55, max: 0.55 });
      if (fx.trail.length > 46) fx.trail.shift();
    }

    // result overlay delay
    if (app.result && app.result.delay > 0) {
      app.result.delay -= dt;
      if (app.result.delay <= 0) {
        if (app.result.kind === 'win') showWinOverlay(app.result);
        else if (app.result.kind === 'endlessClear') showEndlessWin(app.result);
      }
    }
    if (st.state === 'lost') {
      app.failDelay = (app.failDelay == null ? 0.9 : app.failDelay) - dt;
      if (app.failDelay <= 0) {
        app.failDelay = null;
        if (app.mode === 'endless') showEndlessOver(); else showLoseOverlay();
      }
    } else {
      app.failDelay = null;
    }

    updateFx(dt);
    updateCamera(dt);
    if (app.hudDirty) { app.hudDirty = false; }
  }

  function updateCamera(dt) {
    var v = app.view, st = app.st;
    if (!st) return;
    var desired;
    if (v.viewW >= K.W) {
      desired = (K.W - v.viewW) / 2;
    } else {
      // Narrow (portrait) view: try to frame the lantern and the dock together.
      // If they are too far apart, follow the lantern and show an edge marker for the dock.
      var tx = app.level ? dockX(app.level.target, st.t) : st.x;
      if (Math.abs(tx - st.x) <= v.viewW - 60) desired = clamp((st.x + tx) / 2 - v.viewW / 2, 0, K.W - v.viewW);
      else desired = clamp(st.x - v.viewW / 2, 0, K.W - v.viewW);
    }
    app.camX += (desired - app.camX) * Math.min(1, dt * 4.5);
  }

  // --- level loading ---------------------------------------------------------

  function startLevel(index, mode) {
    app.mode = mode || 'level';
    if (app.mode === 'endless') {
      app.level = nextEndlessLevel();
      app.levelIndex = 0;
    } else {
      app.levelIndex = clamp(index, 0, LEVELS.length - 1);
      app.level = LEVELS[app.levelIndex];
    }
    app.st = createState(app.level);
    app.st.events.length = 0;
    app.paused = false;
    app.result = null;
    app.failDelay = null;
    app.overlay = null;
    app.pointerId = null;
    app.keyHold = 0;
    app.ropeBtnDir = 0;
    app.ropeKeys.up = false; app.ropeKeys.down = false;
    app.hudDirty = true;
    fxClear();
    resize();
    var v = app.view;
    app.camX = v.viewW >= K.W ? (K.W - v.viewW) / 2 : clamp(app.st.x - v.viewW / 2, 0, K.W - v.viewW);
    showScreen('play');
    updateHud(true);
    showHint(app.level.hint || '');
  }

  function nextEndlessLevel() {
    var e = app.endless;
    if (!e.queue.length || e.pos >= e.queue.length) {
      e.queue = LEVELS.map(function (_, i) { return i; });
      for (var i = e.queue.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = e.queue[i]; e.queue[i] = e.queue[j]; e.queue[j] = tmp;
      }
      e.pos = 0;
    }
    var tpl = LEVELS[e.queue[e.pos++]];
    return {
      id: 'endless', name: 'Endless Drift ' + e.score, hint: tpl.hint,
      pivots: tpl.pivots, rope: tpl.rope, ropeMin: tpl.ropeMin, ropeMax: tpl.ropeMax, start: tpl.start,
      target: tpl.target, obstacles: tpl.obstacles, par: tpl.par, baseId: tpl.id
    };
  }

  function restartLevel() {
    hideOverlay();
    if (app.mode === 'endless') {
      app.st = createState(app.level);
      app.st.events.length = 0;
      app.paused = false; app.result = null; app.failDelay = null;
      app.pointerId = null; app.keyHold = 0; app.ropeBtnDir = 0;
      app.ropeKeys.up = false; app.ropeKeys.down = false;
      fxClear();
      updateHud(true);
      return;
    }
    startLevel(app.levelIndex, 'level');
  }

  // --- pause -----------------------------------------------------------------

  function setPaused(p, reason) {
    if (app.screen !== 'play') return;
    if (p) {
      if (app.st.state === 'won' || app.st.state === 'lost' || app.result) return;
      app.paused = true;
      app.keyHold = 0; app.ropeBtnDir = 0;
      app.ropeKeys.up = false; app.ropeKeys.down = false;
      if (app.st.state === 'swing') { app.st.holding = 0; }
      showPauseOverlay(reason);
      updateRopeButtonState();
    } else {
      app.paused = false;
      hideOverlay();
    }
  }

  function autoPause() {
    if (app.screen === 'play' && !app.paused && !app.result && app.st &&
      (app.st.state === 'swing' || app.st.state === 'fly' || app.st.state === 'dead')) {
      setPaused(true, 'focus');
    }
  }

  // --- input -----------------------------------------------------------------

  function pointerWorld(clientX, clientY) {
    var rect = R.canvas.getBoundingClientRect();
    var v = app.view;
    return { x: (clientX - rect.left) / v.s + app.camX, y: (clientY - rect.top) / v.s };
  }

  function worldToScreen(wx, wy) {
    var v = app.view;
    var rect = R.canvas.getBoundingClientRect();
    return { x: (wx - app.camX) * v.s + rect.left, y: wy * v.s + rect.top };
  }

  function onPointerDown(e) {
    if (app.screen !== 'play' || app.paused || !app.st) return;
    if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
    if (app.pointerId !== null) return;
    Sound.resume();
    app.pointerId = e.pointerId;
    try { R.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var w = pointerWorld(e.clientX, e.clientY);
    var pivot = app.level.pivots[app.st.pivot];
    var dir = w.x >= pivot.x ? 1 : -1;
    if (app.st.state === 'swing' && !app.st.holding) {
      pressDown(app.st, dir);
      spawnRing(w.x, w.y, 34, COL.pale, false, 0);
    }
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (app.pointerId === null || e.pointerId !== app.pointerId) return;
    app.pointerId = null;
    if (app.screen === 'play' && !app.paused && app.st && app.st.holding) {
      letGo(app.st);
    }
  }

  function keyboardDir() {
    var st = app.st;
    if (Math.abs(st.omega) > 0.15) return st.omega > 0 ? 1 : -1;
    return app.level.target.x >= st.x ? 1 : -1;
  }

  function onKeyDown(e) {
    var code = e.code;
    if (code === 'Space') {
      e.preventDefault();
      if (app.screen !== 'play' || app.paused || !app.st) return;
      if (e.repeat) return;
      Sound.resume();
      if (app.st.state === 'swing' && !app.st.holding) {
        pressDown(app.st, keyboardDir());
      }
      return;
    }
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      e.preventDefault();
      if (app.screen !== 'play' || app.paused || !app.st) return;
      app.ropeKeys[code === 'ArrowUp' ? 'up' : 'down'] = true;
      updateRopeButtonState();
      return;
    }
    if (code === 'KeyR') {
      if (app.screen === 'play' && app.st) restartLevel();
      return;
    }
    if (code === 'KeyM') { toggleMute(); return; }
    if (code === 'KeyP' || code === 'Escape') {
      if (app.screen === 'play') {
        if (app.paused) setPaused(false);
        else if (!app.result) setPaused(true, 'manual');
      }
    }
  }

  function onKeyUp(e) {
    var code = e.code;
    if (code === 'Space') {
      e.preventDefault();
      if (app.screen === 'play' && !app.paused && app.st && app.st.holding) letGo(app.st);
      return;
    }
    if (code === 'ArrowUp' || code === 'ArrowDown') {
      app.ropeKeys[code === 'ArrowUp' ? 'up' : 'down'] = false;
      updateRopeButtonState();
    }
  }

  function applyRopeInput() {
    if (!app.st) return;
    var dir = 0;
    if (app.ropeKeys.up || app.ropeBtnDir < 0) dir -= 1;
    if (app.ropeKeys.down || app.ropeBtnDir > 0) dir += 1;
    if (app.st.state === 'swing') setRopeDir(app.st, clamp(dir, -1, 1));
    else app.st.ropeDir = 0;
  }

  function updateRopeButtonState() {
    if (!R.dom.ropeBtns) return;
    var up = app.ropeKeys.up || app.ropeBtnDir < 0;
    var down = app.ropeKeys.down || app.ropeBtnDir > 0;
    R.dom.btnShorten.classList.toggle('on', !!up);
    R.dom.btnLengthen.classList.toggle('on', !!down);
  }

  // ---------------------------------------------------------------------------
  // UI: screens, HUD, overlays
  // ---------------------------------------------------------------------------

  function $(id) { return document.getElementById(id); }

  function showScreen(name) {
    app.screen = name;
    R.dom.screenStart.classList.toggle('hidden', name !== 'start');
    R.dom.screenLevels.classList.toggle('hidden', name !== 'levels');
    R.dom.hud.classList.toggle('hidden', name !== 'play');
    R.dom.ropeBtns.classList.toggle('hidden', name !== 'play');
    R.dom.hint.classList.toggle('hidden', name !== 'play');
    if (name !== 'play') hideOverlay();
    if (name === 'levels') buildLevelsGrid();
    if (name === 'start') updateStartInfo();
  }

  function updateStartInfo() {
    var s = app.save;
    var cleared = LEVELS.filter(function (l) { return s.stars[l.id] > 0; }).length;
    var stars = 0;
    for (var i = 1; i <= 25; i++) stars += s.stars[i] || 0;
    if (R.dom.startInfo) R.dom.startInfo.textContent = cleared + ' / 25 docks cleared · ' + stars + ' / 75 stars';
    var next = Math.min(25, s.unlocked);
    R.dom.btnPlay.textContent = (cleared === 0 && s.unlocked === 1) ? 'Play' : 'Play · Level ' + next;
    var mm = endlessUnlocked(s);
    R.dom.endlessNote.classList.toggle('hidden', !mm);
  }

  var builtGrid = false;
  function buildLevelsGrid() {
    var s = app.save;
    var grid = R.dom.levelsGrid;
    grid.innerHTML = '';
    LEVELS.forEach(function (lv) {
      var unlocked = lv.id <= s.unlocked;
      var stars = s.stars[lv.id] || 0;
      var best = s.best[lv.id];
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card' + (unlocked ? '' : ' locked') + (stars === 3 ? ' perfect' : '');
      card.setAttribute('data-level', String(lv.id));
      card.disabled = !unlocked;
      var starHtml = '';
      for (var i = 1; i <= 3; i++) starHtml += '<span class="star' + (i <= stars ? ' on' : '') + '">★</span>';
      card.innerHTML =
        '<span class="lc-num">' + lv.id + '</span>' +
        '<span class="lc-name">' + lv.name + '</span>' +
        '<span class="lc-stars">' + (unlocked ? starHtml : '<span class="lc-lock">Locked</span>') + '</span>' +
        '<span class="lc-best">' + (unlocked && best != null ? 'Best ' + best + ' push' + (best === 1 ? '' : 'es') : (unlocked ? 'Par ' + lv.par : '&nbsp;')) + '</span>';
      card.addEventListener('click', function () {
        Sound.ui();
        startLevel(lv.id - 1, 'level');
      });
      grid.appendChild(card);
    });
    var sAll = 0;
    for (var k = 1; k <= 25; k++) sAll += s.stars[k] || 0;
    R.dom.levelsSummary.textContent = 'Stars ' + sAll + ' / 75 · Best endless run ' + (s.endlessBest || 0);
    var eu = endlessUnlocked(s);
    R.dom.endlessCard.disabled = !eu;
    R.dom.endlessCard.classList.toggle('locked', !eu);
    R.dom.endlessText.textContent = eu ? 'Play Endless' : 'Clear level 25 to unlock';
    builtGrid = true;
  }

  function updateHud(force) {
    if (app.screen !== 'play' || !app.st) return;
    var st = app.st, lv = app.level;
    var key = lv.name + '|' + st.lanterns + '|' + st.pushes + '|' + app.mode + '|' + st.pivot;
    if (!force && key === app.hudKey) return;
    app.hudKey = key;
    R.dom.hudLevel.textContent = app.mode === 'endless' ? lv.name : 'Level ' + lv.id + ' / 25';
    R.dom.hudName.textContent = lv.name;
    var lamps = '';
    for (var i = 1; i <= K.LANTERNS; i++) lamps += '<span class="lamp' + (i <= st.lanterns ? ' on' : '') + '"></span>';
    R.dom.hudLamps.innerHTML = lamps;
    R.dom.hudPushes.textContent = 'Pushes ' + st.pushes + ' · Par ' + lv.par;
    var best = app.save.best[lv.id];
    R.dom.hudBest.textContent = (app.mode === 'endless') ? ('Score ' + app.endless.score + ' · Best ' + app.save.endlessBest) : ('Best ' + (best == null ? '—' : best));
    if (app.mode === 'level') R.dom.hudLevel.textContent = 'Level ' + lv.id + ' / 25';
  }

  var hintTimer = null;
  function showHint(text) {
    if (!R.dom.hint) return;
    R.dom.hint.textContent = text || '';
    R.dom.hint.classList.toggle('show', !!text);
  }

  // --- overlays --------------------------------------------------------------

  function hideOverlay() {
    app.overlay = null;
    R.dom.overlay.classList.add('hidden');
    R.dom.overlay.innerHTML = '';
  }

  function openOverlay(html, kind) {
    app.overlay = kind;
    R.dom.overlay.innerHTML = html;
    R.dom.overlay.classList.remove('hidden');
    updateMuteButtons();
    bindOverlayButtons();
  }

  function starsHtml(n) {
    var out = '';
    for (var i = 1; i <= 3; i++) out += '<span class="big-star' + (i <= n ? ' on' : '') + '">★</span>';
    return out;
  }

  function showPauseOverlay(reason) {
    openOverlay(
      '<div class="panel pause-panel">' +
      '<h2>Paused</h2>' +
      '<p class="sub">' + (reason === 'focus' ? 'The tab lost focus. The game is waiting.' : 'Take your time.') + '</p>' +
      '<div class="row">' +
      '<button type="button" class="btn primary" data-act="resume">Resume</button>' +
      '<button type="button" class="btn" data-act="restart">Restart</button>' +
      '<button type="button" class="btn" data-act="levels">Levels</button>' +
      '</div>' +
      '<div class="row">' +
      '<button type="button" class="btn ghost" data-act="mute">Sound</button>' +
      '</div>' +
      '</div>', 'pause');
  }

  function showWinOverlay(r) {
    var lv = LEVELS[r.levelId - 1];
    var allDone = !!(app.save.stars[25] > 0);
    var hasNext = r.levelId < 25;
    var nextLabel = hasNext ? 'Next level' : (allDone ? 'Endless' : 'Levels');
    var extra = '';
    if (r.levelId === 25 && allDone) extra = '<p class="sub unlock">Endless mode unlocked.</p>';
    openOverlay(
      '<div class="panel result-panel">' +
      '<p class="eyebrow">Level ' + r.levelId + ' cleared</p>' +
      '<h2>' + lv.name + '</h2>' +
      '<div class="stars">' + starsHtml(r.stars) + '</div>' +
      '<p class="sub">' + (r.stars === 3 ? 'First try. Clean swing.' : (r.stars === 2 ? 'Two lanterns used.' : 'Three lanterns used. It still counts.')) + '</p>' +
      '<div class="stats">' +
      '<div><span class="k">Pushes</span><span class="v">' + r.pushes + '</span></div>' +
      '<div><span class="k">Par</span><span class="v">' + lv.par + '</span></div>' +
      '<div><span class="k">Best</span><span class="v">' + r.best + (r.newBest ? ' <em>new</em>' : '') + '</span></div>' +
      '</div>' + extra +
      '<div class="row">' +
      '<button type="button" class="btn primary" data-act="' + (hasNext ? 'next' : (allDone ? 'endless' : 'levels')) + '">' + nextLabel + '</button>' +
      '<button type="button" class="btn" data-act="restart">Retry</button>' +
      '<button type="button" class="btn ghost" data-act="levels">Levels</button>' +
      '</div>' +
      '</div>', 'result');
  }

  function showLoseOverlay() {
    var lv = app.level;
    openOverlay(
      '<div class="panel result-panel">' +
      '<p class="eyebrow">Level ' + lv.id + ' failed</p>' +
      '<h2>Out of lanterns</h2>' +
      '<p class="sub">All three lanterns are in the water. Try a different release point.</p>' +
      '<div class="row">' +
      '<button type="button" class="btn primary" data-act="restart">Retry</button>' +
      '<button type="button" class="btn ghost" data-act="levels">Levels</button>' +
      '</div>' +
      '</div>', 'result');
  }

  function showEndlessWin(r) {
    openOverlay(
      '<div class="panel result-panel">' +
      '<p class="eyebrow">Endless · drift ' + r.score + ' cleared</p>' +
      '<h2>Still swinging</h2>' +
      '<div class="stars">' + starsHtml(r.stars) + '</div>' +
      '<div class="stats">' +
      '<div><span class="k">Pushes</span><span class="v">' + r.pushes + '</span></div>' +
      '<div><span class="k">Run</span><span class="v">' + r.score + '</span></div>' +
      '<div><span class="k">Best</span><span class="v">' + app.save.endlessBest + '</span></div>' +
      '</div>' +
      '<div class="row">' +
      '<button type="button" class="btn primary" data-act="nextDrift">Next drift</button>' +
      '<button type="button" class="btn ghost" data-act="levels">End run</button>' +
      '</div>' +
      '</div>', 'result');
  }

  function showEndlessOver() {
    openOverlay(
      '<div class="panel result-panel">' +
      '<p class="eyebrow">Endless run over</p>' +
      '<h2>Drift ' + app.endless.score + '</h2>' +
      '<p class="sub">Best run: ' + app.save.endlessBest + ' docks.</p>' +
      '<div class="row">' +
      '<button type="button" class="btn primary" data-act="endlessRestart">New run</button>' +
      '<button type="button" class="btn ghost" data-act="levels">Levels</button>' +
      '</div>' +
      '</div>', 'result');
  }

  function bindOverlayButtons() {
    var btns = R.dom.overlay.querySelectorAll('button[data-act]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (e) {
        var act = e.currentTarget.getAttribute('data-act');
        Sound.ui();
        Sound.resume();
        if (act === 'resume') { setPaused(false); }
        else if (act === 'restart') { restartLevel(); }
        else if (act === 'levels') { goLevels(); }
        else if (act === 'next') {
          hideOverlay();
          startLevel(app.levelIndex + 1, 'level');
        } else if (act === 'endless') {
          hideOverlay();
          startEndless();
        } else if (act === 'nextDrift') {
          hideOverlay();
          app.result = null; app.failDelay = null;
          app.level = nextEndlessLevel();
          app.st = createState(app.level);
          app.st.events.length = 0;
          app.paused = false; app.pointerId = null; app.keyHold = 0;
          fxClear(); resize(); updateHud(true); showHint(app.level.hint || '');
        } else if (act === 'endlessRestart') {
          startEndless();
        } else if (act === 'mute') {
          toggleMute();
        }
      });
    }
  }

  function startEndless() {
    app.endless.score = 0;
    app.endless.queue = [];
    app.endless.pos = 0;
    startLevel(0, 'endless');
  }

  function goLevels() {
    hideOverlay();
    app.paused = false;
    app.result = null;
    app.failDelay = null;
    app.st = null;
    if (app.pointerId !== null) app.pointerId = null;
    showScreen('levels');
  }

  function toggleMute() {
    var m = !Sound.muted;
    Sound.setMuted(m);
    writeMuted(m);
    updateMuteButtons();
    if (!m) Sound.resume();
  }

  function updateMuteButtons() {
    var m = Sound.muted;
    if (R.dom.btnMute) {
      R.dom.btnMute.textContent = m ? 'Sound off' : 'Sound on';
      R.dom.btnMute.setAttribute('aria-pressed', m ? 'true' : 'false');
      R.dom.btnMute.classList.toggle('muted', m);
    }
    if (R.dom.hudMute) {
      R.dom.hudMute.textContent = m ? 'Muted' : 'Sound';
      R.dom.hudMute.setAttribute('aria-pressed', m ? 'true' : 'false');
      R.dom.hudMute.classList.toggle('muted', m);
    }
    var om = R.dom.overlay && R.dom.overlay.querySelector && R.dom.overlay.querySelector('button[data-act="mute"]');
    if (om) om.textContent = m ? 'Sound off' : 'Sound on';
  }

  // --- boot ------------------------------------------------------------------

  function resize() {
    if (!R.canvas) return;
    var w = Math.max(200, window.innerWidth);
    var h = Math.max(200, window.innerHeight);
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    R.canvas.width = Math.round(w * dpr);
    R.canvas.height = Math.round(h * dpr);
    R.canvas.style.width = w + 'px';
    R.canvas.style.height = h + 'px';
    var portrait = w < h * 0.85;
    var minWorldW = portrait ? 760 : K.W;
    var s = Math.min(w / minWorldW, h / K.H);
    app.view = { w: w, h: h, s: s, dpr: dpr, viewW: w / s, viewH: h / s };
  }

  function bindUi() {
    R.dom.btnPlay.addEventListener('click', function () { Sound.ui(); Sound.resume(); var n = Math.min(25, app.save.unlocked); startLevel(n - 1, 'level'); });
    R.dom.btnLevels.addEventListener('click', function () { Sound.ui(); showScreen('levels'); });
    R.dom.btnMute.addEventListener('click', function () { Sound.resume(); toggleMute(); });
    R.dom.btnBack.addEventListener('click', function () { Sound.ui(); showScreen('start'); });
    R.dom.endlessCard.addEventListener('click', function () {
      if (R.dom.endlessCard.disabled) return;
      Sound.ui(); Sound.resume(); startEndless();
    });
    R.dom.hudPause.addEventListener('click', function () { Sound.ui(); setPaused(true, 'manual'); });
    R.dom.hudMute.addEventListener('click', function () { Sound.resume(); toggleMute(); });
    R.dom.hudRestart.addEventListener('click', function () { Sound.ui(); restartLevel(); });

    // on-screen rope buttons (touch / click and hold)
    function bindRopeBtn(el, dir) {
      el.addEventListener('pointerdown', function (e) {
        e.preventDefault(); e.stopPropagation();
        Sound.resume();
        app.ropeBtnDir = dir;
        updateRopeButtonState();
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      var end = function (e) {
        if (e) { e.preventDefault(); }
        if ((dir < 0 && app.ropeBtnDir < 0) || (dir > 0 && app.ropeBtnDir > 0)) app.ropeBtnDir = 0;
        updateRopeButtonState();
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
      el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    bindRopeBtn(R.dom.btnShorten, -1);
    bindRopeBtn(R.dom.btnLengthen, 1);

    R.canvas.addEventListener('pointerdown', onPointerDown);
    R.canvas.addEventListener('pointerup', onPointerUp);
    R.canvas.addEventListener('pointercancel', onPointerUp);
    R.canvas.addEventListener('lostpointercapture', function (e) { if (app.pointerId === e.pointerId) onPointerUp(e); });
    R.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 60); });
    window.addEventListener('blur', autoPause);
    document.addEventListener('visibilitychange', function () { if (document.hidden) autoPause(); });
    window.addEventListener('pointerdown', function () { Sound.resume(); }, { passive: true });
    R.canvas.addEventListener('touchstart', function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  function frame(now) {
    if (!frame.last) frame.last = now;
    var dt = Math.min(0.05, Math.max(0, (now - frame.last) / 1000));
    frame.last = now;
    if (app.screen === 'play') {
      if (!app.manual) {
        applyRopeInput();
        simulate(dt);
      } else {
        // manual mode (tests): physics advances only through SW.api.advance()
        updateFx(dt);
      }
      updateHud(false);
    } else {
      updateFx(dt);
    }
    SW.render(now / 1000);
    requestAnimationFrame(frame);
  }

  // Exports used by game-render.js and by the page.
  SW.ui = {
    $: $, bindUi: bindUi, resize: resize, showScreen: showScreen,
    updateMuteButtons: updateMuteButtons, frame: frame
  };
  SW.api = {
    app: function () { return app; },
    save: function () { return app.save; },
    advance: function (dt) {
      // Fixed-step advance used by tests (manual mode). Returns the new state.
      var n = Math.max(1, Math.round(dt / K.SUB));
      for (var i = 0; i < n; i++) {
        if (app.screen === 'play') applyRopeInput();
        simulate(K.SUB);
      }
      return app.st;
    },
    loadLevel: startLevel,
    restart: restartLevel,
    setPaused: setPaused,
    worldToScreen: worldToScreen,
    pointerWorld: pointerWorld,
    toggleMute: toggleMute,
    showScreen: showScreen,
    startEndless: startEndless
  };
})(typeof window !== 'undefined' ? window : globalThis);
