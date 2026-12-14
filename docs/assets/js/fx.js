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
  // TPE runways (SkyVector, RCTP): 05R/23L 3,800 m × 60 m and 05L/23R 3,660 m × 60 m; ends in decimal degrees.
  // The layer-09 close-up uses the standard ICAO marking pattern on 23L; markings and lights are not surveyed.
  const RWYS = [
    { ids: ["05R", "23L"], a: [25.0615, 121.224167], b: [25.081167, 121.249333], len: 3800 },
    { ids: ["05L", "23R"], a: [25.072833, 121.216], b: [25.0945, 121.2435], len: 3660 },
  ];
  // local runway frame: origin at the 23L threshold, s metres along the landing direction (to the SW), c metres to the right
  const RF = (() => {
    const [la0, lo0] = RWYS[0].b, mN = 111320, mE = 111320 * Math.cos(la0 * D2R);
    const dN = (RWYS[0].a[0] - la0) * mN, dE = (RWYS[0].a[1] - lo0) * mE, h = Math.hypot(dN, dE), hN = dN / h, hE = dE / h;
    return {
      hN, hE,
      geo: (s, c) => [la0 + (s * hN - c * hE) / mN, lo0 + (s * hE + c * hN) / mE],
      loc: (lat, lon) => { const N = (lat - la0) * mN, E = (lon - lo0) * mE; return [N * hN + E * hE, -N * hE + E * hN]; },
    };
  })();
  const PLACES = [["台北", "TAIPEI", 25.047, 121.517], ["桃園", "TAOYUAN", 24.993, 121.301], ["基隆", "KEELUNG", 25.128, 121.741],
    ["新竹", "HSINCHU", 24.804, 120.968], ["淡水", "TAMSUI", 25.169, 121.441], ["松山機場", "TSA", 25.0694, 121.5525]];
  // 5×7 dot glyphs for the runway designation
  const GLYPH = { "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"], "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"] };
  const PLANE = "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z";

  // camera keyframes by sky layer (8 = deep space … 0 = runway): [R in min(W,H) units, focus x, focus y]
  // From layer 5 down the focus (TPE) sits in the open upper-right of the page, so the map shows above and beside the
  // content instead of behind it; Taiwan then runs down the right edge.
  const CAM = { 8: [0.31, 0.79, 0.53], 7: [0.46, 0.78, 0.52], 6: [0.95, 0.76, 0.5], 5: [2.6, 0.78, 0.4], 4: [6.5, 0.8, 0.3],
    3: [12, 0.82, 0.22], 2: [36, 0.7, 0.32], 1: [850, 0.8, 0.28], 0: [8300, 0.84, 0.34] };
  const CAM_M = { 8: [0.44, 0.5, 0.8], 7: [0.6, 0.5, 0.82], 6: [1.2, 0.5, 0.8], 5: [3, 0.5, 0.78], 4: [7, 0.5, 0.76], 3: [14, 0.5, 0.74], 2: [40, 0.62, 0.7], 1: [900, 0.55, 0.74], 0: [16000, 0.5, 0.6] };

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
      g.edge = new Uint8Array(g.n);
      this.levels = [g, ...L.levels.map((lv) => {
        const o = mk(lv.ij.length / 2), has = new Set();
        for (let i = 0; i < o.n; i++) { fill(o, i, lv.box[0] + lv.ij[2 * i] * lv.step, lv.box[2] + lv.ij[2 * i + 1] * lv.step); has.add(lv.ij[2 * i] * 1000 + lv.ij[2 * i + 1]); }
        // coastline dots: a land dot with sea on any side is drawn brighter, so the shape of the land reads at a glance
        o.edge = new Uint8Array(o.n);
        for (let i = 0; i < o.n; i++) { const a = lv.ij[2 * i], b = lv.ij[2 * i + 1]; o.edge[i] = has.has((a + 1) * 1000 + b) && has.has((a - 1) * 1000 + b) && has.has(a * 1000 + b + 1) && has.has(a * 1000 + b - 1) ? 0 : 1; }
        o.step = lv.step; o.box = lv.box; return o;
      })];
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
      // below layer 1 the camera slides from the airport to the 23L threshold and turns so the landing runs down the page
      const k = ss(1, 0.12, L), foc = RF.geo(0, 0), lat = lerp(TPE[0], foc[0], k), lon = lerp(TPE[1], foc[1], k);
      let rot = Math.PI / 2 - Math.atan2(-RF.hN, RF.hE); rot = Math.atan2(Math.sin(rot), Math.cos(rot)) * ss(1, 0.15, L);
      return {
        R, x: lerp(a[1], b[1], f) * this.W - px * 16, y: lerp(a[2], b[2], f) * this.H - py * 10, cr: Math.cos(rot), sr: Math.sin(rot),
        lon0: (lon + wob * 26 * Math.sin(t * 0.05)) * D2R, lat0: (lat - wob * 12) * D2R,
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
        this.drawClouds(g, L, t, P); this.drawTraffic(g, v, L, t, dt, P); this.drawBirds(g, L, t, P);
      } else this.drawClouds(g, L, 40, P);
      if (this.W < 760) { // on phones the text sits over the upper half: veil it so the scene reads below the copy
        const c = this.mixHex(P.bgTop[0], P.bgTop[1], k).slice(4, -1), veil = g.createLinearGradient(0, 0, 0, this.H * 0.55);
        veil.addColorStop(0, `rgba(${c},.92)`); veil.addColorStop(0.45, `rgba(${c},.7)`); veil.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = veil; g.fillRect(0, 0, this.W, this.H * 0.55);
      }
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
      const act = this.levels.map((lv, i) => (i === 0 ? 1 : ss(3.0, 4.4, pitch(lv))) * (globe ? 1 : ss(30, 17, pitch(lv))));
      const twOn = ss(9, 4, R / this.m) > 0.5; // Taiwan glows amber until it fills the view
      const narrow = this.W < 760, vig = (x, y) => { const top = narrow ? clamp((y / this.H - 0.36) / 0.34, 0.05, 1) : 1; if (globe) return top; const dx = (x - cx) / (this.W * 0.7), dy = (y - cy) / (this.H * 1.1); return top * clamp(1.3 - Math.sqrt(dx * dx + dy * dy), 0, 1); };
      const inner = lerp(0.5, 0.2, ss(2, 1, L)), tw = [], buckets = [[], [], [], []];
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
          const ux = R * lv.cl[i] * Math.sin(dl), uy = -R * (c0 * lv.sl[i] - s0 * lv.cl[i] * cd), x = cx + ux * v.cr - uy * v.sr, y = cy + ux * v.sr + uy * v.cr;
          if (x < -6 || y < -6 || x > this.W + 6 || y > this.H + 6) continue;
          const e = !globe && lv.edge[i], al = aa * (globe ? 0.35 + 0.65 * cosc : e ? 1 : inner) * vig(x, y); if (al < 0.03) continue;
          const k = this.lensK(x, y) * (e ? 1.2 : 1);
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
      // runway frame on screen (affine is exact enough at airport scale): P(s, c) = O + s·Us + c·Uc
      const O = this.ll(...RF.geo(0, 0), v, s0, c0), S1 = this.ll(...RF.geo(1000, 0), v, s0, c0), C1 = this.ll(...RF.geo(0, 1000), v, s0, c0);
      this.af = { ox: O[0], oy: O[1], sx: (S1[0] - O[0]) / 1000, sy: (S1[1] - O[1]) / 1000, cx: (C1[0] - O[0]) / 1000, cy: (C1[1] - O[1]) / 1000 };
      this.af.ppm = Math.hypot(this.af.sx, this.af.sy);
      this.drawPlaces(g, v, L, P, s0, c0);
      this.drawAirport(g, v, L, t, P, s0, c0);
    },
    project(p, v, s0, c0) {
      const lon = Math.atan2(p[1], p[0]), r = Math.hypot(p[0], p[1], p[2]), lat = Math.asin(p[2] / r), dl = lon - v.lon0;
      const cl = Math.cos(lat), sl = Math.sin(lat), cd = Math.cos(dl);
      const z = (s0 * sl + c0 * cl * cd) * r, x = cl * Math.sin(dl) * r, y = (c0 * sl - s0 * cl * cd) * r;
      const ux = v.R * x, uy = -v.R * y;
      return [v.x + ux * v.cr - uy * v.sr, v.y + ux * v.sr + uy * v.cr, z < 0 && x * x + y * y < 1];
    },
    ll(lat, lon, v, s0, c0) {
      const dl = lon * D2R - v.lon0, sl = Math.sin(lat * D2R), cl = Math.cos(lat * D2R), cd = Math.cos(dl);
      const ux = v.R * cl * Math.sin(dl), uy = -v.R * (c0 * sl - s0 * cl * cd);
      return [v.x + ux * v.cr - uy * v.sr, v.y + ux * v.sr + uy * v.cr];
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
    P(s, c) { const a = this.af; return [a.ox + s * a.sx + c * a.cx, a.oy + s * a.sy + c * a.cy]; },
    onScr(x, y, m) { return x > -m && y > -m && x < this.W + m && y < this.H + m; },
    // fill a runway-frame rectangle with dots at about `px` screen pixels apart
    rect(g, s0, s1, c0, c1, px, r) {
      const a = this.af, st = px / a.ppm, ns = Math.max(1, Math.round((s1 - s0) / st)), nc = Math.max(1, Math.round((c1 - c0) / st));
      for (let i = 0; i <= ns; i++) {
        const s = s0 + ((s1 - s0) * i) / ns, [rx, ry] = this.P(s, (c0 + c1) / 2);
        if (!this.onScr(rx, ry, (c1 - c0) * a.ppm + 20)) continue;
        for (let j = 0; j <= nc; j++) { const [x, y] = this.P(s, c0 + ((c1 - c0) * j) / nc); if (this.onScr(x, y, 4)) this.dot(g, x, y, r * this.lensK(x, y)); }
      }
    },
    drawPlaces(g, v, L, P, s0, c0) {
      const a = bell(L, 2, 0.8); if (a < 0.02) return;
      const zh = (document.documentElement.lang || "").startsWith("zh");
      g.font = "500 11px 'JetBrains Mono', monospace"; g.textBaseline = "middle";
      for (const [z, e, la, lo] of PLACES) {
        const [x, y] = this.ll(la, lo, v, s0, c0); if (!this.onScr(x, y, -8)) continue;
        g.strokeStyle = `rgba(${P.ink},${(a * 0.8).toFixed(2)})`; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, 3.2, 0, TAU); g.stroke();
        g.fillStyle = `rgba(${P.ink},${(a * 0.85).toFixed(2)})`; g.fillText(zh ? z + " " + e : e, x + 8, y);
      }
    },
    drawAirport(g, v, L, t, P, s0, c0) {
      const A = this.af, ppm = A.ppm;
      // TPE beacon: rings of dots pulsing outward over the map layers (gone once the runways take over)
      const bcn = ss(1.4, 2.1, L);
      const [tx, ty] = this.ll(TPE[0], TPE[1], v, s0, c0);
      if (bcn > 0.02) {
        for (let r = 0; r < 2; r++) {
          const ph = (t * 0.5 + r * 0.5) % 1, rad = 6 + ph * 34, n = 22;
          g.fillStyle = `rgba(${P.tw},${((1 - ph) * 0.9 * bcn).toFixed(2)})`; g.beginPath();
          for (let i = 0; i < n; i++) this.dot(g, tx + Math.cos((i / n) * TAU) * rad, ty + Math.sin((i / n) * TAU) * rad, 1.3);
          g.fill();
        }
        g.fillStyle = `rgba(${P.tw},${bcn})`; g.beginPath(); this.dot(g, tx, ty, 3); g.fill();
        g.font = "600 11px 'JetBrains Mono', monospace"; g.textBaseline = "middle"; g.fillStyle = `rgba(${P.tw},${bcn})`;
        g.fillText(L < 4 ? "TPE · TAOYUAN INTL" : "TPE", tx + 10, ty - 14);
      }
      this.drawApproach(g, L, t, P);
      const rw = ss(2.3, 1.5, L); if (rw < 0.02) return;
      const close = ss(0.9, 0.35, L);
      // ground lattice in the runway frame, so it turns and zooms with the map once the coastline grid is too coarse
      if (close > 0.02) {
        const det = A.sx * A.cy - A.sy * A.cx, inv = (x, y) => { const dx = x - A.ox, dy = y - A.oy; return [(dx * A.cy - dy * A.cx) / det, (A.sx * dy - A.sy * dx) / det]; };
        const cs = [inv(0, 0), inv(this.W, 0), inv(0, this.H), inv(this.W, this.H)], st = 13 / ppm;
        const sa = Math.min(...cs.map((q) => q[0])), sb = Math.max(...cs.map((q) => q[0])), ca = Math.min(...cs.map((q) => q[1])), cb = Math.max(...cs.map((q) => q[1]));
        g.fillStyle = `rgba(${P.land},${(0.2 * close).toFixed(2)})`; g.beginPath();
        for (let s = Math.floor(sa / st) * st; s < sb; s += st) for (let c = Math.floor(ca / st) * st; c < cb; c += st) {
          if (Math.abs(c) < 48 && s > -40 && s < RWYS[0].len + 40) continue;
          const [x, y] = this.P(s, c); if (this.onScr(x, y, 2)) this.dot(g, x, y, 0.9 * this.lensK(x, y));
        }
        g.fill();
      }
      // both runways as dot-filled strips, with designators at each end on the airport chart
      const surf = close > 0.5 ? 3.2 : 2.2;
      for (const r of RWYS) {
        const [sA, cA] = RF.loc(...r.b), [sB, cB] = RF.loc(...r.a), c = (cA + cB) / 2;
        g.fillStyle = close > 0.5 ? `rgba(${P.land},${(0.28 * rw).toFixed(2)})` : `rgba(${P.ink},${(0.8 * rw).toFixed(2)})`; g.beginPath();
        this.rect(g, sA, sB, c - 30, c + 30, surf, close > 0.5 ? 1.1 : 0.95); g.fill();
        const lab = rw * (1 - close);
        if (lab > 0.02) {
          g.font = "600 11px 'JetBrains Mono', monospace"; g.textAlign = "center"; g.fillStyle = `rgba(${P.tw},${lab.toFixed(2)})`;
          const off = 16 / ppm, [x1, y1] = this.P(sA - off, c), [x2, y2] = this.P(sB + off, c);
          g.fillText(r.ids[1], x1, y1); g.fillText(r.ids[0], x2, y2); g.textAlign = "left";
        }
      }
      // chart extras (layer 08): parallel taxiways and the terminal apron between the runways
      const chart = rw * (1 - close);
      if (chart > 0.02) {
        const c2 = RF.loc(...RWYS[1].b)[1], sg = Math.sign(c2);
        g.fillStyle = `rgba(${P.ink},${(0.45 * chart).toFixed(2)})`; g.beginPath();
        for (const cc of [sg * 200, c2 - sg * 200]) for (let s = 0; s < RWYS[0].len; s += 9 / ppm) { const [x, y] = this.P(s, cc); if (this.onScr(x, y, 2)) this.dot(g, x, y, 0.9); }
        g.fill();
        g.fillStyle = `rgba(${P.ink},${(0.3 * chart).toFixed(2)})`; g.beginPath();
        this.rect(g, 1300, 2500, Math.min(sg * 520, sg * 1000), Math.max(sg * 520, sg * 1000), 5, 1.1); g.fill();
        const [ax, ay] = this.P(1900, sg * 760), zh = (document.documentElement.lang || "").startsWith("zh");
        g.font = "500 10px 'JetBrains Mono', monospace"; g.textAlign = "center"; g.fillStyle = `rgba(${P.ink},${(0.85 * chart).toFixed(2)})`;
        g.fillText(zh ? "航廈與停機坪（示意）" : "TERMINALS · APRON (ILLUSTRATIVE)", ax, ay); g.textAlign = "left";
        const [lx, ly] = this.P(-900, 0); g.fillStyle = `rgba(${P.tw},${chart.toFixed(2)})`; g.font = "600 11px 'JetBrains Mono', monospace";
        g.fillText("RCTP · TPE", lx + 12, ly - 10);
      }
      if (close > 0.02) this.drawMarkings(g, L, t, P, close);
    },
    // final approach: the extended centreline of 23L with a dot every 10 px and a bigger dot each nautical mile
    drawApproach(g, L, t, P) {
      const a = ss(2.9, 2.3, L) * ss(0.25, 0.8, L); if (a < 0.02) return;
      const ppm = this.af.ppm, st = 10 / ppm;
      g.fillStyle = `rgba(${P.arc},${(0.75 * a).toFixed(2)})`; g.beginPath();
      for (let s = -st; s > -40000; s -= st) { const [x, y] = this.P(s, 0); if (!this.onScr(x, y, 40)) { if (s < -2000) break; continue; } this.dot(g, x, y, 1.1); }
      for (let n = 1; n <= 20; n++) { const [x, y] = this.P(-1852 * n, 0); if (this.onScr(x, y, 4)) this.dot(g, x, y, 2.4); }
      g.fill();
      const lab = this.P(Math.max(-9000, -220 / ppm), 0);
      g.font = "600 11px 'JetBrains Mono', monospace"; g.fillStyle = `rgba(${P.arc},${a.toFixed(2)})`;
      g.fillText("ILS 23L · 3°", lab[0] + 12, lab[1] - 8);
    },
    // layer 09: the 23L threshold close up — approach lights, threshold, designator, touchdown zone, aiming point, centreline
    drawMarkings(g, L, t, P, a) {
      const ppm = this.af.ppm, d = 2.6, r = Math.min(1.25, 0.5 + ppm * 0.6), white = this.dark() ? "236,243,255" : "20,40,80";
      const len = RWYS[0].len;
      g.fillStyle = `rgba(${white},${(0.92 * a).toFixed(2)})`; g.beginPath();
      for (const sd of [-1, 1]) for (let k = 0; k < 6; k++) { const c = sd * (3.4 + k * 4.4); this.rect(g, 6, 36, c - 0.9, c + 0.9, d, r); } // threshold piano keys
      // designator, upright for the reader: L above 23 (the letter sits nearer the threshold)
      const flip = this.af.cx > 0 ? 1 : -1, px = 2.3, glyph = (ch, s0, cMid) => {
        const G = GLYPH[ch]; for (let row = 0; row < 7; row++) for (let col = 0; col < 5; col++) if (G[row][col] === "1") {
          const [x, y] = this.P(s0 + row * px, cMid + flip * (col - 2) * px); this.dot(g, x, y, r * 1.15 * this.lensK(x, y));
        }
      };
      glyph("L", 46, 0); glyph("2", 68, -flip * 7.2); glyph("3", 68, flip * 7.2);
      for (let s = 110; s < len - 80; s += 50) this.rect(g, s, s + 30, -0.5, 0.5, d, r * 0.9); // centreline
      for (const [s, n] of [[150, 3], [450, 2], [600, 2], [750, 1], [900, 1]]) for (const sd of [-1, 1]) for (let k = 0; k < n; k++) { const c = sd * (10 + k * 3.6); this.rect(g, s, s + 22, c - 0.9, c + 0.9, d, r); }
      for (const sd of [-1, 1]) this.rect(g, 300, 350, sd * 9, sd * 17, d, r); // aiming point
      g.fill();
      // edge lights and the green threshold bar
      g.fillStyle = `rgba(${white},${(0.75 * a).toFixed(2)})`; g.beginPath();
      for (let s = 0; s < len; s += 60) for (const sd of [-1, 1]) { const [x, y] = this.P(s, sd * 31.5); if (this.onScr(x, y, 4)) this.dot(g, x, y, 1.6); }
      g.fill();
      g.fillStyle = `rgba(60,200,120,${a.toFixed(2)})`; g.beginPath();
      for (let c = -30; c <= 30; c += 3) { const [x, y] = this.P(-1.5, c); this.dot(g, x, y, 1.7); }
      g.fill();
      // approach lighting: barrettes every 30 m, a crossbar at 300 m, and the sequenced flasher running in to the threshold
      g.fillStyle = `rgba(${P.tw},${(0.8 * a).toFixed(2)})`; g.beginPath();
      for (let s = -30; s >= -900; s -= 30) for (let c = -4; c <= 4; c += 2) { const [x, y] = this.P(s, c); if (this.onScr(x, y, 4)) this.dot(g, x, y, 1.4); }
      for (let c = -15; c <= 15; c += 1.5) { const [x, y] = this.P(-300, c); this.dot(g, x, y, 1.3); }
      g.fill();
      const run = (t * 2) % 1, sR = -900 + run * 870, [fx, fy] = this.P(sR, 0);
      const glow = g.createRadialGradient(fx, fy, 0, fx, fy, 16); glow.addColorStop(0, `rgba(255,255,255,${(0.9 * a).toFixed(2)})`); glow.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = glow; g.beginPath(); g.arc(fx, fy, 16, 0, TAU); g.fill();
      const l1 = this.P(40, 44), l2 = this.P(40, -44), lab = l1[0] > l2[0] ? l1 : l2;
      g.font = "600 11px 'JetBrains Mono', monospace"; g.fillStyle = `rgba(${P.tw},${a.toFixed(2)})`;
      g.fillText("RWY 23L", lab[0] + 4, lab[1]); g.fillText("3,800 × 60 M", lab[0] + 4, lab[1] + 15);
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
      const a = bell(L, 2.55, 0.55) * 0.85; if (a < 0.02) return;
      const st = 13, ox = t * 0.05, oy = (window.Sky ? Sky.drift : 0) * 3 + t * 0.008, cover = lerp(0.62, 0.5, bell(L, 2.55, 0.25));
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
    sprite(g, P, x, y, ang, s, al, rgb) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      g.fillStyle = `rgba(${rgb || P.ink},${clamp(al, 0, 1).toFixed(2)})`; g.beginPath();
      for (const [dx, dy] of this.planeDots) this.dot(g, x + (dx * ca - dy * sa) * s, y + (dx * sa + dy * ca) * s, s * 0.42);
      g.fill();
    },
    drawTraffic(g, v, L, t, dt, P) {
      const cruise = bell(L, 3, 0.8);
      if (cruise > 0.03) { // cruising airliner with a dotted contrail
        const f = (t * 0.035) % 1.2;
        if (f < 1.05) {
          const x = lerp(-0.08, 1.08, f) * this.W, y = this.H * (0.24 + f * 0.06);
          for (let q = 1; q < 26; q++) { g.fillStyle = `rgba(${P.cloud},${(cruise * 0.6 * (1 - q / 26)).toFixed(2)})`; g.beginPath(); this.dot(g, x - q * 9, y - q * 0.5 + 5, 1.3); this.dot(g, x - q * 9, y - q * 0.5 - 5, 1.3); g.fill(); }
          this.sprite(g, P, x, y, Math.PI / 2 + 0.05, 1.9, cruise);
        }
      }
      // one airliner flies the 23L approach from layer 07 down to the touchdown on layer 09
      const ap = ss(2.9, 2.3, L); if (ap < 0.03) { this.ap = null; return; }
      const A = this.af, ppm = A.ppm, ux = -A.sx / ppm, uy = -A.sy / ppm;
      // start just outside the screen edge on the approach side, so the airliner is always in view soon
      const inside = this.onScr(A.ox, A.oy, 0), ex = ux > 0 ? (this.W - A.ox) / ux : ux < 0 ? -A.ox / ux : 1e9, ey = uy > 0 ? (this.H - A.oy) / uy : uy < 0 ? -A.oy / uy : 1e9;
      const sMin = -clamp(((inside ? Math.min(ex, ey) : Math.hypot(this.W, this.H)) + 60) / ppm, 300, 40000);
      if (!this.ap || this.ap.s > 2000 || this.ap.s < sMin * 1.6) this.ap = { s: sMin, puff: [] };
      const p = this.ap, v0 = 80 / ppm, spd = p.s < 300 ? v0 : v0 * (0.12 + 0.88 * clamp(1 - (p.s - 300) / 1500, 0, 1));
      const s1 = p.s + spd * dt / 1000;
      if (p.s < 300 && s1 >= 300) for (let i = 0; i < 18; i++) p.puff.push({ s: 300 + rnd(-6, 6), c: (i % 2 ? 1 : -1) * rnd(3, 7), vs: rnd(-4, 4), vc: rnd(-3, 3), age: 0 });
      p.s = s1;
      const [x, y] = this.P(p.s, 0), ang = Math.atan2(A.sy, A.sx) + Math.PI / 2;
      const alt = Math.max(0, 300 - p.s) * 0.0524, sc = Math.max(1.5, (64 * ppm) / 18) * (1 + Math.min(0.25, alt / 1200));
      const fade = ap * clamp((p.s - sMin) / (-sMin * 0.12), 0, 1) * clamp((2000 - p.s) / 300, 0, 1);
      const close = ss(1.1, 0.4, L);
      if (close > 0.02 && alt > 0) this.sprite(g, P, x + alt * ppm * 0.55, y + alt * ppm * 0.3, ang, sc, fade * close * 0.22, P.land); // ground shadow
      for (let i = p.puff.length - 1; i >= 0; i--) { // tyre smoke at touchdown
        const q = p.puff[i]; q.age += dt / 1000; q.s += q.vs * dt / 1000; q.c += q.vc * dt / 1000; if (q.age > 1.6) { p.puff.splice(i, 1); continue; }
        const [qx, qy] = this.P(q.s, q.c); g.fillStyle = `rgba(${P.cloud},${(close * 0.55 * (1 - q.age / 1.6)).toFixed(2)})`; g.beginPath(); this.dot(g, qx, qy, (1.5 + q.age * 5) * Math.min(1.6, ppm)); g.fill();
      }
      this.sprite(g, P, x, y, ang, sc, fade);
      if (p.s < 0 && close < 0.5) { // nav light blinking on the approach
        if (Math.sin(t * 6) > 0.6) { g.fillStyle = `rgba(255,90,80,${fade.toFixed(2)})`; g.beginPath(); this.dot(g, x, y, 1.8); g.fill(); }
      }
    },
    drawBirds(g, L, t, P) {
      const a = bell(L, 0.6, 0.45); if (a < 0.02) return;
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
