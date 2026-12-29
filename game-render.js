/* Swingwater — canvas art: sea, sky, pivots, rocks, docks, lantern (game-render.js).

   Reads the shared runtime in SW.rt. Every pixel is drawn in code on canvas.
   No image files, no web fonts, no external libraries. */
(function (global) {
  'use strict';

  var SW = global.Swingwater;
  var K = SW.K, COL = SW.COL, clamp = SW.clamp, rgbs = SW.rgbs, lerp = SW.lerp;
  var dockX = SW.dockX, logX = SW.logX, Sound = SW.Sound;
  var readSave = SW.readSave, readMuted = SW.readMuted;
  var isBrowser = SW.isBrowser;
  var R = SW.rt;
  var app = R.app, fx = R.fx;

  var STARS = [];
  (function () {
    var seed = 20261229;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 110; i++) {
      STARS.push({ x: rnd(), y: rnd(), r: 0.5 + rnd() * 1.3, p: rnd() * 6.28, sp: 0.4 + rnd() * 1.2, b: 0.25 + rnd() * 0.55 });
    }
  })();

  var AMBIENT_LEVEL = {
    pivots: [{ x: 1015, y: 165 }], rope: 215,
    target: { x: 1110, y: 532, w: 120 }, obstacles: []
  };

  function roundRect(c, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  function drawBackground(t) {
    var v = app.view, w = v.w, h = v.h, s = v.s;
    var camX = app.screen === 'play' ? app.camX : (K.W - v.viewW) / 2;
    var hy = Math.min(h, K.WATER_Y * s);

    // sky
    var sky = R.ctx.createLinearGradient(0, 0, 0, Math.max(hy, 1));
    sky.addColorStop(0, '#050915');
    sky.addColorStop(0.45, '#0a1024');
    sky.addColorStop(1, '#12203f');
    R.ctx.fillStyle = sky;
    R.ctx.fillRect(0, 0, w, hy + 1);

    // stars
    var starShift = camX * s * 0.03;
    for (var i = 0; i < STARS.length; i++) {
      var st = STARS[i];
      var sx = ((st.x * w * 1.2 - starShift) % (w + 40) + (w + 40)) % (w + 40) - 20;
      var sy = st.y * hy * 0.82;
      if (st.y > 0.9) continue;
      var a = st.b * (0.55 + 0.45 * Math.sin(t * st.sp + st.p));
      R.ctx.fillStyle = rgbs(COL.pale, a.toFixed(3));
      R.ctx.beginPath();
      R.ctx.arc(sx, sy, st.r * Math.max(0.7, s), 0, 6.2832);
      R.ctx.fill();
    }

    // moon (pale crescent)
    if (hy > 120 * s) {
      var mx = w * 0.8 - camX * s * 0.04, my = Math.min(hy * 0.24, h * 0.3), mr = 30 * Math.max(s, 0.7);
      var mg = R.ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 5.2);
      mg.addColorStop(0, rgbs(COL.pale, 0.14));
      mg.addColorStop(1, rgbs(COL.pale, 0));
      R.ctx.fillStyle = mg;
      R.ctx.beginPath(); R.ctx.arc(mx, my, mr * 5.2, 0, 6.2832); R.ctx.fill();
      R.ctx.fillStyle = '#d7ebff';
      R.ctx.beginPath(); R.ctx.arc(mx, my, mr, 0, 6.2832); R.ctx.fill();
      R.ctx.fillStyle = '#0a1024';
      R.ctx.beginPath(); R.ctx.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.92, 0, 6.2832); R.ctx.fill();
    }

    // thin cloud streaks
    R.ctx.lineWidth = 1;
    for (var c = 0; c < 4; c++) {
      var cy = hy * (0.3 + c * 0.13);
      var cw = w * (0.22 + 0.07 * c);
      var cx = ((c * 0.31 + t * 0.004 * (1 + c * 0.3)) % 1.3 - 0.15) * w - camX * s * 0.06;
      R.ctx.strokeStyle = rgbs(COL.pale, 0.05);
      R.ctx.beginPath();
      R.ctx.moveTo(cx, cy);
      R.ctx.quadraticCurveTo(cx + cw * 0.5, cy - 6 * s, cx + cw, cy);
      R.ctx.stroke();
    }

    // sea
    if (hy < h) {
      var sea = R.ctx.createLinearGradient(0, hy, 0, h);
      sea.addColorStop(0, '#122443');
      sea.addColorStop(0.18, '#0c1933');
      sea.addColorStop(1, '#050a17');
      R.ctx.fillStyle = sea;
      R.ctx.fillRect(0, hy, w, h - hy);

      // horizon glow
      var hg = R.ctx.createLinearGradient(0, hy - 26 * s, 0, hy + 10 * s);
      hg.addColorStop(0, rgbs(COL.cyan, 0));
      hg.addColorStop(0.75, rgbs(COL.cyan, 0.09));
      hg.addColorStop(1, rgbs(COL.cyan, 0));
      R.ctx.fillStyle = hg;
      R.ctx.fillRect(0, hy - 26 * s, w, 36 * s);
      R.ctx.strokeStyle = rgbs(COL.pale, 0.22);
      R.ctx.lineWidth = 1;
      R.ctx.beginPath(); R.ctx.moveTo(0, hy + 0.5); R.ctx.lineTo(w, hy + 0.5); R.ctx.stroke();

      // parallax wave lines
      for (var k = 0; k < 5; k++) {
        var base = (K.WATER_Y + 12 + k * 32) * s;
        if (base > h + 8) break;
        var amp = (2.2 + k * 1.5) * s;
        var par = camX * s * (0.1 + k * 0.09);
        var freq = 0.012 / s;
        var spd = 0.5 + k * 0.22;
        var stepX = Math.max(10, 18 * s);
        R.ctx.beginPath();
        for (var x = -stepX; x <= w + stepX; x += stepX) {
          var wx = x + par;
          var yy = base + Math.sin(wx * freq + t * spd + k * 1.7) * amp + Math.sin(wx * freq * 0.37 - t * spd * 0.6 + k * 2.3) * amp * 0.8;
          if (x === -stepX) R.ctx.moveTo(x, yy); else R.ctx.lineTo(x, yy);
        }
        R.ctx.strokeStyle = rgbs(COL.pale, (0.13 - k * 0.02).toFixed(3));
        R.ctx.lineWidth = Math.max(1, 1.3 * s);
        R.ctx.stroke();
      }

      // moon shimmer
      var shimmerX = w * 0.8 - camX * s * 0.04;
      if (shimmerX > -60 && shimmerX < w + 60) {
        for (var m = 0; m < 9; m++) {
          var ly = hy + (10 + m * 22 + (m % 2) * 6) * s;
          if (ly > h) break;
          var lw = (26 - m * 1.6 + Math.sin(t * 1.3 + m) * 8) * s;
          var lx = shimmerX + Math.sin(t * 0.7 + m * 1.9) * 10 * s;
          R.ctx.strokeStyle = rgbs(COL.pale, Math.max(0, 0.14 - m * 0.013).toFixed(3));
          R.ctx.lineWidth = Math.max(1, 1.6 * s);
          R.ctx.beginPath(); R.ctx.moveTo(lx - lw, ly); R.ctx.lineTo(lx + lw, ly); R.ctx.stroke();
        }
      }
    }

    // vignette
    var vg = R.ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.5, Math.max(w, h) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(2,4,12,0.5)');
    R.ctx.fillStyle = vg;
    R.ctx.fillRect(0, 0, w, h);
  }

  function drawPivot(px, py, idx, active, t) {
    // mast up to the top of the screen
    R.ctx.strokeStyle = rgbs(COL.pale, 0.2);
    R.ctx.lineWidth = 2;
    R.ctx.beginPath(); R.ctx.moveTo(px, -20); R.ctx.lineTo(px, py - 4); R.ctx.stroke();
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.18);
    R.ctx.lineWidth = 6;
    R.ctx.beginPath(); R.ctx.moveTo(px, -20); R.ctx.lineTo(px, py - 4); R.ctx.stroke();
    // bracket
    R.ctx.strokeStyle = rgbs(COL.pale, 0.45);
    R.ctx.lineWidth = 1.6;
    R.ctx.beginPath(); R.ctx.moveTo(px - 13, py + 12); R.ctx.lineTo(px, py - 10); R.ctx.lineTo(px + 13, py + 12); R.ctx.stroke();
    // ring
    var pulse = active ? 0.75 + 0.25 * Math.sin(t * 4) : 0.45;
    R.ctx.strokeStyle = rgbs(COL.cyan, pulse);
    R.ctx.lineWidth = 2.4;
    R.ctx.beginPath(); R.ctx.arc(px, py, 6.5, 0, 6.2832); R.ctx.stroke();
    R.ctx.fillStyle = active ? '#bff0ff' : 'rgba(160,205,255,0.5)';
    R.ctx.beginPath(); R.ctx.arc(px, py, 2.2, 0, 6.2832); R.ctx.fill();
  }

  function drawSpire(o, t) {
    var by = K.WATER_Y + K.SPIRE_BASE;
    var half = o.w / 2;
    var g = R.ctx.createLinearGradient(0, o.top, 0, by);
    g.addColorStop(0, '#1a2d52');
    g.addColorStop(0.5, '#10203c');
    g.addColorStop(1, '#0a1428');
    R.ctx.beginPath();
    R.ctx.moveTo(o.x, o.top);
    R.ctx.lineTo(o.x - half * 0.42, o.top + (by - o.top) * 0.34);
    R.ctx.lineTo(o.x - half * 0.62, o.top + (by - o.top) * 0.36);
    R.ctx.lineTo(o.x - half, by);
    R.ctx.lineTo(o.x + half, by);
    R.ctx.lineTo(o.x + half * 0.66, o.top + (by - o.top) * 0.42);
    R.ctx.lineTo(o.x + half * 0.4, o.top + (by - o.top) * 0.4);
    R.ctx.closePath();
    R.ctx.fillStyle = g;
    R.ctx.fill();
    R.ctx.strokeStyle = rgbs(COL.pale, 0.5);
    R.ctx.lineWidth = 1.7;
    R.ctx.lineJoin = 'round';
    R.ctx.stroke();
    // ridge highlight
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.22);
    R.ctx.lineWidth = 1.2;
    R.ctx.beginPath();
    R.ctx.moveTo(o.x - 1.5, o.top + 10);
    R.ctx.lineTo(o.x - half * 0.24, o.top + (by - o.top) * 0.55);
    R.ctx.lineTo(o.x - half * 0.46, by - 8);
    R.ctx.stroke();
    // water ripple at the base
    var rp = 0.5 + 0.5 * Math.sin(t * 1.4 + o.x * 0.02);
    R.ctx.strokeStyle = rgbs(COL.pale, 0.14 + rp * 0.08);
    R.ctx.lineWidth = 1.3;
    R.ctx.beginPath();
    R.ctx.ellipse(o.x, K.WATER_Y + 3, half + 12 + rp * 6, 4.5, 0, 0, 6.2832);
    R.ctx.stroke();
  }

  function drawLog(o, t) {
    var x = logX(o, t) - o.w / 2, y = o.y;
    var h = o.h, w = o.w;
    // ripple
    R.ctx.strokeStyle = rgbs(COL.pale, 0.14);
    R.ctx.lineWidth = 1.3;
    R.ctx.beginPath();
    R.ctx.ellipse(x + w / 2, y + h * 0.72, w * 0.62, 5, 0, 0, 6.2832);
    R.ctx.stroke();
    var g = R.ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#1d3157');
    g.addColorStop(1, '#0e1b34');
    roundRect(R.ctx, x, y, w, h, h / 2);
    R.ctx.fillStyle = g;
    R.ctx.fill();
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.5);
    R.ctx.lineWidth = 1.7;
    R.ctx.stroke();
    // end rings
    R.ctx.strokeStyle = rgbs(COL.pale, 0.35);
    R.ctx.lineWidth = 1.2;
    R.ctx.beginPath(); R.ctx.ellipse(x + 8, y + h / 2, 4, h * 0.32, 0, 0, 6.2832); R.ctx.stroke();
    R.ctx.beginPath(); R.ctx.ellipse(x + w - 8, y + h / 2, 4, h * 0.32, 0, 0, 6.2832); R.ctx.stroke();
    // grain
    R.ctx.strokeStyle = rgbs(COL.pale, 0.12);
    R.ctx.beginPath(); R.ctx.moveTo(x + 16, y + h * 0.45); R.ctx.lineTo(x + w - 18, y + h * 0.45); R.ctx.stroke();
    // stub branch
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.42);
    R.ctx.beginPath(); R.ctx.moveTo(x + w * 0.55, y + 1); R.ctx.lineTo(x + w * 0.6, y - 7); R.ctx.stroke();
  }

  function drawGust(o, t) {
    var ax = o.ax || 0, ay = o.ay || 0;
    var mag = Math.sqrt(ax * ax + ay * ay) || 1;
    var dx = ax / mag, dy = ay / mag;
    R.ctx.save();
    R.ctx.beginPath();
    R.ctx.rect(o.x, o.y, o.w, o.h);
    R.ctx.clip();
    // soft air volume: fades out toward the edges so it never reads as a solid box
    var gcx = o.x + o.w / 2, gcy = o.y + o.h / 2;
    var g = R.ctx.createRadialGradient(gcx, gcy, 0, gcx, gcy, Math.max(o.w, o.h) * 0.62);
    g.addColorStop(0, rgbs(COL.cyan, 0.085));
    g.addColorStop(0.55, rgbs(COL.cyan, 0.045));
    g.addColorStop(1, rgbs(COL.cyan, 0));
    R.ctx.fillStyle = g;
    R.ctx.fillRect(o.x, o.y, o.w, o.h);

    // flowing streaks
    var across = 7;
    R.ctx.lineCap = 'round';
    for (var i = 0; i < across; i++) {
      var u = (i + 0.5) / across;
      // (streaks are clipped to the gust area and fade in and out along their path)
      var bx = dx !== 0 ? lerp(o.x, o.x + o.w, u) : lerp(o.x, o.x + o.w, 0.15 + 0.7 * ((i * 0.37) % 1));
      var by = dy !== 0 ? lerp(o.y, o.y + o.h, u) : lerp(o.y, o.y + o.h, 0.15 + 0.7 * ((i * 0.61) % 1));
      if (dx !== 0 && Math.abs(dx) < Math.abs(dy)) bx = lerp(o.x, o.x + o.w, 0.15 + 0.7 * ((i * 0.43 + 0.17) % 1));
      if (dy !== 0 && Math.abs(dy) < Math.abs(dx)) by = lerp(o.y, o.y + o.h, 0.15 + 0.7 * ((i * 0.59 + 0.11) % 1));
      var len = 60 + (i % 3) * 26;
      var ph = ((t * 0.35 + i * 0.23) % 1);
      var travel = (0.4 + i * 0.13) * 90;
      var cx = bx + dx * (ph * travel - 30), cy = by + dy * (ph * travel - 30);
      var alpha = 0.34 * Math.sin(Math.PI * ph);
      R.ctx.strokeStyle = rgbs(COL.cyan, alpha.toFixed(3));
      R.ctx.lineWidth = 1.6;
      R.ctx.beginPath();
      R.ctx.moveTo(cx - dx * len / 2, cy - dy * len / 2);
      R.ctx.quadraticCurveTo(cx - dy * 12, cy + dx * 12, cx + dx * len / 2, cy + dy * len / 2);
      R.ctx.stroke();
    }
    R.ctx.restore();

    // dashed boundary
    R.ctx.save();
    R.ctx.setLineDash([7, 9]);
    R.ctx.lineDashOffset = -t * 26;
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.2);
    R.ctx.lineWidth = 1.2;
    roundRect(R.ctx, o.x, o.y, o.w, o.h, 16);
    R.ctx.stroke();
    R.ctx.restore();

    // arrow hints at the entry edge (opposite the wind)
    var ex = o.x + o.w / 2 - dx * (o.w / 2 - 22);
    var ey = o.y + o.h / 2 - dy * (o.h / 2 - 22);
    for (var k = 0; k < 2; k++) {
      var ox = ex + (k === 0 ? 0 : dx * 24), oy = ey + (k === 0 ? 0 : dy * 24);
      var px = -dy, py = dx;
      R.ctx.strokeStyle = rgbs(COL.cyan, 0.5 - k * 0.22);
      R.ctx.lineWidth = 2;
      R.ctx.beginPath();
      R.ctx.moveTo(ox - dx * 8 + px * 6, oy - dy * 8 + py * 6);
      R.ctx.lineTo(ox, oy);
      R.ctx.lineTo(ox - dx * 8 - px * 6, oy - dy * 8 - py * 6);
      R.ctx.stroke();
    }
  }

  function drawDock(tg, t, ghost) {
    var x = dockX(tg, t);
    var w = tg.w, top = tg.y, h = K.DOCK_H;
    R.ctx.save();
    if (ghost) R.ctx.globalAlpha = 0.35;

    // posts
    R.ctx.strokeStyle = rgbs(COL.pale, 0.3);
    R.ctx.lineWidth = 3;
    R.ctx.beginPath();
    R.ctx.moveTo(x - w / 2 + 14, top + h - 2); R.ctx.lineTo(x - w / 2 + 14, K.WATER_Y + 12);
    R.ctx.moveTo(x + w / 2 - 14, top + h - 2); R.ctx.lineTo(x + w / 2 - 14, K.WATER_Y + 12);
    R.ctx.stroke();

    // ripples
    var rp = 0.5 + 0.5 * Math.sin(t * 1.6 + x * 0.01);
    R.ctx.strokeStyle = rgbs(COL.pale, 0.12 + rp * 0.08);
    R.ctx.lineWidth = 1.3;
    R.ctx.beginPath(); R.ctx.ellipse(x, K.WATER_Y + 6, w * 0.58 + rp * 5, 5.5, 0, 0, 6.2832); R.ctx.stroke();

    // glow pad
    var pg = R.ctx.createRadialGradient(x, top, 4, x, top, w * 0.75);
    pg.addColorStop(0, rgbs(COL.cyan, 0.2));
    pg.addColorStop(1, rgbs(COL.cyan, 0));
    R.ctx.fillStyle = pg;
    R.ctx.beginPath(); R.ctx.ellipse(x, top, w * 0.75, 44, 0, 0, 6.2832); R.ctx.fill();

    // deck
    var g = R.ctx.createLinearGradient(0, top, 0, top + h);
    g.addColorStop(0, '#1a2d52');
    g.addColorStop(1, '#0e1b35');
    roundRect(R.ctx, x - w / 2, top, w, h, 5);
    R.ctx.fillStyle = g;
    R.ctx.fill();
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.62);
    R.ctx.lineWidth = 1.8;
    R.ctx.stroke();
    // planks
    R.ctx.strokeStyle = rgbs(COL.pale, 0.16);
    R.ctx.lineWidth = 1;
    for (var i = 1; i < 6; i++) {
      var px = x - w / 2 + (w * i) / 6;
      R.ctx.beginPath(); R.ctx.moveTo(px, top + 3); R.ctx.lineTo(px, top + h - 3); R.ctx.stroke();
    }

    // side posts with small lights
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      var sx = x + sgn * (w / 2 - 8);
      R.ctx.strokeStyle = rgbs(COL.pale, 0.55);
      R.ctx.lineWidth = 2;
      R.ctx.beginPath(); R.ctx.moveTo(sx, top); R.ctx.lineTo(sx, top - 24); R.ctx.stroke();
      R.ctx.fillStyle = rgbs(COL.cyan, 0.55 + 0.35 * Math.sin(t * 2.2 + sgn));
      R.ctx.beginPath(); R.ctx.arc(sx, top - 28, 3, 0, 6.2832); R.ctx.fill();
    }

    // landing pad ellipse
    var pulse = 0.6 + 0.4 * Math.sin(t * 3.2);
    R.ctx.strokeStyle = rgbs(COL.cyan, (0.45 + pulse * 0.4).toFixed(3));
    R.ctx.lineWidth = 2;
    R.ctx.beginPath(); R.ctx.ellipse(x, top + 1, w / 2 - 14, 6, 0, 0, 6.2832); R.ctx.stroke();
    R.ctx.strokeStyle = rgbs(COL.pale, 0.28);
    R.ctx.beginPath(); R.ctx.ellipse(x, top + 1, Math.max(2, w / 2 - 30 - pulse * 4), 3.4, 0, 0, 6.2832); R.ctx.stroke();

    // chevrons bobbing above the pad
    var bob = Math.sin(t * 2.6) * 3;
    for (var c = 0; c < 2; c++) {
      var cy = top - 34 - c * 11 + bob + c * bob * 0.4;
      R.ctx.strokeStyle = rgbs(COL.cyan, (0.7 - c * 0.3).toFixed(3));
      R.ctx.lineWidth = 2.4;
      R.ctx.lineJoin = 'round';
      R.ctx.lineCap = 'round';
      R.ctx.beginPath();
      R.ctx.moveTo(x - 9, cy);
      R.ctx.lineTo(x, cy + 8);
      R.ctx.lineTo(x + 9, cy);
      R.ctx.stroke();
    }
    R.ctx.restore();
  }

  function drawRope(px, py, lx, ly) {
    R.ctx.strokeStyle = rgbs(COL.cyan, 0.16);
    R.ctx.lineWidth = 6;
    R.ctx.beginPath(); R.ctx.moveTo(px, py); R.ctx.lineTo(lx, ly); R.ctx.stroke();
    R.ctx.strokeStyle = rgbs(COL.pale, 0.82);
    R.ctx.lineWidth = 1.9;
    R.ctx.beginPath(); R.ctx.moveTo(px, py); R.ctx.lineTo(lx, ly); R.ctx.stroke();
  }

  function drawLantern(x, y, rot, t, glowScale) {
    var gs = glowScale || 1;
    R.ctx.save();
    R.ctx.globalCompositeOperation = 'lighter';
    var gr = R.ctx.createRadialGradient(x, y, 2, x, y, 72 * gs);
    gr.addColorStop(0, rgbs(COL.amber, 0.42));
    gr.addColorStop(0.35, rgbs(COL.amber, 0.16));
    gr.addColorStop(1, rgbs(COL.amber, 0));
    R.ctx.fillStyle = gr;
    R.ctx.beginPath(); R.ctx.arc(x, y, 72 * gs, 0, 6.2832); R.ctx.fill();
    R.ctx.restore();

    R.ctx.save();
    R.ctx.translate(x, y);
    R.ctx.rotate(rot || 0);
    // handle ring
    R.ctx.strokeStyle = 'rgba(255,205,140,0.85)';
    R.ctx.lineWidth = 2;
    R.ctx.beginPath(); R.ctx.arc(0, -23, 4.5, 0, 6.2832); R.ctx.stroke();
    // cap
    R.ctx.fillStyle = '#2b1a0c';
    roundRect(R.ctx, -11, -19, 22, 6, 2);
    R.ctx.fill();
    R.ctx.strokeStyle = 'rgba(255,196,130,0.55)';
    R.ctx.lineWidth = 1.2;
    R.ctx.stroke();
    // glass body
    var bg = R.ctx.createLinearGradient(0, -13, 0, 13);
    bg.addColorStop(0, '#fff0d2');
    bg.addColorStop(0.45, '#ffc370');
    bg.addColorStop(1, '#ff8f34');
    roundRect(R.ctx, -9, -13, 18, 26, 4);
    R.ctx.fillStyle = bg;
    R.ctx.fill();
    R.ctx.strokeStyle = 'rgba(46,28,12,0.95)';
    R.ctx.lineWidth = 1.8;
    R.ctx.stroke();
    // frame bars
    R.ctx.strokeStyle = 'rgba(60,36,14,0.55)';
    R.ctx.lineWidth = 1.3;
    R.ctx.beginPath();
    R.ctx.moveTo(-3.5, -13); R.ctx.lineTo(-3.5, 13);
    R.ctx.moveTo(3.5, -13); R.ctx.lineTo(3.5, 13);
    R.ctx.stroke();
    // base
    R.ctx.fillStyle = '#2b1a0c';
    roundRect(R.ctx, -11, 12, 22, 5, 2);
    R.ctx.fill();
    R.ctx.strokeStyle = 'rgba(255,196,130,0.5)';
    R.ctx.lineWidth = 1.2;
    R.ctx.stroke();
    // flame
    R.ctx.fillStyle = 'rgba(255,250,232,0.95)';
    R.ctx.beginPath(); R.ctx.ellipse(0, 1, 2.6, 6.2, 0, 0, 6.2832); R.ctx.fill();
    R.ctx.restore();
  }

  function drawTrail(t) {
    for (var i = 0; i < fx.trail.length; i++) {
      var p = fx.trail[i];
      var a = Math.max(0, p.life / p.max);
      R.ctx.fillStyle = rgbs(COL.amber, (a * a * 0.5).toFixed(3));
      R.ctx.beginPath();
      R.ctx.arc(p.x, p.y, 2 + a * 9, 0, 6.2832);
      R.ctx.fill();
    }
  }

  function drawFx() {
    for (var i = 0; i < fx.rings.length; i++) {
      var r = fx.rings[i];
      if (r.delay > 0) continue;
      var k = 1 - Math.max(0, r.life / r.maxLife);
      var rad = Math.max(1, 8 + (r.max - 8) * (1 - Math.pow(1 - k, 2)));
      var a = Math.max(0, (1 - k)) * 0.8;
      R.ctx.strokeStyle = rgbs(r.col, a.toFixed(3));
      R.ctx.lineWidth = 2.4 - k * 1.2;
      R.ctx.beginPath();
      if (r.flat) R.ctx.ellipse(r.x, r.y + 2, rad, rad * 0.3, 0, 0, 6.2832);
      else R.ctx.arc(r.x, r.y, rad, 0, 6.2832);
      R.ctx.stroke();
    }
    for (var j = 0; j < fx.parts.length; j++) {
      var p = fx.parts[j];
      var la = Math.max(0, p.life / p.max);
      R.ctx.fillStyle = rgbs(p.col, (la * 0.9).toFixed(3));
      R.ctx.beginPath();
      if (p.grav > 200 && p.vy > 0) R.ctx.ellipse(p.x, p.y, p.size * 0.7, p.size * 1.5, 0, 0, 6.2832);
      else R.ctx.arc(p.x, p.y, p.size * (0.5 + la * 0.5), 0, 6.2832);
      R.ctx.fill();
    }
  }

  function drawScene(lv, st, t) {
    var i, o;

    // pivots behind the dock and obstacles
    for (i = 0; i < lv.pivots.length; i++) {
      drawPivot(lv.pivots[i].x, lv.pivots[i].y, i, st.state === 'swing' && st.pivot === i, t);
    }

    // gusts first (air), then dock and solid obstacles
    for (i = 0; i < (lv.obstacles || []).length; i++) {
      o = lv.obstacles[i];
      if (o.type === 'gust') drawGust(o, t);
    }

    // dock (with a ghost of where it was, if it moves)
    if (lv.target.range) {
      drawDock(lv.target, t - 0.45, true);
    }
    drawDock(lv.target, t, false);

    for (i = 0; i < (lv.obstacles || []).length; i++) {
      o = lv.obstacles[i];
      if (o.type === 'spire') drawSpire(o, t);
      else if (o.type === 'log') drawLog(o, t);
    }

    // rope and lantern
    drawTrail(t);
    var p = lv.pivots[st.pivot];
    if (st.state === 'swing') {
      drawRope(p.x, p.y, st.x, st.y);
      drawLantern(st.x, st.y, -st.theta, t, 1);
    } else if (st.state === 'fly') {
      drawLantern(st.x, st.y, clamp(st.vx / 900, -0.5, 0.5) + Math.sin(t * 6) * 0.05, t, 1.05);
    } else if (st.state === 'dead') {
      // lantern fell; draw a dim ghost where it is
    } else if (st.state === 'won') {
      drawLantern(st.x, st.y, Math.sin(t * 5) * 0.08, t, 1.5);
    }
    drawFx();

    // pivot index hint: small dots under each pivot
    if (lv.pivots.length > 1) {
      for (i = 0; i < lv.pivots.length; i++) {
        R.ctx.fillStyle = rgbs(st.pivot === i ? COL.cyan : COL.pale, st.pivot === i ? 0.9 : 0.3);
        R.ctx.beginPath();
        R.ctx.arc(lv.pivots[i].x, lv.pivots[i].y - 22, 2.6, 0, 6.2832);
        R.ctx.fill();
      }
    }
  }

  function ambientTheta(t) {
    return 0.62 * Math.sin(t * 1.15) + 0.1 * Math.sin(t * 2.05);
  }

  function drawAmbient(t) {
    var lv = AMBIENT_LEVEL;
    var p = lv.pivots[0];

    // analytic fading trail
    R.ctx.save();
    R.ctx.globalCompositeOperation = 'lighter';
    for (var i = 18; i >= 1; i--) {
      var tt = t - i * 0.022;
      var th = ambientTheta(tt);
      var x = p.x + lv.rope * Math.sin(th), y = p.y + lv.rope * Math.cos(th);
      var a = (1 - i / 19) * 0.22;
      R.ctx.fillStyle = rgbs(COL.amber, a.toFixed(3));
      R.ctx.beginPath(); R.ctx.arc(x, y, 2 + (1 - i / 19) * 7, 0, 6.2832); R.ctx.fill();
    }
    R.ctx.restore();

    drawPivot(p.x, p.y, 0, true, t);
    drawDock(lv.target, t, false);
    var th = ambientTheta(t);
    var lx = p.x + lv.rope * Math.sin(th), ly = p.y + lv.rope * Math.cos(th);
    drawRope(p.x, p.y, lx, ly);
    drawLantern(lx, ly, -th, t, 1.1);
  }

  function render(t) {
    if (!R.ctx) return;
    var v = app.view;
    R.ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    R.ctx.clearRect(0, 0, v.w, v.h);
    drawBackground(t);
    var camX = app.screen === 'play' ? app.camX : (K.W - v.viewW) / 2;
    R.ctx.save();
    R.ctx.translate(-camX * v.s, 0);
    R.ctx.scale(v.s, v.s);
    if (app.screen === 'play' && app.level && app.st) drawScene(app.level, app.st, t);
    else drawAmbient(t);
    R.ctx.restore();
    if (app.screen === 'play') drawEdgeMarkers(t);
  }

  // Chevron markers at the screen edge when the dock or the lantern is off screen
  // (only happens on narrow portrait screens, where the view follows the lantern).
  function drawEdgeMarkers(t) {
    var v = app.view, st = app.st, lv = app.level;
    if (!st || !lv) return;
    var pulse = 0.65 + 0.35 * Math.sin(t * 4);

    var tx = (dockX(lv.target, st.t) - app.camX) * v.s;
    if (tx < -8 || tx > v.w + 8) {
      var right = tx > v.w;
      var mx = right ? v.w - 24 : 24;
      var my = clamp(K.DOCK_Y * v.s - 26 * v.s, 80, v.h - 110);
      R.ctx.save();
      R.ctx.strokeStyle = rgbs(COL.cyan, (0.55 + 0.4 * pulse).toFixed(3));
      R.ctx.lineWidth = 2.6;
      R.ctx.lineJoin = 'round';
      R.ctx.lineCap = 'round';
      R.ctx.beginPath();
      if (right) { R.ctx.moveTo(mx - 6, my - 9); R.ctx.lineTo(mx + 4, my); R.ctx.lineTo(mx - 6, my + 9); }
      else { R.ctx.moveTo(mx + 6, my - 9); R.ctx.lineTo(mx - 4, my); R.ctx.lineTo(mx + 6, my + 9); }
      R.ctx.stroke();
      R.ctx.globalAlpha = 0.55;
      R.ctx.beginPath(); R.ctx.moveTo(mx - 11, my + 20); R.ctx.lineTo(mx + 11, my + 20); R.ctx.stroke();
      R.ctx.restore();
    }

    var lx = (st.x - app.camX) * v.s;
    if ((lx < -8 || lx > v.w + 8) && (st.state === 'swing' || st.state === 'fly')) {
      var rightL = lx > v.w;
      var lmx = rightL ? v.w - 24 : 24;
      var lmy = clamp(st.y * v.s, 90, v.h - 130);
      R.ctx.save();
      R.ctx.fillStyle = rgbs(COL.amber, (0.55 + 0.35 * pulse).toFixed(3));
      R.ctx.beginPath();
      if (rightL) { R.ctx.moveTo(lmx + 7, lmy); R.ctx.lineTo(lmx - 4, lmy - 8); R.ctx.lineTo(lmx - 4, lmy + 8); }
      else { R.ctx.moveTo(lmx - 7, lmy); R.ctx.lineTo(lmx + 4, lmy - 8); R.ctx.lineTo(lmx + 4, lmy + 8); }
      R.ctx.closePath();
      R.ctx.fill();
      R.ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Browser boot + exports
  // ---------------------------------------------------------------------------

  function boot() {
    // boot runs once: bind the DOM, then start the frame loop.

    R.canvas = SW.ui.$('game');
    if (!R.canvas) return;
    R.ctx = R.canvas.getContext('2d');
    R.dom = {
      screenStart: SW.ui.$('screen-start'), screenLevels: SW.ui.$('screen-levels'),
      btnPlay: SW.ui.$('btn-play'), btnLevels: SW.ui.$('btn-levels'), btnMute: SW.ui.$('btn-mute'), btnBack: SW.ui.$('btn-back'),
      startInfo: SW.ui.$('start-info'), endlessNote: SW.ui.$('endless-note'),
      levelsGrid: SW.ui.$('levels-grid'), levelsSummary: SW.ui.$('levels-summary'),
      endlessCard: SW.ui.$('endless-card'), endlessText: SW.ui.$('endless-text'),
      hud: SW.ui.$('hud'), hudLevel: SW.ui.$('hud-level'), hudName: SW.ui.$('hud-name'), hudLamps: SW.ui.$('hud-lamps'),
      hudPushes: SW.ui.$('hud-pushes'), hudBest: SW.ui.$('hud-best'),
      hudPause: SW.ui.$('hud-pause'), hudMute: SW.ui.$('hud-mute'), hudRestart: SW.ui.$('hud-restart'),
      ropeBtns: SW.ui.$('rope-btns'), btnShorten: SW.ui.$('btn-shorten'), btnLengthen: SW.ui.$('btn-lengthen'),
      hint: SW.ui.$('hint'), overlay: SW.ui.$('overlay')
    };

    app.manual = !!(global.__SW_MANUAL__ || /[?&]manual=1/.test(location.search || ''));
    app.save = readSave();
    Sound.muted = readMuted();
    Sound.init();
    Sound.setMuted(Sound.muted);
    SW.ui.updateMuteButtons();

    SW.ui.bindUi();
    SW.ui.resize();
    SW.ui.showScreen('start');
    requestAnimationFrame(SW.ui.frame);
  }

  if (isBrowser) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  // Public API: used by the page, the solver in tests, and screenshot scripts.

  SW.render = render;
})(typeof window !== 'undefined' ? window : globalThis);
