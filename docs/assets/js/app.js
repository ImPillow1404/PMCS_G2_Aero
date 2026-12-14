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
    const nx = TABS[i + 1];
    return el("div", { class: "climb" }, el("a", { href: "#" + nx.id }, el("span", { class: "arrow" }, icon("arrowup")),
      el("small", {}, t("climb.next") + " · ALT " + LAYERS[i + 1].alt + " · " + t("layer." + (i + 1))), el("strong", {}, nx.n + " " + t("tab." + nx.id))));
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
    root.append(el("div", { class: "grid g3" },
      el("div", { class: "card" }, el("h3", {}, t("ov.instructor")), el("p", {}, "駱世民 教授 · Prof. Shihmin Lo"), el("p", { class: "small muted" }, t("ov.course"))),
      ...D.team.members.map((m) => el("div", { class: "card" }, el("h3", {}, (m.zh || t("ov.tbd")) + (m.en ? " · " + m.en : "")), m.dept || m.year ? el("p", { class: "small muted" }, [m.dept, m.year].filter(Boolean).join(" · ")) : null, m.role ? el("p", {}, L(m.role)) : null))));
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
    metricSel.addEventListener("change", () => { state.metric = metricSel.value; renderDashboard(); });
    const allQ = quarterRange("2020Q1", D.lastQ);
    const ctl = el("div", { class: "controls" },
      companyChecks(renderDashboard, { prefix: "d" }),
      el("label", { class: "field", for: "sel-metric" }, el("span", {}, t("ctl.metric")), metricSel),
      selectEl(t("ctl.freq"), [["Q", t("freq.Q")], ["TTM", t("freq.TTM")], ["A", t("freq.A")]], state.freq, (v) => { state.freq = v; renderDashboard(); }, "sel-freq"),
      state.freq !== "A" ? selectEl(t("ctl.start"), allQ.map((p) => [p, p]), state.start, (v) => { state.start = v; if (qIndex(v) > qIndex(state.end)) state.end = v; renderDashboard(); }, "sel-start") : null,
      state.freq !== "A" ? selectEl(t("ctl.end"), allQ.map((p) => [p, p]), state.end, (v) => { state.end = v; if (qIndex(v) < qIndex(state.start)) state.start = v; renderDashboard(); }, "sel-end") : null);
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

    // latest comparable period
    const lastP = [...periods].reverse().find((p) => state.companies.some((tk) => rows.find((r) => r.p === p).vals[tk].v != null)) || periods[periods.length - 1];
    const lastRow = rows.find((r) => r.p === lastP);
    const barCard = el("div", { class: "card chart-card" },
      el("div", { class: "chart-head" }, el("h3", {}, t("chart.compare") + " · " + lastP)),
      el("div", { class: "chart-box" }, el("canvas", { id: "c-bar", role: "img", "aria-label": t("chart.compare") })),
      tableFor(state.companies.map((tk) => ({ tk, ...lastRow.vals[tk] })), [
        { h: t("company"), get: (r) => coName(r.tk) },
        { h: t("m." + m.id) + " (" + m.unit + ")", num: true, get: (r) => fmt(r.v, m.unit === "%" ? "%" : ""), why: (r) => r.why },
        { h: t("sources"), get: (r) => (m.src ? sourceLinks([m.src]) : null), why: () => t("gap.source_pending") }]));
    root.append(el("div", { class: "grid g2" }, lineCard, barCard));

    destroy("line"); destroy("bar");
    charts.line = new Chart($("#c-line"), { type: "line", data: { labels: periods, datasets }, options: baseOpts(m.unit) });
    charts.bar = new Chart($("#c-bar"), {
      type: "bar",
      data: { labels: state.companies.map(coName), datasets: [{ label: t("m." + m.id), data: state.companies.map((tk) => lastRow.vals[tk].v), backgroundColor: state.companies.map(color), borderRadius: 4, maxBarThickness: 56 }] },
      options: baseOpts(m.unit, { plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => (c.raw == null ? t("na") : fmt(c.raw, m.unit === "%" ? "%" : "") + " " + (m.unit === "%" ? "" : m.unit)) } } }, interaction: { mode: "nearest", intersect: true } }),
    });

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

    root.append(el("h2", {}, t("comp.sw")));
    root.append(el("div", { class: "grid g4" }, ORDER.map((tk) => { const s = (a.strengths_weaknesses || {})[tk] || { s: [], w: [] }; return el("div", { class: "card co-card", style: `--c:${color(tk)}` },
      el("h3", {}, coName(tk)), el("p", { class: "small", style: "font-weight:600;margin:0" }, t("comp.s")), ...s.s.map(claimEl), el("p", { class: "small", style: "font-weight:600;margin:8px 0 0" }, t("comp.w")), ...s.w.map(claimEl)); })));
  }

  /* ---------- 06 Strategy ---------- */
  function renderStrategy() {
    const root = $("#strategy"); root.replaceChildren();
    root.append(head("strategy"));
    const ev = (D.analysis.strategy_events || []).slice().sort((x, y) => (x.date < y.date ? 1 : -1));
    const cats = [...new Set(ev.map((e) => e.category))];
    let fCo = "all", fCat = "all";
    const list = el("ol", { class: "timeline" });
    const draw = () => {
      list.replaceChildren(...ev.filter((e) => (fCo === "all" || e.company === fCo) && (fCat === "all" || e.category === fCat)).map((e) => el("li", { style: `--c:${color(e.company)}` },
        el("div", { class: "when" }, e.date + " · " + coName(e.company) + " · ", el("span", { class: "status" }, t("status." + e.status)), " · " + t("scat." + e.category)),
        el("p", { style: "margin:4px 0" }, L(e)), e.impact ? el("p", { class: "small muted", style: "margin:0" }, tagEl("ai_inference"), " ", L(e.impact)) : null,
        el("div", { class: "srcs small" }, tagEl(e.tag || "document_fact"), " ", sourceLinks(e.sources)))));
    };
    root.append(el("div", { class: "controls" },
      selectEl(t("company"), [["all", t("all")], ...ORDER.map((tk) => [tk, coName(tk)])], "all", (v) => { fCo = v; draw(); }, "st-co"),
      selectEl(t("st.category"), [["all", t("all")], ...cats.map((c) => [c, t("scat." + c)])], "all", (v) => { fCat = v; draw(); }, "st-cat")));
    draw();
    root.append(el("div", { class: "grid g2" }, el("div", { class: "card" }, list),
      el("div", { class: "card" }, el("h3", {}, t("st.matrix")), tableFor((D.analysis.strategy_matrix || []), [
        { h: t("st.dimension"), get: (r) => L(r.name) }, ...ORDER.map((tk) => ({ h: coName(tk), get: (r) => L(r[tk]) }))]), el("p", { class: "chart-note" }, tagEl("ai_inference"), " ", t("st.matrix.note")))));
  }

  /* ---------- 07 Jobs + checklist ---------- */
  function renderJobs() {
    const root = $("#jobs"); root.replaceChildren();
    root.append(head("jobs"));
    root.append(el("div", { class: "warn", style: "margin-bottom:16px" }, t("jobs.rule")));
    const jobs = D.jobs.records || [];
    const f = state.jobFilters;
    const fam = ["PM", "PjM", "Specialist", "Engineer", "Adjacent"];
    const ctl = el("div", { class: "controls" },
      selectEl(t("jobs.employer"), [["", t("all")], ...ORDER.map((tk) => [tk, coName(tk)])], f.employer || "", (v) => { f.employer = v; renderJobs(); }, "jf-emp"),
      selectEl(t("jobs.family"), [["", t("all")], ...fam.map((x) => [x, x])], f.family || "", (v) => { f.family = v; renderJobs(); }, "jf-fam"),
      selectEl(t("jobs.exp"), [["", t("all")], ["0-2", "0–2"], ["0-3", "0–3"]], f.exp || "", (v) => { f.exp = v; renderJobs(); }, "jf-exp"),
      selectEl(t("jobs.status"), [["", t("all")], ["open", t("jobs.open")], ["unknown", t("jobs.unknown")]], f.status || "", (v) => { f.status = v; renderJobs(); }, "jf-st"));
    const q = el("input", { type: "search", id: "jf-q", value: f.q || "" });
    q.addEventListener("change", () => { f.q = q.value; renderJobs(); });
    ctl.append(el("label", { class: "field", for: "jf-q" }, el("span", {}, t("jobs.keyword")), q));
    root.append(ctl);
    const shown = jobs.filter((j) => (!f.employer || j.employer === f.employer) && (!f.family || j.family === f.family) && (!f.status || j.status === f.status)
      && (!f.exp || (j.exp_min != null && j.exp_min <= parseInt(f.exp.split("-")[1], 10))) && (!f.q || JSON.stringify(j).toLowerCase().includes(f.q.toLowerCase())));
    root.append(el("p", { class: "muted small" }, t("jobs.count").replace("{n}", shown.length).replace("{t}", jobs.length) + " · " + t("asof") + " " + (D.jobs.as_of || "—")));
    if (!shown.length) {
      root.append(el("div", { class: "empty" }, el("p", {}, t("jobs.empty")), el("p", { class: "small" }, t("jobs.searchlog")),
        tableFor(D.jobs.search_log || [], [{ h: t("date"), get: (r) => r.date }, { h: t("jobs.where"), get: (r) => r.where }, { h: t("jobs.query"), get: (r) => r.query }, { h: t("jobs.result"), get: (r) => L(r.result) }])));
    } else {
      root.append(el("div", { class: "card" }, tableFor(shown, [
        { h: t("jobs.title"), get: (r) => [r.title, el("div", { class: "small muted" }, L(r.summary))] },
        { h: t("jobs.employer"), get: (r) => coName(r.employer) },
        { h: t("jobs.family"), get: (r) => r.family },
        { h: t("jobs.exp"), get: (r) => r.exp_raw || null },
        { h: t("jobs.degree"), get: (r) => L(r.degree) },
        { h: t("jobs.salary"), get: (r) => L(r.salary) || t("jobs.nosalary") },
        { h: t("jobs.status"), get: (r) => t("jobs." + r.status) + " · " + r.verified },
        { h: t("sources"), get: (r) => (safeUrl(r.url) ? el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer" }, t("jobs.link")) : null) },
      ])));
    }

    // checklist
    root.append(el("h2", {}, t("cl.title")));
    const done = new Set(store.get("checklist", []));
    const items = D.checklist.groups.flatMap((g) => g.items);
    const bar = el("span"); const pct = el("strong");
    const upd = () => { const p = Math.round((items.filter((i) => done.has(i.id)).length / items.length) * 100); bar.style.width = p + "%"; pct.textContent = p + "%"; };
    const wrap = el("div", { class: "card" },
      el("div", { style: "display:flex;gap:12px;align-items:center;margin-bottom:12px" }, el("div", { class: "progress", style: "flex:1", role: "progressbar", "aria-label": t("cl.progress") }, bar), pct,
        el("button", { class: "btn", type: "button", onclick: () => { done.clear(); store.set("checklist", []); renderJobs(); } }, t("cl.reset"))),
      el("p", { class: "small muted" }, t("cl.note")));
    for (const g of D.checklist.groups) {
      wrap.append(el("div", { class: "cl-group" }, el("h3", {}, L(g.name)), g.items.map((it) => {
        const id = "cl-" + it.id;
        const cb = el("input", { type: "checkbox", id, checked: done.has(it.id) });
        cb.addEventListener("change", () => { cb.checked ? done.add(it.id) : done.delete(it.id); store.set("checklist", [...done]); upd(); });
        return el("div", { class: "cl-item" }, cb, el("label", { for: id }, L(it.label), el("div", { class: "small muted" }, t("cl.practice") + "：" + L(it.practice))), el("span", { class: "prio" }, t("prio." + it.priority)));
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
    lcc.addEventListener("change", () => { state.includeLcc = lcc.checked; renderDecision(); });
    const prx = el("input", { type: "checkbox", id: "dec-proxy", checked: state.includeProxy });
    prx.addEventListener("change", () => { state.includeProxy = prx.checked; renderDecision(); });
    root.append(el("div", { class: "controls" },
      selectEl(t("dec.scenario"), Object.keys(SCEN).map((s) => [s, t("scen." + s)]), state.scenario, (v) => { state.scenario = v; state.weights = { ...SCEN[v] }; renderDecision(); }, "dec-scen"),
      el("label", { class: "check", for: "dec-lcc" }, lcc, t("dec.lcc")),
      el("label", { class: "check", for: "dec-proxy" }, prx, t("dec.proxy"))));

    // raw values; benefit min-max, cost inverted; ties -> 50
    const valFor = (tk, mid) => { const m = metric(mid); return m.native === "A" ? value(tk, m, "A", yr).v : value(tk, m, "TTM", q).v; };
    const dimScores = {}; const used = {};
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

    const sliders = el("div", { class: "weights" });
    for (const d of Object.keys(DIMS)) {
      const r = el("input", { type: "range", min: 0, max: 50, step: 5, value: W[d], id: "w-" + d, "aria-label": t("dim." + d) });
      const out = el("output", { for: "w-" + d, class: "mono" }, W[d] + "%");
      r.addEventListener("input", () => { out.textContent = r.value + "%"; });
      r.addEventListener("change", () => { W[d] = +r.value; state.scenario = "custom"; renderDecision(); });
      sliders.append(el("div", { class: "weight-row" }, el("label", { for: "w-" + d }, t("dim." + d), used[d] && used[d].length ? null : el("div", { class: "small muted" }, t("dec.excluded"))), r, out));
    }
    const sumOk = total === 100;
    const left = el("div", { class: "card" }, el("h3", {}, t("dec.weights")), sliders,
      el("p", { class: "small " + (sumOk ? "muted" : "") }, t("dec.sum") + " " + total + "%" + (sumOk ? "" : " — " + t("dec.sum.warn"))),
      el("p", { class: "small muted" }, t("dec.coverage") + " " + Math.round(coverage * 100) + "%（" + t("dec.threshold") + "）"),
      el("p", { class: "small muted" }, t("dec.fleet.note")));

    const scores = universe.map((tk) => ({ tk, s: covered ? Object.keys(dimScores).reduce((a, d) => a + dimScores[d][tk] * W[d], 0) / covered : null }));
    const right = el("div", { class: "card" }, el("h3", {}, t("dec.result")));
    if (!showRank) right.append(el("div", { class: "warn" }, t("dec.suppressed")));
    right.append(tableFor(showRank ? scores.slice().sort((a, b) => b.s - a.s) : scores, [
      { h: t("company"), get: (r) => [el("span", { class: "dot", style: `background:${color(r.tk)}` }), " ", coName(r.tk)] },
      ...Object.keys(dimScores).map((d) => ({ h: t("dim." + d), num: true, get: (r) => fmt(dimScores[d][r.tk], "", 0) })),
      { h: t("dec.score"), get: (r) => (showRank && r.s != null ? el("div", { class: "bar-cell" }, el("span", { class: "bar", style: `width:${Math.max(2, r.s)}px;--c:${color(r.tk)}` }), el("strong", {}, fmt(r.s, "", 1))) : null), why: () => t("dec.suppressed.short") },
    ]));
    right.append(el("p", { class: "chart-note" }, t("dec.method")));
    right.append(el("h3", { style: "margin-top:16px" }, t("dec.inputs")));
    right.append(tableFor(Object.entries(used).flatMap(([d, ms]) => ms.map((mid) => ({ d, mid }))), [
      { h: t("dim"), get: (r) => t("dim." + r.d) }, { h: t("ctl.metric"), get: (r) => t("m." + r.mid) + (metric(r.mid).native === "A" ? " (" + yr + ")" : " (TTM " + q + ")") },
      ...universe.map((tk) => ({ h: coName(tk), num: true, get: (r) => fmt(valFor(tk, r.mid), metric(r.mid).unit === "%" ? "%" : "") }))]));
    root.append(el("div", { class: "grid g2" }, left, right));
    root.append(el("p", { class: "warn", style: "margin-top:16px" }, t("dec.disclaimer")));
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
    const links = scale.querySelectorAll("a"), cur = layerIdx(state.tab), mid = (i) => links[i].offsetTop + links[i].offsetHeight / 2;
    if (!links[cur]) return null;
    const next = links[cur + 1] ? mid(cur + 1) : mid(cur), f = window.Sky ? Math.min(1, Sky.drift / 0.8) * 0.8 : 0;
    return mid(cur) + (next - mid(cur)) * f;
  }
  function railTick() {
    const scale = $("#rail .scale"), mk = $("#rail .marker"), lit = $("#rail .flown");
    const tgt = railTarget();
    if (scale && mk && tgt != null) {
      railFx.y = railFx.y == null || reduceMotion ? tgt : railFx.y + (tgt - railFx.y) * 0.14;
      mk.style.transform = `translate3d(0, ${railFx.y.toFixed(2)}px, 0)`; lit.style.height = railFx.y.toFixed(1) + "px";
      const ro = $("#rail .readout .pct"); if (ro) ro.textContent = String(Math.round((window.Sky ? Math.min(1, Sky.drift / 0.8) : 0) * 100)).padStart(2, "0") + "%";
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
        el("p", {}, el("strong", {}, t("foot.group")), "：G2 · ", el("strong", {}, t("foot.instructor")), "：駱世民 Prof. Shihmin Lo"),
        el("p", { class: "small" }, t("foot.data") + " " + D.metrics.generated + " · " + t("foot.copyright"))),
      el("div", {}, el("p", {}, el("a", { href: "#overview" }, t("foot.home"))), el("p", {}, el("a", { href: "#methodology" }, t("tab.methodology"))), el("p", {}, el("a", { href: "https://novoicefire.github.io/1151_TP_rundown/pmcs-emi/", target: "_blank", rel: "noopener noreferrer" }, t("foot.spec")))));
  }
  const RENDER = { overview: renderOverview, dashboard: renderDashboard, macro: renderMacro, "business-model": renderBMC, competition: renderCompetition, strategy: renderStrategy, jobs: renderJobs, decision: renderDecision, methodology: renderMethod };
  const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function renderTab(tab) { RENDER[tab](); $("#" + tab).append(climb(tab)); buildToc(tab); }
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
    gsap.from(root.querySelectorAll(":scope > .grid, :scope > .card, :scope > .controls, :scope > .pestel"), { y: 26, opacity: 0, duration: .7, ease: "power2.out", stagger: .06, delay: .3, clearProps: "transform,opacity" });
    const ghost = root.querySelector(".ghost"); if (ghost) gsap.from(ghost, { xPercent: -6, opacity: 0, duration: 1.4, ease: "power2.out" });
  }
  // Seamless descent: scrolling down a layer drifts the sky most of the way toward the next layer, so changing
  // tab continues the same motion. On the last layer the runway rises into view as the reader reaches the end.
  function syncSkyScroll() {
    if (!window.Sky) return;
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight), p = Math.min(1, Math.max(0, scrollY / max));
    const last = layerIdx(state.tab) === TABS.length - 1;
    const land = last ? Math.min(1, Math.max(0, (scrollY - (max - innerHeight * 0.7)) / (innerHeight * 0.7))) : 0;
    Sky.scroll(last ? 0 : p * 0.8, last ? 1 - (max < innerHeight * 0.7 ? 1 : land) : 1);
  }
  // Descent gate: at the bottom of a layer, further scrolling fills a bar; when it fills, the next layer opens.
  const gate = { acc: 0, last: 0, busy: false, armed: false, input: 0 };
  function atBottom() { return document.documentElement.scrollHeight - innerHeight - scrollY < 4; }
  function initGate() {
    const box = el("div", { class: "gate", id: "gate", "aria-hidden": "true" }, el("span", { class: "gate-txt" }), el("span", { class: "gate-bar" }, el("i")));
    document.body.append(box);
    const push = (amt) => {
      // arms only once input has paused at the bottom, so one continuous (or momentum) scroll never skips a layer
      gate.input = performance.now();
      const i = layerIdx(state.tab); if (gate.busy || i >= TABS.length - 1 || !atBottom() || !gate.armed) return;
      gate.acc = Math.min(1, gate.acc + amt); gate.last = performance.now();
      if (gate.acc >= 1) { gate.busy = true; box.classList.add("go"); setTimeout(() => { location.hash = "#" + TABS[i + 1].id; gate.acc = 0; setTimeout(() => { gate.busy = false; box.classList.remove("go"); }, 1400); }, 180); }
    };
    addEventListener("wheel", (e) => { if (e.deltaY > 0) push(Math.min(e.deltaY, 100) / 600); else { gate.input = performance.now(); gate.acc = 0; } }, { passive: true });
    let ty = null;
    addEventListener("touchstart", (e) => { ty = e.touches[0].clientY; }, { passive: true });
    addEventListener("touchmove", (e) => { if (ty == null) return; const dy = ty - e.touches[0].clientY; ty = e.touches[0].clientY; if (dy > 0) push(dy / 380); }, { passive: true });
    addEventListener("keydown", (e) => { if (["ArrowDown", "PageDown", " ", "End"].includes(e.key) && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) push(0.34); });
    const tick = () => {
      const i = layerIdx(state.tab), bottom = atBottom(), show = bottom && i < TABS.length - 1 && !reduceMotion;
      if (!bottom || gate.busy) gate.armed = false;
      else if (!gate.armed && performance.now() - gate.input > 240) gate.armed = true;
      if (performance.now() - gate.last > 260) gate.acc = Math.max(0, gate.acc - 0.02);
      box.classList.toggle("on", show);
      if (show) { box.querySelector(".gate-txt").textContent = t("gate.hint").replace("{n}", TABS[i + 1].n + " " + t("tab." + TABS[i + 1].id)); box.querySelector(".gate-bar i").style.transform = `scaleX(${gate.acc.toFixed(3)})`; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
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
  let revealIO = null;
  function revealBelowFold(tab) {
    if (reduceMotion || !window.gsap || !("IntersectionObserver" in window)) return;
    if (revealIO) revealIO.disconnect();
    revealIO = new IntersectionObserver((ents) => {
      ents.filter((e) => e.isIntersecting).forEach((e, i) => { revealIO.unobserve(e.target); gsap.to(e.target, { opacity: 1, y: 0, duration: 0.8, ease: "power3.out", delay: i * 0.06, clearProps: "transform,opacity" }); });
    }, { rootMargin: "0px 0px -8% 0px" });
    $("#" + tab).querySelectorAll(":scope > h2, :scope > .grid > *, :scope > .card, :scope > .pestel > *, :scope > .chart-card, :scope > .climb").forEach((n) => {
      if (n.getBoundingClientRect().top > innerHeight * 0.92) { gsap.set(n, { opacity: 0, y: 34 }); revealIO.observe(n); }
    });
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
  function show(tab) {
    if (!RENDER[tab]) tab = "overview";
    const changed = tab !== state.tab || !document.body.dataset.layer;
    state.tab = tab; stopSpeak();
    for (const p of document.querySelectorAll(".panel")) p.hidden = p.id !== tab;
    $("#" + tab).style.setProperty("--tabn", JSON.stringify(TABS[layerIdx(tab)].n));
    if (window.Chart) Chart.defaults.font.size = Math.round(parseFloat(getComputedStyle(document.documentElement).fontSize) * .78);
    renderChrome();
    renderTab(tab);
    if (window.Sky) Sky.go(skyLayer(tab), isDark());
    if (changed) { choreograph(tab); requestAnimationFrame(() => revealBelowFold(tab)); if (tab === "overview") countUp($("#overview")); }
  }
  function rerender() { renderChrome(); renderTab(state.tab); }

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
      if (window.Sky) Sky.go(skyLayer(state.tab), next === "dark");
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
    if (window.Sky) { Sky.layer = skyLayer(RENDER[location.hash.slice(1)] ? location.hash.slice(1) : "overview"); Sky.night = isDark() ? 1 : 0; Sky.reduce = reduceMotion; addEventListener("scroll", syncSkyScroll, { passive: true }); }
    if (window.FX) FX.init($("#fx"));
    initGate(); initPointerFx();
    let lenis = null;
    if (!reduceMotion && window.Lenis) { lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1 }); window.__lenis = lenis; const raf = (time) => { lenis.raf(time); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
    window.addEventListener("hashchange", () => {
      const id = location.hash.slice(1);
      if (!RENDER[id]) { const target = document.getElementById(id); if (target) { lenis ? lenis.scrollTo(target, { offset: -90 }) : window.scrollTo({ top: target.getBoundingClientRect().top + scrollY - 90 }); } return; }
      show(id); $("#main").focus({ preventScroll: true });
      lenis ? lenis.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0);
    });
    show(RENDER[location.hash.slice(1)] ? location.hash.slice(1) : "overview");
    requestAnimationFrame(() => window.scrollTo(0, 0));
  });
})();
