<div align="center">

<h1>ui-geometry-audit</h1>

<p><b>零依賴無頭 UI 幾何、點擊遮擋與按鈕實質接線審查工具（適用 AGY、Claude Code、Codex）</b></p>

<div align="center">
<details><summary><b>切換語言 / Read this in other languages</b></summary>

<a href="../../README.md">English</a> | <a href="README.zh-TW.md">繁體中文</a>

</details>
</div>

<p>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node >= 24"/></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue" alt="License: Apache-2.0"/></a>
  <a href="../../LICENSE-MIT"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"/></a>
  <a href="../../skills/ui-geometry-audit/SKILL.md"><img src="https://img.shields.io/badge/Deps-0%20npm-0b7285" alt="Zero Dependencies"/></a>
  <a href="https://github.com/Graphify-Labs/graphify"><img src="https://img.shields.io/badge/Pairs%20with-%2Fgraphify-118d4f" alt="Pairs with /graphify"/></a>
</p>

<p><b>讓 AI 不用看畫面截圖，也能把 UI/UX 與按鈕接線驗證到位的最後一關。</b><br/>
把實際渲染後的 DOM 幾何座標、CSS 計算樣式、<code>elementFromPoint</code> 遮擋實測與 CDP 事件監聽資訊轉成明確的 PASS/FAIL 門檻，不再交付「菜煮好了卻沒擺盤」的前端頁面。</p>

</div>

---

將 `ui-geometry-audit` 指向本機開發或正式建置的前端服務，它會直接用真瀏覽器（無頭 Chrome / Edge）巡檢桌機、手機、暗色與亮色模式——**不靠截圖、不用人工點一遍也能抓出排版與接線瑕疵**。

- **零外部 npm 依賴、全本機運作**：直接使用 **Node >= 24** 內建的 `WebSocket` 與 `fetch`，透過 CDP 驅動電腦裡既有的 Chrome 或 Edge；不需安裝 Playwright / Puppeteer，也不外傳頁面資料。
- **數學與計算樣式驗收，不靠猜測**：實測水平捲動溢出、`<header>` 元素碰撞、`<select>` 換行爆高、暗色模式下原生 `input[type="date"]` 的 `color-scheme`、稀疏資料圖表長條比例，以及未翻譯漏出的 i18n key。
- **實際點擊遮擋 ＋ 空殼按鈕掃描**：對每個可見且啟用的按鈕／連結中心點呼叫 `document.elementFromPoint(cx, cy)`，並同時檢查 React `__reactProps$` 與 CDP `DOMDebugger.getEventListeners`，真正捉出「看得到卻點不到」或「根本沒綁事件」的控制項。

> [!NOTE]
> **推薦搭配 [`/graphify`](https://github.com/Graphify-Labs/graphify) 使用：** 先用 `/graphify . --directed` 釐清「按鈕事件 &rarr; API helper &rarr; 後端路由」的靜態電路圖，再用 `ui-geometry-audit --strict` 做無頭瀏覽器實際通電與版面幾何實測。兩邊合起來就能不看畫面完成完整前後端審查。*(本工具為獨立社群專案，與 Graphify Labs 無官方從屬關係。)*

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

先啟動你的本機前端服務（例如 `http://127.0.0.1:3000`），接著執行：

```bash
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard,/settings" \
  --strict
```

**同一份工具、三大 AI 開發助手、全平台通用。** 支援 Antigravity、Claude Code 與 OpenAI Codex，於 Windows、macOS 與 Linux 皆可執行。

---

## 實際執行效果

加上 `--strict --json` 後，AI 代理可以直接讀取結構化錯誤並進入「自動修復 &rarr; 重驗」閉環：

```text
$ node skills/ui-geometry-audit/scripts/ui-audit.mjs \
    --url http://127.0.0.1:3000 \
    --routes "/,/orders,/settings" \
    --strict --json

ui-audit: ERR 1280x800 dark /orders [button_not_occluded] Occluded control "Confirm" at (412,188) hit by <div.sticky-backdrop>
ui-audit: ERR 1280x800 dark /orders [no_dead_controls] Unwired control <button> "Export CSV" has no href, form submit, ARIA control, React handler, or DOM click listener
ui-audit: ERR 390x844 dark /settings [no_horizontal_overflow] documentElement.scrollWidth=442 > innerWidth=390
ui-audit: FAIL (9 checks, 3 errors, 0 warnings)
```

全數修正並通過 `1280x800 dark`、`1280x800 light` 與 `390x844 dark` 後：

```text
ui-audit: PASS (9 checks, 0 errors, 0 warnings)
```

---

## 自動驗證的 14 條 UI/UX 不變數

| 規則名稱 | 嚴重度 | 實際捉出的問題 |
|---|---|---|
| **`no_horizontal_overflow`** | `error` | 桌機與手機（`390x844`）頁面水平捲動溢出（`scrollWidth > innerWidth + 1`） |
| **`header_no_collision`** | `error` | `<header>` 內並排元素互撞（例如麵包屑 `<ol>` 壓到右側工具列） |
| **`breadcrumb_readable`** | `error` | 可見麵包屑文字空值或寬度被壓縮至 `< 12px` |
| **`no_control_wrap`** | `error` | `<select>` 下拉選單文字折行導致高度超過 `44px` |
| **`dark_date_input_scheme`** | `error` | 暗色模式下 `input[type="date"]` 未設定深色 `color-scheme`，導致原生日期圖示消失 |
| **`sparse_bar_not_oversized`** | `error` | Recharts 單筆稀疏資料下長條寬度超過 SVG 的 `45%` |
| **`no_broken_images`** | `error` | 可見 `<img>` 圖片載入失敗（`naturalWidth === 0`） |
| **`no_raw_i18n_keys`** | `error` | 畫面文字漏出未解析的多段式 i18n 鍵名 |
| **`zero_runtime_errors`** | `error` | `console.error`、未捕捉 JS 例外或非預期 HTTP `>= 400` 請求錯誤 |
| **`disabled_button_hint`** | `warning` *(`--strict` 時升級為 `error`)* | `<main>` 內停用中的按鈕（分頁鈕除外）缺少 `title`、`aria-label` 或 `aria-describedby` 原因提示 |
| **`button_not_occluded`** | `error` | 對啟用中的按鈕／連結中心 `(cx, cy)` 做 `document.elementFromPoint` 實測，抓出被透明遮罩或固定列擋住的元素 |
| **`no_dead_controls`** | `error` | 驗證啟用中的 `<button>` / `<a>` 確實具備有效 `href`、表單 `submit`/`reset`、互動 ARIA 屬性、React `__reactProps$` 事件或 CDP DOM 監聽器 |
| **`no_empty_with_content`** | `error` | 空白提示（例如「還沒有設備」）可見，同一個父層卻已經有內容元素 |
| **`content_not_covered`** | `error` | 內容元素的 5 個取樣點有 2 個以上被浮層蓋住。包含設了 `pointer-events: none` 或 `inert` 的浮層；`elementFromPoint` 看不到這 2 種 |

使用 `--states` 時，`expectVisible`／`expectHidden` 步驟沒有成立，會另外記 `expect_visible_failed`／`expect_hidden_failed`。

---

## 什麼時候該跑一次檢查？

| 開發情境 | 建議執行方式 |
|---|---|
| 修改頁首、側邊欄、麵包屑或寬表格 | 針對該區頁面以 `--routes "..." --strict` 掃過桌機與手機寬度 |
| 調整深／淺色主題、新增日期欄位或圖表 | 使用 `--themes dark,light` 搭配 1 筆稀疏與長 UUID 測試資料 |
| 懷疑畫面上有「按了沒反應」或被蓋住的按鈕 | 交給 `button_not_occluded` 與 `no_dead_controls` 逐顆實測 |
| 上線前做完整前後端串接與畫面總檢 | 先跑 `/graphify . --directed` 查靜態線路，再跑 `ui-audit.mjs --strict` 驗動態畫面 |

---

## 四態邊界測試清單與 CLI 參數

若專案搭配 Mock API 或測試資料，建議同時涵蓋以下 4 種邊界狀態：

1. **0 筆空狀態**：確認空狀態文案誠實（不會在沒資料時顯示看似「全部正常」的誤導字眼）。
2. **1 筆稀疏狀態**：檢查長條圖寬度限制（`maxBarSize`）與單點折線圖是否清楚可見。
3. **長文字 / UUID 狀態**：確保表格長字串妥善截斷（`truncate` + `title`）且不撐破版面。
4. **窄版手機（`390x844`）＋ 暗色模式**：工具預設矩陣即自動涵蓋。

### CLI 常用參數

- `--url <origin>`：目標前端位址（必填）。
- `--routes <csv>`：要檢查的路由清單（以逗號分隔，預設 `/`）。
- `--viewports <csv>`：視窗尺寸清單（預設 `1280x800,390x844`）。
- `--themes <csv|auto>`：檢查主題（預設 `dark,light`；`auto` 保留網頁原本主題邏輯）。
- `--all-combinations`：強制測試所有 viewport × theme 組合。
- `--login-path <path>`、`--email <email>`、`--password <pw>`：受保護路由可先走表單登入（亦支援環境變數 `UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD`）。
- `--ignore-http <csv>`：略過特定第三方 URL 字串的 HTTP `>= 400` 警報。
- `--wait-ms <ms>`：頁面就緒後額外等待穩定的毫秒數（預設 `400`）。
- `--states <file.json>`：宣告畫面狀態。工具先執行每個狀態的步驟（開啟對話方塊、選單或分頁），再檢查。詳見[宣告畫面狀態](#宣告畫面狀態--states)。
- `--step-timeout <ms>`：`--states` 每個步驟的逾時毫秒數（預設 `5000`）。
- `--content <csv>`：內容元素的 selector，取代預設清單（`.react-flow__node, tbody tr, [role="listitem"], article, [data-audit-content]`）。
- `--empty <csv>`：額外的空白提示 selector（預設：class 或 `data-testid` 含 `empty`）。
- `--overlay-allow <csv>`：額外的合法浮層 selector，這些浮層可以蓋住內容（預設：對話方塊、選單、tooltip、status、React Flow 控制列）。
- `--strict`：將所有 warning（例如 `disabled_button_hint`）視為錯誤並回傳 exit code `1`。
- `--json`：輸出 JSON 報告供 AI 迴圈解析。
- `UI_AUDIT_CHROME_BIN`：手動指定 Chrome / Edge 執行檔路徑。

---

## 宣告畫面狀態（`--states`）

預設情況下，工具只檢查頁面載入後就看得到的元素。工具不點擊，所以檢查不到對話方塊、選單、未選取分頁裡的控制項。`--states <file.json>` 讓你宣告開啟這些畫面的步驟。工具先重播步驟，再執行全部檢查。工具不自行探索頁面，所以執行快，每次結果相同。

```json
{
  "states": [
    {
      "name": "profile-dialog-open",
      "route": "/",
      "steps": [
        { "click": "#open-dialog" },
        { "waitFor": "dialog[open]" },
        { "fill": { "role": "textbox", "name": "Nickname" }, "value": "Ada" },
        { "press": "Enter" },
        { "waitFor": "#greeting", "timeout": 2000 }
      ]
    },
    {
      "name": "settings-tab",
      "route": "/",
      "steps": [
        { "click": { "role": "tab", "name": "Settings" } },
        { "waitFor": "#panel-settings" }
      ]
    }
  ]
}
```

| 步驟 | 寫法 | 行為 |
|---|---|---|
| `click` | `{ "click": <target> }` | 把第一個可見的符合元素捲進畫面，在元素中心送出真實的滑鼠按下與放開 |
| `fill` | `{ "fill": <target>, "value": "文字" }` | 設定 `<input>`、`<textarea>`、`<select>` 或 contenteditable 元素的值，並觸發 `input` 與 `change` |
| `press` | `{ "press": "Enter" }`（可以加 `"selector": <target>` 先聚焦） | 送出 1 個按鍵：單一字元，或 `Enter`、`Tab`、`Escape`、`Backspace`、`Delete`、`Space`、`ArrowUp/Down/Left/Right`、`Home`、`End`、`PageUp`、`PageDown` |
| `waitFor` | `{ "waitFor": <target> }` 或 `{ "waitFor": 300 }` | 等到目標可見，或等待固定毫秒數（上限 `60000`） |
| `expectVisible` | `{ "expectVisible": <target> }` | 目標已畫出，而且使用者碰得到（不在 modal 後面，不在 `[inert]` 內）時通過。在步驟逾時前持續檢查 |
| `expectHidden` | `{ "expectHidden": <target> }` | 沒有可見的符合元素時通過。例如對話必須收起後的 `#chat[open]` |

- `<target>` 是 CSS selector 字串，或 `{ "role": "...", "name": "..." }`。`role` 比對明確的 `role` 屬性，或元素的隱含角色（例如 `button`、`link`、`textbox`、`combobox`、`checkbox`、`radio`、`tab`、`dialog`、`heading`）。`name` 可以省略；如果有寫，必須等於正規化空白後的 `aria-label`、`aria-labelledby` 文字、`<label>` 文字或元素文字。
- 每個步驟都有逾時：預設 `5000` ms。`--step-timeout <ms>` 修改全部步驟；步驟裡的 `"timeout": <ms>` 修改單一步驟。
- 每個狀態都在每個 viewport × theme 組合執行全部檢查。文字輸出的每一行帶 `state="<name>"`；JSON 報告帶 `"state": "<name>"`。
- 如果步驟失敗（找不到元素、元素隱藏、元素停用或逾時），該狀態記 1 筆 `state_step_failed` 錯誤，寫明第幾步與 selector。工具略過該狀態的檢查，接著執行下一個狀態：
  `ERR 1280x800 dark / state="broken" [state_step_failed] Step 2/2 (click selector "#does-not-exist") failed: element not found within 500ms`
- `expectVisible`／`expectHidden` 沒有成立時，記 `expect_visible_failed`／`expect_hidden_failed`，與 `state_step_failed` 分開。前者表示畫面不對，後者表示劇本沒走到。對話方塊、抽屜或分頁裡產生的結果必須用這 2 個步驟檢查：容器關閉後，頁面必須看得到結果，或看得到通往結果的入口。範例見 [results.example.json](../../skills/ui-geometry-audit/examples/results.example.json)。
- 如果給 `--states` 但沒給 `--routes`，工具只檢查宣告的狀態。如果也給 `--routes`，工具同時檢查一般的頁面載入。
- 如果狀態檔格式錯誤，工具在啟動瀏覽器前以 exit code `2` 結束。狀態名稱不可重複。
- 不支援：hover、拖曳、檔案上傳、組合鍵（`Ctrl+A`）、iframe、shadow DOM，以及原生 `alert`／`confirm` 對話方塊。

用內附的示範頁試跑（[examples/](../../skills/ui-geometry-audit/examples)）。示範頁在分頁裡藏了 1 個沒綁事件的按鈕：

```bash
node skills/ui-geometry-audit/examples/serve-demo.mjs 4173 &
node skills/ui-geometry-audit/scripts/ui-audit.mjs   --url http://127.0.0.1:4173   --states skills/ui-geometry-audit/examples/states.example.json --strict
```

```text
ui-audit: ok  1280x800 dark / state="profile-dialog-open"
ui-audit: ERR 1280x800 dark / state="settings-tab" [no_dead_controls] Unwired control <button> "Export CSV" has no href, form submit, ARIA control, React handler, or DOM click listener
...
ui-audit: FAIL (6 checks, 3 errors, 0 warnings)
```

執行測試：`node --test`（需要 Node >= 24；端對端測試需要 Chrome 或 Edge）。

---

## 語言版本 / Translations

- [English (README.md)](../../README.md)
- [繁體中文 (docs/translations/README.zh-TW.md)](README.zh-TW.md)

---

## 授權 / License

本專案採用雙重授權：你可自行選擇依 **[Apache License, Version 2.0](../../LICENSE)** 或 **[MIT License](../../LICENSE-MIT)** 條款使用、修改與散佈。詳見 [NOTICE](../../NOTICE)。
