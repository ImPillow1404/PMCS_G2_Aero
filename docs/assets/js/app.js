/* Aero Intelligence — static front end. Reads only public JSON in ./data. No API keys, no backend. */
(function () {
  "use strict";

  const TABS = [
    { id: "overview", n: "01" }, { id: "dashboard", n: "02" }, { id: "macro", n: "03" },
    { id: "business-model", n: "04" }, { id: "competition", n: "05" }, { id: "strategy", n: "06" },
    { id: "jobs", n: "07" }, { id: "decision", n: "08" }, { id: "methodology", n: "09" },
  ];
  // Altitude layers, in tab order: the journey descends from deep space (01) to the runway (09).
  // The sky shader numbers its layers the other way (0 = ground, 8 = deep space): see skyLayer().
  const LAYERS = [
    { ghost: "Deep Space", alt: "∞" },
    { ghost: "Celestial Nav", alt: "> 10,000 km" },
    { ghost: "Exosphere", alt: "600–10,000 km" },
    { ghost: "Thermosphere", alt: "85–600 km" },
    { ghost: "Kármán Line", alt: "100 km" },
    { ghost: "Mesosphere", alt: "50–85 km" },
    { ghost: "Stratosphere", alt: "12–50 km" },
    { ghost: "Troposphere", alt: "0–12 km" },
    { ghost: "Runway", alt: "0 m" },
  ];
  const ORDER = ["2646", "2618", "2610", "6757"];
  const SERIES_VAR = { "2646": "--series-1", "2618": "--series-2", "2610": "--series-3", "6757": "--series-4" };
  const POINT = { "2646": "circle", "2618": "rect", "2610": "triangle", "6757": "rectRot" };

  const store = {
    get(k, d) { try { const v = localStorage.getItem("aero." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("aero." + k, JSON.stringify(v)); } catch (e) {} },
  };

  const state = {
    lang: store.get("lang", "zh"),
    tab: "overview",
    companies: store.get("companies", ["2646", "2618", "2610"]),
    freq: "Q",
    start: "2021Q4",
    end: null,
    metric: "revenue",
    includeLcc: false,
    includeProxy: false,
    scenario: "balanced",
    weights: null,
    jobFilters: {},
  };

  let D = {}; // loaded data
  let prevLayer = null; // eslint-disable-line no-unused-vars
  const charts = {};

  /* ---------- helpers ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "style") n.setAttribute("style", v);
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };
  const t = (k) => (I18N[state.lang] && I18N[state.lang][k]) || I18N.zh[k] || k;
  const L = (o) => (o == null ? "" : typeof o === "string" ? o : o[state.lang] || o.zh || o.en || "");
  const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const color = (tk) => cssVar(SERIES_VAR[tk]);
  const co = (tk) => D.companies.find((c) => c.ticker === tk);
  const coName = (tk) => (state.lang === "en" ? co(tk).en : co(tk).zh);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : null);
  const fmt = (v, unit, dp) => {
    if (v === null || v === undefined || Number.isNaN(v)) return null;
    const d = dp !== undefined ? dp : Number.isInteger(v) || Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : 2;
    const s = Number(v).toLocaleString(state.lang === "en" ? "en-GB" : "zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
    return unit === "%" ? s + "%" : s;
  };
  const naSpan = (reason) => el("span", { class: "na", title: reason || "" }, t("na"));

  /* ---------- periods ---------- */
  const qIndex = (p) => parseInt(p.slice(0, 4), 10) * 4 + parseInt(p.slice(5), 10) - 1;
  const qLabel = (i) => `${Math.floor(i / 4)}Q${(i % 4) + 1}`;
  function quarterRange(a, b) { const out = []; for (let i = qIndex(a); i <= qIndex(b); i++) out.push(qLabel(i)); return out; }

  /* ---------- base records (flows + stocks per quarter / year) ---------- */
  const FIN_FLOWS = ["revenue", "operating_income", "net_income_parent", "eps", "cfo", "cfi", "cff", "capex", "fcf", "lease_principal_paid"];
  const FIN_STOCKS = ["equity_parent", "total_assets", "total_liabilities", "debt_ratio", "cash", "current_ratio", "right_of_use_assets", "lease_liabilities"];
  const OPS_FLOWS = ["passengers", "ask", "rpk", "flights", "cargo_tonnes", "departures", "delayed"];
  const BASE = {}; // BASE[tk].Q[period], BASE[tk].A[year]

  function buildBase() {
    for (const tk of ORDER) {
      const Q = {}, A = {};
      const fin = D.metrics.companies[tk];
      for (const p of fin.periods) if (p.freq === "Q") Q[p.period] = { ...p, _src: "S-FINMIND" };
      for (const a of fin.annual) A[a.period] = { ...a, _src: "S-FINMIND" };
      for (const r of D.ops.quarterly_traffic.filter((x) => x.company === tk)) {
        Q[r.period] = Object.assign(Q[r.period] || { period: r.period }, { passengers: r.passengers, ask: r.ask, rpk: r.rpk, flights: r.flights, cargo_tonnes: r.cargo_tonnes });
      }
      // annual ops: 12 complete months only
      const byYear = {};
      for (const r of D.ops.monthly_traffic.filter((x) => x.company === tk)) (byYear[r.month.slice(0, 4)] = byYear[r.month.slice(0, 4)] || []).push(r);
      for (const [y, rs] of Object.entries(byYear)) {
        if (rs.length !== 12) continue;
        const s = (k) => (rs.some((r) => r[k] == null) ? null : rs.reduce((a, r) => a + r[k], 0));
        A[y] = Object.assign(A[y] || { period: y }, { passengers: s("passengers"), ask: s("ask"), rpk: s("rpk"), flights: s("flights"), cargo_tonnes: s("cargo_tonnes") });
      }
      // on-time: monthly -> quarter / year sums of departures and delayed flights
      const otq = {}, oty = {};
      for (const r of D.ops.on_time.filter((x) => x.company === tk)) {
        const y = r.month.slice(0, 4), m = parseInt(r.month.slice(5), 10), q = `${y}Q${Math.floor((m - 1) / 3) + 1}`;
        (otq[q] = otq[q] || []).push(r); (oty[y] = oty[y] || []).push(r);
      }
      for (const [q, rs] of Object.entries(otq)) if (rs.length === 3) Object.assign(Q[q] = Q[q] || { period: q }, { departures: rs.reduce((a, r) => a + r.departures, 0), delayed: rs.reduce((a, r) => a + r.delayed, 0) });
      for (const [y, rs] of Object.entries(oty)) if (rs.length === 12) Object.assign(A[y] = A[y] || { period: y }, { departures: rs.reduce((a, r) => a + r.departures, 0), delayed: rs.reduce((a, r) => a + r.delayed, 0) });
      for (const r of D.ops.market_share.filter((x) => x.company === tk)) if (r.months === "1-12") Object.assign(A[String(r.year)] = A[String(r.year)] || { period: String(r.year) }, { intl_share: r.intl_passenger_share, intl_passengers: r.intl_passengers });
      for (const r of D.ops.fleet.filter((x) => x.company === tk)) Object.assign(A[String(r.year_end)] = A[String(r.year_end)] || { period: String(r.year_end) }, { aircraft: r.aircraft, avg_age: r.avg_age_years });
      for (const r of D.ops.routes.filter((x) => x.company === tk)) Object.assign(A[String(r.year)] = A[String(r.year)] || { period: String(r.year) }, { routes: r.routes_total, routes_pax: r.routes_passenger });
      BASE[tk] = { Q, A };
    }
  }

  // Aggregate a record for (tk, freq, period). TTM = 4 consecutive standalone quarters ending at period.
  function rec(tk, freq, period) {
    const B = BASE[tk];
    if (freq === "A") return B.A[period] || null;
    if (freq === "Q") return B.Q[period] || null;
    const i = qIndex(period), qs = [0, 1, 2, 3].map((k) => B.Q[qLabel(i - k)]);
    const last = B.Q[period];
    if (!last) return null;
    const out = { period };
    for (const k of [...FIN_FLOWS, ...OPS_FLOWS]) out[k] = qs.some((q) => !q || q[k] == null) ? null : qs.reduce((a, q) => a + q[k], 0);
    for (const k of FIN_STOCKS) out[k] = last[k];
    return out;
  }
  function prevRec(tk, freq, period) {
    if (freq === "A") return BASE[tk].A[String(parseInt(period, 10) - 1)] || null;
    if (freq === "Q") return BASE[tk].Q[qLabel(qIndex(period) - 1)] || null;
    return BASE[tk].Q[qLabel(qIndex(period) - 4)] || null;
  }
  const div = (a, b, s) => (a == null || b == null || b === 0 ? null : (a / b) * (s || 1));

  /* ---------- metric dictionary (PRD s.5) ---------- */
  // tag: statement_fact (financial statements) | document_fact (CAA / official)
  const M = [
    { id: "revenue", cat: "FIN", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.revenue },
    { id: "operating_income", cat: "FIN", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.operating_income },
    { id: "operating_margin", cat: "FIN", unit: "%", tag: "statement_fact", src: "S-FINMIND", f: (r) => div(r.operating_income, r.revenue, 100), better: "high" },
    { id: "eps", cat: "FIN", unit: "TWD/share", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.eps },
    { id: "roe", cat: "FIN", unit: "%", tag: "statement_fact", src: "S-FINMIND", better: "high",
      f: (r, p) => { if (!p || r.equity_parent == null || p.equity_parent == null) return null; const avg = (r.equity_parent + p.equity_parent) / 2; return avg <= 0 ? null : div(r.net_income_parent, avg, 100); } },
    { id: "debt_ratio", cat: "RISK", unit: "%", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.debt_ratio, better: "low" },
    { id: "cfo", cat: "RISK", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.cfo },
    { id: "cfo_margin", cat: "RISK", unit: "%", tag: "statement_fact", src: "S-FINMIND", f: (r) => div(r.cfo, r.revenue, 100), better: "high" },
    { id: "fcf", cat: "RISK", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.fcf },
    { id: "lease_principal_paid", cat: "RISK", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => (r.lease_principal_paid == null ? null : -r.lease_principal_paid) },
    { id: "lease_liabilities", cat: "RISK", unit: "TWD mn", tag: "statement_fact", src: "S-FINMIND", f: (r) => r.lease_liabilities, gap: "gap.lease" },
    { id: "passengers", cat: "OPS", unit: "pax", tag: "document_fact", src: "S-CAA-1738", f: (r) => r.passengers },
    { id: "load_factor", cat: "OPS", unit: "%", tag: "document_fact", src: "S-CAA-1738", f: (r) => div(r.rpk, r.ask, 100), better: "high" },
    { id: "on_time", cat: "OPS", unit: "%", tag: "document_fact", src: "S-CAA-1750", f: (r) => (r.departures ? (1 - r.delayed / r.departures) * 100 : null), better: "high" },
    { id: "intl_share", cat: "MKT", unit: "%", tag: "document_fact", src: "S-CAA-1742", f: (r) => r.intl_share, native: "A", better: "high" },
    { id: "routes", cat: "MKT", unit: "routes", tag: "document_fact", src: "S-CAA-1748", f: (r) => r.routes, native: "A" },
    { id: "destinations", cat: "MKT", unit: "", tag: "document_fact", src: "S-CAA-1747", f: () => null, gap: "gap.destinations" },
    { id: "flights", cat: "MKT", unit: "flights", tag: "document_fact", src: "S-CAA-1738", f: (r) => r.flights },
    { id: "aircraft", cat: "FLT", unit: "aircraft", tag: "document_fact", src: "S-CAA-1733", f: (r) => r.aircraft, native: "A" },
    { id: "avg_age", cat: "FLT", unit: "years", tag: "document_fact", src: "S-CAA-1733", f: (r) => r.avg_age, native: "A" },
    { id: "fuel_cost", cat: "COST", unit: "TWD mn", tag: "statement_fact", src: null, f: () => null, gap: "gap.fuel" },
    { id: "personnel_cost", cat: "COST", unit: "TWD mn", tag: "statement_fact", src: null, f: () => null, gap: "gap.personnel" },
    { id: "ask", cat: "CAP", unit: "mn seat-km", tag: "document_fact", src: "S-CAA-1738", f: (r) => div(r.ask, 1e6) },
    { id: "rpk", cat: "CAP", unit: "mn pax-km", tag: "document_fact", src: "S-CAA-1738", f: (r) => div(r.rpk, 1e6) },
    { id: "cask_proxy", cat: "CAP", unit: "TWD/seat-km", tag: "ai_inference", proxy: true, src: "S-FINMIND", f: (r) => (r.revenue == null || r.operating_income == null ? null : div((r.revenue - r.operating_income) * 1e6, r.ask)), better: "low" },
    { id: "rask_proxy", cat: "CAP", unit: "TWD/seat-km", tag: "ai_inference", proxy: true, src: "S-FINMIND", f: (r) => div(r.revenue * 1e6, r.ask), better: "high" },
  ];
  const metric = (id) => M.find((m) => m.id === id);

  function value(tk, m, freq, period) {
    if (m.native && m.native !== freq) return { v: null, why: t("gap.native_annual") };
    if (m.gap) return { v: null, why: t(m.gap) };
    const r = rec(tk, freq, period);
    if (!r) return { v: null, why: t("gap.no_record") };
    const v = m.f(r, prevRec(tk, freq, period));
    if (v == null || !isFinite(v)) return { v: null, why: m.id === "roe" ? t("gap.roe") : t("gap.missing_input") };
    return { v };
  }

  function periodsFor(freq) {
    if (freq === "A") return ["2020", "2021", "2022", "2023", "2024", "2025"];
    return quarterRange(state.start, state.end);
  }
  const latestQ = () => state.end;

  /* ---------- rendering primitives ---------- */
  function tagEl(tag) { return el("span", { class: "tag " + tag }, t("tag." + tag)); }
  function sourceLinks(ids) {
    const frag = el("span", { class: "srcs" });
    (ids || []).forEach((id, i) => {
      const s = D.sources.find((x) => x.id === id);
      if (!s) return;
      if (i) frag.append(" · ");
      const u = safeUrl(s.url);
      frag.append(u ? el("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, L(s.title)) : L(s.title));
    });
    return frag;
  }
  function claimEl(c) {
    return el("div", { class: "claim " + c.tag },
      el("div", {}, tagEl(c.tag), c.period ? el("span", { class: "small muted" }, " " + c.period) : null),
      el("p", {}, L(c)),
      c.limit ? el("p", { class: "small muted" }, t("limit") + "：" + L(c.limit)) : null,
      c.sources && c.sources.length ? el("div", { class: "srcs" }, t("sources") + "：", sourceLinks(c.sources)) : null);
  }
  const icon = (name) => { const s = el("span", { class: "ic", "aria-hidden": "true" }); s.innerHTML = (window.ICONS || {})[name] || ""; return s; };
  const layerIdx = (id) => TABS.findIndex((x) => x.id === id);
  const skyLayer = (id) => TABS.length - 1 - layerIdx(id);
  function head(id, extra) {
    const i = layerIdx(id), Ly = LAYERS[i];
    return el("header", { class: "layer-head" },
      el("span", { class: "ghost", "aria-hidden": "true" }, Ly.ghost),
      el("p", { class: "altline" }, el("span", { class: "beacon", "aria-hidden": "true" }), el("span", { class: "pill" }, "ALT " + Ly.alt), el("span", {}, TABS[i].n + " / 09 · " + t("layer." + i))),
      el("h1", { class: "split" }, el("span", { class: "idx" }, TABS[i].n), el("span", {}, t("tab." + id))),
      el("p", { class: "metaphor" }, t("layer." + i + ".m")),
      el("p", { class: "lede" }, t("lede." + id)), extra || null);
  }
  function climb(id) {
    const i = layerIdx(id);
    if (i >= TABS.length - 1) return el("div", { class: "climb" }, el("a", { href: "#overview" }, el("span", { class: "arrow up" }, icon("arrowup")), el("small", {}, t("climb.home.s")), el("strong", {}, t("climb.home"))));
    return null;
  }
  function companyChecks(onChange, opts) {
    const box = el("div", { class: "checks", role: "group", "aria-label": t("ctl.companies") });
    for (const tk of ORDER) {
      const id = "chk-" + (opts && opts.prefix || "g") + tk;
      const inp = el("input", { type: "checkbox", id, checked: state.companies.includes(tk) });
      inp.addEventListener("change", () => {
        const set = new Set(state.companies);
        inp.checked ? set.add(tk) : set.delete(tk);
        if (set.size === 0) { inp.checked = true; return; }
        state.companies = ORDER.filter((x) => set.has(x));
        store.set("companies", state.companies);
        onChange();
      });
      box.append(el("label", { class: "check", for: id }, inp, el("span", { class: "dot", style: `background:${color(tk)}` }), coName(tk), co(tk).model === "LCC" ? el("span", { class: "small muted" }, " (LCC)") : null));
    }
    return el("div", { class: "field" }, el("span", {}, t("ctl.companies")), box);
  }
  function selectEl(label, options, cur, onChange, id) {
    const s = el("select", { id });
    for (const [v, txt] of options) s.append(el("option", { value: v, selected: v === cur }, txt));
    s.addEventListener("change", () => onChange(s.value));
    return el("label", { class: "field", for: id }, el("span", {}, label), s);
  }

  function destroy(key) { if (charts[key]) { charts[key].destroy(); delete charts[key]; } }
  function baseOpts(unit, extra) {
    const ink = cssVar("--ink-2"), grid = cssVar("--line");
    return Object.assign({
      responsive: true, maintainAspectRatio: false, animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 300 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { color: ink, usePointStyle: true, boxWidth: 10 } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw == null ? t("na") : fmt(c.raw, unit === "%" ? "%" : "")} ${unit === "%" ? "" : unit}` } },
      },
      scales: {
        x: { ticks: { color: ink, maxRotation: 0, autoSkipPadding: 12 }, grid: { display: false }, border: { color: grid } },
        y: { ticks: { color: ink }, grid: { color: grid }, border: { display: false }, title: { display: !!unit, text: unit, color: ink } },
      },
    }, extra || {});
  }
  function tableFor(rows, cols) {
    const tb = el("tbody");
    for (const r of rows) tb.append(el("tr", {}, cols.map((c) => { const v = c.get(r); return el("td", { class: c.num ? "num" : "" }, v == null ? naSpan(c.why && c.why(r)) : v); })));
    return el("div", { class: "table-wrap" }, el("table", {}, el("thead", {}, el("tr", {}, cols.map((c) => el("th", { class: c.num ? "num" : "", scope: "col" }, c.h)))), tb));
  }

  /* ---------- 01 Overview ---------- */
  // Four headline numbers for the focal airline, each with its rank among the four. Values come from metrics.json
  // and operations.json through value(); a missing value shows the usual n/a reason instead of a number.
  function kpiBand(q) {
    const growth = (tk) => { const m = metric("revenue"), a = value(tk, m, "A", "2025").v, b = value(tk, m, "A", "2024").v; return a == null || !b ? null : (a / b - 1) * 100; };
    const rows = [
      { k: "kpi.growth", f: growth },
      { k: "kpi.share", f: (tk) => value(tk, metric("intl_share"), "A", "2025").v },
      { k: "kpi.otp", f: (tk) => value(tk, metric("on_time"), "A", "2025").v },
      { k: "kpi.margin", f: (tk) => value(tk, metric("operating_margin"), "TTM", q).v },
    ];
    const box = el("dl", { class: "kpi-band", "aria-label": t("kpi.title") });
    for (const r of rows) {
      const vals = ORDER.map((tk) => [tk, r.f(tk)]).filter((x) => x[1] != null), me = r.f("2646");
      const rank = me == null ? null : 1 + vals.filter((x) => x[1] > me).length;
      box.append(el("div", { class: "kpi" + (rank === 1 ? " top" : rank === vals.length ? " low" : "") },
        el("dt", {}, t(r.k)),
        el("dd", {}, me == null ? naSpan(t("gap.missing_input")) : fmt(me, "%", 1)),
        rank ? el("dd", { class: "rank" }, t("kpi.rank").replace("{n}", rank)) : null));
    }
    return el("div", { class: "kpi-wrap" }, el("p", { class: "kpi-title" }, t("kpi.title")), box, el("p", { class: "kpi-note" }, t("kpi.note")));
  }

  function renderOverview() {
    const root = $("#overview"); root.replaceChildren();
    const q = latestQ();
    const hero = el("section", { class: "hero", "aria-labelledby": "hero-title" },
      el("div", { class: "hero-copy" },
        el("p", { class: "altline" }, el("span", { class: "beacon", "aria-hidden": "true" }), el("span", { class: "pill" }, "ALT " + LAYERS[0].alt), el("span", {}, "01 / 09 · " + t("tab.overview") + " · " + t("layer.0")), el("span", {}, "NCNU 1151 PMCS-EMI · G2")),
        el("h1", { id: "hero-title", class: "split" }, t("ov.title").split(/[：:]\s*/)[0], el("span", { class: "l2" }, t("ov.title").split(/[：:]\s*/)[1] || "")),
        el("p", { class: "intro" }, t("ov.intro")),
        el("p", { class: "users" }, t("ov.users")),
        kpiBand(q),
        el("div", { class: "hero-cta" },
          el("a", { class: "cta down", href: "#dashboard" }, icon("arrowup"), t("hero.cta")),
          el("a", { class: "cta ghost", href: "#ov-snapshot" }, t("hero.cta2")))),
      el("div", { class: "asof" },
        el("span", { class: "chip" }, t("asof.fin") + "：" + D.metrics.generated + "（" + t("asof.through") + " " + q + "）"),
        el("span", { class: "chip" }, t("asof.ops") + "：" + D.ops.generated),
        el("span", { class: "chip" }, t("asof.analysis") + "：" + D.analysis.as_of)));
    root.append(hero);

    root.append(el("h2", { id: "ov-snapshot" }, t("ov.snapshot") + "（TTM " + q + "）"));
    const cards = el("div", { class: "grid g4" });
    for (const tk of ORDER) {
      const c = co(tk);
      const kv = (mid, freq, per) => { const m = metric(mid), r = value(tk, m, freq, per); return r.v == null ? naSpan(r.why) : [fmt(r.v, m.unit === "%" ? "%" : ""), m.unit === "%" ? "" : el("small", {}, " " + m.unit)]; };
      const lastYear = "2025";
      cards.append(el("article", { class: "card co-card", style: `--c:${color(tk)}` },
        el("div", { class: "role" }, t("role." + c.peer_type) + " · " + c.model + " · " + tk),
        el("h3", {}, coName(tk)),
        el("dl", { class: "kpis" },
          el("div", {}, el("dt", {}, t("m.revenue")), el("dd", {}, kv("revenue", "TTM", q))),
          el("div", {}, el("dt", {}, t("m.operating_margin")), el("dd", {}, kv("operating_margin", "TTM", q))),
          el("div", {}, el("dt", {}, t("m.load_factor")), el("dd", {}, kv("load_factor", "TTM", q))),
          el("div", {}, el("dt", {}, t("m.debt_ratio")), el("dd", {}, kv("debt_ratio", "Q", q))),
          el("div", {}, el("dt", {}, t("m.aircraft") + " " + lastYear), el("dd", {}, kv("aircraft", "A", lastYear))),
          el("div", {}, el("dt", {}, t("m.intl_share") + " " + lastYear), el("dd", {}, kv("intl_share", "A", lastYear)))),
        c.note ? el("p", { class: "small muted" }, L(c.note)) : null));
    }
    root.append(cards);

    root.append(el("h2", { id: "ov-key" }, t("ov.key")));
    root.append(el("div", { class: "grid g2" },
      el("div", { class: "card key" }, el("h3", {}, t("ov.insights")), ...(D.analysis.overview_insights || []).map(claimEl)),
      el("div", { class: "card key" }, el("h3", {}, t("ov.conclusion")), ...(D.analysis.conclusion || []).map(claimEl))));
    root.append(el("h2", {}, t("ov.peers")));
    root.append(el("div", { class: "grid g2" }, ...(D.analysis.peer_rationale || []).map((c) => el("div", { class: "card" }, claimEl(c)))));

    root.append(el("h2", {}, t("ov.team")));
    root.append(el("div", { class: "grid team-grid" },
      el("div", { class: "card member instructor" }, el("p", { class: "eyebrow" }, t("ov.instructor")), el("h3", {}, "駱世民 · Prof. Shihmin Lo"), el("p", { class: "small muted" }, t("ov.course")), el("p", { class: "small muted" }, t("foot.group") + " " + (D.team.group || "G2") + " · " + t("ov.size").replace("{n}", D.team.members.length))),
      ...D.team.members.map((m) => el("div", { class: "card member" + (m.zh ? "" : " tbd") },
        el("h3", {}, nameLink(m, state.lang === "en" && m.en ? m.en : m.zh || t("ov.tbd")), m.en && m.zh ? el("span", { class: "alt-name" }, state.lang === "en" ? m.zh : m.en) : null),
        m.dept || m.year ? el("p", { class: "small muted" }, [L(m.dept), L(m.year)].filter(Boolean).join(" · ")) : null,
        m.tasks && m.tasks.length ? el("ul", { class: "tasks" }, m.tasks.map((x) => el("li", {}, L(x)))) : null))));
  }

  /* member name -> quiet link to their self-introduction video (team.json "video") */
  function nameLink(m, text) {
    return m.video ? el("a", { class: "name-link", href: m.video, target: "_blank", rel: "noopener noreferrer" }, text) : text;
  }

  /* ---------- 02 Dashboard ---------- */
  function renderDashboard() {
    const root = $("#dashboard"); root.replaceChildren();
    root.append(head("dashboard"));
    const cats = ["FIN", "RISK", "OPS", "MKT", "FLT", "COST", "CAP"];
    const metricSel = el("select", { id: "sel-metric" });
    for (const c of cats) {
      const g = el("optgroup", { label: t("cat." + c) });
      for (const m of M.filter((x) => x.cat === c)) g.append(el("option", { value: m.id, selected: m.id === state.metric }, t("m." + m.id)));
      metricSel.append(g);
    }
    metricSel.addEventListener("change", () => { state.metric = metricSel.value; renderTab("dashboard"); });
    const allQ = quarterRange("2020Q1", D.lastQ);
    const ctl = el("div", { class: "controls" },
      companyChecks(() => renderTab("dashboard"), { prefix: "d" }),
      el("label", { class: "field", for: "sel-metric" }, el("span", {}, t("ctl.metric")), metricSel),
      selectEl(t("ctl.freq"), [["Q", t("freq.Q")], ["TTM", t("freq.TTM")], ["A", t("freq.A")]], state.freq, (v) => { state.freq = v; renderTab("dashboard"); }, "sel-freq"),
      state.freq !== "A" ? selectEl(t("ctl.start"), allQ.map((p) => [p, p]), state.start, (v) => { state.start = v; if (qIndex(v) > qIndex(state.end)) state.end = v; renderTab("dashboard"); }, "sel-start") : null,
      state.freq !== "A" ? selectEl(t("ctl.end"), allQ.map((p) => [p, p]), state.end, (v) => { state.end = v; if (qIndex(v) < qIndex(state.start)) state.start = v; renderTab("dashboard"); }, "sel-end") : null);
    root.append(ctl);

    const m = metric(state.metric);
    let freq = state.freq;
    const native = m.native && m.native !== freq;
    if (native) freq = m.native;
    const periods = periodsFor(freq);
    const notes = [];
    if (native) notes.push(el("div", { class: "warn" }, el("strong", {}, t("note") + "："), t("gap.native_annual_switch")));
    if (m.proxy) notes.push(el("div", { class: "warn" }, el("strong", {}, t("warn.proxy.title") + "："), t("warn.proxy")));
    if (m.gap) notes.push(el("div", { class: "warn" }, el("strong", {}, t("gap.title") + "："), t(m.gap)));
    if (["passengers", "load_factor", "flights", "ask", "rpk", "cask_proxy", "rask_proxy"].includes(m.id)) notes.push(el("p", { class: "chart-note" }, t("note.caa_scope")));
    if (m.id === "eps" && freq !== "Q") notes.push(el("p", { class: "chart-note" }, t("note.eps_sum")));
    if (state.companies.includes("6757")) notes.push(el("p", { class: "chart-note" }, t("note.lcc")));
    root.append(...notes);

    const def = el("p", { class: "def-line" }, tagEl(m.tag), " ", t("def." + m.id));
    root.append(def);

    const rows = periods.map((p) => ({ p, vals: Object.fromEntries(state.companies.map((tk) => [tk, value(tk, m, freq, p)])) }));
    const datasets = state.companies.map((tk) => ({
      label: coName(tk), data: rows.map((r) => (r.vals[tk].v == null ? null : +r.vals[tk].v.toFixed(4))),
      borderColor: color(tk), backgroundColor: color(tk), pointStyle: POINT[tk], pointRadius: 3.5, pointHoverRadius: 6, borderWidth: 2, spanGaps: false, tension: 0.15,
    }));
    const lineCard = el("div", { class: "card chart-card" },
      el("div", { class: "chart-head" }, el("div", {}, el("h3", {}, t("m." + m.id) + " · " + t("freq." + freq)), el("p", { class: "chart-note" }, t("chart.gaps"))),
        el("button", { class: "btn", type: "button", onclick: () => tbl.hidden = !tbl.hidden }, t("chart.table"))),
      el("div", { class: "chart-box tall" }, el("canvas", { id: "c-line", role: "img", "aria-label": t("m." + m.id) + " trend" })));
    const tbl = tableFor(rows, [{ h: t("period"), get: (r) => r.p }, ...state.companies.map((tk) => ({ h: coName(tk), num: true, get: (r) => fmt(r.vals[tk].v, m.unit === "%" ? "%" : ""), why: (r) => r.vals[tk].why }))]);
    tbl.hidden = true; lineCard.append(tbl);

    // latest comparable period; a scrubber (with play) walks the comparison through every period in the range
    const lastP = [...periods].reverse().find((p) => state.companies.some((tk) => rows.find((r) => r.p === p).vals[tk].v != null)) || periods[periods.length - 1];
    let pi = periods.indexOf(lastP);
    const barTitle = el("h3", {});
    const barTable = el("div");
    const scrub = el("input", { type: "range", min: 0, max: periods.length - 1, step: 1, value: pi, id: "bar-scrub", "aria-label": t("chart.scrub") });
    const scrubOut = el("output", { for: "bar-scrub", class: "mono" });
    const playBtn = el("button", { class: "btn play", type: "button", "aria-pressed": "false" });
    const barCard = el("div", { class: "card chart-card" },
      el("div", { class: "chart-head" }, barTitle),
      el("div", { class: "chart-box" }, el("canvas", { id: "c-bar", role: "img", "aria-label": t("chart.compare") })),
      el("div", { class: "scrubber" }, playBtn, scrub, scrubOut),
      barTable);
    root.append(el("div", { class: "grid g2" }, lineCard, barCard));

    destroy("line"); destroy("bar");
    // the line chart marks the period the comparison card is showing
    const periodMark = { id: "periodMark", afterDatasetsDraw(c) {
      if (c.$pi == null) return; const x = c.scales.x.getPixelForValue(c.$pi), { top, bottom } = c.chartArea, g = c.ctx;
      g.save(); g.strokeStyle = cssVar("--beacon"); g.lineWidth = 1.5; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke(); g.restore();
    } };
    charts.line = new Chart($("#c-line"), { type: "line", data: { labels: periods, datasets }, options: baseOpts(m.unit), plugins: [periodMark] });
    charts.bar = new Chart($("#c-bar"), {
      type: "bar",
      data: { labels: state.companies.map(coName), datasets: [{ label: t("m." + m.id), data: state.companies.map((tk) => rows[pi].vals[tk].v), backgroundColor: state.companies.map(color), borderRadius: 4, maxBarThickness: 56 }] },
      options: baseOpts(m.unit, { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => (c.raw == null ? t("na") : fmt(c.raw, m.unit === "%" ? "%" : "") + " " + (m.unit === "%" ? "" : m.unit)) } } }, interaction: { mode: "nearest", intersect: true } }),
    });
    // fix the value axis across the whole range so bars visibly grow and shrink while scrubbing
    const allVals = rows.flatMap((r) => state.companies.map((tk) => r.vals[tk].v)).filter((v) => v != null);
    if (allVals.length) { charts.bar.options.scales.y.suggestedMin = Math.min(0, ...allVals); charts.bar.options.scales.y.suggestedMax = Math.max(0, ...allVals); }
    const showP = (i, animate) => {
      pi = i; const row = rows[i];
      barTitle.textContent = t("chart.compare") + " · " + row.p;
      scrub.value = i; scrubOut.textContent = row.p; scrub.style.setProperty("--fill", (periods.length > 1 ? (i / (periods.length - 1)) * 100 : 100) + "%");
      charts.bar.data.datasets[0].data = state.companies.map((tk) => row.vals[tk].v);
      charts.bar.update(animate ? undefined : "none");
      charts.line.$pi = i; charts.line.draw();
      barTable.replaceChildren(tableFor(state.companies.map((tk) => ({ tk, ...row.vals[tk] })), [
        { h: t("company"), get: (r) => coName(r.tk) },
        { h: t("m." + m.id) + " (" + m.unit + ")", num: true, get: (r) => fmt(r.v, m.unit === "%" ? "%" : ""), why: (r) => r.why },
        { h: t("sources"), get: () => (m.src ? sourceLinks([m.src]) : null), why: () => t("gap.source_pending") }]));
    };
    let timer = 0;
    const setPlay = (on) => {
      clearInterval(timer); timer = 0;
      playBtn.setAttribute("aria-pressed", String(on)); playBtn.replaceChildren(icon(on ? "pause" : "play"), el("span", { class: "label" }, t(on ? "chart.pause" : "chart.play")));
      if (!on) return;
      if (pi >= periods.length - 1) showP(0, true);
      timer = setInterval(() => { if (!document.body.contains(scrub)) return setPlay(false); if (pi >= periods.length - 1) return setPlay(false); showP(pi + 1, true); }, 650);
    };
    playBtn.addEventListener("click", () => setPlay(!timer));
    scrub.addEventListener("input", () => { setPlay(false); showP(+scrub.value, true); });
    setPlay(false); showP(pi, false);
    if (periods.length < 2) playBtn.disabled = true;

    // full financial detail table for latest quarter
    root.append(el("h2", {}, t("dash.detail") + " · " + latestQ()));
    const detailIds = ["revenue", "operating_income", "operating_margin", "eps", "roe", "debt_ratio", "cfo", "cfo_margin", "fcf", "lease_principal_paid", "load_factor", "passengers", "on_time"];
    root.append(el("div", { class: "card" }, tableFor(detailIds.map((id) => ({ m: metric(id) })), [
      { h: t("ctl.metric"), get: (r) => [t("m." + r.m.id), " ", el("span", { class: "small muted" }, r.m.unit)] },
      ...ORDER.map((tk) => ({ h: coName(tk), num: true, get: (r) => fmt(value(tk, r.m, "Q", latestQ()).v, r.m.unit === "%" ? "%" : ""), why: (r) => value(tk, r.m, "Q", latestQ()).why })),
    ]), el("p", { class: "chart-note" }, t("dash.detail.note"))));

    // brand qualitative comparison
    root.append(el("h2", {}, t("cat.BR")));
    const brand = D.analysis.brand || [];
    root.append(el("div", { class: "card" }, brand.length ? tableFor(brand, [
      { h: t("company"), get: (r) => coName(r.company) },
      { h: t("m.loyalty"), get: (r) => L(r.loyalty) },
      { h: t("m.alliance"), get: (r) => L(r.alliance) },
      { h: t("m.service"), get: (r) => L(r.service) },
      { h: t("sources"), get: (r) => [tagEl("document_fact"), " ", sourceLinks(r.sources), el("div", { class: "small muted" }, t("asof") + " " + r.as_of)] },
    ]) : el("div", { class: "empty" }, t("pending"))));
  }

  /* ---------- 03 Macro ---------- */
  function renderMacro() {
    const root = $("#macro"); root.replaceChildren();
    root.append(head("macro"));
    const grid = el("div", { class: "pestel" });
    for (const f of D.analysis.pestel || []) {
      grid.append(el("article", { class: "card" },
        el("div", { class: "force" }, el("span", { class: "letter", "aria-hidden": "true" }, f.factor), el("div", {}, el("h3", {}, L(f.title)), el("p", { class: "small muted", style: "margin:0" }, L(f.trend)))),
        ...f.claims.map(claimEl),
        f.exposure ? el("div", { class: "table-wrap", style: "margin-top:8px" }, tableFor(ORDER.filter((tk) => f.exposure[tk]).map((tk) => ({ tk })), [
          { h: t("company"), get: (r) => coName(r.tk) }, { h: t("macro.exposure"), get: (r) => L(f.exposure[r.tk]) }])) : null));
    }
    root.append(grid);
    root.append(el("p", { class: "chart-note", style: "margin-top:12px" }, t("macro.note")));
  }

  /* ---------- 04 Business model ---------- */
  function renderBMC() {
    const root = $("#business-model"); root.replaceChildren();
    root.append(head("business-model"));
    const b = D.analysis.bmc;
    if (!b) { root.append(el("div", { class: "empty" }, t("pending"))); return; }
    root.append(el("div", { class: "card" }, el("div", { class: "table-wrap" }, el("table", { class: "bmc" },
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, t("bmc.block")), ORDER.map((tk) => el("th", { scope: "col" }, el("span", { class: "dot", style: `background:${color(tk)}` }), " ", coName(tk), " · ", co(tk).model)))),
      el("tbody", {}, b.blocks.map((blk) => el("tr", {}, el("th", { scope: "row" }, L(blk.name)), ORDER.map((tk) => { const c = (b.cells[tk] || {})[blk.id]; return el("td", {}, c ? [L(c), " ", tagEl(c.tag)] : naSpan()); }))))))));
    root.append(el("h2", {}, t("bmc.mix")));
    root.append(el("div", { class: "grid g2" }, ...(b.mix_claims || []).map((c) => el("div", { class: "card" }, claimEl(c)))));
  }

  /* ---------- 05 Competition ---------- */
  function renderCompetition() {
    const root = $("#competition"); root.replaceChildren();
    root.append(head("competition"));
    const a = D.analysis;
    root.append(el("h2", {}, t("comp.forces")));
    root.append(el("div", { class: "grid g3" }, (a.five_forces || []).map((f) => el("div", { class: "card" },
      el("h3", {}, L(f.name)),
      el("div", { class: "meter", role: "img", "aria-label": `${t("comp.intensity")} ${f.intensity}/5` }, [1, 2, 3, 4, 5].map((i) => el("i", { class: i <= f.intensity ? "on" : "" }))),
      el("p", { class: "small muted" }, t("comp.intensity") + " " + f.intensity + "/5"),
      ...f.claims.map(claimEl)))));
    root.append(el("p", { class: "chart-note" }, t("comp.forces.note")));

    // market share (annual, native)
    root.append(el("h2", {}, t("m.intl_share")));
    const years = ["2021", "2022", "2023", "2024", "2025"];
    const msCard = el("div", { class: "card chart-card" }, el("div", { class: "chart-box" }, el("canvas", { id: "c-share", role: "img", "aria-label": t("m.intl_share") })), el("p", { class: "chart-note" }, t("def.intl_share")), sourceLinks(["S-CAA-1742"]));
    // strategy group scatter
    const q = latestQ();
    const scCard = el("div", { class: "card chart-card" }, el("h3", {}, t("comp.scatter") + " · TTM " + q), el("div", { class: "chart-box" }, el("canvas", { id: "c-scatter", role: "img", "aria-label": t("comp.scatter") })), el("p", { class: "chart-note" }, t("comp.scatter.note")), sourceLinks(["S-CAA-1738"]));
    root.append(el("div", { class: "grid g2" }, msCard, scCard));
    destroy("share"); destroy("scatter");
    charts.share = new Chart($("#c-share"), { type: "line", data: { labels: years, datasets: ORDER.map((tk) => ({ label: coName(tk), data: years.map((y) => value(tk, metric("intl_share"), "A", y).v), borderColor: color(tk), backgroundColor: color(tk), pointStyle: POINT[tk], pointRadius: 4, borderWidth: 2 })) }, options: baseOpts("%") });
    charts.scatter = new Chart($("#c-scatter"), {
      type: "scatter",
      data: { datasets: ORDER.map((tk) => { const r = rec(tk, "TTM", q); return { label: coName(tk), data: r && r.ask ? [{ x: r.ask / 1e9, y: (r.rpk / r.ask) * 100 }] : [], backgroundColor: color(tk), borderColor: cssVar("--surface"), borderWidth: 2, pointStyle: POINT[tk], pointRadius: 9, pointHoverRadius: 11 }; }) },
      options: baseOpts("%", { interaction: { mode: "nearest", intersect: true }, plugins: { legend: { labels: { color: cssVar("--ink-2"), usePointStyle: true } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ASK ${fmt(c.raw.x, "", 1)} bn, LF ${fmt(c.raw.y, "%", 1)}` } } },
        scales: { x: { title: { display: true, text: "ASK (bn seat-km, TTM)", color: cssVar("--ink-2") }, ticks: { color: cssVar("--ink-2") }, grid: { color: cssVar("--line") } }, y: { title: { display: true, text: t("m.load_factor") + " (%)", color: cssVar("--ink-2") }, ticks: { color: cssVar("--ink-2") }, grid: { color: cssVar("--line") } } } }),
    });

    root.append(el("h2", {}, t("h2h.title")));
    root.append(headToHead());

    root.append(el("h2", {}, t("comp.sw")));
    root.append(el("div", { class: "grid g4" }, ORDER.map((tk) => { const s = (a.strengths_weaknesses || {})[tk] || { s: [], w: [] }; return el("div", { class: "card co-card", style: `--c:${color(tk)}` },
      el("h3", {}, coName(tk)), el("p", { class: "small", style: "font-weight:600;margin:0" }, t("comp.s")), ...s.s.map(claimEl), el("p", { class: "small", style: "font-weight:600;margin:8px 0 0" }, t("comp.w")), ...s.w.map(claimEl)); })));
  }

  // Head-to-head: pick any two airlines and compare them metric by metric on mirrored bars.
  // Each bar is scaled to the larger of the two values; the better side (by the metric's own direction) is lit.
  const H2H = [["revenue", "TTM"], ["operating_margin", "TTM"], ["roe", "TTM"], ["debt_ratio", "Q"], ["cfo_margin", "TTM"],
    ["passengers", "TTM"], ["load_factor", "TTM"], ["on_time", "A"], ["intl_share", "A"], ["aircraft", "A"], ["avg_age", "A"]];
  function headToHead() {
    const q = latestQ(), yr = "2025";
    if (!state.h2h) state.h2h = ["2646", "2618"];
    const card = el("div", { class: "card h2h" });
    const pick = (side) => {
      const s = el("select", { id: "h2h-" + side, "aria-label": t(side === 0 ? "h2h.left" : "h2h.right") });
      for (const tk of ORDER) s.append(el("option", { value: tk, selected: state.h2h[side] === tk }, coName(tk)));
      s.addEventListener("change", () => { const o = 1 - side; if (s.value === state.h2h[o]) state.h2h[o] = state.h2h[side]; state.h2h[side] = s.value; draw(true); });
      return s;
    };
    const selA = pick(0), selB = pick(1);
    const swap = el("button", { class: "btn swap", type: "button", "aria-label": t("h2h.swap"), title: t("h2h.swap"), onclick: () => { state.h2h.reverse(); draw(true); } }, icon("swap"), el("span", { class: "label" }, t("h2h.swap")));
    const body = el("div", { class: "h2h-body" });
    const score = el("p", { class: "h2h-score" });
    card.append(el("div", { class: "h2h-head" }, el("div", { class: "side a" }, selA), swap, el("div", { class: "side b" }, selB)), score, body,
      el("p", { class: "chart-note" }, t("h2h.note").replace("{q}", q).replace("{y}", yr)));
    function draw(anim) {
      const [A, B] = state.h2h; selA.value = A; selB.value = B;
      card.style.setProperty("--ca", color(A)); card.style.setProperty("--cb", color(B));
      let wa = 0, wb = 0;
      const rows = H2H.map(([mid, freq]) => {
        const m = metric(mid), per = freq === "A" ? yr : q;
        const va = value(A, m, freq, per).v, vb = value(B, m, freq, per).v;
        const mx = Math.max(Math.abs(va || 0), Math.abs(vb || 0)) || 1;
        let win = 0;
        if (m.better && va != null && vb != null && va !== vb) win = (m.better === "high" ? va > vb : va < vb) ? -1 : 1;
        if (win < 0) wa++; else if (win > 0) wb++;
        const unit = m.unit === "%" ? "%" : "";
        const num = (v) => (v == null ? naSpan(t("gap.missing_input")) : fmt(v, unit, m.unit === "%" ? 1 : undefined));
        const bar = (v, side) => el("span", { class: "h2h-bar " + side + (v != null && v < 0 ? " neg" : "") }, el("i", { style: `transform:scaleX(${v == null ? 0 : Math.max(0.015, Math.abs(v) / mx)})` }));
        return el("div", { class: "h2h-row" + (win < 0 ? " win-a" : win > 0 ? " win-b" : "") },
          el("span", { class: "v a mono" }, num(va)), bar(va, "a"),
          el("span", { class: "lbl" }, t("m." + mid), el("small", {}, (freq === "TTM" ? "TTM " + q : freq === "Q" ? q : yr) + (m.unit && m.unit !== "%" ? " · " + m.unit : "") + (m.better ? "" : " · " + t("h2h.neutral")))),
          bar(vb, "b"), el("span", { class: "v b mono" }, num(vb)));
      });
      body.replaceChildren(...rows);
      score.replaceChildren(el("span", { class: "a" }, el("b", {}, String(wa)), " ", coName(A)), el("span", { class: "vs" }, t("h2h.wins")), el("span", { class: "b" }, coName(B), " ", el("b", {}, String(wb))));
      if (anim && !reduceMotion) body.querySelectorAll(".h2h-bar i").forEach((n, i) => n.animate([{ transform: "scaleX(0)" }, { transform: n.style.transform }], { duration: 420, delay: Math.floor(i / 2) * 25, easing: "cubic-bezier(.23, 1, .32, 1)", fill: "backwards" }));
    }
    draw(false);
    return card;
  }

  /* ---------- 06 Strategy ---------- */
  function renderStrategy() {
    const root = $("#strategy"); root.replaceChildren();
    root.append(head("strategy"));
    const ev = (D.analysis.strategy_events || []).slice().sort((x, y) => (x.date < y.date ? 1 : -1));
    const cats = [...new Set(ev.map((e) => e.category))];
    let fCo = "all", fCat = "all";
    const list = el("ol", { class: "timeline" });
    const match = (e, co, cat) => (co === "all" || e.company === co) && (cat === "all" || e.category === cat);
    // filter chips with live counts: each chip says how many events it would show given the other filter
    const coChips = el("div", { class: "chips", role: "group", "aria-label": t("company") });
    const catChips = el("div", { class: "chips", role: "group", "aria-label": t("st.category") });
    const chip = (group, v, label, dotColor) => el("button", { type: "button", class: "chip-btn", "data-v": v, "aria-pressed": "false",
      onclick: () => { if (group === "co") fCo = v; else fCat = v; draw(true); } }, dotColor ? el("span", { class: "dot", style: `background:${dotColor}` }) : null, label, el("span", { class: "n mono" }));
    coChips.append(chip("co", "all", t("all")), ...ORDER.map((tk) => chip("co", tk, coName(tk), color(tk))));
    catChips.append(chip("cat", "all", t("all")), ...cats.map((c) => chip("cat", c, t("scat." + c))));
    const draw = (anim) => {
      coChips.querySelectorAll("button").forEach((b) => { const n = ev.filter((e) => match(e, b.dataset.v, fCat)).length; b.setAttribute("aria-pressed", String(b.dataset.v === fCo)); b.querySelector(".n").textContent = n; b.disabled = !n && b.dataset.v !== fCo; });
      catChips.querySelectorAll("button").forEach((b) => { const n = ev.filter((e) => match(e, fCo, b.dataset.v)).length; b.setAttribute("aria-pressed", String(b.dataset.v === fCat)); b.querySelector(".n").textContent = n; b.disabled = !n && b.dataset.v !== fCat; });
      const shown = ev.filter((e) => match(e, fCo, fCat));
      list.replaceChildren(...shown.map((e) => el("li", { style: `--c:${color(e.company)}` },
        el("div", { class: "when" }, e.date + " · " + coName(e.company) + " · ", el("span", { class: "status" }, t("status." + e.status)), " · " + t("scat." + e.category)),
        el("p", { style: "margin:4px 0" }, L(e)), e.impact ? el("p", { class: "small muted", style: "margin:0" }, tagEl("ai_inference"), " ", L(e.impact)) : null,
        el("div", { class: "srcs small" }, tagEl(e.tag || "document_fact"), " ", sourceLinks(e.sources)))));
      if (!shown.length) list.append(el("li", { class: "muted" }, t("st.none")));
      if (anim && !reduceMotion) [...list.children].slice(0, 8).forEach((li, i) => li.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: i * 40, easing: "cubic-bezier(.23, 1, .32, 1)", fill: "backwards" }));
    };
    root.append(el("div", { class: "controls filter-bar" },
      el("div", { class: "field" }, el("span", {}, t("company")), coChips),
      el("div", { class: "field" }, el("span", {}, t("st.category")), catChips)));
    draw(false);
    root.append(el("div", { class: "grid g2" }, el("div", { class: "card" }, list),
      el("div", { class: "card" }, el("h3", {}, t("st.matrix")), tableFor((D.analysis.strategy_matrix || []), [
        { h: t("st.dimension"), get: (r) => L(r.name) }, ...ORDER.map((tk) => ({ h: coName(tk), get: (r) => L(r[tk]) }))]), el("p", { class: "chart-note" }, tagEl("ai_inference"), " ", t("st.matrix.note")))));
  }

  /* ---------- 07 Jobs + checklist ---------- */
  // Skill tags in jobs.json are hand-assigned from each posting's listed requirements. JOB_TAG_CL links a tag to
  // the checklist items it gives evidence for, so the checklist can say how many collected postings ask for it.
  const JOB_TAGS = ["pm", "agile", "tools", "product", "data", "excel", "sql", "programming", "systems", "digital", "commercial", "finance", "ops", "schedule", "risk", "communication", "english"];
  const JOB_TAG_CL = { pm1: ["pm", "product"], pm2: ["pm", "schedule"], pm3: ["pm", "risk"], da1: ["excel", "data"], da2: ["sql"], dp1: ["product", "digital"], dp2: ["agile"], cm1: ["english", "communication"], fin1: ["finance"], fin2: ["finance", "commercial"], air3: ["ops", "commercial"] };
  const jobSalary = (s) => {
    if (!s) return null;
    const lo = s.min, hi = s.max;
    return { lo, hi, text: L(s.text) };
  };
  function jobCard(r) {
    const sal = jobSalary(r.salary);
    const req = (r.skills || []).filter((s) => s.req !== "preferred"), pref = (r.skills || []).filter((s) => s.req === "preferred");
    const skillChip = (s) => el("li", { class: "skill" + (s.req === "preferred" ? " pref" : "") }, L(s));
    const MAX = 5;
    const skills = el("ul", { class: "skills", "aria-label": t("jobs.skills") }, req.slice(0, MAX).map(skillChip));
    const rest = [...req.slice(MAX), ...pref];
    let more = null;
    if (rest.length) {
      more = el("button", { type: "button", class: "linklike more", "aria-expanded": "false",
        onclick: () => { skills.append(...rest.map(skillChip)); more.remove(); } }, t("jobs.more").replace("{n}", rest.length) + (pref.length ? " · " + t("jobs.prefcount").replace("{n}", pref.length) : ""));
    }
    const titleMain = state.lang === "en" && r.title_en ? r.title_en : r.title;
    const titleAlt = state.lang === "en" && r.title_en ? r.title : null;
    const meta = [
      [t("jobs.location"), L(r.location)],
      [t("jobs.degree"), L(r.degree)],
      [t("jobs.exp"), r.exp_raw ? L(r.exp_raw) : null, t("jobs.exp.na")],
      [t("jobs.english"), r.toeic_min ? "TOEIC " + r.toeic_min + "+" : null, t("jobs.english.na")],
    ];
    return el("article", { class: "job card", style: `--c:${color(r.employer)}`, "data-id": r.id },
      el("div", { class: "job-top" },
        el("span", { class: "job-co" }, el("span", { class: "dot", style: `background:${color(r.employer)}` }), coName(r.employer)),
        el("span", { class: "job-fam fam-" + r.family.toLowerCase(), title: t("jobs.fam." + r.family) }, r.family),
        el("span", { class: "job-id mono" }, r.id)),
      el("h3", { class: "job-title" }, titleMain, titleAlt ? el("span", { class: "alt" }, titleAlt) : null),
      r.department ? el("p", { class: "job-dept small muted" }, L(r.department)) : null,
      el("p", { class: "job-sum" }, L(r.summary)),
      el("div", { class: "job-pay" + (sal && sal.lo == null ? " neg" : "") },
        el("span", { class: "lbl" }, t("jobs.salary")),
        el("strong", {}, sal ? sal.text : t("jobs.nosalary"))),
      el("dl", { class: "job-meta" }, meta.map(([k, v, why]) => el("div", {}, el("dt", {}, k), el("dd", {}, v == null ? naSpan(why) : v)))),
      skills, more,
      el("div", { class: "job-foot" },
        el("span", { class: "st st-" + r.status }, t("jobs." + r.status)),
        el("span", { class: "small muted" }, t("jobs.collected") + " " + r.collected + (r.deadline ? " · " + t("jobs.deadline") + " " + r.deadline : "")),
        safeUrl(r.url) ? el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", class: "job-link" }, t("jobs.link") + (r.source_site ? " · " + r.source_site : ""), " ↗") : null));
  }
  // Pay ranges as horizontal bars on one shared NT$ axis, so the spread across airlines reads at a glance.
  function payStrip(rows) {
    const withPay = rows.filter((r) => r.salary && r.salary.min != null);
    if (!withPay.length) return null;
    const lo = 30000, hi = 48000, pct = (v) => ((v - lo) / (hi - lo)) * 100;
    const sorted = withPay.slice().sort((a, b) => (b.salary.max || b.salary.min) - (a.salary.max || a.salary.min));
    const ticks = [32000, 36000, 40000, 44000, 48000];
    return el("div", { class: "card pay-card" },
      el("h3", {}, t("jobs.pay.title")),
      el("p", { class: "small muted" }, t("jobs.pay.note")),
      el("ol", { class: "pay-list" }, sorted.map((r) => {
        const a = r.salary.min, b = r.salary.max;
        return el("li", { title: L(r.salary.text) },
          el("span", { class: "who" }, el("span", { class: "dot", style: `background:${color(r.employer)}` }), el("span", { class: "nm" }, state.lang === "en" && r.title_en ? r.title_en : r.title)),
          el("span", { class: "track" }, el("span", { class: "rng" + (b == null ? " open" : ""), style: `left:${pct(a)}%;width:${b == null ? Math.max(100 - pct(a), 2) : Math.max(pct(b) - pct(a), 1.2)}%;--c:${color(r.employer)}` })),
          el("span", { class: "v mono" }, (a / 1000).toFixed(a % 1000 ? 1 : 0) + (b ? "–" + (b / 1000).toFixed(b % 1000 ? 1 : 0) : "+") + "k"));
      }), el("li", { class: "axis", "aria-hidden": "true" }, el("span", { class: "who" }), el("span", { class: "track pay-axis mono" }, ticks.map((v) => el("span", { style: `left:${pct(v)}%` }, v / 1000 + "k"))), el("span", { class: "v" }))));
  }
  function skillStrip(rows) {
    const counts = JOB_TAGS.map((tg) => [tg, rows.filter((r) => (r.tags || []).includes(tg)).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!counts.length) return null;
    const max = counts[0][1];
    return el("div", { class: "card tag-card" },
      el("h3", {}, t("jobs.tags.title")),
      el("p", { class: "small muted" }, t("jobs.tags.note").replace("{n}", rows.length)),
      el("ul", { class: "tag-bars" }, counts.map(([tg, n]) => el("li", {},
        el("span", { class: "nm" }, t("jtag." + tg)),
        el("span", { class: "bar", style: `--w:${(n / max) * 100}%` }),
        el("span", { class: "v mono" }, n)))));
  }
  function renderJobs() {
    const root = $("#jobs"); root.replaceChildren();
    root.append(head("jobs"));
    root.append(el("div", { class: "warn", style: "margin-bottom:16px" }, t("jobs.rule")));
    const jobs = D.jobs.records || [];
    const f = state.jobFilters;
    const fam = ["PM", "PjM", "Specialist", "Engineer", "Adjacent"];
    const match = (j, o) => (!o.employer || j.employer === o.employer) && (!o.family || j.family === o.family) && (!o.status || j.status === o.status)
      && (!o.exp || (j.exp_min != null && j.exp_min <= parseInt(o.exp.split("-")[1], 10)))
      && (!o.q || JSON.stringify(j).toLowerCase().includes(o.q.toLowerCase()));
    // chips carry live counts: how many postings each choice would show given the other filters
    const coChips = el("div", { class: "chips", role: "group", "aria-label": t("jobs.employer") });
    const famChips = el("div", { class: "chips", role: "group", "aria-label": t("jobs.family") });
    const chip = (key, v, label, dotColor, title) => el("button", { type: "button", class: "chip-btn", "data-v": v, "aria-pressed": "false", title: title || null,
      onclick: () => { f[key] = v; draw(); } }, dotColor ? el("span", { class: "dot", style: `background:${dotColor}` }) : null, label, el("span", { class: "n mono" }));
    coChips.append(chip("employer", "", t("all")), ...ORDER.map((tk) => chip("employer", tk, coName(tk), color(tk))));
    famChips.append(chip("family", "", t("all")), ...fam.map((x) => chip("family", x, x, null, t("jobs.fam." + x))));
    const ctl = el("div", { class: "controls filter-bar" },
      el("div", { class: "field" }, el("span", {}, t("jobs.employer")), coChips),
      el("div", { class: "field" }, el("span", {}, t("jobs.family")), famChips),
      selectEl(t("jobs.exp"), [["", t("all")], ["0-0", t("jobs.exp.none")], ["0-2", "0–2"], ["0-3", "0–3"]], f.exp || "", (v) => { f.exp = v; draw(); }, "jf-exp"));
    const q = el("input", { type: "search", id: "jf-q", value: f.q || "", placeholder: t("jobs.keyword.ph") });
    let qt; q.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { f.q = q.value.trim(); draw(); }, 160); });
    ctl.append(el("label", { class: "field", for: "jf-q" }, el("span", {}, t("jobs.keyword")), q));
    root.append(ctl);
    const count = el("p", { class: "muted small", "aria-live": "polite" });
    const insights = el("div", { class: "grid g2 job-insights" });
    const list = el("div", { class: "job-grid" });
    root.append(count, insights, list);
    const draw = () => {
      coChips.querySelectorAll("button").forEach((b) => { const n = jobs.filter((j) => match(j, { ...f, employer: b.dataset.v })).length; b.setAttribute("aria-pressed", String(b.dataset.v === (f.employer || ""))); b.querySelector(".n").textContent = n; });
      famChips.querySelectorAll("button").forEach((b) => { const n = jobs.filter((j) => match(j, { ...f, family: b.dataset.v })).length; b.setAttribute("aria-pressed", String(b.dataset.v === (f.family || ""))); b.querySelector(".n").textContent = n; b.disabled = !n && b.dataset.v !== (f.family || ""); });
      // focal airline first, then the peers in the site's usual order
      const shown = jobs.filter((j) => match(j, f)).sort((a, b) => ORDER.indexOf(a.employer) - ORDER.indexOf(b.employer));
      count.textContent = t("jobs.count").replace("{n}", shown.length).replace("{t}", jobs.length) + " · " + t("jobs.asof") + " " + (D.jobs.as_of || "—");
      if (!shown.length) {
        list.replaceChildren(el("div", { class: "empty" }, el("p", {}, jobs.length ? t("jobs.nomatch") : t("jobs.empty")),
          jobs.length ? el("button", { type: "button", class: "btn", onclick: () => { for (const k of Object.keys(f)) delete f[k]; renderTab("jobs"); } }, t("jobs.clear")) : null));
      } else list.replaceChildren(...shown.map(jobCard));
      insights.replaceChildren(...[skillStrip(shown), payStrip(shown)].filter(Boolean));
    };
    draw();

    // how the list was collected: method, caveats and the search log, always visible for traceability
    const col = D.jobs.collection;
    root.append(el("details", { class: "card job-notes" },
      el("summary", {}, t("jobs.notes")),
      col ? el("p", { class: "small" }, L(col.method)) : null,
      col && col.caveats ? el("ul", { class: "small" }, col.caveats.map((c) => el("li", {}, L(c)))) : null,
      el("p", { class: "small muted" }, t("jobs.searchlog")),
      tableFor(D.jobs.search_log || [], [{ h: t("date"), get: (r) => r.date }, { h: t("jobs.where"), get: (r) => r.where }, { h: t("jobs.query"), get: (r) => r.query, why: () => t("jobs.query.na") }, { h: t("jobs.result"), get: (r) => L(r.result) }])));

    // checklist
    root.append(el("h2", {}, t("cl.title")));
    const done = new Set(store.get("checklist", []));
    const items = D.checklist.groups.flatMap((g) => g.items);
    const bar = el("span"); const pct = el("strong");
    const upd = () => { const p = Math.round((items.filter((i) => done.has(i.id)).length / items.length) * 100); bar.style.width = p + "%"; pct.textContent = p + "%"; };
    const wrap = el("div", { class: "card" },
      el("div", { style: "display:flex;gap:12px;align-items:center;margin-bottom:12px" }, el("div", { class: "progress", style: "flex:1", role: "progressbar", "aria-label": t("cl.progress") }, bar), pct,
        el("button", { class: "btn", type: "button", onclick: () => { done.clear(); store.set("checklist", []); renderTab("jobs"); } }, t("cl.reset"))),
      el("p", { class: "small muted" }, t("cl.note")));
    for (const g of D.checklist.groups) {
      wrap.append(el("div", { class: "cl-group" }, el("h3", {}, L(g.name)), g.items.map((it) => {
        const id = "cl-" + it.id;
        const cb = el("input", { type: "checkbox", id, checked: done.has(it.id) });
        cb.addEventListener("change", () => { cb.checked ? done.add(it.id) : done.delete(it.id); store.set("checklist", [...done]); upd(); });
        const tags = JOB_TAG_CL[it.id] || [];
        const ev = tags.length ? (D.jobs.records || []).filter((j) => (j.tags || []).some((tg) => tags.includes(tg))).length : 0;
        return el("div", { class: "cl-item" }, cb, el("label", { for: id }, L(it.label), el("div", { class: "small muted" }, t("cl.practice") + "：" + L(it.practice)),
          ev ? el("div", { class: "cl-ev small", title: t("cl.ev.tip") }, t("cl.ev").replace("{n}", ev)) : null), el("span", { class: "prio" }, t("prio." + it.priority)));
      })));
    }
    root.append(wrap); upd();
  }

  /* ---------- 08 Decision ---------- */
  const DIMS = {
    finance: { metrics: ["operating_margin", "roe"] },
    resilience: { metrics: ["debt_ratio", "cfo_margin"] },
    operations: { metrics: ["load_factor", "on_time"] },
    market: { metrics: ["intl_share"] },
    fleet: { metrics: [], note: "dec.fleet.note" },
    cost: { metrics: ["cask_proxy"], proxy: true },
    capacity: { metrics: ["rask_proxy"], proxy: true },
  };
  const SCEN = {
    balanced: { finance: 25, resilience: 20, operations: 20, market: 15, fleet: 5, cost: 10, capacity: 5 },
    growth: { finance: 25, resilience: 10, operations: 15, market: 35, fleet: 5, cost: 5, capacity: 5 },
    resilience: { finance: 20, resilience: 40, operations: 15, market: 10, fleet: 5, cost: 5, capacity: 5 },
    efficiency: { finance: 15, resilience: 10, operations: 35, market: 10, fleet: 5, cost: 15, capacity: 10 },
  };
  function renderDecision() {
    const root = $("#decision"); root.replaceChildren();
    root.append(head("decision"));
    if (!state.weights) state.weights = { ...SCEN[state.scenario] };
    const W = state.weights;
    const q = latestQ(), yr = "2025";
    const universe = ORDER.filter((tk) => co(tk).model === "FSC" || state.includeLcc);
    const lcc = el("input", { type: "checkbox", id: "dec-lcc", checked: state.includeLcc });
    lcc.addEventListener("change", () => { state.includeLcc = lcc.checked; renderTab("decision"); });
    const prx = el("input", { type: "checkbox", id: "dec-proxy", checked: state.includeProxy });
    prx.addEventListener("change", () => { state.includeProxy = prx.checked; renderTab("decision"); });
    // scenario presets as a segmented control: one tap applies a preset, a slider move switches to "custom"
    const scen = el("div", { class: "seg", role: "radiogroup", "aria-label": t("dec.scenario") });
    const paintScen = () => scen.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === state.scenario)));
    for (const s of [...Object.keys(SCEN), "custom"]) {
      scen.append(el("button", { type: "button", role: "radio", "data-v": s, disabled: s === "custom" ? true : null,
        onclick: () => { state.scenario = s; Object.assign(W, SCEN[s]); paintScen(); syncSliders(); update(); } }, t("scen." + s)));
    }
    root.append(el("div", { class: "controls" },
      el("div", { class: "field" }, el("span", {}, t("dec.scenario")), scen),
      el("label", { class: "check", for: "dec-lcc" }, lcc, t("dec.lcc")),
      el("label", { class: "check", for: "dec-proxy" }, prx, t("dec.proxy"))));

    // raw values; benefit min-max, cost inverted; ties -> 50
    const valFor = (tk, mid) => { const m = metric(mid); return m.native === "A" ? value(tk, m, "A", yr).v : value(tk, m, "TTM", q).v; };
    const compute = () => {
      const dimScores = {}, used = {};
      for (const [d, spec] of Object.entries(DIMS)) {
        const ok = spec.metrics.length && (!spec.proxy || state.includeProxy) && W[d] > 0;
        const ms = ok ? spec.metrics.filter((mid) => universe.every((tk) => valFor(tk, mid) != null)) : [];
        used[d] = ms;
        if (!ms.length) continue;
        dimScores[d] = {};
        for (const tk of universe) {
          const parts = ms.map((mid) => {
            const vals = universe.map((x) => valFor(x, mid)); const mn = Math.min(...vals), mx = Math.max(...vals), v = valFor(tk, mid);
            if (mx === mn) return 50;
            const s = (100 * (v - mn)) / (mx - mn);
            return metric(mid).better === "low" ? 100 - s : s;
          });
          dimScores[d][tk] = parts.reduce((a, b) => a + b, 0) / parts.length;
        }
      }
      const total = Object.values(W).reduce((a, b) => a + b, 0);
      const covered = Object.keys(dimScores).reduce((a, d) => a + W[d], 0);
      const coverage = total ? covered / total : 0;
      const showRank = coverage >= 0.7 && Object.keys(dimScores).length >= 2 && universe.length >= 2;
      const scores = universe.map((tk) => ({ tk, s: covered ? Object.keys(dimScores).reduce((a, d) => a + dimScores[d][tk] * W[d], 0) / covered : null }));
      return { dimScores, used, total, coverage, showRank, scores };
    };

    // Sliders stay mounted while they move: only the numbers and the result card update, so focus and drag survive.
    const sliders = el("div", { class: "weights" }), outs = {}, ranges = {}, excl = {};
    for (const d of Object.keys(DIMS)) {
      const r = el("input", { type: "range", min: 0, max: 50, step: 5, value: W[d], id: "w-" + d, "aria-label": t("dim." + d) });
      const out = el("output", { for: "w-" + d, class: "mono" }, W[d] + "%");
      ranges[d] = r; outs[d] = out; excl[d] = el("div", { class: "small muted" }, t("dec.excluded"));
      r.style.setProperty("--fill", (W[d] / 50) * 100 + "%");
      r.addEventListener("input", () => { W[d] = +r.value; state.scenario = "custom"; paintScen(); update(); });
      sliders.append(el("div", { class: "weight-row" }, el("label", { for: "w-" + d }, t("dim." + d), excl[d]), r, out));
    }
    const syncSliders = () => { for (const d of Object.keys(DIMS)) { ranges[d].value = W[d]; } };
    const sumP = el("p", { class: "small" }), covP = el("p", { class: "small muted" });
    const norm = el("button", { class: "btn", type: "button", onclick: () => {
      const tot = Object.values(W).reduce((a, b) => a + b, 0); if (!tot) return;
      const keys = Object.keys(W); let acc = 0;
      keys.forEach((k, i) => { W[k] = i === keys.length - 1 ? Math.max(0, 100 - acc) : Math.round((W[k] / tot) * 100); acc += W[k]; });
      state.scenario = "custom"; paintScen(); syncSliders(); update();
    } }, t("dec.normalise"));
    const left = el("div", { class: "card" }, el("h3", {}, t("dec.weights")), sliders,
      el("div", { class: "sum-row" }, sumP, norm), covP, el("p", { class: "small muted" }, t("dec.fleet.note")));
    const right = el("div", { class: "card", "aria-live": "polite" });
    root.append(el("div", { class: "grid g2" }, left, right));
    root.append(el("p", { class: "warn", style: "margin-top:16px" }, t("dec.disclaimer")));

    let prevOrder = null;
    function update() {
      const R = compute();
      for (const d of Object.keys(DIMS)) {
        outs[d].textContent = W[d] + "%"; ranges[d].style.setProperty("--fill", (W[d] / 50) * 100 + "%");
        excl[d].hidden = !!(R.used[d] && R.used[d].length);
      }
      const sumOk = R.total === 100;
      sumP.className = "small " + (sumOk ? "muted" : "sum-warn");
      sumP.textContent = t("dec.sum") + " " + R.total + "%" + (sumOk ? "" : " — " + t("dec.sum.warn"));
      norm.hidden = sumOk || !R.total;
      covP.textContent = t("dec.coverage") + " " + Math.round(R.coverage * 100) + "%（" + t("dec.threshold") + "）";
      // result: a ranked leaderboard whose rows glide to their new place when the weights change (FLIP)
      const before = {}; right.querySelectorAll(".lb-row").forEach((n) => { before[n.dataset.tk] = n.getBoundingClientRect().top; });
      const list = R.showRank ? R.scores.slice().sort((a, b) => b.s - a.s) : R.scores;
      const lb = el("ol", { class: "leaderboard" + (R.showRank ? "" : " unranked") }, list.map((r, i) => el("li", { class: "lb-row", "data-tk": r.tk, style: `--c:${color(r.tk)}` },
        el("span", { class: "lb-rank mono" }, R.showRank ? String(i + 1).padStart(2, "0") : "—"),
        el("span", { class: "lb-name" }, el("span", { class: "dot", style: `background:${color(r.tk)}` }), coName(r.tk)),
        el("span", { class: "lb-bar", "aria-hidden": "true" }, el("i", { style: `transform:scaleX(${R.showRank && r.s != null ? Math.max(0.02, r.s / 100) : 0})` })),
        el("strong", { class: "lb-score mono" }, R.showRank && r.s != null ? fmt(r.s, "", 1) : t("dec.suppressed.short")))));
      right.replaceChildren(el("h3", {}, t("dec.result")));
      if (!R.showRank) right.append(el("div", { class: "warn" }, t("dec.suppressed")));
      right.append(lb);
      const order = list.map((r) => r.tk).join();
      if (prevOrder && !reduceMotion) lb.querySelectorAll(".lb-row").forEach((n) => {
        const b = before[n.dataset.tk]; if (b == null) return; const dy = b - n.getBoundingClientRect().top;
        if (dy) n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.23, 1, .32, 1)" });
      });
      prevOrder = order;
      right.append(el("details", { class: "dims" }, el("summary", {}, t("dec.breakdown")), tableFor(list, [
        { h: t("company"), get: (r) => [el("span", { class: "dot", style: `background:${color(r.tk)}` }), " ", coName(r.tk)] },
        ...Object.keys(R.dimScores).map((d) => ({ h: t("dim." + d), num: true, get: (r) => fmt(R.dimScores[d][r.tk], "", 0) }))])));
      right.append(el("p", { class: "chart-note" }, t("dec.method")));
      right.append(el("h3", { style: "margin-top:16px" }, t("dec.inputs")));
      right.append(tableFor(Object.entries(R.used).flatMap(([d, ms]) => ms.map((mid) => ({ d, mid }))), [
        { h: t("dim"), get: (r) => t("dim." + r.d) }, { h: t("ctl.metric"), get: (r) => t("m." + r.mid) + (metric(r.mid).native === "A" ? " (" + yr + ")" : " (TTM " + q + ")") },
        ...universe.map((tk) => ({ h: coName(tk), num: true, get: (r) => fmt(valFor(tk, r.mid), metric(r.mid).unit === "%" ? "%" : "") }))]));
    }
    paintScen(); update();
  }

  /* ---------- 09 Methodology ---------- */
  function renderMethod() {
    const root = $("#methodology"); root.replaceChildren();
    root.append(head("methodology"));
    root.append(el("div", { class: "grid g3" }, ["statement_fact", "document_fact", "ai_inference"].map((tg) => el("div", { class: "card" }, tagEl(tg), el("p", { class: "small" }, t("tagdef." + tg))))));
    root.append(el("h2", {}, t("meth.dict")));
    root.append(el("div", { class: "card" }, tableFor(M, [
      { h: "ID", get: (m) => el("span", { class: "mono" }, m.id) }, { h: t("cat"), get: (m) => t("cat." + m.cat) }, { h: t("ctl.metric"), get: (m) => t("m." + m.id) },
      { h: t("unit"), get: (m) => m.unit || "—" }, { h: t("definition"), get: (m) => t("def." + m.id) }, { h: t("label"), get: (m) => tagEl(m.tag) }])));
    // coverage matrix over the 20-quarter window
    root.append(el("h2", {}, t("meth.coverage")));
    const win = quarterRange("2021Q4", D.lastQ);
    root.append(el("div", { class: "card" }, el("p", { class: "small muted" }, t("meth.coverage.note").replace("{a}", win[0]).replace("{b}", win[win.length - 1])), tableFor(M.filter((m) => !m.native), [
      { h: t("ctl.metric"), get: (m) => t("m." + m.id) },
      ...ORDER.map((tk) => ({ h: coName(tk), num: true, get: (m) => { const n = win.filter((p) => value(tk, m, "Q", p).v != null).length; return n + "/" + win.length; } }))])));
    root.append(el("h2", {}, t("meth.sources")));
    root.append(el("div", { class: "card" }, tableFor(D.sources, [
      { h: "ID", get: (s) => el("span", { class: "mono small" }, s.id) },
      { h: t("source"), get: (s) => (safeUrl(s.url) ? el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, L(s.title)) : L(s.title)) },
      { h: t("publisher"), get: (s) => s.publisher }, { h: t("scope"), get: (s) => L(s.scope) }, { h: t("retrieved"), get: (s) => s.retrieved }])));
    root.append(el("h2", {}, t("meth.gaps")));
    root.append(el("div", { class: "card" }, el("ul", {}, (D.analysis.gaps || []).map((g) => el("li", {}, L(g))))));
    root.append(el("h2", {}, t("meth.pipeline")));
    root.append(el("div", { class: "card" }, el("ol", {}, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => el("li", {}, t("pipe." + i))))));
    root.append(el("h2", {}, t("meth.review")));
    root.append(el("div", { class: "card" }, tableFor(D.analysis.review || [], [{ h: t("date"), get: (r) => r.date }, { h: t("reviewer"), get: (r) => r.reviewer }, { h: t("checks"), get: (r) => L(r.checks) }, { h: t("status"), get: (r) => L(r.status) }])));
    root.append(el("h2", {}, t("meth.ai")));
    root.append(el("div", { class: "card" }, (D.analysis.ai_disclosure || []).map((x) => el("p", {}, L(x)))));
    root.append(el("h2", {}, t("meth.journey")));
    root.append(el("div", { class: "card" }, (D.analysis.learning_journey || []).map((x) => el("p", {}, L(x)))));
    root.append(el("h2", {}, t("meth.copyright")));
    root.append(el("div", { class: "card" }, el("p", {}, t("meth.copyright.text"))));
  }

  /* ---------- glossary ---------- */
  function renderGlossary() {
    const q = ($("#glossary-q").value || "").toLowerCase();
    $("#glossary-list").replaceChildren(...D.glossary.filter((g) => !q || JSON.stringify(g).toLowerCase().includes(q)).flatMap((g) => [
      el("dt", {}, g.term + (g.zh ? "｜" + g.zh : "")), el("dd", {}, L(g.def))]));
  }
  function toggleGlossary(open) {
    const d = $("#glossary");
    d.classList.toggle("open", open); d.setAttribute("aria-hidden", String(!open)); open ? d.removeAttribute("inert") : d.setAttribute("inert", "");
    $("#scrim").hidden = !open; $("#btn-glossary").setAttribute("aria-expanded", String(open));
    if (open) { renderGlossary(); $("#glossary-q").focus(); } else $("#btn-glossary").focus();
  }

  /* ---------- audio guide (Web Speech API; voice presets per course spec) ---------- */
  function pickVoice() {
    const vs = speechSynthesis.getVoices();
    if (state.lang === "zh") {
      return vs.find((v) => /yating/i.test(v.name)) || vs.find((v) => /zh[-_]TW/i.test(v.lang)) || vs.find((v) => /^zh/i.test(v.lang)) || null;
    }
    const gb = vs.filter((v) => /en[-_]GB/i.test(v.lang));
    return gb.find((v) => /(male|george|ryan|daniel|arthur|thomas|oliver)/i.test(v.name) && !/female/i.test(v.name)) || gb[0] || vs.find((v) => /^en/i.test(v.lang)) || null;
  }
  function speak() {
    if (!("speechSynthesis" in window)) { alertBar(t("audio.unsupported")); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t("narr." + state.tab));
    u.lang = state.lang === "zh" ? "zh-TW" : "en-GB";
    const v = pickVoice(); if (v) u.voice = v;
    u.rate = state.lang === "zh" ? 1 : 0.95;
    u.onend = () => { $("#audio-bar").hidden = true; $("#btn-audio").setAttribute("aria-pressed", "false"); };
    $("#audio-text").textContent = t("audio.playing") + "：" + t("tab." + state.tab) + (v ? "（" + v.name + "）" : "");
    $("#audio-bar").hidden = false; $("#btn-audio").setAttribute("aria-pressed", "true");
    speechSynthesis.speak(u);
  }
  function stopSpeak() { if ("speechSynthesis" in window) speechSynthesis.cancel(); $("#audio-bar").hidden = true; $("#btn-audio").setAttribute("aria-pressed", "false"); }
  function alertBar(msg) { $("#audio-text").textContent = msg; $("#audio-bar").hidden = false; }

  /* ---------- chrome ---------- */
  // Altimeter tape: a reticle glides along the scale. Its target is the current stop plus the reader's progress
  // through the layer (the same drift the background uses), so the marker, the map and the page all move together.
  const railFx = { y: null, target: 0, raf: 0 };
  function railTarget() {
    const scale = $("#rail .scale"); if (!scale) return null;
    const links = scale.querySelectorAll("a"), i = Math.min(links.length - 1, Math.floor(flight.pos)), mid = (k) => links[k].offsetTop + links[k].offsetHeight / 2;
    if (!links[i]) return null;
    const next = links[i + 1] ? mid(i + 1) : mid(i);
    return mid(i) + (next - mid(i)) * (flight.pos - i);
  }
  function railTick() {
    const scale = $("#rail .scale"), mk = $("#rail .marker"), lit = $("#rail .flown");
    const tgt = railTarget();
    if (scale && mk && tgt != null) {
      railFx.y = railFx.y == null || reduceMotion ? tgt : railFx.y + (tgt - railFx.y) * 0.14;
      mk.style.transform = `translate3d(0, ${railFx.y.toFixed(2)}px, 0)`; lit.style.height = railFx.y.toFixed(1) + "px";
      const ro = $("#rail .readout .pct"); if (ro) ro.textContent = String(Math.round((flight.pos / (TABS.length - 1)) * 100)).padStart(2, "0") + "%";
    }
    railFx.raf = requestAnimationFrame(railTick);
  }
  // Fixed climb / descend buttons so the reader never has to scroll to the end of a long layer.
  function renderFlightControls(cur) {
    let fc = $("#fc");
    if (!fc) { fc = el("nav", { class: "fc", id: "fc" }); document.body.append(fc); }
    fc.setAttribute("aria-label", t("climb.next") + " / " + t("fc.down"));
    const btn = (cls, i, label, ic) => {
      const ok = i >= 0 && i < TABS.length;
      const a = el("a", { class: cls, href: ok ? "#" + TABS[i].id : "#" + TABS[cur].id, "aria-disabled": ok ? null : "true", tabindex: ok ? null : "-1",
        "aria-label": ok ? label + "：" + TABS[i].n + " " + t("tab." + TABS[i].id) : (cls === "prev" ? t("fc.top") : t("fc.bottom")) }, icon(ic));
      if (ok) a.append(el("span", { class: "tip", "aria-hidden": "true" }, el("small", {}, label + " · ALT " + LAYERS[i].alt), TABS[i].n + " " + t("tab." + TABS[i].id)));
      return a;
    };
    fc.replaceChildren(btn("prev", cur - 1, t("fc.down"), "arrowup"), el("div", { class: "lvl", "aria-hidden": "true" }, TABS[cur].n + "/09"), btn("next", cur + 1, t("climb.next"), "arrowup"));
  }
  function renderChrome() {
    document.documentElement.lang = state.lang === "zh" ? "zh-Hant-TW" : "en-GB";
    document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
    $(".lang-label").textContent = state.lang === "zh" ? "EN" : "中文";
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    $("#btn-theme .label").textContent = dark ? t("tool.light") : t("tool.theme");
    $("#btn-theme .ic").innerHTML = ICONS[dark ? "sun" : "moon"];
    document.querySelectorAll(".tools [data-icon]").forEach((n) => { if (n.parentElement.id !== "btn-theme") n.innerHTML = ICONS[n.dataset.icon] || ""; });
    const cur = layerIdx(state.tab);
    const scale = el("div", { class: "scale" }, ...TABS.map((x, i) => el("a", { href: "#" + x.id, "aria-current": x.id === state.tab ? "page" : null },
      el("span", { class: "tick", "aria-hidden": "true" }, el("i")), el("span", {}, el("span", { class: "alt" }, LAYERS[i].alt), el("span", { class: "nm" }, el("b", {}, x.n), t("tab." + x.id))))));
    const marker = el("span", { class: "marker", "aria-hidden": "true" }, el("i"), el("b"));
    scale.prepend(el("span", { class: "ticks", "aria-hidden": "true" }), el("span", { class: "flown", "aria-hidden": "true" }));
    scale.append(marker);
    $("#rail").replaceChildren(scale, el("div", { class: "readout" }, el("span", {}, t("rail.alt")), el("strong", { "aria-live": "polite" }, LAYERS[cur].alt), el("span", { class: "row" }, el("span", {}, t("layer." + cur)), el("span", { class: "pct", "aria-hidden": "true" }, "00%"))));
    prevLayer = cur;
    if (!railFx.raf) railFx.raf = requestAnimationFrame(railTick);
    renderFlightControls(cur);
    $("#strip").replaceChildren(...TABS.map((x, i) => el("a", { href: "#" + x.id, "aria-current": x.id === state.tab ? "page" : null }, el("span", {}, x.n + " · " + LAYERS[i].alt), t("tab." + x.id))));
    const sc = $("#strip a[aria-current]"); if (sc) $("#strip").scrollLeft = sc.offsetLeft - 16;
    document.body.dataset.layer = String(skyLayer(state.tab));
    $("#footer").replaceChildren(
      el("div", {}, el("p", { class: "disclaimer" }, t("foot.disclaimer")), el("p", {}, el("strong", {}, t("foot.course")), "：NCNU 1151 PMCS-EMI（", t("foot.course.name"), "）"),
        el("p", {}, el("strong", {}, t("foot.group")), "：" + (D.team.group || "G2") + " · ", el("strong", {}, t("foot.instructor")), "：駱世民 Prof. Shihmin Lo"),
        el("p", { class: "small" }, el("strong", {}, t("foot.members")), "：", ...D.team.members.filter((m) => m.zh).flatMap((m, i) => [i ? (state.lang === "en" ? ", " : "、") : null, nameLink(m, state.lang === "en" ? m.en : m.zh + " " + m.en)])),
        el("p", { class: "small" }, t("foot.data") + " " + D.metrics.generated + " · " + t("foot.copyright")),
        matchMedia("(hover: none)").matches ? null : el("p", { class: "small" }, el("button", { type: "button", class: "linklike", onclick: () => keysDialog().showModal() }, el("kbd", {}, "?"), " ", t("foot.keys")))),
      el("div", {}, el("p", {}, el("a", { href: "#overview" }, t("foot.home"))), el("p", {}, el("a", { href: "#methodology" }, t("tab.methodology"))), el("p", {}, el("a", { href: "https://novoicefire.github.io/1151_TP_rundown/pmcs-emi/", target: "_blank", rel: "noopener noreferrer" }, t("foot.spec")))));
  }
  const RENDER = { overview: renderOverview, dashboard: renderDashboard, macro: renderMacro, "business-model": renderBMC, competition: renderCompetition, strategy: renderStrategy, jobs: renderJobs, decision: renderDecision, methodology: renderMethod };
  const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function renderTab(tab) {
    const i = layerIdx(tab), sec = $("#" + tab);
    RENDER[tab](); const c = climb(tab); if (c) sec.append(c); buildToc(tab); annotateTerms(sec);
    sec.style.setProperty("--tabn", JSON.stringify(TABS[i].n));
    sec.dataset.alt = "ALT " + LAYERS[i].alt + " · " + TABS[i].n + " " + t("layer." + i);
  }
  // Jump links under each layer title: one chip per numbered section, so the reader sees the layer's outline at once.
  function buildToc(tab) {
    const root = $("#" + tab), headEl = root.querySelector(".layer-head"); if (!headEl) return;
    const hs = [...root.querySelectorAll(":scope > h2")]; if (!hs.length) return;
    const n = TABS[layerIdx(tab)].n;
    const nav = el("nav", { class: "toc", "aria-label": t("toc.label") });
    hs.forEach((h, i) => {
      if (!h.id) h.id = tab + "-s" + (i + 1);
      const a = el("a", { href: "#" + h.id }, el("b", {}, n + "." + (i + 1)), h.textContent);
      a.addEventListener("click", (e) => { e.preventDefault(); const top = h.getBoundingClientRect().top + scrollY - 90; window.__lenis ? window.__lenis.scrollTo(top) : window.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" }); });
      nav.append(a);
    });
    headEl.append(nav);
  }
  // Word-by-word reveal for display headings; keeps an unsplit accessible name.
  function splitWords(h) {
    if (h.dataset.split) return;
    h.dataset.split = "1"; h.setAttribute("aria-label", h.textContent);
    const walk = (node) => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 1) { walk(n); continue; }
        const text = n.textContent;
        const parts = /[\u3400-\u9fff]/.test(text) ? (text.match(/[\u3400-\u9fff\uff00-\uffef]{1,2}|[^\u3400-\u9fff\uff00-\uffef]+/g) || [text]) : text.split(/(\s+)/);
        n.replaceWith(...parts.filter(Boolean).map((w) => (/^\s+$/.test(w) ? document.createTextNode(w) : el("span", { class: "word", "aria-hidden": "true" }, w))));
      }
    };
    walk(h);
  }
  function choreograph(tab) {
    if (reduceMotion || !window.gsap) return;
    const root = $("#" + tab);
    const h = root.querySelector("h1.split"); if (h) { splitWords(h); gsap.from(h.querySelectorAll(".word"), { yPercent: 60, opacity: 0, duration: .7, ease: "power3.out", stagger: .045 }); }
    gsap.from(root.querySelectorAll(".altline, .metaphor, .lede, .hero .intro, .hero .users, .hero-cta, .hero .asof"), { y: 14, opacity: 0, duration: .6, ease: "power2.out", stagger: .07, delay: .15 });
    const ghost = root.querySelector(".ghost"); if (ghost) gsap.from(ghost, { xPercent: -6, opacity: 0, duration: 1.4, ease: "power2.out" });
  }
  // One continuous page: the nine layers are stacked and the reading position is a continuous flight position
  // (0 = top of 01 … 8 = top of 09). It drives the dot-matrix camera, the altimeter reticle and the current layer.
  let NAV_OFF = 150; // a layer lands with its altitude line just under the top bar (and the layer strip on phones)
  const flight = { pos: 0, anchors: [], cur: -1, raf: 0, ready: false };
  function measure() {
    NAV_OFF = innerWidth < 760 ? 190 : 150;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    flight.anchors = TABS.map((x, i) => (i === 0 ? 0 : Math.min(max, $("#" + x.id).getBoundingClientRect().top + scrollY - NAV_OFF)));
    onScroll();
  }
  function onScroll() {
    const A = flight.anchors; if (!A.length) return;
    const y = scrollY; let i = 0;
    document.body.classList.toggle("scrolled", y > 24);
    while (i < A.length - 1 && y >= A[i + 1]) i++;
    flight.pos = i >= A.length - 1 ? A.length - 1 : i + Math.min(1, Math.max(0, (y - A[i]) / Math.max(1, A[i + 1] - A[i])));
    if (window.Sky) { Sky.layer = TABS.length - 1; Sky.scroll(flight.pos, 1); }
    // the current layer is the one whose title has passed 45% of the viewport
    let cur = 0; const line = y + innerHeight * 0.45;
    TABS.forEach((x, k) => { if (A[k] + NAV_OFF <= line || (k === 0)) cur = k; });
    if (y >= document.documentElement.scrollHeight - innerHeight - 2) cur = TABS.length - 1;
    if (cur !== flight.cur) setCurrent(cur);
  }
  function setCurrent(cur) {
    flight.cur = cur; const id = TABS[cur].id; state.tab = id;
    document.querySelectorAll("#rail .scale a, #strip a").forEach((a) => { if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const ro = $("#rail .readout"); if (ro) { ro.querySelector("strong").textContent = LAYERS[cur].alt; ro.querySelector(".row > span").textContent = t("layer." + cur); }
    const sc = $("#strip a[aria-current]"); if (sc) $("#strip").scrollTo({ left: sc.offsetLeft - 16, behavior: reduceMotion ? "auto" : "smooth" });
    renderFlightControls(cur);
    document.body.dataset.layer = String(skyLayer(id));
    if (flight.ready && location.hash.slice(1) !== id && (location.hash === "" ? cur > 0 : RENDER[location.hash.slice(1)])) history.replaceState(null, "", "#" + id);
  }
  function flyTo(target, immediate) {
    const top = target.id === "overview" ? 0 : target.getBoundingClientRect().top + scrollY - (RENDER[target.id] ? NAV_OFF : 90);
    if (immediate) { window.scrollTo(0, top); if (window.__lenis) window.__lenis.scrollTo(top, { immediate: true, force: true }); return; }
    if (window.__lenis) window.__lenis.scrollTo(top, { duration: 1.6 });
    else window.scrollTo({ top, behavior: immediate || reduceMotion ? "auto" : "smooth" });
  }
  // Pointer details: a soft light follows the cursor inside panels; primary controls lean toward the cursor.
  function initPointerFx() {
    if (matchMedia("(hover: none)").matches) return;
    document.addEventListener("pointermove", (e) => {
      const c = e.target.closest && e.target.closest(".card, .kpi, .toc a, .climb a, .controls, .co-card");
      if (c) { const r = c.getBoundingClientRect(); c.style.setProperty("--mx", (e.clientX - r.left) + "px"); c.style.setProperty("--my", (e.clientY - r.top) + "px"); }
    }, { passive: true });
    if (reduceMotion || !window.gsap) return;
    const magnetic = (sel, k) => document.addEventListener("pointerover", (e) => {
      const m = e.target.closest && e.target.closest(sel); if (!m || m.dataset.mag) return; m.dataset.mag = "1";
      const xTo = gsap.quickTo(m, "x", { duration: 0.45, ease: "power3.out" }), yTo = gsap.quickTo(m, "y", { duration: 0.45, ease: "power3.out" });
      m.addEventListener("pointermove", (ev) => { const r = m.getBoundingClientRect(); xTo((ev.clientX - r.left - r.width / 2) * k); yTo((ev.clientY - r.top - r.height / 2) * k); });
      m.addEventListener("pointerleave", () => { gsap.to(m, { x: 0, y: 0, duration: 0.7, ease: "elastic.out(1, .45)" }); });
    });
    magnetic(".cta, .fc a, .climb a, .tools .btn", 0.22);
  }
  // Reveal blocks below the fold as they scroll in; count up the headline numbers once.
  function revealBelowFold() {
    if (reduceMotion || !window.gsap || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((ents) => {
      ents.filter((e) => e.isIntersecting).forEach((e, i) => { io.unobserve(e.target); gsap.to(e.target, { opacity: 1, y: 0, duration: 0.8, ease: "power3.out", delay: i * 0.06, clearProps: "transform,opacity" }); });
    }, { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll(".panel > h2, .panel > .grid > *, .panel > .card, .panel > .pestel > *, .panel > .chart-card, .panel > .controls, .panel > .climb").forEach((n) => {
      if (n.getBoundingClientRect().top > innerHeight * 0.92) { gsap.set(n, { opacity: 0, y: 34 }); io.observe(n); }
    });
    // each layer title plays its word-by-word entrance the first time it reaches the viewport
    const hio = new IntersectionObserver((ents) => {
      ents.filter((e) => e.isIntersecting).forEach((e) => { hio.unobserve(e.target); choreograph(e.target.closest(".panel").id); });
    }, { rootMargin: "0px 0px -12% 0px" });
    document.querySelectorAll(".panel .layer-head, .panel .hero").forEach((h) => hio.observe(h));
  }
  function countUp(root) {
    if (reduceMotion || !window.gsap) return;
    root.querySelectorAll(".kpi dd:not(.rank)").forEach((dd, i) => {
      const m = dd.textContent.match(/^(-?[\d.,]+)(.*)$/); if (!m) return;
      const end = parseFloat(m[1].replace(/,/g, "")), dec = (m[1].split(".")[1] || "").length, o = { v: 0 };
      dd.setAttribute("aria-label", dd.textContent);
      gsap.to(o, { v: end, duration: 1.4, delay: 0.5 + i * 0.12, ease: "power3.out", onUpdate: () => { dd.textContent = o.v.toFixed(dec) + m[2]; } });
    });
  }
  /* ---------- glossary terms inline ---------- */
  // The first mention of each glossary term in a layer becomes a dotted-underline button. Hover or focus shows the
  // definition in a small popover (short delay on the first one, instant while moving between terms); click opens the glossary.
  let TERM_RE = null;
  const termMap = {};
  function termRegex() {
    if (TERM_RE) return TERM_RE;
    const keys = [];
    for (const g of D.glossary) {
      termMap[g.term.toLowerCase()] = g; keys.push(g.term);
      if (g.zh) { termMap[g.zh] = g; keys.push(g.zh); }
    }
    keys.sort((a, b) => b.length - a.length);
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    TERM_RE = new RegExp(keys.map((k) => (/^[\x00-\x7f]+$/.test(k) ? "(?<![A-Za-z])" + esc(k) + "(?![A-Za-z])" : esc(k))).join("|"), "g");
    return TERM_RE;
  }
  const TERM_SEL = ".claim > p, .layer-head .lede, .layer-head .metaphor, .def-line, .panel > .chart-note, .chart-card .chart-note, .timeline p, .bmc td, .pestel .claim p";
  function annotateTerms(root) {
    if (!D.glossary || !D.glossary.length) return;
    const re = termRegex(), seen = new Set();
    root.querySelectorAll(TERM_SEL).forEach((block) => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest("a, button, .tag, .term, .srcs") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const n of nodes) {
        const text = n.textContent; re.lastIndex = 0; let m, last = 0; const out = [];
        while ((m = re.exec(text))) {
          const g = termMap[m[0]] || termMap[m[0].toLowerCase()]; if (!g || seen.has(g.term)) continue;
          seen.add(g.term);
          out.push(text.slice(last, m.index), el("button", { type: "button", class: "term", "data-term": g.term, "aria-describedby": "term-pop" }, m[0]));
          last = m.index + m[0].length;
        }
        if (out.length) { out.push(text.slice(last)); n.replaceWith(...out.filter((x) => x !== "")); }
      }
    });
  }
  const pop = { el: null, timer: 0, hideTimer: 0, open: false, anchor: null };
  function termPopover() {
    if (pop.el) return pop.el;
    pop.el = el("div", { class: "term-pop", id: "term-pop", role: "tooltip", hidden: true });
    pop.el.addEventListener("pointerenter", () => clearTimeout(pop.hideTimer));
    pop.el.addEventListener("pointerleave", () => hideTerm());
    document.body.append(pop.el);
    return pop.el;
  }
  function showTerm(btn, instant) {
    const g = D.glossary.find((x) => x.term === btn.dataset.term); if (!g) return;
    const p = termPopover(); clearTimeout(pop.hideTimer); clearTimeout(pop.timer);
    const go = () => {
      p.replaceChildren(el("strong", {}, g.term + (g.zh ? "｜" + g.zh : "")), el("p", {}, L(g.def)), el("span", { class: "more" }, t("term.more") + " ↗"));
      p.hidden = false; pop.anchor = btn;
      const r = btn.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight;
      const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const below = r.top - h - 10 < 70; // not enough room above (under the top bar): open below
      const top = below ? r.bottom + 8 : r.top - h - 8;
      p.style.left = left + "px"; p.style.top = top + "px";
      p.style.setProperty("--ox", (r.left + r.width / 2 - left) + "px"); p.dataset.side = below ? "below" : "above";
      p.classList.toggle("instant", !!(instant || pop.open)); pop.open = true;
      requestAnimationFrame(() => p.classList.add("in"));
    };
    if (instant || pop.open) go(); else pop.timer = setTimeout(go, 280);
  }
  function hideTerm(now) {
    clearTimeout(pop.timer); clearTimeout(pop.hideTimer);
    const done = () => { if (!pop.el) return; pop.el.classList.remove("in"); pop.el.hidden = true; pop.open = false; pop.anchor = null; };
    if (now) done(); else pop.hideTimer = setTimeout(done, 160);
  }
  function initTerms() {
    document.addEventListener("pointerover", (e) => { const b = e.target.closest && e.target.closest(".term"); if (b && e.pointerType !== "touch") showTerm(b); });
    document.addEventListener("pointerout", (e) => { const b = e.target.closest && e.target.closest(".term"); if (b && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".term-pop"))) hideTerm(); });
    document.addEventListener("focusin", (e) => { if (e.target.classList && e.target.classList.contains("term")) showTerm(e.target, true); });
    document.addEventListener("focusout", (e) => { if (e.target.classList && e.target.classList.contains("term")) hideTerm(); });
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest(".term, .term-pop"); if (!b) return;
      const term = b.classList.contains("term") ? b.dataset.term : pop.anchor && pop.anchor.dataset.term;
      hideTerm(true); if (!term) return;
      $("#glossary-q").value = term; toggleGlossary(true);
    });
    addEventListener("scroll", () => { if (pop.open) hideTerm(true); }, { passive: true });
  }

  /* ---------- keyboard shortcuts ---------- */
  // Single keys, no modifiers, ignored while typing. Navigation reuses the descent glide; the help dialog opens without animation.
  function keysDialog() {
    let d = $("#keys-dialog");
    const row = (k, label) => el("div", { class: "key-row" }, el("span", {}, ...k.map((x) => el("kbd", {}, x))), el("span", {}, t(label)));
    if (!d) { d = el("dialog", { id: "keys-dialog", class: "keys-dialog", "aria-labelledby": "keys-title" }); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); document.body.append(d); }
    d.replaceChildren(el("header", {}, el("h2", { id: "keys-title" }, t("keys.title")), el("button", { class: "btn", type: "button", onclick: () => d.close() }, t("close"))),
      row(["J"], "keys.next"), row(["K"], "keys.prev"), row(["H"], "keys.top"), row(["G"], "keys.glossary"), row(["T"], "keys.theme"), row(["L"], "keys.lang"), row(["?"], "keys.help"));
    return d;
  }
  function initKeys() {
    document.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const tg = e.target; if (tg.closest && tg.closest("input, select, textarea, [contenteditable], dialog[open]")) return;
      if ($("#glossary").classList.contains("open")) return;
      const k = e.key.toLowerCase(), go = (i) => { const x = TABS[Math.max(0, Math.min(TABS.length - 1, i))]; flyTo($("#" + x.id)); };
      if (k === "j") go(flight.cur + 1);
      else if (k === "k") go(flight.cur - 1);
      else if (k === "h") go(0);
      else if (k === "g") toggleGlossary(true);
      else if (k === "t") $("#btn-theme").click();
      else if (k === "l") $("#btn-lang").click();
      else if (e.key === "?") keysDialog().showModal();
      else return;
      e.preventDefault();
    });
  }

  function renderAll() {
    if (window.Chart) Chart.defaults.font.size = Math.round(parseFloat(getComputedStyle(document.documentElement).fontSize) * .78);
    renderChrome();
    TABS.forEach((x) => renderTab(x.id));
    flight.cur = -1; requestAnimationFrame(measure);
  }
  const rerender = renderAll;

  async function load() {
    const get = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); });
    const [metrics, ops, companies, analysis, sources, glossary, jobs, checklist, team] = await Promise.all(
      ["metrics.json", "operations.json", "companies.json", "analysis.json", "sources.json", "glossary.json", "jobs.json", "checklist.json", "team.json"].map(get));
    D = { metrics, ops, companies, analysis, sources, glossary, jobs, checklist, team };
    D.lastQ = metrics.companies["2646"].periods.slice(-1)[0].period;
    state.end = D.lastQ;
    buildBase();
  }

  document.addEventListener("DOMContentLoaded", async () => {
    try { await load(); } catch (e) {
      $("#main").replaceChildren(el("div", { class: "warn" }, "Data failed to load / 資料載入失敗：" + e.message));
      return;
    }
    $("#btn-lang").addEventListener("click", () => { state.lang = state.lang === "zh" ? "en" : "zh"; store.set("lang", state.lang); stopSpeak(); rerender(); });
    $("#btn-theme").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next); try { localStorage.setItem("aero.theme", next); } catch (e) {}
      if (window.Sky) Sky.night = next === "dark" ? 1 : 0;
      rerender();
    });
    $("#btn-audio").addEventListener("click", () => ($("#btn-audio").getAttribute("aria-pressed") === "true" ? stopSpeak() : speak()));
    $("#audio-stop").addEventListener("click", stopSpeak);
    $("#btn-glossary").addEventListener("click", () => toggleGlossary(true));
    $("#glossary-close").addEventListener("click", () => toggleGlossary(false));
    $("#scrim").addEventListener("click", () => toggleGlossary(false));
    $("#glossary-q").addEventListener("input", renderGlossary);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#glossary").classList.contains("open")) toggleGlossary(false); });
    if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = () => {};
    if (window.Sky) { Sky.layer = TABS.length - 1; Sky.drift = 0; Sky.night = isDark() ? 1 : 0; Sky.reduce = reduceMotion; }
    addEventListener("scroll", () => { if (!flight.raf) flight.raf = requestAnimationFrame(() => { flight.raf = 0; onScroll(); }); }, { passive: true });
    if (window.FX) FX.init($("#fx"));
    initPointerFx(); initTerms(); initKeys();
    let lenis = null;
    if (!reduceMotion && window.Lenis) { lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1 }); window.__lenis = lenis; const raf = (time) => { lenis.raf(time); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
    // in-page links glide to their target instead of jumping
    document.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      const id = a.getAttribute("href").slice(1), target = id && document.getElementById(id); if (!target || id === "main") return;
      e.preventDefault(); flyTo(target); if (RENDER[id]) history.replaceState(null, "", "#" + id);
    });
    window.addEventListener("hashchange", () => { const target = document.getElementById(location.hash.slice(1)); if (target) flyTo(target); });
    for (const p of document.querySelectorAll(".panel")) p.hidden = false;
    renderAll();
    if ("ResizeObserver" in window) new ResizeObserver(() => measure()).observe($("#main"));
    const start = RENDER[location.hash.slice(1)] ? location.hash.slice(1) : "overview";
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    requestAnimationFrame(() => {
      measure(); if (start !== "overview") flyTo($("#" + start), true); else window.scrollTo(0, 0);
      onScroll(); revealBelowFold(); countUp($("#overview")); setTimeout(() => { flight.ready = true; }, 300);
    });
  });
})();
