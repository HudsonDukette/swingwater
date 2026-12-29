/* Swingwater — rope-and-hook lantern swing game.

   game.js is the core: constants, physics engine, solver, WebAudio sound and save data.
   It has no DOM code, so the same file also loads in Node for the solver tests.
   The browser side lives in game-ui.js (state, input, flow) and game-render.js (canvas art).
   The itch zip bundles the three scripts into one game.js (tools/bundle.py).

   Sections in this file:
     1. Constants and helpers
     2. Physics engine (shared by the game and the headless solver)
     3. Solver (beam search over push / rope / release actions)
     4. Sound (WebAudio)
     5. Save data (localStorage)
*/
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. Constants and helpers
  // ---------------------------------------------------------------------------

  var K = Object.freeze({
    W: 1280, H: 720, WATER_Y: 560, DOCK_Y: 532, DOCK_H: 30,
    G: 1600, R: 13, PUSH_DV: 250, WEAK: 0.35, MAX_OMEGA: 4.6, DAMP: 0.045,
    ROPE_RATE: 260, PUSH_INTERVAL: 0.2, CATCH_R: 64, SUB: 1 / 120, RESPAWN: 0.95,
    TICK: 0.05, LANTERNS: 3, SPIRE_BASE: 18
  });

  var COL = {
    cyan: '111,227,255',
    pale: '201,228,255',
    blue: '86,150,255',
    amber: '255,176,92'
  };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rgbs(c, a) { return 'rgba(' + c + ',' + a + ')'; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ---------------------------------------------------------------------------
  // 2. Physics engine
  // ---------------------------------------------------------------------------

  function dockX(target, t) {
    return target.x + (target.range || 0) * Math.sin((target.speed || 0) * t + (target.phase || 0));
  }

  function logX(o, t) {
    return o.x + (o.range || 0) * Math.sin((o.speed || 0) * t + (o.phase || 0));
  }

  function createState(level) {
    var st = {
      level: level, t: 0, state: 'swing', pivot: 0,
      L: level.rope, theta: level.start, omega: 0,
      x: 0, y: 0, vx: 0, vy: 0, prevY: 0,
      lanterns: K.LANTERNS, pushes: 0, holding: 0, pushCd: 0, ropeDir: 0,
      deadT: 0, events: [], catches: 0
    };
    placeOnRope(st);
    return st;
  }

  function cloneState(st) {
    var c = {};
    for (var k in st) {
      if (k === 'events') { c.events = []; }
      else { c[k] = st[k]; }
    }
    return c;
  }

  function placeOnRope(st) {
    var p = st.level.pivots[st.pivot];
    st.x = p.x + st.L * Math.sin(st.theta);
    st.y = p.y + st.L * Math.cos(st.theta);
  }

  function ropeLimits(level) {
    return { min: level.ropeMin || 150, max: level.ropeMax || 340 };
  }

  function doPush(st, dir) {
    if (st.state !== 'swing') return false;
    var correct = true;
    if (Math.abs(st.omega) > 0.2 && (st.omega > 0 ? 1 : -1) !== dir) correct = false;
    var dw = (K.PUSH_DV / st.L) * (correct ? 1 : K.WEAK) * dir;
    st.omega = clamp(st.omega + dw, -K.MAX_OMEGA, K.MAX_OMEGA);
    st.pushes++;
    st.events.push({ k: 'push', correct: correct, dir: dir });
    return true;
  }

  // Press and hold. dir: +1 pushes right, -1 pushes left. The first push is instant.
  function pressDown(st, dir) {
    if (st.state !== 'swing' || st.holding !== 0) return false;
    st.holding = dir > 0 ? 1 : -1;
    st.pushCd = K.PUSH_INTERVAL;
    doPush(st, st.holding);
    return true;
  }

  function releaseRope(st) {
    if (st.state !== 'swing') return false;
    var th = st.theta, L = st.L;
    st.vx = st.omega * L * Math.cos(th);
    st.vy = -st.omega * L * Math.sin(th);
    st.state = 'fly';
    st.prevY = st.y;
    st.events.push({ k: 'release', vx: st.vx, vy: st.vy });
    return true;
  }

  // Let go of the button: drop the hold and let go of the rope.
  function letGo(st) {
    st.holding = 0;
    if (st.state === 'swing') return releaseRope(st);
    return false;
  }

  function setRopeDir(st, dir) {
    st.ropeDir = dir > 0 ? 1 : (dir < 0 ? -1 : 0);
  }

  function resetLantern(st) {
    var lv = st.level;
    st.state = 'swing';
    st.pivot = 0;
    st.L = lv.rope;
    st.theta = lv.start;
    st.omega = 0;
    st.vx = 0; st.vy = 0;
    st.holding = 0; st.pushCd = 0; st.ropeDir = 0; st.deadT = 0;
    st.pushes = 0;
    placeOnRope(st);
    st.events.push({ k: 'respawn' });
  }

  function miss(st, cause) {
    st.events.push({ k: 'miss', cause: cause, x: st.x, y: st.y });
    st.lanterns--;
    st.holding = 0;
    st.vx = 0; st.vy = 0;
    if (st.lanterns > 0) {
      st.state = 'dead';
      st.deadT = K.RESPAWN;
    } else {
      st.state = 'lost';
      st.deadT = 0;
    }
  }

  function land(st) {
    st.state = 'won';
    st.holding = 0;
    st.events.push({ k: 'land', x: st.x, y: st.y, pushes: st.pushes });
  }

  // --- geometry helpers ------------------------------------------------------

  function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
    var d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    var d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    var d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    var neg = d1 < 0 || d2 < 0 || d3 < 0;
    var pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
  }

  function distSegSq(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = clamp(t, 0, 1);
    var qx = ax + dx * t, qy = ay + dy * t;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }

  function circleTri(cx, cy, r, ax, ay, bx, by, dx, dy) {
    if (pointInTri(cx, cy, ax, ay, bx, by, dx, dy)) return true;
    var r2 = r * r;
    return distSegSq(cx, cy, ax, ay, bx, by) <= r2 ||
      distSegSq(cx, cy, bx, by, dx, dy) <= r2 ||
      distSegSq(cx, cy, dx, dy, ax, ay) <= r2;
  }

  function circleRect(cx, cy, r, rx, ry, rw, rh) {
    var nx = clamp(cx, rx, rx + rw), ny = clamp(cy, ry, ry + rh);
    var dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy <= r * r;
  }

  function hazardAt(level, x, y, r, t) {
    var obs = level.obstacles || [];
    for (var i = 0; i < obs.length; i++) {
      var o = obs[i];
      if (o.type === 'spire') {
        var by = K.WATER_Y + K.SPIRE_BASE;
        if (circleTri(x, y, r, o.x, o.top, o.x - o.w / 2, by, o.x + o.w / 2, by)) return 'rock';
      } else if (o.type === 'log') {
        if (circleRect(x, y, r, logX(o, t) - o.w / 2, o.y, o.w, o.h)) return 'log';
      }
    }
    return null;
  }

  function gustAt(level, x, y) {
    var obs = level.obstacles || [];
    for (var i = 0; i < obs.length; i++) {
      var o = obs[i];
      if (o.type === 'gust' && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return o;
    }
    return null;
  }

  // --- one physics substep ---------------------------------------------------

  function stepSub(st, h) {
    var lv = st.level;

    if (st.state === 'swing') {
      if (st.holding !== 0) {
        st.pushCd -= h;
        if (st.pushCd <= 1e-9) {
          doPush(st, st.holding);
          st.pushCd += K.PUSH_INTERVAL;
        }
      }
      if (st.ropeDir !== 0) {
        var lim = ropeLimits(lv);
        var nl = clamp(st.L + st.ropeDir * K.ROPE_RATE * h, lim.min, lim.max);
        if (nl !== st.L) {
          // Angular momentum is kept, so shortening the rope speeds the lantern up.
          st.omega *= st.L / nl;
          st.L = nl;
        }
      }
      st.omega += (-(K.G / st.L) * Math.sin(st.theta) - K.DAMP * st.omega) * h;
      st.theta += st.omega * h;
      placeOnRope(st);

      var hitS = hazardAt(lv, st.x, st.y, K.R, st.t);
      if (hitS) { miss(st, hitS); return; }
      return;
    }

    if (st.state === 'fly') {
      var prevY = st.y;
      st.prevY = prevY;
      var gust = gustAt(lv, st.x, st.y);
      if (gust) { st.vx += gust.ax * h; st.vy += gust.ay * h; }
      st.vy += K.G * h;
      st.x += st.vx * h;
      st.y += st.vy * h;

      // Landing on the dock: the lantern bottom crosses the deck top while falling.
      var tg = lv.target;
      var tx = dockX(tg, st.t);
      var top = tg.y;
      if (st.vy > 0 && prevY + K.R <= top + 2 && st.y + K.R >= top && Math.abs(st.x - tx) <= tg.w / 2 - 5) {
        land(st);
        return;
      }

      // Catch by the next pivot rope.
      var ni = st.pivot + 1;
      if (ni < lv.pivots.length) {
        var p2 = lv.pivots[ni];
        var dx = st.x - p2.x, dy = st.y - p2.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d <= K.CATCH_R && d > 4 && dy > -6) {
          var th = Math.atan2(dx, dy);
          var nx = Math.cos(th), ny = Math.sin(th);
          var nw = (st.vx * nx - st.vy * ny) / d;
          st.pivot = ni;
          st.theta = th;
          st.L = d;
          st.omega = clamp(nw, -K.MAX_OMEGA, K.MAX_OMEGA);
          st.state = 'swing';
          st.holding = 0;
          st.ropeDir = 0;
          st.catches++;
          placeOnRope(st);
          st.events.push({ k: 'catch', pivot: ni });
          return;
        }
      }

      var hit = hazardAt(lv, st.x, st.y, K.R, st.t);
      if (hit) { miss(st, hit); return; }
      if (st.y - 2 >= K.WATER_Y) { st.y = K.WATER_Y; miss(st, 'water'); return; }
      if (st.x < -140 || st.x > 1420 || st.y > 900) { miss(st, 'bounds'); return; }
    }
  }

  function step(st, dt) {
    if (!(dt > 0)) return;
    st.t += dt;
    var remaining = dt;
    var guard = 0;
    while (remaining > 1e-9 && guard++ < 64) {
      if (st.state !== 'swing' && st.state !== 'fly') break;
      var h = Math.min(remaining, K.SUB);
      remaining -= h;
      stepSub(st, h);
    }
    if (st.state === 'dead') {
      st.deadT -= dt;
      if (st.deadT <= 1e-9) resetLantern(st);
    }
  }

  // Where would the lantern land if the rope were let go right now?
  function predict(st, level) {
    var x = st.x, y = st.y, vx, vy, t = st.t;
    if (st.state === 'swing') {
      vx = st.omega * st.L * Math.cos(st.theta);
      vy = -st.omega * st.L * Math.sin(st.theta);
    } else {
      vx = st.vx; vy = st.vy;
    }
    var dockY = level.target.y;
    var h = 1 / 60, prevY = y;
    for (var i = 0; i < 260; i++) {
      var g = gustAt(level, x, y);
      if (g) { vx += g.ax * h; vy += g.ay * h; }
      vy += K.G * h;
      x += vx * h; y += vy * h; t += h;
      if (vy > 0 && prevY <= dockY && y >= dockY) return { x: x, t: t, hitTarget: true };
      if (y >= K.WATER_Y + 2) return { x: x, t: t, hitTarget: false };
      if (x < -200 || x > 1500 || y > 900) return { x: x, t: t, hitTarget: false };
      prevY = y;
    }
    return { x: x, t: t, hitTarget: false };
  }

  // ---------------------------------------------------------------------------
  // 3. Solver — beam search over discrete ticks
  // ---------------------------------------------------------------------------

  function stateKey(st) {
    return st.state + '|' + st.pivot + '|' + Math.round(st.theta * 16) + '|' + Math.round(st.omega * 4) +
      '|' + Math.round(st.L / 12) + '|' + st.holding;
  }

  function heuristic(st) {
    if (st.state === 'won') return 0;
    var lv = st.level;
    var p = predict(st, lv);
    var tx = dockX(lv.target, p.t);
    var err = Math.abs(p.x - tx);
    var half = lv.target.w / 2 - 8;
    var d = Math.max(0, err - half * 0.6);
    // A two-pivot level with the second rope still ahead gets a small guide term
    // so the beam keeps flights that head for the catch point.
    if (lv.pivots.length > 1 && st.pivot + 1 < lv.pivots.length && st.state === 'fly') {
      var p2 = lv.pivots[st.pivot + 1];
      var dx = st.x - p2.x, dy = st.y - p2.y;
      d = Math.min(d, Math.abs(Math.sqrt(dx * dx + dy * dy) - K.CATCH_R * 0.6) + 30);
    }
    return d;
  }

  function solverActions(st, maxPushes) {
    if (st.state === 'swing') {
      if (st.holding !== 0) return ['none', 'release'];
      var a = ['none'];
      if (st.pushes < maxPushes) { a.push('R', 'L'); }
      var lim = ropeLimits(st.level);
      if (st.L > lim.min + 1) a.push('short');
      if (st.L < lim.max - 1) a.push('long');
      return a;
    }
    if (st.state === 'fly') return ['none'];
    return [];
  }

  function applyAction(st, act, dt) {
    st.ropeDir = 0;
    if (act === 'R') pressDown(st, 1);
    else if (act === 'L') pressDown(st, -1);
    else if (act === 'release') letGo(st);
    else if (act === 'short') setRopeDir(st, -1);
    else if (act === 'long') setRopeDir(st, 1);
    step(st, dt);
    st.ropeDir = 0;
  }

  /* opts: { maxPushes, maxT, beam, pushWeight, stopAfterWin }
     Returns { cleared, pushes, ticks, actions, states: [...] } (actions per tick). */
  function solve(level, opts) {
    opts = opts || {};
    var dt = K.TICK;
    var maxTicks = Math.round((opts.maxT || 14) / dt);
    var maxPushes = opts.maxPushes == null ? (level.par || 8) : opts.maxPushes;
    var BEAM = opts.beam || 340;
    var PW = opts.pushWeight || 70;
    var minPivot = opts.minPivot || 0;

    var s0 = createState(level);
    s0.events.length = 0;
    var beam = [{ st: s0, plan: [] }];
    var best = null;

    for (var tick = 0; tick < maxTicks && beam.length; tick++) {
      var next = new Map();
      for (var i = 0; i < beam.length; i++) {
        var node = beam[i];
        var acts = solverActions(node.st, maxPushes);
        for (var j = 0; j < acts.length; j++) {
          var act = acts[j];
          var st = cloneState(node.st);
          applyAction(st, act, dt);
          st.events.length = 0;
          var plan = node.plan.concat(act);
          if (st.pushes > maxPushes) continue;
          if (st.state === 'won') {
            if (st.pivot < minPivot) continue;
            if (!best || st.pushes < best.pushes || (st.pushes === best.pushes && plan.length < best.actions.length)) {
              best = { cleared: true, pushes: st.pushes, ticks: tick + 1, actions: plan, pivotsUsed: st.pivot + 1, catches: st.catches };
            }
            continue;
          }
          if (st.state !== 'swing' && st.state !== 'fly') continue;
          var key = stateKey(st);
          var prev = next.get(key);
          if (!prev || st.pushes < prev.st.pushes || (st.pushes === prev.st.pushes && st.state === 'swing' && prev.st.state === 'fly')) {
            next.set(key, {
              st: st, plan: plan,
              f: heuristic(st) + PW * st.pushes
            });
          }
        }
      }
      if (best && opts.stopAfterWin) break;
      var arr = Array.from(next.values());
      arr.sort(function (a, b) { return a.f - b.f; });
      if (arr.length > BEAM) arr.length = BEAM;
      beam = arr;
    }

    if (best) {
      // Replay the plan to produce the state trace (used by tests and screenshots).
      var trace = [];
      var rs = createState(level);
      rs.events.length = 0;
      for (var k = 0; k < best.actions.length; k++) {
        applyAction(rs, best.actions[k], dt);
        rs.events.length = 0;
        trace.push({ t: (k + 1) * dt, x: rs.x, y: rs.y, state: rs.state, pivot: rs.pivot, pushes: rs.pushes, L: rs.L, omega: rs.omega, theta: rs.theta });
      }
      best.trace = trace;
      return best;
    }
    return { cleared: false, pushes: -1, ticks: 0, actions: [], trace: [] };
  }

  function starsFor(used) {
    if (used <= 1) return 3;
    if (used === 2) return 2;
    return 1;
  }

  // ---------------------------------------------------------------------------
  // 4. Sound (WebAudio, synthesized)
  // ---------------------------------------------------------------------------

  var Sound = {
    ctx: null, master: null, noise: null, muted: false, failed: false,

    init: function () {
      if (this.ctx || this.failed) return;
      try {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) { this.failed = true; return; }
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.8;
        this.master.connect(this.ctx.destination);
        var len = Math.floor(this.ctx.sampleRate * 1.0);
        var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        var data = buf.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noise = buf;
      } catch (e) { this.failed = true; }
    },

    resume: function () {
      if (!this.ctx) this.init();
      if (this.ctx && this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (e) { /* ignore */ }
      }
    },

    setMuted: function (m) {
      this.muted = !!m;
      if (this.master) {
        try { this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02); } catch (e) { /* ignore */ }
      }
    },

    _tone: function (type, f0, f1, dur, gain, delay) {
      if (!this.ctx || this.muted) return;
      try {
        var t = this.ctx.currentTime + (delay || 0);
        var o = this.ctx.createOscillator();
        var g = this.ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(this.master);
        o.start(t); o.stop(t + dur + 0.05);
      } catch (e) { /* ignore */ }
    },

    _noise: function (f0, f1, q, dur, gain, delay) {
      if (!this.ctx || this.muted || !this.noise) return;
      try {
        var t = this.ctx.currentTime + (delay || 0);
        var src = this.ctx.createBufferSource();
        src.buffer = this.noise;
        var f = this.ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.Q.value = q;
        f.frequency.setValueAtTime(f0, t);
        f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
        var g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.03, dur * 0.25));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f); f.connect(g); g.connect(this.master);
        src.start(t, Math.random() * 0.4); src.stop(t + dur + 0.05);
      } catch (e) { /* ignore */ }
    },

    thump: function (correct) {
      this._tone('sine', 150, 62, 0.14, correct === false ? 0.16 : 0.3, 0);
      this._noise(240, 110, 1.0, 0.08, correct === false ? 0.05 : 0.1, 0);
    },
    whoosh: function () {
      this._noise(420, 2400, 1.3, 0.32, 0.2, 0);
      this._tone('sine', 380, 720, 0.12, 0.06, 0);
    },
    chime: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      for (var i = 0; i < notes.length; i++) {
        this._tone('sine', notes[i], notes[i] * 0.998, 1.1 - i * 0.08, 0.11, i * 0.075);
        this._tone('triangle', notes[i] * 2, notes[i] * 2, 0.4, 0.025, i * 0.075);
      }
      this._noise(1800, 900, 2.0, 0.5, 0.04, 0);
    },
    missSplash: function (cause) {
      this._tone('sine', 120, 58, 0.55, 0.28, 0);
      this._tone('triangle', 86, 52, 0.7, 0.14, 0.02);
      if (cause !== 'bounds') this._noise(900, 220, 0.8, 0.4, 0.14, 0.02);
    },
    catchRope: function () {
      this._tone('triangle', 300, 180, 0.12, 0.14, 0);
      this._noise(1400, 600, 1.5, 0.1, 0.08, 0);
    },
    ui: function () {
      this._tone('sine', 620, 760, 0.07, 0.06, 0);
    }
  };

  // ---------------------------------------------------------------------------
  // 5. Save data
  // ---------------------------------------------------------------------------

  var SAVE_KEY = 'swingwater.save.v1';
  var MUTE_KEY = 'swingwater.muted';

  function defaultSave() {
    return { unlocked: 1, stars: {}, best: {}, endlessBest: 0 };
  }

  function readSave() {
    var s = defaultSave();
    try {
      var raw = global.localStorage && global.localStorage.getItem(SAVE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          s.unlocked = clamp(parseInt(p.unlocked, 10) || 1, 1, 25);
          s.stars = p.stars && typeof p.stars === 'object' ? p.stars : {};
          s.best = p.best && typeof p.best === 'object' ? p.best : {};
          s.endlessBest = parseInt(p.endlessBest, 10) || 0;
        }
      }
    } catch (e) { /* storage can be blocked */ }
    return s;
  }

  function writeSave(s) {
    try { global.localStorage && global.localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }

  function readMuted() {
    try { return global.localStorage && global.localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; }
  }

  function writeMuted(m) {
    try { global.localStorage && global.localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  function endlessUnlocked(save) {
    return !!(save.stars && save.stars[25] > 0);
  }

  var isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  var LEVELS = global.SWINGWATER_LEVELS || [];

  // Public API for the solver, the tests and the other two scripts.
  global.Swingwater = {
    K: K, COL: COL, TICK: K.TICK,
    clamp: clamp, rgbs: rgbs, lerp: lerp, dockX: dockX, logX: logX,
    createState: createState, cloneState: cloneState, step: step,
    pressDown: pressDown, letGo: letGo, releaseRope: releaseRope, setRopeDir: setRopeDir,
    predict: predict, solve: solve, heuristic: heuristic, starsFor: starsFor,
    hazardAt: hazardAt, gustAt: gustAt,
    isBrowser: isBrowser, LEVELS: LEVELS, Sound: Sound,
    defaultSave: defaultSave, readSave: readSave, writeSave: writeSave,
    readMuted: readMuted, writeMuted: writeMuted, endlessUnlocked: endlessUnlocked
  };
})(typeof window !== 'undefined' ? window : globalThis);
