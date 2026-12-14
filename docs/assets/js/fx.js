/* Aero Intelligence — dot-matrix background.
   One canvas paints the whole backdrop in dots. The camera starts in deep space looking at the Earth and,
   layer by layer, zooms toward Taiwan until it reaches the runways at Taoyuan (TPE):
     01 globe · 02 closer globe · 03 East Asia · 04 region · 05 Taiwan Strait · 06 Taiwan · 07 north Taiwan
     08 Taoyuan · 09 the airport.
   Zoom follows Sky.layer - Sky.drift (tab change + scroll), so descending is continuous.
   Residents are dots too: stars, shooting stars, satellites, a Kármán line, halftone clouds, a dot airliner,
   birds and approach lights. The pointer acts as a magnifying lens on the dots.
   Content never depends on this canvas. Reduced motion: still frames only. */
(function () {
  "use strict";
  const TAU = Math.PI * 2, D2R = Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bell = (x, c, w) => 1 - ss(0, w, Math.abs(x - c));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Route arcs from Taoyuan. North America, Prague, Sydney and Auckland: Strategy tab events (S-JX-AA, S-JX-FY2025,
  // S-JX-CALL-2026). Japan and Southeast Asia: illustrative of the regions in the business-model canvas.
  const TPE = [25.0777, 121.2328];
  const ROUTES = [
    { c: "LAX", p: [33.94, -118.41] }, { c: "ONT", p: [34.06, -117.6] }, { c: "SFO", p: [37.62, -122.38] },
    { c: "SEA", p: [47.45, -122.31] }, { c: "PHX", p: [33.43, -112.01] }, { c: "PRG", p: [50.1, 14.26] },
    { c: "NRT", p: [35.77, 140.39] }, { c: "KIX", p: [34.43, 135.23] }, { c: "BKK", p: [13.69, 100.75] },
    { c: "SIN", p: [1.36, 103.99] }, { c: "SYD", p: [-33.94, 151.18], planned: true }, { c: "AKL", p: [-37.01, 174.79], planned: true },
  ];
  // Illustrative runway pair at TPE: two parallel runways on a 053°/233° heading around the airport reference point.
  const RWY = { hdg: 53, len: 0.034, sep: 0.0068, half: 0.00028 };
  const PLANE = "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z";

  // camera keyframes by sky layer (8 = deep space … 0 = runway): [R in min(W,H) units, focus x, focus y]
  // From layer 5 down the focus (TPE) sits in the open upper-right of the page, so the map shows above and beside the
  // content instead of behind it; Taiwan then runs down the right edge.
  const CAM = { 8: [0.31, 0.79, 0.53], 7: [0.46, 0.78, 0.52], 6: [0.95, 0.76, 0.5], 5: [2.6, 0.78, 0.4], 4: [6.5, 0.8, 0.3],
    3: [12, 0.82, 0.22], 2: [30, 0.8, 0.24], 1: [80, 0.78, 0.28], 0: [380, 0.76, 0.3] };
  const CAM_M = { 8: [0.44, 0.5, 0.8], 7: [0.6, 0.5, 0.82], 6: [1.2, 0.5, 0.8], 5: [3, 0.5, 0.78], 4: [7, 0.5, 0.76], 3: [14, 0.5, 0.74], 2: [36, 0.5, 0.74], 1: [95, 0.5, 0.74], 0: [440, 0.5, 0.74] };

  // tiny value noise for the halftone clouds
  const PERM = new Uint8Array(512); { const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; }
  const hash = (x, y) => PERM[(PERM[x & 255] + y) & 255] / 255;
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
  }
  const fbm = (x, y) => noise(x, y) * 0.6 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.1;

  const FX = {
    ok: false, reduce: false, raf: 0, t0: performance.now(), last: 0, ptr: { x: -9999, y: -9999, sx: -9999, sy: -9999, on: false },
    init(canvas) {
      this.c = canvas; this.g = canvas.getContext("2d", { alpha: false });
      if (!this.g) return;
      this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.prepLand(); this.prepRoutes(); this.prepPlane();
      this.resize(); addEventListener("resize", () => { this.resize(); this.still(); });
      this.stars = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), z: rnd(0.25, 1), ph: rnd(0, TAU) }));
      this.streaks = []; this.nextStreak = 0;
      this.sats = [0, 1, 2].map((i) => ({ ph: Math.random(), sp: rnd(0.01, 0.018), y0: rnd(0.1, 0.4), k: i }));
      this.flock = Array.from({ length: 9 }, (_, i) => ({ dx: (i % 2 ? -1 : 1) * Math.ceil(i / 2), ph: rnd(0, TAU) }));
      this.ok = true;
      addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { this.ptr.x = e.clientX; this.ptr.y = e.clientY; this.ptr.on = true; } }, { passive: true });
      document.addEventListener("pointerleave", () => { this.ptr.on = false; });
      if (!this.reduce) {
        document.addEventListener("visibilitychange", () => (document.hidden ? cancelAnimationFrame(this.raf) : this.loop()));
        this.loop();
      } else this.still();
    },
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, 1.5);
      this.W = innerWidth; this.H = innerHeight; this.m = Math.min(this.W, this.H);
      this.c.width = Math.round(this.W * dpr); this.c.height = Math.round(this.H * dpr);
      this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
    L() { const S = window.Sky; return S ? clamp(S.layer - S.drift, 0, 8) : 8; },
    dark() { return document.documentElement.getAttribute("data-theme") === "dark"; },
    pal() {
      return this.dark()
        ? { bgTop: ["#02040c", "#07112a"], bgBot: ["#0a1430", "#16294f"], land: "143,211,255", tw: "255,194,92", star: "233,241,255", arc: "255,190,100", cloud: "214,228,255", ink: "230,240,255", ocean: "40,90,170" }
        : { bgTop: ["#e6ecf7", "#eef3fa"], bgBot: ["#f6f8fc", "#fbf5ec"], land: "24,64,128", tw: "214,120,30", star: "70,100,150", arc: "214,120,30", cloud: "120,145,185", ink: "20,40,80", ocean: "60,110,190" };
    },
    // ---------- data ----------
    prepLand() {
      const L = window.LAND || { g: new Int16Array(0), levels: [] };
      const mk = (n) => ({ n, sl: new Float32Array(n), cl: new Float32Array(n), lo: new Float32Array(n), tw: new Uint8Array(n), lat: new Float32Array(n), lon: new Float32Array(n) });
      const fill = (o, i, lat, lon) => { o.sl[i] = Math.sin(lat * D2R); o.cl[i] = Math.cos(lat * D2R); o.lo[i] = lon * D2R; o.lat[i] = lat; o.lon[i] = lon; o.tw[i] = lat > 21.8 && lat < 25.4 && lon > 119.9 && lon < 122.1 ? 1 : 0; };
      const g = mk(L.g.length / 2); for (let i = 0; i < g.n; i++) fill(g, i, L.g[2 * i] / 100, L.g[2 * i + 1] / 100);
      g.step = 1.6; g.box = null;
      this.levels = [g, ...L.levels.map((lv) => { const o = mk(lv.ij.length / 2); for (let i = 0; i < o.n; i++) fill(o, i, lv.box[0] + lv.ij[2 * i] * lv.step, lv.box[2] + lv.ij[2 * i + 1] * lv.step); o.step = lv.step; o.box = lv.box; return o; })];
    },
    vec(lat, lon) { const la = lat * D2R, lo = lon * D2R; return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; },
    prepRoutes() {
      const A = this.vec(TPE[0], TPE[1]);
      this.arcs = ROUTES.map((r, k) => {
        const B = this.vec(r.p[0], r.p[1]);
        const om = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1)), so = Math.sin(om), pts = [];
        for (let i = 0; i <= 64; i++) {
          const f = i / 64, a = Math.sin((1 - f) * om) / so, b = Math.sin(f * om) / so, h = 1 + Math.sin(Math.PI * f) * (0.04 + om * 0.07);
          pts.push([(A[0] * a + B[0] * b) * h, (A[1] * a + B[1] * b) * h, (A[2] * a + B[2] * b) * h]);
        }
        return { ...r, pts, off: k * 0.137 };
      });
    },
    prepPlane() {
      // rasterise the plane glyph into a dot sprite (nose up), 18×18 samples
      const n = 18, cv = document.createElement("canvas"); cv.width = cv.height = n;
      const g = cv.getContext("2d"); g.scale(n / 24, n / 24); g.fill(new Path2D(PLANE));
      const d = g.getImageData(0, 0, n, n).data; this.planeDots = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (d[(y * n + x) * 4 + 3] > 110) this.planeDots.push([x - n / 2 + 0.5, y - n / 2 + 0.5]);
    },
    // ---------- camera ----------
    view(L, t) {
      const K = this.W < 760 ? CAM_M : CAM, i = Math.floor(L), j = Math.min(8, i + 1), f = L - i, a = K[i], b = K[j];
      const R = Math.exp(lerp(Math.log(a[0]), Math.log(b[0]), f)) * this.m;
      const wob = ss(6, 8, L), on = this.ptr.on && !this.reduce;
      const px = on ? this.ptr.sx / this.W - 0.5 : 0, py = on ? this.ptr.sy / this.H - 0.5 : 0;
      return {
        R, x: lerp(a[1], b[1], f) * this.W - px * 16, y: lerp(a[2], b[2], f) * this.H - py * 10,
        lon0: (TPE[1] + wob * 26 * Math.sin(t * 0.05)) * D2R, lat0: (TPE[0] - wob * 12) * D2R,
      };
    },
    // ---------- frame ----------
    frame(now, live) {
      const g = this.g, t = (now - this.t0) / 1000, dt = Math.min(50, now - (this.last || now)); this.last = now;
      const L = this.L(), P = this.pal();
      this.ptr.sx = this.ptr.sx < -9000 ? this.ptr.x : lerp(this.ptr.sx, this.ptr.x, 0.16);
      this.ptr.sy = this.ptr.sy < -9000 ? this.ptr.y : lerp(this.ptr.sy, this.ptr.y, 0.16);
      // background: night chart (dark theme) or paper chart (light theme), warming slightly toward the runway
      const k = 1 - L / 8, bg = g.createLinearGradient(0, 0, 0, this.H);
      bg.addColorStop(0, this.mixHex(P.bgTop[0], P.bgTop[1], k)); bg.addColorStop(1, this.mixHex(P.bgBot[0], P.bgBot[1], k));
      g.fillStyle = bg; g.fillRect(0, 0, this.W, this.H);
      this.lens = this.ptr.on && !this.reduce && live;
      this.drawStars(g, L, t, P);
      const v = this.view(L, t);
      this.drawEarth(g, v, L, t, P);
      if (live) {
        this.drawStreaks(g, L, dt, t, P); this.drawSats(g, L, t, P); this.drawKarman(g, L, t, P);
        this.drawClouds(g, L, t, P); this.drawTraffic(g, v, L, t, P); this.drawBirds(g, L, t, P);
      } else this.drawClouds(g, L, 40, P);
    },
    mixHex(a, b, t) { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((x, i) => Math.round(lerp(x, B[i], t))).join(",")})`; },
    // pointer lens: dots near the pointer grow (max ×2.6 at the centre, gone by 160px)
    lensK(x, y) {
      if (!this.lens) return 1;
      const dx = x - this.ptr.sx, dy = y - this.ptr.sy, d2 = dx * dx + dy * dy;
      return d2 > 25600 ? 1 : 1 + 1.6 * Math.exp(-d2 / 5200);
    },
    dot(g, x, y, r) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); },
    drawStars(g, L, t, P) {
      const a = ss(3.5, 6, L); if (a < 0.02) return;
      for (const s of this.stars) {
        const x = s.x * this.W, y = s.y * this.H, tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * (0.8 + s.z) + s.ph)), k = this.lensK(x, y);
        g.fillStyle = `rgba(${P.star},${Math.min(1, a * tw * s.z * k).toFixed(3)})`;
        g.beginPath(); this.dot(g, x, y, (0.6 + s.z * 0.9) * Math.min(k, 2)); g.fill();
      }
    },
    drawEarth(g, v, L, t, P) {
      const { R, x: cx, y: cy, lon0, lat0 } = v, s0 = Math.sin(lat0), c0 = Math.cos(lat0);
      const globe = R < this.m * 3.2;
      if (globe) {
        const halo = g.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.25);
        halo.addColorStop(0, `rgba(${P.ocean},.28)`); halo.addColorStop(1, `rgba(${P.ocean},0)`);
        g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, R * 1.25, 0, TAU); g.fill();
        g.strokeStyle = `rgba(${P.land},.35)`; g.lineWidth = 1; g.setLineDash([2, 5]); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke(); g.setLineDash([]);
        // ocean lattice gives the sea a texture
        if (R > 60) {
          g.fillStyle = `rgba(${P.ocean},.2)`; g.beginPath();
          const st = 11, x0 = Math.max(0, cx - R), x1 = Math.min(this.W, cx + R), y0 = Math.max(0, cy - R), y1 = Math.min(this.H, cy + R);
          for (let y = y0 - (y0 % st); y < y1; y += st) for (let x = x0 - (x0 % st); x < x1; x += st) { const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy < R * R * 0.97) this.dot(g, x, y, 0.7); }
          g.fill();
        }
      }
      // level of detail: a grid level is drawn once its pitch reaches ~4.5px on screen; finer active levels hide coarser dots inside their box
      const pitch = (lv) => lv.step * D2R * R;
      // once we look at a map, a level whose dots sit too far apart reads as noise: fade it out
      const act = this.levels.map((lv, i) => (i === 0 ? 1 : ss(3.6, 5.2, pitch(lv))) * (globe ? 1 : ss(26, 15, pitch(lv))));
      const twOn = ss(9, 4, R / this.m) > 0.5; // Taiwan glows amber until it fills the view
      const narrow = this.W < 760, vig = (x, y) => { const top = narrow ? clamp((y / this.H - 0.36) / 0.34, 0.05, 1) : 1; if (globe) return top; const dx = (x - cx) / (this.W * 0.7), dy = (y - cy) / (this.H * 1.1); return top * clamp(1.3 - Math.sqrt(dx * dx + dy * dy), 0, 1); };
      const tw = [], buckets = [[], [], [], []];
      for (let li = 0; li < this.levels.length; li++) {
        const a = act[li]; if (a < 0.01) continue;
        const finer = []; for (let q = li + 1; q < this.levels.length; q++) if (act[q] > 0.01) finer.push([this.levels[q].box, act[q]]);
        const lv = this.levels[li], dotR = clamp(pitch(lv) * 0.22, 0.9, 1.9);
        for (let i = 0; i < lv.n; i++) {
          let aa = a;
          for (const [b, aq] of finer) if (lv.lat[i] >= b[0] && lv.lat[i] <= b[1] && lv.lon[i] >= b[2] && lv.lon[i] <= b[3]) aa *= 1 - aq;
          if (aa < 0.02) continue;
          const dl = lv.lo[i] - lon0, cd = Math.cos(dl), cosc = s0 * lv.sl[i] + c0 * lv.cl[i] * cd;
          if (cosc < 0) continue;
          const x = cx + R * lv.cl[i] * Math.sin(dl), y = cy - R * (c0 * lv.sl[i] - s0 * lv.cl[i] * cd);
          if (x < -6 || y < -6 || x > this.W + 6 || y > this.H + 6) continue;
          const al = aa * (globe ? 0.35 + 0.65 * cosc : 1) * vig(x, y); if (al < 0.03) continue;
          const k = this.lensK(x, y);
          if (lv.tw[i] && twOn) { tw.push(x, y, k * dotR); continue; }
          buckets[Math.min(3, (al * 4) | 0)].push(x, y, k * dotR);
        }
      }
      for (let b = 0; b < 4; b++) {
        const arr = buckets[b]; if (!arr.length) continue;
        g.fillStyle = `rgba(${P.land},${(0.22 + b * 0.24).toFixed(2)})`; g.beginPath();
        for (let i = 0; i < arr.length; i += 3) this.dot(g, arr[i], arr[i + 1], arr[i + 2]);
        g.fill();
      }
      g.fillStyle = `rgba(${P.tw},.95)`; g.beginPath();
      for (let i = 0; i < tw.length; i += 3) this.dot(g, tw[i], tw[i + 1], 1.12 * tw[i + 2]);
      g.fill();
      this.drawArcs(g, v, L, t, P, s0, c0);
      this.drawAirport(g, v, L, t, P, s0, c0);
    },
    project(p, v, s0, c0) {
      const lon = Math.atan2(p[1], p[0]), r = Math.hypot(p[0], p[1], p[2]), lat = Math.asin(p[2] / r), dl = lon - v.lon0;
      const cl = Math.cos(lat), sl = Math.sin(lat), cd = Math.cos(dl);
      const z = (s0 * sl + c0 * cl * cd) * r, x = cl * Math.sin(dl) * r, y = (c0 * sl - s0 * cl * cd) * r;
      return [v.x + v.R * x, v.y - v.R * y, z < 0 && x * x + y * y < 1];
    },
    ll(lat, lon, v, s0, c0) {
      const dl = lon * D2R - v.lon0, sl = Math.sin(lat * D2R), cl = Math.cos(lat * D2R), cd = Math.cos(dl);
      return [v.x + v.R * cl * Math.sin(dl), v.y - v.R * (c0 * sl - s0 * cl * cd)];
    },
    drawArcs(g, v, L, t, P, s0, c0) {
      const a = ss(3.8, 5.2, L); if (a < 0.01) return;
      const labels = v.R > this.m * 0.4;
      g.font = "500 10px 'JetBrains Mono', monospace"; g.textBaseline = "middle";
      for (const arc of this.arcs) {
        const pts = arc.pts.map((p) => this.project(p, v, s0, c0));
        g.fillStyle = `rgba(${P.arc},${(a * (arc.planned ? 0.45 : 0.75)).toFixed(2)})`; g.beginPath();
        for (let i = 0; i < pts.length; i += arc.planned ? 3 : 1) { const [x, y, h] = pts[i]; if (!h && x > -10 && x < this.W + 10 && y > -10 && y < this.H + 10) this.dot(g, x, y, 1.1); }
        g.fill();
        if (!arc.planned) { // a comet of dots travels each flown route
          const f = (t * 0.08 + arc.off) % 1, head = f * (pts.length - 1);
          for (let q = 0; q < 7; q++) {
            const idx = Math.floor(head - q * 1.2); if (idx < 0) break; const [x, y, h] = pts[idx]; if (h) continue;
            g.fillStyle = `rgba(${P.tw},${(a * (1 - q / 7)).toFixed(2)})`; g.beginPath(); this.dot(g, x, y, 2.4 - q * 0.25); g.fill();
          }
        }
        const [ex, ey, eh] = pts[pts.length - 1];
        if (!eh && labels) { g.fillStyle = `rgba(${P.ink},${(a * 0.8).toFixed(2)})`; g.fillText(arc.c, ex + 5, ey); }
      }
    },
    rwyPt(side, f, off) {
      // point on runway `side` (−1 / 1) at fraction f of its length (0 = centre), offset `off` across (degrees)
      const h = RWY.hdg * D2R, cosLat = Math.cos(TPE[0] * D2R), across = side * RWY.sep / 2 + off;
      return [TPE[0] + Math.cos(h) * RWY.len * f + Math.cos(h + Math.PI / 2) * across,
        TPE[1] + (Math.sin(h) * RWY.len * f + Math.sin(h + Math.PI / 2) * across) / cosLat];
    },
    drawAirport(g, v, L, t, P, s0, c0) {
      const [tx, ty] = this.ll(TPE[0], TPE[1], v, s0, c0);
      const rw = ss(1.6, 0.6, L);
      // TPE beacon: rings of dots pulsing outward (fades once the runways take over)
      for (let r = 0; r < 2; r++) {
        const ph = (t * 0.5 + r * 0.5) % 1, rad = 6 + ph * 34, n = 22;
        g.fillStyle = `rgba(${P.tw},${((1 - ph) * 0.9 * (1 - rw)).toFixed(2)})`; g.beginPath();
        for (let i = 0; i < n; i++) this.dot(g, tx + Math.cos((i / n) * TAU) * rad, ty + Math.sin((i / n) * TAU) * rad, 1.3);
        g.fill();
      }
      g.fillStyle = `rgba(${P.tw},${1 - rw})`; g.beginPath(); this.dot(g, tx, ty, 3); g.fill();
      g.font = "600 11px 'JetBrains Mono', monospace"; g.fillStyle = `rgb(${P.tw})`;
      g.fillText(L < 2.5 ? "TPE · TAOYUAN INTL" : "TPE", tx + 10, ty - 14);
      if (rw < 0.02) return;
      // ground texture: an even field of faint dots once the land grid is too coarse to read
      g.fillStyle = `rgba(${P.land},${(0.16 * rw).toFixed(2)})`; g.beginPath();
      for (let y = 6; y < this.H; y += 12) for (let x = ((y / 12) | 0) % 2 ? 12 : 6; x < this.W; x += 12) {
        const dx = (x - v.x) / (this.W * 0.75), dy = (y - v.y) / (this.H * 1.1); if (dx * dx + dy * dy > 1) continue;
        this.dot(g, x, y, 0.9 * this.lensK(x, y));
      }
      g.fill();
      const n = 44;
      for (const side of [-1, 1]) {
        g.fillStyle = `rgba(${P.ink},${(0.8 * rw).toFixed(2)})`; g.beginPath();
        for (let i = 0; i <= n; i++) for (const e of [-1, 1]) { const [x, y] = this.ll(...this.rwyPt(side, i / n - 0.5, e * RWY.half), v, s0, c0); this.dot(g, x, y, 1.3 * this.lensK(x, y)); }
        g.fill();
        g.fillStyle = `rgba(${P.ink},${(0.4 * rw).toFixed(2)})`; g.beginPath();
        for (let i = 3; i < n - 2; i += 3) { const [x, y] = this.ll(...this.rwyPt(side, i / n - 0.5, 0), v, s0, c0); this.dot(g, x, y, 1); }
        g.fill();
        // approach lights: a strobe runs toward each threshold
        for (const end of [-1, 1]) {
          const run = (t * 1.6 + side * 0.25) % 1;
          for (let i = 0; i < 12; i++) {
            const lit = Math.abs(i / 12 - (1 - run)) < 0.09, [x, y] = this.ll(...this.rwyPt(side, end * (0.512 + i * 0.012), 0), v, s0, c0);
            g.fillStyle = lit ? `rgba(255,255,255,${rw})` : `rgba(${P.tw},${(0.55 * rw).toFixed(2)})`;
            g.beginPath(); this.dot(g, x, y, lit ? 2.6 : 1.4); g.fill();
          }
        }
      }
    },
    drawStreaks(g, L, dt, t, P) {
      const a = ss(5.2, 6.5, L) + bell(L, 3.6, 1) * 0.9;
      if (a > 0.05 && t > this.nextStreak) {
        const ang = rnd(0.35, 0.6), shower = L < 4.6;
        this.streaks.push({ x: rnd(0.25, 1.1) * this.W, y: rnd(-0.05, 0.4) * this.H, vx: -Math.cos(ang), vy: Math.sin(ang), sp: rnd(0.8, 1.3), age: 0 });
        this.nextStreak = t + (shower ? rnd(0.3, 0.9) : rnd(1.8, 4.2));
      }
      for (let i = this.streaks.length - 1; i >= 0; i--) {
        const s = this.streaks[i]; s.age += dt / 1000; const d = s.sp * dt * 0.55; s.x += s.vx * d; s.y += s.vy * d;
        if (s.age > 1.3) { this.streaks.splice(i, 1); continue; }
        const life = 1 - s.age / 1.3;
        for (let q = 0; q < 14; q++) {
          g.fillStyle = `rgba(${P.star},${(a * life * (1 - q / 14)).toFixed(3)})`; g.beginPath();
          this.dot(g, s.x - s.vx * q * 7, s.y - s.vy * q * 7, 1.8 - q * 0.1); g.fill();
        }
      }
    },
    drawSats(g, L, t, P) {
      const a = bell(L, 6.3, 1.3); if (a < 0.02) return;
      for (const s of this.sats) {
        const f = (t * s.sp + s.ph) % 1, x = lerp(-0.05, 1.05, f) * this.W, y = (s.y0 - Math.sin(f * Math.PI) * 0.05) * this.H;
        g.fillStyle = `rgba(${P.star},${a.toFixed(2)})`; g.beginPath();
        for (let i = -3; i <= 3; i++) for (let j = -1; j <= 1; j++) if (i !== 0 || j === 0) this.dot(g, x + i * 3, y + j * 3, i !== 0 ? 0.9 : 1.4);
        g.fill();
        if (Math.sin(t * 5 + s.k * 2) > 0.65) { g.fillStyle = `rgba(255,90,80,${a})`; g.beginPath(); this.dot(g, x, y - 5, 1.6); g.fill(); }
      }
    },
    drawKarman(g, L, t, P) {
      const a = bell(L, 4, 0.8); if (a < 0.02) return;
      const y = this.H * 0.14, n = Math.ceil(this.W / 9) + 1;
      g.fillStyle = `rgba(${P.arc},${(a * 0.7).toFixed(2)})`; g.beginPath();
      for (let i = 0; i < n; i++) this.dot(g, i * 9 - ((t * 14) % 9), y + Math.sin(i * 0.08 + t * 0.6) * 2, 1.2);
      g.fill();
      g.font = "500 11px 'JetBrains Mono', monospace"; g.fillStyle = `rgba(${P.arc},${a})`; g.textAlign = "right";
      g.fillText("KÁRMÁN LINE · 100 KM", this.W - 100, y - 14); g.textAlign = "left";
    },
    drawClouds(g, L, t, P) {
      // halftone cloud deck: dot radius follows a drifting noise field; thickest around the troposphere
      const a = bell(L, 1.5, 1.6) * 0.95; if (a < 0.02) return;
      const st = 13, ox = t * 0.05, oy = (window.Sky ? Sky.drift : 0) * 3 + t * 0.008, cover = lerp(0.64, 0.5, bell(L, 1.2, 1));
      g.fillStyle = `rgba(${P.cloud},${(a * 0.5).toFixed(2)})`; g.beginPath();
      for (let y = 0; y < this.H + st; y += st) {
        const xs = ((y / st) | 0) % 2 ? st / 2 : 0;
        for (let x = xs; x < this.W + st; x += st) {
          const nv = fbm(x * 0.0042 + ox, y * 0.0062 + oy) - cover; if (nv <= 0) continue;
          const r = Math.min(st * 0.48, nv * 22) * Math.min(1.8, this.lensK(x, y)); if (r < 0.4) continue;
          this.dot(g, x, y, r);
        }
      }
      g.fill();
    },
    drawTraffic(g, v, L, t, P) {
      const cruise = bell(L, 2.2, 1.1), land = ss(1.4, 0.4, L);
      const sprite = (x, y, ang, s, al) => {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        g.fillStyle = `rgba(${P.ink},${clamp(al, 0, 1).toFixed(2)})`; g.beginPath();
        for (const [dx, dy] of this.planeDots) this.dot(g, x + (dx * ca - dy * sa) * s, y + (dx * sa + dy * ca) * s, s * 0.42);
        g.fill();
      };
      if (cruise > 0.03) { // cruising airliner with a dotted contrail
        const f = (t * 0.035) % 1.2;
        if (f < 1.05) {
          const x = lerp(-0.08, 1.08, f) * this.W, y = this.H * (0.24 + f * 0.06);
          for (let q = 1; q < 26; q++) { g.fillStyle = `rgba(${P.cloud},${(cruise * 0.6 * (1 - q / 26)).toFixed(2)})`; g.beginPath(); this.dot(g, x - q * 9, y - q * 0.5 + 5, 1.3); this.dot(g, x - q * 9, y - q * 0.5 - 5, 1.3); g.fill(); }
          sprite(x, y, Math.PI / 2 + 0.05, 1.9, cruise);
        }
      }
      if (land > 0.03) { // final approach onto the south runway, then roll-out
        const s0 = Math.sin(v.lat0), c0 = Math.cos(v.lat0), f = (t * 0.055) % 1, along = lerp(-1.1, 0.3, f);
        const [x, y] = this.ll(...this.rwyPt(-1, along, 0), v, s0, c0), [x2, y2] = this.ll(...this.rwyPt(-1, along + 0.02, 0), v, s0, c0);
        const ang = Math.atan2(y2 - y, x2 - x) + Math.PI / 2, s = clamp(v.R / this.m / 160, 1.3, 2.6) * (1 + 0.5 * clamp(-along - 0.5, 0, 1));
        sprite(x, y, ang, s, land * (f > 0.9 ? (1 - f) * 10 : f < 0.08 ? f / 0.08 : 1));
      }
    },
    drawBirds(g, L, t, P) {
      const a = bell(L, 0.9, 0.9); if (a < 0.02) return;
      const f = (t * 0.025) % 1.3, lx = lerp(-0.12, 1.12, f) * this.W, ly = this.H * (0.22 + 0.03 * Math.sin(t * 0.4));
      g.fillStyle = `rgba(${P.ink},${(a * 0.75).toFixed(2)})`; g.beginPath();
      for (const b of this.flock) {
        const x = lx - Math.abs(b.dx) * 16, y = ly + Math.abs(b.dx) * 9 + b.dx * 2, flap = Math.sin(t * 8 + b.ph);
        for (let w = -3; w <= 3; w++) this.dot(g, x + w * 2.2, y - Math.abs(w) * 1.3 * flap, 0.95);
      }
      g.fill();
    },
    loop() { cancelAnimationFrame(this.raf); const tick = (now) => { this.frame(now, true); this.raf = requestAnimationFrame(tick); }; this.raf = requestAnimationFrame(tick); },
    still() { if (this.ok && this.reduce) this.frame(this.t0 + 20000, false); },
  };
  window.FX = FX;
})();
