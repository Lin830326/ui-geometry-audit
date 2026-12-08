---
name: ui-geometry-audit
description: >-
  Run a screenshot-free headless browser DOM geometry, responsive layout, theme contrast,
  chart sizing, hit-test occlusion, covered content, empty states left next to content, results that never reach the screen,
  dead-control wiring, and runtime error check against any running web app before declaring UI work done.
  Use proactively after editing frontend layouts, headers, charts, themes, forms, or i18n text,
  or when the user asks to verify UI/UX automatically without manual screenshots. Recommended alongside /graphify for full static + runtime verification.
---

# UI Geometry & UX Audit (`ui-geometry-audit`)

Verify UI/UX quality programmatically through **mathematical DOM coordinates (`getBoundingClientRect`), CSS `color-scheme`, hit-testing (`elementFromPoint`), CDP event listener inspection, and browser runtime telemetry** instead of relying on manual visual inspection or screenshots.

Zero external npm dependencies: runs on **Node >= 24** (`WebSocket`, `fetch`) + local headless Chrome/Edge via CDP.

---

## Recommended Pairing: `/graphify` (Static + Runtime Verification)

This skill works standalone with zero extra dependencies, and pairs best with **`/graphify` (`--directed`)** when auditing multi-page web apps or unfamiliar codebases:

1. **Layer 1 — Static Wiring (`/graphify . --directed`)** *(optional, when `graphify` is available)*
   - Build or query a directed knowledge graph first to map component -> handler -> API helper -> backend controller/route paths, spot orphan endpoints/controls, and identify high-connectivity God Nodes without opening a browser.
2. **Layer 2 — Runtime Geometry & Live Control Probing (`ui-geometry-audit --strict`)**
   - Launch the running app in headless Chrome/Edge via CDP to verify real rendered geometry, dark/light theme behavior, sparse chart proportions, `button_not_occluded` (`elementFromPoint`), `no_dead_controls` (React props + native DOM listeners), and zero runtime/HTTP failures.

In short: `/graphify` verifies the **static circuit diagram**, while `ui-geometry-audit` verifies **live layout physics, occlusion, and real click wiring**.

---

## When to Run

- After implementing or changing frontend pages, headers, sidebars, tables, forms, modals, charts, dark/light themes, or i18n strings.
- Before claiming any frontend change is finished, alongside unit tests and typechecks.
- If the project itself provides a project-specific audit script (for example `node tools/ui-audit.mjs`), run that project script as well because it may include custom 4-state mock fixtures.

---

## Quick Usage

Start your local frontend server (dev or built app), then point [scripts/ui-audit.mjs](./scripts/ui-audit.mjs) at it:

```bash
# Audit home and key routes across desktop (1280x800 dark/light) + mobile (390x844 dark)
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/dashboard,/settings" \
  --strict

# JSON output for automated fix loops
node "<skill-dir>/scripts/ui-audit.mjs" \
  --url http://127.0.0.1:3000 \
  --routes "/,/settings" \
  --json
```

> **Windows Node 24 note**: If default `node` on `PATH` is older than 24, prepend the Node 24 binary directory (or run via `pnpm exec node ...` in a Node 24 workspace).

### Optional Authentication & Flags

- `--login-path <path>` + `--email <email>` + `--password <pw>` (or env `UI_AUDIT_EMAIL` / `UI_AUDIT_PASSWORD`): logs in first on HTML form apps before auditing protected routes.
- `--themes auto`: keeps the app's own theme logic untouched instead of forcing `dark` and `light`.
- `--ignore-http <csv>`: comma-separated substrings for external/optional URLs (e.g., third-party widgets) to ignore in HTTP `>= 400` detection.
- `--wait-ms <ms>`: settle delay after load before reading coordinates (default `400`).
- `--states <file.json>` + `--step-timeout <ms>`: audit screens that only exist after interaction (see below).

---

## Declared Screen States (`--states`)

The audit never clicks on its own, so dialogs, menus, and inactive tabs are invisible to it. When the change you made lives behind an interaction, write a states file and pass `--states`. Each state's steps are replayed first, then all checks run on the resulting screen.

```bash
node "<skill-dir>/scripts/ui-audit.mjs"   --url http://127.0.0.1:3000   --states ./ui-states.json --strict
```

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
| `expectVisible` | `{ "expectVisible": <target> }` | Passes when a match is rendered and the user can reach it: not behind a modal (`dialog:modal`, `[aria-modal="true"]`) and not inside `[inert]`. Polls until the step timeout |
| `expectHidden` | `{ "expectHidden": <target> }` | Passes when no match is visible, for example `#chat[open]` after the chat must have closed. Polls until the step timeout |

- `<target>` is a CSS selector string, or `{ "role": "...", "name": "..." }`. `role` matches the explicit `role` attribute or the element's implicit role (`button`, `link`, `textbox`, `combobox`, `checkbox`, `radio`, `tab`, `dialog`, `heading`, ...). `name` is optional and must equal the whitespace-normalised `aria-label`, `aria-labelledby` text, `<label>` text, or text content.
- Every step has a timeout: `5000` ms by default, changed for all steps with `--step-timeout <ms>` or for one step with `"timeout": <ms>`.
- Each state is audited at every viewport x theme combination with all checks. Text lines carry `state="<name>"`; JSON reports carry `"state": "<name>"`.
- If a step fails (element missing, hidden, disabled, or timed out), that state records one `state_step_failed` error naming the step number and selector, the audit of that state is skipped, and the next state runs:
  `ERR 1280x800 dark / state="broken" [state_step_failed] Step 2/2 (click selector "#does-not-exist") failed: element not found within 500ms`
- An unmet `expectVisible` / `expectHidden` is reported as `expect_visible_failed` / `expect_hidden_failed`, so "the script did not get there" (`state_step_failed`) and "the screen is wrong" read differently:
  `ERR 1280x800 light /results state="preview" [expect_visible_failed] Step 6/6 (expectVisible selector "#preview-panel") failed: element is rendered but covered by the modal <dialog#chat> within 5000ms`
- With `--states` and no `--routes`, only the declared states are audited. Pass `--routes` as well to also audit plain page loads.
- A malformed states file exits with code `2` before the browser starts. State names must be unique.
- Not supported: hover, drag, file upload, key combinations (`Ctrl+A`), iframes, shadow DOM, and native `alert`/`confirm` dialogs.

A working example is in [examples/states.example.json](./examples/states.example.json); `node "<skill-dir>/examples/serve-demo.mjs" 4173` serves the matching demo page. [examples/results.example.json](./examples/results.example.json) does the same for a result made in a chat dialog (`/results`; add `?bug=empty`, `modal`, `orphan` or `inert` to see each rule fail).

---

## What It Verifies Automatically

1. **`no_horizontal_overflow`**: `documentElement.scrollWidth <= window.innerWidth + 1` on both desktop and mobile (`390x844`).
2. **`header_no_collision`**: `<header>` direct visible children (e.g., `<ol>` breadcrumbs vs right action toolbar) never overlap horizontally.
3. **`breadcrumb_readable`**: visible breadcrumb items keep non-empty text and `width >= 12px` (never crushed to `0px`).
4. **`no_control_wrap`**: visible `<select>` controls stay compact (`height <= 44px`, catching label text wrapping onto multiple lines).
5. **`dark_date_input_scheme`**: visible `input[type="date"]` elements in dark mode resolve `colorScheme` containing `dark` so native picker icons stay visible.
6. **`sparse_bar_not_oversized`**: Recharts `<Bar>` bars never exceed `45%` of SVG width on single-day/sparse datasets.
7. **`no_broken_images`**: visible `<img>` elements loaded cleanly (`naturalWidth > 0`).
8. **`no_raw_i18n_keys`**: no unresolved multi-segment translation keys leaked into visible text.
9. **`zero_runtime_errors`**: zero `console.error`, uncaught JS exceptions, or unexpected HTTP `>= 400` responses.
10. **`disabled_button_hint`** *(warning; error with `--strict`)*: disabled buttons in `<main>` (excluding pagination) must expose `title`, `aria-label`, or `aria-describedby` explaining why they are disabled.
11. **`button_not_occluded`**: hit-tests the center of every visible, enabled, unclipped `<button>` and `<a href>` with `document.elementFromPoint(cx, cy)` to ensure no sticky header, overlay, or sibling covers it.
12. **`no_dead_controls`**: verifies visible, enabled `<button>` and `<a>` elements have real wiring (`href`, form `submit`/`reset` inside `<form>`, interactive ARIA role/attributes, inline/React `__reactProps$` handlers, or native DOM event listeners inspected via CDP `DOMDebugger.getEventListeners`).
13. **`no_empty_with_content`**: an empty-state element (class or `data-testid` holding `empty`, plus `--empty <csv>`) must not be visible while its parent holds content elements. Catches "No devices yet" left on a canvas that now shows devices. Opt out with `data-audit-ignore-empty`.
14. **`content_not_covered`**: a content element must not be painted over by an overlay at 2 or more of 5 sample points. It reads the browser's own paint order with `elementsFromPoint` while pointer events are forced on and `inert` is lifted, so overlays with `pointer-events: none` or `inert` are found; `button_not_occluded` cannot see those. Only an overlay that paints counts (opaque background, background image, backdrop filter, `<img>`, `<video>`); a transparent wrapper does not.

### Content, empty states and legal overlays

- `--content <csv>` replaces the content list. Default: `.react-flow__node, tbody tr, [role="listitem"], article, [data-audit-content]`. Give the selectors of what the user came to see: nodes, rows, cards, chart marks.
- `--empty <csv>` adds empty-state selectors.
- `--overlay-allow <csv>` adds overlays that may cover content by design (a legend, a summary card at low zoom, a floating button). Built in: open dialogs, `[role="dialog|alertdialog|menu|listbox|tooltip|alert|status"]`, open popovers, React Flow controls, minimap and panels. Sticky elements and fixed bars at a screen edge are skipped. Nothing is allowed because its name holds `empty`.
- A selector must not hold a comma of its own (`:is(a, b)`). A selector the browser rejects exits with code `2`.
- With a modal open, rules 13 and 14 look only inside the topmost modal: the page behind it is inert.
- Not seen by rule 14: content outside the viewport, overlays drawn by SVG, `<canvas>` or `::before`/`::after`, and one content element lying over another.

---

## Results made in a dialog, drawer or tab (orphan results, unbacked claims)

A chat, a wizard or an import dialog often makes something that is shown somewhere else: a proposal on a canvas, a row in a table, a file in a list. Three things go wrong, and no geometry check finds the first two unless the states file says what the user must end up seeing:

| Gap | Example | What finds it |
|---|---|---|
| Claim without a result | The AI says "created" but nothing was made | The page must show a count that comes from the tool calls, not from the AI text (for example "made 1 proposal"). Assert it with `expectVisible` |
| Result without an entry | The chat is minimised and nothing on the page points to the pending result | `expectVisible` on the entry after the container is closed |
| Result behind the container | "Open preview" changes the canvas but the modal chat stays on top | `expectHidden` on the open container, then `expectVisible` on the result |
| Result under an overlay | The preview is drawn, with the empty-state card still on top | Rules 13 and 14, once the state is reached |

When a change touches anything made inside a closable container, the states file MUST hold, for each such result:

1. The steps that make the result (against a mock backend when it needs an AI or a slow job).
2. The step that leaves the container the way a user does: the action that shows the result, and also plain closing (minimise, Esc).
3. `expectHidden` on the open container when the action is meant to close it.
4. `expectVisible` on the result, or on the entry that leads to it, in the main page.
5. Each path that opens the result twice in a row (a second result while the first is still shown): state that goes from "open" to "open" does not fire effects keyed on the change.

```json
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
```

The checks only cover the journeys written down. A journey nobody wrote is not checked.

---

## 4-State UI Verification Checklist

When auditing a UI screen, make sure your test data or mock responses exercise all 4 edge states:

1. **0-row empty state**: Empty wording is honest (never reassuringly claims everything succeeded when nothing exists).
2. **1-row sparse state**: Charts (bar width `maxBarSize`, single-point line dots) look intentional rather than oversized or invisible.
3. **Long text / UUID state**: Tables clip/truncate long IDs cleanly (`truncate` + `title`) without triggering `no_horizontal_overflow`.
4. **Narrow mobile + Dark mode**: Checked cleanly by default (`390x844` + `dark`).

---

## Closed-Loop Workflow

1. *(Optional, for structural review)* Run `/graphify . --directed` to map button handlers -> frontend API calls -> backend routes.
2. Start the app locally (or use `--url`).
3. Run `ui-audit.mjs --strict --json`.
4. If `ok: false`, read each `{ route, state?, viewport, theme, errors[], warnings[] }`, fix the CSS/component/handler/i18n bug, and re-run until `ok: true`.
