# Aero Intelligence｜航空產業企業分析與 PM／PjM 職涯探索

NCNU 1151 PMCS-EMI 期末專案（G2）。比較星宇航空（2646）與長榮航空（2618）、中華航空（2610）、台灣虎航（6757）的財務、營運、市場、機隊、成本與運能，並連結到 PM／PjM 職涯準備。

- 網站：https://impillow1404.github.io/PMCS_G2_Aero/
- 授課教師：駱世民 Prof. Shihmin Lo
- 資料：FinMind 財報資料集、交通部民用航空局統計（見網站「資料說明」）

**For educational purposes only. This is not investment or career advice.**

## 架構
兩階段靜態流程：本機以 `scripts/` 蒐集與計算 → 產生 `docs/data/*.json` → GitHub Pages 發布 `docs/`。網站不呼叫任何 API、不需金鑰。

AI agent 規則與更新步驟見 [AGENTS.md](AGENTS.md)。

## 視覺設計 Design

「Ascent 爬升」主題：九個分頁對應從跑道（0 m）到深空的九層大氣，背景是程式生成的 WebGL 天空（無圖片），動態使用 GSAP + Lenis，支援減少動態偏好與無 WebGL 的漸層備援。字體、圖示與函式庫的來源與授權見 [docs/assets/CREDITS.md](docs/assets/CREDITS.md)。改版前的版本保存在 `v1.0-baseline-backup` 分支。
