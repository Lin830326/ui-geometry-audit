#!/usr/bin/env node
/**
 * Generic zero-dependency headless UI geometry & UX invariant auditor (CDP via Node 24 WebSocket).
 * Works against any running web application (--url http://...) with Chrome/Edge installed locally.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_STEP_TIMEOUT_MS, parseStates, runSteps } from './states.mjs';
import { buildVisibilityExpression, buildVisibilityOptions } from './visibility.mjs';

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`ui-audit: Node >= 24 is required (found ${process.version}).`);
  process.exit(2);
}

const HELP = `Usage:
  node ui-audit.mjs --url <origin> [options]

Options:
  --url <origin>          Target site origin (required, e.g. http://127.0.0.1:3000)
  --routes <csv>          Comma-separated paths (default: "/")
  --viewports <csv>       Comma-separated WxH list (default: "1280x800,390x844")
  --themes <csv>          Comma-separated themes: dark, light, auto (default: "dark,light")
  --all-combinations      Test every theme at every mobile viewport too
  --login-path <path>     Login route when --email/--password are set (default: "/sign-in")
  --email <email>         Optional sign-in email (or env UI_AUDIT_EMAIL)
  --password <password>   Optional sign-in password (or env UI_AUDIT_PASSWORD)
  --wait-ms <ms>          Post-load settle delay in ms (default: 400)
  --states <file.json>    Declared screen states: run steps (click/fill/press/waitFor/
                          expectVisible/expectHidden) first, then audit. Without --routes,
                          only the states are audited
  --step-timeout <ms>     Per-step timeout for --states steps in ms (default: 5000)
  --ignore-http <csv>     Comma-separated URL substrings ignored by HTTP status check
  --content <csv>         Selectors of content elements, replacing the default list
                          (.react-flow__node, tbody tr, [role="listitem"], article,
                          [data-audit-content])
  --empty <csv>           Extra selectors of empty-state elements (default: class or
                          data-testid holding "empty")
  --overlay-allow <csv>   Extra selectors of overlays that may cover content (default:
                          dialogs, menus, tooltips, status, React Flow controls)
  --json                  Output structured JSON report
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
// With --states and no explicit --routes, audit only the declared states.
const routes = (argVal('--routes') ?? (statesFile ? '' : '/')).split(',').map((s) => s.trim()).filter(Boolean);
const auditTargets = [...routes.map((route) => ({ route, state: null })), ...states.map((state) => ({ route: state.route, state }))];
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
const jsonMode = args.includes('--json');
const strict = args.includes('--strict');

const matrix = [];
for (const vp of viewports) {
  const isMobile = vp.width < 640;
  for (const theme of themes) {
    if (!allCombinations && isMobile && theme !== (themes.includes('dark') ? 'dark' : themes[0])) continue;
    matrix.push({ viewport: vp, theme });
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A wrong option value found only once the page is loaded, such as a selector the browser rejects. */
class ConfigError extends Error {}

function findChrome() {
  const envBin = process.env.UI_AUDIT_CHROME_BIN ?? process.env.CHROME_BIN ?? process.env.AKASHIC_FACTORY_CHROME_BIN;
  if (envBin && existsSync(envBin)) return envBin;
  const candidates =
    process.platform === 'win32'
      ? [
          join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
          join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
          join(process.env.LOCALAPPDATA ?? '', 'Google\\Chrome\\Application\\chrome.exe'),
          join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
          join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
        : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const c of candidates) {
    if (c && (c.includes('/') || c.includes('\\') ? existsSync(c) : spawnSync('which', [c]).status === 0)) return c;
  }
  return null;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore already exited child
    }
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (err) => reject(new Error(`CDP socket failed: ${err?.message ?? 'error'}`)), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const slot = this.pending.get(msg.id);
        if (slot) {
          this.pending.delete(msg.id);
          if (msg.error) slot.reject(new Error(`${slot.method}: ${msg.error.message}`));
          else slot.resolve(msg.result);
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) for (const fn of set) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'Runtime.evaluate exception');
    }
    return res.result?.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore close failures
    }
  }
}

const AUDIT_EXPRESSION = `(theme) => {
  const violations = [];
  const add = (rule, severity, detail) => violations.push({ rule, severity, detail });
  const visible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // 1. Page-level horizontal overflow
  const docWidth = document.documentElement.scrollWidth;
  if (docWidth > window.innerWidth + 1) {
    add('no_horizontal_overflow', 'error', 'documentElement.scrollWidth=' + docWidth + ' > innerWidth=' + window.innerWidth);
  }

  // 2 & 3. Header collision, adjacent child overlap, breadcrumb readability
  const header = document.querySelector('header');
  if (header && visible(header)) {
    const children = [...header.children].filter(visible);
    for (let i = 0; i + 1 < children.length; i++) {
      const a = children[i].getBoundingClientRect();
      const b = children[i + 1].getBoundingClientRect();
      const sameBand = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
      if (sameBand && a.right > b.left + 1) {
        add('header_no_collision', 'error', 'Header child[' + i + '] right=' + Math.round(a.right) + ' overlaps child[' + (i + 1) + '] left=' + Math.round(b.left));
      }
    }
    const crumbsOl = header.querySelector('ol');
    if (crumbsOl && visible(crumbsOl)) {
      for (const li of crumbsOl.querySelectorAll('li')) {
        if (!visible(li)) continue;
        const r = li.getBoundingClientRect();
        const txt = (li.textContent || '').replace(/\\//g, '').trim();
        if (!txt) {
          add('breadcrumb_readable', 'error', 'Empty visible breadcrumb <li> detected');
        } else if (r.width < 12) {
          add('breadcrumb_readable', 'error', 'Visible breadcrumb "' + txt + '" crushed to width=' + Math.round(r.width) + 'px');
        }
      }
    }
  }

  // 4. Compact single-line select controls should not wrap vertically
  for (const sel of document.querySelectorAll('select')) {
    if (!visible(sel)) continue;
    const r = sel.getBoundingClientRect();
    if (r.height > 44) {
      add('no_control_wrap', 'error', 'Select #' + (sel.id || '?') + ' wrapped vertically (height=' + Math.round(r.height) + 'px)');
    }
  }

  // 5. Dark mode native date picker color-scheme check
  const darkActive = theme === 'dark' || (theme === 'auto' && (document.documentElement.classList.contains('dark') || matchMedia('(prefers-color-scheme: dark)').matches));
  if (darkActive) {
    for (const inp of document.querySelectorAll('input[type="date"]')) {
      if (!visible(inp)) continue;
      const cs = getComputedStyle(inp).colorScheme || '';
      if (!cs.includes('dark')) {
        add('dark_date_input_scheme', 'error', 'input[type="date"]#' + (inp.id || '?') + ' missing color-scheme: dark (got "' + cs + '")');
      }
    }
  }

  // 6. Sparse Recharts bar width check
  for (const bar of document.querySelectorAll('.recharts-bar-rectangle path')) {
    const svg = bar.closest('svg');
    if (!svg || !visible(svg)) continue;
    const br = bar.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    if (sr.width >= 200 && br.width > sr.width * 0.45) {
      add('sparse_bar_not_oversized', 'error', 'Bar width=' + Math.round(br.width) + 'px exceeds 45% of chart width=' + Math.round(sr.width) + 'px');
    }
  }

  // 7. Broken images
  for (const img of document.querySelectorAll('img')) {
    const style = getComputedStyle(img);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (img.complete && img.naturalWidth === 0) {
      add('no_broken_images', 'error', 'Broken image: ' + (img.currentSrc || img.getAttribute('src') || '?'));
    }
  }

  // 8. Unresolved i18n keys leaked into visible text
  const bodyText = document.body.innerText || '';
  const rawMatch = bodyText.match(/\\b(?:modules|shell|nav|errors|imports|approvals|signIn|common|pages)\\.[a-z][a-zA-Z0-9_]*\\.[a-z][a-zA-Z0-9_]*/);
  if (rawMatch) {
    add('no_raw_i18n_keys', 'error', 'Raw translation key visible: "' + rawMatch[0] + '"');
  }

  // 9. Disabled buttons inside main should carry an explanation hint
  const main = document.querySelector('main');
  if (main) {
    for (const btn of main.querySelectorAll('button[disabled]')) {
      if (!visible(btn)) continue;
      const label = (btn.textContent || '').trim();
      if (/^(上一頁|下一頁|Previous|Next)$/i.test(label)) continue;
      const hasHint = !!(btn.getAttribute('title') || btn.getAttribute('aria-label') || btn.getAttribute('aria-describedby'));
      if (!hasHint) {
        add('disabled_button_hint', 'warning', 'Disabled button "' + (label || '?') + '" has no title or aria-describedby hint');
      }
    }
  }

  // 10. Visible enabled controls must not be occluded by overlays/headers/siblings (elementFromPoint hit-test)
  const openDialogs = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter(visible);
  // Modal dialogs can nest: only the topmost one takes clicks, and its ::backdrop is hit at every point.
  const modalHit = document.querySelector('dialog:modal') ? document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) : null;
  const topModal = modalHit ? modalHit.closest('dialog:modal') : null;
  for (const el of document.querySelectorAll('button, a[href]')) {
    if (!visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (el.closest('[aria-hidden="true"]') || el.closest('[inert]')) continue;
    if (getComputedStyle(el).pointerEvents === 'none') continue;
    if (topModal ? !topModal.contains(el) : openDialogs.length > 0 && !openDialogs.some((d) => d.contains(el))) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 2 || cx > window.innerWidth - 2 || cy < 2 || cy > window.innerHeight - 2) continue;
    let clipped = false;
    let anc = el.parentElement;
    while (anc && anc !== document.body && anc !== document.documentElement) {
      const st = getComputedStyle(anc);
      if (/(hidden|clip|auto|scroll)/.test(st.overflowX + ' ' + st.overflowY)) {
        const ar = anc.getBoundingClientRect();
        if (cx < ar.left + 1 || cx > ar.right - 1 || cy < ar.top + 1 || cy > ar.bottom - 1) {
          clipped = true;
          break;
        }
      }
      anc = anc.parentElement;
    }
    if (clipped) continue;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || (hit !== el && !el.contains(hit))) {
      const label = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '?').trim().slice(0, 40);
      const blocker = hit
        ? hit.tagName.toLowerCase() + (typeof hit.className === 'string' && hit.className.trim() ? '.' + hit.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')
        : 'null';
      add('button_not_occluded', 'error', 'Occluded control "' + label + '" at (' + Math.round(cx) + ',' + Math.round(cy) + ') hit by <' + blocker + '>');
    }
  }

  // 11. Collect visible enabled controls lacking obvious href/form/ARIA/React wiring for CDP listener check
  const hasReactOrInlineHandler = (node) => {
    if (!node) return false;
    if (typeof node.onclick === 'function' || !!node.getAttribute?.('onclick')) return true;
    for (const k of Object.keys(node)) {
      if (!k.startsWith('__reactProps$')) continue;
      const p = node[k];
      if (!p || typeof p !== 'object') continue;
      for (const pk of Object.keys(p)) {
        if (/^on(Click|Press|PressStart|PressEnd|PointerDown|PointerUp|MouseDown|MouseUp|KeyDown|KeyUp|TouchStart|TouchEnd|Change)(Capture)?$/.test(pk) && typeof p[pk] === 'function') {
          return true;
        }
      }
    }
    return false;
  };
  const deadCandidates = [];
  for (const el of document.querySelectorAll('button, a')) {
    if (!visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (el.closest('[aria-hidden="true"]') || el.closest('[inert]')) continue;
    if (el.hasAttribute('data-audit-ignore-dead')) continue;
    let wired = false;
    if (el.tagName === 'A') {
      const rawHref = (el.getAttribute('href') || '').trim();
      wired = (!!rawHref && rawHref !== '#' && !/^javascript:/i.test(rawHref)) ||
        el.hasAttribute('download') ||
        hasReactOrInlineHandler(el) ||
        hasReactOrInlineHandler(el.parentElement);
    } else {
      const inForm = !!(el.form || el.closest('form'));
      const role = el.getAttribute('role') || '';
      const ariaInteractive =
        ['tab', 'switch', 'radio', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'combobox', 'checkbox'].includes(role) ||
        el.hasAttribute('aria-controls') ||
        el.hasAttribute('aria-haspopup') ||
        el.hasAttribute('aria-expanded') ||
        el.hasAttribute('popovertarget') ||
        el.hasAttribute('commandfor');
      let hasAncestorHandler = hasReactOrInlineHandler(el);
      let anc = el.parentElement;
      for (let depth = 0; !hasAncestorHandler && anc && depth < 2; depth += 1) {
        if (/^(BODY|MAIN|HEADER|NAV|ASIDE)$/.test(anc.tagName)) break;
        if (hasReactOrInlineHandler(anc)) hasAncestorHandler = true;
        anc = anc.parentElement;
      }
      wired = (inForm && (el.type === 'submit' || el.type === 'reset')) || ariaInteractive || hasAncestorHandler;
    }
    if (!wired) {
      const idx = deadCandidates.length;
      el.setAttribute('data-ui-audit-cand', String(idx));
      const label = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '?').trim().slice(0, 40);
      deadCandidates.push({ idx, tag: el.tagName.toLowerCase(), label });
    }
  }

  return {
    title: document.title,
    scrollWidth: docWidth,
    innerWidth: window.innerWidth,
    violations,
    deadCandidates,
  };
}`;

async function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.error('ui-audit: Chrome/Edge binary not found. Set UI_AUDIT_CHROME_BIN.');
    process.exit(2);
  }

  let browserProc = null;
  let cdp = null;
  const userDataDir = mkdtempSync(join(tmpdir(), 'agy-ui-audit-'));

  try {
    const browserArgs = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ];
    browserProc = spawn(chrome, browserArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
    const wsEndpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for DevTools WebSocket')), 12_000);
      let buf = '';
      browserProc.stderr.on('data', (chunk) => {
        buf += String(chunk);
        const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      browserProc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited early (${code}): ${buf.slice(0, 400)}`));
      });
    });

    const devUrl = new URL(wsEndpoint);
    const listResp = await fetch(`http://${devUrl.host}/json/list`);
    const targets = await listResp.json();
    const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('No inspectable page target exposed by headless browser');
    }

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('DOM.enable');

    let consoleErrors = [];
    let pageExceptions = [];
    let httpFailures = [];

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageExceptions.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'exception');
    });
    cdp.on('Network.responseReceived', (p) => {
      const st = p.response?.status ?? 0;
      const reqUrl = p.response?.url ?? '';
      if (reqUrl.includes('/favicon.ico')) return;
      if (ignoreHttp.some((sub) => reqUrl.includes(sub))) return;
      if (st >= 400) {
        httpFailures.push(`${st} ${reqUrl}`);
      }
    });

    if (loginEmail && loginPassword) {
      await cdp.send('Page.navigate', { url: `${origin}${loginPath}` });
      await delay(1000);
      const submitted = await cdp.evalJson(`(() => {
        const emailInp = document.querySelector('input[type="email"]');
        const passInp = document.querySelector('input[type="password"]');
        if (!emailInp || !passInp) return false;
        const setVal = (el, val) => {
          const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          d.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal(emailInp, ${JSON.stringify(loginEmail)});
        setVal(passInp, ${JSON.stringify(loginPassword)});
        const form = emailInp.closest('form');
        if (form) form.requestSubmit();
        return true;
      })()`);
      if (submitted) {
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
          const curPath = await cdp.evalJson('window.location.pathname');
          if (curPath && curPath !== loginPath) break;
          await delay(300);
        }
      }
    }

    const reports = [];
    for (const { viewport, theme } of matrix) {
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
        await cdp.send('Page.navigate', { url: `${origin}${auditTargets[0].route}` });
        await delay(300);
        await cdp.evalJson(`(() => {
          try { localStorage.setItem('theme', ${JSON.stringify(theme)}); } catch {}
          document.documentElement.classList.remove('light', 'dark');
          document.documentElement.classList.add(${JSON.stringify(theme)});
          document.documentElement.style.colorScheme = ${JSON.stringify(theme)};
        })()`);
      }

      for (const { route, state } of auditTargets) {
        consoleErrors = [];
        pageExceptions = [];
        httpFailures = [];

        const dest = route.startsWith('http') ? route : `${origin}${route.startsWith('/') ? route : `/${route}`}`;
        await cdp.send('Page.navigate', { url: dest });

        const loadDeadline = Date.now() + 8000;
        while (Date.now() < loadDeadline) {
          const ready = await cdp.evalJson(`(() => {
            if (document.readyState !== 'complete') return false;
            const txt = document.body?.innerText || '';
            return txt.trim().length > 0 && !txt.includes('載入中…') && !txt.includes('Loading...');
          })()`);
          if (ready) break;
          await delay(150);
        }
        await delay(waitMs);

        if (state) {
          const outcome = await runSteps(cdp, state.steps, { defaultTimeout: stepTimeout });
          if (!outcome.ok) {
            // The declared state was not reached, so auditing it would report on the wrong screen.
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

        const res = await cdp.evalJson(`(${AUDIT_EXPRESSION})(${JSON.stringify(theme)})`);
        const allViolations = [...(res?.violations ?? [])];
        const seen = await cdp.evalJson(buildVisibilityExpression(visibilityOptions));
        if (seen?.configError) throw new ConfigError(seen.configError);
        allViolations.push(...(seen?.violations ?? []));
        if ((res?.deadCandidates?.length ?? 0) > 0) {
          for (const cand of res.deadCandidates) {
            let wiredByDomListener = false;
            let objectId = null;
            try {
              const evalObj = await cdp.send('Runtime.evaluate', {
                expression: `document.querySelector(${JSON.stringify(`[data-ui-audit-cand="${cand.idx}"]`)})`,
                returnByValue: false,
              });
              objectId = evalObj?.result?.objectId ?? null;
              if (objectId) {
                const { listeners = [] } = await cdp.send('DOMDebugger.getEventListeners', { objectId, depth: 1 });
                wiredByDomListener = listeners.some((l) =>
                  ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'keydown'].includes(l.type),
                );
              }
            } finally {
              if (objectId) {
                await cdp.send('Runtime.releaseObject', { objectId }).catch(() => {});
              }
            }
            if (!wiredByDomListener) {
              allViolations.push({
                rule: 'no_dead_controls',
                severity: 'error',
                detail: `Unwired control <${cand.tag}> "${cand.label}" has no href, form submit, ARIA control, React handler, or DOM click listener`,
              });
            }
          }
          await cdp.evalJson('document.querySelectorAll("[data-ui-audit-cand]").forEach(e => e.removeAttribute("data-ui-audit-cand"))');
        }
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
          scrollWidth: res?.scrollWidth ?? 0,
          innerWidth: res?.innerWidth ?? viewport.width,
          errors: allViolations.filter((v) => v.severity === 'error'),
          warnings: allViolations.filter((v) => v.severity === 'warning'),
        });
      }
    }

    const totalErrors = reports.reduce((s, r) => s + r.errors.length, 0);
    const totalWarnings = reports.reduce((s, r) => s + r.warnings.length, 0);
    const ok = totalErrors === 0 && (!strict || totalWarnings === 0);

    if (jsonMode) {
      console.log(JSON.stringify({ ok, strict, checks: reports.length, errors: totalErrors, warnings: totalWarnings, reports }, null, 2));
    } else {
      for (const r of reports) {
        const tag = `${r.viewport} ${r.theme} ${r.route}` + (r.state ? ` state=${JSON.stringify(r.state)}` : '');
        if (r.errors.length === 0 && r.warnings.length === 0) {
          console.log(`ui-audit: ok  ${tag}`);
        } else {
          for (const e of r.errors) console.error(`ui-audit: ERR ${tag} [${e.rule}] ${e.detail}`);
          for (const w of r.warnings) console.warn(`ui-audit: WRN ${tag} [${w.rule}] ${w.detail}`);
        }
      }
      console.log(`ui-audit: ${ok ? 'PASS' : 'FAIL'} (${reports.length} checks, ${totalErrors} errors, ${totalWarnings} warnings)`);
    }

    process.exitCode = ok ? 0 : 1;
  } finally {
    cdp?.close();
    killTree(browserProc);
    await delay(100);
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
    } catch {
      // Chrome on Windows may briefly hold a temp profile handle; ignore EPERM.
    }
  }
}

main().catch((err) => {
  console.error(err instanceof ConfigError ? `ui-audit: ${err.message}` : `ui-audit: fatal error: ${err?.stack ?? err}`);
  process.exit(2);
});
