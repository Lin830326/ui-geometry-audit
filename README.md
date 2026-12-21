<div align="center">

<h1>ui-geometry-audit</h1>

<p><b>Zero-dependency, screenshot-free UI geometry, result-visibility, declared-state &amp; non-Computer-Use adversarial functional auditor for AI coding agents.</b></p>

<div align="center">
<details><summary><b>Read this in other languages</b></summary>

<a href="README.md">English</a> | <a href="docs/translations/README.zh-TW.md">繁體中文</a>

</details>
</div>

<p>
  <a href="https://github.com/Lin830326/ui-geometry-audit/releases/tag/v0.4.0"><img src="https://img.shields.io/github/v/release/Lin830326/ui-geometry-audit?label=Release&color=0969da" alt="Release v0.4.0"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node-%3E%3D24-339933?logo=node.js&logoColor=white" alt="Node >= 24"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue" alt="License: Apache-2.0"/></a>
  <a href="LICENSE-MIT"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"/></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Deps-0%20npm-0b7285" alt="Zero Dependencies"/></a>
  <a href="skills/ui-geometry-audit/scripts/mcp-server.mjs"><img src="https://img.shields.io/badge/MCP-2%20Tools%20%2B%20Harness%C2%B2%20Judge-1f2937" alt="MCP 2 Tools + Harness2 Judge"/></a>
  <a href="https://github.com/Graphify-Labs/graphify"><img src="https://img.shields.io/badge/Pairs%20with-%2Fgraphify%20%2B%20A--Lang-118d4f" alt="Pairs with /graphify and A-Lang"/></a>
</p>

<p><b>Stop shipping AI-coded apps that "pass tests" yet break the moment a real human clicks around.</b><br/>
Combine <b>15 rendered DOM geometry, floating-menu clipping, occlusion &amp; result-visibility invariants</b> (each with actionable CSS/DOM <code>fixHint</code>) with <b>8 non-Computer-Use active adversarial oracles</b> (real CDP hardware clicks, hard-reload persistence checks, rapid double-click race tests, HTTP 500 fault injection, and raw <code>int64</code> precision checks), a <b>zero-vision-token Harness² UI judge</b> (<code>--harness2-judge</code>), and a built-in stdio MCP server — zero npm dependencies.</p>

<p>
  <img src="docs/assets/ui-geometry-audit-demo.gif" alt="ui-geometry-audit v0.4.0 catching 4 hidden AI-generated UI bugs (clipped dropdown, dead button, double-submit race, HTTP 500 fake Saved!) with 0 vision tokens and verifying the fix" width="880" />
</p>
<p><sub>Real Chromium CDP audit against an AI-generated dashboard: catches 4 hidden bug classes (<code>score: 0.2222</code>, <code>0 vision tokens</code>), emits deterministic CSS/DOM <code>fixHint</code>s, and re-verifies clean (<code>score: 1.00</code>).</sub></p>

</div>

---

**Give this to your coding agent** (Claude Code, Cursor, Codex, Antigravity, Gemini CLI):

> Run `npx github:Lin830326/ui-geometry-audit --url http://127.0.0.1:3000 --routes "/,/dashboard" --strict --json` (Node >= 24, 0 npm deps), fix every reported violation using its `fixHint`, or mount `skills/ui-geometry-audit/scripts/mcp-server.mjs` as a stdio MCP server.

AI coding agents notoriously only test the happy path they just wrote. Run `ui-geometry-audit` against your local dev or staging server and it audits the real rendered Chromium DOM over raw CDP — catching layout bugs, covered content, and fake/broken interactions **without passing screenshots through a vision model**:

- **Zero npm dependencies, 100% local.** Runs on Node >= 24's built-in `WebSocket` and `fetch` against your existing Chrome or Edge binary. Zero `node_modules`, no Playwright/Puppeteer install, no data uploaded.
- **Full adversarial suite ON by default (safe for dev DBs).** By default, `ui-audit.mjs` runs all 15 static geometry/clipping/visibility/wiring checks **plus** active clicking, reload persistence verification, double-submit race probing, and HTTP 500 fault injection — while **automatically skipping destructive buttons** (delete / clear-all / logout / payment) unless you pass `--allow-destructive`. Pass `--static-only` for a fast passive CSS/layout sweep.
- **Catches what passive checks miss.** Even if a button has a real `onClick` listener, `ui-geometry-audit` clicks it for real to catch no-op handlers, forgotten `if (!res.ok)` error handling (via live CDP `Fetch` HTTP 500 fault injection!), frontend-only `useState` persistence that vanishes on reload, unprotected double-submit races, `int64` Snowflake precision loss, and modals/tabs that overflow or reveal dead buttons once opened.
- **Scripted `--states` & result visibility.** Declare multi-step user journeys (`click`, `fill`, `press`, `waitFor`, `expectVisible`, `expectHidden`) to verify results created inside dialogs, drawers, or chat panels actually reach the screen uncovered (`no_empty_with_content`, `content_not_covered`).
- **Auto-pairs with `alang` & `/graphify` (optional).** If your repo contains `specs/*.alang` (or `.alir`) and `alang` is installed locally, `ui-audit.mjs` automatically verifies 128-bit fixed-point calculations and business rules — and can sign an Ed25519 `verifier` Capability Token (`--sign-token`) only when the full browser audit passes.

| Approach | Dependencies & Vision Cost | Catches `inert` / `pointer-events: none` Occlusion? | Fault-Injects HTTP 500 & `<10ms` Double-Submit? | Reload Persistence & Formal Rules |
| :--- | :--- | :---: | :---: | :---: |
| **Vision / Screenshot Loops** | Vision model tokens per step | Often misses transparent/inert traps | No | No |
| **Playwright / Scripted E2E** | Heavy `npm` + browser download | Only what you explicitly script | Manual setup per route | Manual setup |
| **`ui-geometry-audit v0.4.0`** | **0 npm deps** (Node >= 24 + local Chrome/Edge) | **Yes** (`5`-point paint + `floating_layer_not_clipped` + `fixHint`) | **Yes** (ON by default, destructive buttons guarded) | **Yes** (hard-reload + `--harness2-judge` + stdio MCP + optional `alang` Z3) |

> [!NOTE]
> **The Non-Visual Verification Trinity:** Use [`/graphify`](https://github.com/Graphify-Labs/graphify) (`--directed`) for **static circuit wiring**, `specs/*.alang` for **formal math & business rule truth**, and `ui-geometry-audit --strict` for **live browser physics, result visibility & adversarial interaction verification**. *(Independent community-built tool, not affiliated with or endorsed by Graphify Labs.)*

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

### Run against any web app (or as a Harness² UI Judge / MCP Server)

Start your local server (for example `http://127.0.0.1:3000`), then run:

```bash
# Zero-install npx CLI (full 23-invariant geometry + clipping + adversarial audit)
npx github:Lin830326/ui-geometry-audit --url http://127.0.0.1:3000 --routes "/,/dashboard" --strict

# Screenshot-free Harness² UI Judge verdict (0 vision tokens, strict boolean passed + finite [0,1] score + fixHints)
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard" \
  --strict --harness2-judge

# Fast CSS/layout & floating-menu clipping check only
node skills/ui-geometry-audit/scripts/ui-audit.mjs \
  --url http://127.0.0.1:3000 \
  --routes "/,/settings" \
  --static-only --strict

# Start built-in zero-dependency stdio MCP server (exposes ui_audit_run & ui_audit_judge_harness2)
npm run mcp
```

*(Compatible with [`google-research/harness2`](https://github.com/google-research/harness2) `scripts/` and external judge loops; independent community tool, not affiliated with or endorsed by Google Research.)*

**One zero-dependency tool, three coding agents, any OS.** Works with Antigravity, Claude Code, and OpenAI Codex on Windows, macOS, and Linux.

---

## See it in action

Running with `--strict --json` produces deterministic telemetry your coding agent can repair in a single closed loop:

```text
$ node skills/ui-geometry-audit/scripts/ui-audit.mjs \
    --url http://127.0.0.1:3000 \
    --routes "/orders" \
    --strict

ui-audit: ok  1280x800 dark /orders
ui-audit: ok  1280x800 light /orders
ui-audit: ok  390x844 dark /orders
ui-audit: ERR adversarial /orders [dead_interaction_noop] Control <button> "Export CSV" produced zero DOM, AXTree, URL, storage, dialog, or network effect on real click
ui-audit: ERR adversarial /orders [false_success_on_error] [Fault-Injected HTTP 500 on /api/orders] Control "Sync Settings" showed positive success feedback (["Saved!"]) despite failed API
ui-audit: ERR adversarial /orders [ephemeral_state_evaporation] Control "Add Note" added UI content, but hard reload reverted state without persisting
ui-audit: ERR adversarial /orders [double_submit_race] Rapid double-click (<10ms) on "Submit Order" fired 2 concurrent mutating requests without UI disable lock or shared Idempotency-Key
ui-audit: inf adversarial /orders [guarded: skipped 1 destructive control(s)]
ui-audit: FAIL (4 checks, 4 errors, 0 warnings)
```

Once every static and adversarial invariant passes:

```text
ui-audit: PASS (4 checks, 0 errors, 0 warnings)
```

---

## What it checks (23 deterministic invariants)

### Part 1 — 15 Static Geometry, Floating-Menu Clipping, Theme, Occlusion, Result-Visibility & Wiring Rules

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
| **`zero_runtime_errors`** | `error` | `console.error`, uncaught exceptions, and unexpected HTTP `>= 400` responses on load |
| **`disabled_button_hint`** | `warning` *(error with `--strict`)* | Disabled buttons inside `<main>` (excluding pagination) lacking `title`, `aria-label`, or `aria-describedby` |
| **`button_not_occluded`** | `error` | Visible enabled controls covered at their center `(cx, cy)` by overlays, sticky headers, or siblings via `document.elementFromPoint` |
| **`no_dead_controls`** | `error` | Visible enabled `<button>` / `<a>` without valid `href`, form `submit`/`reset`, interactive ARIA attributes, React `__reactProps$` handlers, or CDP DOM listeners |
| **`no_empty_with_content`** | `error` | Empty-state element (e.g. "No devices yet") left visible inside a parent that now contains content elements |
| **`content_not_covered`** | `error` | Content element painted over by an opaque overlay at 2+ of 5 sample points (catches `pointer-events: none` and `inert` overlays missed by `elementFromPoint`) |
| **`floating_layer_not_clipped`** | `error` | Open dropdowns, `[role="menu"]`, `[role="listbox"]`, or `[popover]:popover-open` layers sliced by `overflow: hidden/clip` ancestors or painted under sticky/fixed headers (outputs exact ancestor/z-index CSS `fixHint`) |

### Part 2 — 8 Active Non-Computer-Use Adversarial & Domain Oracles *(ON by default on routes)*

| Oracle | Severity | What it catches |
|---|---|---|
| **`dead_interaction_noop`** | `error` | Wired buttons that do nothing on real hardware click (empty handlers, stale-closure early returns) |
| **`silent_error_swallow`** | `error` | API failures (`HTTP >= 400`, network errors, error JSON) swallowed silently with zero visible alert or validation feedback |
| **`false_success_on_error`** | `error` | Failed APIs — including **proactively injected HTTP 500 faults** on endpoints that only returned `200` — where the UI still shows "Saved!" / "Success" (forgotten `if (!res.ok)`) |
| **`ephemeral_state_evaporation`** | `error` | Mutating actions that update local DOM/state and vanish upon `Page.reload({ ignoreCache: true })` (unpersisted mock state) |
| **`double_submit_race`** | `error` | Rapid `<10ms` double-clicks firing duplicate concurrent `POST/PUT/PATCH/DELETE` requests without disabling the button or sharing an `Idempotency-Key` |
| **`functional_runtime_crash`** | `error` | Uncaught exceptions, unhandled Promise rejections, or blank white-screen collapse after interaction or `history.back()` |
| **`dynamic_geometry_regression`** | `error` | Rules 1–15 broken dynamically *after* opening modals/drawers/tabs or typing long boundary inputs |
| **`int64_precision_drift` & `alang_domain_*`** | `error` | Raw JSON integers `> Number.MAX_SAFE_INTEGER` corrupted by JS `JSON.parse` (Snowflake IDs), plus optional `alang` 128-bit calculation drift & business rule bypass checks |

---

## CLI options

### Execution Modes & Safety Guardrails
- *(default)*: Full static geometry + result-visibility matrix **plus** active adversarial functional verification on audited routes.
- `--static-only`: Fast passive 15-rule geometry, floating-menu clipping, visibility, occlusion & wiring check only.
- `--no-adversarial`: Run static + active clicks & hard-reload persistence, skipping double-click race, HTTP 500 fault injection & boundary fuzzing.
- `--max-steps <n>`: Maximum interactive actions per route (default `20`).
- **Destructive Safety Guardrail *(ON by default)***: Automatically skips clicking delete / clear-all / logout / payment buttons while still inspecting their layout & wiring passively.
  - `--allow-destructive`: Click all controls including destructive buttons (for resettable test DBs).
  - `--deny-labels <csv>`: Extra comma-separated button/link labels to skip clicking.

### Target, Declared States & Result Visibility
- `--url <origin>`: target running server URL (required).
- `--routes <csv>`: comma-separated paths to audit (default `/`; omitted when only `--states` is passed).
- `--states <file.json>`: declared screen states (`click`, `fill`, `press`, `waitFor`, `expectVisible`, `expectHidden`).
- `--step-timeout <ms>`: per-step timeout for `--states` (default `5000`).
- `--content <csv>`, `--empty <csv>`, `--overlay-allow <csv>`: selectors for rules 13 and 14.
- `--viewports <csv>`: `WxH` list (default `1280x800,390x844`).
- `--themes <csv|auto>`: themes to sweep (default `dark,light`; `auto` preserves the app's own theme).
- `--all-combinations`: test every viewport × theme pair instead of desktop dark/light + mobile dark.
- `--login-path <path>`, `--email <email>`, `--password <pw>`: sign in via HTML form before auditing protected routes (`UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD` env vars also supported).
- `--ignore-http <csv>`: URL substrings to ignore when flagging HTTP `>= 400`.
- `--wait-ms <ms>`: settle delay after load before reading DOM telemetry (default `400`).
- `--strict`: promote warnings (such as `disabled_button_hint`) to failures.
- `--json`: machine-readable JSON output with minimal CSS/DOM `fixHint` on every violation for single-turn agent self-repair loops.
- `--harness2-judge` / `--judge-out <path>`: emit compact `harness2.ui_judge.v1` JSON verdict (`verdict`, strict boolean `passed`, finite `[0,1]` `score`, `visionTokensUsed: 0`, `failures` with `fixHint`, and `evidenceSha256`).
- `UI_AUDIT_CHROME_BIN`: override auto-detected Chrome/Edge executable path.

### Optional A-Lang Ω Integration
- *(auto-detected)*: Automatically scans `<project-dir>/specs/*.{alang,alir,albc}` when `alang` is installed locally.
- `--project-dir <dir>`: Project root for auto-discovering `specs/` and `.alang-cas/` (default `cwd`).
- `--alang-spec <path>`: Explicit `.alang`/`.alir`/`.albc` file or directory.
- `--alang-unit <name>`: Optional default A-Lang rule/transform unit name.
- `--no-alang`: Disable automatic `specs/` discovery.
- `--sign-token` / `--token-out <path>`: Issue an Ed25519 `verifier` `CapabilityToken` via `alang a2a sign-token` when full audit passes (`ok: true`; disallowed with `--static-only`). Supports `--verifier-key <file_or_hex>` (or `UGA_VERIFIER_KEY`), `--gates <csv>`, and `--fencing <n>`.

---

## Declared screen states (`--states`)

For scripted multi-step workflows (dialogs, drawers, chat-generated results landing on a canvas), declare states in JSON and pass `--states <file.json>`. When `--states` is passed without `--routes`, only the declared states are audited across every viewport × theme combination:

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

Supported steps: `click`, `fill`, `press`, `waitFor`, `expectVisible` (reports `expect_visible_failed` if missing or covered behind a modal/`[inert]`), and `expectHidden` (reports `expect_hidden_failed`). See [examples/](skills/ui-geometry-audit/examples) and [results.example.json](skills/ui-geometry-audit/examples/results.example.json).

---

## Self-test

Run the full zero-dependency unit & real-Chromium E2E test suite (uses Node 24's built-in `node:test`):

```bash
npm test
```

---

## Ecosystem

Part of the **A-Lang Ω** deterministic AI engineering toolchain led by **[State-Loop](https://github.com/Lin830326/state-loop)**:

- **[State-Loop](https://github.com/Lin830326/state-loop)** — Flagship zero-dependency Node.js >= 24 `State over Action` + `Dual-Loop` governance kernel (`0.0% ASR`, `0-token` crystallization, `1s` rollback).
- **[A-Lang Ω](https://github.com/Lin830326/alang)** — Formal Z3 policy language (`.alang`) used by `--alang-spec` and `--sign-token` for verifiable UI & delivery gates.
- **[Phycord](https://github.com/Lin830326/phycord)** — Zero-trust Go MCP guardrail with Ed25519 approval gates for high-stakes workflows.

---

## Translations

- [English (README.md)](README.md)
- [繁體中文 (docs/translations/README.zh-TW.md)](docs/translations/README.zh-TW.md)

---

## License

Dual-licensed under the **[Apache License, Version 2.0](LICENSE)** or the **[MIT License](LICENSE-MIT)**, at your option. See [NOTICE](NOTICE) for details.
