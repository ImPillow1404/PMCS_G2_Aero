/* Atmosphere shader: one full-screen WebGL canvas that paints the sky for the current altitude layer.
   Responsibility: background only. Content never depends on it. Falls back to CSS gradients when
   WebGL is unavailable, and renders a single still frame under prefers-reduced-motion. */
(function () {
  "use strict";

  // Per-layer parameters. Colours are linear-ish sRGB 0..1. [day, night]
  // top, mid, bottom sky; sun, clouds, stars, aurora, earth, ozone, ground, nlc, sats, nebula, cloudY
  const L = (top, mid, bot, o) => Object.assign({ top, mid, bot, sun: 0, clouds: 0, stars: 0, aurora: 0, earth: 0, ozone: 0, ground: 0, nlc: 0, sats: 0, nebula: 0, cloudY: 0.35 }, o);
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const DAY = [
    L(hex("#7fa7d6"), hex("#f3c9a0"), hex("#ffb26b"), { sun: 1.0, clouds: 0.35, ground: 1, cloudY: 0.42 }),            // 0 ground / runway at sunrise
    L(hex("#3f86d8"), hex("#8cc2f0"), hex("#e4f1fb"), { sun: 0.75, clouds: 0.95, cloudY: 0.30 }),                      // 1 troposphere
    L(hex("#1d4f9c"), hex("#4f8fd6"), hex("#b9d9f2"), { sun: 0.6, clouds: 0.25, ozone: 1, cloudY: 0.12 }),            // 2 stratosphere
    L(hex("#0f2a63"), hex("#2c5aa6"), hex("#86b6e3"), { sun: 0.45, nlc: 1, stars: 0.15 }),                             // 3 mesosphere
    L(hex("#081534"), hex("#16346f"), hex("#4f86c6"), { sun: 0.4, earth: 1, stars: 0.35 }),                            // 4 Karman line
    L(hex("#050c22"), hex("#0d2350"), hex("#2a5a96"), { aurora: 1, earth: 0.85, stars: 0.6 }),                          // 5 thermosphere
    L(hex("#03081a"), hex("#081633"), hex("#163a6a"), { earth: 0, stars: 0.85, sats: 0 }),                            // 6 exosphere
    L(hex("#020512"), hex("#050b22"), hex("#0b1a3a"), { stars: 1.0 }),                                                  // 7 celestial navigation
    L(hex("#02030b"), hex("#060818"), hex("#0d1030"), { stars: 1.0, nebula: 1 }),                                       // 8 deep space
  ];
  const NIGHT = [
    L(hex("#0a1430"), hex("#1b2b52"), hex("#3a3f6a"), { clouds: 0.25, ground: 1, stars: 0.55, cloudY: 0.42 }),
    L(hex("#0a1736"), hex("#16305e"), hex("#2b4c80"), { clouds: 0.75, stars: 0.35, cloudY: 0.30 }),
    L(hex("#071230"), hex("#102655"), hex("#24467a"), { clouds: 0.18, ozone: 0.6, stars: 0.5, cloudY: 0.12 }),
    L(hex("#050d26"), hex("#0c1d47"), hex("#1d3a6c"), { nlc: 1, stars: 0.7 }),
    L(hex("#040a1f"), hex("#0a1838"), hex("#183462"), { earth: 1, stars: 0.8 }),
    L(hex("#03081a"), hex("#081530"), hex("#12305a"), { aurora: 1, earth: 0.85, stars: 0.85 }),
    L(hex("#020614"), hex("#061026"), hex("#0e2648"), { earth: 0, stars: 1, sats: 0 }),
    L(hex("#01030c"), hex("#040818"), hex("#08132c"), { stars: 1 }),
    L(hex("#010209"), hex("#040614"), hex("#0a0c26"), { stars: 1, nebula: 1 }),
  ];
  const KEYS = ["sun", "clouds", "stars", "aurora", "earth", "ozone", "ground", "nlc", "sats", "nebula", "cloudY"];

  const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
  const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uPtr;
uniform vec3 uTop, uMid, uBot;
uniform float uSun, uClouds, uStars, uAurora, uEarth, uOzone, uGround, uNlc, uSats, uNebula, uCloudY, uNight, uSink;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*n2(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;            // 0..1, y up
  float asp = uRes.x / uRes.y;
  vec2 q = vec2((uv.x-.5)*asp, uv.y);
  q += (uPtr-.5)*vec2(.015,.01);               // gentle parallax
  // sky gradient
  vec3 col = mix(uBot, uMid, smoothstep(0., .55, uv.y));
  col = mix(col, uTop, smoothstep(.45, 1., uv.y));
  // nebula (deep space)
  if (uNebula > .01) {
    float nb = fbm(q*1.6 + vec2(uTime*.004, 0.));
    float nb2 = fbm(q*3.1 - vec2(0., uTime*.003) + 4.);
    vec3 neb = mix(vec3(.16,.10,.36), vec3(.05,.32,.42), nb2);
    col += neb * smoothstep(.45,.9,nb) * .55 * uNebula;
  }
  // stars
  if (uStars > .01) {
    vec2 g = uv*uRes/3.2; vec2 id = floor(g); vec2 f = fract(g)-.5;
    float r = h21(id);
    float s = step(.9965 - .002*uStars, r);
    float tw = .55 + .45*sin(uTime*(1.2+r*3.) + r*40.);
    float d = length(f);
    col += vec3(.9,.93,1.) * s * smoothstep(.5,.0,d) * tw * uStars * smoothstep(.15,.6,uv.y + .35*uStars);
  }
  // aurora curtains (thermosphere)
  if (uAurora > .01) {
    float x = q.x*1.3 + uTime*.03;
    float band = fbm(vec2(x*1.2, uTime*.05));
    float y0 = .55 + .12*sin(x*2.1 + band*3.);
    float curtain = smoothstep(.0,.25, uv.y - y0 + .25) * smoothstep(.42,.0, uv.y - y0);
    float rays = .75 + .25*sin(q.x*22. + band*9. + uTime*.3);
    vec3 ac = mix(vec3(.18,.95,.62), vec3(.55,.35,.95), smoothstep(.0,.35, uv.y-y0));
    col += ac * curtain * rays * .42 * uAurora;
  }
  // earth limb (Karman line and above)
  if (uEarth > .01) {
    vec2 c = vec2(0., -2.35 + .35*(1.-uEarth));
    float dd = length(q - c) - 2.6;
    float planet = smoothstep(.004,-.004, dd);
    vec3 land = mix(vec3(.04,.12,.26), vec3(.10,.28,.46), fbm(q*5.+vec2(uTime*.002,0.)));
    float cloudsE = smoothstep(.55,.8, fbm(q*7. + vec2(uTime*.004,0.)));
    land = mix(land, vec3(.85,.9,.95), cloudsE*.6);
    float rim = exp(-abs(dd)*55.) * (1.-planet*.4);
    col = mix(col, land, planet*uEarth);
    col += vec3(.35,.65,1.) * rim * 1.3 * uEarth;
    col += vec3(.2,.45,.9) * exp(-max(dd,0.)*9.) * .35 * uEarth;
  }
  // ozone band (stratosphere)
  if (uOzone > .01) {
    float y = .62 + .02*sin(q.x*3. + uTime*.05);
    float b = exp(-pow((uv.y - y)*16., 2.));
    col += vec3(1., .72, .45) * b * .22 * uOzone;
    col += vec3(.55,.75,1.) * exp(-pow((uv.y - y - .05)*9., 2.)) * .10 * uOzone;
  }
  // noctilucent clouds (mesosphere)
  if (uNlc > .01) {
    vec2 w = vec2(q.x*2.2 + uTime*.01, uv.y*9.);
    float streak = fbm(w + fbm(w*1.7)*1.5);
    float m = smoothstep(.55,.78, streak) * smoothstep(.25,.45,uv.y) * smoothstep(.85,.6,uv.y);
    col += vec3(.45,.8,1.) * m * .55 * uNlc;
  }
  // sun
  if (uSun > .01) {
    vec2 sp = vec2(.33*asp, mix(.12, .78, 1.-uGround*.9) + .22*uSink*uGround);
    float sd = length(q - vec2(sp.x, sp.y));
    col += vec3(1., .86, .62) * exp(-sd*7.) * .55 * uSun;
    col += vec3(1., .97, .9) * smoothstep(.055,.045, sd) * uSun * (1.-uNight);
  }
  // clouds
  if (uClouds > .01) {
    float speed = uTime*.012;
    vec2 cp = vec2(q.x*1.4 + speed, (uv.y - uCloudY)*3.2);
    float base = fbm(cp*1.3) + .5*fbm(cp*3.1 + 3.);
    float mask = smoothstep(.58 - .22*uClouds, .95, base);
    float heightFade = smoothstep(.0,.1, uv.y - uCloudY + .2) * smoothstep(.55,.15, uv.y - uCloudY);
    float shade = fbm(cp*2.5 + vec2(0.,.4));
    vec3 lit = mix(vec3(1.,.98,.96), vec3(1.,.86,.74), uGround);
    vec3 cc = mix(lit*(.78+.22*shade), vec3(.32,.38,.55), uNight*.7);
    col = mix(col, cc, mask * heightFade * uClouds);
    // far cloud deck below (troposphere looks down on a sea of clouds)
    float deck = smoothstep(.62,.82, fbm(vec2(q.x*2.2 + speed*1.6, uv.y*14.))) * smoothstep(.22,.0, uv.y);
    col = mix(col, cc, deck * uClouds * (1.-uGround));
  }
  // satellites (exosphere)
  if (uSats > .01) {
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float t = fract(uTime*(.012 + fi*.004) + fi*.27);
      vec2 sp = vec2(mix(-.7*asp, .7*asp, t), .55 + .1*fi + .05*sin(t*6.28));
      float d = length(q - sp);
      float blink = step(.5, fract(uTime*.8 + fi*.3));
      col += vec3(1.,.95,.85) * smoothstep(.006,.0,d) * (.6+.4*blink) * uSats;
    }
  }
  // ground: horizon silhouette and runway lights at sunrise
  if (uGround > .01 && uSink < .99) {
    float hz = .16 + .015*fbm(vec2(q.x*3.,1.)) - .26*uSink;
    float land = smoothstep(hz+.003, hz-.003, uv.y);
    vec3 landCol = mix(vec3(.10,.10,.16), vec3(.03,.04,.08), uNight);
    col = mix(col, landCol, land*uGround);
    // runway edge lights in perspective toward the horizon
    float y = uv.y;
    if (y < hz) {
      float depth = (hz - y) / hz;                 // 0 at horizon, 1 at bottom
      float halfw = mix(.01, .42, depth) ;
      float rowId = floor(pow(depth, .55)*18.);
      float rowF = fract(pow(depth, .55)*18.);
      float rowMask = smoothstep(.5,.0,abs(rowF-.5)*2.6);
      float lx = abs(q.x) - halfw*asp*.55;
      float light = smoothstep(.012*depth+.002, 0., abs(lx)) * rowMask;
      float pulse = .6 + .4*sin(uTime*2. - rowId*.6);
      col += vec3(1., .78, .45) * light * pulse * uGround;
    }
  }
  // vignette + dither
  col *= .92 + .08*smoothstep(1.2,.2,length(uv-.5));
  col += (h21(gl_FragCoord.xy + uTime) - .5) / 255.;
  gl_FragColor = vec4(col, 1.);
}`;

  const Sky = {
    layer: 0, night: 0, sink: 1, drift: 0, cur: null, gl: null, ok: false, raf: 0, reduce: false, ptr: [0.5, 0.5], t0: performance.now(),
    init(canvas) {
      this.canvas = canvas;
      this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
      if (!gl) { document.documentElement.classList.add("no-webgl"); return; }
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      try {
        const prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);
        const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        this.u = {};
        for (const n of ["uRes", "uTime", "uPtr", "uTop", "uMid", "uBot", "uNight", "uSink", ...KEYS.map((k) => "u" + k[0].toUpperCase() + k.slice(1))]) this.u[n] = gl.getUniformLocation(prog, n);
        this.gl = gl; this.ok = true;
      } catch (e) { console.warn("sky shader disabled:", e.message); document.documentElement.classList.add("no-webgl"); return; }
      canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.ok = false; cancelAnimationFrame(this.raf); document.documentElement.classList.add("no-webgl"); });
      this.resize(); addEventListener("resize", () => { this.resize(); this.still(); });
      if (!this.reduce) {
        addEventListener("pointermove", (e) => { this.ptr = [e.clientX / innerWidth, 1 - e.clientY / innerHeight]; }, { passive: true });
        document.addEventListener("visibilitychange", () => (document.hidden ? cancelAnimationFrame(this.raf) : this.loop()));
        this.loop();
      }
    },
    resize() {
      if (!this.gl) return;
      const scale = Math.min(devicePixelRatio || 1, 1) * 0.6; // clouds are soft: render at reduced resolution
      this.canvas.width = Math.max(2, Math.round(innerWidth * scale));
      this.canvas.height = Math.max(2, Math.round(innerHeight * scale));
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    },
    params() {
      const eff = Math.min(8, Math.max(0, this.layer - this.drift));
      const i = Math.floor(eff), f = eff - i, j = Math.min(8, i + 1);
      const mix = (a, b, t) => a + (b - a) * t;
      const pick = (tab) => { const A = tab[i], B = tab[j], o = {}; for (const k of ["top", "mid", "bot"]) o[k] = A[k].map((v, n) => mix(v, B[k][n], f)); for (const k of KEYS) o[k] = mix(A[k], B[k], f); return o; };
      const d = pick(DAY), n = pick(NIGHT), o = {};
      for (const k of ["top", "mid", "bot"]) o[k] = d[k].map((v, x) => mix(v, n[k][x], this.night));
      for (const k of KEYS) o[k] = mix(d[k], n[k], this.night);
      return o;
    },
    draw() {
      if (!this.ok) return;
      const gl = this.gl, u = this.u, p = this.params();
      gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
      gl.uniform1f(u.uTime, this.reduce ? 12.0 : (performance.now() - this.t0) / 1000);
      gl.uniform2f(u.uPtr, this.ptr[0], this.ptr[1]);
      gl.uniform3fv(u.uTop, p.top); gl.uniform3fv(u.uMid, p.mid); gl.uniform3fv(u.uBot, p.bot);
      gl.uniform1f(u.uNight, this.night); gl.uniform1f(u.uSink, this.sink);
      for (const k of KEYS) gl.uniform1f(u["u" + k[0].toUpperCase() + k.slice(1)], p[k]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    loop() { cancelAnimationFrame(this.raf); const tick = () => { this.draw(); this.raf = requestAnimationFrame(tick); }; tick(); },
        // Scroll-linked state: drift lowers the sky toward the next layer down; sink hides the ground (1) or lands on it (0).
    scroll(drift, sink) { this.drift = Math.max(0, drift); this.sink = Math.max(0, Math.min(1, sink)); this.still(); },
    still() { if (this.reduce) this.draw(); if (window.FX) FX.still(); },
    // Animate to a layer / theme. GSAP drives the numbers; without GSAP or under reduced motion, jump.
    go(layer, night) {
      // fold the scroll drift into the layer so a tab change continues from the sky the reader is looking at
      this.layer = Math.max(0, this.layer - this.drift); this.drift = 0;
      const target = { layer, night: night ? 1 : 0 };
      if (window.gsap && !this.reduce) {
        gsap.to(this, { ...target, duration: 1.4, ease: "power2.inOut", overwrite: true, onUpdate: () => this.still() });
      } else { Object.assign(this, target); this.still(); }
    },
  };
  window.Sky = Sky;
})();
