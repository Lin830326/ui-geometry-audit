/**
 * Result-visibility checks for ui-audit.mjs. Zero dependencies.
 *
 *   no_empty_with_content   an empty-state element is visible together with content in the same container
 *   content_not_covered     a content element is painted over by an overlay that is not content itself
 *
 * `pageVisibilityAudit` runs in the page: ui-audit.mjs sends its source text, so it must not use anything
 * from this module's scope.
 */

/** Content elements, when --content is not given. */
export const DEFAULT_CONTENT = ['.react-flow__node', 'tbody tr', '[role="listitem"]', 'article', '[data-audit-content]'];

/** Empty-state elements, before --empty adds to them. */
export const DEFAULT_EMPTY = [
  '[class~="empty"]',
  '[class*="empty-"]',
  '[class*="-empty"]',
  '[class*="empty_"]',
  '[class*="_empty"]',
  '[class*="Empty"]',
  '[data-testid*="empty"]',
  '[data-empty-state]',
];

/** Overlays that may cover content, before --overlay-allow adds to them. Nothing here matches by "empty". */
export const DEFAULT_OVERLAY_ALLOW = [
  'dialog[open]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tooltip"]',
  '[role="alert"]',
  '[role="status"]',
  '[popover]:popover-open',
  '.react-flow__controls',
  '.react-flow__minimap',
  '.react-flow__panel',
];

/** Split a --flag value into selectors. A selector must not hold a comma of its own, such as :is(a, b). */
export function splitSelectors(value) {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Selector lists for the page function. --content replaces the default list, so a project decides what its
 * content is; --empty and --overlay-allow add to theirs. `user` marks a selector the caller typed: an invalid
 * one is reported, while an invalid built-in one (an old browser) is dropped.
 */
export function buildVisibilityOptions({ content, empty, overlayAllow } = {}) {
  const mark = (list, user) => list.map((sel) => ({ sel, user }));
  const typed = splitSelectors(content);
  return {
    content: typed.length > 0 ? mark(typed, true) : mark(DEFAULT_CONTENT, false),
    empty: [...mark(DEFAULT_EMPTY, false), ...mark(splitSelectors(empty), true)],
    overlayAllow: [...mark(DEFAULT_OVERLAY_ALLOW, false), ...mark(splitSelectors(overlayAllow), true)],
  };
}

/** Runs in the page. Returns { violations } or { configError }. */
export function pageVisibilityAudit(opts) {
  const MAX_ITEMS = 400; // content elements sampled per screen
  const MAX_REPORTED = 10;
  const violations = [];
  const add = (rule, severity, detail) => violations.push({ rule, severity, detail });

  const usable = (items, flag) => {
    const out = [];
    for (const item of items) {
      try {
        document.querySelector(item.sel);
        out.push(item.sel);
      } catch {
        if (item.user) throw new Error('invalid ' + flag + ' selector ' + JSON.stringify(item.sel));
      }
    }
    return out.join(', ');
  };
  let contentSel;
  let emptySel;
  let allowSel;
  try {
    contentSel = usable(opts.content, '--content');
    emptySel = usable(opts.empty, '--empty');
    allowSel = usable(opts.overlayAllow, '--overlay-allow');
  } catch (err) {
    return { configError: err.message };
  }
  if (!contentSel) return { violations };

  const visible = (el) => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const desc = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    return '<' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : cls.length > 0 ? '.' + cls.join('.') : '') + '>';
  };
  const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);

  // A modal dialog makes the rest of the page inert and its ::backdrop is hit everywhere, so with one open only
  // the topmost modal is checked. Dialogs opened inside the chat sit above the chat itself.
  const modals = document.querySelectorAll('dialog:modal');
  let topModal = null;
  if (modals.length > 0) {
    const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    topModal = (hit && hit.closest('dialog:modal')) || modals[modals.length - 1];
  }
  const inScope = (el) => (topModal ? topModal.contains(el) : !el.closest('[inert], [aria-hidden="true"]'));

  // 1. Empty-state text next to content: the screen says "nothing here" while something is shown.
  if (emptySel) {
    const cands = [...document.querySelectorAll(emptySel)].filter(
      (e) => visible(e) && inScope(e) && !e.closest('[data-audit-ignore-empty]') && (e.innerText || '').trim() !== '',
    );
    const outermost = cands.filter((e) => !cands.some((o) => o !== e && o.contains(e)));
    for (const e of outermost.slice(0, MAX_REPORTED)) {
      const box = e.parentElement;
      if (!box) continue;
      const items = [...box.querySelectorAll(contentSel)].filter((c) => !e.contains(c) && !c.contains(e) && visible(c));
      if (items.length === 0) continue;
      add(
        'no_empty_with_content',
        'error',
        'Empty state ' + desc(e) + ' "' + label(e) + '" is visible together with ' + items.length + ' content element(s) in ' + desc(box) +
          ', e.g. ' + desc(items[0]) + ' "' + label(items[0]) + '"',
      );
    }
  }

  // 2. Content painted over by an overlay. elementFromPoint skips pointer-events: none and inert subtrees, and both
  // are common on overlays, so for the length of this check every element takes pointer events and no element is
  // inert. The browser then reports its own paint order through elementsFromPoint.
  const items = [...document.querySelectorAll(contentSel)].filter((el) => visible(el) && inScope(el)).slice(0, MAX_ITEMS);
  const styles = new Map();
  const styleOf = (el) => {
    let st = styles.get(el);
    if (!st) {
      st = getComputedStyle(el);
      styles.set(el, st);
    }
    return st;
  };
  const alphaOf = (color) => {
    if (!color || color === 'transparent') return 0;
    const modern = /\/\s*([\d.]+)(%?)\s*\)/.exec(color); // color(srgb 1 1 1 / 0.5), rgb(0 0 0 / 50%)
    if (modern) return parseFloat(modern[1]) / (modern[2] ? 100 : 1);
    const legacy = /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/.exec(color);
    return legacy ? parseFloat(legacy[1]) : 1;
  };
  // Does this element itself put paint in front of what is behind it? Transparent wrappers and SVG do not count:
  // an <svg> root is hit over its whole box even where it draws nothing.
  const paints = (el) => {
    if (!(el instanceof HTMLElement)) return false;
    let opacity = 1;
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) opacity *= parseFloat(styleOf(a).opacity || '1');
    if (opacity < 0.5) return false;
    if (el.tagName === 'IMG' || el.tagName === 'VIDEO') return true;
    const st = styleOf(el);
    if (st.backgroundImage !== 'none') return true;
    if ((st.backdropFilter || 'none') !== 'none') return true;
    return alphaOf(st.backgroundColor) * opacity >= 0.5;
  };
  // Content scrolls under a sticky header or a fixed bar at a screen edge by design.
  const scrollChrome = (el) => {
    for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const pos = styleOf(a).position;
      if (pos === 'sticky') return true;
      if (pos !== 'fixed') continue;
      const r = a.getBoundingClientRect();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const bar = r.width >= w * 0.9 && r.height <= h * 0.4 && (r.top <= 1 || r.bottom >= h - 1);
      const rail = r.height >= h * 0.9 && r.width <= w * 0.4 && (r.left <= 1 || r.right >= w - 1);
      return bar || rail;
    }
    return false;
  };
  const clippedAt = (el, x, y) => {
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const st = styleOf(a);
      if (!/(hidden|clip|auto|scroll)/.test(st.overflowX + ' ' + st.overflowY)) continue;
      const r = a.getBoundingClientRect();
      if (x < r.left + 1 || x > r.right - 1 || y < r.top + 1 || y > r.bottom - 1) return true;
    }
    return false;
  };
  const covers = (front, el) => {
    if (front.contains(el)) return false; // an ancestor is behind its content
    if (allowSel && front.closest(allowSel)) return false;
    const owner = front.closest(contentSel);
    if (owner && !owner.contains(el)) return false; // another content element: overlap of content is layout, not an overlay
    return paints(front) && !scrollChrome(front);
  };

  const SAMPLE = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  const found = new Map(); // overlay -> { count, el, hit, valid }
  const forced = document.createElement('style');
  forced.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
  const inertEls = [...document.querySelectorAll('[inert]')];
  try {
    document.head.appendChild(forced);
    for (const e of inertEls) e.removeAttribute('inert');
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      let valid = 0;
      const hits = new Map();
      for (const [fx, fy] of SAMPLE) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        if (x < 1 || y < 1 || x > window.innerWidth - 1 || y > window.innerHeight - 1) continue;
        if (clippedAt(el, x, y)) continue;
        const stack = document.elementsFromPoint(x, y);
        const at = stack.findIndex((s) => s === el || el.contains(s));
        if (at < 0) continue; // the point is outside what the element paints, such as a rounded corner
        valid += 1;
        const front = stack.slice(0, at).find((s) => covers(s, el));
        if (front) hits.set(front, (hits.get(front) || 0) + 1);
      }
      let hit = 0;
      for (const n of hits.values()) hit += n;
      // 2 of 5 points is 40 % of the element; a single point is too little to call it covered.
      if (hit < 2 || hit / valid < 0.3) continue;
      const overlay = [...hits.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const entry = found.get(overlay);
      if (entry) entry.count += 1;
      else found.set(overlay, { count: 1, el, hit, valid });
    }
  } finally {
    forced.remove();
    for (const e of inertEls) e.setAttribute('inert', '');
  }
  for (const [overlay, info] of [...found.entries()].slice(0, MAX_REPORTED)) {
    add(
      'content_not_covered',
      'error',
      desc(overlay) + ' "' + label(overlay) + '" covers ' + info.count + ' content element(s), e.g. ' + desc(info.el) + ' "' + label(info.el) + '" at ' +
        info.hit + '/' + info.valid + ' sample points',
    );
  }
  return { violations };
}

export function buildVisibilityExpression(options) {
  return `(${pageVisibilityAudit.toString()})(${JSON.stringify(options)})`;
}
