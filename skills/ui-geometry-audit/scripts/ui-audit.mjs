#!/usr/bin/env node
/**
 * Generic zero-dependency headless UI geometry, result-visibility, declared-state,
 * and non-Computer-Use adversarial functional auditor (CDP via Node 24 WebSocket).
 *
 * Default behavior (v0.3.0):
 * - Runs 14 geometry, occlusion, result-visibility & wiring checks across viewports/themes
 *   PLUS active adversarial functional verification on audited routes (real hardware clicks,
 *   hard-reload persistence, double-submit race, HTTP 500 fault injection, int64 drift, and
 *   dynamic modal geometry).
 * - Protects local dev databases by skipping destructive controls (delete/clear/logout/payment)
 *   unless --allow-destructive is explicitly passed.
 * - Supports declared --states journeys (click/fill/press/waitFor/expectVisible/expectHidden).
 * - Auto-discovers specs/*.{alang,alir,albc} when `alang` is installed locally, and optionally
 *   signs an Ed25519 Verifier Capability Token via --sign-token when all checks pass.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DEFAULT_STEP_TIMEOUT_MS, parseStates, runSteps } from './states.mjs';
import { buildVisibilityOptions } from './visibility.mjs';
import {
  ConfigError,
  delay,
  evaluatePageGeometry,
  findChrome,
  launchHeadlessBrowser,
  performFormLogin,
  waitForPageReady,
} from './lib/cdp-core.mjs';
import { installFunctionalHooks, runFunctionalAuditOnRoute } from './lib/functional-probe.mjs';
import { discoverAlangSpecs, issueAlangVerifierToken } from './lib/alang-bridge.mjs';
import { attachFixHints, buildHarness2JudgeVerdict } from './lib/remediation.mjs';

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`ui-audit: Node >= 24 is required (found ${process.version}).`);
  process.exit(2);
}

const HELP = `Usage:
  node ui-audit.mjs --url <origin> [options]

Mode Options (default: full geometry/visibility + active adversarial functional audit):
  --static-only           Run passive 14-rule geometry, visibility, occlusion & listener checks only
  --no-adversarial        Run static + active clicks & reload persistence (skip double-click/500-fault/fuzz)
  --max-steps <n>         Max interactive actions per route (default: 20)

Safety Guardrails (default: skips delete / clear-all / logout / payment controls):
  --allow-destructive     Click all controls including delete / clear / logout / payment buttons
  --deny-labels <csv>     Extra comma-separated control labels to skip during active clicking

Target, States & Result Visibility Options:
  --url <origin>          Target site origin (required, e.g. http://127.0.0.1:3000)
  --routes <csv>          Comma-separated paths (default: "/"; omitted when only --states is passed)
  --viewports <csv>       Comma-separated WxH list (default: "1280x800,390x844")
  --themes <csv>          Comma-separated themes: dark, light, auto (default: "dark,light")
  --all-combinations      Test every theme at every mobile viewport too
  --login-path <path>     Login route when --email/--password are set (default: "/sign-in")
  --email <email>         Optional sign-in email (or env UI_AUDIT_EMAIL)
  --password <password>   Optional sign-in password (or env UI_AUDIT_PASSWORD)
  --wait-ms <ms>          Post-load settle delay in ms (default: 400)
  --states <file.json>    Declared screen states: run steps (click/fill/press/waitFor/
                          expectVisible/expectHidden) first, then audit. Without --routes,
                          only the declared states are audited
  --step-timeout <ms>     Per-step timeout for --states steps in ms (default: 5000)
  --ignore-http <csv>     Comma-separated URL substrings ignored by HTTP status check
  --content <csv>         Selectors of content elements, replacing the default list
                          (.react-flow__node, tbody tr, [role="listitem"], article,
                          [data-audit-content])
  --empty <csv>           Extra selectors of empty-state elements (default: class or
                          data-testid holding "empty")
  --overlay-allow <csv>   Extra selectors of overlays that may cover content (default:
                          dialogs, menus, tooltips, status, React Flow controls)

Optional A-Lang Omega Integration (auto-detects specs/*.alang when alang is installed):
  --project-dir <dir>     Project root for auto-discovering specs/ and .alang-cas/ (default: cwd)
  --alang-spec <path>     Explicit .alang/.alir/.albc spec file or directory
  --alang-unit <name>     Optional default A-Lang rule/transform unit name
  --no-alang              Disable automatic specs/*.alang discovery
  --sign-token            Sign Ed25519 verifier CapabilityToken via alang when full audit passes
  --token-out <path>      Write signed CapabilityToken JSON to file (implies --sign-token)
  --verifier-key <arg>    Ed25519 keyfile path or priv_key hex (or env UGA_VERIFIER_KEY)
  --gates <csv>           Allowed verifier gate names (default: "ui_audit,browser_verified")
  --fencing <n>           Monotonic fencing token integer (default: 1)

Output Options:
  --json                  Output structured JSON report (with minimal CSS/DOM fixHints)
  --harness2-judge        Output compact screenshot-free Harness2 UI judge verdict JSON (0 vision tokens)
  --judge-out <path>      Write Harness2 UI judge verdict JSON to file
  --strict                Treat warnings (e.g. disabled buttons without hints) as errors
  --help                  Show this help`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}

function argVal(flag) {
  const idx = args.indexOf(flag);
  if (idx < 0) return undefined;
  const val = args[idx + 1];
  if (!val || val.startsWith('--')) {
    console.error(`ui-audit: ${flag} requires a value`);
    process.exit(2);
  }
  return val;
}

const rawUrl = argVal('--url');
if (!rawUrl) {
  console.error('ui-audit: --url <origin> is required.\n\n' + HELP);
  process.exit(2);
}
const origin = rawUrl.replace(/\/+$/, '');

// 宣告式畫面狀態（--states）
const statesFile = argVal('--states');
let states = [];
if (statesFile) {
  try {
    states = parseStates(readFileSync(statesFile, 'utf8'));
  } catch (err) {
    console.error(`ui-audit: --states ${statesFile}: ${err.message}`);
    process.exit(2);
  }
}
const stepTimeout = Number(argVal('--step-timeout') ?? String(DEFAULT_STEP_TIMEOUT_MS));
if (!Number.isFinite(stepTimeout) || stepTimeout <= 0) {
  console.error('ui-audit: --step-timeout must be a positive number of milliseconds');
  process.exit(2);
}

// 若指定 --states 且未額外傳 --routes，僅審查宣告的狀態（不額外掃描預設 "/"）
const routes = (argVal('--routes') ?? (statesFile ? '' : '/')).split(',').map((s) => s.trim()).filter(Boolean);
const auditTargets = [...routes.map((route) => ({ route, state: null })), ...states.map((state) => ({ route: state.route, state }))];
if (auditTargets.length === 0) {
  console.error('ui-audit: no routes or states specified');
  process.exit(2);
}

const viewports = (argVal('--viewports') ?? '1280x800,390x844')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((spec) => {
    const m = /^(\d+)x(\d+)$/.exec(spec);
    if (!m) {
      console.error(`ui-audit: invalid viewport "${spec}", expected WxH like 1280x800`);
      process.exit(2);
    }
    return { label: spec, width: Number(m[1]), height: Number(m[2]) };
  });
const themes = (argVal('--themes') ?? 'dark,light').split(',').map((s) => s.trim()).filter(Boolean);
const allCombinations = args.includes('--all-combinations');
const loginPath = argVal('--login-path') ?? '/sign-in';
const loginEmail = argVal('--email') ?? process.env.UI_AUDIT_EMAIL;
const loginPassword = argVal('--password') ?? process.env.UI_AUDIT_PASSWORD;
const waitMs = Number(argVal('--wait-ms') ?? '400');
const ignoreHttp = (argVal('--ignore-http') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const visibilityOptions = buildVisibilityOptions({
  content: argVal('--content'),
  empty: argVal('--empty'),
  overlayAllow: argVal('--overlay-allow'),
});

// 預設全套開啟（靜態幾何/可見度 + 主動因果功能 + 對抗壓力）；傳 --static-only 才退回純靜態模式
const staticOnly = args.includes('--static-only');
const functionalMode = !staticOnly && routes.length > 0;
const adversarialMode = functionalMode && !args.includes('--no-adversarial');
const maxSteps = Number(argVal('--max-steps') ?? '20');

// 預設開啟破壞性操作安全護欄，傳 --allow-destructive 才全點
const allowDestructive = args.includes('--allow-destructive');
const denyLabels = (argVal('--deny-labels') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// A-Lang Ω 自動偵測與選配 Verifier 簽章參數
const projectDir = resolve(argVal('--project-dir') ?? process.cwd());
const explicitAlangSpec = argVal('--alang-spec') ?? null;
const alangUnit = argVal('--alang-unit') ?? null;
const disableAlang = args.includes('--no-alang');
const tokenOutPath = argVal('--token-out') ?? null;
const signTokenRequested = Boolean(tokenOutPath) || args.includes('--sign-token');
const verifierKey = argVal('--verifier-key') ?? null;
const verifierGates = argVal('--gates') ?? 'ui_audit,browser_verified';
const verifierFencing = Number(argVal('--fencing') ?? '1');

const jsonMode = args.includes('--json');
const harness2JudgeMode = args.includes('--harness2-judge');
const judgeOutPath = argVal('--judge-out') ?? null;
const strict = args.includes('--strict');

if (!Number.isFinite(maxSteps) || maxSteps < 1) {
  console.error('ui-audit: --max-steps must be a positive integer');
  process.exit(2);
}
if (!Number.isFinite(verifierFencing) || verifierFencing < 1) {
  console.error('ui-audit: --fencing must be a positive integer');
  process.exit(2);
}
if (staticOnly && signTokenRequested) {
  console.error('ui-audit: --sign-token cannot be combined with --static-only (active functional verification is required).');
  process.exit(2);
}

const alangSpecs = discoverAlangSpecs({
  explicitSpec: explicitAlangSpec,
  projectDir,
  disabled: disableAlang,
});

const matrix = [];
for (const vp of viewports) {
  const isMobile = vp.width < 640;
  for (const theme of themes) {
    if (!allCombinations && isMobile && theme !== (themes.includes('dark') ? 'dark' : themes[0])) continue;
    matrix.push({ viewport: vp, theme });
  }
}

async function applyThemeAndViewport(cdp, viewport, theme, bootstrapRoute) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.width < 640,
  });

  if (theme === 'dark' || theme === 'light') {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: theme }],
    });
    const dest = bootstrapRoute.startsWith('http')
      ? bootstrapRoute
      : `${origin}${bootstrapRoute.startsWith('/') ? bootstrapRoute : `/${bootstrapRoute}`}`;
    await cdp.send('Page.navigate', { url: dest });
    await delay(300);
    await cdp.evalJsonSafe(`(() => {
      try { localStorage.setItem('theme', ${JSON.stringify(theme)}); } catch {}
      document.documentElement.classList.remove('light', 'dark');
      document.documentElement.classList.add(${JSON.stringify(theme)});
      document.documentElement.style.colorScheme = ${JSON.stringify(theme)};
    })()`);
  }
}

async function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.error('ui-audit: Chrome/Edge binary not found. Set UI_AUDIT_CHROME_BIN.');
    process.exit(2);
  }

  const session = await launchHeadlessBrowser({ chromeBin: chrome });
  const { cdp, cleanup } = session;

  try {
    let consoleErrors = [];
    let pageExceptions = [];
    let httpFailures = [];

    const offConsole = cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    const offException = cdp.on('Runtime.exceptionThrown', (p) => {
      pageExceptions.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'exception');
    });
    const offResponse = cdp.on('Network.responseReceived', (p) => {
      const st = p.response?.status ?? 0;
      const reqUrl = p.response?.url ?? '';
      if (reqUrl.includes('/favicon.ico')) return;
      if (ignoreHttp.some((sub) => reqUrl.includes(sub))) return;
      if (st >= 400) {
        httpFailures.push(`${st} ${reqUrl}`);
      }
    });

    if (loginEmail && loginPassword) {
      await performFormLogin(cdp, { origin, loginPath, email: loginEmail, password: loginPassword });
    }

    const reports = [];
    for (const { viewport, theme } of matrix) {
      await applyThemeAndViewport(cdp, viewport, theme, auditTargets[0].route);

      for (const { route, state } of auditTargets) {
        consoleErrors = [];
        pageExceptions = [];
        httpFailures = [];

        const dest = route.startsWith('http') ? route : `${origin}${route.startsWith('/') ? route : `/${route}`}`;
        await cdp.send('Page.navigate', { url: dest });
        await waitForPageReady(cdp, { waitMs, timeoutMs: 8000 });

        if (state) {
          const outcome = await runSteps(cdp, state.steps, { defaultTimeout: stepTimeout });
          if (!outcome.ok) {
            // 宣告狀態未達成，直接回報步驟錯誤並跳過該狀態之幾何檢查，避免誤報在錯畫面上
            reports.push({
              viewport: viewport.label,
              theme,
              route,
              state: state.name,
              scrollWidth: 0,
              innerWidth: viewport.width,
              errors: [{ rule: outcome.rule ?? 'state_step_failed', severity: 'error', detail: outcome.detail }],
              warnings: [],
            });
            continue;
          }
          await delay(waitMs);
        }

        const geom = await evaluatePageGeometry(cdp, theme, visibilityOptions);
        const allViolations = [...geom.violations];

        if (consoleErrors.length > 0 || pageExceptions.length > 0 || httpFailures.length > 0) {
          allViolations.push({
            rule: 'zero_runtime_errors',
            severity: 'error',
            detail: [...consoleErrors, ...pageExceptions, ...httpFailures].join(' | '),
          });
        }

        reports.push({
          viewport: viewport.label,
          theme,
          route,
          ...(state ? { state: state.name } : {}),
          scrollWidth: geom.scrollWidth,
          innerWidth: geom.innerWidth || viewport.width,
          errors: attachFixHints(allViolations.filter((v) => v.severity === 'error')),
          warnings: attachFixHints(allViolations.filter((v) => v.severity === 'warning')),
        });
      }
    }

    // 卸除靜態階段監聽器，避免干擾主動因果功能探針
    offConsole();
    offException();
    offResponse();

    const functionalReports = [];
    if (functionalMode) {
      await installFunctionalHooks(cdp);
      const desktopVp = viewports.find((v) => v.width >= 640) ?? viewports[0];
      const probeTheme = themes[0] ?? 'dark';
      await applyThemeAndViewport(cdp, desktopVp, probeTheme, routes[0]);

      for (const route of routes) {
        const funcRep = await runFunctionalAuditOnRoute(cdp, {
          origin,
          route,
          theme: probeTheme,
          waitMs: Math.min(waitMs, 300),
          ignoreHttp,
          maxSteps,
          adversarial: adversarialMode,
          allowDestructive,
          denyLabels,
          alangSpecs,
          alangUnit,
          visibilityOptions,
        });
        functionalReports.push({
          ...funcRep,
          errors: attachFixHints(funcRep.errors ?? []),
          warnings: attachFixHints(funcRep.warnings ?? []),
        });
      }
    }

    const staticErrors = reports.reduce((s, r) => s + r.errors.length, 0);
    const staticWarnings = reports.reduce((s, r) => s + r.warnings.length, 0);
    const funcErrors = functionalReports.reduce((s, r) => s + r.errors.length, 0);
    const funcWarnings = functionalReports.reduce((s, r) => s + r.warnings.length, 0);
    const totalErrors = staticErrors + funcErrors;
    const totalWarnings = staticWarnings + funcWarnings;
    const totalChecks = reports.length + functionalReports.length;
    const ok = totalErrors === 0 && (!strict || totalWarnings === 0);

    // 僅在完整驗證全數通過時，才簽發 A-Lang Verifier Ed25519 Capability Token
    let verifierToken = null;
    if (signTokenRequested && ok) {
      verifierToken = issueAlangVerifierToken({
        specPaths: alangSpecs,
        projectDir,
        verifierKey,
        gates: verifierGates,
        fencing: verifierFencing,
      });
      if (tokenOutPath) {
        const absOut = resolve(tokenOutPath);
        mkdirSync(dirname(absOut), { recursive: true });
        writeFileSync(absOut, JSON.stringify(verifierToken, null, 2) + '\n', 'utf8');
      }
    }

    const modeName = staticOnly ? 'static' : !functionalMode ? 'states' : adversarialMode ? 'adversarial' : 'functional';

    const judgeVerdict =
      harness2JudgeMode || judgeOutPath
        ? buildHarness2JudgeVerdict({
            ok,
            strict,
            mode: modeName,
            origin,
            checks: totalChecks,
            errors: totalErrors,
            warnings: totalWarnings,
            reports,
            functionalReports,
            alangSpecs,
          })
        : null;

    if (judgeVerdict && judgeOutPath) {
      const absJudgeOut = resolve(judgeOutPath);
      mkdirSync(dirname(absJudgeOut), { recursive: true });
      writeFileSync(absJudgeOut, JSON.stringify(judgeVerdict, null, 2) + '\n', 'utf8');
    }

    if (harness2JudgeMode && !jsonMode) {
      console.log(JSON.stringify(judgeVerdict, null, 2));
    } else if (jsonMode) {
      const payload = {
        ok,
        mode: modeName,
        strict,
        checks: totalChecks,
        errors: totalErrors,
        warnings: totalWarnings,
        reports,
      };
      if (functionalMode) {
        payload.functionalReports = functionalReports;
      }
      if (alangSpecs.length > 0) {
        payload.alangSpecs = alangSpecs;
      }
      if (verifierToken) {
        payload.verifierToken = verifierToken;
      }
      if (judgeVerdict) {
        payload.harness2Judge = judgeVerdict;
      }
      console.log(JSON.stringify(payload, null, 2));
    } else {
      for (const r of reports) {
        const tag = `${r.viewport} ${r.theme} ${r.route}` + (r.state ? ` state=${JSON.stringify(r.state)}` : '');
        if (r.errors.length === 0 && r.warnings.length === 0) {
          console.log(`ui-audit: ok  ${tag}`);
        } else {
          for (const e of r.errors) {
            console.error(`ui-audit: ERR ${tag} [${e.rule}] ${e.detail}`);
            if (e.fixHint) console.error(`          fix: ${e.fixHint}`);
          }
          for (const w of r.warnings) console.warn(`ui-audit: WRN ${tag} [${w.rule}] ${w.detail}`);
        }
      }
      for (const fr of functionalReports) {
        const tag = `${fr.mode} ${fr.route}`;
        const guardNote =
          fr.skippedDestructive?.length > 0
            ? ` [guarded: skipped ${fr.skippedDestructive.length} destructive control(s)]`
            : '';
        if (fr.errors.length === 0 && fr.warnings.length === 0) {
          console.log(`ui-audit: ok  ${tag} (${fr.actionsExecuted} actions)${guardNote}`);
        } else {
          for (const e of fr.errors) {
            console.error(`ui-audit: ERR ${tag} [${e.rule}] ${e.detail}`);
            if (e.fixHint) console.error(`          fix: ${e.fixHint}`);
          }
          for (const w of fr.warnings) console.warn(`ui-audit: WRN ${tag} [${w.rule}] ${w.detail}`);
          if (guardNote) console.log(`ui-audit: inf ${tag}${guardNote}`);
        }
      }
      if (verifierToken) {
        console.log(
          `ui-audit: TOKEN principal=${verifierToken.principal_kind} gates=${(verifierToken.allowed_gates ?? []).join(',')} pub_key=${verifierToken.pub_key}${tokenOutPath ? ` saved=${tokenOutPath}` : ''}`,
        );
      }
      console.log(`ui-audit: ${ok ? 'PASS' : 'FAIL'} (${totalChecks} checks, ${totalErrors} errors, ${totalWarnings} warnings)`);
    }

    process.exitCode = ok ? 0 : 1;
  } finally {
    await cleanup();
  }
}

main().catch((err) => {
  console.error(err instanceof ConfigError ? `ui-audit: ${err.message}` : `ui-audit: fatal error: ${err?.stack ?? err}`);
  process.exit(2);
});
