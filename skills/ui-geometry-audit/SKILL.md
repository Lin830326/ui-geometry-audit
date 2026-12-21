---
name: ui-geometry-audit
description: >-
  Zero-dependency, screenshot-free headless Chrome/Edge UI geometry, result-visibility,
  declared-state, AND non-Computer-Use adversarial functional auditor for AI coding agents.
  By default runs 14 DOM geometry, occlusion, empty-state, covered-content & wiring invariants
  plus active causal functional probing (real hardware clicks, hard-reload persistence,
  double-submit race, HTTP 500 fault injection, int64 drift, dynamic modal geometry, and
  optional auto-detected specs/*.alang business verification & Verifier token signing).
  Also supports declared --states journeys (expectVisible/expectHidden). Use proactively before
  declaring any frontend or full-stack UI work finished.
---

# UI Geometry, Visibility & Adversarial Functional Audit (`ui-geometry-audit` v0.4.0)

Verify real web application usability **without screenshots or VLM Computer Use loops**, combining:

1. **15 Passive Geometry, Floating-Menu Clipping, Theme, Occlusion, Result-Visibility & Wiring Invariants** (`getBoundingClientRect`, `floating_layer_not_clipped`, `color-scheme`, `elementFromPoint`, `elementsFromPoint`, React `__reactProps$`, CDP `DOMDebugger.getEventListeners`) — every violation carries a deterministic minimal CSS/DOM `fixHint`.
2. **8 Active Non-Computer-Use Adversarial & Domain Oracles *(ON by default)*** (CDP `Accessibility.getFullAXTree` 1-WL quotient-state hashing, real `Input.dispatchMouseEvent` hardware clicks, causal quiescence barrier, `Page.reload({ ignoreCache: true })` persistence checks, rapid `<10ms` double-click race probing, CDP `Fetch` HTTP 500 fault injection on happy-path endpoints, lossless raw JSON `int64` drift checks, and optional A-Lang Ω domain verification).
3. **Declared Screen States (`--states`)**, **Harness² Screenshot-Free UI Judge (`--harness2-judge`)**, and **Built-in Stdio MCP Server (`scripts/mcp-server.mjs`)**.

Zero external npm dependencies: runs purely on **Node >= 24** (`WebSocket`, `fetch`) + local headless Chrome/Edge over raw CDP.

---

## Recommended Trinity Workflow: `/graphify` + `alang` + `ui-geometry-audit`

1. **Static Circuit (`/graphify . --directed`)** *(optional)* — maps component -> handler -> API helper -> backend route wiring and catches orphan endpoints statically.
2. **Formal Domain Truth (`specs/*.alang`)** *(optional, auto-detected when `alang` is installed)* — enforces 128-bit fixed-point calculations (`transform`), business constraints (`rule`), and non-self-signable `verifier` approval gates (`flow`).
3. **Live Browser Physics, Result Visibility & Adversarial Functional Audit (`ui-audit.mjs --strict`)** — proves the rendered system survives real interactions, reloads, double-clicks, overlays, and backend faults in Chromium.

---

## Quick Usage

Start your local frontend/full-stack server (e.g., `http://127.0.0.1:3000`), then point [scripts/ui-audit.mjs](./scripts/ui-audit.mjs) at it:

```bash
# Default (Full Suite): 14 static geometry/visibility/wiring checks + active adversarial functional probe
# Safe by default: automatically skips destructive buttons (delete/clear/logout/payment)
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard,/settings" \
  --strict --json

# Fast CSS / layout-only check (skips active clicking, reload & fault injection)
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/settings" \
  --static-only --strict

# Scripted multi-step screen states & result-visibility assertions
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --states ./ui-states.json --strict

# Screenshot-free Harness2 UI judge output (0 vision tokens, strict boolean passed + finite [0,1] score + fixHints)
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard" \
  --strict --harness2-judge

# Built-in zero-dependency stdio MCP server (exposes ui_audit_run & ui_audit_judge_harness2)
node "<skill-dir>/scripts/mcp-server.mjs"

# Sign an Ed25519 A-Lang Verifier CapabilityToken when full audit passes (requires alang CLI)
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/orders" \
  --strict --sign-token --token-out .alang-cas/ui-audit.token.json
```

> **Windows Node 24 note**: Ensure `node -v` is `>= 24` (if an older system `node` precedes it on `PATH`, prepend Node 24's directory or run via Volta/pnpm).

---

## Mode, Guardrail & Integration Flags

- **Default mode**: Static geometry + result-visibility matrix (`1280x800 dark/light`, `390x844 dark`) **plus** active adversarial functional probing on audited routes.
- `--static-only`: Fast passive 14-rule geometry, visibility, occlusion & listener checks only (cannot be combined with `--sign-token`).
- `--no-adversarial`: Runs static + active clicks, reload persistence & dynamic modal geometry, skipping double-click race, HTTP 500 fault injection & boundary fuzzing.
- `--max-steps <n>`: Max interactive actions per route (default `20`).
- **Safety Guardrail (ON by default)**: Skips actively clicking controls whose label/href indicates destructive or session-ending actions (`delete`, `remove`, `clear all`, `logout`, `sign out`, `pay now`, `刪除`, `清空`, `登出`, `付款`, `扣款`, etc.) while still auditing their static geometry & wiring.
  - `--allow-destructive`: Unlock clicking all controls (for resettable/ephemeral test databases).
  - `--deny-labels <csv>`: Extra domain-specific control labels to skip clicking.
- **Declared States & Result Visibility**:
  - `--states <file.json>` + `--step-timeout <ms>` (default `5000`): Replay scripted steps and audit the resulting screen. Without `--routes`, only the declared states are audited.
  - `--content <csv>`, `--empty <csv>`, `--overlay-allow <csv>`: Tune rules 13 (`no_empty_with_content`) and 14 (`content_not_covered`).
- **Auth & Matrix**: `--login-path`, `--email`, `--password` (or `UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD`), `--viewports`, `--themes <dark,light|auto>`, `--all-combinations`, `--wait-ms`, `--ignore-http <csv>`.
- **Optional A-Lang Ω Integration**:
  - Automatically scans `<project-dir>/specs/*.{alang,alir,albc}` when `alang` CLI is installed (override with `--project-dir <dir>` or `--alang-spec <path>`, or disable with `--no-alang`).
  - `--sign-token` / `--token-out <path>`: Signs an Ed25519 `verifier` `CapabilityToken` via `alang a2a sign-token` only when the full audit passes (`ok: true`). Configurable via `--verifier-key`, `--gates`, `--fencing`.

---

## What It Verifies Automatically (23 Invariants)

### Part 1 — 15 Static Geometry, Clipping, Theme, Occlusion, Visibility & Wiring Invariants
1. **`no_horizontal_overflow`**: `documentElement.scrollWidth <= window.innerWidth + 1` on desktop and mobile (`390x844`).
2. **`header_no_collision`**: `<header>` direct visible children never overlap horizontally.
3. **`breadcrumb_readable`**: visible breadcrumb items keep non-empty text and `width >= 12px`.
4. **`no_control_wrap`**: visible `<select>` controls stay single-line (`height <= 44px`).
5. **`dark_date_input_scheme`**: visible `input[type="date"]` elements in dark mode resolve dark `colorScheme`.
6. **`sparse_bar_not_oversized`**: Recharts `<Bar>` bars never exceed `45%` of SVG width on sparse datasets.
7. **`no_broken_images`**: visible `<img>` elements load cleanly (`naturalWidth > 0`).
8. **`no_raw_i18n_keys`**: no unresolved multi-segment translation keys leaked into visible text.
9. **`zero_runtime_errors`**: zero `console.error`, uncaught JS exceptions, or unexpected HTTP `>= 400` responses on load.
10. **`disabled_button_hint`** *(warning; error with `--strict`)*: disabled buttons in `<main>` (excluding pagination) expose `title`, `aria-label`, or `aria-describedby`.
11. **`button_not_occluded`**: hit-tests visible enabled controls via `document.elementFromPoint(cx, cy)`.
12. **`no_dead_controls`**: verifies visible enabled `<button>` and `<a>` elements have real wiring (`href`, form submit/reset, ARIA interactive role/attributes, React `__reactProps$`, or CDP `DOMDebugger.getEventListeners`).
13. **`no_empty_with_content`**: an empty-state element (class or `data-testid` holding `empty`, `[data-empty-state]`, or `--empty <csv>`) must not be visible while its parent holds content elements. Opt out with `data-audit-ignore-empty`.
14. **`content_not_covered`**: a content element must not be painted over by an opaque overlay at 2 or more of 5 sample points (uses `elementsFromPoint` while lifting `inert` and forcing `pointer-events`, catching overlays that `elementFromPoint` misses).
15. **`floating_layer_not_clipped`**: open dropdowns, `[role="menu"]`, `[role="listbox"]`, and `[popover]:popover-open` layers must not be sliced by `overflow: hidden/clip` ancestors or covered by sticky/fixed headers (`z-index` / stacking-context bugs); reports exact clipping ancestor or header `z-index` and CSS `fixHint`.

### Part 2 — 8 Active Non-Computer-Use Adversarial & Domain Oracles *(ON by default on routes)*
15. **`dead_interaction_noop`**: real hardware click produces zero DOM/AXTree change, zero network call, zero URL change, zero storage write, zero dialog, and zero clipboard/popup effect.
16. **`silent_error_swallow`**: API fails (`HTTP >= 400`, network error, or JSON error payload) yet UI surfaces zero `role="alert"` / `aria-live` / validation feedback.
17. **`false_success_on_error`**: API fails (including **proactively injected HTTP 500 faults** on endpoints that normally return `200`!), yet UI displays positive success wording (catches forgotten `if (!res.ok)` and unrolled optimistic toasts).
18. **`ephemeral_state_evaporation`**: mutating action updates UI, then `Page.reload({ ignoreCache: true })` causes the new entity to vanish (catches frontend-only `useState` mock persistence).
19. **`double_submit_race`**: rapid `<10ms` double-click triggers `>1` concurrent `POST/PUT/PATCH/DELETE` requests without disabling the button or sharing an `Idempotency-Key`.
20. **`functional_runtime_crash`**: uncaught exceptions, unhandled Promise rejections, or blank white-screen collapse after interaction or `history.back()`.
21. **`dynamic_geometry_regression`**: any of rules 1–14 broken dynamically *after* opening modals/drawers/tabs or entering long-text boundary inputs.
22. **`int64_precision_drift` & `alang_domain_*`**: catches IEEE-754 precision loss on raw JSON integers `> MAX_SAFE_INTEGER` (Snowflake IDs), plus `alang_domain_calculation_drift` / `alang_domain_rule_bypass` when `specs/*.alang` is present.

---

## Declared Screen States (`--states`) & Results Made in Containers

When a multi-step journey creates a result inside a dialog, drawer, or chat that must land on the main page, declare it in `--states <file.json>` using `click`, `fill`, `press`, `waitFor`, `expectVisible`, and `expectHidden`:

| Gap | Example | What finds it |
|---|---|---|
| Claim without a result | AI says "created" but nothing was made | Assert a backend-backed count or entity with `expectVisible` |
| Result without an entry | Chat is minimized and nothing points to the pending result | `expectVisible` on the entry after the container closes |
| Result behind the container | "Open preview" changes the canvas while the modal stays on top | `expectHidden` on `#chat[open]`, then `expectVisible` on `#preview-panel` |
| Result under an overlay | Preview is drawn under a leftover empty-state card | Rules 13 (`no_empty_with_content`) and 14 (`content_not_covered`) |

```json
{
  "states": [
    {
      "name": "preview-lands-on-the-canvas",
      "route": "/results",
      "steps": [
        { "click": "#open-chat" },
        { "click": "#generate" },
        { "click": "#preview" },
        { "expectHidden": "#chat[open]" },
        { "expectVisible": "#preview-panel" },
        { "expectVisible": ".node" }
      ]
    }
  ]
}
```

- Unmet `expectVisible` / `expectHidden` report `expect_visible_failed` / `expect_hidden_failed` (distinct from `state_step_failed`).
- `--content <csv>` replaces the default content list (`.react-flow__node, tbody tr, [role="listitem"], article, [data-audit-content]`); `--empty <csv>` and `--overlay-allow <csv>` extend defaults. An invalid CSS selector exits with code `2`.

---

## Closed-Loop Agent Workflow

1. *(Optional)* Run `/graphify . --directed` to inspect static wiring.
2. Start the target app locally.
3. Run `node "<skill-dir>/scripts/ui-audit.mjs" --url <origin> --routes "..." --strict --json` (and `--states ./ui-states.json` for scripted multi-step result journeys).
4. Read `reports[]` and `functionalReports[]`, fix every failing rule, and re-run until `ok: true`.
