/* Aero Intelligence — foreground sky layer (2D canvas over the WebGL sky, under all content).
   One job: give each atmospheric layer something to look at while the reader descends.
   - Deep space → exosphere: a dotted Earth centred on Taiwan, with STARLUX route arcs from Taoyuan.
     The camera zooms toward Taiwan as the reader descends (driven by Sky.layer - Sky.drift).
   - Every layer: its own residents (shooting stars, constellations, satellites, meteors, aurora sparks,
     airliners, a weather balloon, birds, fireflies) plus star dust that follows the pointer.
   Content never depends on this canvas. Reduced motion: one still frame, no residents. */
(function () {
  "use strict";
  const TAU = Math.PI * 2, D2R = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bell = (x, c, w) => 1 - ss(0, w, Math.abs(x - c)); // 1 at c, 0 beyond ±w
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Route arcs from Taoyuan (TPE). North America, Prague, Sydney and Auckland come from the strategy events
  // on the Strategy tab (sources S-JX-AA, S-JX-FY2025, S-JX-CALL-2026); Japan and Southeast Asia stand for the
  // regions named in the business-model canvas and are illustrative. planned = announced, not yet flown.
  const TPE = [25.08, 121.23];
  const ROUTES = [
    { c: "LAX", p: [33.94, -118.41] }, { c: "ONT", p: [34.06, -117.6] }, { c: "SFO", p: [37.62, -122.38] },
    { c: "SEA", p: [47.45, -122.31] }, { c: "PHX", p: [33.43, -112.01] }, { c: "PRG", p: [50.1, 14.26] },
    { c: "NRT", p: [35.77, 140.39] }, { c: "KIX", p: [34.43, 135.23] }, { c: "BKK", p: [13.69, 100.75] },
    { c: "SIN", p: [1.36, 103.99] }, { c: "SYD", p: [-33.94, 151.18], planned: true }, { c: "AKL", p: [-37.01, 174.79], planned: true },
  ];
  const PLANE = new Path2D("M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z");

  const FX = {
    ok: false, reduce: false, raf: 0, t0: performance.now(), last: 0, ptr: { x: -999, y: -999, on: false },
    init(canvas) {
      this.c = canvas; this.g = canvas.getContext("2d");
      if (!this.g) return;
      this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.prepLand(); this.prepRoutes();
      this.resize(); addEventListener("resize", () => { this.resize(); this.still(); });
      this.dust = Array.from({ length: 150 }, () => this.newDust(true));
      this.trail = []; this.streaks = []; this.sparks = []; this.puffs = [];
      this.nextStreak = 0; this.nextMeteor = 0;
      this.sats = [0, 1, 2].map((i) => ({ k: i, ph: Math.random(), sp: rnd(0.012, 0.02) * (i === 0 ? 0.7 : 1), y0: rnd(0.12, 0.45), big: i === 0 }));
      this.jets = [0, 1].map((i) => ({ ph: i * 0.5 + Math.random() * 0.2, sp: rnd(0.018, 0.026), y: rnd(0.16, 0.42), s: rnd(0.8, 1.15) }));
      this.flock = Array.from({ length: 9 }, (_, i) => ({ dx: (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 18, dy: Math.ceil(i / 2) * 11 + rnd(-3, 3), ph: rnd(0, TAU) }));
      this.flies = Array.from({ length: 36 }, () => ({ x: Math.random(), y: rnd(0.62, 0.98), ph: rnd(0, TAU), sp: rnd(0.4, 1) }));
      this.ok = true;
      if (!this.reduce) {
        addEventListener("pointermove", (e) => this.onPointer(e), { passive: true });
        addEventListener("pointerleave", () => { this.ptr.on = false; });
        document.addEventListener("visibilitychange", () => (document.hidden ? cancelAnimationFrame(this.raf) : this.loop()));
        this.loop();
      } else this.still();
    },
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, 1.5);
      this.W = innerWidth; this.H = innerHeight; this.dpr = dpr;
      this.c.width = Math.round(this.W * dpr); this.c.height = Math.round(this.H * dpr);
      this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    // ---------- state from the sky ----------
    L() { const S = window.Sky; return S ? clamp(S.layer - S.drift, 0, 8) : 8; },
    night() { return window.Sky ? Sky.night : 0; },
    // ---------- globe ----------
    prepLand() {
      const a = window.LAND_DOTS || new Int16Array(0), n = a.length / 3;
      this.land = { n, sl: new Float32Array(n), cl: new Float32Array(n), lon: new Float32Array(n), lv: new Uint8Array(n), tw: new Uint8Array(n) };
      for (let i = 0; i < n; i++) {
        const lat = a[i * 3] / 100, lon = a[i * 3 + 1] / 100;
        this.land.sl[i] = Math.sin(lat * D2R); this.land.cl[i] = Math.cos(lat * D2R); this.land.lon[i] = lon * D2R; this.land.lv[i] = a[i * 3 + 2];
        this.land.tw[i] = lat > 21.8 && lat < 25.4 && lon > 119.9 && lon < 122.1 ? 1 : 0;
      }
    },
    vec(lat, lon) { const la = lat * D2R, lo = lon * D2R; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; },
    prepRoutes() {
      const A = this.vec(TPE[0], TPE[1]);
      this.arcs = ROUTES.map((r, k) => {
        const B = this.vec(r.p[0], r.p[1]);
        const dot = clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1), om = Math.acos(dot), so = Math.sin(om);
        const pts = [];
        for (let i = 0; i <= 48; i++) {
          const f = i / 48, a = Math.sin((1 - f) * om) / so, b = Math.sin(f * om) / so, h = 1 + Math.sin(Math.PI * f) * (0.04 + om * 0.07);
          pts.push([(A[0] * a + B[0] * b) * h, (A[1] * a + B[1] * b) * h, (A[2] * a + B[2] * b) * h]);
        }
        return { ...r, pts, off: k * 0.137 };
      });
    },
    view(L, t) {
      // camera keyframes by layer (8 deep space … 5 thermosphere); R in units of min(W,H)
      const narrow = this.W < 760, m = Math.min(this.W, this.H);
      const K = narrow
        ? { 8: [0.42, 0.5, 0.78], 7: [0.55, 0.52, 0.84], 6: [1.1, 0.55, 0.98], 5: [2.6, 0.55, 1.0] }
        : { 8: [0.31, 0.75, 0.52], 7: [0.42, 0.78, 0.5], 6: [0.68, 0.82, 0.46], 5: [1.7, 0.84, 0.5] };
      const l = clamp(L, 5, 8), i = Math.floor(l), j = Math.min(8, i + 1), f = l - i;
      const a = K[i], b = K[j] || K[i];
      const spin = ss(6, 8, L);
      return {
        R: lerp(a[0], b[0], f) * m, x: lerp(a[1], b[1], f) * this.W, y: lerp(a[2], b[2], f) * this.H,
        lon0: (121.2 + spin * 28 * Math.sin(t * 0.06)) * D2R, lat0: (23.7 - spin * 12) * D2R,
        alpha: ss(4.7, 5.9, L) * (narrow ? 0.7 : 1) * lerp(0.72, 1, ss(6, 7.5, L)),
      };
    },
    drawGlobe(g, v, t) {
      if (v.alpha < 0.01) return;
      const { R, x: cx, y: cy, lon0, lat0 } = v, s0 = Math.sin(lat0), c0 = Math.cos(lat0), m = Math.min(this.W, this.H), z = R / m;
      g.save(); g.globalAlpha = v.alpha;
      // atmosphere halo and ocean
      const halo = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.22);
      halo.addColorStop(0, "rgba(90,170,255,.38)"); halo.addColorStop(0.35, "rgba(60,130,255,.14)"); halo.addColorStop(1, "rgba(40,90,255,0)");
      g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * 1.22, 0, TAU); g.fill();
      const sea = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
      sea.addColorStop(0, "#123a73"); sea.addColorStop(0.7, "#081d44"); sea.addColorStop(1, "#04102a");
      g.fillStyle = sea; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
      g.strokeStyle = "rgba(140,200,255,.55)"; g.lineWidth = 1.2; g.stroke();
      // graticule (every 30°), faint
      g.strokeStyle = "rgba(140,190,255,.09)"; g.lineWidth = 1;
      for (let la = -60; la <= 60; la += 30) this.polyline(g, (k) => [la, -180 + k * 5], 73, v);
      for (let lo = -180; lo < 180; lo += 30) this.polyline(g, (k) => [-90 + k * 2.5, lo], 73, v);
      // land dots: density follows zoom so the dot pitch stays even on screen
      const Ld = this.land, dotR = clamp(1.1 + z * 1.1, 1.3, 2.8);
      const st1 = z < 0.6 ? 7 : z < 1.4 ? 2 : 1, st2 = z < 0.6 ? 150 : z < 1.4 ? 25 : z < 2.2 ? 4 : 1;
      g.fillStyle = "#8fd3ff";
      const tw = [];
      for (let i = 0; i < Ld.n; i++) {
        const lv = Ld.lv[i];
        if ((lv === 1 && i % st1) || (lv === 2 && i % st2)) continue;
        const dl = Ld.lon[i] - lon0, cd = Math.cos(dl);
        const cosc = s0 * Ld.sl[i] + c0 * Ld.cl[i] * cd;
        if (cosc < 0) continue;
        const px = cx + R * Ld.cl[i] * Math.sin(dl), py = cy - R * (c0 * Ld.sl[i] - s0 * Ld.cl[i] * cd);
        if (px < -4 || py < -4 || px > this.W + 4 || py > this.H + 4) continue;
        if (Ld.tw[i]) { tw.push(px, py); continue; }
        g.globalAlpha = v.alpha * (0.3 + 0.7 * cosc);
        g.fillRect(px - dotR / 2, py - dotR / 2, dotR, dotR);
      }
      // Taiwan glows in beacon amber
      g.globalAlpha = v.alpha; g.fillStyle = "#ffc25c"; g.shadowColor = "#ffb547"; g.shadowBlur = 8;
      const tr = dotR * 1.25;
      for (let i = 0; i < tw.length; i += 2) g.fillRect(tw[i] - tr / 2, tw[i + 1] - tr / 2, tr, tr);
      g.shadowBlur = 0;
      if (tw.length) { // halo so Taiwan reads even when it is a few dots
        const hx = tw[0], hy = tw[1], hr = 10 + z * 14, h = g.createRadialGradient(hx, hy, 0, hx, hy, hr);
        h.addColorStop(0, "rgba(255,190,90,.55)"); h.addColorStop(1, "rgba(255,180,80,0)");
        g.fillStyle = h; g.beginPath(); g.arc(hx, hy, hr, 0, TAU); g.fill();
      }
      this.drawArcs(g, v, t, R, cx, cy, s0, c0, lon0);
      g.restore();
    },
    project(p, v, R, cx, cy, s0, c0, lon0) {
      // rotate world vector p into view space (z toward the viewer)
      const lon = Math.atan2(p[1], p[0]), r = Math.hypot(p[0], p[1], p[2]), lat = Math.asin(p[2] / r), dl = lon - lon0;
      const cl = Math.cos(lat), sl = Math.sin(lat), cd = Math.cos(dl);
      const zc = (s0 * sl + c0 * cl * cd) * r, x = cl * Math.sin(dl) * r, y = (c0 * sl - s0 * cl * cd) * r;
      const hidden = zc < 0 && x * x + y * y < 1;
      return [cx + R * x, cy - R * y, hidden];
    },
    polyline(g, fn, n, v) {
      const s0 = Math.sin(v.lat0), c0 = Math.cos(v.lat0);
      g.beginPath(); let pen = false;
      for (let k = 0; k < n; k++) {
        const [la, lo] = fn(k), dl = lo * D2R - v.lon0, sl = Math.sin(la * D2R), cl = Math.cos(la * D2R), cd = Math.cos(dl);
        if (s0 * sl + c0 * cl * cd < 0) { pen = false; continue; }
        const px = v.x + v.R * cl * Math.sin(dl), py = v.y - v.R * (c0 * sl - s0 * cl * cd);
        pen ? g.lineTo(px, py) : g.moveTo(px, py); pen = true;
      }
      g.stroke();
    },
    drawArcs(g, v, t, R, cx, cy, s0, c0, lon0) {
      const fade = ss(5.2, 6.4, this.L());
      if (fade < 0.01) return;
      const labels = R > Math.min(this.W, this.H) * 0.4;
      g.font = "500 10px 'JetBrains Mono', monospace"; g.textBaseline = "middle";
      for (const a of this.arcs) {
        const P = a.pts.map((p) => this.project(p, v, R, cx, cy, s0, c0, lon0));
        g.setLineDash(a.planned ? [3, 5] : []);
        g.lineWidth = 1.3; g.strokeStyle = a.planned ? "rgba(255,210,140,.55)" : "rgba(255,190,100,.7)";
        g.globalAlpha = v.alpha * fade;
        g.beginPath(); let pen = false;
        for (const [x, y, h] of P) { if (h) { pen = false; continue; } pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; }
        g.stroke(); g.setLineDash([]);
        // a light travels each live route
        if (!a.planned) {
          const f = (t * 0.09 + a.off) % 1, k = Math.min(P.length - 1, Math.floor(f * (P.length - 1)));
          const [x, y, h] = P[k];
          if (!h) {
            const glow = g.createRadialGradient(x, y, 0, x, y, 7);
            glow.addColorStop(0, "rgba(255,240,200,1)"); glow.addColorStop(1, "rgba(255,180,80,0)");
            g.fillStyle = glow; g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill();
          }
        }
        const [ex, ey, eh] = P[P.length - 1];
        if (!eh) {
          g.fillStyle = "#ffd28a"; g.beginPath(); g.arc(ex, ey, 2.2, 0, TAU); g.fill();
          if (labels) { g.fillStyle = "rgba(230,240,255,.85)"; g.fillText(a.c, ex + 5, ey); }
        }
      }
      const [tx, ty, th] = this.project(this.vec(TPE[0], TPE[1]), v, R, cx, cy, s0, c0, lon0);
      if (!th) {
        const pulse = (t * 0.6) % 1;
        g.globalAlpha = v.alpha * fade * (1 - pulse); g.strokeStyle = "#ffb547"; g.lineWidth = 1.5;
        g.beginPath(); g.arc(tx, ty, 4 + pulse * 18, 0, TAU); g.stroke();
        g.globalAlpha = v.alpha * fade; g.fillStyle = "#fff3d6"; g.beginPath(); g.arc(tx, ty, 3, 0, TAU); g.fill();
        if (labels) { g.fillStyle = "#ffd28a"; g.font = "600 11px 'JetBrains Mono', monospace"; g.fillText("TPE", tx + 7, ty - 10); }
      }
    },
    // ---------- residents ----------
    newDust(any) { return { x: Math.random(), y: any ? Math.random() : 1.02, z: rnd(0.2, 1), ph: rnd(0, TAU), vx: 0, vy: 0 }; },
    onPointer(e) {
      const p = this.ptr, now = performance.now();
      p.on = true;
      if (p.x > -900 && now - (p.lt || 0) > 16) {
        const d = Math.hypot(e.clientX - p.x, e.clientY - p.y);
        for (let i = 0; i < Math.min(3, d / 8); i++) this.trail.push({ x: e.clientX + rnd(-4, 4), y: e.clientY + rnd(-4, 4), vx: rnd(-0.3, 0.3), vy: rnd(-0.5, 0.2), life: 1, r: rnd(0.8, 2) });
        if (this.trail.length > 140) this.trail.splice(0, this.trail.length - 140);
        p.lt = now;
      }
      p.x = e.clientX; p.y = e.clientY;
    },
    drawDust(g, L, dt, t) {
      const a = ss(2.5, 4.5, L) * 0.9 + 0.1 * bell(L, 0, 1);
      if (a < 0.02) return;
      const px = this.ptr.on ? this.ptr.x / this.W - 0.5 : 0, py = this.ptr.on ? this.ptr.y / this.H - 0.5 : 0;
      for (const d of this.dust) {
        d.y -= dt * 0.004 * d.z; if (d.y < -0.02) Object.assign(d, this.newDust(false));
        let x = (d.x - px * 0.03 * d.z) * this.W, y = (d.y - py * 0.03 * d.z) * this.H;
        if (this.ptr.on) { // gentle repel around the pointer
          const dx = x - this.ptr.x, dy = y - this.ptr.y, r2 = dx * dx + dy * dy;
          if (r2 < 110 * 110) { const k = (1 - Math.sqrt(r2) / 110) * 0.6; d.vx += dx * k * 0.0004; d.vy += dy * k * 0.0004; }
        }
        d.vx *= 0.94; d.vy *= 0.94; d.x += d.vx * dt * 0.06; d.y += d.vy * dt * 0.06;
        g.globalAlpha = a * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2 * d.z + d.ph))) * d.z;
        g.fillStyle = "#e9f1ff"; g.fillRect(x, y, 1.6 * d.z + 0.4, 1.6 * d.z + 0.4);
      }
      g.globalAlpha = 1;
    },
    drawTrail(g, L, dt) {
      const warm = ss(3, 0.5, L);
      for (let i = this.trail.length - 1; i >= 0; i--) {
        const p = this.trail[i]; p.life -= dt * 0.0016; if (p.life <= 0) { this.trail.splice(i, 1); continue; }
        p.x += p.vx * dt * 0.06; p.y += p.vy * dt * 0.06;
        g.globalAlpha = p.life * 0.9;
        g.fillStyle = warm > 0.5 ? "#ffd28a" : "#dfeaff";
        g.beginPath(); g.arc(p.x, p.y, p.r * p.life + 0.3, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    },
    streak(g, s, col) {
      const tail = s.len * Math.min(1, s.age * 3);
      const gr = g.createLinearGradient(s.x, s.y, s.x - s.vx * tail, s.y - s.vy * tail);
      gr.addColorStop(0, col); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.strokeStyle = gr; g.lineWidth = s.w; g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * tail, s.y - s.vy * tail); g.stroke();
    },
    drawStreaks(g, L, dt, t) {
      // shooting stars high up, a meteor shower in the mesosphere
      const star = ss(4.2, 5.5, L), shower = bell(L, 3.6, 1.2);
      if (star > 0.05 && t > this.nextStreak) {
        const ang = rnd(0.35, 0.7); this.streaks.push({ x: rnd(0.2, 1.1) * this.W, y: rnd(-0.05, 0.35) * this.H, vx: -Math.cos(ang), vy: Math.sin(ang), sp: rnd(0.9, 1.4), len: rnd(90, 180), w: 1.6, age: 0, a: star });
        this.nextStreak = t + rnd(1.6, 4.5);
      }
      if (shower > 0.05 && t > this.nextMeteor) {
        for (let k = 0; k < 2; k++) this.streaks.push({ x: rnd(0.3, 1.2) * this.W, y: rnd(-0.1, 0.5) * this.H, vx: -0.8, vy: 0.6, sp: rnd(1.1, 1.7), len: rnd(50, 110), w: 1.2, age: 0, a: shower, hot: true });
        this.nextMeteor = t + rnd(0.25, 0.7);
      }
      for (let i = this.streaks.length - 1; i >= 0; i--) {
        const s = this.streaks[i]; s.age += dt / 1000; const d = s.sp * dt * 0.6;
        s.x += s.vx * d; s.y += s.vy * d;
        if (s.age > 1.4 || s.y > this.H + 50 || s.x < -200) { this.streaks.splice(i, 1); continue; }
        g.globalAlpha = s.a * (1 - s.age / 1.4);
        this.streak(g, s, s.hot ? "rgba(255,210,150,1)" : "rgba(255,255,255,1)");
      }
      g.globalAlpha = 1;
    },
    drawConstellations(g, L, t) {
      const a = bell(L, 7, 1.1); if (a < 0.02) return;
      // Big Dipper and Orion, simplified, placed in the open sky away from the text column
      const sets = [
        { o: [0.5, 0.1], s: 0.22, pts: [[0, 0.3], [0.17, 0.27], [0.3, 0.33], [0.42, 0.4], [0.47, 0.56], [0.66, 0.6], [0.68, 0.42]], links: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
        { o: [0.8, 0.52], s: 0.2, pts: [[0.1, 0], [0.5, 0.05], [0.25, 0.42], [0.32, 0.45], [0.39, 0.48], [0.12, 0.85], [0.55, 0.8]], links: [[0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6]] },
      ];
      const m = Math.min(this.W, this.H);
      for (const [n, c] of sets.entries()) {
        const P = c.pts.map(([x, y]) => [c.o[0] * this.W + x * c.s * m * 1.6, c.o[1] * this.H + y * c.s * m * 1.6]);
        const prog = clamp(((t * 0.25 + n * 0.5) % 2.4) / 1.4, 0, 1); // lines draw on, hold, fade
        g.strokeStyle = "rgba(150,200,255,.55)"; g.lineWidth = 1;
        c.links.forEach(([i, j], k) => {
          const f = clamp(prog * c.links.length - k, 0, 1); if (f <= 0) return;
          g.globalAlpha = a * 0.8; g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(lerp(P[i][0], P[j][0], f), lerp(P[i][1], P[j][1], f)); g.stroke();
        });
        for (const [x, y] of P) {
          g.globalAlpha = a; const gl = g.createRadialGradient(x, y, 0, x, y, 6);
          gl.addColorStop(0, "rgba(255,255,255,1)"); gl.addColorStop(1, "rgba(160,200,255,0)");
          g.fillStyle = gl; g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
        }
      }
      g.globalAlpha = 1;
    },
    drawSats(g, L, t) {
      const a = bell(L, 6.2, 1.4); if (a < 0.02) return;
      for (const s of this.sats) {
        const f = (t * s.sp + s.ph) % 1, x = lerp(-0.1, 1.1, f) * this.W, y = (s.y0 + Math.sin(f * Math.PI) * -0.05) * this.H;
        g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(-0.15);
        const k = s.big ? 1.6 : 1;
        g.fillStyle = "#cfd8e6"; g.fillRect(-3 * k, -2 * k, 6 * k, 4 * k);
        g.fillStyle = "#3d6fb3"; g.strokeStyle = "rgba(200,220,255,.8)"; g.lineWidth = 0.6;
        for (const sx of [-1, 1]) { g.fillRect(sx * 4 * k - (sx < 0 ? 9 * k : 0), -2.5 * k, 9 * k, 5 * k); g.strokeRect(sx * 4 * k - (sx < 0 ? 9 * k : 0), -2.5 * k, 9 * k, 5 * k); }
        if (s.big) { g.fillStyle = "#cfd8e6"; g.fillRect(-1, -8, 2, 16); }
        if (Math.sin(t * 5 + s.k) > 0.6) { g.fillStyle = "#ff5a4f"; g.beginPath(); g.arc(3 * k, 0, 1.6, 0, TAU); g.fill(); }
        g.restore();
      }
    },
    drawAuroraSparks(g, L, dt) {
      const a = bell(L, 5, 0.9); if (a < 0.02) return;
      if (this.sparks.length < 90) this.sparks.push({ x: Math.random() * this.W, y: this.H * rnd(0.55, 1), vy: rnd(0.2, 0.6), life: 1, c: Math.random() < 0.7 ? "120,255,190" : "170,140,255" });
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i]; p.life -= dt * 0.00035; p.y -= p.vy * dt * 0.05;
        if (p.life <= 0) { this.sparks.splice(i, 1); continue; }
        g.globalAlpha = a * p.life * 0.8; g.fillStyle = `rgb(${p.c})`; g.fillRect(p.x, p.y, 1.6, 3.5);
      }
      g.globalAlpha = 1;
    },
    drawJets(g, L, dt, t) {
      const a = bell(L, 1.6, 1.1); if (a < 0.02) return;
      const nightCol = this.night() > 0.5;
      for (const j of this.jets) {
        const f = (t * j.sp + j.ph) % 1.3; if (f > 1.1) continue;
        const x = lerp(-0.08, 1.08, f) * this.W, y = (j.y + f * 0.05) * this.H, s = 1.15 * j.s;
        if (Math.random() < 0.5) this.puffs.push({ x: x - 14 * s, y: y + rnd(-1, 1), r: 2, life: 1 });
        g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(Math.PI / 2 + 0.05); g.scale(s, s); g.translate(-12, -12);
        g.fillStyle = nightCol ? "#c9d6ea" : "#f4f7fb"; g.fill(PLANE); g.restore();
        if (nightCol && Math.sin(t * 6 + j.ph * 9) > 0.7) { g.globalAlpha = a; g.fillStyle = "#ff5a4f"; g.beginPath(); g.arc(x, y - 9 * s, 1.6, 0, TAU); g.fill(); }
      }
      for (let i = this.puffs.length - 1; i >= 0; i--) {
        const p = this.puffs[i]; p.life -= dt * 0.00045; p.r += dt * 0.004;
        if (p.life <= 0) { this.puffs.splice(i, 1); continue; }
        g.globalAlpha = a * p.life * 0.55; g.fillStyle = "#ffffff"; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    },
    drawBalloon(g, L, t) {
      const a = bell(L, 2.3, 0.9); if (a < 0.02) return;
      const x = this.W * (0.82 + 0.02 * Math.sin(t * 0.3)), y = this.H * (0.62 - ((t * 0.012) % 0.5)), r = 16;
      g.save(); g.globalAlpha = a;
      const gr = g.createRadialGradient(x - r * 0.4, y - r * 0.4, 2, x, y, r);
      gr.addColorStop(0, "#ffffff"); gr.addColorStop(1, "#cfd9e8");
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r * 0.92, r, 0, 0, TAU); g.fill();
      g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y + r);
      g.quadraticCurveTo(x + 6 * Math.sin(t), y + r + 20, x, y + r + 38); g.stroke();
      g.fillStyle = "#ff8a3d"; g.fillRect(x - 4, y + r + 38, 8, 6);
      g.restore();
    },
    drawBirds(g, L, t) {
      const day = 1 - this.night(), a = bell(L, 0.7, 1.1) * day; if (a < 0.02) return;
      const f = (t * 0.03) % 1.25, lx = lerp(-0.15, 1.15, f) * this.W, ly = this.H * (0.3 + 0.04 * Math.sin(t * 0.5));
      g.save(); g.globalAlpha = a * 0.85; g.strokeStyle = L < 0.5 ? "#2a2f3d" : "#1d2a44"; g.lineWidth = 1.6; g.lineCap = "round";
      for (const b of this.flock) {
        const x = lx - Math.abs(b.dx) * 0.9 + b.dx * 0.2, y = ly + b.dy, flap = Math.sin(t * 9 + b.ph) * 4, w = 7;
        g.beginPath(); g.moveTo(x - w, y - flap); g.quadraticCurveTo(x - w * 0.4, y - 3 - flap * 0.3, x, y); g.quadraticCurveTo(x + w * 0.4, y - 3 - flap * 0.3, x + w, y - flap); g.stroke();
      }
      g.restore();
    },
    drawFireflies(g, L, t) {
      const a = bell(L, 0, 0.9) * (0.35 + 0.65 * this.night()); if (a < 0.02) return;
      for (const p of this.flies) {
        const x = (p.x + 0.02 * Math.sin(t * p.sp + p.ph)) * this.W, y = (p.y + 0.015 * Math.cos(t * p.sp * 1.3 + p.ph)) * this.H;
        const k = 0.5 + 0.5 * Math.sin(t * 2.4 * p.sp + p.ph);
        g.globalAlpha = a * k; const gl = g.createRadialGradient(x, y, 0, x, y, 7);
        gl.addColorStop(0, "rgba(255,240,170,1)"); gl.addColorStop(1, "rgba(255,200,80,0)");
        g.fillStyle = gl; g.beginPath(); g.arc(x, y, 7, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    },
    // ---------- frame ----------
    frame(now, residents) {
      const g = this.g, t = (now - this.t0) / 1000, dt = Math.min(50, now - (this.last || now)); this.last = now;
      const L = this.L();
      g.clearRect(0, 0, this.W, this.H);
      if (residents) { this.drawDust(g, L, dt, t); this.drawConstellations(g, L, t); }
      this.drawGlobe(g, this.view(L, t), t);
      if (!residents) return;
      this.drawSats(g, L, t); this.drawStreaks(g, L, dt, t); this.drawAuroraSparks(g, L, dt);
      this.drawBalloon(g, L, t); this.drawJets(g, L, dt, t); this.drawBirds(g, L, t); this.drawFireflies(g, L, t);
      this.drawTrail(g, L, dt);
    },
    loop() { cancelAnimationFrame(this.raf); const tick = (now) => { this.frame(now, true); this.raf = requestAnimationFrame(tick); }; this.raf = requestAnimationFrame(tick); },
    still() { if (this.ok && this.reduce) this.frame(this.t0 + 20000, false); },
  };
  window.FX = FX;
})();
