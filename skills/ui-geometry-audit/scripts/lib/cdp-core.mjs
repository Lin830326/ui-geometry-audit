/**
 * 共用無頭瀏覽器 CDP 核心與靜態幾何/接線檢核基礎模組（零外部依賴，Node >= 24）。
 * 提供 Chrome/Edge 偵測、多工 CDP WebSocket 客戶端、硬體級輸入派發與 12 項幾何不變量檢查。
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVisibilityExpression } from '../visibility.mjs';

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 頁面載入後才發現的錯誤設定值（例如瀏覽器拒絕的無效 CSS 選擇器）。 */
export class ConfigError extends Error {}

/**
 * 依作業系統尋找本機 Google Chrome 或 Microsoft Edge 執行檔。
 */
export function findChrome() {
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
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const c of candidates) {
    if (c && (c.includes('/') || c.includes('\\') ? existsSync(c) : spawnSync('which', [c]).status === 0)) {
      return c;
    }
  }
  return null;
}

/**
 * 跨平台終止瀏覽器子程序樹，避免 Windows 上殘留背景程序鎖住暫存目錄。
 */
export function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // 子程序可能已結束，安全忽略
    }
  }
}

/**
 * 多工原生 CDP WebSocket 客戶端。
 * 內建單一指令逾時保護、斷線自動 reject 所有待回應請求，以及硬體級輸入事件派發。
 */
export class CdpClient {
  constructor(wsUrl, defaultTimeoutMs = 15_000) {
    this.ws = new WebSocket(wsUrl);
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket open timed out')), 10_000);
      this.ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      this.ws.addEventListener(
        'error',
        (err) => {
          clearTimeout(timer);
          reject(new Error(`CDP socket failed: ${err?.message ?? 'error'}`));
        },
        { once: true },
      );
    });

    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const [, slot] of this.pending.entries()) {
        clearTimeout(slot.timer);
        slot.reject(new Error(`CDP socket closed while awaiting ${slot.method}`));
      }
      this.pending.clear();
    });

    this.ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.id) {
        const slot = this.pending.get(msg.id);
        if (slot) {
          this.pending.delete(msg.id);
          clearTimeout(slot.timer);
          if (msg.error) slot.reject(new Error(`${slot.method}: ${msg.error.message}`));
          else slot.resolve(msg.result);
        }
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of [...set]) {
            try {
              fn(msg.params, msg.sessionId);
            } catch {
              // 隔離單一事件監聽器例外，避免中斷 CDP 訊息迴圈
            }
          }
        }
      }
    });
  }

  /**
   * 訂閱 CDP 事件並回傳取消訂閱函式。
   */
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => {
      this.listeners.get(method)?.delete(fn);
    };
  }

  send(method, params = {}, timeoutMs = this.defaultTimeoutMs) {
    if (this.closed) {
      return Promise.reject(new Error(`CDP socket already closed before sending ${method}`));
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command timed out after ${timeoutMs}ms: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evalJson(expression, timeoutMs = this.defaultTimeoutMs) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
    );
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'Runtime.evaluate exception');
    }
    return res.result?.value;
  }

  /**
   * 在頁面切換或重新載入期間安全執行 JS 運算式：遇到 V8 Execution Context 重建時自動重試。
   */
  async evalJsonSafe(expression, { retries = 6, retryDelayMs = 120, timeoutMs = 10_000 } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await this.evalJson(expression, timeoutMs);
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message ?? err);
        const transient =
          msg.includes('Execution context was destroyed') ||
          msg.includes('Cannot find context') ||
          msg.includes('Inspected target navigated or closed') ||
          msg.includes('Promise was collected');
        if (!transient || attempt === retries) throw err;
        await delay(retryDelayMs);
      }
    }
    throw lastErr;
  }

  /**
   * 透過 CDP Input 域派發真實硬體管線點擊事件，完整觸發 z-index 命中、pointer/mouse 與合成事件鏈。
   */
  async dispatchHardwareClick(x, y) {
    const rx = Math.round(x * 10) / 10;
    const ry = Math.round(y * 10) / 10;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rx, y: ry, button: 'none' });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rx, y: ry, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rx, y: ry, button: 'left', clickCount: 1 });
  }

  /**
   * 在極短間隔（預設 10ms）連續派發兩次硬體點擊，用以偵測未加防連點鎖或缺少 Idempotency-Key 的競態問題。
   */
  async dispatchDoubleFireClick(x, y, gapMs = 10) {
    await Promise.all([
      this.dispatchHardwareClick(x, y),
      delay(gapMs).then(() => this.dispatchHardwareClick(x, y)),
    ]);
  }

  /**
   * 針對表單控制項填入指定測試值（支援 text/number/email/date/textarea/select/checkbox/radio）。
   */
  async fillControlValue(control, value) {
    if (!control || control.inputType === 'file' || control.readOnly) return;
    if (control.tag === 'select') {
      await this.evalJsonSafe(`(() => {
        const el = document.querySelector(${JSON.stringify(`[data-uga-field="${control.fieldIndex}"]`)});
        if (!el) return false;
        const opt = [...el.options].find((o) => !o.disabled && o.value !== '') || el.options[0];
        if (!opt) return false;
        el.value = ${JSON.stringify(String(value))} || opt.value;
        if (el.selectedIndex < 0) el.value = opt.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      return;
    }

    if (control.inputType === 'checkbox' || control.inputType === 'radio') {
      await this.dispatchHardwareClick(control.cx, control.cy);
      return;
    }

    if (control.inputType === 'date' || control.inputType === 'time' || control.inputType === 'datetime-local') {
      await this.evalJsonSafe(`(() => {
        const el = document.querySelector(${JSON.stringify(`[data-uga-field="${control.fieldIndex}"]`)});
        if (!el) return false;
        const proto = HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, ${JSON.stringify(String(value))});
        else el.value = ${JSON.stringify(String(value))};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      return;
    }

    // 一般文字與數值輸入欄位：真實點擊聚焦 -> 全選清空 -> Input.insertText 注入 -> 觸發 change
    await this.dispatchHardwareClick(control.cx, control.cy);
    const selectAllModifier = process.platform === 'darwin' ? 4 : 2; // Meta on macOS, Ctrl elsewhere
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: selectAllModifier });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 0 });
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace' });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace' });
    const strVal = String(value);
    if (strVal.length > 0) {
      await this.send('Input.insertText', { text: strVal });
    }
    // 確保受控元件與未監聽 insertText 的框架亦收到 change/blur
    await this.evalJsonSafe(`(() => {
      const el = document.querySelector(${JSON.stringify(`[data-uga-field="${control.fieldIndex}"]`)});
      if (!el) return false;
      if (el.value !== ${JSON.stringify(strVal)}) {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, ${JSON.stringify(strVal)});
        else el.value = ${JSON.stringify(strVal)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  }

  close() {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // 忽略關閉競態
    }
  }
}

/**
 * 啟動獨立無頭 Chrome/Edge 並建立已啟用核心 CDP 域的連線，回傳清理函式。
 */
export async function launchHeadlessBrowser({ chromeBin = findChrome() } = {}) {
  if (!chromeBin) {
    throw new Error('Chrome/Edge binary not found. Set UI_AUDIT_CHROME_BIN.');
  }
  const userDataDir = mkdtempSync(join(tmpdir(), 'agy-ui-audit-'));
  let browserProc = null;
  let cdp = null;

  const cleanup = async () => {
    cdp?.close();
    killTree(browserProc);
    await delay(100);
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
    } catch {
      // Windows 偶爾會短暫鎖住暫存設定檔目錄，忽略 EPERM
    }
  };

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
    browserProc = spawn(chromeBin, browserArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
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
    await Promise.all([
      cdp.send('Page.enable'),
      cdp.send('Runtime.enable'),
      cdp.send('Network.enable'),
      cdp.send('DOM.enable'),
      cdp.send('Accessibility.enable'),
    ]);

    return { cdp, browserProc, userDataDir, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

/**
 * 透過標準 HTML 表單執行預先登入，供需要驗證的受保護路由使用。
 */
export async function performFormLogin(cdp, { origin, loginPath = '/sign-in', email, password }) {
  if (!email || !password) return false;
  await cdp.send('Page.navigate', { url: `${origin}${loginPath}` });
  await delay(1000);
  const submitted = await cdp.evalJsonSafe(`(() => {
    const emailInp = document.querySelector('input[type="email"]');
    const passInp = document.querySelector('input[type="password"]');
    if (!emailInp || !passInp) return false;
    const setVal = (el, val) => {
      const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      d.set.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setVal(emailInp, ${JSON.stringify(email)});
    setVal(passInp, ${JSON.stringify(password)});
    const form = emailInp.closest('form');
    if (form) form.requestSubmit();
    return true;
  })()`);
  if (submitted) {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const curPath = await cdp.evalJsonSafe('window.location.pathname').catch(() => '');
      if (curPath && curPath !== loginPath) break;
      await delay(300);
    }
  }
  return Boolean(submitted);
}

/**
 * 等待頁面載入完畢且非 Loading 佔位文字，再靜置 waitMs。
 */
export async function waitForPageReady(cdp, { waitMs = 400, timeoutMs = 8000 } = {}) {
  const loadDeadline = Date.now() + timeoutMs;
  while (Date.now() < loadDeadline) {
    const ready = await cdp
      .evalJsonSafe(`(() => {
        if (document.readyState !== 'complete') return false;
        const txt = document.body?.innerText || '';
        return txt.trim().length > 0 && !txt.includes('載入中…') && !txt.includes('Loading...');
      })()`)
      .catch(() => false);
    if (ready) break;
    await delay(150);
  }
  if (waitMs > 0) await delay(waitMs);
}

/**
 * 12 項靜態 DOM 幾何、遮擋與控制項接線檢查核心腳本（與 v0.2.0 保持 100% 規則一致）。
 */
export const GEOMETRY_AUDIT_EXPRESSION = `(theme) => {
  const violations = [];
  const add = (rule, severity, detail, fixHint) =>
    violations.push(fixHint ? { rule, severity, detail, fixHint } : { rule, severity, detail });
  const descEl = (el) => {
    if (!el || !el.tagName) return '?';
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2) : [];
    return '<' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : cls.length > 0 ? '.' + cls.join('.') : '') + '>';
  };
  const visible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // 1. Page-level horizontal overflow (plus widest overflowing culprit hint)
  const docWidth = document.documentElement.scrollWidth;
  if (docWidth > window.innerWidth + 1) {
    let culprit = null;
    let maxRight = window.innerWidth + 1;
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > maxRight) {
        maxRight = r.right;
        culprit = el;
      }
    }
    const hint = culprit
      ? 'Widest overflowing element is ' + descEl(culprit) + ' (right=' + Math.round(maxRight) + 'px > viewport ' + window.innerWidth + 'px); add max-width: 100%, min-width: 0, or overflow-x: auto.'
      : undefined;
    add('no_horizontal_overflow', 'error', 'documentElement.scrollWidth=' + docWidth + ' > innerWidth=' + window.innerWidth, hint);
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

  // 5. Dark mode native date picker color-scheme check (respects explicit light theme switch when theme === 'auto')
  const rootEl = document.documentElement;
  const rootCs = (getComputedStyle(rootEl).colorScheme || '').trim();
  const explicitLight =
    rootEl.classList.contains('light') ||
    rootEl.getAttribute('data-theme') === 'light' ||
    rootCs === 'light';
  const darkActive =
    theme === 'dark' ||
    (theme === 'auto' &&
      !explicitLight &&
      (rootEl.classList.contains('dark') ||
        rootEl.getAttribute('data-theme') === 'dark' ||
        rootCs.includes('dark') ||
        matchMedia('(prefers-color-scheme: dark)').matches));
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
    if (topModal ? !topModal.contains(el) : openDialogs.length > 0 && !openDialogs.some((d) => d.contains(el))) continue;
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

  // 15. Open floating menus / popovers / dropdowns must not be clipped by overflow:hidden/clip ancestors
  //     or painted over by sticky/fixed headers (catches z-index & stacking-context menu cutoffs).
  const floatingSelector = '[role="menu"], [role="listbox"], [popover]:popover-open, [data-audit-floating], .dropdown-menu.open, .dropdown-menu.show';
  const floatingEls = [...document.querySelectorAll(floatingSelector)].filter(
    (el) =>
      visible(el) &&
      el.tagName !== 'DIALOG' &&
      !el.closest('[aria-hidden="true"]') &&
      !el.closest('[inert]') &&
      !el.hasAttribute('data-audit-ignore-clip'),
  );
  const stickyHeaders = [...document.querySelectorAll('header, [role="banner"]')].filter((h) => {
    if (!visible(h)) return false;
    const pos = getComputedStyle(h).position;
    return pos === 'fixed' || pos === 'sticky';
  });
  for (const menu of floatingEls) {
    const mr = menu.getBoundingClientRect();
    if (mr.width < 12 || mr.height < 12) continue;
    const menuLabel = (menu.getAttribute('aria-label') || menu.id || '').trim().slice(0, 32);
    const menuTag = descEl(menu) + (menuLabel ? ' "' + menuLabel + '"' : '');

    // 15a. Ancestor overflow: hidden / clip slicing the open floating menu
    let anc = menu.parentElement;
    let clippedReported = false;
    while (anc && anc !== document.body && anc !== document.documentElement) {
      const st = getComputedStyle(anc);
      const clipX = st.overflowX === 'hidden' || st.overflowX === 'clip';
      const clipY = st.overflowY === 'hidden' || st.overflowY === 'clip';
      if (clipX || clipY) {
        const ar = anc.getBoundingClientRect();
        const cutTop = clipY ? Math.max(0, Math.round(ar.top - mr.top)) : 0;
        const cutBottom = clipY ? Math.max(0, Math.round(mr.bottom - ar.bottom)) : 0;
        const cutLeft = clipX ? Math.max(0, Math.round(ar.left - mr.left)) : 0;
        const cutRight = clipX ? Math.max(0, Math.round(mr.right - ar.right)) : 0;
        const maxCut = Math.max(cutTop, cutBottom, cutLeft, cutRight);
        if (maxCut > 4) {
          const sides = [];
          if (cutTop > 4) sides.push('top=' + cutTop + 'px');
          if (cutBottom > 4) sides.push('bottom=' + cutBottom + 'px');
          if (cutLeft > 4) sides.push('left=' + cutLeft + 'px');
          if (cutRight > 4) sides.push('right=' + cutRight + 'px');
          add(
            'floating_layer_not_clipped',
            'error',
            'Floating layer ' + menuTag + ' is clipped by ancestor ' + descEl(anc) + ' (' + sides.join(', ') + ')',
            'Remove overflow: ' + st.overflowY + '/' + st.overflowX + ' from ' + descEl(anc) + ' or render ' + descEl(menu) + ' in a top-level portal / Popover API layer.',
          );
          clippedReported = true;
          break;
        }
      }
      anc = anc.parentElement;
    }
    if (clippedReported) continue;

    // 15b. Sticky/fixed header painting on top of the open floating menu (z-index / stacking-context bug)
    for (const hdr of stickyHeaders) {
      if (menu.contains(hdr) || hdr.contains(menu)) continue;
      const hr = hdr.getBoundingClientRect();
      const ixLeft = Math.max(mr.left, hr.left);
      const ixRight = Math.min(mr.right, hr.right);
      const ixTop = Math.max(mr.top, hr.top);
      const ixBottom = Math.min(mr.bottom, hr.bottom);
      if (ixRight - ixLeft < 8 || ixBottom - ixTop < 6) continue;
      const samplePts = [
        [ixLeft + (ixRight - ixLeft) * 0.25, ixTop + (ixBottom - ixTop) * 0.5],
        [ixLeft + (ixRight - ixLeft) * 0.5, ixTop + (ixBottom - ixTop) * 0.5],
        [ixLeft + (ixRight - ixLeft) * 0.75, ixTop + (ixBottom - ixTop) * 0.5],
      ];
      let coveredPts = 0;
      for (const [sx, sy] of samplePts) {
        if (sx < 1 || sy < 1 || sx > window.innerWidth - 1 || sy > window.innerHeight - 1) continue;
        const stack = document.elementsFromPoint(sx, sy);
        const menuIdx = stack.findIndex((n) => n === menu || menu.contains(n));
        const hdrIdx = stack.findIndex((n) => n === hdr || hdr.contains(n));
        if (hdrIdx >= 0 && (menuIdx < 0 || hdrIdx < menuIdx)) {
          coveredPts += 1;
        }
      }
      if (coveredPts >= 2) {
        const menuZ = getComputedStyle(menu).zIndex;
        const hdrZ = getComputedStyle(hdr).zIndex;
        add(
          'floating_layer_not_clipped',
          'error',
          'Floating layer ' + menuTag + ' is covered by sticky/fixed ' + descEl(hdr) + ' (' + coveredPts + '/3 overlap points; menu z-index=' + menuZ + ', header z-index=' + hdrZ + ')',
          'Raise ' + descEl(menu) + ' z-index above ' + descEl(hdr) + ' (currently ' + menuZ + ' vs ' + hdrZ + ') or portal ' + descEl(menu) + ' outside any parent stacking context (transform/opacity/isolation).',
        );
        break;
      }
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

/**
 * 執行完整頁面幾何、遮擋、結果可見度（no_empty_with_content / content_not_covered）
 * 與 CDP DOMDebugger 監聽器接線檢核，並確保清理暫存標記屬性。
 */
export async function evaluatePageGeometry(cdp, theme = 'auto', visibilityOptions = null) {
  const res = await cdp.evalJsonSafe(`(${GEOMETRY_AUDIT_EXPRESSION})(${JSON.stringify(theme)})`);
  const allViolations = [...(res?.violations ?? [])];

  if (visibilityOptions) {
    const seen = await cdp.evalJsonSafe(buildVisibilityExpression(visibilityOptions));
    if (seen?.configError) throw new ConfigError(seen.configError);
    allViolations.push(...(seen?.violations ?? []));
  }

  if ((res?.deadCandidates?.length ?? 0) > 0) {
    try {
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
    } finally {
      await cdp
        .evalJsonSafe('document.querySelectorAll("[data-ui-audit-cand]").forEach(e => e.removeAttribute("data-ui-audit-cand"))')
        .catch(() => {});
    }
  }

  return {
    title: res?.title ?? '',
    scrollWidth: res?.scrollWidth ?? 0,
    innerWidth: res?.innerWidth ?? 0,
    violations: allViolations,
  };
}
