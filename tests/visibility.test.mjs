// Unit tests for the result-visibility options and the expectVisible/expectHidden steps. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeStep, parseStates, runSteps } from '../skills/ui-geometry-audit/scripts/states.mjs';
import {
  DEFAULT_CONTENT,
  DEFAULT_EMPTY,
  DEFAULT_OVERLAY_ALLOW,
  buildVisibilityExpression,
  buildVisibilityOptions,
  splitSelectors,
} from '../skills/ui-geometry-audit/scripts/visibility.mjs';

const one = (steps) => JSON.stringify({ states: [{ name: 's', route: '/', steps }] });
const stepsOf = (steps) => parseStates(one(steps))[0].steps;
const fakeCdp = (page) => ({ evalJson: async (expression) => page(expression), send: async () => ({}) });

test('splitSelectors: trims and drops blanks', () => {
  assert.deepEqual(splitSelectors(' .a , tbody tr ,, '), ['.a', 'tbody tr']);
  assert.deepEqual(splitSelectors(undefined), []);
});

test('buildVisibilityOptions: --content replaces its defaults, the other two add to theirs', () => {
  const plain = buildVisibilityOptions();
  assert.deepEqual(plain.content, DEFAULT_CONTENT.map((sel) => ({ sel, user: false })));
  assert.equal(plain.empty.length, DEFAULT_EMPTY.length);
  assert.equal(plain.overlayAllow.length, DEFAULT_OVERLAY_ALLOW.length);

  const set = buildVisibilityOptions({ content: '.card, .row', empty: '.placeholder', overlayAllow: '.legend' });
  assert.deepEqual(set.content, [{ sel: '.card', user: true }, { sel: '.row', user: true }]);
  assert.deepEqual(set.empty.at(-1), { sel: '.placeholder', user: true });
  assert.equal(set.empty.length, DEFAULT_EMPTY.length + 1);
  assert.deepEqual(set.overlayAllow.at(-1), { sel: '.legend', user: true });
});

test('default overlay list never allows by "empty": an empty-state card must not be exempt', () => {
  assert.ok(!DEFAULT_OVERLAY_ALLOW.some((sel) => /empty/i.test(sel)));
});

test('buildVisibilityExpression: a call of the page function with the options as JSON', () => {
  const expr = buildVisibilityExpression(buildVisibilityOptions({ content: '.a"b' }));
  assert.match(expr, /^\(function pageVisibilityAudit\(opts\) \{/);
  assert.ok(expr.includes('"content":[{"sel":".a\\"b","user":true}]'));
  assert.doesNotThrow(() => new Function(`return ${expr.slice(0, expr.lastIndexOf(')('))})`));
});

test('parseStates: expectVisible and expectHidden take a target and a timeout', () => {
  assert.deepEqual(stepsOf([{ expectVisible: '#a' }, { expectHidden: { role: 'dialog', name: 'Chat' }, timeout: 800 }]), [
    { action: 'expectVisible', target: { selector: '#a' } },
    { action: 'expectHidden', timeout: 800, target: { role: 'dialog', name: 'Chat' } },
  ]);
  assert.throws(() => parseStates(one([{ expectVisible: '' }])), /non-empty/);
  assert.throws(() => parseStates(one([{ expectVisible: '#a', value: 'x' }])), /unknown key "value" for expectVisible/);
  assert.throws(() => parseStates(one([{ expectVisible: '#a', expectHidden: '#b' }])), /exactly one of/);
});

test('parseStates: accepts the shipped results example', () => {
  const text = readFileSync(new URL('../skills/ui-geometry-audit/examples/results.example.json', import.meta.url), 'utf8');
  assert.deepEqual(parseStates(text).map((s) => s.name), ['preview-lands-on-the-canvas', 'minimized-chat-leaves-an-entry']);
});

test('describeStep: names the expectation', () => {
  assert.deepEqual(stepsOf([{ expectVisible: '#a' }, { expectHidden: { role: 'dialog' } }]).map(describeStep), [
    'expectVisible selector "#a"',
    'expectHidden role=dialog',
  ]);
});

test('runSteps: a met expectation passes; the page is asked in the mode of the step', async () => {
  const seen = [];
  const cdp = fakeCdp((expr) => {
    seen.push(expr.slice(expr.lastIndexOf(')(')));
    return { status: 'ok' };
  });
  assert.deepEqual(await runSteps(cdp, stepsOf([{ expectVisible: '#a' }, { expectHidden: '#b' }])), { ok: true });
  assert.deepEqual(seen, [')({"selector":"#a"}, "expectVisible", null)', ')({"selector":"#b"}, "expectHidden", null)']);
});

test('runSteps: an expectation waits for the screen to settle', async () => {
  let n = 0;
  const cdp = fakeCdp(() => (++n < 3 ? { status: 'still_visible', count: 1 } : { status: 'ok' }));
  assert.deepEqual(await runSteps(cdp, stepsOf([{ expectHidden: '#chat' }]), { defaultTimeout: 2000 }), { ok: true });
  assert.equal(n, 3);
});

test('runSteps: an unmet expectation has its own rule and says why', async () => {
  const run = (status, steps) => runSteps(fakeCdp(() => status), stepsOf(steps), { defaultTimeout: 150 });
  assert.deepEqual(await run({ status: 'behind_modal', modal: '<dialog.chat>' }, [{ expectVisible: '#panel' }]), {
    ok: false,
    stepIndex: 0,
    detail: 'Step 1/1 (expectVisible selector "#panel") failed: element is rendered but covered by the modal <dialog.chat> within 150ms',
    rule: 'expect_visible_failed',
  });
  assert.deepEqual(await run({ status: 'missing' }, [{ expectVisible: '#panel' }]), {
    ok: false,
    stepIndex: 0,
    detail: 'Step 1/1 (expectVisible selector "#panel") failed: element not found within 150ms',
    rule: 'expect_visible_failed',
  });
  const inert = await run({ status: 'inert' }, [{ expectVisible: '#panel' }]);
  assert.match(inert.detail, /element is rendered but inside an inert subtree within 150ms$/);
  const still = await run({ status: 'still_visible', count: 2 }, [{ expectHidden: '#chat' }]);
  assert.equal(still.rule, 'expect_hidden_failed');
  assert.match(still.detail, /2 matching element\(s\) still visible within 150ms$/);
});

test('runSteps: a step that could not run is not an expectation failure', async () => {
  const click = await runSteps(fakeCdp(() => ({ status: 'missing' })), stepsOf([{ click: '#a' }]), { defaultTimeout: 150 });
  assert.equal('rule' in click, false);
  const invalid = await runSteps(fakeCdp(() => ({ status: 'invalid', message: 'bad' })), stepsOf([{ expectVisible: '##' }]), { defaultTimeout: 150 });
  assert.equal('rule' in invalid, false);
  assert.match(invalid.detail, /invalid selector \(bad\)$/);
});
