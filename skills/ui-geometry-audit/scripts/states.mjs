/**
 * Declared screen states for ui-audit.mjs (--states <file.json>).
 * Pure parsing/validation plus a CDP step runner. Zero dependencies.
 */

export const DEFAULT_STEP_TIMEOUT_MS = 5000;
export const MAX_WAIT_MS = 60_000;
const POLL_INTERVAL_MS = 100;

const NAMED_KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};

/** Resolve a key name to CDP Input.dispatchKeyEvent fields, or null when unsupported. */
export function resolveKey(key) {
  if (typeof key !== 'string' || key.length === 0) return null;
  if (Object.hasOwn(NAMED_KEYS, key)) {
    const k = NAMED_KEYS[key];
    return { key: k.key ?? key, code: k.code, keyCode: k.keyCode, text: k.text };
  }
  if ([...key].length === 1) {
    const upper = key.toUpperCase();
    const isAlnum = /^[A-Z0-9]$/.test(upper);
    return {
      key,
      code: /^[A-Z]$/.test(upper) ? `Key${upper}` : /^[0-9]$/.test(upper) ? `Digit${upper}` : '',
      keyCode: isAlnum ? upper.charCodeAt(0) : 0,
      text: key,
    };
  }
  return null;
}

function fail(where, message) {
  throw new Error(`${where}: ${message}`);
}

function parseTarget(raw, where) {
  if (typeof raw === 'string') {
    if (!raw.trim()) fail(where, 'selector must be a non-empty string');
    return { selector: raw };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const extra = Object.keys(raw).filter((k) => k !== 'role' && k !== 'name');
    if (extra.length > 0) fail(where, `unknown target key "${extra[0]}" (allowed: role, name)`);
    if (typeof raw.role !== 'string' || !raw.role.trim()) fail(where, 'target needs a non-empty "role"');
    if (raw.name !== undefined && typeof raw.name !== 'string') fail(where, '"name" must be a string');
    const target = { role: raw.role.trim() };
    if (raw.name !== undefined) target.name = raw.name;
    return target;
  }
  return fail(where, 'target must be a CSS selector string or { "role", "name" }');
}

const ACTIONS = ['click', 'fill', 'press', 'waitFor', 'expectVisible', 'expectHidden'];
const EXPECT_RULES = { expectVisible: 'expect_visible_failed', expectHidden: 'expect_hidden_failed' };
const ALLOWED_KEYS = {
  click: ['click', 'timeout'],
  fill: ['fill', 'value', 'timeout'],
  press: ['press', 'selector', 'timeout'],
  waitFor: ['waitFor', 'timeout'],
  expectVisible: ['expectVisible', 'timeout'],
  expectHidden: ['expectHidden', 'timeout'],
};

function parseStep(raw, where) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(where, 'step must be an object');
  const present = ACTIONS.filter((a) => raw[a] !== undefined);
  if (present.length !== 1) fail(where, `step needs exactly one of ${ACTIONS.join(', ')}`);
  const action = present[0];
  const extra = Object.keys(raw).filter((k) => !ALLOWED_KEYS[action].includes(k));
  if (extra.length > 0) fail(where, `unknown key "${extra[0]}" for ${action} step`);

  const step = { action };
  if (raw.timeout !== undefined) {
    if (typeof raw.timeout !== 'number' || !Number.isFinite(raw.timeout) || raw.timeout <= 0) {
      fail(where, '"timeout" must be a positive number of milliseconds');
    }
    step.timeout = raw.timeout;
  }
  if (action === 'click') {
    step.target = parseTarget(raw.click, where);
  } else if (action === 'fill') {
    step.target = parseTarget(raw.fill, where);
    if (typeof raw.value !== 'string') fail(where, 'fill step needs a string "value"');
    step.value = raw.value;
  } else if (action === 'press') {
    if (!resolveKey(raw.press)) {
      fail(where, `unsupported key ${JSON.stringify(raw.press)} (use one character or ${Object.keys(NAMED_KEYS).join(', ')})`);
    }
    step.key = raw.press;
    if (raw.selector !== undefined) step.target = parseTarget(raw.selector, where);
  } else if (action === 'expectVisible' || action === 'expectHidden') {
    step.target = parseTarget(raw[action], where);
  } else if (typeof raw.waitFor === 'number') {
    if (!Number.isFinite(raw.waitFor) || raw.waitFor < 0 || raw.waitFor > MAX_WAIT_MS) {
      fail(where, `waitFor milliseconds must be between 0 and ${MAX_WAIT_MS}`);
    }
    step.ms = raw.waitFor;
  } else {
    step.target = parseTarget(raw.waitFor, where);
  }
  return step;
}

/**
 * Parse and validate a states file. Accepts { "states": [...] } or a bare array.
 * Throws an Error naming the offending state/step on any problem.
 */
export function parseStates(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`invalid JSON: ${err.message}`);
  }
  const list = Array.isArray(data) ? data : data?.states;
  if (!Array.isArray(list)) throw new Error('expected { "states": [...] } or a top-level array');
  if (list.length === 0) throw new Error('"states" is empty');

  const seen = new Set();
  return list.map((raw, i) => {
    const where = `states[${i}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(where, 'state must be an object');
    const extra = Object.keys(raw).filter((k) => !['name', 'route', 'steps'].includes(k));
    if (extra.length > 0) fail(where, `unknown key "${extra[0]}" (allowed: name, route, steps)`);
    if (typeof raw.name !== 'string' || !raw.name.trim()) fail(where, '"name" must be a non-empty string');
    const name = raw.name.trim();
    if (seen.has(name)) fail(where, `duplicate state name "${name}"`);
    seen.add(name);
    if (typeof raw.route !== 'string' || !raw.route.trim()) fail(where, '"route" must be a non-empty string');
    if (!Array.isArray(raw.steps)) fail(where, '"steps" must be an array');
    return {
      name,
      route: raw.route.trim(),
      steps: raw.steps.map((s, j) => parseStep(s, `${where} "${name}" step ${j + 1}`)),
    };
  });
}

export function describeTarget(target) {
  if (target.selector !== undefined) return `selector ${JSON.stringify(target.selector)}`;
  return `role=${target.role}` + (target.name !== undefined ? ` name=${JSON.stringify(target.name)}` : '');
}

export function describeStep(step) {
  if (step.action === 'waitFor' && step.ms !== undefined) return `waitFor ${step.ms}ms`;
  if (step.action === 'press') return `press ${JSON.stringify(step.key)}` + (step.target ? ` on ${describeTarget(step.target)}` : '');
  return `${step.action} ${describeTarget(step.target)}`;
}

// Runs in the page. mode: 'wait' | 'click' | 'fill' | 'focus' | 'expectVisible' | 'expectHidden'.
const LOCATE_FN = `(target, mode, value) => {
  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const roleOf = (el) => {
    const explicit = norm(el.getAttribute('role'));
    if (explicit) return explicit.split(' ')[0];
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'A' || tag === 'AREA') return el.hasAttribute('href') ? 'link' : '';
    if (tag === 'SELECT') return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'DIALOG') return 'dialog';
    if (tag === 'OPTION') return 'option';
    if (tag === 'NAV') return 'navigation';
    if (tag === 'MAIN') return 'main';
    if (tag === 'IMG') return 'img';
    if (/^H[1-6]$/.test(tag)) return 'heading';
    if (tag === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'image'].includes(t)) return 'button';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'range') return 'slider';
      if (t === 'number') return 'spinbutton';
      if (t === 'search') return 'searchbox';
      if (['text', 'email', 'tel', 'url', 'password'].includes(t)) return 'textbox';
    }
    return '';
  };
  const accName = (el) => {
    const label = norm(el.getAttribute('aria-label'));
    if (label) return label;
    const ids = norm(el.getAttribute('aria-labelledby'));
    if (ids) {
      const txt = norm(ids.split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' '));
      if (txt) return txt;
    }
    if (el.labels && el.labels.length > 0) return norm(el.labels[0].textContent);
    if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type)) return norm(el.value);
    if (el.tagName === 'IMG') return norm(el.getAttribute('alt'));
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
      const txt = norm(el.textContent);
      if (txt) return txt;
    }
    return norm(el.getAttribute('title') || el.getAttribute('placeholder'));
  };

  let cands;
  if (target.selector !== undefined) {
    try {
      cands = [...document.querySelectorAll(target.selector)];
    } catch (err) {
      return { status: 'invalid', message: String(err && err.message || err) };
    }
  } else {
    const wantName = target.name === undefined ? null : norm(target.name);
    cands = [...document.querySelectorAll('*')].filter((el) => roleOf(el) === target.role && (wantName === null || accName(el) === wantName));
  }
  if (mode === 'expectHidden') {
    const shown = cands.filter(visible).length;
    return shown === 0 ? { status: 'ok' } : { status: 'still_visible', count: shown };
  }
  if (cands.length === 0) return { status: 'missing' };
  const el = cands.find(visible);
  if (!el) return { status: 'hidden', count: cands.length };
  if (mode === 'wait') return { status: 'ok' };
  if (mode === 'expectVisible') {
    // Rendered is not enough: a modal on top makes the rest of the page inert, and its ::backdrop is hit at every
    // point of the screen. Dialogs can nest, so the modal that counts is the one hit at the element itself.
    const name = (d) => '<' + d.tagName.toLowerCase() + (d.id ? '#' + d.id : typeof d.className === 'string' && d.className.trim() ? '.' + d.className.trim().split(' ')[0] : '') + '>';
    const blockerOf = (c) => {
      if (c.closest('[inert]')) return { status: 'inert' };
      const modals = document.querySelectorAll('dialog:modal');
      if (modals.length > 0) {
        const r = c.getBoundingClientRect();
        let x = r.left + r.width / 2;
        let y = r.top + r.height / 2;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
          x = window.innerWidth / 2;
          y = window.innerHeight / 2;
        }
        const hit = document.elementFromPoint(x, y);
        const top = (hit && hit.closest('dialog:modal')) || modals[modals.length - 1];
        if (!top.contains(c)) return { status: 'behind_modal', modal: name(top) };
      }
      const scripted = [...document.querySelectorAll('[aria-modal="true"]:not(dialog)')].filter(visible);
      if (scripted.length > 0 && !scripted.some((d) => d.contains(c))) return { status: 'behind_modal', modal: name(scripted[scripted.length - 1]) };
      return null;
    };
    let blocked = null;
    for (const c of cands.filter(visible)) {
      blocked = blockerOf(c);
      if (!blocked) return { status: 'ok' };
    }
    return blocked;
  }

  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  if (mode === 'focus') {
    el.focus();
    return { status: 'ok' };
  }
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { status: 'disabled' };
  if (mode === 'click') {
    const r = el.getBoundingClientRect();
    return { status: 'ok', x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  // fill
  el.focus();
  const proto =
    el.tagName === 'INPUT' ? HTMLInputElement.prototype :
    el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype :
    el.tagName === 'SELECT' ? HTMLSelectElement.prototype : null;
  if (proto) {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    if (el.tagName === 'SELECT' && el.value !== value) return { status: 'no_option' };
  } else if (el.isContentEditable) {
    el.textContent = value;
  } else {
    return { status: 'unfillable', tag: el.tagName.toLowerCase() };
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { status: 'ok' };
}`;

export function buildLocateExpression(target, mode, value) {
  return `(${LOCATE_FN})(${JSON.stringify(target)}, ${JSON.stringify(mode)}, ${JSON.stringify(value ?? null)})`;
}

const realDelay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class StepError extends Error {}
/** The steps ran, but the screen is not what the state file expects. Reported under its own rule. */
class ExpectError extends StepError {}

function withDeadline(promise, deadline, now, what) {
  const remaining = deadline - now();
  if (remaining <= 0) return Promise.reject(new StepError(`timed out ${what}`));
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new StepError(`timed out ${what}`)), remaining);
  });
  // Swallow a late rejection from the losing promise.
  promise.catch(() => {});
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

/** Poll the page until the target is usable, or throw StepError at the deadline. */
async function locate(cdp, target, mode, value, ctx) {
  const { deadline, timeout, now, delay } = ctx;
  let last = { status: 'missing' };
  for (;;) {
    try {
      last = (await withDeadline(cdp.evalJson(buildLocateExpression(target, mode, value)), deadline, now, 'evaluating in page')) ?? {
        status: 'missing',
      };
    } catch (err) {
      if (err instanceof StepError) break;
      // Navigation in progress destroys the execution context; retry until the deadline.
      last = { status: 'eval_error', message: String(err?.message ?? err).split('\n')[0] };
    }
    if (last.status === 'ok') return last;
    if (last.status === 'invalid') throw new StepError(`invalid selector (${last.message})`);
    if (last.status === 'unfillable') throw new StepError(`<${last.tag}> cannot be filled`);
    if (last.status === 'no_option') throw new StepError(`<select> has no option with value ${JSON.stringify(value)}`);
    if (now() + POLL_INTERVAL_MS >= deadline) break;
    await delay(POLL_INTERVAL_MS);
  }
  const reasons = {
    hidden: `${last.count} matching element(s) found but none visible`,
    disabled: 'element is disabled',
    eval_error: `page evaluation failed (${last.message})`,
    still_visible: `${last.count} matching element(s) still visible`,
    behind_modal: `element is rendered but covered by the modal ${last.modal}`,
    inert: 'element is rendered but inside an inert subtree',
  };
  const reason = reasons[last.status] ?? 'element not found';
  throw new (Object.hasOwn(EXPECT_RULES, mode) ? ExpectError : StepError)(`${reason} within ${timeout}ms`);
}

async function runStep(cdp, step, ctx) {
  const { deadline, now, delay } = ctx;
  const send = (method, params) => withDeadline(cdp.send(method, params), deadline, now, `sending ${method}`);

  if (step.action === 'waitFor') {
    if (step.ms !== undefined) await delay(step.ms);
    else await locate(cdp, step.target, 'wait', null, ctx);
    return;
  }
  if (step.action === 'expectVisible' || step.action === 'expectHidden') {
    await locate(cdp, step.target, step.action, null, ctx);
    return;
  }
  if (step.action === 'click') {
    const { x, y } = await locate(cdp, step.target, 'click', null, ctx);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    return;
  }
  if (step.action === 'fill') {
    await locate(cdp, step.target, 'fill', step.value, ctx);
    return;
  }
  // press
  if (step.target) await locate(cdp, step.target, 'focus', null, ctx);
  const k = resolveKey(step.key);
  const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
  await send('Input.dispatchKeyEvent', k.text ? { ...base, type: 'keyDown', text: k.text } : { ...base, type: 'rawKeyDown' });
  await send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
}

/**
 * Run a state's steps in order. Never throws for step failures.
 * Returns { ok: true } or { ok: false, stepIndex, detail }, with `rule` added when an expectVisible or
 * expectHidden step ran and was not met.
 * `cdp` needs evalJson(expression) and send(method, params).
 */
export async function runSteps(cdp, steps, opts = {}) {
  const defaultTimeout = opts.defaultTimeout ?? DEFAULT_STEP_TIMEOUT_MS;
  const now = opts.now ?? Date.now;
  const delay = opts.delay ?? realDelay;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const timeout = step.timeout ?? defaultTimeout;
    try {
      await runStep(cdp, step, { deadline: now() + timeout, timeout, now, delay });
    } catch (err) {
      const reason = err instanceof StepError ? err.message : `unexpected error (${String(err?.message ?? err).split('\n')[0]})`;
      return {
        ok: false,
        stepIndex: i,
        detail: `Step ${i + 1}/${steps.length} (${describeStep(step)}) failed: ${reason}`,
        ...(err instanceof ExpectError ? { rule: EXPECT_RULES[step.action] } : {}),
      };
    }
  }
  return { ok: true };
}
