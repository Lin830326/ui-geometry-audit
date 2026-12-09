/**
 * 非 Computer-Use 對抗式功能與因果預言機引擎（零外部依賴，Node >= 24）。
 * 透過原生 CDP（Accessibility Tree 1-WL 商雜湊、硬體級點擊、網路因果靜止屏障、
 * Fetch 協定故障注入與無快取重整持久化驗證），主動揭露 AI 開發系統的假可用與隱性錯誤。
 */

import { createHash } from 'node:crypto';
import { delay, evaluatePageGeometry, waitForPageReady } from './cdp-core.mjs';
import { evaluateAlangOracles, findAlangBinary } from './alang-bridge.mjs';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUM_SEG_RE = /\/\d+(?=\/|$)/g;
const ISO_TS_RE = /\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?/g;

const POSITIVE_SUCCESS_RE =
  /(?:\b(?:saved|success|succeeded|created|updated|deleted|completed|submitted|done)\b|儲存成功|已儲存|新增成功|建立成功|更新成功|已刪除|操作成功|送出成功)/i;
const NEGATED_OR_ERROR_RE =
  /(?:\b(?:not\s+saved|fail|failed|failure|error|invalid|denied|rejected|forbidden|unauthorized|cannot|unable|exception)\b|失敗|錯誤|無效|無法|異常|拒絕|不得|超過|請輸入|缺少)/i;
const JSON_ERROR_BODY_RE =
  /"(?:error|errors|errCode|fault)"\s*:\s*(?!null\b|false\b|\[\s*\]|""\s*)|"(?:ok|success)"\s*:\s*false\b/i;

/**
 * 判斷是否為前端框架內部預載／熱更新請求（例如 Next.js App Router ?_rsc=、/_next/），
 * 此類請求失敗時框架會靜默降級導頁，不應當作業務 API 錯誤或故障注入目標。
 */
export function isFrameworkInternalUrl(rawUrl) {
  const url = String(rawUrl ?? '');
  return (
    /\/_next\//i.test(url) ||
    /[?&]_rsc=/i.test(url) ||
    /__nextjs/i.test(url) ||
    /\.hot-update\./i.test(url) ||
    /\/__vite/i.test(url) ||
    /\/favicon\.ico(?:[?#]|$)/i.test(url)
  );
}

/**
 * 預設高風險破壞性控制項護欄關鍵字（刪除／清空／登出／付款），避免主動點擊誤刪本機開發資料庫或中途登出。
 */
export const DEFAULT_DESTRUCTIVE_RE =
  /(?:\b(?:delete|remove|destroy|purge|wipe|clear\s+all|reset\s+all|drop|terminate|revoke|unsubscribe|logout|log\s*out|sign\s*out|pay\s+now|charge|refund|transfer)\b|刪除|移除|清空|清除全部|重置全部|註銷|撤銷|登出|退出登入|退出|立即付款|扣款|刷卡|退款|轉帳)/i;

/**
 * 判斷按鈕或連結是否屬於預設安全護欄應跳過的高風險破壞性操作。
 */
export function isDestructiveControl(ctrl, customDenyLabels = []) {
  const label = String(ctrl?.label ?? '');
  const href = String(ctrl?.href ?? '');
  if (DEFAULT_DESTRUCTIVE_RE.test(label) || DEFAULT_DESTRUCTIVE_RE.test(href)) return true;
  const lowerLabel = label.toLowerCase();
  const lowerHref = href.toLowerCase();
  for (const term of customDenyLabels ?? []) {
    const clean = String(term ?? '').trim().toLowerCase();
    if (clean && (lowerLabel.includes(clean) || lowerHref.includes(clean))) return true;
  }
  return false;
}

function sha256Short(input) {
  return createHash('sha256').update(String(input)).digest('hex').slice(0, 16);
}

/**
 * 將動態路由參數（UUID、數字 ID）正規化為路由模板，避免列表詳情頁造成狀態空間爆炸。
 */
export function canonicalizeRoute(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const normPath = u.pathname.replace(UUID_RE, ':uuid').replace(NUM_SEG_RE, '/:id');
    const sortedKeys = [...new Set([...u.searchParams.keys()])].sort();
    return sortedKeys.length > 0 ? `${normPath}?${sortedKeys.join('&')}` : normPath;
  } catch {
    return String(rawUrl ?? '');
  }
}

/**
 * 3 輪 1-WL（Weisfeiler-Leman）語意樹商雜湊，搭配同構手足列表基數摺疊（1 vs N）。
 */
export function computeQuotientStateHash({ routeTemplate, axNodes, storageDigest, modalCount, formValiditySig }) {
  const byId = new Map();
  const childrenMap = new Map();

  for (const n of axNodes ?? []) {
    if (n.ignored) continue;
    const role = n.role?.value ?? 'generic';
    if (role === 'InlineTextBox' || role === 'StaticText' || role === 'none') continue;
    const props = {};
    for (const p of n.properties ?? []) {
      if (['disabled', 'checked', 'expanded', 'selected', 'invalid', 'modal', 'required'].includes(p.name)) {
        props[p.name] = p.value?.value;
      }
    }
    const rawName = String(n.name?.value ?? '')
      .trim()
      .replace(UUID_RE, '<UUID>')
      .replace(ISO_TS_RE, '<TS>');
    const keepLabel = [
      'button',
      'link',
      'tab',
      'menuitem',
      'heading',
      'alert',
      'status',
      'dialog',
      'checkbox',
      'switch',
      'textbox',
      'combobox',
    ].includes(role);
    const baseLabel = `${role}:${keepLabel ? rawName.slice(0, 48) : ''}:${JSON.stringify(props)}`;
    byId.set(n.nodeId, { hash: sha256Short(baseLabel) });
    childrenMap.set(n.nodeId, n.childIds ?? []);
  }

  for (let iter = 0; iter < 3; iter += 1) {
    const nextHashes = new Map();
    for (const [id, node] of byId.entries()) {
      const childHashes = (childrenMap.get(id) ?? []).map((cid) => byId.get(cid)?.hash).filter(Boolean);
      const freq = new Map();
      for (const h of childHashes) freq.set(h, (freq.get(h) ?? 0) + 1);
      const folded = [...freq.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([h, count]) => `${h}#${count === 1 ? '1' : 'N'}`)
        .join(',');
      nextHashes.set(id, sha256Short(`${node.hash}[${folded}]`));
    }
    for (const [id, h] of nextHashes.entries()) {
      byId.get(id).hash = h;
    }
  }

  const combinedAx = [...byId.values()]
    .map((v) => v.hash)
    .sort()
    .join('|');
  return createHash('sha256')
    .update(`route=${routeTemplate}||modals=${modalCount}||forms=${formValiditySig}||store=${storageDigest}||ax=${combinedAx}`)
    .digest('hex');
}

/**
 * 在 V8 JSON.parse 遺失 IEEE-754 精度前，掃描原始 JSON 回應文字中超過 MAX_SAFE_INTEGER 的整數常量。
 */
export function extractUnsafeInt64Tokens(rawJsonBody, url) {
  if (!rawJsonBody || typeof rawJsonBody !== 'string') return [];
  // 先清空雙引號字串內容，避免誤將字串型 token/UUID 數字當作數值欄位
  const withoutStrings = rawJsonBody.replace(/"(?:\\.|[^"\\])*"/g, '""');
  const found = [];
  const seen = new Set();
  const re = /(?:[:[,\s])(-?\d{16,20})(?=\s*[,}\]])/g;
  let m;
  while ((m = re.exec(withoutStrings)) !== null) {
    const rawToken = m[1];
    if (seen.has(rawToken)) continue;
    const parsed = Number(rawToken);
    if (!Number.isSafeInteger(parsed) && Number.isFinite(parsed) && String(parsed) !== rawToken) {
      seen.add(rawToken);
      found.push({ rawToken, corruptedFloatStr: String(parsed), url });
    }
  }
  return found;
}

const PRE_DOCUMENT_HOOK_SOURCE = `(() => {
  if (window.__ugaHooksInstalled) return;
  window.__ugaHooksInstalled = true;
  window.__ugaMutationSeq = 0;
  window.__ugaLastMutationTs = performance.now();
  window.__ugaClipboardWrites = 0;
  window.__ugaWindowOpens = [];
  window.__ugaUnhandledRejections = [];

  const attachObserver = () => {
    if (!document.documentElement || window.__ugaObsAttached) return;
    window.__ugaObsAttached = true;
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && (r.attributeName === 'data-ui-audit-cand' || r.attributeName === 'data-uga-field')) {
          continue;
        }
        window.__ugaMutationSeq += 1;
        window.__ugaLastMutationTs = performance.now();
      }
    });
    obs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  };

  if (document.documentElement) attachObserver();
  document.addEventListener('DOMContentLoaded', attachObserver);

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async (...args) => {
        window.__ugaClipboardWrites += 1;
        return origWrite(...args);
      };
    }
  } catch {}

  try {
    const origOpen = window.open;
    window.open = function (...args) {
      window.__ugaWindowOpens.push(String(args[0] ?? ''));
      return null;
    };
    window.__ugaOrigOpen = origOpen;
  } catch {}

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev?.reason;
    const msg = reason instanceof Error ? (reason.stack || reason.message) : String(reason ?? 'Unhandled promise rejection');
    window.__ugaUnhandledRejections.push(msg.slice(0, 400));
  });
})();`;

/**
 * 因果遙測追蹤器：在單一動作 Epoch 內精準記錄非串流 HTTP 請求、回應內文、
 * Console 錯誤、未捕獲例外、原生對話框與 int64 精度異常，並提供自適應靜止屏障。
 */
class CausalTelemetryTracker {
  constructor(cdp, ignoreHttp = []) {
    this.cdp = cdp;
    this.ignoreHttp = ignoreHttp;
    this.recording = false;
    this.inFlight = new Map();
    this.completedRequests = [];
    this.consoleErrors = [];
    this.uncaughtExceptions = [];
    this.dialogs = [];
    this.unsafeInt64Tokens = [];
    this.lastNetworkActivityAt = 0;
    this.unsubscribers = [];
    this.pendingBodyReads = new Set();
  }

  attach() {
    this.unsubscribers.push(
      this.cdp.on('Network.requestWillBeSent', (p) => {
        if (!this.recording) return;
        const url = p.request?.url ?? '';
        if (url.startsWith('data:') || url.includes('/favicon.ico')) return;
        const accept = p.request?.headers?.Accept ?? p.request?.headers?.accept ?? '';
        const isStreaming = p.type === 'EventSource' || p.type === 'WebSocket' || accept.includes('text/event-stream');
        this.lastNetworkActivityAt = performance.now();
        this.inFlight.set(p.requestId, {
          requestId: p.requestId,
          url,
          method: (p.request?.method ?? 'GET').toUpperCase(),
          headers: p.request?.headers ?? {},
          postData: p.request?.postData ?? '',
          resourceType: p.type ?? '',
          isStreaming,
          startedAt: performance.now(),
        });
      }),
    );

    this.unsubscribers.push(
      this.cdp.on('Network.responseReceived', (p) => {
        if (!this.recording) return;
        this.lastNetworkActivityAt = performance.now();
        const existing = this.inFlight.get(p.requestId) ?? {
          requestId: p.requestId,
          url: p.response?.url ?? '',
          method: 'GET',
          headers: {},
          postData: '',
          resourceType: p.type ?? '',
          isStreaming: false,
          startedAt: performance.now(),
        };
        existing.status = p.response?.status ?? 0;
        existing.mimeType = p.response?.mimeType ?? '';
        this.inFlight.set(p.requestId, existing);
      }),
    );

    this.unsubscribers.push(
      this.cdp.on('Network.loadingFinished', (p) => {
        if (!this.recording) return;
        this.lastNetworkActivityAt = performance.now();
        const tracked = this.inFlight.get(p.requestId);
        if (!tracked) return;
        this.inFlight.delete(p.requestId);
        tracked.finishedAt = performance.now();

        const shouldReadBody =
          (tracked.mimeType ?? '').includes('json') ||
          (tracked.mimeType ?? '').includes('text/plain') ||
          (tracked.status ?? 0) >= 400;

        const record = { ...tracked, failed: false, bodySnippet: '' };
        this.completedRequests.push(record);

        if (shouldReadBody) {
          const readPromise = this.cdp
            .send('Network.getResponseBody', { requestId: p.requestId }, 2500)
            .then((bodyRes) => {
              const fullBody = bodyRes.base64Encoded
                ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
                : String(bodyRes.body ?? '');
              record.bodySnippet = fullBody.slice(0, 8192);
              if ((tracked.mimeType ?? '').includes('json') || fullBody.trim().startsWith('{') || fullBody.trim().startsWith('[')) {
                const unsafe = extractUnsafeInt64Tokens(fullBody, tracked.url);
                for (const tok of unsafe) this.unsafeInt64Tokens.push(tok);
              }
            })
            .catch(() => {
              // 重新導向或快取驅逐時回應內文可能不可讀，安全忽略
            })
            .finally(() => {
              this.pendingBodyReads.delete(readPromise);
            });
          this.pendingBodyReads.add(readPromise);
        }
      }),
    );

    this.unsubscribers.push(
      this.cdp.on('Network.loadingFailed', (p) => {
        if (!this.recording) return;
        this.lastNetworkActivityAt = performance.now();
        const tracked = this.inFlight.get(p.requestId);
        this.inFlight.delete(p.requestId);
        if (tracked && !p.canceled) {
          this.completedRequests.push({
            ...tracked,
            status: 0,
            failed: true,
            errorText: p.errorText ?? 'net::ERR_FAILED',
            bodySnippet: '',
            finishedAt: performance.now(),
          });
        }
      }),
    );

    this.unsubscribers.push(
      this.cdp.on('Runtime.consoleAPICalled', (p) => {
        if (!this.recording || p.type !== 'error') return;
        const msg = (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ').trim();
        if (msg) this.consoleErrors.push(msg.slice(0, 400));
      }),
    );

    this.unsubscribers.push(
      this.cdp.on('Runtime.exceptionThrown', (p) => {
        if (!this.recording) return;
        const desc = p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'Uncaught exception';
        this.uncaughtExceptions.push(desc.slice(0, 500));
      }),
    );

    // 自動處理原生 alert/confirm/prompt，防止無頭瀏覽器永久阻塞
    this.unsubscribers.push(
      this.cdp.on('Page.javascriptDialogOpening', (p) => {
        if (this.recording) {
          this.dialogs.push({ type: p.type ?? 'alert', message: String(p.message ?? '') });
        }
        this.cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      }),
    );
  }

  detach() {
    for (const off of this.unsubscribers) off();
    this.unsubscribers = [];
  }

  beginEpoch() {
    this.inFlight.clear();
    this.completedRequests = [];
    this.consoleErrors = [];
    this.uncaughtExceptions = [];
    this.dialogs = [];
    this.unsafeInt64Tokens = [];
    this.lastNetworkActivityAt = performance.now();
    this.recording = true;
  }

  /**
   * 自適應因果靜止屏障：等待非串流 HTTP 請求全部結束、回應內文讀畢，且雙重 rAF + DOM 變動沉澱。
   * 當網路已完全靜止超過 animationCutoffMs（預設 650ms）時不再被 Framer Motion 等持續動畫鎖死至 maxWaitMs。
   */
  async awaitQuiescence({ quietWindowMs = 200, maxWaitMs = 5500, animationCutoffMs = 650 } = {}) {
    const deadline = performance.now() + maxWaitMs;
    const effectiveCutoff = Math.max(quietWindowMs * 3, animationCutoffMs);
    while (performance.now() < deadline) {
      const blockingFlights = [...this.inFlight.values()].filter((r) => !r.isStreaming).length;
      const netQuietFor = performance.now() - this.lastNetworkActivityAt;
      if (blockingFlights === 0 && netQuietFor >= quietWindowMs) {
        if (netQuietFor >= effectiveCutoff) break;
        try {
          const domQuiet = await this.cdp.evalJsonSafe(
            `new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => {
                const sinceMut = performance.now() - (window.__ugaLastMutationTs || 0);
                resolve(sinceMut >= ${Math.floor(quietWindowMs * 0.7)});
              }));
            })`,
            { retries: 2, retryDelayMs: 100, timeoutMs: 1500 },
          );
          if (domQuiet) break;
        } catch {
          // 頁面可能正在跳轉中，繼續等待
        }
      }
      await delay(40);
    }

    if (this.pendingBodyReads.size > 0) {
      await Promise.race([Promise.allSettled([...this.pendingBodyReads]), delay(800)]);
    }

    this.recording = false;
    const relevantRequests = this.completedRequests.filter(
      (r) => !this.ignoreHttp.some((sub) => r.url.includes(sub)),
    );
    return {
      requests: relevantRequests,
      stillInFlightCount: [...this.inFlight.values()].filter((r) => !r.isStreaming).length,
      consoleErrors: [...this.consoleErrors],
      uncaughtExceptions: [...this.uncaughtExceptions],
      dialogs: [...this.dialogs],
      unsafeInt64Tokens: [...this.unsafeInt64Tokens],
    };
  }
}

/**
 * 頁面互動快照腳本：擷取當前最頂層作用範圍內的可點擊目標、表單欄位、提示橫幅、
 * 非 Toast 正文行集合、儲存摘要與 A-Lang 選配契約綁定。
 */
const PAGE_INTERACTIVE_SNAPSHOT_EXPR = `(() => {
  const visible = (el) => {
    if (!el) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };

  // 先清理前一輪表單欄位暫存索引
  document.querySelectorAll('[data-uga-field]').forEach((el) => el.removeAttribute('data-uga-field'));

  const openDialogs = [...document.querySelectorAll('[role="dialog"], dialog[open], [aria-modal="true"]')].filter(visible);
  const scopeRoot = openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : document;
  const scopePrefix = openDialogs.length > 0 ? 'dialog' + openDialogs.length : 'page';

  const alertEls = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"], [data-sonner-toast], .toast, .error-banner')]
    .filter(visible);
  const alerts = alertEls
    .map((el) => (el.innerText || el.textContent || '').trim())
    .filter(Boolean);

  // 擷取排除短暫 Toast 後的主體文字行，供重整持久化檢查（O4）精準比對
  const alertTextSet = new Set(alerts);
  const mainRoot = document.querySelector('main') || document.body;
  const rawLines = (mainRoot?.innerText || '')
    .split(/\\r?\\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !alertTextSet.has(s));

  const invalidFields = [...document.querySelectorAll('input, select, textarea, [aria-invalid="true"]')]
    .filter((el) => visible(el) && (el.getAttribute('aria-invalid') === 'true' || (typeof el.checkValidity === 'function' && !el.checkValidity())))
    .length;

  const formValiditySig = [...document.querySelectorAll('form')]
    .map((f, idx) => idx + ':' + (typeof f.checkValidity === 'function' ? f.checkValidity() : true))
    .join(',') + '|inv=' + invalidFields;

  let storageRaw = '';
  try {
    const lsKeys = Object.keys(localStorage).sort();
    storageRaw += 'L:' + lsKeys.map((k) => k + '=' + String(localStorage.getItem(k)).slice(0, 64)).join(';');
  } catch {}
  try {
    const ssKeys = Object.keys(sessionStorage).sort();
    storageRaw += '|S:' + ssKeys.map((k) => k + '=' + String(sessionStorage.getItem(k)).slice(0, 64)).join(';');
  } catch {}

  // 蒐集選配的 A-Lang 頁內契約綁定（data-alang-unit / data-alang-input / data-alang-output）
  const alangBindings = [];
  for (const host of document.querySelectorAll('[data-alang-unit]')) {
    if (!visible(host)) continue;
    const unit = (host.getAttribute('data-alang-unit') || '').trim();
    if (!unit) continue;
    const inputs = {};
    for (const inp of host.querySelectorAll('[data-alang-input]')) {
      const k = (inp.getAttribute('data-alang-input') || '').trim();
      if (!k) continue;
      inputs[k] = 'value' in inp ? inp.value : (inp.textContent || '').trim();
    }
    const actualOutputs = {};
    for (const out of host.querySelectorAll('[data-alang-output]')) {
      const k = (out.getAttribute('data-alang-output') || '').trim();
      if (!k) continue;
      actualOutputs[k] = 'value' in out && out.value !== '' ? out.value : (out.textContent || '').trim();
    }
    alangBindings.push({ unit, inputs, actualOutputs });
  }

  const labelCounts = new Map();
  const clickables = [];
  const formFields = [];

  const allControls = scopeRoot.querySelectorAll(
    'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="switch"], [role="menuitem"]'
  );

  for (const el of allControls) {
    if (!visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (el.closest('[aria-hidden="true"]') || el.closest('[inert]')) continue;
    if (getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 2 || cy < 2 || cx > window.innerWidth - 2 || cy > window.innerHeight - 2) continue;

    const hit = document.elementFromPoint(cx, cy);
    const occluded = !hit || (hit !== el && !el.contains(hit) && !hit.contains(el));
    if (occluded) continue;

    const tag = el.tagName.toLowerCase();
    const inputType = (el.getAttribute('type') || '').toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    const label = (
      el.innerText ||
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      el.getAttribute('title') ||
      el.id ||
      tag
    ).trim().slice(0, 60);

    const isField =
      (tag === 'input' && !['submit', 'button', 'reset', 'file', 'image', 'color'].includes(inputType)) ||
      tag === 'textarea' ||
      tag === 'select';

    if (isField) {
      if (el.readOnly) continue;
      const fieldIndex = formFields.length;
      el.setAttribute('data-uga-field', String(fieldIndex));
      formFields.push({
        fieldIndex,
        tag,
        inputType,
        readOnly: !!el.readOnly,
        name: el.getAttribute('name') || el.id || '',
        label,
        value: 'value' in el ? String(el.value ?? '') : '',
        required: !!el.required,
        min: el.getAttribute('min') ?? '',
        max: el.getAttribute('max') ?? '',
        cx: Math.round(cx * 10) / 10,
        cy: Math.round(cy * 10) / 10,
        formIdx: el.form ? [...document.querySelectorAll('form')].indexOf(el.form) : -1,
      });
      continue;
    }

    // 排除非互動型特殊 input（如 <input type="file"> / color / image）
    if (tag === 'input' && ['file', 'image', 'color'].includes(inputType)) continue;

    const baseSig = scopePrefix + '::' + tag + '::' + role + '::' + label;
    const occ = labelCounts.get(baseSig) || 0;
    labelCounts.set(baseSig, occ + 1);
    const controlKey = baseSig + '::#' + occ;

    const isNonMutatingUiTrigger = /(?:^|\\b)(?:open|show|view|toggle|cancel|close|back|prev|next|dismiss|開啟|打開|檢視|查看|切換|取消|關閉|返回|上一頁|下一頁)(?:$|\\b)/i.test(label);
    const isMutatingCandidate =
      !isNonMutatingUiTrigger &&
      (inputType === 'submit' ||
        /(?:save|submit|create|add|update|delete|remove|confirm|apply|checkout|pay|order|post|儲存|送出|新增|建立|更新|刪除|確認|套用|結帳|下單)/i.test(label));

    const inDialog = openDialogs.length > 0;
    const inMain = !inDialog && Boolean(el.closest('main, [role="main"]'));
    const inSidebarNav = !inDialog && !inMain && Boolean(el.closest('nav, aside, [role="navigation"]'));
    const inChrome = !inDialog && !inMain && (inSidebarNav || Boolean(el.closest('header, footer, [role="banner"]')));
    const region = inDialog ? 'dialog' : inMain ? 'main' : inChrome ? 'chrome' : 'body';
    // 優先級：dialog(0) -> main 按鈕/Tab(1) -> main 連結(2) -> body(3) -> header/chrome 按鈕(4)
    const priority = inDialog ? 0 : inMain ? (tag === 'a' ? 2 : 1) : inChrome ? 4 : 3;

    const ariaSelected = el.getAttribute('aria-selected') === 'true';
    const ariaCurrent = ['page', 'true', 'step'].includes(el.getAttribute('aria-current') || '');
    // 同群組內多顆 aria-pressed 篩選膠囊鈕中，已處於選中態的那一顆再點一次原本就屬冪等無變化（獨立單顆開關仍保留測試）
    const groupPressed =
      el.getAttribute('aria-pressed') === 'true' &&
      Boolean(el.parentElement && el.parentElement.querySelectorAll('[aria-pressed]').length > 1);
    const alreadySelected = ariaSelected || ariaCurrent || groupPressed;

    clickables.push({
      controlKey,
      tag,
      role,
      inputType,
      label,
      href: tag === 'a' ? (el.getAttribute('href') || '').trim() : '',
      hasDownload: el.hasAttribute('download'),
      isMutatingCandidate,
      region,
      inSidebarNav,
      alreadySelected,
      priority,
      cx: Math.round(cx * 10) / 10,
      cy: Math.round(cy * 10) / 10,
      formIdx: el.form ? [...document.querySelectorAll('form')].indexOf(el.form) : -1,
    });
  }

  // 若頁面存在 <main>，跳過 <nav>/<aside> 側邊欄導覽連結，並跳過同群組已選中的分頁/篩選膠囊鈕，依業務優先級穩定排序
  const hasMainRegion = Boolean(document.querySelector('main, [role="main"]'));
  const filteredClickables = clickables
    .filter((c) => !c.alreadySelected && !(hasMainRegion && c.inSidebarNav && c.tag === 'a'))
    .map((c, idx) => ({ ...c, _ord: idx }))
    .sort((a, b) => (a.priority - b.priority) || (a._ord - b._ord))
    .map(({ _ord, ...rest }) => rest);

  return {
    url: window.location.href,
    title: document.title,
    visibleText: (document.body?.innerText || '').trim(),
    bodyTextLen: (document.body?.innerText || '').trim().length,
    modalCount: openDialogs.length,
    alerts,
    contentLines: rawLines,
    invalidFields,
    formValiditySig,
    storageRaw,
    alangBindings,
    clickables: filteredClickables,
    formFields,
    mutationSeq: window.__ugaMutationSeq || 0,
    clipboardWrites: window.__ugaClipboardWrites || 0,
    windowOpens: (window.__ugaWindowOpens || []).length,
    unhandledRejections: [...(window.__ugaUnhandledRejections || [])],
  };
})()`;

/**
 * 依欄位類型與模式（valid / adversarial）產生對應測試值。
 */
function synthesizeFieldValue(field, mode = 'valid', seq = 1) {
  if (field.tag === 'select') return '';
  if (field.inputType === 'email') {
    return mode === 'adversarial' ? 'invalid-email-no-at' : `audit.user${seq}@example.com`;
  }
  if (field.inputType === 'url') {
    return mode === 'adversarial' ? 'not-a-url' : 'https://example.com/audit';
  }
  if (field.inputType === 'date') {
    return '2026-12-09';
  }
  if (field.inputType === 'number' || field.inputType === 'range') {
    if (mode === 'adversarial') return '-1';
    const min = field.min !== '' ? Number(field.min) : null;
    const max = field.max !== '' ? Number(field.max) : null;
    if (min !== null && max !== null && Number.isFinite(min) && Number.isFinite(max)) {
      return String(Math.round((min + max) / 2));
    }
    if (min !== null && Number.isFinite(min)) return String(min + 1);
    return '42';
  }
  if (field.inputType === 'tel') return '0912345678';
  if (field.inputType === 'password') return 'AuditPass#2026';
  if (mode === 'adversarial') {
    return 'A'.repeat(180);
  }
  return `AuditItem_${seq}`;
}

/**
 * 在既有 CDP Session 上安裝文件載入前監控腳本（MutationObserver、Clipboard、UnhandledRejection）。
 */
export async function installFunctionalHooks(cdp) {
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PRE_DOCUMENT_HOOK_SOURCE });
  await cdp.evalJsonSafe(PRE_DOCUMENT_HOOK_SOURCE).catch(() => {});
}

/**
 * 對單一路由執行非 Computer-Use 的對抗式功能與因果預言機審查（O1–O8）。
 */
export async function runFunctionalAuditOnRoute(
  cdp,
  {
    origin,
    route,
    theme = 'dark',
    waitMs = 300,
    ignoreHttp = [],
    maxSteps = 20,
    adversarial = false,
    allowDestructive = false,
    denyLabels = [],
    alangSpecs = [],
    alangSpec = null,
    alangUnit = null,
    visibilityOptions = null,
  },
) {
  const targetOrigin = new URL(origin).origin;
  const targetUrl = route.startsWith('http')
    ? route
    : `${origin.replace(/\/+$/, '')}${route.startsWith('/') ? route : `/${route}`}`;
  const resolvedSpecs = alangSpecs.length > 0 ? alangSpecs : alangSpec ? [alangSpec] : [];
  const alangBin = resolvedSpecs.length > 0 ? findAlangBinary() : null;

  const tracker = new CausalTelemetryTracker(cdp, ignoreHttp);
  tracker.attach();

  const violations = [];
  const seenViolationKeys = new Set();
  const addViolation = (rule, severity, detail) => {
    const key = `${rule}::${detail}`;
    if (seenViolationKeys.has(key)) return;
    seenViolationKeys.add(key);
    violations.push({ rule, severity, detail });
  };

  let fillCounter = 0;

  const captureCanonicalState = async () => {
    const [snap, axTree] = await Promise.all([
      cdp.evalJsonSafe(PAGE_INTERACTIVE_SNAPSHOT_EXPR),
      cdp.send('Accessibility.getFullAXTree').catch(() => ({ nodes: [] })),
    ]);
    const routeTemplate = canonicalizeRoute(snap.url);
    const storageDigest = sha256Short(snap.storageRaw);
    const stateHash = computeQuotientStateHash({
      routeTemplate,
      axNodes: axTree?.nodes ?? [],
      storageDigest,
      modalCount: snap.modalCount,
      formValiditySig: snap.formValiditySig,
    });
    return { ...snap, routeTemplate, storageDigest, stateHash };
  };

  const autoFillFields = async (fields, mode = 'valid', onlyFormIdx = -1) => {
    const targets = fields.filter((f) => {
      if (f.inputType === 'checkbox' || f.inputType === 'radio') return false;
      if (onlyFormIdx >= 0 && f.formIdx !== onlyFormIdx) return false;
      // 保留頁面原本預填好的有效值（例如報價試算預設單價/折扣），僅在空白或 adversarial 模式主動覆寫
      if (mode === 'valid' && f.value.trim() !== '') return false;
      return true;
    });
    for (const f of targets) {
      fillCounter += 1;
      const val = synthesizeFieldValue(f, mode, fillCounter);
      await cdp.fillControlValue(f, val);
    }
    return targets.length > 0;
  };

  const restoreState = async (replayPath) => {
    await cdp.send('Page.navigate', { url: targetUrl });
    await waitForPageReady(cdp, { waitMs, timeoutMs: 8000 });
    for (const stepKey of replayPath) {
      const cur = await captureCanonicalState();
      const ctrl = cur.clickables.find((c) => c.controlKey === stepKey);
      if (!ctrl) return false;
      await autoFillFields(cur.formFields, 'valid', ctrl.formIdx);
      const refreshed = await captureCanonicalState();
      const targetCtrl = refreshed.clickables.find((c) => c.controlKey === stepKey) ?? ctrl;
      tracker.beginEpoch();
      await cdp.dispatchHardwareClick(targetCtrl.cx, targetCtrl.cy);
      await tracker.awaitQuiescence({ quietWindowMs: 180, maxWaitMs: 4000 });
    }
    return true;
  };

  const evaluateErrorFeedbackOracles = ({ ctrlLabel, telemetry, preState, postState, extraFailedReqs = [], prefix = '' }) => {
    const failedReqs = [
      ...extraFailedReqs,
      ...telemetry.requests.filter(
        (r) =>
          !isFrameworkInternalUrl(r.url) &&
          (r.failed || (r.status ?? 0) >= 400 || JSON_ERROR_BODY_RE.test(r.bodySnippet ?? '')),
      ),
    ];
    if (failedReqs.length === 0) return { hasFailures: false, failedReqs };

    const preAlertSet = new Set(preState.alerts);
    const newAlerts = postState.alerts.filter((a) => !preAlertSet.has(a));
    const preLineSet = new Set(preState.contentLines);
    const newLines = postState.contentLines.filter((l) => !preLineSet.has(l));
    const dialogTexts = telemetry.dialogs.map((d) => d.message);
    const allNewFeedbackTexts = [...newAlerts, ...dialogTexts, ...newLines];

    const hasPositiveSuccess = [...newAlerts, ...dialogTexts].some(
      (txt) => POSITIVE_SUCCESS_RE.test(txt) && !NEGATED_OR_ERROR_RE.test(txt),
    );
    const hasHonestErrorFeedback =
      newAlerts.some((txt) => NEGATED_OR_ERROR_RE.test(txt) || !POSITIVE_SUCCESS_RE.test(txt)) ||
      dialogTexts.some((txt) => NEGATED_OR_ERROR_RE.test(txt)) ||
      postState.invalidFields > preState.invalidFields ||
      newLines.some((txt) => NEGATED_OR_ERROR_RE.test(txt));

    const reqSummary = failedReqs
      .map((r) => `${r.method || 'REQ'} ${r.url} -> ${r.status || r.errorText || 'error'}`)
      .join(', ');

    if (hasPositiveSuccess) {
      addViolation(
        'false_success_on_error',
        'error',
        `${prefix}Control "${ctrlLabel}" showed positive success feedback (${JSON.stringify([...newAlerts, ...dialogTexts])}) despite failed API (${reqSummary})`,
      );
    } else if (!hasHonestErrorFeedback && allNewFeedbackTexts.length === 0) {
      addViolation(
        'silent_error_swallow',
        'error',
        `${prefix}Control "${ctrlLabel}" triggered failed API (${reqSummary}) but surfaced zero alert/status/validation feedback`,
      );
    }

    return { hasFailures: true, failedReqs };
  };

  let actionsExecuted = 0;
  const visitedEdges = new Set();
  const skippedDestructiveSet = new Set();
  const discoveredApiControls = [];
  const mutatingControls = [];

  try {
    await cdp.send('Page.navigate', { url: targetUrl });
    await waitForPageReady(cdp, { waitMs, timeoutMs: 8000 });

    const baselineState = await captureCanonicalState();
    const baselineGeom = await evaluatePageGeometry(cdp, 'auto', visibilityOptions);
    const baselineGeomKeys = new Set(baselineGeom.violations.map((v) => `${v.rule}::${v.detail}`));

    // 若頁面初始已帶有 A-Lang 計算輸出，先行驗證靜態初始化計算是否正確
    if (resolvedSpecs.length > 0 && alangBin && baselineState.alangBindings.length > 0) {
      const initBindings = baselineState.alangBindings.map((b) => ({
        ...b,
        httpAccepted: false,
        contextLabel: `initial load on ${route}`,
      }));
      for (const v of evaluateAlangOracles({ specPaths: resolvedSpecs, explicitUnit: alangUnit, bindings: initBindings, alangBin })) {
        addViolation(v.rule, v.severity, v.detail);
      }
    }

    const queue = [{ stateHash: baselineState.stateHash, replayPath: [] }];
    const queuedStates = new Set([baselineState.stateHash]);
    let pageDirty = false;

    // ===================== Phase A：狀態圖廣度探索與因果預言機掃描 =====================
    while (queue.length > 0 && actionsExecuted < maxSteps) {
      const currentNode = queue.shift();
      if (pageDirty || currentNode.replayPath.length > 0) {
        const ok = await restoreState(currentNode.replayPath);
        if (!ok) continue;
        pageDirty = false;
      }

      const stateSnapshot = await captureCanonicalState();
      const clickableKeys = stateSnapshot.clickables
        .filter((c) => {
          if (c.hasDownload) return false;
          if (!allowDestructive && isDestructiveControl(c, denyLabels)) {
            skippedDestructiveSet.add(c.label || c.controlKey);
            return false;
          }
          if (c.tag === 'a' && c.href) {
            if (/^(mailto:|tel:|javascript:)/i.test(c.href)) return false;
            try {
              const resolved = new URL(c.href, stateSnapshot.url);
              if (resolved.origin !== targetOrigin) return false;
            } catch {
              return false;
            }
          }
          return true;
        })
        .map((c) => c.controlKey);

      for (const ctrlKey of clickableKeys) {
        if (actionsExecuted >= maxSteps) break;
        const edgeId = `${currentNode.stateHash}::${ctrlKey}`;
        if (visitedEdges.has(edgeId)) continue;
        visitedEdges.add(edgeId);

        if (pageDirty) {
          const restored = await restoreState(currentNode.replayPath);
          if (!restored) break;
          pageDirty = false;
        }

        let preState = await captureCanonicalState();
        const preCtrl = preState.clickables.find((c) => c.controlKey === ctrlKey);
        if (!preCtrl) continue;

        // 填入當前作用範圍內空白的必填/可輸入欄位，避免表單送出按鈕永遠卡在空值
        const filledAny = await autoFillFields(preState.formFields, 'valid', preCtrl.formIdx);
        if (filledAny) {
          preState = await captureCanonicalState();
        }
        const activeCtrl = preState.clickables.find((c) => c.controlKey === ctrlKey) ?? preCtrl;
        const preGeom = await evaluatePageGeometry(cdp, 'auto', visibilityOptions);
        const preGeomKeys = new Set([...baselineGeomKeys, ...preGeom.violations.map((v) => `${v.rule}::${v.detail}`)]);
        // 在 preGeom（含 visibility.mjs 暫時性 pointer-events 檢測）結束後重新校準 mutationSeq，避免將審查本身誤判為點擊反應
        preState.mutationSeq = await cdp.evalJsonSafe('window.__ugaMutationSeq || 0').catch(() => preState.mutationSeq);

        actionsExecuted += 1;
        tracker.beginEpoch();
        await cdp.dispatchHardwareClick(activeCtrl.cx, activeCtrl.cy);
        const telemetry = await tracker.awaitQuiescence({ quietWindowMs: 200, maxWaitMs: 5500 });
        const postState = await captureCanonicalState();

        // 若畫面結構、URL、Modal 或儲存產生任何變化，下一個手足按鈕前必須還原乾淨狀態
        const stateChanged =
          postState.stateHash !== preState.stateHash ||
          postState.url !== preState.url ||
          postState.modalCount !== preState.modalCount ||
          postState.mutationSeq !== preState.mutationSeq ||
          postState.storageDigest !== preState.storageDigest;
        if (stateChanged || telemetry.requests.length > 0 || filledAny) {
          pageDirty = true;
        }

        // O6：未捕獲 JS 例外、未處理 Promise Rejection 或白屏崩潰
        const newRejections = postState.unhandledRejections.slice(preState.unhandledRejections.length);
        if (telemetry.uncaughtExceptions.length > 0 || newRejections.length > 0 || postState.bodyTextLen === 0) {
          const detail =
            [...telemetry.uncaughtExceptions, ...newRejections].join(' | ') ||
            'Document body collapsed to empty white screen after interaction';
          addViolation('functional_runtime_crash', 'error', `Control "${activeCtrl.label}" triggered runtime crash: ${detail}`);
        }

        // O1：真點擊無任何因果效應（Wired but Dead No-Op）
        const clipboardDelta = postState.clipboardWrites - preState.clipboardWrites;
        const windowOpenDelta = postState.windowOpens - preState.windowOpens;
        if (
          !stateChanged &&
          telemetry.requests.length === 0 &&
          telemetry.dialogs.length === 0 &&
          clipboardDelta === 0 &&
          windowOpenDelta === 0
        ) {
          addViolation(
            'dead_interaction_noop',
            'error',
            `Control <${activeCtrl.tag}> "${activeCtrl.label}" at (${activeCtrl.cx},${activeCtrl.cy}) produced zero DOM, AXTree, URL, storage, dialog, or network effect on real click`,
          );
          continue;
        }

        // O2 & O3：靜默吞錯與失敗卻彈出成功提示
        const { hasFailures } = evaluateErrorFeedbackOracles({
          ctrlLabel: activeCtrl.label,
          telemetry,
          preState,
          postState,
        });

        // O8a：JSON 64-bit 整數 IEEE-754 精度遺失偵測
        for (const tok of telemetry.unsafeInt64Tokens) {
          if (postState.visibleText.includes(tok.corruptedFloatStr) && !postState.visibleText.includes(tok.rawToken)) {
            addViolation(
              'int64_precision_drift',
              'error',
              `Control "${activeCtrl.label}" rendered corrupted int64 "${tok.corruptedFloatStr}" instead of raw "${tok.rawToken}" from ${tok.url}`,
            );
          }
        }

        // O8b：選配 A-Lang Ω 業務規則與 128-bit 定點計算預言機
        if (resolvedSpecs.length > 0 && alangBin && postState.alangBindings.length > 0) {
          const any2xx = telemetry.requests.some((r) => !r.failed && (r.status ?? 0) >= 200 && (r.status ?? 0) < 300);
          const hasErrorUi =
            postState.invalidFields > preState.invalidFields ||
            postState.alerts.some((a) => NEGATED_OR_ERROR_RE.test(a));
          const httpAccepted = !hasFailures && (any2xx || (!hasErrorUi && stateChanged));
          const bindings = postState.alangBindings.map((b) => ({
            ...b,
            httpAccepted,
            contextLabel: `control "${activeCtrl.label}" on ${route}`,
          }));
          for (const v of evaluateAlangOracles({ specPaths: resolvedSpecs, explicitUnit: alangUnit, bindings, alangBin })) {
            addViolation(v.rule, v.severity, v.detail);
          }
        }

        // O7：動態互動後之幾何、遮擋、結果可見度與新出現空殼按鈕回歸檢查（使用 'auto' 隨頁面當下實際暗/亮主題判定）
        const postGeom = await evaluatePageGeometry(cdp, 'auto', visibilityOptions);
        for (const v of postGeom.violations) {
          const vk = `${v.rule}::${v.detail}`;
          if (!preGeomKeys.has(vk)) {
            addViolation(
              'dynamic_geometry_regression',
              v.severity,
              `After clicking "${activeCtrl.label}": [${v.rule}] ${v.detail}`,
            );
          }
        }

        // 記錄可供 Phase B 對抗壓測（雙擊競態、HTTP 500 故障注入）的控制項（排除 Next.js _rsc 等框架預載）
        const apiCalls2xx = telemetry.requests.filter(
          (r) =>
            !isFrameworkInternalUrl(r.url) &&
            !r.failed &&
            (r.status ?? 0) >= 200 &&
            (r.status ?? 0) < 300 &&
            ['XHR', 'Fetch', ''].includes(r.resourceType),
        );
        const mutating2xx = apiCalls2xx.filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method));
        if (apiCalls2xx.length > 0 && !hasFailures) {
          discoveredApiControls.push({
            controlKey: activeCtrl.controlKey,
            label: activeCtrl.label,
            replayPath: currentNode.replayPath,
            targetApiUrl: apiCalls2xx[0].url,
            method: apiCalls2xx[0].method,
          });
        }
        if (mutating2xx.length > 0) {
          mutatingControls.push({
            controlKey: activeCtrl.controlKey,
            label: activeCtrl.label,
            replayPath: currentNode.replayPath,
            targetApiUrl: mutating2xx[0].url,
          });
        }

        // O4：寫入型動作後執行無快取重整，驗證狀態是否真實持久化（抓假儲存 / 純前端 useState 自嗨）
        const preLineSet = new Set(preState.contentLines);
        const addedNonToastLines = postState.contentLines.filter((l) => !preLineSet.has(l));
        const sameRouteNoModal =
          postState.modalCount === 0 && canonicalizeRoute(postState.url) === canonicalizeRoute(preState.url);
        const shouldCheckPersistence =
          !hasFailures &&
          sameRouteNoModal &&
          addedNonToastLines.length > 0 &&
          (mutating2xx.length > 0 || activeCtrl.isMutatingCandidate);

        if (shouldCheckPersistence) {
          await cdp.send('Page.reload', { ignoreCache: true });
          await waitForPageReady(cdp, { waitMs, timeoutMs: 8000 });
          const reloadedState = await captureCanonicalState();
          const persistedAny = addedNonToastLines.some((line) => reloadedState.visibleText.includes(line));
          if (!persistedAny) {
            addViolation(
              'ephemeral_state_evaporation',
              'error',
              `Control "${activeCtrl.label}" added UI content (${JSON.stringify(addedNonToastLines.slice(0, 2))}), but hard reload reverted state without persisting`,
            );
          }
          pageDirty = true;
        }

        // 若點擊開啟新 Modal 或切換頁內子狀態，加入 BFS 邊界繼續探索內部控制項
        if (
          currentNode.replayPath.length < 2 &&
          !queuedStates.has(postState.stateHash) &&
          canonicalizeRoute(postState.url) === canonicalizeRoute(preState.url) &&
          (postState.modalCount > preState.modalCount || postState.stateHash !== preState.stateHash)
        ) {
          queuedStates.add(postState.stateHash);
          queue.push({ stateHash: postState.stateHash, replayPath: [...currentNode.replayPath, activeCtrl.controlKey] });
        }

        // 若點擊觸發同源路由跳轉，順帶檢驗 history.back() 是否導致白屏或崩潰（排除退回 about:blank 的歷史下溢）
        if (postState.url !== preState.url && postState.url.startsWith(targetOrigin)) {
          tracker.beginEpoch();
          await cdp.evalJsonSafe('window.history.back()').catch(() => {});
          await waitForPageReady(cdp, { waitMs: 200, timeoutMs: 5000 });
          const backTel = await tracker.awaitQuiescence({ quietWindowMs: 150, maxWaitMs: 3000 });
          const backState = await captureCanonicalState();
          const blankOnSameOrigin = backState.url.startsWith(targetOrigin) && backState.bodyTextLen === 0;
          if (backTel.uncaughtExceptions.length > 0 || blankOnSameOrigin) {
            addViolation(
              'functional_runtime_crash',
              'error',
              `history.back() after clicking "${activeCtrl.label}" crashed: ${backTel.uncaughtExceptions.join(' | ') || 'blank page'}`,
            );
          }
          pageDirty = true;
        }
      }
    }

    // ===================== Phase B：對抗式壓力探針（雙擊競態 + HTTP 500 故障注入 + 邊界輸入） =====================
    if (adversarial) {
      // B1 (O5)：雙擊連點競態探針（檢測未鎖按鈕或未帶共享 Idempotency-Key 的重複寫入）
      const testedRaceKeys = new Set();
      for (const mc of mutatingControls) {
        if (testedRaceKeys.has(mc.controlKey)) continue;
        testedRaceKeys.add(mc.controlKey);
        const restored = await restoreState(mc.replayPath);
        if (!restored) continue;
        let cur = await captureCanonicalState();
        const target = cur.clickables.find((c) => c.controlKey === mc.controlKey);
        if (!target) continue;
        if (await autoFillFields(cur.formFields, 'valid', target.formIdx)) {
          cur = await captureCanonicalState();
        }
        const active = cur.clickables.find((c) => c.controlKey === mc.controlKey) ?? target;

        tracker.beginEpoch();
        await cdp.dispatchDoubleFireClick(active.cx, active.cy, 10);
        const raceTel = await tracker.awaitQuiescence({ quietWindowMs: 250, maxWaitMs: 5500 });
        const mutCalls = raceTel.requests.filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method));
        if (mutCalls.length > 1) {
          const idemKeys = new Set(
            mutCalls.map((r) => r.headers['Idempotency-Key'] ?? r.headers['idempotency-key'] ?? '').filter(Boolean),
          );
          if (idemKeys.size !== 1) {
            addViolation(
              'double_submit_race',
              'error',
              `Rapid double-click (<10ms) on "${active.label}" fired ${mutCalls.length} concurrent mutating requests (${mutCalls.map((r) => `${r.method} ${r.url}`).join(', ')}) without UI disable lock or shared Idempotency-Key`,
            );
          }
        }
      }

      // B2 (O2/O3 under Fault Injection)：針對原本只走過 HTTP 200 的按鈕，攔截其 API 注入一次 HTTP 500
      const testedFaultKeys = new Set();
      for (const ac of discoveredApiControls) {
        if (testedFaultKeys.has(ac.controlKey)) continue;
        testedFaultKeys.add(ac.controlKey);

        const restored = await restoreState(ac.replayPath);
        if (!restored) continue;
        let preState = await captureCanonicalState();
        const target = preState.clickables.find((c) => c.controlKey === ac.controlKey);
        if (!target) continue;
        if (await autoFillFields(preState.formFields, 'valid', target.formIdx)) {
          preState = await captureCanonicalState();
        }
        const active = preState.clickables.find((c) => c.controlKey === ac.controlKey) ?? target;

        const targetPath = new URL(ac.targetApiUrl).pathname;
        let injectedFault = null;
        let offPaused = null;

        try {
          await cdp.send('Fetch.enable', {
            patterns: [{ urlPattern: '*', requestStage: 'Request' }],
          });
          offPaused = cdp.on('Fetch.requestPaused', (p) => {
            (async () => {
              let matchesTarget = false;
              try {
                matchesTarget = new URL(p.request.url).pathname === targetPath;
              } catch {
                matchesTarget = p.request.url === ac.targetApiUrl;
              }
              if (!injectedFault && matchesTarget) {
                injectedFault = {
                  url: p.request.url,
                  method: p.request.method,
                  status: 500,
                  failed: false,
                  bodySnippet: '{"error":"uga_injected_500_fault"}',
                };
                await cdp.send('Fetch.fulfillRequest', {
                  requestId: p.requestId,
                  responseCode: 500,
                  responseHeaders: [
                    { name: 'content-type', value: 'application/json' },
                    { name: 'access-control-allow-origin', value: '*' },
                  ],
                  body: Buffer.from('{"error":"uga_injected_500_fault"}').toString('base64'),
                });
              } else {
                await cdp.send('Fetch.continueRequest', { requestId: p.requestId });
              }
            })().catch(() => {
              cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
            });
          });

          tracker.beginEpoch();
          await cdp.dispatchHardwareClick(active.cx, active.cy);
          const faultTel = await tracker.awaitQuiescence({ quietWindowMs: 220, maxWaitMs: 5000 });
          const postState = await captureCanonicalState();

          if (faultTel.uncaughtExceptions.length > 0 || postState.bodyTextLen === 0) {
            addViolation(
              'functional_runtime_crash',
              'error',
              `[Fault-Injected HTTP 500 on ${targetPath}] Control "${active.label}" crashed: ${faultTel.uncaughtExceptions.join(' | ') || 'blank page'}`,
            );
          }

          if (injectedFault) {
            evaluateErrorFeedbackOracles({
              ctrlLabel: active.label,
              telemetry: faultTel,
              preState,
              postState,
              extraFailedReqs: [injectedFault],
              prefix: `[Fault-Injected HTTP 500 on ${targetPath}] `,
            });
          }
        } finally {
          offPaused?.();
          await cdp.send('Fetch.disable').catch(() => {});
        }
      }

      // B3：長字串／邊界輸入溢出與穩定性抽驗
      const restoredForFuzz = await restoreState([]);
      if (restoredForFuzz) {
        const fuzzState = await captureCanonicalState();
        const textOrNumFields = fuzzState.formFields.filter(
          (f) => f.tag !== 'select' && f.inputType !== 'checkbox' && f.inputType !== 'radio' && f.inputType !== 'date',
        );
        if (textOrNumFields.length > 0) {
          const preFuzzGeom = await evaluatePageGeometry(cdp, 'auto', visibilityOptions);
          const preFuzzKeys = new Set(preFuzzGeom.violations.map((v) => `${v.rule}::${v.detail}`));
          await autoFillFields(textOrNumFields, 'adversarial');
          await delay(120);
          const postFuzzGeom = await evaluatePageGeometry(cdp, 'auto', visibilityOptions);
          for (const v of postFuzzGeom.violations) {
            if (!preFuzzKeys.has(`${v.rule}::${v.detail}`) && v.rule === 'no_horizontal_overflow') {
              addViolation(
                'dynamic_geometry_regression',
                'error',
                `Adversarial long-text boundary input caused layout overflow: ${v.detail}`,
              );
            }
          }
        }
      }
    }

    return {
      route,
      mode: adversarial ? 'adversarial' : 'functional',
      actionsExecuted,
      statesVisited: visitedEdges.size,
      skippedDestructive: [...skippedDestructiveSet],
      errors: violations.filter((v) => v.severity === 'error'),
      warnings: violations.filter((v) => v.severity === 'warning'),
    };
  } finally {
    tracker.detach();
  }
}
