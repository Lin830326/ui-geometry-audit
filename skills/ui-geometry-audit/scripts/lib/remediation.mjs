/**
 * Deterministic minimal CSS/DOM remediation hints and Harness² screenshot-free
 * UI judge verdict formatting (zero dependencies, Node >= 24).
 */

import { createHash } from 'node:crypto';

const DEFAULT_FIX_HINTS = {
  no_horizontal_overflow:
    'Find the widest child overflowing the viewport and apply max-width: 100%, min-width: 0 on flex/grid children, or wrap wide tables/charts in overflow-x: auto.',
  header_no_collision:
    'Give header children flex-shrink / min-width: 0, add gap, or move secondary actions into a responsive overflow menu.',
  breadcrumb_readable:
    'Ensure breadcrumb items have non-empty text and flex-shrink: 0 (or truncate only intermediate items with a >= 12px min-width).',
  no_control_wrap:
    'Set white-space: nowrap, min-width, or a compact height <= 44px on <select> controls so labels do not wrap across lines.',
  dark_date_input_scheme:
    'Add color-scheme: dark on :root.dark or input[type="date"] so native picker icons remain visible in dark mode.',
  sparse_bar_not_oversized:
    'Set maxBarSize (e.g. 48-64px) on Recharts <Bar> so single-row datasets do not stretch past 45% of the chart width.',
  no_broken_images:
    'Fix the broken image src/path or provide a valid fallback asset so img.naturalWidth > 0.',
  no_raw_i18n_keys:
    'Add the missing translation key to the active locale bundle and ensure fallback locale resolution is wired.',
  zero_runtime_errors:
    'Resolve the console.error, uncaught exception, or failed HTTP >= 400 request before shipping.',
  disabled_button_hint:
    'Add a title, aria-label, or aria-describedby explaining why the button is disabled.',
  button_not_occluded:
    'Increase the control z-index, add scroll-padding/padding-top below sticky headers, or dismiss overlapping overlays.',
  no_dead_controls:
    'Wire a real href, form submit handler, ARIA state control, or click event listener — or remove the dead control.',
  no_empty_with_content:
    'Conditionally unmount or hide the empty-state placeholder once items.length > 0.',
  content_not_covered:
    'Dismiss or reposition the covering overlay, or pass --overlay-allow for intentional floating chrome.',
  floating_layer_not_clipped:
    'Remove overflow: hidden/clip from clipping ancestors, raise the menu z-index above sticky/fixed headers, or render the floating menu in a top-level portal / Popover API layer.',
  dead_interaction_noop:
    'Attach a real state mutation, navigation, or API handler to the clicked control (avoid empty handlers or stale closures).',
  silent_error_swallow:
    'Check !res.ok and surface a visible role="alert" / aria-live error message when requests fail.',
  false_success_on_error:
    'Guard optimistic success toasts behind if (!res.ok) throw / rollback so HTTP 500 responses never display "Saved!" or "Success".',
  ephemeral_state_evaporation:
    'Persist mutations to backend storage or durable browser storage so state survives a hard cache-bypassing reload.',
  double_submit_race:
    'Disable the submit button while a request is in flight and attach an Idempotency-Key header on mutating endpoints.',
  functional_runtime_crash:
    'Fix the uncaught runtime exception or blank-screen render crash triggered during interaction/navigation.',
  dynamic_geometry_regression:
    'Audit modal/drawer/tab open states and long text inputs for overflow, occlusion, or clipping regressions.',
  int64_precision_drift:
    'Serialize 64-bit IDs (e.g. Snowflake IDs > Number.MAX_SAFE_INTEGER) as strings in JSON APIs instead of JS numbers.',
  expect_visible_failed:
    'Ensure the expected element mounts in the active viewport/layer without being hidden behind [inert] or a modal.',
  expect_hidden_failed:
    'Ensure the dismissed element actually unmounts or gains hidden/display:none after the step.',
};

export function getFixHint(violation) {
  if (!violation || typeof violation !== 'object') return '';
  if (typeof violation.fixHint === 'string' && violation.fixHint.trim()) {
    return violation.fixHint.trim();
  }
  const rule = String(violation.rule ?? '');
  if (DEFAULT_FIX_HINTS[rule]) return DEFAULT_FIX_HINTS[rule];
  if (rule.startsWith('alang_domain_')) {
    return 'Align the UI/API calculation or state transition with the compiled specs/*.alang invariant and re-run alang check --z3 --strict.';
  }
  return 'Inspect the failing element/route geometry and runtime handler, apply the minimal fix, and re-run ui-geometry-audit --strict.';
}

export function attachFixHints(violations) {
  if (!Array.isArray(violations)) return [];
  return violations.map((v) => ({
    ...v,
    fixHint: getFixHint(v),
  }));
}

/**
 * Build a strictly typed, zero-vision-token verdict compatible with google-research/harness2
 * external judge/script verification loops (strict boolean `passed`, finite numeric `score` in [0, 1],
 * compact actionable failures with CSS/DOM fixHints, and deterministic SHA-256 evidence digest).
 */
export function buildHarness2JudgeVerdict({
  ok,
  strict,
  mode,
  origin,
  checks,
  errors,
  warnings,
  reports = [],
  functionalReports = [],
  alangSpecs = [],
}) {
  const failures = [];
  for (const r of reports) {
    const scope = `${r.viewport} ${r.theme}` + (r.state ? ` state=${r.state}` : '');
    for (const e of r.errors ?? []) {
      failures.push({
        scope,
        route: r.route,
        rule: e.rule,
        severity: e.severity ?? 'error',
        detail: e.detail,
        fixHint: getFixHint(e),
      });
    }
    if (strict) {
      for (const w of r.warnings ?? []) {
        failures.push({
          scope,
          route: r.route,
          rule: w.rule,
          severity: 'error',
          detail: w.detail,
          fixHint: getFixHint(w),
        });
      }
    }
  }
  for (const fr of functionalReports) {
    const scope = `functional:${fr.mode}`;
    for (const e of fr.errors ?? []) {
      failures.push({
        scope,
        route: fr.route,
        rule: e.rule,
        severity: e.severity ?? 'error',
        detail: e.detail,
        fixHint: getFixHint(e),
      });
    }
    if (strict) {
      for (const w of fr.warnings ?? []) {
        failures.push({
          scope,
          route: fr.route,
          rule: w.rule,
          severity: 'error',
          detail: w.detail,
          fixHint: getFixHint(w),
        });
      }
    }
  }

  const totalChecks = Math.max(1, Number(checks) || 1);
  const effectiveFailCount = failures.length;
  // Strictly bounded finite score in [0.0, 1.0]: 1.0 only when passed === true
  const rawScore = ok ? 1.0 : Math.max(0, Math.min(0.95, 1 - effectiveFailCount / (totalChecks + effectiveFailCount)));
  const score = Math.round(rawScore * 10000) / 10000;

  const corePayload = {
    schema: 'harness2.ui_judge.v1',
    verdict: ok ? 'PASS' : 'FAIL',
    passed: Boolean(ok),
    score,
    visionTokensUsed: 0,
    mode,
    strict: Boolean(strict),
    origin,
    checks: Number(checks) || 0,
    errors: Number(errors) || 0,
    warnings: Number(warnings) || 0,
    alangSpecsCount: alangSpecs.length,
    failures,
  };

  const evidenceSha256 = createHash('sha256')
    .update(JSON.stringify(corePayload), 'utf8')
    .digest('hex');

  return {
    ...corePayload,
    evidenceSha256,
  };
}
