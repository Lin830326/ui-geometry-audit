<div align="center">

<h1>ui-geometry-audit</h1>

<p><b>零依賴無頭 UI 幾何、結果可見度、宣告狀態與非 Computer-Use 對抗式功能獵殺工具（適用 AGY、Claude Code、Codex）</b></p>

<div align="center">
<details><summary><b>切換語言 / Read this in other languages</b></summary>

<a href="../../README.md">English</a> | <a href="README.zh-TW.md">繁體中文</a>

</details>
</div>

<p>
  <a href="https://github.com/Lin830326/ui-geometry-audit/releases/tag/v0.4.0"><img src="https://img.shields.io/github/v/release/Lin830326/ui-geometry-audit?label=Release&color=0969da" alt="Release v0.4.0"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node >= 24"/></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue" alt="License: Apache-2.0"/></a>
  <a href="../../LICENSE-MIT"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"/></a>
  <a href="../../package.json"><img src="https://img.shields.io/badge/Deps-0%20npm-0b7285" alt="Zero Dependencies"/></a>
  <a href="../../skills/ui-geometry-audit/scripts/mcp-server.mjs"><img src="https://img.shields.io/badge/MCP-2%20Tools%20%2B%20Harness%C2%B2%20Judge-1f2937" alt="MCP 2 Tools + Harness2 Judge"/></a>
  <a href="https://github.com/Graphify-Labs/graphify"><img src="https://img.shields.io/badge/Pairs%20with-%2Fgraphify%20%2B%20A--Lang-118d4f" alt="Pairs with /graphify and A-Lang"/></a>
</p>

<p><b>終結 AI 寫出「自測全過、真人一用就壞」的假可用系統。</b><br/>
不靠截圖、不用慢又貴的視覺 Computer Use，直接透過原生 CDP 結合 <b>15 項靜態幾何、下拉選單裁切、結果可見度與接線不變量</b>（每筆違規皆附最小 CSS/DOM <code>fixHint</code>）＋ <b>8 項對抗式主動功能預言機</b>（真實硬體點擊、無快取重整持久化驗證、10ms 雙擊競態、主動注入 HTTP 500 故障測試與 <code>int64</code> 精度檢查）、<b>零視覺 Token 的 Harness² UI 裁判模式</b>（<code>--harness2-judge</code>）與內建 stdio MCP Server。</p>

<p>
  <img src="../assets/ui-geometry-audit-demo.gif" alt="ui-geometry-audit v0.4.0 實錄對比：0 視覺 Token 抓出下拉裁切、空轉按鈕、連點競態與 HTTP 500 假儲存成功，並透過 fixHint 一輪修復全綠" width="880" />
</p>
<p><sub>真實 Chromium CDP 實測 AI 生成後台：一口氣抓出 4 類隱形缺陷（<code>score: 0.2222</code>、<code>0 vision tokens</code>），輸出確定性 CSS/DOM <code>fixHint</code> 後一輪修至全綠（<code>score: 1.00</code>）。</sub></p>

</div>

---

**把這段指令直接貼給你的 Coding Agent**（Claude Code、Cursor、Codex、Antigravity、Gemini CLI）：

> 執行 `npx github:Lin830326/ui-geometry-audit --url http://127.0.0.1:3000 --routes "/,/dashboard" --strict --json`（Node >= 24、0 npm 依賴），依每筆 `fixHint` 修復後重跑至全綠；或將 `skills/ui-geometry-audit/scripts/mcp-server.mjs` 掛載為 stdio MCP Server。

AI 寫完程式最常只測試自己剛走通的 Happy Path，導致一堆看程式碼沒事、實操卻處處壞掉的系統。將 `ui-geometry-audit` 指向本機開發或測試環境，它會直接用真瀏覽器（無頭 Chrome / Edge）走完整套幾何、結果可見度與對抗式互動驗收：

- **零外部 npm 依賴、免裝 `node_modules`、全本機運作**：直接使用 **Node >= 24** 內建 `WebSocket` 與 `fetch` 驅動電腦裡的 Chrome 或 Edge；不用裝 Playwright / Puppeteer，也不外傳任何頁面資料。
- **預設全套開到底 ＋ 內建開發庫安全護欄**：預設執行即涵蓋「15 項多解析度／暗亮模式幾何、下拉選單裁切與結果可見度檢查 ＋ 真實點擊因果 ＋ 重整持久化 ＋ 雙擊競態 ＋ HTTP 500 故障注入」，同時**預設自動跳過「刪除／清空／登出／付款」等高風險按鈕**，不誤傷本機開發資料庫（傳 `--allow-destructive` 才全點；只想秒測 CSS 排版時可加 `--static-only`）。
- **專抓靜態掃描漏掉的假可用陷阱**：就算按鈕真的有綁 `onClick`，探針仍會真實點擊並檢查——空轉按鈕、靜默吞掉 4xx/5xx、忘記寫 `if (!res.ok)` 在注入 HTTP 500 後照樣彈出「儲存成功」、只改前端 state 重整就蒸發的假儲存、未加鎖連點重複下單、64-bit Snowflake ID 尾數失真，以及點開 Modal／分頁後才爆掉的排版溢出與空殼按鈕。
- **支援宣告式畫面狀態（`--states`）與結果落地檢查**：可用 JSON 劇本重播 `click`、`fill`、`press`、`waitFor`、`expectVisible`、`expectHidden`，驗證對話方塊／抽屜裡產生的結果真的落在畫面上，沒被空狀態卡片或 `inert` 浮層蓋住。
- **無縫連動 `alang` 與 `/graphify`（選配）**：若專案裡有 `specs/*.alang`（或 `.alir`）且本機裝有 `alang`，會自動載入驗證 128-bit 定點計價尾差與商業規則防繞過，並支援 `--sign-token` 在完整測試全綠後簽發 Ed25519 `verifier` 放行憑證。

| 驗證方案 | 依賴與視覺成本 | 抓出 `inert` / 透明浮層遮擋？ | 主動注入 HTTP 500 與 `<10ms` 連點競態？ | 重整持久化與形式規則 |
| :--- | :--- | :---: | :---: | :---: |
| **視覺模型 / 截圖迴圈** | 每步消耗大量視覺 Token | 常漏判透明/`inert` 蓋板 | 否 | 否 |
| **Playwright / 傳統手寫腳本** | 需裝大量 `npm` 與專屬瀏覽器 | 僅測手寫有涵蓋的情境 | 須每條路由手刻 Mock | 須手動補寫 |
| **`ui-geometry-audit v0.4.0`** | **0 npm 依賴**（Node >= 24 + 本機 Chrome/Edge） | **是**（5 點遮蔽＋`floating_layer_not_clipped`＋`fixHint`） | **是**（預設全開＋破壞性按鈕自動跳過） | **是**（無快取重整＋`--harness2-judge`＋MCP＋選配 `alang` Z3） |

> [!NOTE]
> **非視覺驗證鐵三角：** 用 [`/graphify`](https://github.com/Graphify-Labs/graphify) (`--directed`) 查**靜態接線電路圖**，用 `specs/*.alang` 鎖定**業務數學真理與不可自簽閘門**，再用 `ui-geometry-audit --strict` 做**真實無頭瀏覽器排版、結果可見度與對抗式互動實測**。*(本工具為獨立社群專案，與 Graphify Labs 無官方從屬關係。)*

---

## 30 秒快速上手

需求環境：**Node >= 24** 與本機已安裝的 **Google Chrome** 或 **Microsoft Edge**。

### 安裝為 Skill 或 Plugin

```bash
# Claude Code / OpenAI Codex（透過 Skills CLI）
npx skills add Lin830326/ui-geometry-audit
```

或直接從 Git 手動安裝：

```bash
git clone https://github.com/Lin830326/ui-geometry-audit.git
```

- **Antigravity (AGY) Plugin**：將 repo clone 到 `~/.gemini/config/plugins/ui-geometry-audit`（或將 `skills/ui-geometry-audit` 複製到 `~/.gemini/config/skills/ui-geometry-audit`）。
- **Claude Code**：可依 `.claude-plugin/plugin.json` 安裝為 plugin，或將 `skills/ui-geometry-audit` 放入 `~/.claude/skills/ui-geometry-audit`。
- **OpenAI Codex**：將 `skills/ui-geometry-audit` 放入 `~/.codex/skills/ui-geometry-audit`。

### 直接執行檢查

先啟動你的本機前端／全端服務（例如 `http://127.0.0.1:3000`），接著執行：

```bash
# 免安裝 npx 一行直跑（全套 23 項幾何／下拉裁切／對抗式功能測試，安全護欄預設開啟）
npx github:Lin830326/ui-geometry-audit --url http://127.0.0.1:3000 --routes "/,/dashboard,/settings" --strict

# 零視覺 Token 的 Harness² UI 裁判模式（輸出嚴格布林 passed + [0,1] score + fixHint）
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard" \
  --strict --harness2-judge

# 只跑秒級 CSS 排版、下拉裁切、結果可見度與接線靜態檢查（跳過主動點擊與故障注入）
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/settings" \
  --static-only --strict

# 啟動內建零依賴 stdio MCP Server（提供 ui_audit_run 與 ui_audit_judge_harness2 工具）
npm run mcp
```

**同一套零依賴腳本、三大 AI 開發助手、全平台通用。** 支援 Antigravity、Claude Code 與 OpenAI Codex，於 Windows、macOS 與 Linux 皆可執行。

---

## 自動檢查項目（23 項確定性不變量）

### 一、15 項靜態幾何、下拉裁切、暗亮主題、結果可見度與接線檢查

| 規則名稱 | 層級 | 捕捉的問題 |
|---|---|---|
| **`no_horizontal_overflow`** | `error` | 桌機與 `390x844` 手機版出現水平捲軸溢出（`scrollWidth > innerWidth + 1`） |
| **`header_no_collision`** | `error` | `<header>` 內左右子區塊重疊（例如麵包屑 `<ol>` 撞上右側工具列） |
| **`breadcrumb_readable`** | `error` | 麵包屑項目被壓縮成過窄寬度（`< 12px`）或空文字 |
| **`no_control_wrap`** | `error` | `<select>` 下拉選單換行爆高（`height > 44px`） |
| **`dark_date_input_scheme`** | `error` | 暗色模式下原生 `input[type="date"]` 缺少 `color-scheme: dark` 導致日期圖示隱形 |
| **`sparse_bar_not_oversized`** | `error` | Recharts 稀疏資料單一根長條超過圖表寬度 `45%` |
| **`no_broken_images`** | `error` | 可見 `<img>` 破圖（`naturalWidth === 0`） |
| **`no_raw_i18n_keys`** | `error` | 未翻譯的多段式 i18n key 外洩顯示在畫面上 |
| **`zero_runtime_errors`** | `error` | 載入期間發生 `console.error`、未捕獲 JS 例外或非預期 HTTP `>= 400` |
| **`disabled_button_hint`** | `warning` *(加 `--strict` 升為 error)* | `<main>` 內停用按鈕（分頁鈕除外）未提供 `title` / `aria-label` / `aria-describedby` 說明原因 |
| **`button_not_occluded`** | `error` | 可見啟用控制項中心點 `(cx, cy)` 被遮罩、固定標題列或其他元素擋住（`elementFromPoint` 實測） |
| **`no_dead_controls`** | `error` | 可見啟用 `<button>` / `<a>` 缺乏有效 `href`、表單提交、ARIA 互動屬性、React `__reactProps$` 或 CDP DOM 事件監聽器 |
| **`no_empty_with_content`** | `error` | 空白提示（例如「還沒有設備」）可見，同一個父層卻已經有內容元素 |
| **`content_not_covered`** | `error` | 內容元素的 5 個取樣點有 2 個以上被不透明浮層蓋住（連 `pointer-events: none` 與 `inert` 浮層也能抓出） |
| **`floating_layer_not_clipped`** | `error` | 展開的下拉選單、`[role="menu"]`、`[role="listbox"]` 或 `[popover]:popover-open` 遭父層 `overflow: hidden/clip` 裁切或被固定 Header 蓋住（直接回傳精確父層／`z-index` 與 CSS 修復建議 `fixHint`） |

### 二、8 項非 Computer-Use 主動對抗式功能與領域預言機 *(路由模式下預設開啟)*

| 預言機規則 | 層級 | 捕捉的真實故障 |
|---|---|---|
| **`dead_interaction_noop`** | `error` | 有綁監聽器但真實點擊完全零反應（空殼函式、過期閉包提早 `return`） |
| **`silent_error_swallow`** | `error` | API 失敗（`HTTP >= 400`、斷線或錯誤 JSON）卻被靜默吞掉，畫面零錯誤提示 |
| **`false_success_on_error`** | `error` | 後端失敗（包含對原本走通 200 的 API **主動注入 HTTP 500 故障**！）畫面卻仍彈出「儲存成功」（抓漏寫 `if (!res.ok)` 與假樂觀更新） |
| **`ephemeral_state_evaporation`** | `error` | 寫入型動作看似新增成功，執行 `Page.reload({ ignoreCache: true })` 無快取重整後資料蒸發（只改前端記憶體 state 沒落盤） |
| **`double_submit_race`** | `error` | `<10ms` 快速連點兩下送出多筆併發 `POST/PUT/PATCH/DELETE`，卻未禁用按鈕也未帶共享 `Idempotency-Key` |
| **`functional_runtime_crash`** | `error` | 互動點擊或執行 `history.back()` 後拋出未捕獲例外、未處理 Promise rejection 或白屏崩潰 |
| **`dynamic_geometry_regression`** | `error` | 點開 Modal／分頁或輸入超長邊界字串後，動態違反第 1～15 項任一規則 |
| **`int64_precision_drift` 與 `alang_domain_*`** | `error` | 偵測原始 JSON 超過 `Number.MAX_SAFE_INTEGER` 的 64-bit ID 遭 `JSON.parse` 尾數失真，以及搭配 `alang` 抓出 128-bit 計價尾差與商業規則遭後端放行 |

---

## CLI 參數總覽

### 執行模式與安全護欄
- *(預設)*：全套靜態幾何／結果可見度矩陣 ＋ 主動對抗式功能驗證。
- `--static-only`：僅跑快速 15 項靜態幾何、下拉裁切、結果可見度、遮擋與接線檢查。
- `--no-adversarial`：跑靜態檢查 ＋ 主動點擊與重整持久化，略過雙擊競態、HTTP 500 故障注入與邊界輸入。
- `--max-steps <n>`：單一路由最多執行的互動次數（預設 `20`）。
- **破壞性按鈕安全護欄 *(預設開啟)***：自動跳過含「刪除／清空／登出／付款」字樣的按鈕點擊（仍被動檢查其幾何與接線）。
  - `--allow-destructive`：解除護欄，連同破壞性按鈕一併真實點擊（適合可重置測試庫）。
  - `--deny-labels <csv>`：額外自訂不主動點擊的按鈕／連結文字清單（逗號分隔）。

### 目標、宣告畫面狀態與結果可見度
- `--url <origin>`：受測本機或測試環境網址（必填）。
- `--routes <csv>`：以逗號分隔的待測路由清單（預設 `/`；若只傳 `--states` 則預設不掃描 `/`）。
- `--states <file.json>`：宣告畫面狀態（重播 `click`、`fill`、`press`、`waitFor`、`expectVisible`、`expectHidden` 步驟後再做完整檢查，範例見 [examples/](../../skills/ui-geometry-audit/examples)）。
- `--step-timeout <ms>`：`--states` 單一步驟逾時毫秒數（預設 `5000`）。
- `--content <csv>`、`--empty <csv>`、`--overlay-allow <csv>`：調整規則 13 與 14 的內容／空白狀態／合法浮層 selector。
- `--viewports <csv>`、`--themes <csv|auto>`、`--all-combinations`、`--login-path`、`--email`、`--password`、`--ignore-http <csv>`、`--wait-ms <ms>`、`--strict`、`--json`（每筆違規附 `fixHint`）、`--harness2-judge` / `--judge-out <path>`（輸出零視覺 Token 的 `harness2.ui_judge.v1` 裁判 JSON，相容 `google-research/harness2` 外部驗收腳本；本工具為獨立社群專案，與 Google Research 無官方隸屬關係）、`npm run mcp`（啟動零依賴 stdio MCP Server）、`UI_AUDIT_CHROME_BIN`。

### 選配 A-Lang Ω 連動與 Verifier 簽章
- *(自動偵測)*：本機裝有 `alang` 時自動掃描 `<project-dir>/specs/*.{alang,alir,albc}`。
- `--project-dir <dir>`、`--alang-spec <path>`、`--alang-unit <name>`、`--no-alang`。
- `--sign-token` / `--token-out <path>`：完整功能驗證通過（`ok: true`）時，呼叫 `alang a2a sign-token` 簽發 Ed25519 `verifier` 放行憑證（嚴禁與 `--static-only` 混用）。支援 `--verifier-key <檔案或私鑰hex>`（或 `UGA_VERIFIER_KEY`）、`--gates <csv>`、`--fencing <n>`。

---

## 內建實機自動化自測

使用 Node 24 內建 `node:test` 跑完所有單元測試與真實無頭瀏覽器端對端測試：

```bash
npm test
```

---

## 生態連動（Ecosystem）

本工具屬於由 **[State-Loop](https://github.com/Lin830326/state-loop)** 領銜的 **A-Lang Ω** 確定性 AI 工程工具鏈：

- **[State-Loop](https://github.com/Lin830326/state-loop)** — 旗艦零依賴 Node.js >= 24 `State over Action` + `Dual-Loop` 治理核心（`0.0% ASR`、`0-token` 結晶記憶、1 秒 SQLite 回滾）。
- **[A-Lang Ω](https://github.com/Lin830326/alang)** — 形式化 Z3 規則語言（`.alang`），供 `--alang-spec` 與 `--sign-token` 驗證商業邏輯並簽發不可自簽放行憑證。
- **[Phycord](https://github.com/Lin830326/phycord)** — 零信任 Go MCP 護欄，以 Ed25519 人類簽章閘門守護高風險發布與維運流程。

---

## 語言版本 / Translations

- [English (README.md)](../../README.md)
- [繁體中文 (docs/translations/README.zh-TW.md)](README.zh-TW.md)

---

## 授權條款 / License

採 **[Apache License, Version 2.0](../../LICENSE)** 與 **[MIT License](../../LICENSE-MIT)** 雙重授權，可自由擇一使用。詳見 [NOTICE](../../NOTICE)。
