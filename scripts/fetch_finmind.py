"""Step 4 (local collection): download public financial statements from FinMind.

Run: python scripts/fetch_finmind.py
Optional: put FINMIND_TOKEN=... in .env for a higher rate limit (never commit .env).
Raw API responses are saved under raw/finmind/ (private, gitignored).
"""
import json, os, sys, time, urllib.parse, urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))
OUT = os.path.join(ROOT, "raw", "finmind")
DATASETS = [
    "TaiwanStockFinancialStatements",
    "TaiwanStockBalanceSheet",
    "TaiwanStockCashFlowsStatement",
    "TaiwanStockMonthRevenue",
]
API = "https://api.finmindtrade.com/api/v4/data"


def token():
    tok = os.environ.get("FINMIND_TOKEN", "")
    env = os.path.join(ROOT, ".env")
    if not tok and os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            if line.startswith("FINMIND_TOKEN="):
                tok = line.split("=", 1)[1].strip()
    return tok


def fetch(dataset, stock_id, start):
    q = {"dataset": dataset, "data_id": stock_id, "start_date": start}
    req = urllib.request.Request(API + "?" + urllib.parse.urlencode(q))
    tok = token()
    if tok:
        req.add_header("Authorization", "Bearer " + tok)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main():
    os.makedirs(OUT, exist_ok=True)
    start = CONFIG["collection"]["financial_start_date"]
    log = []
    for c in CONFIG["companies"]:
        for ds in DATASETS:
            try:
                d = fetch(ds, c["ticker"], start)
                ok = d.get("status") == 200
                n = len(d.get("data", []))
                d["_retrieved"] = date.today().isoformat()
                json.dump(d, open(os.path.join(OUT, f"{ds}_{c['ticker']}.json"), "w", encoding="utf-8"), ensure_ascii=False)
                log.append({"ticker": c["ticker"], "dataset": ds, "ok": ok, "rows": n})
                print(c["ticker"], ds, "rows", n)
            except Exception as e:  # log and fall back to N/A; never fabricate
                log.append({"ticker": c["ticker"], "dataset": ds, "ok": False, "error": str(e)})
                print("FAILED", c["ticker"], ds, e, file=sys.stderr)
            time.sleep(1)
    json.dump({"retrieved": date.today().isoformat(), "log": log},
              open(os.path.join(OUT, "_fetch_log.json"), "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main()
