# ui-geometry-audit

**不看畫面截圖，也能抓出排版爆版、按鈕被蓋住、空殼按鈕與暗色模式破圖的無頭 UI 幾何審查工具。**

零外部 npm 依賴，直接使用 **Node >= 24**（內建 `WebSocket`、`fetch`）+ 本機 Chrome/Edge CDP 進行檢查。支援 **Antigravity (AGY)**、**Claude Code** 與 **OpenAI Codex**，並推薦搭配 **`/graphify`** 做「靜態程式碼圖譜 + 執行期無頭實測」雙層驗收。

---

## 解決什麼問題？

AI 改完前端常出現「單元測試全過、自己覺得煮好了，人一打開瀏覽器卻發現缺東缺西」的狀況。這個工具用**數學座標、計算樣式與瀏覽器 CDP 遙測**替 AI 把最後一關補起來，共檢查 12 條 UI/UX 不變數：

1. **`no_horizontal_overflow`**：桌機（`1280x800`）與手機（`390x844`）都不出現水平捲動溢出。
2. **`header_no_collision`**：`<header>` 麵包屑與右側工具列不會互相擠壓重疊。
3. **`breadcrumb_readable`**：可見麵包屑文字完整且寬度 `>= 12px`（不會被縮成 `0px`）。
4. **`no_control_wrap`**：`<select>` 控制項不垂直換行爆高（`height <= 44px`）。
5. **`dark_date_input_scheme`**：暗色模式下 `input[type="date"]` 的 `color-scheme` 含 `dark`，避免原生月曆圖示黑底看不見。
6. **`sparse_bar_not_oversized`**：Recharts 單筆稀疏資料的長條不撐爆版面（寬度 `<= 45%`）。
7. **`no_broken_images`**：可見 `<img>` 皆成功載入（`naturalWidth > 0`）。
8. **`no_raw_i18n_keys`**：畫面沒有漏出未翻譯的 i18n key。
9. **`zero_runtime_errors`**：零 `console.error`、零未捕捉例外、零非預期 HTTP `>= 400`。
10. **`disabled_button_hint`**：停用中的按鈕須附 `title` / `aria-label` / `aria-describedby` 說明原因（`--strict` 下視為錯誤）。
11. **`button_not_occluded`**：用 `document.elementFromPoint(cx, cy)` 實測每個啟用按鈕／連結中心點，抓出被透明遮罩、sticky header 或兄弟元素蓋住的元件。
12. **`no_dead_controls`**：檢查可見啟用按鈕／連結是否有真正接線（有效 `href`、表單 `submit`/`reset`、ARIA 控制屬性、React `__reactProps$` 事件或 CDP `DOMDebugger.getEventListeners` 原生監聽）。

---

## 推薦搭配：`/graphify`（雙層無截圖驗收）

`ui-geometry-audit` 可獨立運作；若專案同時使用 [`graphify`](https://github.com/safishamsi/graphify)，建議組成前後端雙層審查流程：

1. **靜態電路圖（`/graphify . --directed`）**：先從有向知識圖譜追蹤 UI 元件 → API helper → 後端 controller 路由與跨模組事件流，確保沒有斷鏈或孤兒端點。
2. **動態通電實測（`ui-audit.mjs --strict`）**：啟動本機前端，檢查實際 DOM 幾何座標、暗色反差、`button_not_occluded` 與 `no_dead_controls`。

---

## 安裝方式（AGY / Claude Code / Codex）

### 方式 A：使用 `skills` CLI（Claude Code / Codex / 多數支援 Agent Skills 的工具）

```bash
npx skills add Lin830326/ui-geometry-audit
```

### 方式 B：手動安裝到各家設定目錄

```bash
git clone https://github.com/Lin830326/ui-geometry-audit.git
```

- **Antigravity (AGY) Plugin**：將整個 repo clone 到 `~/.gemini/config/plugins/ui-geometry-audit`（或只把 `skills/ui-geometry-audit` 放進 `~/.gemini/config/skills/ui-geometry-audit`）。
- **Claude Code**：可安裝為 plugin（讀取 `.claude-plugin/plugin.json`），或將 `skills/ui-geometry-audit` 複製／連結到 `~/.claude/skills/ui-geometry-audit`。
- **OpenAI Codex**：將 `skills/ui-geometry-audit` 複製／連結到 `~/.codex/skills/ui-geometry-audit`。

---

## 直接從 CLI 執行

先啟動你的本機網頁服務（例如 `http://127.0.0.1:3000`），再用 Node 24+ 執行：

```bash
# 基本嚴格檢查（預設 1280x800 dark/light + 390x844 dark）
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard,/settings" \
  --strict

# 需要表單登入＋輸出 JSON 供 AI 自動修正迴圈讀取
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --login-path /sign-in \
  --email user@example.com \
  --password secret \
  --routes "/,/orders,/settings" \
  --strict --json
```

### 常用參數

- `--themes auto|dark,light`：控制要測的佈景主題。
- `--viewports 1280x800,390x844`：自訂視窗寬高列表。
- `--all-combinations`：測試所有 viewport × theme 組合。
- `--ignore-http <csv>`：忽略特定第三方請求的 HTTP 錯誤字樣。
- `--wait-ms <ms>`：頁面載入後等待穩定時間（預設 `400` ms）。
- 環境變數：`UI_AUDIT_CHROME_BIN`（自訂 Chrome/Edge 執行檔路徑）、`UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD`。
