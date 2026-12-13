"""Step 5: deterministic metric calculation -> docs/data/metrics.json

Rules (PRD s.5): income statement rows from FinMind are standalone periods; cash-flow rows are
year-to-date and are differenced (Q2=H1-Q1, ...). Balance-sheet values are period-end stocks and
are never summed. Semiannual pre-listing filings are kept as half-year observations, not split
into fake quarters. Missing inputs give null with a reason, never 0.
"""
import json, os
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))
RAW = os.path.join(ROOT, "raw", "finmind")
OUT = os.path.join(ROOT, "docs", "data")
MN = 1e6  # TWD -> TWD millions


def load(ds, t):
    d = json.load(open(os.path.join(RAW, f"{ds}_{t}.json"), encoding="utf-8"))
    table = {}
    for r in d["data"]:
        table.setdefault(r["date"], {})[r["type"]] = r["value"]
    return table, d.get("_retrieved")


def qlabel(dt):
    y, m = int(dt[:4]), int(dt[5:7])
    return f"{y}Q{(m - 1) // 3 + 1}"


def prev_qend(dt):
    y, m = int(dt[:4]), int(dt[5:7])
    ends = {3: "03-31", 6: "06-30", 9: "09-30", 12: "12-31"}
    if m == 3:
        return None
    pm = m - 3
    return f"{y}-{ends[pm]}"


def ratio(a, b, scale=100.0):
    if a is None or b is None or b == 0:
        return None
    return round(a / b * scale, 2)


def mn(v):
    return None if v is None else round(v / MN, 1)


def parent_equity(B):
    """Equity attributable to parent; companies without subsidiaries report only total equity."""
    v = B.get("EquityAttributableToOwnersOfParent")
    if v is None and B.get("NoncontrollingInterests") in (None, 0):
        v = B.get("Equity")
    return v


def build_company(t):
    inc, r1 = load("TaiwanStockFinancialStatements", t)
    bs, _ = load("TaiwanStockBalanceSheet", t)
    cf, _ = load("TaiwanStockCashFlowsStatement", t)
    periods = []
    for dt in sorted(inc):
        p = prev_qend(dt)
        m = int(dt[5:7])
        # half-year filing: Jun/Dec period without the preceding quarter in the data
        if p and p not in inc and m in (6, 12):
            freq, label = "H", f"{dt[:4]}H{1 if m == 6 else 2}"
            prior = f"{dt[:4]}-06-30" if m == 12 else None
        else:
            freq, label, prior = "Q", qlabel(dt), p
        I, B = inc[dt], bs.get(dt, {})
        # YTD cash flow -> standalone period
        def cfv(key):
            cur = cf.get(dt, {}).get(key)
            if cur is None:
                return None
            if m == 3 or (freq == "H" and m == 6):
                return cur
            pv = cf.get(prior, {}).get(key) if prior else None
            if pv is None:
                return None
            return cur - pv
        cfo, cfi, cff = cfv("CashFlowsFromOperatingActivities"), cfv("CashProvidedByInvestingActivities"), cfv("CashFlowsProvidedFromFinancingActivities")
        capex = cfv("PropertyAndPlantAndEquipment")
        lease_pay = cfv("RentalPrincipalRepayments")
        rev, op = I.get("Revenue"), I.get("OperatingIncome")
        ni_parent = I.get("EquityAttributableToOwnersOfParent", I.get("IncomeAfterTaxes"))
        eq_end = parent_equity(B)
        begin_date = f"{int(dt[:4]) - 1}-12-31" if m == 3 else (prior or prev_qend(dt))
        eq_begin = parent_equity(bs.get(begin_date, {}))
        avg_eq = None if eq_end is None or eq_begin is None else (eq_end + eq_begin) / 2
        roe = None if avg_eq is None or avg_eq <= 0 else ratio(ni_parent, avg_eq)
        fcf = None if cfo is None or capex is None else cfo + capex  # capex is reported negative
        periods.append({
            "period": label, "freq": freq, "end": dt,
            "revenue": mn(rev), "operating_income": mn(op), "operating_margin": ratio(op, rev),
            "net_income_parent": mn(ni_parent), "eps": I.get("EPS"),
            "roe": roe, "roe_note": None if roe is not None else ("N/M: average equity not positive" if avg_eq is not None and avg_eq <= 0 else "beginning equity unavailable"),
            "equity_parent": mn(eq_end), "total_assets": mn(B.get("TotalAssets")), "total_liabilities": mn(B.get("Liabilities")),
            "debt_ratio": ratio(B.get("Liabilities"), B.get("TotalAssets")),
            "cash": mn(B.get("CashAndCashEquivalents")),
            "current_ratio": ratio(B.get("CurrentAssets"), B.get("CurrentLiabilities")),
            "right_of_use_assets": mn(B.get("RightOfUseAsset")),
            "cfo": mn(cfo), "cfi": mn(cfi), "cff": mn(cff), "capex": mn(capex), "fcf": mn(fcf),
            "lease_principal_paid": mn(lease_pay), "lease_liabilities": None,
        })
    # monthly revenue (official monthly filing) kept at native frequency, keyed by revenue month
    d = json.load(open(os.path.join(RAW, f"TaiwanStockMonthRevenue_{t}.json"), encoding="utf-8"))
    monthly = [{"month": f"{r['revenue_year']}-{r['revenue_month']:02d}", "revenue": mn(r["revenue"])} for r in d["data"]]
    return periods, monthly, r1


def annual(periods):
    """Fiscal-year totals for flows; year-end values for stocks. Only complete years."""
    keys_flow = ["revenue", "operating_income", "net_income_parent", "cfo", "cfi", "cff", "capex", "fcf", "lease_principal_paid"]
    years = {}
    for p in periods:
        years.setdefault(p["end"][:4], []).append(p)
    out = []
    for y, ps in sorted(years.items()):
        qs = [p for p in ps if p["freq"] == "Q"]
        hs = [p for p in ps if p["freq"] == "H"]
        parts = qs if len(qs) == 4 else (hs if len(hs) == 2 else None)
        if parts is None and len(hs) == 1 and hs[0]["period"].endswith("H1") and {q["period"][-2:] for q in qs} == {"Q3", "Q4"}:
            parts = hs + qs  # e.g. Tigerair 2021: H1 filing then quarterly after listing
        if parts is None:
            continue
        row = {"period": y, "freq": "A", "end": f"{y}-12-31"}
        for k in keys_flow:
            vals = [p[k] for p in parts]
            row[k] = None if any(v is None for v in vals) else round(sum(vals), 1)
        ye = [p for p in ps if p["end"].endswith("12-31")][0]
        for k in ["total_assets", "total_liabilities", "debt_ratio", "cash", "current_ratio", "right_of_use_assets", "lease_liabilities"]:
            row[k] = ye[k]
        row["operating_margin"] = ratio(row["operating_income"], row["revenue"])
        eps = [p["eps"] for p in parts]
        row["eps"] = None if any(v is None for v in eps) else round(sum(eps), 2)
        row["eps_note"] = "sum of reported period EPS; approximation if share count changed"
        row["roe"] = None
        row["roe_note"] = "annual ROE requires average equity; see quarterly"
        out.append(row)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    result = {"generated": date.today().isoformat(), "source_id": "S-FINMIND",
              "unit_note": "Amounts TWD millions; ratios %; EPS TWD/share. Consolidated statements.",
              "companies": {}}
    for c in CFG["companies"]:
        t = c["ticker"]
        periods, monthly, retrieved = build_company(t)
        result["companies"][t] = {"retrieved": retrieved, "periods": periods,
                                  "annual": annual(periods), "monthly_revenue": monthly}
    json.dump(result, open(os.path.join(OUT, "metrics.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("wrote metrics.json")


if __name__ == "__main__":
    main()
