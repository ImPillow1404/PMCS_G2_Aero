"""Step 5: parse CAA tables -> docs/data/operations.json (native frequencies, no fake values).

ROC year + 1911 = Gregorian year. Airline-level CAA data are standalone airline operations,
unlike consolidated financial statements; scope differences are flagged, not hidden.
"""
import json, os, re
from datetime import date
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw", "caa")
OUT = os.path.join(ROOT, "docs", "data")
MANIFEST = json.load(open(os.path.join(RAW, "manifest.json"), encoding="utf-8"))
NAMES = {  # CAA short / long names -> ticker
    "2646": ["星宇", "星宇航空"], "2618": ["長榮", "長榮航空"],
    "2610": ["中華", "中華航空", "華航"], "6757": ["台灣虎航"],
}


def which(cell):
    c = re.sub(r"\s+", "", str(cell))
    c = re.sub(r"(股份有限公司|公司|\(\w+\)\*?)$", "", c)
    for t, ns in NAMES.items():
        if c in ns:
            return t
    return None


def num(v):
    try:
        f = float(v)
        return None if f != f else f
    except (TypeError, ValueError):
        return None


def src(article, label):
    for m in MANIFEST:
        if m["article"] == article and m["label"] == label and m["ok"]:
            return {"url": m["url"], "page": m["page"], "retrieved": m["retrieved"]}
    return None


def files(article):
    return [m for m in MANIFEST if m["article"] == article and m["ok"]]


def monthly_traffic():
    """1738: per-airline monthly flights, passengers, RPK, ASK, load factor, cargo tonnes."""
    rows = []
    for m in files("1738"):
        x = pd.ExcelFile(os.path.join(ROOT, m["file"]), engine="xlrd")
        for sh in x.sheet_names:
            if not re.fullmatch(r"\d{5}", sh):
                continue
            y, mo = int(sh[:3]) + 1911, int(sh[3:])
            d = pd.read_excel(x, sh, header=None)
            start = next(i for i, r in d.iterrows() if str(r[0]).strip() == "本月")
            end = next(i for i, r in d.iterrows() if i > start and str(r[0]).strip().startswith("1-"))
            for i in range(start + 1, end):
                t = which(d.iat[i, 0])
                if not t:
                    continue
                v = [num(d.iat[i, j]) for j in range(1, 11)]
                rows.append({"company": t, "month": f"{y}-{mo:02d}", "flights": v[0], "passengers": v[2],
                             "rpk": v[3], "ask": v[4], "load_factor": None if not v[4] else round(v[3] / v[4] * 100, 2),
                             "load_factor_reported": None if v[5] is None else round(v[5], 2),
                             "cargo_tonnes": v[6], "ftk": v[7], "aftk": v[8], "source": m["label"]})
    rows.sort(key=lambda r: (r["company"], r["month"]))
    return rows


def quarterly_from_monthly(monthly):
    q = {}
    for r in monthly:
        y, mo = int(r["month"][:4]), int(r["month"][5:])
        key = (r["company"], f"{y}Q{(mo - 1) // 3 + 1}")
        q.setdefault(key, []).append(r)
    out = []
    for (t, p), rs in sorted(q.items()):
        if len(rs) != 3:
            continue  # incomplete quarter: no fake value
        s = lambda k: None if any(r[k] is None for r in rs) else sum(r[k] for r in rs)
        rpk, ask = s("rpk"), s("ask")
        out.append({"company": t, "period": p, "flights": s("flights"), "passengers": s("passengers"),
                    "rpk": rpk, "ask": ask, "load_factor": None if not ask else round(rpk / ask * 100, 2),
                    "cargo_tonnes": s("cargo_tonnes")})
    return out


def market_share():
    """1742: share of all international + cross-strait passengers at Taiwan airports (cumulative)."""
    out = []
    for m in files("1742"):
        y = int(m["label"][:3]) + 1911
        d = pd.read_excel(os.path.join(ROOT, m["file"]), header=None, engine="xlrd")
        headers = [i for i, r in d.iterrows() if any(str(c).strip() == "星宇" for c in r)]
        h = headers[-1]  # cumulative block
        period_text = " ".join(str(c) for c in d.iloc[h - 2] if str(c) != "nan") or " ".join(str(c) for c in d.iloc[h - 1] if str(c) != "nan")
        months = re.findall(r"(\d+)月", period_text)
        cols = {which(c): j for j, c in enumerate(d.iloc[h]) if which(c)}
        def find(label_regex, after):
            for i in range(after, after + 25):
                if any(re.search(label_regex, str(c)) for c in d.iloc[i]):
                    return i
        pax_row = h + 4
        share_row = find(r"出境旅客[％%]", h) or (h + 10)
        assert "合計" in [str(c).strip() for c in d.iloc[pax_row]], (m["file"], pax_row)
        assert "合計" in [str(c).strip() for c in d.iloc[share_row]], (m["file"], share_row)
        for t, j in cols.items():
            out.append({"company": t, "year": y, "months": f"1-{months[-1] if months else 12}",
                        "intl_passengers": num(d.iat[pax_row, j]), "intl_passenger_share": num(d.iat[share_row, j]),
                        "source": m["label"]})
    return out


def fleet():
    out = []
    for m in files("1733"):
        y = int(m["label"][:3]) + 1911
        d = pd.read_excel(os.path.join(ROOT, m["file"]), header=None, engine="xlrd")
        for i, r in d.iterrows():
            for j in (0, 1):
                t = which(r[j])
                if t:
                    vals = [num(v) for v in r[j + 1:j + 7]]
                    out.append({"company": t, "year_end": y, "aircraft": vals[0], "avg_age_years": None if vals[5] is None else round(vals[5], 2),
                                "under5": vals[1], "age5_10": vals[2], "age10_15": vals[3], "over15": vals[4], "source": m["label"]})
                    break
    return out


def routes():
    out = []
    for m in files("1748"):
        y = int(m["label"][:3]) + 1911
        d = pd.read_excel(os.path.join(ROOT, m["file"]), header=None, engine="xlrd")
        for i, r in d.iterrows():
            t = which(re.sub(r"\(.*\)", "", str(r[1])))
            if t:
                vals = [num(v) for v in r[2:] if num(v) is not None]
                out.append({"company": t, "year": y, "routes_total": vals[0], "routes_passenger": vals[1], "routes_cargo": vals[2], "source": m["label"]})
    return out


def otp():
    out = []
    for m in files("1750"):
        y, mo = re.match(r"(\d+)年(\d+)月", m["label"]).groups()
        x = pd.ExcelFile(os.path.join(ROOT, m["file"]))
        d = pd.read_excel(x, x.sheet_names[0], header=None)
        hdr = next(i for i, r in d.iterrows() if any(str(c).strip() == "星宇" for c in r))
        tot = next(i for i, r in d.iterrows() if str(r[0]).strip() == "合計")
        for j, c in enumerate(d.iloc[hdr]):
            t = which(c)
            if t:
                dep, late = num(d.iat[tot, j]), num(d.iat[tot, j + 1])
                out.append({"company": t, "month": f"{int(y) + 1911}-{int(mo):02d}", "departures": dep, "delayed": late,
                            "on_time_rate": None if not dep else round((1 - late / dep) * 100, 2), "source": m["label"]})
    return out


def main():
    monthly = monthly_traffic()
    data = {
        "generated": date.today().isoformat(),
        "scope_note": "CAA airline-level statistics (standalone airline, all routes incl. domestic). Not consolidated group figures.",
        "monthly_traffic": monthly,
        "quarterly_traffic": quarterly_from_monthly(monthly),
        "market_share": market_share(),
        "fleet": fleet(),
        "routes": routes(),
        "on_time": otp(),
        "sources": {
            "1738": "https://www.caa.gov.tw/article.aspx?a=1738&lang=1",
            "1742": "https://www.caa.gov.tw/article.aspx?a=1742&lang=1",
            "1733": "https://www.caa.gov.tw/article.aspx?a=1733&lang=1",
            "1748": "https://www.caa.gov.tw/article.aspx?a=1748&lang=1",
            "1750": "https://www.caa.gov.tw/article.aspx?a=1750&lang=1",
        },
    }
    json.dump(data, open(os.path.join(OUT, "operations.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for k in ["monthly_traffic", "quarterly_traffic", "market_share", "fleet", "routes", "on_time"]:
        print(k, len(data[k]))


if __name__ == "__main__":
    main()
