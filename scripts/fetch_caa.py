"""Step 4: download official CAA (交通部民用航空局) statistics tables.

Tables (article id -> topic):
  1738 國籍航空公司全球航線客貨運概況 (monthly ASK/RPK/passengers/load factor/flights, per airline)
  1742 國籍航空公司國際航線客貨運市場占有率 (market share of international + cross-strait passengers)
  1733 國籍航空公司機隊機齡 (fleet size and average age, year-end)
  1748 各航空公司國際及兩岸航線定期航線數 (scheduled routes per airline)
  1750 國籍航空公司班機準點率 (monthly on-time performance, CAA adjusted definition)
Files are saved to raw/caa/<article>/<label>.<ext> with a manifest (source URL, label, date).
"""
import json, os, re, sys, urllib.parse, urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "raw", "caa")
BASE = "https://www.caa.gov.tw/"
WANT = {
    "1738": ["110年", "111年", "112年", "113年", "114年", "115年"],
    "1742": ["110年", "111年", "112年", "113年", "114年", "115年"],
    "1733": ["110年", "111年", "112年", "113年", "114年"],
    "1748": ["110年", "111年", "112年", "113年", "114年", "115年"],
    "1750": [f"114年{m}月取消與準點" for m in range(1, 13)] + [f"115年{m}月取消與準點" for m in range(1, 13)],
}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (coursework data collection)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read(), r.headers


def files_by_label(html):
    """Map each download label (e.g. '114年') to its first attachment id."""
    out = {}
    for m in re.finditer(r'FileHashValue\.aspx\?lang=1&a=\d+&fn=([^"&]+)', html):
        label = urllib.parse.unquote(m.group(1))
        nxt = re.search(r"FileAtt\.ashx\?lang=1&id=(\d+)", html[m.end():m.end() + 4000])
        if nxt and label not in out:
            out[label] = nxt.group(1)
    return out


def main():
    manifest = []
    for art, labels in WANT.items():
        page_url = f"{BASE}article.aspx?a={art}&lang=1"
        html = get(page_url)[0].decode("utf-8", "ignore")
        avail = files_by_label(html)
        os.makedirs(os.path.join(OUT, art), exist_ok=True)
        for lab in labels:
            fid = avail.get(lab)
            if not fid:
                manifest.append({"article": art, "label": lab, "ok": False, "reason": "not published on page"})
                continue
            url = f"{BASE}FileAtt.ashx?lang=1&id={fid}"
            try:
                body, headers = get(url)
                ext = ".xlsx" if body[:2] == b"PK" else ".xls"
                path = os.path.join(OUT, art, lab + ext)
                open(path, "wb").write(body)
                manifest.append({"article": art, "label": lab, "ok": True, "file": os.path.relpath(path, ROOT),
                                 "url": url, "page": page_url, "retrieved": date.today().isoformat()})
                print("ok", art, lab)
            except Exception as e:
                manifest.append({"article": art, "label": lab, "ok": False, "reason": str(e)})
                print("FAILED", art, lab, e, file=sys.stderr)
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
