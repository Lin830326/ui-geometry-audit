<div align="center">

<h1>ui-geometry-audit</h1>

<p><b>Zero-dependency headless UI geometry, hit-test, and control-wiring audit for AI coding agents.</b></p>

<div align="center">
<details><summary><b>Read this in other languages</b></summary>

<a href="README.md">English</a> | <a href="docs/translations/README.zh-TW.md">繁體中文</a>

</details>
</div>

<p>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node >= 24"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue" alt="License: Apache-2.0"/></a>
  <a href="LICENSE-MIT"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"/></a>
  <a href="skills/ui-geometry-audit/SKILL.md"><img src="https://img.shields.io/badge/Deps-0%20npm-0b7285" alt="Zero Dependencies"/></a>
  <a href="https://github.com/Graphify-Labs/graphify"><img src="https://img.shields.io/badge/Pairs%20with-%2Fgraphify-118d4f" alt="Pairs with /graphify"/></a>
</p>

<p><b>Screenshot-free UI/UX verification for agents and humans.</b><br/>
Turn rendered DOM coordinates, CSS computed styles, <code>elementFromPoint</code> hit-testing, and CDP event-listener telemetry into an automated PASS/FAIL gate before your coding agent says "it looks good."</p>

</div>

---

Run `ui-geometry-audit` against your local dev or production build and it inspects the real rendered browser DOM across desktop, mobile, dark mode, and light mode — catching layout bugs **without passing screenshots through a vision loop**.

- **Zero npm dependencies, fully local.** Uses Node >= 24's built-in `WebSocket` and `fetch` over Chrome DevTools Protocol (CDP) against your existing Chrome or Edge binary. Nothing is uploaded, and no Playwright/Puppeteer install is required.
- **Physical geometry, not guesswork.** Measures `scrollWidth` overflow, header child collision, wrapped selects, dark-mode `input[type="date"]` color-scheme, Recharts sparse bar sizing, and unresolved i18n keys mathematically.
- **Live occlusion & dead-button probing.** Hit-tests every visible enabled control with `document.elementFromPoint(cx, cy)` and checks React `__reactProps$` handlers + CDP `DOMDebugger.getEventListeners` so "cooked but unplated" dead buttons fail CI instead of reaching users.

> [!NOTE]
> **Best paired with [`/graphify`](https://github.com/Graphify-Labs/graphify):** Use `/graphify . --directed` to inspect static wiring (button handlers &rarr; API helpers &rarr; backend routes), and run `ui-geometry-audit --strict` to verify live rendered physics and clickability. Together they give coding agents full static + runtime UI confidence without screenshots. *(This is an independent community-built tool, not affiliated with or endorsed by Graphify Labs.)*

---

## Get started (30 seconds)

Needs **Node >= 24** and local **Google Chrome** or **Microsoft Edge**.

### Install as a Skill or Plugin

```bash
# Claude Code / OpenAI Codex (via Skills CLI)
npx skills add Lin830326/ui-geometry-audit
```

Or install manually from git:

```bash
git clone https://github.com/Lin830326/ui-geometry-audit.git
```

- **Antigravity (AGY) Plugin**: clone into `~/.gemini/config/plugins/ui-geometry-audit` (or copy `skills/ui-geometry-audit` into `~/.gemini/config/skills/ui-geometry-audit`).
- **Claude Code**: install from `.claude-plugin/plugin.json` or copy `skills/ui-geometry-audit` into `~/.claude/skills/ui-geometry-audit`.
- **OpenAI Codex**: copy `skills/ui-geometry-audit` into `~/.codex/skills/ui-geometry-audit`.

### Run against any web app

Start your frontend server (for example `http://127.0.0.1:3000`), then run:

```bash
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard,/settings" \
  --strict
```

**One script, three coding agents, any OS.** Works with Antigravity, Claude Code, and OpenAI Codex on Windows, macOS, and Linux.

---

## See it in action

Running with `--strict --json` produces structured, deterministic telemetry your agent can fix in one closed loop:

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

Once every invariant clears across `1280x800 dark`, `1280x800 light`, and `390x844 dark`:

```text
ui-audit: PASS (9 checks, 0 errors, 0 warnings)
```

---

## What it checks

14 invariants enforced directly inside real Chromium via CDP:

| Rule | Severity | What it catches |
|---|---|---|
| **`no_horizontal_overflow`** | `error` | Page horizontal scroll (`documentElement.scrollWidth > innerWidth + 1`) on desktop & `390x844` mobile |
| **`header_no_collision`** | `error` | Overlapping direct children inside `<header>` (e.g., breadcrumb `<ol>` colliding with right toolbar) |
| **`breadcrumb_readable`** | `error` | Crushed (`width < 12px`) or empty visible breadcrumb items |
| **`no_control_wrap`** | `error` | `<select>` controls wrapping onto multiple lines (`height > 44px`) |
| **`dark_date_input_scheme`** | `error` | Native `input[type="date"]` missing dark `color-scheme` in dark mode (invisible picker icon) |
| **`sparse_bar_not_oversized`** | `error` | Recharts `<Bar>` bars exceeding `45%` of SVG width on single-row datasets |
| **`no_broken_images`** | `error` | Visible `<img>` elements with `naturalWidth === 0` |
| **`no_raw_i18n_keys`** | `error` | Unresolved multi-segment i18n keys leaked into visible text |
| **`zero_runtime_errors`** | `error` | `console.error`, uncaught exceptions, and unexpected HTTP `>= 400` network responses |
| **`disabled_button_hint`** | `warning` *(error with `--strict`)* | Disabled buttons inside `<main>` (excluding pagination) lacking `title`, `aria-label`, or `aria-describedby` |
| **`button_not_occluded`** | `error` | Visible enabled controls covered at their center `(cx, cy)` by overlays, sticky headers, or siblings via `document.elementFromPoint` |
| **`no_dead_controls`** | `error` | Visible enabled `<button>` / `<a>` without valid `href`, form `submit`/`reset`, interactive ARIA attributes, React `__reactProps$` handlers, or CDP DOM listeners |
| **`no_empty_with_content`** | `error` | An empty-state element ("No devices yet") visible while its parent holds content elements |
| **`content_not_covered`** | `error` | A content element painted over by an overlay at 2 or more of 5 sample points, including overlays with `pointer-events: none` or `inert`, which `elementFromPoint` cannot see |

With `--states`, an unmet `expectVisible` / `expectHidden` step adds `expect_visible_failed` / `expect_hidden_failed`.

---

## When to reach for `ui-geometry-audit`

| Situation | How to use it |
|---|---|
| Refactoring headers, sidebars, breadcrumbs, or tables | Run `--routes "..." --strict` across desktop & `390x844` mobile |
| Dark/light theme overhaul or adding date/chart widgets | Audit `--themes dark,light` against 1-row sparse & long-UUID fixtures |
| Suspect "dead" buttons or hidden overlay blockers | Let `button_not_occluded` + `no_dead_controls` probe every visible control |
| End-to-end UI + API sanity check before pushing | Run `/graphify . --directed` for static wiring, then `ui-audit.mjs --strict` for live DOM verification |

---

## 4-state edge checklist & CLI flags

For maximum signal, seed your test or mock backend with all 4 edge states:

1. **0-row empty state** — honest empty copy (never claims "all clear" when nothing exists).
2. **1-row sparse state** — catches oversized single bars (`maxBarSize`) and invisible single-point dots.
3. **Long text / UUID state** — verifies table truncation (`truncate` + `title`) without horizontal overflow.
4. **Narrow mobile (`390x844`) + Dark mode** — audited by default in the matrix.

### CLI options

- `--url <origin>`: target running server URL (required).
- `--routes <csv>`: comma-separated paths to audit (default `/`).
- `--viewports <csv>`: `WxH` list (default `1280x800,390x844`).
- `--themes <csv|auto>`: themes to sweep (default `dark,light`; `auto` preserves the app's own theme).
- `--all-combinations`: test every viewport × theme pair instead of desktop dark/light + mobile dark.
- `--login-path <path>`, `--email <email>`, `--password <pw>`: sign in via HTML form before auditing protected routes (`UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD` env vars also supported).
- `--ignore-http <csv>`: URL substrings to ignore when flagging HTTP `>= 400`.
- `--wait-ms <ms>`: settle delay after load before reading DOM telemetry (default `400`).
- `--states <file.json>`: declared screen states; runs each state's steps (open a dialog, menu, or tab) and then audits. See [Declared screen states](#declared-screen-states---states).
- `--step-timeout <ms>`: timeout for each `--states` step (default `5000`).
- `--content <csv>`: selectors of content elements, replacing the default list (`.react-flow__node, tbody tr, [role="listitem"], article, [data-audit-content]`).
- `--empty <csv>`: extra selectors of empty-state elements (default: class or `data-testid` holding `empty`).
- `--overlay-allow <csv>`: extra selectors of overlays that may cover content by design (default: dialogs, menus, tooltips, status, React Flow controls).
- `--strict`: promote warnings (such as `disabled_button_hint`) to failures.
- `--json`: machine-readable JSON output for agent self-repair loops.
- `UI_AUDIT_CHROME_BIN`: override auto-detected Chrome/Edge executable path.

---

## Declared screen states (`--states`)

By default the audit only sees what is rendered on page load: it never clicks, so controls inside dialogs, menus, and inactive tabs are not checked. `--states <file.json>` lets you declare the steps that open those screens. The audit replays the steps, then runs every check. It does not explore on its own, so runs stay fast and repeatable.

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

| Step | Form | Behaviour |
|---|---|---|
| `click` | `{ "click": <target> }` | Scrolls the first visible match into view and sends a real mouse press/release at its centre |
| `fill` | `{ "fill": <target>, "value": "text" }` | Sets the value of an `<input>`, `<textarea>`, `<select>`, or contenteditable element and fires `input` + `change` |
| `press` | `{ "press": "Enter" }` (optional `"selector": <target>` to focus first) | Sends one key: a single character, or `Enter`, `Tab`, `Escape`, `Backspace`, `Delete`, `Space`, `ArrowUp/Down/Left/Right`, `Home`, `End`, `PageUp`, `PageDown` |
| `waitFor` | `{ "waitFor": <target> }` or `{ "waitFor": 300 }` | Waits until the target is visible, or for a fixed number of milliseconds (max `60000`) |
| `expectVisible` | `{ "expectVisible": <target> }` | Passes when a match is rendered and reachable: not behind a modal and not inside `[inert]`. Polls until the step timeout |
| `expectHidden` | `{ "expectHidden": <target> }` | Passes when no match is visible, for example `#chat[open]` after the chat must have closed |

- `<target>` is a CSS selector string, or `{ "role": "...", "name": "..." }`. `role` matches the explicit `role` attribute or the element's implicit role (`button`, `link`, `textbox`, `combobox`, `checkbox`, `radio`, `tab`, `dialog`, `heading`, ...). `name` is optional and must equal the whitespace-normalised `aria-label`, `aria-labelledby` text, `<label>` text, or text content.
- Every step has a timeout: `5000` ms by default, changed for all steps with `--step-timeout <ms>` or for one step with `"timeout": <ms>`.
- Each state is audited at every viewport x theme combination with all checks. Text lines carry `state="<name>"`; JSON reports carry `"state": "<name>"`.
- If a step fails (element missing, hidden, disabled, or timed out), that state records one `state_step_failed` error naming the step number and selector, the audit of that state is skipped, and the next state runs:
  `ERR 1280x800 dark / state="broken" [state_step_failed] Step 2/2 (click selector "#does-not-exist") failed: element not found within 500ms`
- An unmet `expectVisible` / `expectHidden` is reported as `expect_visible_failed` / `expect_hidden_failed`, apart from `state_step_failed`. Use them for results made inside a dialog, drawer or tab: after the container closes, the result or an entry to it must be visible in the page. See the skill's "Results made in a dialog, drawer or tab" section and [results.example.json](skills/ui-geometry-audit/examples/results.example.json).
- With `--states` and no `--routes`, only the declared states are audited. Pass `--routes` as well to also audit plain page loads.
- A malformed states file exits with code `2` before the browser starts. State names must be unique.
- Not supported: hover, drag, file upload, key combinations (`Ctrl+A`), iframes, shadow DOM, and native `alert`/`confirm` dialogs.

Try it against the bundled demo page ([examples/](skills/ui-geometry-audit/examples)), which hides a dead button behind a tab:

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

Run the tests with `node --test` (Node >= 24; the end-to-end test needs Chrome or Edge).

---

## Translations

- [English (README.md)](README.md)
- [繁體中文 (docs/translations/README.zh-TW.md)](docs/translations/README.zh-TW.md)

---

## License

Dual-licensed under the **[Apache License, Version 2.0](LICENSE)** or the **[MIT License](LICENSE-MIT)**, at your option. See [NOTICE](NOTICE) for details.
